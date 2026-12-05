import type { Line, Page, Worker as OcrWorker } from 'tesseract.js';
import { db, uid } from '../db/db';
import type { Vehicle } from '../domain/types';
import { aiReadVinLater } from './ai';
import { fitCode39Row, readBarcodeRow, runsOf, vinOfBarcode } from '../domain/barcode';
import { FONT_SAMPLES } from '../domain/vinGlyphBook';
import { keep, opened, piecesOf, readPieces, spacedOut, unkeep, unlike, type KeptSample, type Pieces, type Sample } from '../domain/vinGlyphs';
import { vinRows } from '../domain/vinRows';
import { checkDigitOk, fixByCheckDigit, isVin, mulkiyaYear, pickVin, plainReads, readingsNear, shapesDisagree, solveVin, VIN_CHARS, vinChars, vinsInText, vinsRead, voteVin, type VinPick, type VinRead } from '../domain/vin';
import { aiVinOfMedia, aiVinOfPhoto } from './vinAi';
import { aiTrust } from './aiTrust';
import { mulkiyaOf, vinPhotoOf } from './cover';
import { mediaBlob } from './media';

/*
 * A car's VIN and model year read off its photos — the VIN plate and the Mulkiya — on the phone itself
 * (Tesseract; its engine and English model are the app's own files: it reads offline and no photo leaves the
 * phone). Each photo is read the way a careful person reads it:
 *   - a VIN plate or label: its lines of text found by their outlines (the glass, dust, glare and hand around them
 *     are not read at all), each turned level, evened out against glare and read as nothing but VIN characters,
 *     several ways — light letters turned dark, the wrong way up turned over;
 *   - a card (the Mulkiya): turned the right way up (the side that reads the most real words), read whole in grey;
 *     every line that looks like a VIN or carries its label ("Chassis No.", "VIN") cut out, enlarged and read again
 *     as VIN characters only; if no VIN proved itself yet, the whole card in black on white (a gold card's
 *     pattern), then its lines found by their outlines.
 * What was read is judged by the VIN's own rules (domain/vin.ts): a VIN goes into the car's card by itself only
 * when it proves itself; anything less is offered to be looked at, and a different VIN already there stays.
 */

const BASE = () => new URL('ocr/', document.baseURI).href;

let worker: Promise<OcrWorker> | undefined;
let idle: number | undefined;
/** The way the engine reads now: the newer one (a network over the whole line) or the older (each character by its shape). */
type Way = 'lstm' | 'legacy';
let way: Way = 'lstm';

/**
 * The engine, reading the way asked (v0.25: both ways are in the one engine and the one model file; changing over
 * takes a moment, so a photo is read one way through, then — only if it must be — the other).
 */
async function engine(want: Way = 'lstm'): Promise<OcrWorker> {
  window.clearTimeout(idle);
  worker ??= (async () => {
    const { createWorker, OEM } = await import('tesseract.js');
    way = 'lstm';
    return createWorker('eng', OEM.LSTM_ONLY, {
      workerPath: `${BASE()}worker.min.js`,
      corePath: BASE(),
      // v0.25: the model with both ways of reading — at its own address and kept by the engine under its own name.
      // A phone that read a VIN before keeps the older model (the newer way only) at `lang/` (the app's cache of
      // these files) and under the engine's plain name (its own store): read from either, the older way would not
      // start.
      langPath: `${BASE()}lang-full`,
      cachePath: 'mygarage-full',
      gzip: true,
      legacyCore: true,
      legacyLang: true,
    });
  })().catch((e) => {
    worker = undefined;
    throw e;
  });
  const w = await worker;
  if (way !== want) {
    const { OEM } = await import('tesseract.js');
    // The older way's number is 0, and tesseract.js 7 takes a 0 for "not said" (`oem || currentOem`) and stays as it
    // was — without a word. Said as text, it is passed on; the engine itself takes "0" for 0.
    await w.reinitialize('eng', (want === 'legacy' ? String(OEM.TESSERACT_ONLY) : OEM.LSTM_ONLY) as never);
    way = want;
  }
  return w;
}

/** The engine is let go a while after the last read (it holds ~100 MB; a phone needs it back). */
function rest() {
  window.clearTimeout(idle);
  idle = window.setTimeout(() => {
    const w = worker;
    worker = undefined;
    void w?.then((x) => x.terminate()).catch(() => undefined);
  }, 45_000);
}

/* ---------------- The picture, made ready to read ---------------- */

type Angle = 0 | 90 | 180 | 270;

/** The photo turned by `angle`, its long side at most `max` px. */
function draw(bmp: ImageBitmap, angle: Angle, max: number): HTMLCanvasElement {
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const quarter = angle === 90 || angle === 270;
  const c = document.createElement('canvas');
  c.width = quarter ? h : w;
  c.height = quarter ? w : h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.translate(c.width / 2, c.height / 2);
  g.rotate((angle * Math.PI) / 180);
  g.drawImage(bmp, -w / 2, -h / 2, w, h);
  return c;
}

/** In grey, its contrast stretched (the darkest 1 % black, the lightest 1 % white). */
function grey(c: HTMLCanvasElement): HTMLCanvasElement {
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const y = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
    d[i] = y;
    hist[y | 0]++;
  }
  const n = d.length / 4;
  let lo = 0;
  let hi = 255;
  for (let s = 0; lo < 255 && (s += hist[lo]) < n * 0.01; ) lo++;
  for (let s = 0; hi > 0 && (s += hist[hi]) < n * 0.01; ) hi--;
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.max(0, Math.min(255, ((d[i] - lo) * 255) / span));
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  g.putImageData(img, 0, 0);
  return c;
}

/**
 * Black on white by the light around each point (Bradley's adaptive threshold): glare, shade and a card's
 * printed pattern do not swallow the letters. Light letters on dark (an embossed plate) are turned the right way.
 */
function blackOnWhite(src: HTMLCanvasElement): HTMLCanvasElement {
  const w = src.width;
  const h = src.height;
  const d = src.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += d[(y * w + x) * 4];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.max(8, Math.round(Math.max(w, h) / 32));
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const g = out.getContext('2d', { willReadFrequently: true })!;
  const img = g.createImageData(w, h);
  let dark = 0;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const area = (y1 - y0) * (x1 - x0);
      const s = sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0];
      const v = d[(y * w + x) * 4] * area < s * 0.85 ? 0 : 255;
      if (!v) dark++;
      const i = (y * w + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  // More ink than paper: light letters on a dark ground — turned to black on white.
  if (dark > (w * h) / 2) for (let i = 0; i < img.data.length; i += 4) img.data[i] = img.data[i + 1] = img.data[i + 2] = 255 - img.data[i];
  g.putImageData(img, 0, 0);
  return out;
}

interface Spot {
  box: { x0: number; y0: number; x1: number; y1: number };
  /** The line's slope (its baseline), radians. */
  tilt: number;
}

/**
 * A line of the picture cut out with room around it, turned level by its baseline (a plate is rarely shot
 * square), enlarged so its letters are about `px` high — on a white ground.
 */
function lineCut(src: HTMLCanvasElement, { box, tilt }: Spot, px = 64): HTMLCanvasElement {
  const h = Math.max(8, box.y1 - box.y0);
  const padY = Math.round(h * 0.6);
  const padX = Math.round(h * 0.8);
  const x0 = Math.max(0, box.x0 - padX);
  const y0 = Math.max(0, box.y0 - padY);
  const x1 = Math.min(src.width, box.x1 + padX);
  const y1 = Math.min(src.height, box.y1 + padY);
  const k = Math.min(5, Math.max(1, px / h));
  const w = Math.round((x1 - x0) * k);
  const hh = Math.round((y1 - y0) * k);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = hh;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, hh);
  g.imageSmoothingQuality = 'high';
  g.translate(w / 2, hh / 2);
  g.rotate(-tilt);
  g.drawImage(src, x0, y0, x1 - x0, y1 - y0, -w / 2, -hh / 2, w, hh);
  return c;
}

/** A line's place on the picture and its slope (its baseline; a steep one is a misjudged line, read as level). */
function spotOf(l: Line): Spot {
  const b = l.baseline;
  const tilt = b && b.x1 !== b.x0 ? Math.atan2(b.y1 - b.y0, b.x1 - b.x0) : 0;
  return { box: l.bbox, tilt: Math.abs(tilt) < 0.35 ? tilt : 0 };
}

/** The picture of a line, small, to show beside what was read off it (the sheet a VIN is checked on). */
function snapshot(c: HTMLCanvasElement): string {
  const k = Math.min(1, 720 / c.width, 120 / c.height);
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(c.width * k));
  out.height = Math.max(1, Math.round(c.height * k));
  const g = out.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, out.width, out.height);
  return out.toDataURL('image/jpeg', 0.82);
}

/**
 * A moment for the screen between two heavy steps on a picture (they run beside the app, not in the reader's own
 * worker): a tap or a scroll meanwhile is answered, not held until the whole photo is read.
 */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

/** Too small to hold a VIN anyone could read (a thumbnail, a blank): not read at all. */
const tooSmall = (b: { width: number; height: number }) => Math.min(b.width, b.height) < 48 || b.width * b.height < 60_000;

/* ---------------- Lines of text found by their outlines ---------------- */

/** A line of text on a picture: its middle, length and height (px), its slope (degrees), how much it looks like text. */
interface TextLine {
  cx: number;
  cy: number;
  w: number;
  h: number;
  angle: number;
  score: number;
}

/**
 * The lines of text on a photo, found by their outlines rather than by reading it (a photo of a VIN plate is mostly
 * not text — glass, dust, glare, a hand — and a reading of it whole loses the one line that matters):
 *   - outlines in whichever colour shows them best (silver letters on a red plate are faint in grey), dust blurred away;
 *   - joined along each row into lines; each group of lines turned level by its own slope (the one that makes its
 *     rows sharpest), split into its lines at the quiet rows between them, and each line into its pieces;
 *   - best first: dense, long (a VIN is 17 characters), not too thin.
 */
