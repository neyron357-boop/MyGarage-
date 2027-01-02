import { normalizePlate, PLATE_NAME } from '../domain/plates';
import type { Plate } from '../domain/types';
import { few, owedWord, partLines, sum2, type Scene, type Story, type StoryCar, type StoryIcon, type StoryStep } from './story';

/*
 * A frame of the owner's video at a moment — one picture for one time, nothing kept between frames. Upper part: the step told now (what,
 * for which car, how much, its paper); lower part, always in its place: the cash in hand and the day drawn as steps — up for what came,
 * down for what went — so where the money went is seen at a glance.
 */
export const W = 1080;
export const H = 1920;
export const FPS = 30;

const C = { bg: '#000000', card: '#1C1C1E', line: '#38383A', ink: '#FFFFFF', dim: '#98989F', faint: '#48484A', in: '#30D158', out: '#FF6B61', inBg: '#12351D', outBg: '#40201E', owe: '#FF9F0A', oweBg: '#3D2A0C', plain: '#D1D1D6', plainBg: '#2C2C2E' };
const FACE = '"Inter Video", "Segoe UI", system-ui, sans-serif';
const PAD = 56;

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Pic = ImageBitmap | HTMLImageElement | HTMLCanvasElement;
export type Pictures = ReadonlyMap<string, Pic>;

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
/** How far along: 0 before `from`, 1 after `dur`. */
const span = (t: number, from: number, dur: number) => clamp((t - from) / dur);
const out3 = (p: number) => 1 - (1 - p) ** 3;
const out5 = (p: number) => 1 - (1 - p) ** 5;
const both = (p: number) => (p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2);
const mixN = (a: number, b: number, p: number) => a + (b - a) * p;

const ICONS: Record<StoryIcon, string[]> = {
  car: ['M5 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0', 'M15 17a2 2 0 1 0 4 0a2 2 0 1 0 -4 0', 'M5 17h-2v-6l2 -5h9l4 5h1a2 2 0 0 1 2 2v4h-2m-4 0h-6m-6 -6h15m-6 0v-5'],
  parts: ['M12 3l8 4.5l0 9l-8 4.5l-8 -4.5l0 -9l8 -4.5', 'M12 12l8 -4.5', 'M12 12l0 9', 'M12 12l-8 -4.5', 'M16 5.25l-8 4.5'],
  tools: ['M7 10h3v-3l-3.5 -3.5a6 6 0 0 1 8 8l6 6a2 2 0 0 1 -3 3l-6 -6a6 6 0 0 1 -8 -8l3.5 3.5'],
  fuel: ['M14 11h1a2 2 0 0 1 2 2v3a1.5 1.5 0 0 0 3 0v-7l-3 -3', 'M4 20v-14a2 2 0 0 1 2 -2h6a2 2 0 0 1 2 2v14', 'M3 20l12 0', 'M18 7v1a1 1 0 0 0 1 1h1', 'M4 11l10 0'],
  person: ['M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0', 'M6 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2'],
  home: ['M5 12l-2 0l9 -9l9 9l-2 0', 'M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-7', 'M9 21v-6a2 2 0 0 1 2 -2h2a2 2 0 0 1 2 2v6'],
  bolt: ['M13 3l0 7l6 0l-8 11l0 -7l-6 0l8 -11'],
  cash: ['M7 15h-3a1 1 0 0 1 -1 -1v-8a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v3', 'M7 10a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v8a1 1 0 0 1 -1 1h-12a1 1 0 0 1 -1 -1l0 -8', 'M12 14a2 2 0 1 0 4 0a2 2 0 0 0 -4 0'],
  wash: ['M7.502 19.423c2.602 2.105 6.395 2.105 8.996 0c2.602 -2.105 3.262 -5.708 1.566 -8.546l-4.89 -7.26c-.42 -.625 -1.287 -.803 -1.936 -.397a1.376 1.376 0 0 0 -.41 .397l-4.893 7.26c-1.695 2.838 -1.035 6.441 1.567 8.546'],
  back: ['M9 14l-4 -4l4 -4', 'M5 10h11a4 4 0 1 1 0 8h-1'],
  receipt: ['M5 21v-16a2 2 0 0 1 2 -2h10a2 2 0 0 1 2 2v16l-3 -2l-2 2l-2 -2l-2 2l-2 -2l-3 2m4 -14h6m-6 4h6m-2 4h2'],
  check: ['M5 12l5 5l10 -10'],
  handed: ['M12 19l0 -14', 'M18 11l-6 -6', 'M6 11l6 -6'],
};

const font = (px: number, weight = 600) => `${weight} ${px}px ${FACE}`;

function text(c: Ctx, s: string, x: number, y: number, px: number, color: string, weight = 600, align: CanvasTextAlign = 'left') {
  c.font = font(px, weight);
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = 'alphabetic';
  c.fillText(s, x, y);
}

/** Cut to the width with «…». */
function cut(c: Ctx, s: string, px: number, weight: number, width: number): string {
  c.font = font(px, weight);
  if (c.measureText(s).width <= width) return s;
  let n = s.length;
  while (n > 1 && c.measureText(s.slice(0, n).trimEnd() + '…').width > width) n--;
  return s.slice(0, n).trimEnd() + '…';
}

/** As large as fits the width, not under `least`. */
function fit(c: Ctx, s: string, px: number, least: number, weight: number, width: number): number {
  c.font = font(px, weight);
  return Math.max(least, Math.min(px, Math.floor((px * width) / Math.max(1, c.measureText(s).width))));
}

/** Lines of a width, no more than `max`; the last one cut. */
function wrap(c: Ctx, s: string, px: number, weight: number, width: number, max: number): string[] {
  c.font = font(px, weight);
  const lines: string[] = [];
  let line = '';
  for (const w of s.split(' ')) {
    const next = line ? `${line} ${w}` : w;
    if (line && c.measureText(next).width > width) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > max) lines.splice(max - 1, lines.length, lines.slice(max - 1).join(' '));
  return lines.map((l) => cut(c, l, px, weight, width));
}

