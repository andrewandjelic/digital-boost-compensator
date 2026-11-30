"""Looks for a steady idle stretch in the two truck recordings: prints level by band every half second
and the firing rate, so a clean few seconds can be picked (no voices, doors or revving)."""
import sys, wave
import numpy as np
from scipy import signal

SRC = r"F:\Video Projects F\2026\New fuel pump test\Sources"
FILES = {"bay": "DJI_04_20260304_040039.WAV", "exhaust": "DJI_05_20260304_040049.WAV"}


def read(name, t0, t1):
    w = wave.open(SRC + "\\" + name, "rb")
    sr, sw, ch = w.getframerate(), w.getsampwidth(), w.getnchannels()
    w.setpos(int(t0 * sr)); raw = w.readframes(int((t1 - t0) * sr)); w.close()
    if sw == 3:
        a = np.frombuffer(raw, dtype=np.uint8).reshape(-1, 3).astype(np.int32)
        x = (a[:, 0] | (a[:, 1] << 8) | (a[:, 2] << 16)); x = np.where(x >= 1 << 23, x - (1 << 24), x) / float(1 << 23)
    else:
        x = np.frombuffer(raw, dtype=np.int16) / 32768.0
    if ch > 1: x = x.reshape(-1, ch).mean(axis=1)
    return sr, x.astype(np.float64)


def bands(sr, x):
    out = []
    for lo, hi in [(30, 200), (200, 2000), (2000, 8000)]:
        sos = signal.butter(4, [lo, hi], btype="band", fs=sr, output="sos")
        out.append(signal.sosfilt(sos, x))
    return out


def firing(sr, x):
    sos = signal.butter(4, [15, 300], btype="band", fs=sr, output="sos")
    y = signal.sosfilt(sos, x); y = signal.resample_poly(y, 1, 24); fs = sr / 24
    ac = np.correlate(y, y, "full")[len(y) - 1:]; ac /= ac[0]
    lo, hi = int(fs / 40), int(fs / 15)            # firing between 15 and 40 Hz
    k = lo + int(np.argmax(ac[lo:hi]))
    return fs / k, ac[k]


if __name__ == "__main__":
    t0, t1 = float(sys.argv[1]), float(sys.argv[2])
    for pos, name in FILES.items():
        off = 0 if pos == "bay" else -10             # the exhaust recorder started 10 s later
        sr, x = read(name, t0 + off, t1 + off)
        b = bands(sr, x); hop = sr // 2
        print("--", pos, "sr", sr, "from", t0 + off, "s in its own file")
        for i in range(0, len(x) - hop, hop):
            lv = [20 * np.log10(np.sqrt(np.mean(v[i:i + hop] ** 2)) + 1e-9) for v in b]
            pk = 20 * np.log10(np.max(np.abs(x[i:i + hop])) + 1e-9)
            f, c = firing(sr, x[i:i + hop * 2]) if i + hop * 2 <= len(x) else (0, 0)
            print("%6.1f  low %6.1f  mid %6.1f  high %6.1f  peak %6.1f  firing %5.2f Hz (%4.0f rpm) r=%.2f" % (t0 + i / sr, lv[0], lv[1], lv[2], pk, f, f * 30, c))
