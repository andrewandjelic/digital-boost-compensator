import json, numpy as np, matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
d = json.load(open('track_dump.json'))
H = np.array(d['H']).reshape(d['gh'], d['gw']); B = d['B']
fig, ax = plt.subplots(2, 1, figsize=(13, 11), gridspec_kw={'height_ratios': [3, 1]})
im = ax[0].imshow(H, extent=[B['x0'], B['x1'], B['z1'], B['z0']], cmap='terrain', vmin=-60, vmax=800)
ax[0].contour(np.linspace(B['x0'], B['x1'], d['gw']), np.linspace(B['z0'], B['z1'], d['gh']), H, levels=range(0, 800, 40), colors='k', linewidths=0.25)
ax[0].plot(d['X'], d['Z'], 'r-', lw=1.2)
if 'TX' in d:                       # the off-road trail, and where the land is under water
    ax[0].plot(d['TX'], d['TZ'], color='orange', lw=1.4)
    ax[0].contourf(np.linspace(B['x0'], B['x1'], d['gw']), np.linspace(B['z0'], B['z1'], d['gh']), H, levels=[-99, d['water']], colors=['#1b4f9c'], alpha=0.8)
s = d['slab']; ax[0].add_patch(plt.Rectangle((s['x0'], s['z0']), s['x1'] - s['x0'], s['z1'] - s['z0'], fill=False, ec='w'))
for b in d['buildings']:
    ax[0].add_patch(plt.Rectangle((b['x0'], b['z0']), b['x1'] - b['x0'], b['z1'] - b['z0'], color='k', alpha=min(1, 0.25 + b['h'] / 100)))
ax[0].set_aspect('equal'); plt.colorbar(im, ax=ax[0], shrink=0.7)
ax[1].plot(np.arange(len(d['E'])) * 8 / 1000, d['E']); ax[1].set_xlabel('km'); ax[1].grid(True)
if 'TE' in d:
    ax[1].plot(np.arange(len(d['TE'])) * 0.0008, d['TE'], color='orange')
plt.tight_layout(); plt.savefig('track_map.png', dpi=80)
