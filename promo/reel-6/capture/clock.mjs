// Часы сервера на съёмке: сдвиг лежит в файле PROMO_SHIFT — те же «11:20», что у телефонов; «прошло четыре часа» — новая цифра в файле.
import fs from 'node:fs';
const R = Date, f = process.env.PROMO_SHIFT; let ms = 0, at = 0;
const shift = () => { const n = R.now(); if (n - at > 60) { at = n; try { ms = Number(fs.readFileSync(f, 'utf8')) || 0; } catch {} } return ms; };
globalThis.Date = class extends R { constructor(...a) { a.length ? super(...a) : super(R.now() + shift()); } static now() { return R.now() + shift(); } };
