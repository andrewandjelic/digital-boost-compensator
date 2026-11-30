"""Fits the level of each part of the engine voice (exhaust pulses, clatter, broadband, low rumble)
at idle and in a full-load pull, per listening position, to the band levels of the real recordings.
Each part is rendered alone at unit level, measured in six bands through that position's impulse
response, and a non-negative least-squares fit picks the mix. Prints the settings as JSON.
The clatter and the broadband hiss have the same spectrum, so their split comes from how deeply the
clatter band pulses on the recordings (the 'steady' setting), not from this fit. The low rumble is
tied to the exhaust pulses by a ratio (rho), chosen so the low band is as noisy between harmonics as
the recordings are.
Usage: python fit.py <ltas.json> <render_dir> <ir.js> <voice_dir> <rho>"""
import base64
import json
import subprocess
import sys
import numpy as np
from scipy import signal
from scipy.optimize import nnls

ltas = json.load(open(sys.argv[1]))
rdir, ir_js, vdir = sys.argv[2], sys.argv[3], sys.argv[4]
c = np.array(ltas['centres']); seg = ltas['segments']
SR = 48000
MIC = {'bay': '04', 'exhaust': '05'}
FIXED = {'bay': {'gTurbo': 1, 'gBpf': 1, 'steady': 0.4}, 'exhaust': {'gTurbo': 0.25, 'gBpf': 0, 'steady': 0.97}}
EDGES = [(60, 125), (125, 250), (250, 1000), (1000, 4000), (4000, 8000), (8000, 16000)]
PARTS = ['exh', 'knock']
RHO = float(sys.argv[5]) if len(sys.argv) > 5 else 1.0
PULL_DBFS = -17.0           # where a full-load pull should sit
IDLE_BELOW = 19.0           # idle this far below it (24 to 28 dB on the recordings; eased for speakers)

txt = open(ir_js, encoding='utf-8').read()
IR = {}
for pos in MIC:
    blk = txt.split(pos + ': {')[1]
    IR[pos] = np.frombuffer(base64.b64decode(blk.split('b64: "')[1].split('"')[0]), dtype='<i2').astype(np.float64) / 32767 * float(blk.split('scale: ')[1].split(',')[0])


def band_power(x):
    f, P = signal.welch(x, fs=SR, nperseg=16384, noverlap=8192, window='hann', scaling='density')
    return np.array([P[(f >= lo) & (f < hi)].sum() * (f[1] - f[0]) for lo, hi in EDGES])


def target(mic, name):
    db = np.array(seg[name + mic]['bands_db'])
    return np.array([np.sum(10 ** (db[(c >= lo) & (c < hi)] / 10)) for lo, hi in EDGES])


def render(prefix, settings):
    subprocess.run(['node', 'render_voice.js', rdir, prefix, json.dumps(settings)], cwd=vdir, check=True)


def stems(pos, prefix, settings):
    out = {}
    for name in ('idle', 'pull'):
        d = np.fromfile('%s/%s%s.f32' % (rdir, prefix, name), dtype='<f4').reshape(-1, 2).astype(np.float64)
        out[name] = (band_power(signal.fftconvolve(d[:, 0], IR[pos])[:len(d)]), band_power(d[:, 1]))
    return out


result = {}
for pos, mic in MIC.items():
    zero = {p + s: 0 for p in ['exh', 'knock', 'mech', 'low'] for s in 'IP'}
    S = {}
    for part in PARTS:
        st = dict(zero, **FIXED[pos]); st[part + 'I'] = 1; st[part + 'P'] = 1
        if part == 'exh':
            st['lowI'] = RHO; st['lowP'] = RHO
        render('stem_', st)
        S[part] = stems(pos, 'stem_', st)
    fit = dict(zero, **FIXED[pos])
    for name, sfx in (('idle', 'I'), ('pull', 'P')):
        T = target(mic, name)
        want_db = PULL_DBFS - (IDLE_BELOW if name == 'idle' else 0)
        T = T * 10 ** (want_db / 10) / T.sum()
        direct = S['exh'][name][1]                       # turbo and road channel: fixed, not fitted
        A = np.stack([S[p][name][0] for p in PARTS], axis=1)
        w = 1 / T                                        # relative error, so quiet bands count as much
        g, _ = nnls(A * w[:, None], np.maximum(T - direct, T * 0.05) * w)
        for p, gv in zip(PARTS, g):
            fit[p + sfx] = round(float(np.sqrt(gv)), 4)
        fit['low' + sfx] = round(RHO * fit['exh' + sfx], 4)
        model = A @ g + direct
        print('%-8s %-4s bands dB real %s' % (pos, name, ' '.join('%6.1f' % v for v in 10 * np.log10(T))))
        print('%-8s %-4s bands dB fit  %s' % (pos, name, ' '.join('%6.1f' % v for v in 10 * np.log10(model))))
    result[pos] = fit
    render(pos + '_', fit)
print(json.dumps(result))
json.dump(result, open(rdir + '/fit.json', 'w'))