/** A sum with every digit in a cell of its own (it does not tremble as it runs), its fils small. Gives its width; draws only when asked. */
function money(c: Ctx, fils: number, x: number, y: number, px: number, color: string, opts: { sign?: '+' | '−'; dim?: string; align?: 'left' | 'right' | 'center'; draw?: boolean } = {}): number {
  const [whole, cents] = sum2(fils).split('.');
  const head = (opts.sign ?? (fils < 0 ? '−' : '')) + whole;
  const small = Math.round(px * 0.5);
  const widthOf = (s: string, size: number) => {
    c.font = font(size, 700);
    const cell = c.measureText('0').width;
    return [...s].map((ch) => (/\d/.test(ch) ? cell : c.measureText(ch).width + (/[+−]/.test(ch) ? size * 0.1 : 0)));
  };
  const a = widthOf(head, px);
  const b = widthOf(`.${cents}`, small);
  const full = a.reduce((s, w) => s + w, 0) + b.reduce((s, w) => s + w, 0) + px * 0.03;
  if (opts.draw === false) return full;
  let at = opts.align === 'right' ? x - full : opts.align === 'center' ? x - full / 2 : x;
  const put = (s: string, ws: number[], size: number, col: string) => {
    c.font = font(size, 700);
    c.fillStyle = col;
    c.textBaseline = 'alphabetic';
    [...s].forEach((ch, i) => {
      const digit = /\d/.test(ch);
      c.textAlign = digit ? 'center' : 'left';
      c.fillText(ch, digit ? at + ws[i] / 2 : at, y);
      at += ws[i];
    });
  };
  put(head, a, px, color);
  at += px * 0.03;
  put(`.${cents}`, b, small, opts.dim ?? color);
  return full;
}

function box(c: Ctx, x: number, y: number, w: number, h: number, r: number, color: string) {
  c.beginPath();
  c.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
  c.fillStyle = color;
  c.fill();
}

function icon(c: Ctx, name: StoryIcon, cx: number, cy: number, size: number, color: string, bg: string) {
  c.beginPath();
  c.arc(cx, cy, size / 2, 0, Math.PI * 2);
  c.fillStyle = bg;
  c.fill();
  const k = (size * 0.52) / 24;
  c.save();
  c.translate(cx - 12 * k, cy - 12 * k);
  c.scale(k, k);
  c.lineWidth = 1.8;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = color;
  for (const d of ICONS[name]) c.stroke(new Path2D(d));
  c.restore();
}

const signOf = (s: StoryStep) => (!s.fils ? undefined : s.kind === 'in' ? '+' : s.kind === 'out' ? '−' : undefined);
const colorOf = (s: StoryStep) => (s.kind === 'in' ? C.in : s.kind === 'out' ? C.out : s.kind === 'credit' ? C.owe : C.ink);
const bgOf = (s: StoryStep) => (s.kind === 'in' ? C.inBg : s.kind === 'out' ? C.outBg : s.kind === 'credit' ? C.oweBg : C.plainBg);
export const WAY: Record<StoryStep['way'], string> = { cash: 'Cash', card: 'By card', transfer: 'Bank transfer', cheque: 'By cheque', outside: 'Not from the cash box' };

/* ---------- A car: its plate, its photo ---------- */

const PLATE_FACE = '"Oswald Video", "Arial Narrow", sans-serif';
const ARABIC = '"Geeza Pro", "Segoe UI", Tahoma, sans-serif';