function bandLines(c: HTMLCanvasElement): TextLine[] {
  const W = c.width;
  const H = c.height;
  const n = W * H;
  const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data;
  const G = new Float32Array(n);
  const C = new Float32Array(n);
  const B = new Float32Array(n);
  for (let ch = 0; ch < 3; ch++) {
    for (let i = 0; i < n; i++) C[i] = d[i * 4 + ch];
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        B[i] = (C[i - W - 1] + C[i - W] + C[i - W + 1] + C[i - 1] + C[i] + C[i + 1] + C[i + W - 1] + C[i + W] + C[i + W + 1]) / 9;
      }
    for (let y = 2; y < H - 2; y++)
      for (let x = 2; x < W - 2; x++) {
        const i = y * W + x;
        const gx = B[i - W + 1] + 2 * B[i + 1] + B[i + W + 1] - B[i - W - 1] - 2 * B[i - 1] - B[i + W - 1];
        const gy = B[i + W - 1] + 2 * B[i + W] + B[i + W + 1] - B[i - W - 1] - 2 * B[i - W] - B[i - W + 1];
        const g = Math.abs(gx) + Math.abs(gy);
        if (g > G[i]) G[i] = g;
      }
  }
  let sum = 0;
  let sum2 = 0;
  for (let i = 0; i < n; i++) {
    sum += G[i];
    sum2 += G[i] * G[i];
  }
  const mean = sum / n;
  const th = Math.max(30, mean + 1.5 * Math.sqrt(Math.max(0, sum2 / n - mean * mean)));
  const E = new Uint8Array(n);
  for (let i = 0; i < n; i++) E[i] = G[i] > th ? 1 : 0;
  // The letters of a line joined: short gaps along each row filled.
  const M = E.slice();
  const gap = Math.round(W * 0.012);
  for (let y = 0; y < H; y++) {
    let last = -1;
    for (let x = 0; x < W; x++)
      if (E[y * W + x]) {
        if (last >= 0 && x - last - 1 <= gap) M.fill(1, y * W + last + 1, y * W + x);
        last = x;
      }
  }
  const L = new Int32Array(n);
  const q = new Int32Array(n);
  const out: TextLine[] = [];
  let label = 0;
  for (let s = 0; s < n; s++) {
    if (!M[s] || L[s]) continue;
    label++;
    let head = 0;
    let tail = 0;
    q[tail++] = s;
    L[s] = label;
    let x0 = W;
    let y0 = H;
    let x1 = 0;
    let y1 = 0;
    while (head < tail) {
      const i = q[head++];
      const x = i % W;
      const y = (i - x) / W;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x > 0 && M[i - 1] && !L[i - 1]) (L[i - 1] = label), (q[tail++] = i - 1);
      if (x < W - 1 && M[i + 1] && !L[i + 1]) (L[i + 1] = label), (q[tail++] = i + 1);
      if (y > 0 && M[i - W] && !L[i - W]) (L[i - W] = label), (q[tail++] = i - W);
      if (y < H - 1 && M[i + W] && !L[i + W]) (L[i + W] = label), (q[tail++] = i + W);
    }
    if (x1 - x0 >= 30 && y1 - y0 >= 5) groupLines(E, L, W, label, x0, y0, x1, y1, out);
  }
  return out.filter((l) => l.h >= 8 && l.score > 0).sort((a, b) => b.score - a.score);
}

/**
 * The brightness along a line laid across a picture: `len` px through (`cx`, `cy`) at `deg`, two samples a pixel,
 * each the mean of `thick` px either side across the line — bars are tall: along them the grain averages out and
 * the bars stay.
 */
function rowAcross(Y: Float64Array, W: number, H: number, cx: number, cy: number, len: number, deg: number, thick: number): Float32Array {
  const r = (deg * Math.PI) / 180;
  const cs = Math.cos(r);
  const sn = Math.sin(r);
  const n = Math.max(8, Math.round(len * 2));
  const t = Math.max(0, Math.round(thick));
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = (i - n / 2) / 2;
    let sum = 0;
    let cnt = 0;
    for (let v = -t; v <= t; v++) {
      const x = cx + u * cs - v * sn;
      const y = cy + u * sn + v * cs;
      if (x < 0 || y < 0 || x > W - 1 || y > H - 1) continue;
      const x0 = Math.min(W - 2, Math.floor(x));
      const y0 = Math.min(H - 2, Math.floor(y));
      const fx = x - x0;
      const fy = y - y0;
      const k = y0 * W + x0;
      sum += Y[k] * (1 - fx) * (1 - fy) + Y[k + 1] * fx * (1 - fy) + Y[k + W] * (1 - fx) * fy + Y[k + W + 1] * fx * fy;
      cnt++;
    }
    // Off the picture: as light as paper (a quiet margin, not a bar).
    out[i] = cnt ? sum / cnt : 255;
  }
  return out;
}

/** Does a row look like bars — many dark marks of much the same width (letters' strokes are of every width)? */
function looksLikeBars(row: Float32Array): boolean {
  const { widths, dark } = runsOf(row);
  const marks = widths.filter((_, k) => (k % 2 === 0) === dark).slice(1, -1);
  if (marks.length < 16) return false;
  const sorted = [...marks].sort((a, b) => a - b);
  const mid = sorted[sorted.length >> 1];
  // Within a third of the middle one, or about its triple (a wide bar): nearly all of them.
  const fit = marks.filter((w) => (w > mid * 0.6 && w < mid * 1.5) || (w > mid * 1.7 && w < mid * 4)).length;
  return fit >= marks.length * 0.85;
}

/** One joined group of outlines: levelled by its own slope, split into its lines and their pieces (see `textLines`). */
function groupLines(E: Uint8Array, L: Int32Array, W: number, label: number, x0: number, y0: number, x1: number, y1: number, out: TextLine[]) {
  const px: number[] = [];
  const py: number[] = [];
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const i = y * W + x;
      if (E[i] && L[i] === label) px.push(x), py.push(y);
    }
  if (px.length < 40) return;
  const step = Math.max(1, Math.floor(px.length / 6000));
  let angle = 0;
  let sharpest = -1;
  for (let a = -16; a <= 16; a += 2) {
    const r = (a * Math.PI) / 180;
    const bins = new Map<number, number>();
    for (let k = 0; k < px.length; k += step) {
      const b = Math.round((py[k] * Math.cos(r) - px[k] * Math.sin(r)) / 2);
      bins.set(b, (bins.get(b) ?? 0) + 1);
    }
    let e = 0;
    for (const v of bins.values()) e += v * v;
    if (e > sharpest) (sharpest = e), (angle = a);
  }
  const r = (angle * Math.PI) / 180;
  const sn = Math.sin(r);
  const cs = Math.cos(r);
  const U = px.map((x, k) => x * cs + py[k] * sn);
  const V = px.map((x, k) => py[k] * cs - x * sn);
  let vMin = Infinity;
  let vMax = -Infinity;
  for (const v of V) (vMin = Math.min(vMin, v)), (vMax = Math.max(vMax, v));
  vMin = Math.floor(vMin);
  const raw = new Array<number>(Math.ceil(vMax) - vMin + 1).fill(0);
  for (const v of V) raw[Math.round(v) - vMin]++;
  const rows = raw.map((v, k) => ((raw[k - 1] ?? v) + 2 * v + (raw[k + 1] ?? v)) / 4);
  const peak = Math.max(...rows);
  // Busy rows make a band; a band is split again where a row is much quieter than the lines on both its sides.
  const lines: [number, number][] = [];
  const split = (a: number, b: number) => {
    if (b - a < 12) return void lines.push([a, b]);
    const left = rows.slice(a, b + 1);
    const right = [...left];
    for (let k = 1; k < left.length; k++) left[k] = Math.max(left[k], left[k - 1]);
    for (let k = right.length - 2; k >= 0; k--) right[k] = Math.max(right[k], right[k + 1]);
    let at = -1;
    for (let k = 4; k <= b - a - 4; k++) if (rows[a + k] < 0.45 * Math.min(left[k - 1], right[k + 1]) && (at < 0 || rows[a + k] < rows[a + at])) at = k;
    if (at < 0) lines.push([a, b]);
    else split(a, a + at), split(a + at + 1, b);
  };
  let start = -1;
  rows.forEach((v, k) => {
    const busy = v >= Math.max(1.5, peak * 0.12);
    if (busy && start < 0) start = k;
    if ((!busy || k === rows.length - 1) && start >= 0) split(start, busy ? k : k - 1), (start = -1);
  });
  const push = (u0: number, u1: number, v0: number, v1: number, count: number) => {
    const w = u1 - u0 + 1;
    const h = v1 - v0 + 1;
    if (w < 30) return;
    const dens = count / (w * h);
    const uc = (u0 + u1) / 2;
    const vc = (v0 + v1) / 2;
    out.push({ cx: uc * cs - vc * sn, cy: uc * sn + vc * cs, w, h, angle, score: dens >= 0.08 ? dens * Math.min(w / h, 18) * Math.sqrt(h) : 0 });
  };
  for (const [a, b] of lines) {
    if (b - a < 5) continue;
    const v0 = vMin + a;
    const v1 = vMin + b;
    const bh = v1 - v0 + 1;
    const us: number[] = [];
    V.forEach((v, k) => v >= v0 && v <= v1 && us.push(U[k]));
    us.sort((p, q) => p - q);
    // Its pieces: apart by more than two letters' height. With several, the whole line is one more (a VIN with a gap).
    let from = us[0];
    let prev = us[0];
    let count = 0;
    let pieces = 0;
    for (const u of us) {
      if (u - prev > bh * 2) push(from, prev, v0, v1, count), (from = u), (count = 0), pieces++;
      count++;
      prev = u;
    }
    push(from, prev, v0, v1, count);
    if (pieces) push(us[0], us[us.length - 1], v0, v1, us.length);
  }
}

/** A found line cut out of `src` (`f` times the size of the picture it was found on): level, its letters about `px` high, turned over if `flip`. */
function cutLine(src: HTMLCanvasElement, l: TextLine, f: number, px: number, flip = false): HTMLCanvasElement {
  const w = l.w * f;
  const h = l.h * f;
  const k = Math.min(6, Math.max(0.5, px / h));
  const c = document.createElement('canvas');
  c.width = Math.round((w + 1.8 * h) * k);
  c.height = Math.round(2 * h * k);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#808080';
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  g.translate(c.width / 2, c.height / 2);
  if (flip) g.rotate(Math.PI);
  g.scale(k, k);
  g.rotate((-l.angle * Math.PI) / 180);
  g.translate(-l.cx * f, -l.cy * f);
  g.drawImage(src, 0, 0);
  return c;
}

