"""Cuts a seamless idle loop out of each of Andrew's two truck recordings and writes idle.js.
A third loop, for the cabin, is the engine-bay loop through the same bulkhead rule the cabin
impulse response uses (nothing lost below 160 Hz, then 7 dB an octave, and a boom near 80 Hz).

The stretch used is the five seconds of steady idle right after the engine start (99.5 to 104.5 s
in the engine-bay file; the exhaust recorder started 10 s later). The idle speed creeps up by a few
percent over it, so the audio is first re-timed to a constant speed, then a whole number of engine
cycles is cut and its end cross-faded into its start. Stored at 32 kHz, 16 bit.

Run: python build_idle.py   ->  idle.js   (needs numpy and scipy, and the recordings on F:)
"""
import base64, json, wave
from pathlib import Path
import numpy as np
from scipy import signal

SRC = Path(r"F:\Video Projects F\2026\New fuel pump test\Sources")
FILES = {"bay": ("DJI_04_20260304_040039.WAV", 99.3), "exhaust": ("DJI_05_20260304_040049.WAV", 89.3)}
SPAN = 5.5            # seconds read from each file
CYCLES = 26           # the longest loop tried, in engine cycles (two turns each): about 4.1 s
OUT_SR = 32000
# Level of the engine model's own idle at each listening position, after its impulse response. The
# model's levels were set for loudspeakers (idle 19 dB below a full-load pull, where the recordings
# have 24 to 28 dB), so each loop is played at the gain that brings it to the same level.
MODEL_IDLE_RMS = {"bay": 0.01502, "exhaust": 0.01665, "cabin": 0.01576}


def read(name, t0, dur):
    w = wave.open(str(SRC / name), "rb")
    sr, sw, ch = w.getframerate(), w.getsampwidth(), w.getnchannels()
    w.setpos(int(t0 * sr)); raw = w.readframes(int(dur * sr)); w.close()
    a = np.frombuffer(raw, dtype=np.uint8).reshape(-1, sw).astype(np.int32)
    x = sum(a[:, i] << (8 * i) for i in range(sw))
    x = np.where(x >= 1 << (8 * sw - 1), x - (1 << (8 * sw)), x) / float(1 << (8 * sw - 1))
    return sr, (x.reshape(-1, ch).mean(axis=1) if ch > 1 else x).astype(np.float64)


def cycle_rpm(sr, x):
    """Engine speed against time from the lag of one full engine cycle (two turns, four firings)."""
    dec = 8; fs = sr / dec
    y = signal.resample_poly(signal.sosfilt(signal.butter(4, [20, 300], btype="band", fs=sr, output="sos"), x), 1, dec)
    win, hop, ts, rs = int(fs * 1.0), int(fs * 0.25), [], []
    for i in range(0, len(y) - win, hop):
        s = y[i:i + win] - np.mean(y[i:i + win])
        ac = np.correlate(s, s, "full")[len(s) - 1:]
        lo, hi = int(4 * fs / 27.5), int(4 * fs / 23.5)
        k = lo + int(np.argmax(ac[lo:hi]))
        d = ac[k - 1] - 2 * ac[k] + ac[k + 1]
        kk = k + (0.5 * (ac[k - 1] - ac[k + 1]) / d if d != 0 else 0)
        ts.append((i + win / 2) / fs); rs.append(120.0 * fs / kk)
    return np.array(ts), np.array(rs)


def steady(sr, x, a, b, target):
    """Re-times x so that an engine speed of a + b*t becomes a constant `target`."""
    up = 4; xu = signal.resample_poly(x, up, 1); tu = np.arange(len(xu)) / (sr * up)
    n = int((a * tu[-1] + b * tu[-1] ** 2 / 2) / target * sr) - 8
    tau = np.arange(n) / sr
    t = (-a + np.sqrt(a * a + 2 * b * target * tau)) / b if abs(b) > 1e-9 else tau * target / a
    return np.interp(t, tu, xu)


HOP = 0.002           # s, the grain the one-off search works at
BANDS = [(150, 1200), (1500, 6000), (6000, 15000)]


