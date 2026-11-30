"""How tonal (clean harmonics) or noisy each band is, real recording against the synthetic voice.
Peakiness = 10*log10(arithmetic mean / geometric mean) of a fine power spectrum inside the band:
about 2-3 dB for plain noise, well above 10 dB when sharp harmonics dominate.
Also prints the envelope modulation depth of the 1.5-5 kHz band at the firing rate (how "clattery").
Usage: python tonality.py <render_dir> <ir.js>"""
import base64
import sys
import numpy as np
from scipy import signal

OLD = "."            # the folder holding the earlier analysis files (ltas.json and the rendered .f32 clips)
sys.path.insert(0, OLD)
from wavinfo import load  # noqa: E402

D = r"F:\Video Projects F\2026\New fuel pump test\Sources"
A, B = D + r"\DJI_04_20260304_040039.WAV", D + r"\DJI_05_20260304_040049.WAV"
rdir, ir_js = sys.argv[1], sys.argv[2]
SR = 48000
BANDS = [(60, 250), (250, 600), (600, 1500), (1500, 4000), (4000, 10000)]


def irs():
    txt = open(ir_js, encoding='utf-8').read()
    out = {}
    for pos in ('bay', 'exhaust'):
        blk = txt.split(pos + ': {')[1]
        scale = float(blk.split('scale: ')[1].split(',')[0]); b64 = blk.split('b64: "')[1].split('"')[0]
        out[pos] = np.frombuffer(base64.b64decode(b64), dtype='<i2').astype(np.float64) / 32767 * scale
    return out


def analyse(x):
    f, P = signal.welch(x, fs=SR, nperseg=32768, noverlap=24576, window='hann')
    row = []
    for lo, hi in BANDS:
        p = P[(f >= lo) & (f < hi)] + 1e-30
        row.append(10 * np.log10(p.mean() / np.exp(np.mean(np.log(p)))))
    # firing rate from the strongest low line, then how deeply the clatter band pulses at that rate
    sel = (f > 15) & (f < 130)
    f0 = f[sel][np.argmax(P[sel])]
    sos = signal.butter(4, [1500, 5000], btype='band', fs=SR, output='sos')
    env = np.abs(signal.hilbert(signal.sosfilt(sos, x)))
    fe, Pe = signal.welch(env - env.mean(), fs=SR, nperseg=32768, noverlap=24576)
    k = np.argmin(np.abs(fe - f0)); k2 = np.argmin(np.abs(fe - f0 / 2))
    peak = max(Pe[k - 3:k + 4].max(), Pe[k2 - 3:k2 + 4].max()) * (fe[1] - fe[0]) * 7
    depth = np.sqrt(2 * peak) / env.mean()
    crest = 20 * np.log10(np.abs(x).max() / np.sqrt(np.mean(x ** 2)))
    return row, f0, depth, crest


def synth(pos, name, ir):
    d = np.fromfile('%s/%s_%s.f32' % (rdir, pos, name), dtype='<f4').reshape(-1, 2).astype(np.float64)
    return signal.fftconvolve(d[:, 0], ir)[:len(d)] + d[:, 1]


I = irs()
print('%-26s' % 'peakiness dB by band' + ' '.join('%9s' % ('%d-%d' % b) for b in BANDS) + '    f0   clatter-depth  crest')
cases = [
    ('idle', (A, 131, 9), (B, 121, 9)),
    ('mid', (A, 107, 7), (B, 97, 7)),
]
for name, ra, rb in cases:
    for pos, (path, st, du) in (('bay', ra), ('exhaust', rb)):
        h, x = load(path, st, du)
        r, f0, dep, cr = analyse(x.mean(axis=1).astype(np.float64))
        print('%-26s' % ('REAL  %s %s' % (pos, name)) + ' '.join('%9.1f' % v for v in r) + '  %5.1f  %8.2f  %8.1f' % (f0, dep, cr))
        try:
            r, f0, dep, cr = analyse(synth(pos, name, I[pos]))
            print('%-26s' % ('synth %s %s' % (pos, name)) + ' '.join('%9.1f' % v for v in r) + '  %5.1f  %8.2f  %8.1f' % (f0, dep, cr))
        except FileNotFoundError:
            print('  (no synth render for %s %s)' % (pos, name))