/**
 * A cut line with what is above and below it painted out in its ground's shade (v0.25): the line's own rows are the
 * busy ones in the middle; past the quiet rows that end it stands a neighbour — the bars under a plate's VIN, the
 * print above it — which a reading would take for more of the line (one engine reads nothing but garbage then).
 */
function banded(c: HTMLCanvasElement, light: boolean): HTMLCanvasElement {
  const W = c.width;
  const H = c.height;
  const Y = luma(c);
  const raw = new Float64Array(H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W - 1; x++) raw[y] += Math.abs(Y[y * W + x + 1] - Y[y * W + x]);
  const busy = raw.map((v, y) => ((raw[y - 1] ?? v) + v + (raw[y + 1] ?? v)) / 3);
  let peak = 0;
  for (let y = Math.floor(H * 0.3); y < H * 0.7; y++) peak = Math.max(peak, busy[y]);
  const mid = H >> 1;
  let top = mid;
  let bottom = mid;
  while (top > 0 && busy[top - 1] >= peak * 0.3) top--;
  while (bottom < H - 1 && busy[bottom + 1] >= peak * 0.3) bottom++;
  // No quiet row found (the neighbour touches the line): the middle of the cut, where the line was found.
  if (bottom - top > H * 0.8) (top = Math.round(H * 0.17)), (bottom = Math.round(H * 0.83));
  const pad = Math.round(H * 0.06);
  top = Math.max(0, top - pad);
  bottom = Math.min(H - 1, bottom + pad);
  // The ground's shade: the middle of the darker (or lighter) half of the line's own rows.
  const own = Array.from(Y.subarray(top * W, (bottom + 1) * W)).sort((p, q) => p - q);
  const ground = own[Math.floor(own.length * (light ? 0.25 : 0.75))] ?? 128;
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const g = out.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(c, 0, 0);
  g.fillStyle = `rgb(${ground},${ground},${ground})`;
  g.fillRect(0, 0, W, top);
  g.fillRect(0, bottom + 1, W, H - bottom - 1);
  return out;
}

/** A picture at `k` of its size (letters a little smaller read better by one engine, larger by the other). */
function sized(c: HTMLCanvasElement, k: number): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(c.width * k));
  out.height = Math.max(1, Math.round(c.height * k));
  const g = out.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, out.width, out.height);
  return out;
}

/**
 * Room around a line, in its own ground's shade — the middle shade of its top and bottom rows (a line cut to the
 * quick reads worse; a step of shade where the cut ends reads as a stroke — an "F" before the VIN, a "1" after it).
 */
function margin(c: HTMLCanvasElement, by = 28): HTMLCanvasElement {
  const W = c.width;
  const H = c.height;
  const Y = luma(c);
  const edge = [...Y.subarray(0, W), ...Y.subarray((H - 1) * W, H * W)].sort((p, q) => p - q);
  const ground = Math.round(edge[edge.length >> 1] ?? 190);
  const out = document.createElement('canvas');
  out.width = W + 2 * by;
  out.height = H + by;
  const g = out.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = `rgb(${ground},${ground},${ground})`;
  g.fillRect(0, 0, out.width, out.height);
  g.drawImage(c, by, by >> 1);
  return out;
}

/** The line in plain grey, its letters the darker (light ones turned over): shades as they are, nothing evened or cut to black and white. */
function plain(c: HTMLCanvasElement, light: boolean): HTMLCanvasElement {
  const Y = luma(c);
  return paint(c, (i) => (light ? 255 - Y[i] : Y[i]));
}

/** The brightness of each point of a picture. */
function luma(c: HTMLCanvasElement): Float64Array {
  const d = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
  const Y = new Float64Array(c.width * c.height);
  for (let i = 0; i < Y.length; i++) Y[i] = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000;
  return Y;
}

/** A grey picture of `c`'s size from its brightness (0–255). */
function paint(c: HTMLCanvasElement, v: (i: number) => number): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = c.width;
  out.height = c.height;
  const g = out.getContext('2d', { willReadFrequently: true })!;
  const img = g.createImageData(c.width, c.height);
  for (let i = 0; i < c.width * c.height; i++) {
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v(i);
    img.data[i * 4 + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return out;
}

/** Light letters on a darker ground (a windscreen label, a stamped plate)? Its middle band's brightest are the rare ones. */
function lightLetters(c: HTMLCanvasElement): boolean {
  const Y = luma(c);
  const from = Math.floor(c.height * 0.3) * c.width;
  const to = Math.floor(c.height * 0.7) * c.width;
  let n = 0;
  let s = 0;
  for (let i = from; i < to; i++) (s += Y[i]), n++;
  const m = s / Math.max(1, n);
  let m2 = 0;
  let m3 = 0;
  for (let i = from; i < to; i++) (m2 += (Y[i] - m) ** 2), (m3 += (Y[i] - m) ** 3);
  return m3 > 0 && m2 > 0;
}

/** Local sums of a picture's brightness (and its square), for the mean and spread around each point. */
function around(Y: Float64Array, W: number, H: number, r: number) {
  const S = new Float64Array((W + 1) * (H + 1));
  const S2 = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let a = 0;
    let b = 0;
    for (let x = 0; x < W; x++) {
      const v = Y[y * W + x];
      a += v;
      b += v * v;
      const k = (y + 1) * (W + 1) + x + 1;
      S[k] = S[y * (W + 1) + x + 1] + a;
      S2[k] = S2[y * (W + 1) + x + 1] + b;
    }
  }
  return (x: number, y: number) => {
    const xa = Math.max(0, x - r);
    const xb = Math.min(W, x + r + 1);
    const ya = Math.max(0, y - r);
    const yb = Math.min(H, y + r + 1);
    const k = (yb - ya) * (xb - xa);
    const t = (A: Float64Array) => A[yb * (W + 1) + xb] - A[ya * (W + 1) + xb] - A[yb * (W + 1) + xa] + A[ya * (W + 1) + xa];
    const mean = t(S) / k;
    return { mean, spread: Math.sqrt(Math.max(1, t(S2) / k - mean * mean)) };
  };
}

/** The line in grey, evened out: each point against the light around it — dark letters on a light ground, whatever the glare. */
function evened(c: HTMLCanvasElement, light: boolean): HTMLCanvasElement {
  const Y = luma(c);
  const W = c.width;
  const at = around(Y, W, c.height, Math.max(6, Math.round(c.height * 0.45)));
  return paint(c, (i) => {
    const { mean, spread } = at(i % W, Math.floor(i / W));
    const z = ((Y[i] - mean) / Math.max(12, spread)) * (light ? -1 : 1);
    return Math.max(0, Math.min(255, 190 + z * 70));
  });
}

/**
 * The line in black and white by the light around each point, letters black — and the specks (dust on the glass,
 * grain) taken off: only marks of a letter's size stay.
 */
function inked(c: HTMLCanvasElement, light: boolean, letter: number): HTMLCanvasElement {
  const Y = luma(c);
  const W = c.width;
  const H = c.height;
  // Stretched to full range first (the darkest and lightest 1 % apart).
  const sorted = Float64Array.from(Y).sort();
  const lo = sorted[Math.floor(Y.length * 0.01)];
  const span = Math.max(1, sorted[Math.floor(Y.length * 0.99)] - lo);
  for (let i = 0; i < Y.length; i++) Y[i] = Math.max(0, Math.min(255, ((Y[i] - lo) * 255) / span));
  const at = around(Y, W, H, Math.max(6, Math.round(H * 0.45)));
  const ink = new Uint8Array(Y.length);
  for (let i = 0; i < Y.length; i++) {
    const m = at(i % W, Math.floor(i / W)).mean;
    ink[i] = (light ? Y[i] > m + 10 : Y[i] < m - 10) ? 1 : 0;
  }
  despeck(ink, W, H, letter);
  return paint(c, (i) => (ink[i] ? 0 : 255));
}

/** The line in black and white by one threshold for all of it (Otsu's) — the rarer of the two is the letters. */
function inkedAtOnce(c: HTMLCanvasElement, letter: number): HTMLCanvasElement {
  const Y = luma(c);
  const hist = new Array<number>(256).fill(0);
  for (const v of Y) hist[v | 0]++;
  let all = 0;
  for (let k = 0; k < 256; k++) all += k * hist[k];
  let wB = 0;
  let sB = 0;
  let best = -1;
  let t = 128;
  for (let k = 0; k < 256; k++) {
    wB += hist[k];
    const wF = Y.length - wB;
    if (!wB || !wF) continue;
    sB += k * hist[k];
    const between = wB * wF * (sB / wB - (all - sB) / wF) ** 2;
    if (between > best) (best = between), (t = k);
  }
  let bright = 0;
  for (const v of Y) if (v > t) bright++;
  const lightInk = bright < Y.length / 2;
  const ink = new Uint8Array(Y.length);
  for (let i = 0; i < Y.length; i++) ink[i] = Y[i] > t === lightInk ? 1 : 0;
  despeck(ink, c.width, c.height, letter);
  return paint(c, (i) => (ink[i] ? 0 : 255));
}

/** Marks too small or too tall to be part of a letter `letter` px high, taken off. */
function despeck(ink: Uint8Array, W: number, H: number, letter: number) {
  const seen = new Uint8Array(ink.length);
  const q = new Int32Array(ink.length);
  for (let s = 0; s < ink.length; s++) {
    if (!ink[s] || seen[s]) continue;
    let head = 0;
    let tail = 0;
    q[tail++] = s;
    seen[s] = 1;
    let y0 = H;
    let y1 = 0;
    while (head < tail) {
      const i = q[head++];
      const x = i % W;
      const y = (i - x) / W;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const j = yy * W + xx;
          if (ink[j] && !seen[j]) (seen[j] = 1), (q[tail++] = j);
        }
    }
    const tall = y1 - y0 + 1;
    if (tail < letter * letter * 0.02 || tall < letter * 0.35 || tall > letter * 1.8) for (let k = 0; k < tail; k++) ink[q[k]] = 0;
  }
}