def oddness(sr, y, rpm):
    """How far each moment stands out, in dB, from the same moment in the three engine cycles either
    side, in three bands. The engine repeats; a door, a latch or a voice does not."""
    step = 120.0 / rpm / HOP
    hop = int(sr * HOP)
    out = []
    for lo, hi in BANDS:
        z = signal.sosfiltfilt(signal.butter(4, [lo, hi], btype="band", fs=sr, output="sos"), y)
        env = 10 * np.log10(np.convolve(z * z, np.ones(hop) / hop, mode="same")[::hop] + 1e-14)
        n = len(env); res = np.zeros(n)
        for i in range(n):
            near = []
            for k in (-3, -2, -1, 1, 2, 3):
                j = int(round(i + k * step))
                if 2 <= j < n - 2: near.append(np.max(env[j - 2:j + 3]))    # slack for the speed wander
            if len(near) >= 3: res[i] = env[i] - np.median(near)
        out.append(res)
    return np.max(np.array(out), axis=0)


def repair(sr, y, rpm, limit=5.5):
    """Replaces every one-off sound with the same moment from a neighbouring engine cycle."""
    per = 120.0 / rpm * sr
    odd = oddness(sr, y, rpm)
    bad = np.zeros(len(y), bool)
    for i in np.where(odd > limit)[0]:
        c = int(i * HOP * sr)
        bad[max(0, c - int(0.012 * sr)):c + int(0.07 * sr)] = True           # a click rings on for a moment
    bad[:int(0.05 * sr)] = False; bad[-int(0.05 * sr):] = False
    low = signal.sosfiltfilt(signal.butter(4, [20, 300], btype="band", fs=sr, output="sos"), y)
    out, spans, fade = y.copy(), [], int(0.008 * sr)
    edges = np.flatnonzero(np.diff(np.concatenate(([0], bad.astype(int), [0]))))
    for s, e in zip(edges[::2], edges[1::2]):
        s2, e2 = s - fade, e + fade
        for k in (-1, 1, -2, 2, -3, 3):                                       # nearest clean cycle first
            src = int(round(s2 + k * per))
            if src < 0 or src + (e2 - s2) > len(y) or bad[src:src + (e2 - s2)].any(): continue
            # line the firing pulses up: the speed wanders by a fraction of a percent from cycle to cycle
            ctx0, ctx1 = max(0, s2 - int(0.08 * sr)), s2
            best, sh = -2, 0
            for d in range(-int(0.003 * sr), int(0.003 * sr) + 1, 4):
                a0 = ctx0 + (src - s2) + d
                if a0 < 0: continue
                u, v = low[ctx0:ctx1], low[a0:a0 + (ctx1 - ctx0)]
                r = float(np.dot(u, v) / (np.sqrt(np.dot(u, u) * np.dot(v, v)) + 1e-12))
                if r > best: best, sh = r, d
            src += sh
            if src < 0 or src + (e2 - s2) > len(y): continue
            g = np.ones(e2 - s2); ramp = np.sin(0.5 * np.pi * np.arange(fade) / fade) ** 2
            g[:fade] = ramp; g[-fade:] = ramp[::-1]
            out[s2:e2] = y[s2:e2] * (1 - g) + y[src:src + (e2 - s2)] * g
            spans.append((round(s / sr, 3), round(e / sr, 3), k))
            break
    return out, spans


def loop(sr, x, rpm):
    per = 120.0 / rpm * sr                                   # one engine cycle, in samples
    s0, fade = int(0.25 * sr), int(round(per))
    # Below 300 Hz the sound is the firing pulses, which repeat; above it is clatter, which is noise.
    low = signal.sosfiltfilt(signal.butter(4, [20, 300], btype="band", fs=sr, output="sos"), x)
    high = x - signal.sosfiltfilt(signal.butter(4, 300, fs=sr, output="sos"), x)
    # The speed wanders a little from turn to turn, so after two dozen cycles the firing pulses are not
    # exactly where the arithmetic says. Try every start in the first 0.7 s and every length from 22 to
    # 26 cycles, half a firing interval either way, and keep the seam where the pulses line up best.
    best, bl, bs = -2, 0, s0
    tmpl = 2 * fade
    e = np.cumsum(np.concatenate(([0.0], low * low)))
    for start in range(int(0.2 * sr), int(0.9 * sr), int(0.004 * sr)):
        u = low[start:start + tmpl]
        a0, a1 = start + int(22 * per) - 1000, start + int(CYCLES * per) + 1000
        if a1 + tmpl + fade > len(low): a1 = len(low) - tmpl - fade
        cc = signal.correlate(low[a0:a1 + tmpl], u, mode="valid", method="fft")
        en = np.sqrt((e[a0 + tmpl:a1 + tmpl + 1] - e[a0:a1 + 1]) * np.dot(u, u))
        r = cc / np.maximum(en, 1e-12)
        for k in np.argsort(r)[::-1][:400]:
            L = a0 + int(k) - start
            if L % 3 == 0 and L > 21 * per:                  # a length that keeps the 48 to 32 kHz step exact
                if r[k] > best: best, bl, bs = float(r[k]), L, start
                break
    L, s0 = bl, bs
    # The end of the loop runs on into its start. The repeating part is faded at equal gain, the noise
    # at equal power, so neither swells nor dips at the seam.
    th = 0.5 * np.pi * np.arange(fade) / fade
    lo_all = x - high
    out = x[s0:s0 + L].copy()
    out[:fade] = (lo_all[s0:s0 + fade] * np.sin(th) ** 2 + lo_all[s0 + L:s0 + L + fade] * np.cos(th) ** 2
                  + high[s0:s0 + fade] * np.sin(th) + high[s0 + L:s0 + L + fade] * np.cos(th))
    out -= np.mean(out)
    return out, best


