"""Band levels of the recordings gear by gear through the first pull, to separate engine sound
(full load at walking pace in 1st) from wind and tyre noise (which grows with road speed).
Also writes the 1/6-octave spectra into ltas2.json for the refit."""
import json
import sys
import numpy as np
from scipy import signal

OLD = "."            # the folder holding the earlier analysis files (ltas.json and the rendered .f32 clips)
sys.path.insert(0, OLD)
from wavinfo import load  # noqa: E402

D = r"F:\Video Projects F\2026\New fuel pump test\Sources"
MICS = {'04': (D + r"\DJI_04_20260304_040039.WAV", 0.0), '05': (D + r"\DJI_05_20260304_040049.WAV", -10.0)}
SR = 48000
EDGES = [(60, 125), (125, 250), (250, 1000), (1000, 4000), (4000, 8000), (8000, 16000)]
# (name, start in DJI_04 time, seconds, km/h per 1000 rpm in that gear)
SEGS = [('idle', 131, 9, 0), ('g1', 144.3, 2.6, 8.74), ('g2', 147.7, 2.3, 13.6), ('g3', 150.7, 2.2, 20.8), ('g4', 154.0, 4.6, 29.0)]
centres = 20 * 2 ** (np.arange(0, 61) / 6.0)
out = {'centres': [round(float(c), 1) for c in centres], 'segments': {}}
print('%-10s %6s %6s  %s   total' % ('segment', 'f0 Hz', 'km/h', ' '.join('%8s' % ('%d-%d' % e) for e in EDGES)))
for mic, (path, off) in MICS.items():
    for name, st, du, kph in SEGS:
        h, x = load(path, st + off, du)
        m = x.mean(axis=1).astype(np.float64)
        nper = 8192
        f, P = signal.welch(m, fs=SR, nperseg=nper, noverlap=nper * 3 // 4, window='hann', scaling='density')
        bands = [10 * np.log10(P[(f >= lo) & (f < hi)].sum() * (f[1] - f[0])) for lo, hi in EDGES]
        sel = (f > 20) & (f < 140)
        f0 = f[sel][np.argmax(P[sel])]
        third = []
        for c in centres:
            lo, hi = c / 2 ** (1 / 12), c * 2 ** (1 / 12)
            s = (f >= lo) & (f < hi)
            third.append(10 * np.log10((P[s].sum() * (f[1] - f[0]) if s.sum() else P[np.argmin(np.abs(f - c))] * (hi - lo)) + 1e-20))
        rms = 20 * np.log10(np.sqrt(np.mean(m ** 2)))
        out['segments'][name + mic] = {'bands_db': [round(float(b), 1) for b in third], 'rms_db': round(float(rms), 1)}
        print('%-10s %6.1f %6.0f  %s   %6.1f' % (name + ' ' + mic, f0, f0 * 30 * kph / 1000, ' '.join('%8.1f' % b for b in bands), rms))
json.dump(out, open(sys.argv[1], 'w'))