/** The number plate as the app draws it (ui `PlateText`: the layout of its emirate), `h` high, its left upper corner at x, y. Gives its width. */
function plate(c: Ctx, of: Plate, x: number, y: number, h: number, draw = true): number {
  const p = normalizePlate(of);
  const e = PLATE_NAME[p.emirate] ? p.emirate : 'DXB';
  const em = h / 1.3;
  const edge = e === 'SHJ' ? em * 0.13 : Math.max(2, em * 0.06);
  const pad = em * 0.42;
  const gap = e === 'DXB' ? em * 0.4 : em * 0.3;
  const mid = y + h / 2;
  // Each piece: how wide it is; drawn with its middle on the plate's.
  const word = (s: string, size: number, face: string, weight: number, color = '#101318') => {
    c.font = `${weight} ${size}px ${face}`;
    const w = c.measureText(s).width;
    return { w, put: (at: number, cy = mid) => {
      c.font = `${weight} ${size}px ${face}`;
      const m = c.measureText(s);
      c.fillStyle = color;
      c.textAlign = 'left';
      c.textBaseline = 'alphabetic';
      c.fillText(s, at, cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    } };
  };
  const num = word(p.number, em, PLATE_FACE, 600);
  const code = p.code ? word(p.code, e === 'DXB' ? em * 0.6 : e === 'AUH' ? em * 0.86 : em, PLATE_FACE, 600, e === 'AUH' ? '#FFFFFF' : undefined) : undefined;
  const lat = word(PLATE_NAME[e].lat, em * (e === 'DXB' ? 0.35 : 0.28), FACE, 700);
  const ar = word(PLATE_NAME[e].ar, em * 0.42, ARABIC, 700);
  const nameW = Math.max(lat.w, ar.w);
  const name = (at: number) => {
    ar.put(at + (nameW - ar.w) / 2, mid - em * 0.2);
    lat.put(at + (nameW - lat.w) / 2, mid + em * 0.27);
  };
  type Piece = { w: number; put: (at: number) => void };
  let side: Piece[];
  if (e === 'DXB') side = [{ w: Math.max(lat.w, code?.w ?? 0), put: (at) => (lat.put(at, code ? mid - em * 0.3 : mid), code?.put(at, mid + em * 0.2)) }];
  else {
    const box0 = em * 0.2;
    const codes: Piece[] = !code ? [] : e === 'AUH' ? [{ w: code.w + box0 * 2 - pad, put: (at) => {
      c.fillStyle = '#C8102E';
      c.beginPath();
      c.roundRect(at - pad + edge, y + edge, code.w + box0 * 2 - edge, h - edge * 2, [h * 0.1, 0, 0, h * 0.1]);
      c.fill();
      code.put(at - pad + box0 + edge / 2);
    } }] : [code];
    side = e === 'RAK' ? [{ w: nameW, put: name }, ...codes] : [...codes, { w: nameW, put: name }];
  }
  const pieces: Piece[] = [...side, num];
  const w = pad * 2 + pieces.reduce((s, q) => s + q.w, 0) + gap * (pieces.length - 1);
  if (!draw) return w;
  box(c, x, y, w, h, h * 0.16, '#101318');
  box(c, x + edge, y + edge, w - edge * 2, h - edge * 2, h * 0.12, '#FFFFFF');
  let at = x + pad;
  for (const q of pieces) {
    q.put(at);
    at += q.w + gap;
  }
  return w;
}

/** A line under a title: the plate, then words — the last of them go first when there is no room. */
function plateLine(c: Ctx, car: StoryCar | undefined, words: (string | undefined)[], x: number, y: number, h: number, px: number, width: number, align: 'left' | 'center' = 'left') {
  const gap = h * 0.36;
  const pw = car?.plate ? plate(c, car.plate, 0, 0, h, false) : 0;
  const room = width - (pw ? pw + gap : 0);
  const list = words.filter((w): w is string => !!w);
  c.font = font(px, 500);
  const long = () => c.measureText(list.join(' · ')).width > room;
  // (bought at one place, owed to a person: who is owed stays — the car's name goes first, its plate says it, then the shop)
  const last = list.length - 1;
  const owed = list[last]?.match(/(?:^| · )(owed to .+)$/)?.[1];
  if (owed && long()) {
    if (pw && last > 0) list.splice(last - 1, 1);
    if (long()) list[list.length - 1] = owed;
  }
  while (list.length > 1 && long()) list.pop();
  // (a sum is never cut in the middle: smaller letters, or not at all)
  if (list.length === 1 && /^Part of/.test(list[0])) {
    px = fit(c, list[0], px, Math.round(px * 0.7), 500, room);
    c.font = font(px, 500);
    if (c.measureText(list[0]).width > room) list.pop();
  }
  const said = list.length && room > px * 3 ? cut(c, list.join(' · '), px, 500, room) : '';
  c.font = font(px, 500);
  const full = pw + (pw && said ? gap : 0) + (said ? c.measureText(said).width : 0);
  let at = align === 'center' ? x - full / 2 : x;
  if (car?.plate) {
    plate(c, car.plate, at, y, h);
    at += pw + gap;
  }
  if (said) text(c, said, at, y + h / 2 + px * 0.36, px, C.dim, 500);
}

/** The photo of a car as a story shows it: a wide one over the step, a small one beside a line. Cut to their shape once (render.ts). */
export const CAR = { w: W - PAD * 2, h: 580 };
export const TILE = 240;
export const heroKey = (src: string) => `car ${src}`;
export const tileKey = (src: string) => `tile ${src}`;

function photo(c: Ctx, img: Pic, x: number, y: number, w: number, h: number, r: number, near = 0) {
  c.save();
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.clip();
  c.imageSmoothingQuality = 'high';
  // (`near`: settles into its place as it appears — then stands still, sharp)
  c.drawImage(img, x - w * near, y - h * near, w * (1 + near * 2), h * (1 + near * 2));
  c.restore();
  // (a dark car on a dark ground ends somewhere)
  c.beginPath();
  c.roundRect(x + 1, y + 1, w - 2, h - 2, r - 1);
  c.strokeStyle = 'rgba(255,255,255,0.12)';
  c.lineWidth = 2;
  c.stroke();
}

/** What stands before a line: the car itself, else what kind of money it is. */
function mark(c: Ctx, s: StoryStep, pics: Pictures, x: number, y: number, size: number) {
  const img = s.car?.photo ? pics.get(tileKey(s.car.photo)) : undefined;
  if (img) photo(c, img, x, y, size, size, size * 0.24);
  else icon(c, s.icon, x + size / 2, y + size / 2, size, colorOf(s), bgOf(s));
}

/* ---------- Upper part ---------- */

const TOP = 206;
const PANEL = 1262;
/** A step without a paper stands in the middle of its room. */
const STAGE = 270;
/** Where a car's photo begins. */
const HERO = 192;

/** Comes in from below, `at` seconds into the scene; goes with its scene. */
function layer(c: Ctx, p: number, dy: number, draw: () => void) {
  if (p <= 0) return;
  c.save();
  c.globalAlpha *= clamp(p * 1.4);
  c.translate(0, (1 - out5(p)) * dy);
  draw();
  c.restore();
}

/** Where the ink of a paper ends (a share of its height): nothing under it is worth looking at. */
const inkEnds = new WeakMap<object, number>();
function inkEnd(img: Pic): number {
  const had = inkEnds.get(img);
  if (had !== undefined) return had;
  const c = new OffscreenCanvas(60, 200).getContext('2d', { willReadFrequently: true })!;
  c.drawImage(img, 0, 0, 60, 200);
  const d = c.getImageData(0, 0, 60, 200).data;
  const at = (x: number, y: number) => d[(y * 60 + x) * 4 + 1];
  let end = 1;
  for (let y = 199; y > 40; y--) {
    let low = 255;
    let high = 0;
    for (let x = 6; x < 54; x++) {
      low = Math.min(low, at(x, y));
      high = Math.max(high, at(x, y));
    }
    if (high - low > 24) {
      end = Math.min(1, (y + 8) / 200);
      break;
    }
  }
  inkEnds.set(img, end);
  return end;
}

/** The room a paper is shown in. */
export const PAPER = { w: W - PAD * 2 - 48, h: 1462 };

function paper(c: Ctx, img: Pic, y: number, h: number, t: number, dur: number) {
  const iw = 'naturalWidth' in img ? img.naturalWidth : img.width;
  const ih = 'naturalHeight' in img ? img.naturalHeight : img.height;
  const x = PAD;
  const w = W - PAD * 2;
  c.save();
  c.beginPath();
  c.roundRect(x, y, w, h, 40);
  c.clip();
  c.fillStyle = C.card;
  c.fillRect(x, y, w, h);
  // A wide one — whole; a tall one — as wide as it can be read, looked down from its head to its total.
  const inner = 24;
  const whole = Math.min((w - inner * 2) / iw, (h - inner * 2) / ih);
  const wide = Math.min((w - inner * 2) / iw, (h * 2.1) / ih);
  const k = Math.max(whole, Math.min(wide, (w * 0.94) / iw));
  const pw = iw * k;
  const ph = ih * k;
  const px = x + (w - pw) / 2;
  const room = Math.max(0, ph * inkEnd(img) + inner * 2 - h);
  const look = room > 0 ? both(span(t, 1.3, Math.max(1.2, dur - 2.6))) : 0;
  const py = ph + inner * 2 > h ? y + inner - room * look : y + (h - ph) / 2;
  c.beginPath();
  c.roundRect(px, py, pw, ph, 10);
  c.clip();
  c.fillStyle = '#FFFFFF';
  c.fillRect(px, py, pw, ph);
  c.imageSmoothingQuality = 'high';
  c.drawImage(img, px, py, pw, ph);
  c.restore();
}

/** Where the step's sum stands (its middle, its size) — from there it goes down to the cash. */
function stepScene(c: Ctx, s: StoryStep, t: number, dur: number, pics: Pictures): { x: number; y: number; px: number } {
  const p = (at: number) => span(t, at, 0.5);
  const col = colorOf(s);
  const imgs = s.docs.map((d) => pics.get(d)).filter((x): x is Pic => !!x);
  const chip = [s.kind === 'credit' ? `On credit · ${owedWord(s)}` : '', s.tag, s.way === 'outside' && s.kind === 'in' ? 'To the owner' : s.way !== 'cash' && s.kind !== 'count' ? WAY[s.way] : ''].filter(Boolean).join(' · ');
  const chipWidth = (words = chip, size = 32) => {
    c.font = font(size, 600);
    return c.measureText(words).width + 48;
  };
  const drawChip = (x: number, y: number, align: 'left' | 'center', words = chip, size = 32) => {
    const w = chipWidth(words, size);
    const x0 = align === 'left' ? x : x - w / 2;
    box(c, x0, y, w, 60, 30, C.plainBg);
    text(c, words, x0 + 24, y + 30 + size * 0.35, size, C.plain);
  };
  if (s.many) return manyScene(c, s, t, dur, pics);
  const hero = !imgs.length && s.car?.photo ? pics.get(heroKey(s.car.photo)) : undefined;
  if (hero) {
    // The car itself: what the money was for is seen before it is read.
    layer(c, p(0), 40, () => {
      photo(c, hero, PAD, HERO, CAR.w, CAR.h, 44, 0.025 * (1 - out3(span(t, 0, 0.9))));
      const [cx, cy, size] = [W - PAD - 92, HERO + CAR.h - 6, 128];
      c.beginPath();
      c.arc(cx, cy, size / 2 + 10, 0, Math.PI * 2);
      c.fillStyle = C.bg;
      c.fill();
      icon(c, s.icon, cx, cy, size, col, bgOf(s));
    });
    const y = HERO + CAR.h;
    const width = W - PAD * 2 - 180;
    const px = fit(c, s.title, 64, 42, 700, width);
    layer(c, p(0.06), 40, () => text(c, cut(c, s.title, px, 700, width), PAD, y + 92, px, C.ink, 700));
    layer(c, p(0.1), 40, () => plateLine(c, s.car, [s.car!.name, s.who], PAD, y + 122, 62, 38, W - PAD * 2));
    const at = y + 334;
    layer(c, p(0.16), 40, () => {
      const w = money(c, s.fils, PAD - 4, at, 148, col, { sign: signOf(s) });
      // (no room beside the sum — under it)
      if (chip) PAD + w + 32 + chipWidth() > W - PAD ? drawChip(PAD, at + 34, 'left') : drawChip(PAD + w + 32, at - 80, 'left');
    });
    return { x: PAD + money(c, s.fils, 0, 0, 148, col, { sign: signOf(s), draw: false }) / 2, y: at, px: 148 };
  }
  if (imgs.length) {
    const left = PAD + 136 + 30;
    const width = W - PAD - left;
    layer(c, p(0), 40, () => mark(c, s, pics, PAD, TOP + 4, 136));
    layer(c, p(0.06), 40, () => {
      const px = fit(c, s.title, 54, 44, 700, width);
      text(c, cut(c, s.title, px, 700, width), left, TOP + (s.sub || s.car?.plate ? 56 : 90), px, C.ink, 700);
      if (s.car?.plate) return plateLine(c, s.car, [s.car.name, s.who], left, TOP + 80, 54, 34, width);
      // Too long for its line — the shop goes first (it is on its paper), then the letters are smaller.
      const words = s.sub.split(' · ');
      c.font = font(36, 500);
      while (words.length > 2 && c.measureText(words.join(' · ')).width > width) words.pop();
      const sub = words.join(' · ');
      const size = Math.max(30, Math.min(36, Math.floor((36 * width) / Math.max(1, c.measureText(sub).width))));
      if (sub) text(c, cut(c, sub, size, 500, width), left, TOP + 116, size, C.dim, 500);
    });
    const y = TOP + 268;
    const wide = (px: number) => money(c, s.fils, 0, 0, px, col, { sign: signOf(s), draw: false });
    let px = 118;
    while (chip && px > 84 && wide(px) + 32 + chipWidth() > W - PAD * 2) px -= 2;
    layer(c, p(0.12), 40, () => {
      const w = money(c, s.fils, PAD, y, px, col, { sign: signOf(s) });
      if (!chip) return;
      // (no room for all of it: the car is on its line anyway; then smaller letters — a sum is not cut)
      const room = W - PAD * 2 - w - 32 - 48;
      const said = chip.split(' · ');
      while (said.length > 1 && chipWidth(said.join(' · '), 24) - 48 > room) said.splice(said.includes('This car') ? said.indexOf('This car') : said.length - 1, 1);
      const words = said.join(' · ');
      const size = fit(c, words, 32, 24, 600, room);
      drawChip(PAD + w + 32, y - 64, 'left', cut(c, words, size, 600, room), size);
    });
    const top = TOP + 316;
    const each = dur / imgs.length;
    const n = Math.min(imgs.length - 1, Math.floor(t / each));
    layer(c, n ? span(t, n * each, 0.45) : p(0.35), 90, () => paper(c, imgs[n], top, PANEL - 40 - top, t - n * each, each));
    return { x: PAD + wide(px) / 2, y, px };
  }
  const mid = W / 2;
  layer(c, p(0), 50, () => icon(c, s.icon, mid, STAGE + 200, 208, col, bgOf(s)));
  const lines = wrap(c, s.title, 68, 700, W - PAD * 2 - 40, 2);
  layer(c, p(0.06), 50, () => lines.forEach((l, i) => text(c, l, mid, STAGE + 412 + i * 82, 68, C.ink, 700, 'center')));
  const y0 = STAGE + 412 + (lines.length - 1) * 82;
  // The car on its line, the person or the shop on theirs.
  const words = s.sub.split(' · ');
  const plated = !!s.car?.plate;
  const subs = plated ? [''] : (words.length > 2 ? [words.slice(0, -1).join(' · '), words[words.length - 1]] : s.sub ? [s.sub] : []).map((l) => cut(c, l, 42, 500, W - PAD * 2 - 40));
  if (plated) layer(c, p(0.1), 50, () => plateLine(c, s.car, [s.car!.name, s.who], mid, y0 + 34, 64, 40, W - PAD * 2, 'center'));
  else if (subs.length) layer(c, p(0.1), 50, () => subs.forEach((l, i) => text(c, l, mid, y0 + 74 + i * 56, 42, C.dim, 500, 'center')));
  const y = y0 + (plated ? 24 : 0) + (subs.length ? 74 + (subs.length - 1) * 56 : 0) + 196;
  layer(c, p(0.16), 50, () => {
    money(c, s.fils, mid, y, 152, col, { sign: signOf(s), align: 'center' });
    if (chip) drawChip(mid, y + 52, 'center');
    if (s.kind === 'count') {
      const d = s.diffFils ?? 0;
      text(c, d ? `${d < 0 ? 'Short' : 'Over'} ${sum2(d)}` : 'Matches the books', mid, y + 84, 42, d ? C.out : C.in, 600, 'center');
    }
  });
  return { x: mid, y, px: 152 };
}

/** Several told as one: their sum, and under it what it is made of — a line each, with what was left after it. */
function manyScene(c: Ctx, s: StoryStep, t: number, dur: number, pics: Pictures): { x: number; y: number; px: number } {
  const p = (at: number) => span(t, at, 0.5);
  const col = colorOf(s);
  const lines = partLines(s);
  const n = lines.length;
  const room = PANEL - 40 - (TOP + 236);
  const rowH = Math.min(n > 7 ? 80 : n > 4 ? 142 : 158, (room - 24) / n);
  const two = rowH > 84;
  const listH = rowH * n + 24;
  const top = TOP + 236 + Math.min(80, Math.max(0, room - listH) * 0.25);
  // The sum on the left, what it is on the right of it.
  const y = top - 62;
  const sign = signOf(s);
  const { inFils, outFils, parts } = s.many!;
  const mixed = !!inFils && !!outFils;
  const flows = (x: number, at: number, size: number, draw = true) => {
    const a = money(c, inFils, x, at, size, C.in, { sign: '+', draw });
    return a + size * 0.6 + money(c, outFils, x + a + size * 0.6, at, size, C.out, { sign: '−', draw });
  };
  // (paid one way, and no room to say it on each line — here)
  const way = s.kind === 'credit' ? owedWord(s) : !two && s.way !== 'cash' && parts.every((q) => q.way === s.way) ? WAY[s.way] : '';
  c.font = font(34, 700);
  const titleW = c.measureText(s.title).width;
  c.font = font(34, 500);
  const beside = Math.max(titleW, c.measureText(way).width, mixed ? flows(0, 0, 34, false) : 0);
  const wide = (size: number) => money(c, s.fils, 0, 0, size, col, { sign, draw: false });
  let px = 128;
  while (px > 84 && wide(px) + 36 + beside > W - PAD * 2) px -= 2;
  const w = wide(px);
  layer(c, p(0), 40, () => money(c, s.fils, PAD - 4, y, px, col, { sign }));
  layer(c, p(0.06), 40, () => {
    const x = PAD + w + 36;
    const width = W - PAD - x;
    const size = fit(c, s.title, 46, 34, 700, width);
    text(c, cut(c, s.title, size, 700, width), x, y - (mixed || way ? 50 : 24), size, C.ink, 700);
    if (mixed) flows(x, y - 2, Math.min(34, Math.floor((34 * width) / flows(0, 0, 34, false))));
    else if (way) {
      const q = fit(c, way, 34, 26, 500, width);
      text(c, cut(c, way, q, 500, width), x, y - 2, q, C.dim, 500);
    }
  });
  layer(c, p(0.12), 50, () => box(c, PAD, top, W - PAD * 2, listH, 40, C.card));
  // What is left after it: under its sum, or — many of them — a column of its own.
  const afterOf = (st: StoryStep | undefined) => (st?.kind === 'credit' ? owedWord(st).toLowerCase() : st?.cashFils === undefined ? '' : st.earlier ? `${sum2(st.earlier)} from earlier` : `${st.cashFils < 0 ? '−' : ''}${sum2(st.cashFils)} left`);
  const sumsW = two ? 0 : Math.max(...lines.map((l) => money(c, l.fils, 0, 0, 34, C.ink, { sign: '−', draw: false })));
  c.font = font(26, 500);
  const aftersW = two ? 0 : Math.max(...lines.map((l) => c.measureText(afterOf(l.step)).width));
  const each = Math.min(0.32, Math.max(0.08, (dur * 0.45) / n));
  lines.forEach((l, i) =>
    layer(c, p(0.28 + i * each), 26, () => {
      const y0 = top + 12 + i * rowH;
      const x = PAD + 26;
      const right = W - PAD - 30;
      if (i) {
        c.fillStyle = C.line;
        c.fillRect(x, y0 - 1, right - x, 2);
      }
      const tone = l.kind === 'in' ? C.in : l.kind === 'credit' ? C.owe : C.out;
      const lineSign = l.kind === 'in' ? '+' : l.kind === 'credit' ? undefined : '−';
      const st = l.step;
      const size = two ? Math.round(Math.min(46, rowH * 0.36)) : 34;
      const aw = money(c, l.fils, 0, 0, size, tone, { sign: lineSign, draw: false });
      const tile = two ? rowH - 34 : 44;
      if (st) mark(c, st, pics, x, y0 + (rowH - tile) / 2, tile);
      const left = x + (st ? tile + (two ? 24 : 18) : 0);
      const width = right - aw - 28 - left;
      const past = st && st.way !== 'cash' && st.kind !== 'count' ? WAY[st.way] : undefined;
      if (!two) {
        const base = y0 + rowH / 2 + 11;
        money(c, l.fils, right, base, size, tone, { sign: lineSign, align: 'right' });
        // (the plate stays whatever the words are; no plate — the car's name)
        const after = afterOf(st);
        if (after) text(c, after, right - sumsW - 24, base - 1, 26, C.dim, 500, 'right');
        const room = right - sumsW - (aftersW ? aftersW + 24 : 0) - 24 - left;
        const pw = st?.car?.plate ? plate(c, st.car.plate, 0, 0, 40, false) + 16 : 0;
        const tpx = fit(c, l.title, 32, 27, 600, room - pw);
        const title = cut(c, l.title, tpx, 600, room - pw);
        text(c, title, left, base, tpx, C.ink, 600);
        const used = c.measureText(title).width + 16;
        if (st?.car?.plate) plate(c, st.car.plate, left + used, y0 + (rowH - 40) / 2, 40);
        else if (st && (st.car?.name || st.who) && room - used > 120) text(c, cut(c, (st.car?.name || st.who)!, 28, 500, room - used), left + used, base, 28, C.dim, 500);
        return;
      }
      const small = Math.round(Math.max(27, rowH * 0.215));
      const part = st?.tag?.match(/Part of [\d,.]+/)?.[0];
      const sub = !!(st?.car || st?.who || past || part);
      const after = afterOf(st);
      const base = y0 + rowH * 0.42;
      const low = y0 + rowH * 0.77;
      money(c, l.fils, right, after ? base : y0 + rowH / 2 + size * 0.36, size, tone, { sign: lineSign, align: 'right' });
      let taken = aw;
      if (after) {
        c.font = font(small, 500);
        taken = Math.max(aw, c.measureText(after).width);
        text(c, after, right, low, small, C.dim, 500, 'right');
      }
      const tpx = fit(c, l.title, Math.round(Math.min(42, rowH * 0.33)), 30, 600, width);
      text(c, cut(c, l.title, tpx, 600, width), left, sub ? base : y0 + rowH / 2 + tpx * 0.36, tpx, C.ink, 600);
      const h = Math.round(small * 1.42);
      if (sub) plateLine(c, st!.car, [part, past, st!.car?.name, st!.who], left, low - small * 0.36 - h / 2, h, small, right - taken - 28 - left);
    }),
  );
  return { x: PAD + w / 2, y, px };
}

/** Whole from its first frame: that frame is the video's picture in the chat. */
function introScene(c: Ctx, s: Story, pics: Pictures) {
  const mid = W / 2;
  const hero = s.car?.photo ? pics.get(heroKey(s.car.photo)) : undefined;
  if (hero) {
    photo(c, hero, PAD, HERO, CAR.w, CAR.h, 44);
    const y = HERO + CAR.h;
    text(c, s.kicker, PAD, y + 82, 42, C.dim, 600);
    const px = fit(c, s.head, 116, 72, 700, W - PAD * 2);
    text(c, s.head, PAD - 2, y + 204, px, C.ink, 700);
    plateLine(c, s.car, [s.car!.name, s.who], PAD, y + 246, 66, 40, W - PAD * 2);
    text(c, s.date, PAD, y + 382, 42, C.dim, 500);
    return;
  }
  text(c, s.kicker, mid, TOP + 330, 44, C.dim, 600, 'center');
  c.font = font(148, 700);
  const px = Math.min(148, Math.floor((148 * (W - PAD * 2)) / Math.max(1, c.measureText(s.head).width)));
  text(c, s.head, mid, TOP + 490, px, C.ink, 700, 'center');
  text(c, s.date, mid, TOP + 580, 52, C.dim, 500, 'center');
  if (s.car?.plate) plateLine(c, s.car, [s.car.name, s.who], mid, TOP + 622, 66, 42, W - PAD * 2, 'center');
  else if (s.sub) text(c, cut(c, s.sub, 42, 500, W - PAD * 2), mid, TOP + 656, 42, C.dim, 500, 'center');
}

function outroScene(c: Ctx, s: Story, t: number, voice: number) {
  // The sum of the day, a line at a time, as the voice says it.
  const rows = s.sums.map((r) => ({ label: r.label, fils: r.fils, sign: r.tone === 'in' ? ('+' as const) : r.tone === 'out' ? ('−' as const) : undefined, color: r.tone === 'in' ? C.in : r.tone === 'out' ? C.out : C.ink }));
  const line = rows.length > 4 ? 70 : 82;
  const step = Math.min(0.9, (voice * 0.5) / (rows.length + 1));
  let y = TOP + 70;
  rows.forEach((r, i) =>
    layer(c, span(t, 0.2 + i * step, 0.5), 40, () => {
      text(c, r.label, PAD, y + i * line, line > 80 ? 44 : 40, C.dim, 500);
      money(c, r.fils, W - PAD, y + i * line, line > 80 ? 60 : 52, r.color, { sign: r.fils ? r.sign : undefined, align: 'right' });
    }),
  );
  y += rows.length * line + (line > 80 ? 0 : 12);
  layer(c, span(t, 0.2 + rows.length * step, 0.5), 40, () => {
    c.fillStyle = C.line;
    c.fillRect(PAD, y - 50, W - PAD * 2, 3);
    text(c, s.leftLabel, PAD, y + 42, 52, C.ink, 700);
    money(c, s.endFils, W - PAD, y + 42, 84, C.ink, { align: 'right', dim: C.dim });
  });
  y += 136;
  const from = 0.4 + (rows.length + 1) * step;
  for (const note of s.notes.slice(0, 2)) {
    const at = y;
    layer(c, span(t, from, 0.5), 30, () => {
      const px = fit(c, note, 36, 26, 500, W - PAD * 2);
      text(c, cut(c, note, px, 500, W - PAD * 2), PAD, at, px, C.dim, 500);
    });
    y += 50;
  }
  if (s.notes.length) y -= 14;
  const top0 = y + (s.notes.length ? 24 : 0);
  // What is owed: two in a row.
  const owes = s.owes ?? [];
  const half = (W - PAD * 2 - 48) / 2;
  owes.forEach((o, i) =>
    layer(c, span(t, from + 0.05 + i * 0.1, 0.5), 30, () => {
      const x = PAD + (i % 2) * (half + 48);
      const at = top0 + Math.floor(i / 2) * 54;
      const sum = money(c, o.fils, x + half, at, 38, o.tone === 'we' ? C.owe : C.ink, { align: 'right' });
      const px = fit(c, o.label, 34, 26, 500, half - sum - 16);
      text(c, cut(c, o.label, px, 500, half - sum - 16), x, at, px, C.dim, 500);
    }),
  );
  y += Math.ceil(owes.length / 2) * 54 + (owes.length && s.notes.length ? 10 : 0);
  // (each by its name while they fit: «The rest» says nothing)
  const space = PANEL - 34 - y - 96;
  const cols = s.went.length > Math.floor(space / 66) ? 2 : 1;
  const went = cols > 1 ? few(s.went, Math.max(2, 2 * Math.floor(space / 40))) : s.went;
  if (!went.length) return;
  layer(c, span(t, from + 0.1, 0.5), 30, () => text(c, 'Where it went', PAD, y + 46, 42, C.ink, 700));
  y += 96;
  if (cols > 1) {
    const rows = Math.ceil(went.length / 2);
    const h = Math.min(62, space / rows);
    const w = (W - PAD * 2 - 48) / 2;
    went.forEach((g, i) =>
      layer(c, span(t, from + 0.25 + i * 0.1, 0.5), 30, () => {
        const x = PAD + Math.floor(i / rows) * (w + 48);
        const at = y + (i % rows) * h + 24;
        const sum = money(c, g.fils, x + w, at, 36, C.ink, { align: 'right', dim: C.dim });
        text(c, cut(c, g.label, 32, 500, w - sum - 16), x, at, 32, C.plain, 500);
      }),
    );
    return;
  }
  const most = Math.max(...went.map((g) => g.fils), 1);
  const room = Math.min(98, (PANEL - 34 - y) / went.length);
  const tight = room < 80;
  went.forEach((g, i) =>
    layer(c, span(t, from + 0.25 + i * 0.12, 0.5), 30, () => {
      const at = y + i * room;
      text(c, cut(c, g.label, 38, 500, 640), PAD, at + 24, tight ? 34 : 38, C.plain, 500);
      money(c, g.fils, W - PAD, at + 24, tight ? 38 : 42, C.ink, { align: 'right', dim: C.dim });
      box(c, PAD, at + (tight ? 38 : 46), W - PAD * 2, tight ? 8 : 12, 6, C.plainBg);
      box(c, PAD, at + (tight ? 38 : 46), Math.max(12, (W - PAD * 2) * (g.fils / most) * out3(span(t, from + 0.35 + i * 0.12, 0.8))), tight ? 8 : 12, 6, C.out);
    }),
  );
}

/* ---------- Lower part: the cash in hand ---------- */

function cashPanel(c: Ctx, s: Story, scenes: Scene[], t: number) {
  const x = 32;
  const w = W - 64;
  const h = H - PANEL - 96;
  box(c, x, PANEL, w, h, 52, C.card);
  const cash = s.steps.map((st, i) => ({ st, scene: scenes[i + 1] })).filter((q) => q.st.cashFils !== undefined && (q.st.kind !== 'count' || !!q.st.diffFils));
  const LAND = 0.4;

  // The figure: runs from what it was to what it is as the money lands.
  let shown = s.startFils;
  let before = s.startFils;
  let glow = 0;
  let tint = C.ink;
  for (const { st, scene } of cash) {
    const p = out3(span(t, scene.landAt + LAND, 0.7));
    if (p <= 0) break;
    shown = mixN(before, st.cashFils!, p);
    before = st.cashFils!;
    glow = 1 - span(t, scene.landAt + LAND + 0.7, 0.6);
    tint = (st.kind === 'count' ? (st.diffFils ?? 0) > 0 : st.kind === 'in') ? C.in : C.out;
  }
  text(c, s.panel, x + 44, PANEL + 78, 40, C.dim, 600);
  const color = glow > 0 ? tint : C.ink;
  money(c, Math.round(shown), x + 40, PANEL + 208, 128, C.ink, { dim: C.dim });
  if (glow > 0) {
    c.save();
    c.globalAlpha = glow;
    money(c, Math.round(shown), x + 40, PANEL + 208, 128, color, { dim: color });
    c.restore();
  }

  // The day as steps.
  const levels = [s.startFils, ...cash.map((q) => q.st.cashFils!), s.endFils, 0];
  const top = Math.max(...levels, 1);
  const low = Math.min(...levels, 0);
  const y0 = PANEL + 268;
  const y1 = PANEL + h - 74;
  const yOf = (f: number) => y1 - ((f - low) / (top - low)) * (y1 - y0);
  const n = cash.length + 2;
  const inner = w - 88;
  const gap = Math.min(14, (inner / n) * 0.16);
  const bw = Math.min(120, (inner - gap * (n - 1)) / n);
  const xOf = (i: number) => x + 44 + i * ((inner - bw) / (n - 1));
  c.fillStyle = C.line;
  c.fillRect(x + 44, yOf(0), inner, 2);
  const told = cash.filter((q) => t >= q.scene.landAt + LAND).length;
  const all = span(t, scenes[scenes.length - 1].at, 0.5);
  const bar = (i: number, a: number, b: number, change: string | undefined, p: number) => {
    if (p <= 0) return;
    c.save();
    c.globalAlpha *= clamp(p * 3);
    const bright = i === told ? 1 : Math.max(all, i === told - 1 ? 1 - span(t, cash[told - 1].scene.landAt + LAND, 0.4) : 0);
    // What stayed: a column from nothing up; what came or went: the piece on its top.
    const zero = yOf(0);
    const keep = change ? yOf(Math.min(a, b)) : mixN(zero, yOf(b), p);
    c.beginPath();
    c.roundRect(xOf(i), Math.min(keep, zero), bw, Math.max(2, Math.abs(zero - keep)), Math.min(8, bw / 5));
    c.fillStyle = C.faint;
    c.fill();
    c.globalAlpha *= bright;
    c.fillStyle = C.plain;
    c.fill();
    c.restore();
    if (!change) return;
    c.save();
    c.globalAlpha *= 0.55 + 0.45 * bright;
    const ya = yOf(a);
    const yb = mixN(ya, yOf(b), p);
    const hh = Math.max(8, Math.abs(yb - ya));
    box(c, xOf(i), Math.min(ya, yb) - (hh > Math.abs(yb - ya) ? hh - Math.abs(yb - ya) : 0) - 3, bw, hh, Math.min(8, bw / 5, hh / 2), change);
    c.restore();
  };
  bar(0, 0, s.startFils, undefined, 0.35 + 0.65 * out3(span(t, 0.4, 0.9)));
  let prev = s.startFils;
  cash.forEach(({ st, scene }, i) => {
    bar(i + 1, prev, st.cashFils!, st.cashFils! >= prev ? C.in : C.out, out3(span(t, scene.landAt + LAND, 0.6)));
    prev = st.cashFils!;
  });
  const end = scenes[scenes.length - 1];
  const pe = out3(span(t, end.at + 0.3, 0.8));
  bar(n - 1, 0, s.endFils, undefined, pe);
  text(c, s.ends[0], xOf(0), y1 + 46, 30, C.dim, 500);
  if (pe > 0) {
    c.save();
    c.globalAlpha = pe;
    text(c, s.ends[1], xOf(n - 1) + bw, y1 + 46, 30, C.dim, 500, 'right');
    c.restore();
  }
}

export function drawFrame(c: Ctx, s: Story, scenes: Scene[], total: number, t: number, pics: Pictures) {
  c.save();
  c.globalAlpha = 1;
  c.fillStyle = C.bg;
  c.fillRect(0, 0, W, H);

  const k = scenes.findIndex((q) => t < q.at + q.dur);
  const q = scenes[k < 0 ? scenes.length - 1 : k];
  const date = (q.step !== undefined && s.steps[q.step].day) || s.date;
  c.font = font(34, 500);
  const name = Math.min(560, W - PAD * 2 - c.measureText(date).width - 24);
  text(c, date, W - PAD, 112, 34, C.dim, 500, 'right');
  text(c, cut(c, s.garage, 34, 600, name), PAD, 112, 34, C.dim, 600);
  // How far the story is: a part a scene.
  const gap = 8;
  const each = (W - PAD * 2 - gap * (scenes.length - 1)) / scenes.length;
  scenes.forEach((q, i) => {
    const x = PAD + i * (each + gap);
    box(c, x, 142, each, 6, 3, C.plainBg);
    const p = span(t, q.at, q.dur);
    if (p > 0) box(c, x, 142, Math.max(6, each * p), 6, 3, C.plain);
  });

  cashPanel(c, s, scenes, t);

  const local = t - q.at;
  c.save();
  if (q.kind !== 'outro') {
    const gone = span(t, q.at + q.dur - 0.22, 0.22);
    c.globalAlpha = 1 - gone;
    c.translate(0, -30 * gone);
  }
  if (q.kind === 'intro') introScene(c, s, pics);
  else if (q.kind === 'outro') outroScene(c, s, local, total - q.at - 2.6);
  else {
    const st = s.steps[q.step!];
    const from = stepScene(c, st, local, q.dur, pics);
    // The sum goes down into the cash in hand.
    const fly = span(t, q.landAt, 0.42);
    if (st.cashFils !== undefined && st.kind !== 'count' && fly > 0 && fly < 1) {
      const e = both(fly);
      const px = mixN(from.px, 72, e);
      c.save();
      c.globalAlpha *= fly > 0.8 ? (1 - fly) * 5 : 1;
      money(c, st.fils, mixN(from.x, 260, e), mixN(from.y, PANEL + 190, e), px, colorOf(st), { sign: signOf(st), align: 'center' });
      c.restore();
    }
  }
  c.restore();
  c.restore();
}