def main():
    info, packed = {}, {}
    # the engine-bay file sets the speed both loops are brought to
    plan = {}
    for pos, (name, t0) in FILES.items():
        sr, x = read(name, t0, SPAN)
        ts, rs = cycle_rpm(sr, x)
        b, a = np.polyfit(ts, rs, 1)
        plan[pos] = (sr, x, a, b)
        info[pos] = {"rpm_start": round(a, 1), "rpm_end": round(a + b * SPAN, 1), "fit_scatter_rpm": round(float(np.std(rs - (a + b * ts))), 2)}
    sr, x, a, b = plan["bay"]
    target = float(a + b * SPAN / 2)
    for pos, (sr, x, a, b) in plan.items():
        y = steady(sr, x, a, b, target)
        before = float(np.max(oddness(sr, y, target)[25:-25]))
        y, spans = repair(sr, y, target)
        y, spans2 = repair(sr, y, target)                    # a second pass catches anything the first uncovered
        info[pos].update({"one_offs_replaced": spans + spans2, "worst_one_off_dB": [round(before, 1), round(float(np.max(oddness(sr, y, target)[25:-25])), 1)]})
        lp, r = loop(sr, y, target)
        tiled = signal.resample_poly(np.tile(lp, 3), 2, 3)   # resampled as a ring, so the seam survives
        n = len(lp) * 2 // 3; out = tiled[n:2 * n]
        loops = {pos: out}
        if pos == "bay":
            # through the bulkhead, done on the loop as a ring so its seam survives
            f = np.maximum(np.fft.rfftfreq(len(out), 1.0 / OUT_SR), 1.0)
            loss = np.clip(7 * np.log2(np.maximum(f, 160) / 160), 0, 38)
            boom = 5 * np.exp(-0.5 * (np.log2(f / 80) / 0.5) ** 2)
            loops["cabin"] = np.fft.irfft(np.fft.rfft(out) * 10 ** ((boom - loss) / 20), len(out))
        for key, o in loops.items():
            peak = float(np.max(np.abs(o))); scale = peak / 0.92
            q = np.round(o / scale * 32767).astype("<i2")
            rms = float(np.sqrt(np.mean(o ** 2)))
            packed[key] = {"scale": round(scale, 6), "rms": round(rms, 6), "gain": round(MODEL_IDLE_RMS[key] / rms, 3),
                           "b64": base64.b64encode(q.tobytes()).decode("ascii")}
            info.setdefault(key, {}).update({"gain": packed[key]["gain"], "rms_dB": round(20 * np.log10(rms), 1)})
        info[pos].update({"seam_match": round(r, 3), "seconds": round(n / OUT_SR, 3)})
    doc = {"sampleRate": OUT_SR, "rpm": round(target, 1), "bay": packed["bay"], "exhaust": packed["exhaust"], "cabin": packed["cabin"]}
    head = ("/* A few seconds of the truck's own idle from each microphone, cut into seamless loops by build_idle.py.\n"
            " * cabin is the engine-bay loop through a bulkhead. rms is each loop's level as recorded, gain the\n"
            " * playback gain that brings it to the engine model's idle level at that position. */\n")
    Path(__file__).with_name("idle.js").write_text(head + "window.DIESEL_IDLE = " + json.dumps(doc) + ";\n", encoding="utf-8", newline="\n")
    print(json.dumps({"target_rpm": round(target, 1), **info}, indent=1))


if __name__ == "__main__":
    main()