/* ---------------- The characters' shapes ---------------- */

/** The typefaces' characters (domain/vinGlyphBook.ts), made ready once. */
let fontBook: Sample[] | undefined;
/** The characters learned off this garage's plates (v0.35), as the database keeps them. */
let learnedBook: Promise<KeptSample[]> | undefined;
const LEARNED = 'vinGlyphs';
/** The most kept of each character learned: the newest. */
const LEARN_EACH = 24;

const learnedNow = (): Promise<KeptSample[]> =>
  (learnedBook ??= db.books
    .get(LEARNED)
    .then((b) => (b ? (JSON.parse(b.data) as KeptSample[]) : []))
    .catch(() => []));

/** What the shapes of a VIN's characters are read by: the typefaces' and the garage's own plates'. */
async function shapeBook(): Promise<Sample[]> {
  fontBook ??= FONT_SAMPLES.map(unkeep);
  return [...fontBook, ...(await learnedNow()).map(unkeep)];
}

/**
 * The app learns a plate's characters (v0.35): a VIN known to be on rows read off a photo — proven there, or kept by
 * the user on the sheet it is checked on — is laid over each row's pieces (each place as its own character); where it
 * fits, each character's shape that fits it well is kept (one the book already has nearly so adds nothing). The next
 * plate printed the same way reads by them. Returns how many were learned.
 */
export async function learnVin(rows: Pieces[], vin: string): Promise<number> {
  if (!isVin(vin) || !rows.length) return 0;
  const book = await shapeBook();
  for (const p of rows) {
    // Laid over the pieces as a whole, it may fit loosely (a worn engraved plate's letters are like no typeface's);
    // a character is learned only where it fits well.
    const r = readPieces(p, book, vin, 1.6, Infinity);
    if (!r) continue;
    const add = r.chars.filter((c) => c.shape && c.d <= 2 && !book.some((b) => b.c === c.c && unlike(c.shape!, b) < 0.15)).map((c) => keep(c.c, c.shape!));
    if (!add.length) return 0;
    const all = [...(await learnedNow()), ...add];
    const kept: KeptSample[] = [];
    for (const c of new Set(all.map((x) => x[0]))) kept.push(...all.filter((x) => x[0] === c).slice(-LEARN_EACH));
    await db.books.put({ id: LEARNED, name: 'VIN', savedAt: new Date().toISOString(), data: JSON.stringify(kept) });
    learnedBook = Promise.resolve(kept);
    return add.length;
  }
  return 0;
}

/* ---------------- Reading ---------------- */

/** How Tesseract is to take the picture: a sparse page, a line, a raw line (no layout guesses), one word, a block of lines. */
const MODES = { page: '11', line: '7', raw: '13', word: '8', block: '6', auto: '3' } as const;

/**
 * The characters a line is read in: a VIN's own — and O, Q and I, which a VIN never has but a reading sees (v0.25):
 * forbidden, a zero that looks like an O came out as the next best letter, a D; allowed, it comes out an O and is
 * taken for the zero it is (`vinChars`). And the marks around a number — a plate's stars, a date's strokes, a
 * label's colon: read as marks they fall away or part the words; forced into letters they made up VINs ("Exp.:
 * 12/03/2027" read as 17 characters).
 */
const MARKS = '*-.:/';
const READ_CHARS = VIN_CHARS + 'OQI' + MARKS;

/**
 * One reading: a whole page (sparse text: a card's fields lie apart), or VIN characters only — a line (or raw: a
 * second opinion on the same line), one word (a VIN alone on its line), a few lines together.
 */
async function page(w: OcrWorker, image: HTMLCanvasElement, mode: keyof typeof MODES = 'page'): Promise<Page> {
  await w.setParameters({
    tessedit_pageseg_mode: MODES[mode] as never,
    tessedit_char_whitelist: mode === 'page' ? '' : READ_CHARS,
    user_defined_dpi: '300',
    // The older way prints its working (the statistics of each line) as errors into the console: nowhere instead.
    debug_file: '/dev/null',
  } as never);
  return (await w.recognize(image, {}, { text: true, blocks: true })).data;
}

const linesOf = (p: Page) => (p.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((pa) => pa.lines));

/** How sure the reading was of each character of a VIN read off a line (its symbols, in order), when they line up. */
function charConfidence(p: Page, vin: string): number[] | undefined {
  const symbols = linesOf(p)
    .flatMap((l) => l.words.flatMap((w) => w.symbols))
    .map((s) => ({ c: vinCharsOne(s.text), conf: s.confidence }))
    .filter((s) => s.c);
  const text = symbols.map((s) => s.c).join('');
  const at = text.indexOf(vin);
  return at < 0 ? undefined : symbols.slice(at, at + 17).map((s) => Math.round(s.conf));
}
const vinCharsOne = (s: string) => {
  const u = s.toUpperCase();
  return u === 'O' || u === 'Q' ? '0' : u === 'I' ? '1' : /^[A-Z0-9]$/.test(u) ? u : '';
};

/** How surely a reading read: how sure it was of each VIN character, summed (a line upside down reads as many characters — all of them doubtful). */
function sureness(p: Page): number {
  let sum = 0;
  for (const l of linesOf(p)) for (const wd of l.words) for (const sy of wd.symbols) if (vinCharsOne(sy.text)) sum += sy.confidence;
  return sum;
}

/** How much a reading has the shape of a VIN: its last four characters digits (each counts), about 17 of them. */
function vinShape(text: string): number {
  const t = vinChars(text);
  return [...t.slice(-4)].filter((c) => c >= '0' && c <= '9').length + (t.length >= 16 && t.length <= 18 ? 1 : 0);
}

/** May a reading of a line be a VIN's — about 17 characters in all, or a word of about 17 among others (its label before it)? */
function maybeVin(text: string): boolean {
  const words = text.toUpperCase().split(/\s+/).map(vinChars).filter(Boolean);
  const all = words.join('').length;
  return (all >= 12 && all <= 22) || words.some((w) => w.length >= 14 && w.length <= 20);
}

/** How much real reading a page holds: the letters of its confident words (the right way up reads the most). */
function sense(p: Page): number {
  let n = 0;
  for (const l of linesOf(p)) for (const w of l.words) if (w.confidence >= 70 && /[A-Za-z0-9]{3,}/.test(w.text)) n += w.text.length;
  return n;
}

/** The lines worth reading again: a VIN-looking run, or a VIN's label (and the line under it) — with their slope. */
function vinLines(p: Page): Spot[] {
  const lines = linesOf(p);
  const out: Spot[] = [];
  lines.forEach((l, i) => {
    const t = l.text.toUpperCase();
    const run = t.replace(/[^A-Z0-9]/g, '');
    const label = /CHASS|VIN\b|V1N|FRAME/.test(t);
    if (label || (run.length >= 12 && (run.match(/\d/g)?.length ?? 0) >= 4)) out.push(spotOf(l));
    if (label && lines[i + 1]) out.push(spotOf(lines[i + 1]));
  });
  return out.slice(0, 6);
}

/**
 * A business card read whole (v0.24 — a supplier added from the card the seller hands over): turned the right way up
 * (the side that reads the most real words), read in grey; its lines of text with how tall their letters are (the
 * name is printed largest). The numbers and the name are taken out of them by domain/suppliers.ts.
 */
export function readCardLines(blob: Blob): Promise<{ text: string; height: number }[]> {
  return exclusive(() => readCardNow(blob));
}

/**
 * One reading at a time on the one engine: each reading sets the engine's parameters, then reads — a card read while a
 * VIN is being read (a supplier added while the Job card photo is still read) would get the VIN's alphabet, or give it
 * its own.
 */
let lane: Promise<unknown> = Promise.resolve();
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const run = lane.then(fn, fn);
  lane = run.catch(() => undefined);
  return run;
}

async function readCardNow(blob: Blob): Promise<{ text: string; height: number }[]> {
  const bmp = await createImageBitmap(blob);
  try {
    if (tooSmall(bmp)) return [];
    const w = await engine();
    let angle: Angle = 0;
    let best = -1;
    for (const a of [0, 90, 270, 180] as Angle[]) {
      await breathe();
      const s = sense(await page(w, grey(draw(bmp, a, 1000)), 'page'));
      if (s > best) {
        best = s;
        angle = a;
      }
      if (s >= 40) break;
    }
    await breathe();
    const p = await page(w, grey(draw(bmp, angle, 1920)));
    return linesOf(p)
      .map((l) => ({ text: l.text.trim(), height: l.bbox.y1 - l.bbox.y0 }))
      .filter((l) => l.text);
  } finally {
    bmp.close();
    rest();
  }
}

/* ---------------- A whole paper: a supplier's invoice or receipt (v0.51) ---------------- */

/** A word read off a paper, where it stands (px of the picture read, the paper turned the right way up). */
export interface DocWord {
  text: string;
  conf: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface DocPage {
  words: DocWord[];
  width: number;
  height: number;
  /** How far the photo was turned to read (0, 90, 180, 270). */
  angle: number;
  /** How the lines run across the picture (dy per dx, the median of the lines' baselines): a tilted photo. */
  skew: number;
}
/** How the photo is made ready: in grey; its lightest channel (red ink — a form's boxes and its seal — gone); either inked black on white by the light around each point. */
export type DocPrep = 'grey' | 'value' | 'ink' | 'value-ink' | 'flat';

/**
 * A paper read whole on the phone (v0.51, the user: «распознавание без ИИ, чтобы токены не тратились»): turned the
 * right way up — the side that reads the most real words, as a business card (an invoice is often photographed
 * across) — then read at up to `max` px, every word with its place (the caller puts them into rows: a table's
 * columns lie apart). One reading at a time on the one engine.
 */
export function readDocument(blob: Blob, opts: { max?: number; mode?: 'page' | 'auto' | 'block'; angle?: number; prep?: DocPrep } = {}): Promise<DocPage> {
  return exclusive(() => readDocumentNow(blob, opts));
}

/** The paper in one channel: grey, or its lightest (red ink fades into the paper), its contrast stretched. */
function channel(c: HTMLCanvasElement, value: boolean): HTMLCanvasElement {
  if (!value) return grey(c);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const img = g.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.max(d[i], d[i + 1], d[i + 2]);
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  g.putImageData(img, 0, 0);
  return grey(c);
}

/** Ink black, paper white, by the light around each point (a window of about two lines of text). */
function docInk(src: HTMLCanvasElement, k = 0.88): HTMLCanvasElement {
  const w = src.width;
  const h = src.height;
  const d = src.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h).data;
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += d[(y * w + x) * 4];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.max(10, Math.round(Math.max(w, h) / 60));
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const g = out.getContext('2d', { willReadFrequently: true })!;
  const img = g.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const area = (y1 - y0) * (x1 - x0);
      const s = sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0];
      const v = d[(y * w + x) * 4] * area < s * k ? 0 : 255;
      const i = (y * w + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return out;
}

