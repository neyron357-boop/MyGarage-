"""Звуки ролика — синтез (без чужих записей). python3 sfx.py → build/sfx/*.wav, 48 кГц моно."""
import os, wave
import numpy as np
SR = 48000
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'build', 'sfx')
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(7)
T = lambda s: np.arange(int(SR * s)) / SR
def band(x, lo, hi):
    X = np.fft.rfft(x); f = np.fft.rfftfreq(len(x), 1 / SR)
    X *= 1 / (1 + (lo / np.maximum(f, 1)) ** 4) / (1 + (f / hi) ** 4)
    return np.fft.irfft(X, len(x))
def save(name, x, peak=0.8):
    x = np.asarray(x) / (np.abs(x).max() + 1e-9) * peak
    n = min(len(x), 240); x[-n:] *= np.linspace(1, 0, n)
    with wave.open(f'{OUT}/{name}.wav', 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x * 32767).astype('<i2').tobytes())
def glide(f0, f1, s, k): t = T(s); f = f1 + (f0 - f1) * np.exp(-t * k); return np.sin(2 * np.pi * np.cumsum(f) / SR)
t = T(.07); save('tap', glide(1500, 700, .07, 90) * np.exp(-t * 85) + .35 * band(rng.normal(size=len(t)), 2500, 9000) * np.exp(-t * 300))
t = T(.045); save('key', .7 * band(rng.normal(size=len(t)), 1800, 6000) * np.exp(-t * 190) + .5 * np.sin(2 * np.pi * 420 * t) * np.exp(-t * 150))
def whoosh(s, lo, hi, peak):
    n = rng.normal(size=int(SR * s)); t = np.linspace(0, 1, len(n)); e = np.where(t < peak, (t / peak) ** 2.2, ((1 - t) / (1 - peak)) ** 1.8)
    a, b, c = band(n, lo, lo * 3), band(n, lo * 2, hi * .6), band(n, hi * .5, hi)
    m = np.clip(1 - np.abs(t - peak) * 2.2, 0, 1); return (a * (1 - m * .5) + b * m + c * m ** 3 * .6) * e
save('whoosh', whoosh(.5, 250, 5000, .45)); save('swish', whoosh(.26, 600, 7500, .4)); save('riser', whoosh(1.15, 180, 6500, .96))
t = T(1.0); save('hit', np.tanh(2.6 * glide(150, 42, 1.0, 26) * np.exp(-t * 5.2)) + .5 * band(rng.normal(size=len(t)), 300, 3500) * np.exp(-t * 42) + .5 * band(np.sin(2 * np.pi * 520 * t) + .7 * np.sin(2 * np.pi * 930 * t), 300, 2500) * np.exp(-t * 26), .92)
t = T(.3); c = lambda d: np.where(t >= d, band(rng.normal(size=len(t)), 1500, 8500) * np.exp(-np.maximum(t - d, 0) * 130), 0); save('shutter', c(0) + .8 * c(.075) + .25 * c(.1))
t = T(.6); save('ok', sum(np.where(t >= d, np.sin(2 * np.pi * f * (t - d)) * np.exp(-np.maximum(t - d, 0) * 11) * np.clip((t - d) / .004, 0, 1), 0) for d, f in ((0, 880), (.085, 1318.5))))
t = T(1.1); r = sum(a * np.sin(2 * np.pi * f * t) * np.exp(-t * k) for f, a, k in ((2093, 1, 5), (3136, .7, 6), (4186, .5, 8), (5274, .25, 11))); r2 = np.concatenate([np.zeros(int(.09 * SR)), r])[:len(r)]
save('cash', .55 * r + r2 + 1.2 * band(rng.normal(size=len(t)), 2000, 7000) * np.exp(-t * 60))
t = T(.5); save('paper', band(rng.normal(size=len(t)), 1800, 9000) * (np.exp(-((t - .1) / .06) ** 2) + .7 * np.exp(-((t - .26) / .08) ** 2)) * (1 + .5 * np.sin(2 * np.pi * 43 * t)))
t = T(.42); save('marker', band(rng.normal(size=len(t)), 1200, 4200) * np.clip(t / .04, 0, 1) * np.clip((.42 - t) / .1, 0, 1) * (1 + .35 * np.sin(2 * np.pi * 29 * t)))
t = T(.12); save('pop', glide(420, 900, .12, 40) * np.exp(-t * 42))
t = T(.62); save('buzz', band(np.sign(np.sin(2 * np.pi * 172 * t)) * .5 * (np.sin(2 * np.pi * 21 * t) > -.2) * np.clip((.6 - t) / .05, 0, 1) + .3 * np.sin(2 * np.pi * 86 * t), 90, 1800))
t = T(.9); save('ding', sum(np.where(t >= d, np.sin(2 * np.pi * f * (t - d)) * np.exp(-np.maximum(t - d, 0) * 7) * np.clip((t - d) / .003, 0, 1), 0) for d, f in ((0, 1046.5), (.11, 1568), (.22, 2093))))
print(sorted(os.listdir(OUT)))
# звуки этого ролика: скрип тормоза, перемотка, звонок телефона, проход луча, тиканье счётчика
t = T(.95); f = 2350 + 130 * np.sin(2 * np.pi * 5.5 * t) - 260 * t; e = np.clip(t / .12, 0, 1) * np.clip((.95 - t) / .3, 0, 1); save('squeal', (np.sin(2 * np.pi * np.cumsum(f) / SR) + .5 * np.sin(4 * np.pi * np.cumsum(f) / SR) + .25 * band(rng.normal(size=len(t)), 1800, 5200)) * e * (.75 + .25 * np.sin(2 * np.pi * 31 * t)))
t = T(.95); k = t / .95; save('rewind', band(rng.normal(size=len(t)), 500, 6000) * (.4 + .6 * (np.sin(2 * np.pi * np.cumsum(10 + 34 * k) / SR) > 0)) * np.sin(np.pi * k) ** .6 + .3 * np.sin(2 * np.pi * np.cumsum(300 + 1500 * k) / SR) * np.sin(np.pi * k))
t = T(1.3); g = ((t % .65) < .42) * 1.0; save('ring', (np.sin(2 * np.pi * 1047 * t) * ((t * 14 % 1) < .5) + np.sin(2 * np.pi * 1319 * t) * ((t * 14 % 1) >= .5)) * np.convolve(g, np.ones(300) / 300, 'same'))
t = T(1.6); save('scan', (np.sin(2 * np.pi * np.cumsum(420 + 520 * t / 1.6) / SR) * .5 + band(rng.normal(size=len(t)), 2500, 7000) * .5) * np.sin(np.pi * t / 1.6) ** 1.5)
t = T(.03); save('tick', np.sin(2 * np.pi * 2600 * t) * np.exp(-t * 260))
