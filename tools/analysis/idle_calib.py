"""Level of the engine model's idle after each position's impulse response, and how the recorded
loops compare with it band by band."""
import base64, json, re
from pathlib import Path
import numpy as np
from scipy import signal

P = Path(__file__).resolve().parents[2]
here = Path(__file__).parent
ir_txt = (P / "ir.js").read_text(encoding="utf-8")
irs = {}
for m in re.finditer(r'(\w+): \{ scale: ([\d.eE+-]+), b64: "([^"]+)"', ir_txt):
    irs[m.group(1)] = np.frombuffer(base64.b64decode(m.group(3)), dtype="<i2").astype(np.float64) / 32767 * float(m.group(2))
idle = json.loads((P / "idle.js").read_text(encoding="utf-8").split("window.DIESEL_IDLE = ", 1)[1].rstrip().rstrip(";"))


def dec(d):
    return np.frombuffer(base64.b64decode(d["b64"]), dtype="<i2").astype(np.float64) / 32767 * d["scale"]


def bands(x, sr):
    out = []
    for lo, hi in [(30, 200), (200, 2000), (2000, 8000)]:
        y = signal.sosfilt(signal.butter(4, [lo, hi], btype="band", fs=sr, output="sos"), x)
        out.append(20 * np.log10(np.sqrt(np.mean(y[sr // 2:] ** 2)) + 1e-12))
    return out


res = {}
for pos in ["bay", "exhaust", "cabin"]:
    syn = np.fromfile(here / ("idle_synth_%s.f32" % pos), dtype="<f4").astype(np.float64)
    y = signal.fftconvolve(syn, irs[pos])[48000:len(syn)]
    key = pos if pos in idle else None
    line = {"model_rms": float(np.sqrt(np.mean(y ** 2))), "model_bands_dB": [round(v, 1) for v in bands(y, 48000)]}
    if key:
        lp = dec(idle[key]); lp3 = np.tile(lp, 3)
        line["loop_rms"] = float(np.sqrt(np.mean(lp ** 2)))
        line["loop_bands_dB"] = [round(v, 1) for v in bands(lp3, idle["sampleRate"])]
        line["gain_to_match"] = line["model_rms"] / line["loop_rms"]
    res[pos] = line
print(json.dumps(res, indent=1))