/**
 * The paper's ground made even (v0.51: a faint print, grey on pink, a photo's light and shade): each point against the
 * paper's light around it — the paper white, the ink as dark as it stands out of it, its edges still soft (the
 * engine reads grey better than black and white).
 */
function docFlat(src: HTMLCanvasElement, from = 0.55, span = 0.38): HTMLCanvasElement {
  const w = src.width;
  const h = src.height;
  const g = src.getContext('2d', { willReadFrequently: true })!;
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  const sum = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += d[(y * w + x) * 4];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  const r = Math.max(12, Math.round(Math.max(w, h) / 40));
  const out = new Uint8ClampedArray(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const mean = (sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0]) / ((y1 - y0) * (x1 - x0));
      const ratio = d[(y * w + x) * 4] / Math.max(1, mean * 1.04);
      out[y * w + x] = Math.max(0, Math.min(255, ((ratio - from) / span) * 255));
    }
  }
  for (let i = 0; i < out.length; i++) d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = out[i];
  g.putImageData(img, 0, 0);
  return src;
}

async function readDocumentNow(blob: Blob, { max = 2000, mode = 'page', angle: given, prep = 'grey' }: { max?: number; mode?: 'page' | 'auto' | 'block'; angle?: number; prep?: DocPrep }): Promise<DocPage> {
  const bmp = await createImageBitmap(blob);
  try {
    if (tooSmall(bmp)) return { words: [], width: 0, height: 0, angle: 0, skew: 0 };
    const w = await engine();
    let angle = (given ?? 0) as Angle;
    if (given === undefined) {
      // Upright or across first (most photos), upside down last; a side that reads plenty is taken at once.
      let best = -1;
      for (const a of [0, 90, 270, 180] as Angle[]) {
        await breathe();
        const sn = sense(await page(w, grey(draw(bmp, a, 1100)), 'page'));
        trace('doc-angle', { angle: a, sense: sn });
        if (sn > best) {
          best = sn;
          angle = a;
        }
        if (sn >= 120) break;
      }
    }
    await breathe();
    let c = channel(draw(bmp, angle, max), prep === 'value' || prep === 'value-ink');
    if (prep === 'ink' || prep === 'value-ink') c = docInk(c);
    if (prep === 'flat') c = docFlat(c);
    const p = await page(w, c, mode);
    const words: DocWord[] = [];
    const slopes: number[] = [];
    for (const l of linesOf(p)) {
      const bl = l.baseline;
      if (bl && bl.x1 - bl.x0 > 120) slopes.push((bl.y1 - bl.y0) / (bl.x1 - bl.x0));
      for (const wd of l.words) {
        const text = wd.text.trim();
        if (text) words.push({ text, conf: Math.round(wd.confidence), x0: wd.bbox.x0, y0: wd.bbox.y0, x1: wd.bbox.x1, y1: wd.bbox.y1 });
      }
    }
    slopes.sort((x, y) => x - y);
    const skew = slopes.length ? slopes[Math.floor(slopes.length / 2)] : 0;
    return { words, width: c.width, height: c.height, angle, skew: Math.abs(skew) < 0.2 ? skew : 0 };
  } finally {
    bmp.close();
    rest();
  }
}

/** A look into a reading as it goes (tests, a photo that will not read): each step with what it saw. */
export const readerTrace: { on?: (step: string, data: unknown) => void; /** Letters only (a test of the reading of lines). */ noBarcode?: boolean } = {};
const trace = (step: string, data: unknown) => readerTrace.on?.(step, data);

export interface PhotoRead {
  reads: VinRead[];
  years: number[];
  /** The picture of the line each VIN was read off (a small JPEG address), to check it by. */
  crops: Record<string, string>;
  /** The pieces of the lines read by their characters' shapes: a VIN found on them later is learned off them (`learnVin`). */
  rows: Pieces[];
}

/**
 * What one photo says: every VIN read off it (and put right by its check digit where one swap does it), and the
 * years. `kind` — a VIN plate or label (its lines are found by their outlines first) or a card (read whole first:
 * its "Model" year too).
 */
export function readPhoto(blob: Blob, source: string, kind: 'plate' | 'card' = 'card'): Promise<PhotoRead> {
  return exclusive(() => readPhotoNow(blob, source, kind));
}

