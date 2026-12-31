"""Фон assets/photos/desk.jpg → build/plate.webp: зелёные экраны монитора и телефона становятся дырками, углы — edit/plate.json (в кадре 1080×1920)."""
import json, os
import numpy as np
from PIL import Image, ImageFilter
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
a = np.asarray(Image.open(f'{D}/assets/photos/desk.jpg').convert('RGB')).astype(float)
r, g, b = a[..., 0], a[..., 1], a[..., 2]; m = np.maximum(r, b); k = np.clip((g - m - 30) / 110, 0, 1)
hard = k > .5; H, W = hard.shape; sp = int(H * .625)  # выше — монитор, ниже — телефон
def quad(y0, y1):
    ys, xs = np.nonzero(hard[y0:y1]); ys = ys + y0; P = np.stack([xs, ys], 1).astype(float); y_lo, y_hi, x_lo, x_hi = ys.min(), ys.max(), xs.min(), xs.max()
    def side(f, lo, hi, ax):  # прямая по краю: середина стороны, без скруглений
        q = [(f(P[P[:, 1 - ax] == v][:, ax]), v) for v in range(int(lo), int(hi), 8) if (P[:, 1 - ax] == v).any()]; v = np.array(q); c = np.polyfit(v[:, 1], v[:, 0], 1); return c
    dy, dx = y_hi - y_lo, x_hi - x_lo
    L, R = (side(f, y_lo + dy * .2, y_hi - dy * .2, 0) for f in (np.min, np.max)); B = side(np.max, x_lo + dx * .2, x_hi - dx * .2, 1); T = side(np.min, x_lo + dx * .1, x_lo + dx * .22, 1) if y0 else side(np.min, x_lo + dx * .2, x_hi - dx * .2, 1)
    if y0: T = np.array([B[0], np.median([y - B[0] * x for x, y in [(x, P[P[:, 0] == x][:, 1].min()) for x in list(range(int(x_lo + dx * .14), int(x_lo + dx * .2))) + list(range(int(x_hi - dx * .2), int(x_hi - dx * .14)))]])])
    def x2(v, h): x = (v[0] * h[1] + v[1]) / (1 - v[0] * h[0]); return [round(x * 1080 / W, 2), round((h[0] * x + h[1]) * 1080 / W, 2)]
    return [x2(L, T), x2(R, T), x2(R, B), x2(L, B)]
q = dict(pc=quad(0, sp), phone=quad(sp, H)); json.dump(q, open(f'{D}/edit/plate.json', 'w')); print(q)
al = Image.fromarray(((1 - k) * 255).astype('uint8')).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1))
g2 = np.minimum(g, np.where(k > 0, m, g)); o = np.dstack([r, g2, b]).clip(0, 255).astype('uint8')
im = Image.fromarray(o); im.putalpha(al); im.save(f'{D}/build/plate.webp', quality=94, method=4)