async function readPhotoNow(blob: Blob, source: string, kind: 'plate' | 'card'): Promise<PhotoRead> {
  const whole = await createImageBitmap(blob);
  if (tooSmall(whole)) {
    whole.close();
    return { reads: [], years: [], crops: {}, rows: [] };
  }
  // What is read: the photo — or the part of it that holds all its lines (`closer`).
  let bmp = whole;
  const reads: VinRead[] = [];
  const years: number[] = [];
  const cuts = new Map<string, HTMLCanvasElement>();
  /** Everything a reading of a line heard, as it heard it: imperfect readings still meet in one VIN (`solveVin`). */
  const heard: string[] = [];
  /** …of which the engine's own (a VIN that does not add up stands only on readings of the engine's: the shapes are one reader). */
  const engineHeard: string[] = [];
  const book = await shapeBook();
  /** The pieces of each line its characters' shapes were read off, best reading first. */
  const shaped: Pieces[] = [];
  // The engine is asked for only when letters are read: a barcode that proves the VIN needs none of it.
  let w!: OcrWorker;
  // The pictures the stages share: the photo at reading size, and its bands found at a smaller one — each way up.
  const scale = (max: number) => Math.min(1, max / Math.max(bmp.width, bmp.height));
  let f = scale(1920) / scale(1200);
  const fulls = new Map<Angle, HTMLCanvasElement>();
  const full = (a: Angle) => fulls.get(a) ?? fulls.set(a, draw(bmp, a, 1920)).get(a)!;
  const bandsBy = new Map<Angle, TextLine[]>();
  const bands = (a: Angle) => bandsBy.get(a) ?? bandsBy.set(a, bandLines(draw(bmp, a, 1200))).get(a)!;
  const use = (b: ImageBitmap) => {
    bmp = b;
    fulls.clear();
    bandsBy.clear();
    f = scale(1920) / scale(1200);
  };

  /**
   * Looked at closer (v0.25): a plate that takes a small part of the photo is found small — its lines too thin to
   * tell apart, its bars a blur. When everything that looks like a line (this way up and turned a quarter) lies in
   * one small part of the photo, that part is read as the photo; the whole photo again only if it gave nothing.
   */
  const closer = async (): Promise<ImageBitmap | undefined> => {
    const k = scale(1200);
    const w0 = bmp.width * k;
    const h0 = bmp.height * k;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const add = (ax: number, ay: number, bx: number, by: number) => {
      x0 = Math.min(x0, ax);
      y0 = Math.min(y0, ay);
      x1 = Math.max(x1, bx);
      y1 = Math.max(y1, by);
    };
    const lean = (l: TextLine) => (Math.abs(Math.sin((l.angle * Math.PI) / 180)) * l.w) / 2;
    for (const l of bands(0)) add(l.cx - l.w / 2, l.cy - l.h / 2 - lean(l), l.cx + l.w / 2, l.cy + l.h / 2 + lean(l));
    await breathe();
    // Turned a quarter, a point of the photo lies at (its height − y, x).
    for (const l of bands(90)) add(l.cy - l.h / 2 - lean(l), h0 - l.cx - l.w / 2, l.cy + l.h / 2 + lean(l), h0 - l.cx + l.w / 2);
    if (!(x1 > x0 && y1 > y0)) return undefined;
    const pad = 0.15 * Math.max(x1 - x0, y1 - y0);
    x0 = Math.max(0, x0 - pad);
    y0 = Math.max(0, y0 - pad);
    x1 = Math.min(w0, x1 + pad);
    y1 = Math.min(h0, y1 + pad);
    const part = { x: Math.round(x0 / k), y: Math.round(y0 / k), w: Math.round((x1 - x0) / k), h: Math.round((y1 - y0) / k) };
    trace('closer', { of: [bmp.width, bmp.height], part });
    if (part.w * part.h > 0.36 * bmp.width * bmp.height || Math.max(part.w, part.h) < 200 || tooSmall({ width: part.w, height: part.h })) return undefined;
    return createImageBitmap(bmp, part.x, part.y, part.w, part.h);
  };

  /** What a reading heard; `line` — it read a line cut out (that cut is the VIN's picture), else a page drawn on `src`. */
  const take = (p: Page, src: HTMLCanvasElement, line = false) => {
    if (line) for (const t of p.text.split(/\r?\n/)) if (vinChars(t).length >= 15) heard.push(t), engineHeard.push(t);
    for (const { vin, cut: guess } of vinsRead(p.text)) {
      reads.push(guess ? { vin, source, cut: true } : { vin, source, conf: charConfidence(p, vin) });
      // A page read whole says it once too (its lines are read again below).
      if (!line) heard.push(vin), engineHeard.push(vin);
      // Cut out of a longer word and then fitted to its check digit too: one liberty too many.
      const fixed = guess ? undefined : fixByCheckDigit(vin);
      if (fixed) reads.push({ vin: fixed, source, from: vin });
      if (cuts.has(vin)) continue;
      const at = line ? undefined : linesOf(p).find((l) => vinChars(l.text).includes(vin));
      const cut = line ? src : at && lineCut(src, spotOf(at));
      if (!cut) continue;
      cuts.set(vin, cut);
      if (fixed && !cuts.has(fixed)) cuts.set(fixed, cut);
    }
    const y = mulkiyaYear(p.text);
    if (y) years.push(y);
  };
  /** A line read by its characters' shapes (`byShapes`): taken as a reading of the line `src`. */
  const takeText = (text: string, src: HTMLCanvasElement) => {
    heard.push(text);
    for (const { vin, cut: guess } of vinsRead(text)) {
      reads.push(guess ? { vin, source, cut: true, shapes: true } : { vin, source, shapes: true });
      const fixed = guess ? undefined : fixByCheckDigit(vin);
      if (fixed) reads.push({ vin: fixed, source, from: vin, shapes: true });
      if (!cuts.has(vin)) cuts.set(vin, src);
      if (fixed && !cuts.has(fixed)) cuts.set(fixed, src);
    }
  };

  /**
   * A found line read by its characters' shapes (v0.35, domain/vinGlyphs.ts) — the app's own reader, beside the engine:
   * it errs elsewhere, so where the two read the same, the VIN stands. The line (letters dark, evened out) in black and
   * white at three shades, each cut into pieces and read as seventeen characters; the shade whose characters are most
   * like characters is taken. Its pieces are kept to learn from.
   */
  const byShapes = (ev: HTMLCanvasElement, src: HTMLCanvasElement): { text: string; spaced: HTMLCanvasElement } | undefined => {
    const Y = luma(ev);
    let best: { text: string; pieces: Pieces; parts: [number, number][]; mean: number } | undefined;
    for (const shade of [135, 150, 165]) {
      const ink = new Uint8Array(Y.length);
      for (let i = 0; i < Y.length; i++) ink[i] = Y[i] < shade ? 1 : 0;
      // As it is, and opened — grain that joins the letters to each other or to the plate's edge cut away.
      for (const way of [ink, opened(ink, ev.width, ev.height)]) {
        const pieces = piecesOf(way, ev.width, ev.height, 56);
        const r = readPieces(pieces, book);
        if (!r) continue;
        const mean = r.chars.reduce((t, c) => t + c.d, 0) / r.chars.length;
        if (!best || mean < best.mean) best = { text: r.text, pieces, parts: r.parts, mean };
      }
    }
    trace('shapes', { text: best?.text, mean: best && Math.round(best.mean * 100) / 100 });
    if (!best) return undefined;
    shaped.push(best.pieces);
    takeText(best.text, src);
    // Its characters set apart, for the engine to read too (`spacedOut`).
    const sp = spacedOut(best.pieces, best.parts, 56);
    const spaced = document.createElement('canvas');
    spaced.width = sp.W;
    spaced.height = sp.H;
    const g = spaced.getContext('2d', { willReadFrequently: true })!;
    const img = g.createImageData(sp.W, sp.H);
    for (let i = 0; i < sp.ink.length; i++) {
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = sp.ink[i] ? 0 : 255;
      img.data[i * 4 + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return { text: best.text, spaced };
  };

  // A VIN proves itself on a photo when it adds up and was read so twice (one lucky misreading may add up too) — or
  // when the barcode and the letters say the same (`pickVin` judges the same way).
  const proven = () => {
    const by = new Map<string, Set<string>>();
    for (const r of reads) by.set(r.vin, (by.get(r.vin) ?? new Set<string>()).add(r.source));
    for (const [vin, from] of by) if ((checkDigitOk(vin) && plainReads(reads, vin) >= 2 && !shapesDisagree(reads, vin)) || from.size >= 2) return true;
    return false;
  };
  /** The rows gave a VIN to go on: one read as it is that adds up, or one the readings meet in (`solveVin`). */
  const promising = () => proven() || reads.some((r) => !r.cut && !r.from && checkDigitOk(r.vin)) || !!solveVin(heard);

  /**
   * The photo's barcode (v0.25) — a VIN label or plate often carries one, and it is exact where letters are guessed.
   * Every wide band found on the photo (this way up, then turned a quarter) is crossed by rows — along its own slope
   * and a little off it, through its middle and beside it — and each row read by its widths (Code 39, Code 128); a
   * band of bars that the widths do not tell (washed out by glare, a pixel and a half to a module) is read by
   * fitting. Two rows read by widths are two readings; a fitted VIN is one the rows mostly agree on.
   */
  const byBarcode = async () => {
    if (readerTrace.noBarcode) return;
    const exact = new Map<string, number>();
    const fitted = new Map<string, number>();
    // Enough rows fitted the same VIN, and none another: the rest would only say it again (fitting is slow).
    const settled = (m: Map<string, number>) => {
      const [a = 0, b = 0] = [...m.values()].sort((p, q) => q - p);
      return a >= 5 && b * 3 <= a;
    };
    let picture: HTMLCanvasElement | undefined;
    for (const angle of [0, 90] as Angle[]) {
      await breathe();
      const src = full(angle);
      const Y = luma(src);
      const W = src.width;
      const H = src.height;
      // Rows laid across the whole photo, level and a little tilted: a barcode sharp enough to be read by its widths
      // is read wherever it is (the bands below are found the way lines of letters are — crisp bars as tall as a
      // label's are no line to that).
      let swept = false;
      for (const tilt of [0, -5, 5, -10, 10]) {
        for (let k = 1; k <= 36; k++) {
          const cy = (H * k) / 37;
          for (const t of readBarcodeRow(rowAcross(Y, W, H, W / 2, cy, W * 1.03, tilt, 1.5))) {
            const vin = vinOfBarcode(t);
            if (!vin) continue;
            exact.set(vin, (exact.get(vin) ?? 0) + 1);
            swept = true;
            picture ??= cutLine(src, { cx: W / 2 / f, cy: cy / f, w: (W * 0.94) / f, h: W / 14 / f, angle: tilt, score: 0 }, f, 56);
          }
        }
        if (swept) break;
        await breathe();
      }
      if (swept) break;
      const wide = bands(angle)
        .filter((l) => l.w / l.h >= 1.5 && l.w * f >= 120)
        .sort((a, b) => b.w * b.h - a.w * a.h)
        .slice(0, 8);
      trace('bands', { angle, all: bands(angle).length, wide: wide.map((l) => ({ cx: Math.round(l.cx * f), cy: Math.round(l.cy * f), w: Math.round(l.w * f), h: Math.round(l.h * f), tilt: l.angle })) });
      for (const l of wide) {
        const h = l.h * f;
        const r = (l.angle * Math.PI) / 180;
        const row = (across: number, turn: number, thick: number) =>
          rowAcross(Y, W, H, l.cx * f - across * h * Math.sin(r), l.cy * f + across * h * Math.cos(r), l.w * f * 1.25 + 80, l.angle + turn, thick);
        const note = (into: Map<string, number>, texts: string[]) => {
          let any = false;
          for (const t of texts) {
            const vin = vinOfBarcode(t);
            if (!vin) continue;
            into.set(vin, (into.get(vin) ?? 0) + 1);
            any = true;
          }
          if (any) picture ??= cutLine(src, l, f, 56);
          return any;
        };
        let read = false;
        for (const across of [0, -0.3, 0.3]) for (const turn of [0, -1, 1, -0.5, 0.5, -1.5, 1.5]) if (note(exact, readBarcodeRow(row(across, turn, h * 0.1)))) read = true;
        if (read) continue;
        // Where across the band the bars are: a band found around the bars and the line printed under them has
        // them off its middle.
        const barred = [-0.35, -0.2, 0, 0.2, 0.35].filter((a) => looksLikeBars(row(a, 0, h * 0.12)));
        if (!barred.length) continue;
        const mid = barred[barred.length >> 1];
        await breathe();
        for (const across of [mid, mid - 0.1, mid + 0.1]) {
          for (const turn of [0, -0.5, 0.5, -1, 1, -1.5, 1.5]) {
            note(fitted, fitCode39Row(row(across, turn, h * 0.12)));
            if (settled(fitted)) break;
          }
          if (settled(fitted)) break;
        }
        if (settled(fitted)) break;
      }
      if (exact.size || fitted.size) break;
    }
    const top = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1]);
    const e = top(exact);
    const ft = top(fitted);
    trace('barcode', { exact: e, fitted: ft });
    if (e.length && (e.length === 1 || e[0][1] >= 2 * e[1][1])) {
      // Read by its widths: two rows are two readings of it (a barcode does not mistake a B for an 8).
      reads.push({ vin: e[0][0], source: `${source}#barcode` });
      if (e[0][1] >= 2) reads.push({ vin: e[0][0], source: `${source}#barcode/2` });
      if (picture) cuts.set(e[0][0], picture);
    } else if (ft.length && ft[0][1] >= 3 && (ft.length === 1 || ft[0][1] >= 3 * ft[1][1])) {
      // Fitted, the same on most rows: read twice only with a check digit that adds up — else the letters must agree.
      reads.push({ vin: ft[0][0], source: `${source}#barcode` });
      if (checkDigitOk(ft[0][0])) reads.push({ vin: ft[0][0], source: `${source}#barcode` });
      if (picture) cuts.set(ft[0][0], picture);
    }
  };

  /** The photo read whole, the way a card is: turned the right way up, then its VIN-looking lines read again. */
  const byPage = async () => {
    // 1. Which way up: small and quick, the sides tried in turn; the first that clearly reads ends the search.
    let angle: Angle = 0;
    let best = -1;
    for (const a of [0, 90, 270, 180] as Angle[]) {
      await breathe();
      const p = await page(w, grey(draw(bmp, a, 1000)), 'page');
      const s = sense(p);
      if (s > best) {
        best = s;
        angle = a;
      }
      if (s >= 40 || vinsInText(p.text).length) break;
    }
    // 2. The whole photo, right way up, as large as it is.
    await breathe();
    const whole = grey(draw(bmp, angle, 1920));
    const first = await page(w, whole);
    take(first, whole);
    // 3. Each VIN-looking line, levelled and enlarged, read as VIN characters only — several ways (a line, raw;
    //    grey, black on white; larger): one of them reading it right is enough for its check digit to show which.
    const again = async (p: Page, src: HTMLCanvasElement) => {
      for (const spot of vinLines(p)) {
        const cut = lineCut(src, spot);
        if (kept.length < 4) kept.push({ cut, light: lightLetters(cut), chars: 17, shape: 5 });
        take(await page(w, cut, 'line'), cut, true);
        if (proven()) continue;
        take(await page(w, cut, 'raw'), cut, true);
        if (proven()) continue;
        take(await page(w, blackOnWhite(cut), 'line'), cut, true);
        if (proven()) continue;
        const large = lineCut(src, spot, 96);
        take(await page(w, large, 'line'), large, true);
      }
    };
    await again(first, whole);
    // 4. Nothing proved itself yet: the whole photo in black on white, and its lines.
    if (!proven()) {
      await breathe();
      const p = await page(w, blackOnWhite(whole));
      take(p, whole);
      await again(p, whole);
    }
  };

  /** The lines that read like a VIN, kept for a second opinion (the other engine): the cut, which way its letters are. */
  const kept: { cut: HTMLCanvasElement; light: boolean; chars: number; shape: number; spaced?: HTMLCanvasElement }[] = [];

  /**
   * The lines found by their outlines (`bandLines`; the photo as it is and turned a quarter — a label is often shot
   * sideways), best first. A first look at each, as a line of evened grey with what is above and below it painted
   * out, this way up and turned over: the way that reads more surely (how sure the engine is of each character — an
   * upside-down line reads as many characters, all of them doubtful) is gone on with, several more ways (black and
   * white by the light around or at once, light letters turned dark, one word, a few lines together when the line is
   * tall) until a VIN proves itself; a line that reads like nothing either way is not a VIN's.
   */
  const byLines = async () => {
    const found: { l: TextLine; angle: Angle }[] = [];
    for (const angle of [0, 90] as Angle[]) {
      await breathe();
      for (const l of bands(angle)) if (l.w / l.h >= 4) found.push({ l, angle });
    }
    found.sort((a, b) => b.l.score - a.l.score);
    trace('lines', found.slice(0, 14).map(({ l, angle }) => ({ angle, cx: Math.round(l.cx), cy: Math.round(l.cy), w: Math.round(l.w), h: Math.round(l.h), tilt: l.angle, score: Math.round(l.score * 10) / 10 })));
    for (const { l, angle } of found.slice(0, 8)) {
      const src = full(angle);
      if (await readFound(src, l, lightLetters(cutLine(src, l, f, 56)))) return;
    }
  };

  /**
   * The rows of characters that look like a VIN's (v0.35, domain/vinRows.ts): about seventeen marks of one height at an
   * even pitch, at any slant — found in a fraction of a second where the lines found by their outlines are mostly the
   * plate's Arabic words and its frame (a VIN in thin print on a plate full of them was never among those read). Best
   * first, each read as a found line is; a row found short (a few of its characters faint, joined or broken) is cut
   * wider by the characters it lacks.
   */
  const byRows = async () => {
    await breathe();
    const pic = draw(bmp, 0, 1200);
    const d = pic.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, pic.width, pic.height).data;
    const Y = new Float32Array(pic.width * pic.height);
    for (let i = 0; i < Y.length; i++) Y[i] = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000;
    const rows = vinRows(Y, pic.width, pic.height, 4);
    trace('rows', rows.map((r) => ({ n: r.glyphs.length, cx: Math.round(r.cx), cy: Math.round(r.cy), w: Math.round(r.w), h: Math.round(r.h), angle: Math.round(r.angle), dark: r.dark, score: Math.round(r.score * 10) / 10 })));
    for (const row of rows) {
      await breathe();
      const n = row.glyphs.length;
      // Found whole (seventeen), it is cut close (a cut takes almost a letter's height either side — the colon after a
      // VIN, read as a 1, made eighteen characters of it); found short, wider by the characters it lacks.
      const w = n === 17 ? row.w - 1.2 * row.h : row.w + 2 * Math.max(0, 17 - n) * row.pitch;
      const l: TextLine = { cx: row.cx, cy: row.cy, w, h: row.h, angle: row.angle, score: row.score };
      if (await readFound(full(0), l, !row.dark)) return;
      // This row gave a VIN to go on: the next ones are other lines of the plate.
      if (promising()) return;
    }
  };

  /** One line found read (see `byLines`); true — a VIN proved itself. */
  const readFound = async (src: HTMLCanvasElement, l: TextLine, light: boolean): Promise<boolean> => {
    const px = 56;
    const look = async (flip: boolean) => {
      const cut = banded(cutLine(src, l, f, px, flip), light);
      const before = reads.length;
      const mark = { reads: reads.length, heard: heard.length, engine: engineHeard.length, shaped: shaped.length };
      const even = evened(cut, light);
      const p = await page(w, even, 'line');
      trace('look', { flip, light, text: p.text.trim(), sure: Math.round(sureness(p)), cut: readerTrace.on ? cut.toDataURL('image/jpeg', 0.8) : undefined });
      take(p, cut, true);
      // Which way up is told by the engine's reading (letters upside down are letters still to the shapes).
      const vin = reads.length > before;
      const shapes = proven() ? undefined : byShapes(even, cut);
      return { flip, cut, text: p.text, vin, chars: vinChars(p.text).length, shape: vinShape(p.text), sure: sureness(p), spaced: shapes?.spaced, mark };
    };
    const asIs = await look(false);
    if (proven()) return true;
    // A long line read surely is a line of words, the right way up: not turned over, not read again.
    const words = !asIs.vin && asIs.chars > 22 && asIs.sure / asIs.chars >= 75;
    const over = asIs.vin || words ? undefined : await look(true);
    if (proven()) return true;
    const ways = [asIs, over].filter((x): x is NonNullable<typeof x> => !!x);
    // Which way up: a VIN ends in digits — read upside down it ends in letters and reads just as surely (its 5 an S,
    // its 6 a 9), so the shape of what was read decides first, how surely it read only after.
    // A line of words read surely the right way up (v0.35): what it reads as turned over is no VIN, however VIN-like
    // ("FRONT GAWR 2460 LB" upside down read as seventeen characters ending in digits).
    const each = (x: typeof asIs) => x.sure / Math.max(1, x.chars);
    const upright = !asIs.vin && !!over && asIs.chars >= 12 && each(asIs) >= 70 && each(asIs) - each(over) >= 8;
    // …and what it read turned over is taken back (it was read last: all of it after the line's first look).
    if (upright && over) {
      reads.length = over.mark.reads;
      heard.length = over.mark.heard;
      engineHeard.length = over.mark.engine;
      shaped.length = over.mark.shaped;
    }
    const way = upright ? asIs : (ways.find((x) => x.vin) ?? ways.filter((x) => x.chars >= 12).sort((a, b) => b.shape - a.shape || b.sure - a.sure)[0]);
    if (!way || (!way.vin && !maybeVin(way.text))) return false;
    const { cut, flip, spaced } = way;
    kept.push({ cut, light, chars: way.chars, shape: way.shape, spaced });
    const tries: (() => Promise<Page>)[] = [
      // The characters the shapes were read off, set apart: the engine reads each for itself.
      ...(spaced ? [() => page(w, spaced, 'raw'), () => page(w, spaced, 'line')] : []),
      () => page(w, inked(cut, light, px), 'line'),
      () => page(w, evened(cut, light), 'word'),
      () => page(w, inkedAtOnce(cut, px), 'line'),
      () => page(w, sized(evened(cut, light), 0.6), 'line'),
      () => page(w, inked(cut, !light, px), 'line'),
    ];
    if (l.w / l.h < 10) tries.push(() => page(w, inked(cutLine(src, l, f, px * 2, flip), light, px), 'block'));
    for (const read of tries) {
      const p = await read();
      trace('try', { text: p.text.trim() });
      take(p, cut, true);
      if (proven()) return true;
    }
    return false;
  };

  /**
   * A second opinion on the lines that read like a VIN (v0.25): the other engine — Tesseract's older one, which tells
   * characters by their shapes one by one. It errs too, but elsewhere (the newer one reads this plate's 8 as B, the
   * older its G as 6), so what one misreads the other usually has right, and the check digit shows which.
   */
  const secondOpinion = async () => {
    const lines = kept.sort((a, b) => b.shape - a.shape || b.chars - a.chars).slice(0, 2);
    if (!lines.length) return;
    w = await engine('legacy');
    for (const { cut, light, spaced } of lines) {
      // The characters set apart first: the older engine tells them one by one best when they stand apart.
      for (const k of spaced ? [0.7, 1] : []) {
        await breathe();
        const p = await page(w, margin(sized(spaced!, k)), 'line');
        trace('second', { k, spaced: true, text: p.text.trim() });
        take(p, cut, true);
        if (proven()) return;
      }
      for (const k of [1, 0.8, 0.65, 0.5]) {
        await breathe();
        const p = await page(w, margin(sized(plain(cut, light), k)), 'line');
        trace('second', { k, text: p.text.trim() });
        take(p, cut, true);
        if (proven()) return;
      }
    }
  };

  let part: ImageBitmap | undefined;
  try {
    const read = async () => {
      await byBarcode();
      if (proven()) return;
      w = await engine();
      if (kind === 'plate') {
        await byRows();
        // The rows gave a VIN to go on (v0.35): the lines found by their outlines would only read the plate's words.
        if (!promising()) await byLines();
        // A plate whose lines the outlines did not find: read whole, as a card is.
        if (!proven() && !reads.some((r) => !r.source.includes('#'))) await byPage();
      } else {
        await byPage();
        // The card read whole gave its VIN: its other lines are not gone over one by one.
        const fromPage = reads.length > 0;
        if (!proven() && !fromPage) await byRows();
        if (!fromPage && !promising()) await byLines();
      }
    };
    part = await closer();
    if (part) use(part);
    await read();
    if (part && !reads.length) {
      use(whole);
      await read();
    }
    if (!proven()) await secondOpinion();
    if (!proven()) {
      // The readings voted into one, character by character, by how sure each was (domain/vin.ts `voteVin`).
      const mine = reads.filter((r) => !r.from && !r.source.includes('#'));
      const voted = voteVin(mine);
      if (voted && !reads.some((r) => r.vin === voted)) {
        reads.push({ vin: voted, source });
        // Its picture: that of a reading it was voted from.
        const from = reads.find((r) => !r.from && cuts.has(r.vin) && [...r.vin].filter((c, i) => c !== voted[i]).length <= 4);
        if (from) cuts.set(voted, cuts.get(from.vin)!);
      }
      // …and laid over each other: the one VIN that adds up out of what the readings heard, place by place.
      const solved = solveVin(heard);
      trace('solved', { heard, solved });
      if (solved && !reads.some((r) => r.vin === solved.vin && !r.source.includes('#'))) {
        reads.push({ vin: solved.vin, source, from: solved.from });
        const pic = cuts.get(solved.from) ?? kept[0]?.cut;
        if (pic && !cuts.has(solved.vin)) cuts.set(solved.vin, pic);
      }
    }
  } finally {
    whole.close();
    part?.close();
    rest();
  }
  // A VIN that does not add up and that nothing else read nearly so is no VIN (v0.25): bars, a pattern, words upside
  // down read once as 17 characters. One fitted to its check digit stands on the reading it was fitted from.
  const stands = (r: VinRead) =>
    r.source.includes('#') || (!r.from && checkDigitOk(r.vin)) || readingsNear(r.from ?? r.vin, engineHeard) >= 2;
  const stood = reads.filter(stands);
  trace('dropped', reads.filter((r) => !stands(r)).map((r) => r.vin));
  reads.length = 0;
  reads.push(...stood);
  // One small picture per line cut (several VINs read off one line share it).
  const shots = new Map<HTMLCanvasElement, string>();
  const crops: Record<string, string> = {};
  for (const [vin, cut] of cuts) {
    if (!reads.some((r) => r.vin === vin)) continue;
    if (!shots.has(cut)) shots.set(cut, snapshot(cut));
    crops[vin] = shots.get(cut)!;
  }
  return { reads, years, crops, rows: shaped.slice(0, 3) };
}

/** What each photo said — read once (a photo never changes: a turned one is a new photo). The last few are kept. */
const said = new Map<string, PhotoRead>();
async function readOnce(id: string, kind: 'plate' | 'card'): Promise<PhotoRead | undefined> {
  const known = said.get(id);
  if (known) return known;
  const blob = await mediaBlob(id);
  if (!blob) return undefined;
  const r = await readPhoto(blob, id, kind);
  said.set(id, r);
  if (said.size > 12) said.delete(said.keys().next().value!);
  // The pieces to learn from are large: kept for the last few photos only (a VIN is kept on its sheet soon after).
  [...said.entries()].slice(0, -3).forEach(([key, v]) => v.rows.length && said.set(key, { ...v, rows: [] }));
  return r;
}

/* ---------------- The car's card ---------------- */

export interface CarVinRead extends VinPick {
  /** Photos read. */
  photos: number;
  /** Put into the car's card by itself (proven, and the card had none). */
  filled: ('vin' | 'year')[];
  /** What the card had, to put back ("Undo"). */
  before: Pick<Vehicle, 'vin' | 'year'>;
  /** The card already has another VIN / year: kept as it was, to be decided. */
  differs: { vin?: string; year?: number };
  /** The picture of the line the VIN was read off. */
  crop?: string;
}

/**
 * The car's VIN and year read off its photos: the VIN plate, then the Mulkiya's back (where its "Chassis No." and
 * "Model" are), its front only when the back said nothing. What proved itself fills what the card is missing;
 * the rest is returned to be looked at.
 */
export async function readCarVin(vehicleId: string): Promise<CarVinRead> {
  const vehicle = await db.vehicles.get(vehicleId);
  if (!vehicle) throw new Error('vehicle not found');
  const plate = await vinPhotoOf(vehicleId);
  const mulkiya = await mulkiyaOf(vehicleId);
  const queue = [plate, mulkiya.mulkiya_back, mulkiya.mulkiya].filter((x): x is string => !!x);
  const reads: VinRead[] = [];
  const years: number[] = [];
  const crops: Record<string, string> = {};
  let photos = 0;
  for (const id of queue) {
    // The Mulkiya's front only when its back (read before it) gave nothing.
    const back = mulkiya.mulkiya_back;
    if (id === mulkiya.mulkiya && back && (reads.some((r) => r.source.startsWith(back)) || years.length)) break;
    const kind = id === plate ? 'plate' : 'card';
    // v1.55: the garage's AI reads the photo beside the phone (services/vinAi.ts) — a reader that errs otherwise.
    const [r, a] = await Promise.all([readOnce(id, kind), aiVinOfMedia(id, kind)]);
    if (!r && !a) continue;
    if (r) {
      reads.push(...r.reads);
      years.push(...r.years);
      for (const [vin, crop] of Object.entries(r.crops)) crops[vin] ??= crop;
    }
    if (a) {
      reads.push(...a.reads);
      years.push(...a.years);
    }
    photos++;
    // A VIN that proved itself on this photo (its check digit, or the phone and the AI the same) and its year: the rest of the
    // photos would only confirm it.
    const p = pickVin(reads, years, vehicle);
    if (p.sure && p.why !== 'photos' && p.yearSure) break;
  }
  const pick = pickVin(reads, years, vehicle);
  // A VIN that proved itself teaches the reader its plate's characters (in the background: nothing waits on it) — v1.55: only one
  // the phone itself read so (not the AI's alone: the phone's pieces of another reading are not those characters).
  if (pick.sure && pick.vin && pick.why !== 'ai') void learnOff(queue, pick.vin);
  const before = { vin: vehicle.vin, year: vehicle.year };
  const patch: Partial<Vehicle> = {};
  const differs: CarVinRead['differs'] = {};
  if (pick.vin && pick.sure) {
    if (!vehicle.vin) patch.vin = pick.vin;
    else if (vehicle.vin.toUpperCase() !== pick.vin) differs.vin = pick.vin;
  }
  if (pick.year && pick.yearSure) {
    if (!vehicle.year) patch.year = pick.year;
    else if (vehicle.year !== pick.year) differs.year = pick.year;
  }
  if (Object.keys(patch).length) await db.vehicles.update(vehicleId, patch);
  // A VIN read off the photo and written: the garage's AI reads what car it is (v0.48), not waited for.
  if (patch.vin) aiReadVinLater(vehicleId);
  // v1.48 (audit У1): a VIN the AI took part in, written by itself — counted (its «Отменить» and a hand's change after — VinRead.tsx)
  if (patch.vin && pick.ai) aiTrust('vinPhoto', 'taken');
  return { ...pick, photos, filled: Object.keys(patch) as ('vin' | 'year')[], before, differs, crop: pick.vin ? cropOf(crops, pick.vin) : undefined };
}

/**
 * The picture of the line a VIN was read off — v1.55: the AI's VIN the phone read a character or two otherwise is on the same line
 * (the nearest of the phone's readings of it).
 */
function cropOf(crops: Record<string, string>, vin: string): string | undefined {
  if (crops[vin]) return crops[vin];
  const off = (a: string) => [...a].filter((c, i) => c !== vin[i]).length;
  const near = Object.keys(crops)
    .filter((v) => v.length === 17 && off(v) <= 4)
    .sort((a, b) => off(a) - off(b))[0];
  return near ? crops[near] : undefined;
}

/**
 * A VIN off a photo taken while a car is being taken in (v0.81, «Сканировать VIN» on «Новый заказ»): no car in the base
 * yet — the photo itself, read once (a plate or label, or a Mulkiya's side). Proven or not, it is only shown to be looked
 * at and corrected in the form; nothing is written here. The pieces read are learned off once a proven VIN is kept.
 */
export async function readVinShot(blob: Blob): Promise<VinPick & { crop?: string }> {
  // v1.55: the garage's AI reads the same photo meanwhile (a plate or the Mulkiya — it says which it is not asked).
  const source = `shot:${uid()}`;
  const asking = aiVinOfPhoto(blob, source, 'any');
  const r = await readPhoto(blob, source, 'plate');
  const ai = await asking;
  const withAi = (reads: VinRead[], years: number[]) => pickVin([...reads, ...(ai?.reads ?? [])], [...years, ...(ai?.years ?? [])], {});
  let pick = withAi(r.reads, r.years);
  // A label read as a card too (its year, the «Chassis No.» line) when the plate's way found no VIN (v1.55: nor proved the AI's).
  if (!pick.vin || (ai?.reads.length && !pick.sure)) {
    const card = await readPhoto(blob, source, 'card');
    pick = withAi([...r.reads, ...card.reads], [...r.years, ...card.years]);
    Object.assign(r.crops, card.crops);
    r.rows.push(...card.rows);
  }
  if (pick.sure && pick.vin && pick.why !== 'ai') void learnVin(r.rows, pick.vin).catch(() => 0);
  return { ...pick, crop: pick.vin ? cropOf(r.crops, pick.vin) : undefined };
}

/** The characters of a VIN learned off the photos it was read off, where it is on them (the photos read lately). */
async function learnOff(photos: string[], vin: string): Promise<void> {
  const rows = photos.flatMap((id) => said.get(id)?.rows ?? []);
  await learnVin(rows, vin).catch(() => 0);
}

/**
 * The VIN and year the user looked at and kept (the sheet), or put back as they were ("Undo"). `learn` — kept on the
 * sheet: the reader learns the plate's characters off it (where it is on the plate — a VIN typed off the papers is not).
 */
export async function setCarVin(vehicleId: string, values: Pick<Vehicle, 'vin' | 'year'>, opts: { learn?: boolean } = {}): Promise<void> {
  const vin = values.vin?.trim().toUpperCase() || undefined;
  await db.vehicles.update(vehicleId, { vin, year: values.year });
  if (vin) aiReadVinLater(vehicleId);
  if (opts.learn && vin) {
    const plate = await vinPhotoOf(vehicleId);
    const mulkiya = await mulkiyaOf(vehicleId);
    void learnOff([plate, mulkiya.mulkiya_back, mulkiya.mulkiya].filter((x): x is string => !!x), vin);
  }
}

/**
 * The reader's own tools for other things read off photos on the one engine, one reading at a time (v0.28: a car's
 * number plate — services/plateReader.ts).
 */
export { banded, bandLines, breathe, cutLine, draw, engine, evened, exclusive, grey, inked, lightLetters, margin, page, plain, rest, tooSmall };
export type { TextLine };
