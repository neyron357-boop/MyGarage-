import { hull, largestQuad, orderCorners, simplify, type Pixels, type Pt, type Quad } from './paperScan';

/*
 * The sheet's own edges in a photo (v1.67.1, the owner: «края скана — это только края самого инвойса, а не фото… выровнялся по
 * перспективе, из 3D превратился в 2D»): the way a document scanner finds them, not by a bright patch (a receipt on a white desk,
 * a sheet half in the phone's shadow are not one bright patch). Where the picture steps from one thing to another — not a printed
 * line, which has paper on both sides (`edgesOf`); the straight lines those steps make (a Hough transform, `linesOf`); every four
 * that close a page-like shape, the photo's own sides among them where the sheet goes on past the photo (only where paper reaches
 * them). The four whose sides are most really there, with no print left outside them (a table's frame inside the sheet is not its
 * edge), the bigger the better. Then each side set exactly on its step (`refine`). Pure — pixels in, corners out.
 */

export interface Edges {
  /** Where a step between two different things is (its strength, 0 — none), thinned to its ridge. */
  mag: Float32Array;
  /** How different the picture is a few pixels either side of each pixel, the most of four ways (a thin printed line — paper both sides — is not). */
  wall: Float32Array;
  /** The step's direction (radians, toward the lighter side). */
  dir: Float32Array;
  /** Brightness and two colour axes, smoothed. */
  chans: [Float32Array, Float32Array, Float32Array];
  /** Print: dark marks on a light ground (1). */
  ink: Uint8Array;
  inkCount: number;
  /** How light the paper is (most of the light part of the picture). */
  paperLum: number;
  width: number;
  height: number;
}

/** A line: its unit normal and distance (nx·x + ny·y = rho); `frame` — one of the photo's own sides (0 top · 1 right · 2 bottom · 3 left). */
export interface Line {
  nx: number;
  ny: number;
  rho: number;
  votes: number;
  frame?: number;
}

export interface SheetEdges {
  quad: Quad;
  /** How much the sides are really there, 0…1. */
  score: number;
  /** Which sides are the photo's own (the photo cut the sheet there). */
  frame: boolean[];
  /** Which of the extra corners won (-1 — four lines). */
  from: number;
}

/** A stroke of print is this much darker than the ground either side of it. */
const INK_STEP = 28;
/** Two things meet when they differ this much this far on each side of the step (a printed line has paper on both sides). */
const BAND = 5;
const BAND_DIFF = 12;
/** Lines voted for by at least this share of the picture's shorter side. */
const MIN_VOTES = 0.08;
/** The lines looked at in each direction, the most voted first. */
const MAX_LINES = 10;
/** A photo's own side, where paper reaches it, counts as this much of a side. */
const FRAME_SUPPORT = 0.5;
/** A sheet covers at least this share of the photo. */
const MIN_AREA = 0.1;
/** Its corners within this many degrees of square… */
const ANGLE_OFF = 40;
/** …its opposite sides within this many of parallel (a photo taken from the side), this many when the photo cut it. */
const SPREAD = 25;
const SPREAD_CUT = 14;
/** Below this the best four are not a sheet. */
export const SHEET_SURE = 0.42;

const binomial = (src: Float32Array, w: number, h: number): Float32Array => {
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 0; x < w; x++) {
      const a = src[r + Math.max(0, x - 2)];
      const b = src[r + Math.max(0, x - 1)];
      const c = src[r + x];
      const d = src[r + Math.min(w - 1, x + 1)];
      const e = src[r + Math.min(w - 1, x + 2)];
      tmp[r + x] = (a + 4 * b + 6 * c + 4 * d + e) / 16;
    }
  }
  for (let y = 0; y < h; y++) {
    const ra = Math.max(0, y - 2) * w;
    const rb = Math.max(0, y - 1) * w;
    const rc = y * w;
    const rd = Math.min(h - 1, y + 1) * w;
    const re = Math.min(h - 1, y + 2) * w;
    for (let x = 0; x < w; x++) out[rc + x] = (tmp[ra + x] + 4 * tmp[rb + x] + 6 * tmp[rc + x] + 4 * tmp[rd + x] + tmp[re + x]) / 16;
  }
  return out;
};

const sample = (c: Float32Array, w: number, h: number, x: number, y: number): number => c[Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))];

/** How much the picture differs between `d` pixels on one side of a point and `d` on the other, along (ux, uy): signed by brightness. */
function across(e: Pick<Edges, 'chans' | 'width' | 'height'>, x: number, y: number, ux: number, uy: number, d: number): { diff: number; lum: number } {
  const { chans, width: w, height: h } = e;
  let most = 0;
  let lum = 0;
  for (let k = 0; k < 3; k++) {
    const a = sample(chans[k], w, h, x + ux * d, y + uy * d);
    const b = sample(chans[k], w, h, x - ux * d, y - uy * d);
    if (!k) lum = a - b;
    most = Math.max(most, Math.abs(a - b));
  }
  return { diff: most, lum };
}

/** The steps of a picture between two different things, brightness or colour, thinned to their ridges; and its print. */
export function edgesOf(img: Pixels): Edges {
  const { data, width: w, height: h } = img;
  const n = w * h;
  const L = new Float32Array(n);
  const A = new Float32Array(n);
  const B = new Float32Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const r = data[j];
    const g = data[j + 1];
    const b = data[j + 2];
    L[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    A[i] = (r - g) * 0.8;
    B[i] = ((r + g) / 2 - b) * 0.8;
  }
  const chans: [Float32Array, Float32Array, Float32Array] = [binomial(L, w, h), binomial(A, w, h), binomial(B, w, h)];
  const lum = chans[0];
  const gx = new Float32Array(n);
  const gy = new Float32Array(n);
  const m = new Float32Array(n);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lx = lum[i - w + 1] + 2 * lum[i + 1] + lum[i + w + 1] - lum[i - w - 1] - 2 * lum[i - 1] - lum[i + w - 1];
      const ly = lum[i + w - 1] + 2 * lum[i + w] + lum[i + w + 1] - lum[i - w - 1] - 2 * lum[i - w] - lum[i - w + 1];
      let bx = lx;
      let by = ly;
      let best = lx * lx + ly * ly;
      for (let k = 1; k < 3; k++) {
        const ch = chans[k];
        const sx = ch[i - w + 1] + 2 * ch[i + 1] + ch[i + w + 1] - ch[i - w - 1] - 2 * ch[i - 1] - ch[i + w - 1];
        const sy = ch[i + w - 1] + 2 * ch[i + w] + ch[i + w + 1] - ch[i - w - 1] - 2 * ch[i - w] - ch[i - w + 1];
        const mm = sx * sx + sy * sy;
        if (mm > best) {
          best = mm;
          // A colour step points the way brightness goes along it.
          const s = lx * sx + ly * sy < 0 ? -1 : 1;
          bx = sx * s;
          by = sy * s;
        }
      }
      gx[i] = bx;
      gy[i] = by;
      m[i] = Math.sqrt(best) / 8;
    }
  const mag = new Float32Array(n);
  const dir = new Float32Array(n);
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = m[i];
      if (v < 2) continue;
      const a = Math.atan2(gy[i], gx[i]);
      const ux = Math.cos(a);
      const uy = Math.sin(a);
      const ox = Math.round(ux);
      const oy = Math.round(uy);
      if (v < m[i + oy * w + ox] || v < m[i - oy * w - ox]) continue;
      // Two different things on either side — not a printed line or a letter's stroke (paper on both sides).
      if (across({ chans, width: w, height: h }, x, y, ux, uy, BAND).diff < BAND_DIFF) continue;
      mag[i] = v;
      dir[i] = a;
    }
  // Print: a stroke — darker than the ground a few pixels away on both sides, across or along (the desk by the sheet's edge is
  // darker than the paper on one side only).
  const ink = new Uint8Array(n);
  let inkCount = 0;
  const S = 3;
  for (let y = S; y < h - S; y++)
    for (let x = S; x < w - S; x++) {
      const i = y * w + x;
      const v = L[i] + INK_STEP;
      if ((L[i - S] > v && L[i + S] > v) || (L[i - S * w] > v && L[i + S * w] > v)) {
        ink[i] = 1;
        inkCount++;
      }
    }
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i += 2) hist[Math.min(255, Math.max(0, Math.round(lum[i])))]++;
  let seen = 0;
  let paperLum = 255;
  const total = Math.ceil(n / 2);
  for (let v = 255; v >= 0; v--) {
    seen += hist[v];
    if (seen >= total * 0.25) {
      paperLum = v;
      break;
    }
  }
  return { mag, wall: wallOf(chans, w, h), dir, chans, ink, inkCount, paperLum, width: w, height: h };
}

/**
 * Where two different things meet: the same step 3 and 8 pixels either side of a pixel (a step's edge) — not a thin printed line,
 * which is a step only at one distance (paper on both sides past it). The most of four ways (across, along, both diagonals) and of
 * the channels.
 */
function wallOf(chans: [Float32Array, Float32Array, Float32Array], w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  const ways = [
    [1, 0],
    [0, 1],
    [0.7071, 0.7071],
    [0.7071, -0.7071],
  ];
  for (let y = 8; y < h - 8; y++)
    for (let x = 8; x < w - 8; x++) {
      const i = y * w + x;
      let most = 0;
      for (const [dx, dy] of ways) {
        const a3 = i + Math.round(dy * 3) * w + Math.round(dx * 3);
        const b3 = i - Math.round(dy * 3) * w - Math.round(dx * 3);
        const a6 = i + Math.round(dy * 8) * w + Math.round(dx * 8);
        const b6 = i - Math.round(dy * 6) * w - Math.round(dx * 6);
        let near = 0;
        let far = 0;
        for (const c of chans) {
          near = Math.max(near, Math.abs(c[a3] - c[b3]));
          far = Math.max(far, Math.abs(c[a6] - c[b6]));
        }
        const v = Math.min(near, far);
        if (v > most) most = v;
      }
      out[i] = most;
    }
  return out;
}

/** The straight lines the steps make (a Hough transform, each step voting only near its own direction), most voted first. */
export function linesOf(e: Edges): Line[] {
  const { mag, dir, width: w, height: h } = e;
  const D = Math.ceil(Math.hypot(w, h));
  const R = 2 * D + 1;
  const T = 180;
  const acc = new Float32Array(T * R);
  const cos = new Float32Array(T);
  const sin = new Float32Array(T);
  for (let t = 0; t < T; t++) {
    cos[t] = Math.cos((t * Math.PI) / 180);
    sin[t] = Math.sin((t * Math.PI) / 180);
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mag[i]) continue;
      let t0 = Math.round((dir[i] * 180) / Math.PI);
      t0 = ((t0 % 180) + 180) % 180;
      for (let d = -2; d <= 2; d++) {
        const t = (t0 + d + 180) % 180;
        const r = Math.round(x * cos[t] + y * sin[t]) + D;
        acc[t * R + r] += 1;
      }
    }
  const peaks: { t: number; r: number; v: number }[] = [];
  const min = Math.min(w, h) * MIN_VOTES;
  for (let t = 0; t < T; t++)
    for (let r = 0; r < R; r++) {
      const v = acc[t * R + r];
      if (v < min) continue;
      let top = true;
      for (let dt = -3; dt <= 3 && top; dt++)
        for (let dr = -4; dr <= 4; dr++) {
          if (!dt && !dr) continue;
          const tt = (t + dt + T) % T;
          // Across 0°/180° the same line has the opposite distance.
          const rr = t + dt < 0 || t + dt >= T ? 2 * D - r - dr : r + dr;
          if (rr < 0 || rr >= R) continue;
          const o = acc[tt * R + rr];
          if (o > v || (o === v && (dt < 0 || (dt === 0 && dr < 0)))) {
            top = false;
            break;
          }
        }
      if (top) peaks.push({ t, r, v });
    }
  peaks.sort((a, b) => b.v - a.v);
  return peaks.slice(0, 60).map((p) => ({ nx: cos[p.t], ny: sin[p.t], rho: p.r - D, votes: p.v }));
}

const meetLines = (a: Line, b: Line): Pt | null => {
  const det = a.nx * b.ny - a.ny * b.nx;
  if (Math.abs(det) < 1e-6) return null;
  return { x: (a.rho * b.ny - b.rho * a.ny) / det, y: (a.nx * b.rho - b.nx * a.rho) / det };
};

/** The line through two points. */
export function lineThrough(a: Pt, b: Pt): Line {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  return { nx, ny, rho: nx * a.x + ny * a.y, votes: 0 };
}

const inside = (x: number, y: number, w: number, h: number) => x >= 2 && y >= 2 && x <= w - 3 && y <= h - 3;

/** The inward unit normal of side a→b of a quad around (cx, cy). */
function inward(a: Pt, b: Pt, cx: number, cy: number): Pt {
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  let nx = -(b.y - a.y) / len;
  let ny = (b.x - a.x) / len;
  if (((a.x + b.x) / 2 - cx) * nx + ((a.y + b.y) / 2 - cy) * ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  return { x: nx, y: ny };
}

/**
 * How much of a side is really where one thing meets another: along it, a step near it and two different things either side,
 * the same way round all along (paper lighter than the desk, or the desk lighter — not by turns). Weighed by how much of it the
 * photo shows (a side mostly past the photo says little).
 */
function sideSupport(e: Edges, a: Pt, b: Pt, inn: Pt): number {
  const { mag, width: w, height: h } = e;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 8) return 0;
  const ux = (b.x - a.x) / len;
  const uy = (b.y - a.y) / len;
  const n = Math.max(12, Math.min(60, Math.round(len / 6)));
  let shown = 0;
  let up = 0;
  let down = 0;
  for (let k = 0; k < n; k++) {
    const s = ((k + 0.5) / n) * len;
    const px = a.x + ux * s;
    const py = a.y + uy * s;
    if (!inside(px, py, w, h)) continue;
    shown++;
    let at = 99;
    for (let d = 0; d <= 3 && at === 99; d++)
      for (const sg of d ? [1, -1] : [1]) {
        const x = Math.round(px + inn.x * d * sg);
        const y = Math.round(py + inn.y * d * sg);
        if (inside(x, y, w, h) && mag[y * w + x] > 0) {
          at = d * sg;
          break;
        }
      }
    if (at === 99) continue;
    const c = across(e, px + inn.x * at, py + inn.y * at, inn.x, inn.y, BAND + 1);
    if (c.diff < BAND_DIFF) continue;
    if (c.lum >= 0) up++;
    else down++;
  }
  if (!shown) return 0;
  return (Math.max(up, down) - Math.min(up, down) * 0.5) / n;
}

/** How much of a photo's own side, between two corners, paper reaches (the sheet goes on past the photo there). */
function frameSupport(e: Edges, a: Pt, b: Pt, inn: Pt): number {
  const { chans, width: w, height: h, paperLum } = e;
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  if (len < 8) return 0;
  const n = Math.max(12, Math.min(60, Math.round(len / 6)));
  let paper = 0;
  for (let k = 0; k < n; k++) {
    const s = (k + 0.5) / n;
    const px = Math.min(w - 1, Math.max(0, a.x + (b.x - a.x) * s + inn.x * 6));
    const py = Math.min(h - 1, Math.max(0, a.y + (b.y - a.y) * s + inn.y * 6));
    const l = sample(chans[0], w, h, px, py);
    const c = Math.abs(sample(chans[1], w, h, px, py)) + Math.abs(sample(chans[2], w, h, px, py));
    if (l >= paperLum * 0.72 && c < 40) paper++;
  }
  return (paper / n) * FRAME_SUPPORT;
}

function areaOf(q: Quad): number {
  let s = 0;
  for (let i = 0; i < 4; i++) s += q[i].x * q[(i + 1) % 4].y - q[(i + 1) % 4].x * q[i].y;
  return Math.abs(s) / 2;
}

function spreadOf(q: Quad): number {
  const d = (a: Pt, b: Pt) => Math.atan2(b.y - a.y, b.x - a.x);
  const apart = (x: number, y: number) => {
    let v = Math.abs(x - y) % Math.PI;
    if (v > Math.PI / 2) v = Math.PI - v;
    return (v * 180) / Math.PI;
  };
  const s = [0, 1, 2, 3].map((i) => d(q[i], q[(i + 1) % 4]));
  return Math.max(apart(s[0], s[2]), apart(s[1], s[3]));
}

/** Four corners that could be a page: convex, big enough, corners near square, within a little of the photo. */
function pageLike(q: Quad, w: number, h: number): boolean {
  for (const p of q) if (p.x < -w * 0.2 || p.y < -h * 0.2 || p.x > w * 1.2 || p.y > h * 1.2) return false;
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (!cross) return false;
    if (!sign) sign = Math.sign(cross);
    else if (Math.sign(cross) !== sign) return false;
    const v1x = a.x - b.x;
    const v1y = a.y - b.y;
    const v2x = c.x - b.x;
    const v2y = c.y - b.y;
    const ang = (Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y))))) * 180) / Math.PI;
    if (Math.abs(ang - 90) > ANGLE_OFF) return false;
  }
  return areaOf(q) >= w * h * MIN_AREA;
}

/** The share of the picture's print outside four corners (a table's frame inside the sheet leaves the rest of the sheet out). */
export function inkOutside(e: Edges, q: Quad, margin = 2): number {
  const { ink, inkCount, width: w, height: h } = e;
  if (inkCount < 40) return 0;
  const step = Math.max(1, Math.round(Math.sqrt((w * h) / 60000)));
  let out = 0;
  let all = 0;
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
  const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
  const ns = [0, 1, 2, 3].map((k) => inward(q[k], q[(k + 1) % 4], cx, cy));
  for (let y = 0; y < h; y += step)
    for (let x = 0; x < w; x += step) {
      if (!ink[y * w + x]) continue;
      all++;
      for (let k = 0; k < 4; k++)
        if ((x - q[k].x) * ns[k].x + (y - q[k].y) * ns[k].y < -margin) {
          out++;
          break;
        }
    }
  return all ? out / all : 0;
}

/**
 * The sheet's four sides in a picture (a few hundred pixels across), or null — no four lines close a page that is really there (the
 * caller keeps the photo as the page). `extra` — corners found another way (a bright patch), weighed the same.
 */
export function findSheetEdges(img: Pixels, extra: Quad[] = [], edges?: Edges): SheetEdges | null {
  const e = edges ?? edgesOf(img);
  const { width: w, height: h } = e;
  const lines = linesOf(e);
  const across_ = lines.filter((l) => Math.abs(l.ny) >= Math.abs(l.nx)).slice(0, MAX_LINES);
  const along = lines.filter((l) => Math.abs(l.ny) < Math.abs(l.nx)).slice(0, MAX_LINES);
  across_.push({ nx: 0, ny: 1, rho: 0, votes: 0, frame: 0 }, { nx: 0, ny: 1, rho: h - 1, votes: 0, frame: 2 });
  along.push({ nx: 1, ny: 0, rho: 0, votes: 0, frame: 3 }, { nx: 1, ny: 0, rho: w - 1, votes: 0, frame: 1 });
  const yAt = (l: Line) => (l.rho - l.nx * (w / 2)) / l.ny;
  const xAt = (l: Line) => (l.rho - l.ny * (h / 2)) / l.nx;
  const quads: { q: Quad; frame: boolean[]; from: number }[] = [];
  for (const top of across_)
    for (const bottom of across_) {
      if (yAt(bottom) - yAt(top) < h * 0.2) continue;
      for (const left of along)
        for (const right of along) {
          if (xAt(right) - xAt(left) < w * 0.15) continue;
          const frame = [top, right, bottom, left].map((s) => s.frame !== undefined);
          if (frame.every(Boolean)) continue;
          const tl = meetLines(top, left);
          const tr = meetLines(top, right);
          const br = meetLines(bottom, right);
          const bl = meetLines(bottom, left);
          if (!tl || !tr || !br || !bl) continue;
          quads.push({ q: [tl, tr, br, bl], frame, from: -1 });
        }
    }
  extra.forEach((q, from) => quads.push({ q, frame: [0, 1, 2, 3].map((k) => onFrame(q[k], q[(k + 1) % 4], w, h)), from }));
  const scored: { q: Quad; frame: boolean[]; score: number; from: number }[] = [];
  for (const { q, frame, from } of quads) {
    if (!pageLike(q, w, h)) continue;
    if (spreadOf(q) > (frame.some(Boolean) ? SPREAD_CUT : SPREAD)) continue;
    const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
    const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
    let total = 0;
    let lenSum = 0;
    for (let k = 0; k < 4; k++) {
      const a = q[k];
      const b = q[(k + 1) % 4];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      lenSum += len;
      const inn = inward(a, b, cx, cy);
      total += (frame[k] ? frameSupport(e, a, b, inn) : sideSupport(e, a, b, inn)) * len;
    }
    const area = areaOf(q) / (w * h);
    scored.push({ q, frame, from, score: (total / lenSum) * (0.7 + 0.3 * Math.min(1, area / 0.55)) });
  }
  scored.sort((a, b) => b.score - a.score);
  let best: SheetEdges | null = null;
  // The extra ones are weighed whatever their place.
  const look = [...scored.slice(0, 40), ...scored.slice(40).filter((x) => x.from >= 0)];
  for (const s of look) {
    const score = s.score * (1 - Math.min(0.9, 3 * inkOutside(e, s.q)));
    if (!best || score > best.score) best = { quad: s.q, score, frame: s.frame, from: s.from };
  }
  if (!best || best.score < SHEET_SURE) return null;
  return { ...best, quad: refine(e, best.quad, best.frame) };
}

const onFrame = (a: Pt, b: Pt, w: number, h: number, tol?: number) => {
  const t = tol ?? Math.max(1, Math.min(w, h) * 0.01);
  return (a.x <= t && b.x <= t) || (a.x >= w - 1 - t && b.x >= w - 1 - t) || (a.y <= t && b.y <= t) || (a.y >= h - 1 - t && b.y >= h - 1 - t);
};

/**
 * Each side set exactly on its step: along it, the strongest step within a few pixels (between pixels — a parabola through three),
 * a straight line through those points (the far ones dropped), the corners where the lines meet. A photo's own side stays.
 */
export function refine(e: Edges, q: Quad, frame: boolean[], reach = 4): Quad {
  const { mag, width: w, height: h } = e;
  const lines: Line[] = [];
  for (let k = 0; k < 4; k++) {
    const a = q[k];
    const b = q[(k + 1) % 4];
    const base = lineThrough(a, b);
    if (frame[k]) {
      lines.push(base);
      continue;
    }
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    const pts: Pt[] = [];
    for (let s = len * 0.05; s < len * 0.95; s += Math.max(1.5, len / 150)) {
      const px = a.x + ux * s;
      const py = a.y + uy * s;
      let bestD = 0;
      let bestV = 0;
      for (let d = -reach; d <= reach; d++) {
        const x = Math.round(px + base.nx * d);
        const y = Math.round(py + base.ny * d);
        if (!inside(x, y, w, h)) continue;
        const v = mag[y * w + x];
        if (v > bestV) {
          bestV = v;
          bestD = d;
        }
      }
      if (!bestV) continue;
      const at = (d: number) => {
        const x = Math.round(px + base.nx * d);
        const y = Math.round(py + base.ny * d);
        return inside(x, y, w, h) ? mag[y * w + x] : 0;
      };
      const l0 = at(bestD - 1);
      const r0 = at(bestD + 1);
      const den = l0 - 2 * bestV + r0;
      const off = den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (l0 - r0)) / den)) : 0;
      pts.push({ x: px + base.nx * (bestD + off), y: py + base.ny * (bestD + off) });
    }
    lines.push(fitLine(pts, base));
  }
  const out: Pt[] = [];
  for (let k = 0; k < 4; k++) {
    const p = meetLines(lines[(k + 3) % 4], lines[k]);
    if (!p) return q;
    out.push(p);
  }
  // Moved by more than a little (a stray line took it) — the corners as found.
  for (let k = 0; k < 4; k++) if (Math.hypot(out[k].x - q[k].x, out[k].y - q[k].y) > Math.max(reach * 1.6, Math.min(w, h) * 0.03)) return q;
  return out as Quad;
}

/** A straight line through points (total least squares), the farthest dropped; too few — the line as it was. */
function fitLine(pts: Pt[], was: Line): Line {
  let use = pts;
  let line = was;
  for (let round = 0; round < 3; round++) {
    if (use.length < 8) return round ? line : was;
    let mx = 0;
    let my = 0;
    for (const p of use) {
      mx += p.x;
      my += p.y;
    }
    mx /= use.length;
    my /= use.length;
    let sxx = 0;
    let syy = 0;
    let sxy = 0;
    for (const p of use) {
      sxx += (p.x - mx) * (p.x - mx);
      syy += (p.y - my) * (p.y - my);
      sxy += (p.x - mx) * (p.y - my);
    }
    // The line's direction: the one of most spread; its normal square to it.
    const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    let nx = -Math.sin(theta);
    let ny = Math.cos(theta);
    if (nx * was.nx + ny * was.ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    line = { nx, ny, rho: nx * mx + ny * my, votes: use.length };
    const far = use.map((p) => Math.abs(nx * p.x + ny * p.y - line.rho));
    const limit = Math.max(0.8, [...far].sort((a, b) => a - b)[Math.floor(far.length * 0.8)] * 1.5);
    use = use.filter((_, i) => far[i] <= limit);
  }
  return line;
}

/* ---------- The sheet as what differs from the desk ---------- */

/** A border pixel this far from the sheet's colour is the desk… */
const DESK_SEED = 24;
/** …and at least this share of the border is desk (else the sheet fills the photo: no desk to grow from). */
const DESK_SHARE = 0.06;
/** Going into a colour nearer the other's costs this much step for each step of colour nearer. */
const CROSS = 1.6;
/** The sheet fills at least this much of its corners. */
const REGION_FILL = 0.84;
/** Paper: at least this share of it light and of little colour. */
const REGION_PAPER = 0.55;

export interface Region {
  quad: Quad;
  /** Which sides lie along the photo's own edge. */
  frame: boolean[];
  fill: number;
}

/**
 * The sheet as what is not the desk (a marker watershed): the sheet grows from the photo's middle, the desk from the border where it
 * differs from the sheet, both across the gentlest steps first — they meet on the steepest, the sheet's edge, a torn or curled one
 * too; a weak spot in the edge lets the desk in only that far, the sheet is there already. Its outline's four corners — if it is a
 * sheet (fills them, big enough, square enough, mostly paper). A sheet the photo cut keeps its cut sides on the photo's edge.
 */
export function regionQuad(e: Edges): Region | null {
  const { chans, wall, width: w, height: h, paperLum } = e;
  const [L, A, B] = chans;
  const n = w * h;
  // The sheet's colour: the middle of the photo's middle.
  const mid: number[] = [];
  for (let y = Math.round(h * 0.4); y < h * 0.6; y += 2) for (let x = Math.round(w * 0.4); x < w * 0.6; x += 2) mid.push(y * w + x);
  const med = (c: Float32Array, at: number[]) => {
    const v = at.map((i) => c[i]).sort((a, b) => a - b);
    return v[v.length >> 1];
  };
  const pl = med(L, mid);
  const pa = med(A, mid);
  const pb = med(B, mid);
  if (pl < Math.min(130, paperLum * 0.6) || Math.abs(pa) + Math.abs(pb) > 50) return null;
  const border: number[] = [];
  for (let x = 0; x < w; x++) border.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) border.push(y * w, y * w + w - 1);
  const label = new Uint8Array(n);
  // A bucket queue by steepness (0…255).
  const level = new Uint8Array(n);
  const buckets: number[][] = Array.from({ length: 256 }, () => []);
  const steep = (i: number) => Math.min(255, Math.round(wall[i] * 2));
  let desk = 0;
  for (const i of border)
    if (Math.abs(L[i] - pl) > DESK_SEED || Math.abs(A[i] - pa) > DESK_SEED || Math.abs(B[i] - pb) > DESK_SEED) {
      label[i] = 1;
      buckets[0].push(i);
      desk++;
    }
  if (desk < border.length * DESK_SHARE) return null;
  // The desk's colour: the middle of the border that is not the sheet.
  const deskAt = border.filter((i) => label[i] === 1);
  const dl = med(L, deskAt);
  const da = med(A, deskAt);
  const db = med(B, deskAt);
  // How much nearer a pixel is to the other's colour than to its own region's (by the larger channel gap).
  const gap = (i: number, l: number, a: number, b: number) => Math.max(Math.abs(L[i] - l), Math.abs(A[i] - a), Math.abs(B[i] - b));
  const toward = (i: number, desk: boolean) => (desk ? gap(i, dl, da, db) - gap(i, pl, pa, pb) : gap(i, pl, pa, pb) - gap(i, dl, da, db));
  for (const i of mid)
    if (!label[i] && Math.abs(L[i] - pl) <= DESK_SEED && Math.abs(A[i] - pa) <= DESK_SEED && Math.abs(B[i] - pb) <= DESK_SEED) {
      label[i] = 2;
      buckets[0].push(i);
    }
  for (let lv = 0; lv < 256; lv++) {
    const b = buckets[lv];
    while (b.length) {
      const i = b.pop() as number;
      const x = i % w;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < n - w ? i + w : -1];
      for (const j of nb) {
        if (j < 0 || label[j]) continue;
        label[j] = label[i];
        // Into the other's colour only up a step, the more the nearer to it: the desk does not run over paper, the sheet over the desk.
        const cost = Math.max(0, toward(j, label[i] === 1)) * CROSS;
        const l = Math.min(255, Math.round(Math.max(lv, steep(j) + cost)));
        level[j] = l;
        buckets[l].push(j);
      }
    }
  }
  // The sheet: its part opened (a thin run of desk or crease taken by it goes), the largest piece, its holes filled.
  let mask: Uint8Array = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (label[i] === 2) mask[i] = 1;
  const r = Math.max(2, Math.round(Math.min(w, h) / 160));
  mask = filledHoles(largestPiece(grown(grown(mask, w, h, r, false), w, h, r, true), w, h), w, h);
  let area = 0;
  let paper = 0;
  const edge: Pt[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (!mask[i]) continue;
      area++;
      if (L[i] >= Math.min(130, paperLum * 0.6) && Math.abs(A[i]) + Math.abs(B[i]) < 50) paper++;
      if (!x || !y || x === w - 1 || y === h - 1 || !mask[i - 1] || !mask[i + 1] || !mask[i - w] || !mask[i + w]) edge.push({ x: x + 0.5, y: y + 0.5 });
    }
  if (area < n * MIN_AREA || area > n * 0.97 || paper / area < REGION_PAPER) return null;
  const four = largestQuad(simplify(hull(edge), 40));
  if (!four) return null;
  const rough = orderCorners(four);
  // Each side: a straight line through the outline's points along it (RANSAC — a torn bit or a curl is not the side).
  const near = Math.max(4, Math.min(w, h) * 0.04);
  const lines: Line[] = [];
  const frame: boolean[] = [];
  for (let k = 0; k < 4; k++) {
    const a = rough[k];
    const b = rough[(k + 1) % 4];
    const base = lineThrough(a, b);
    const cut = onFrame(a, b, w, h);
    frame.push(cut);
    if (cut) {
      lines.push(base);
      continue;
    }
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    const pts = edge.filter((p) => {
      const t = (p.x - a.x) * ux + (p.y - a.y) * uy;
      return t > len * 0.06 && t < len * 0.94 && Math.abs(base.nx * p.x + base.ny * p.y - base.rho) <= near;
    });
    lines.push(ransacLine(pts, base, len * 0.3));
  }
  const corners: Pt[] = [];
  for (let k = 0; k < 4; k++) {
    const p = meetLines(lines[(k + 3) % 4], lines[k]);
    if (!p) return null;
    corners.push(p);
  }
  const quad = corners as Quad;
  if (!pageLike(quad, w, h)) return null;
  const fill = area / areaOf(quad);
  if (fill < REGION_FILL || fill > 1.1) return null;
  if (frame.every(Boolean)) return null;
  // Print left outside: the sheet was cut short (a part of it the desk's colour) — not it.
  const left = inkOutside(e, quad);
  if (left > INK_LEFT) return null;
  return { quad, frame, fill };
}

/** Print left outside a sheet found by its colour: at most this share. */
const INK_LEFT = 0.04;

/** A binary picture eroded (`grow` false) or dilated by a square of radius `r`. */
function grown(m: Uint8Array, w: number, h: number, r: number, grow: boolean): Uint8Array {
  const sum = new Int32Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += m[y * w + x];
      sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1] + row;
    }
  }
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const s = sum[y1 * (w + 1) + x1] - sum[y0 * (w + 1) + x1] - sum[y1 * (w + 1) + x0] + sum[y0 * (w + 1) + x0];
      out[y * w + x] = grow ? (s > 0 ? 1 : 0) : s === (y1 - y0) * (x1 - x0) ? 1 : 0;
    }
  }
  return out;
}

/** The largest 4-connected piece of a binary picture. */
function largestPiece(m: Uint8Array, w: number, h: number): Uint8Array {
  const n = w * h;
  const label = new Int32Array(n);
  const queue = new Int32Array(n);
  let best = 0;
  let bestSize = 0;
  let next = 0;
  for (let s = 0; s < n; s++) {
    if (!m[s] || label[s]) continue;
    next++;
    let head = 0;
    let tail = 0;
    label[s] = next;
    queue[tail++] = s;
    while (head < tail) {
      const i = queue[head++];
      const x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < n - w ? i + w : -1])
        if (j >= 0 && m[j] && !label[j]) {
          label[j] = next;
          queue[tail++] = j;
        }
    }
    if (tail > bestSize) {
      bestSize = tail;
      best = next;
    }
  }
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) if (label[i] === best && best) out[i] = 1;
  return out;
}

/** Holes filled: what is not reached from the border through the outside. */
function filledHoles(m: Uint8Array, w: number, h: number): Uint8Array {
  const n = w * h;
  const out = new Uint8Array(n).fill(1);
  const queue = new Int32Array(n);
  let tail = 0;
  const put = (i: number) => {
    if (!m[i] && out[i]) {
      out[i] = 0;
      queue[tail++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    put(x);
    put((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    put(y * w);
    put(y * w + w - 1);
  }
  for (let head = 0; head < tail; head++) {
    const i = queue[head];
    const x = i % w;
    if (x > 0) put(i - 1);
    if (x < w - 1) put(i + 1);
    if (i >= w) put(i - w);
    if (i < n - w) put(i + w);
  }
  return out;
}

/** The line most points lie on (within 1.5 px), fitted through them; too few — the line as it was. */
function ransacLine(pts: Pt[], was: Line, enough: number): Line {
  if (pts.length < Math.max(8, enough)) return was;
  let seed = 12345;
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  let best: Pt[] = [];
  for (let it = 0; it < 80; it++) {
    const p = pts[Math.floor(rnd() * pts.length)];
    const q = pts[Math.floor(rnd() * pts.length)];
    if (Math.hypot(q.x - p.x, q.y - p.y) < 10) continue;
    const l = lineThrough(p, q);
    // Near the side's own direction (a corner's other side is not it).
    if (Math.abs(l.nx * was.nx + l.ny * was.ny) < 0.97) continue;
    const ins = pts.filter((r) => Math.abs(l.nx * r.x + l.ny * r.y - l.rho) <= 1.5);
    if (ins.length > best.length) best = ins;
  }
  if (best.length < enough) return was;
  return fitLine(best, was);
}

export interface Sheet {
  quad: Quad;
  /** Which sides are the photo's own (the sheet goes on past the photo there). */
  frame: boolean[];
  how: 'region' | 'lines' | 'patch';
}

/**
 * The sheet in a picture: what differs from the desk (`regionQuad`); else the bright patch found before (`patch`, findPaper); else four
 * lines (`findSheetEdges`); else none — each with its sides set on their straight steps.
 */
export function findSheet(img: Pixels, patch?: Quad): Sheet | null {
  const e = edgesOf(img);
  const { width: w, height: h } = e;
  // Whatever found it, no print is left outside (a side set on a column of print, a cut sheet's side moved in), and its sides run
  // the way the print does (a shadow across the desk is not the sheet's edge).
  const print = printAngle(img);
  const kept = (s: Sheet): Sheet | null => {
    if (inkOutside(e, s.quad, Math.min(w, h) * 0.008) > INK_CUT) return null;
    const along = quadAngle(s.quad, s.frame);
    if (print !== null && along !== null && Math.abs(along - print) > PRINT_OFF) return null;
    return s;
  };
  const r = regionQuad(e);
  const byRegion = r && kept({ quad: refine(e, r.quad, r.frame), frame: r.frame, how: 'region' });
  if (byRegion) return byRegion;
  if (patch) {
    // The patch's corners came in a little off its edge (findPaper's EDGE_IN): back out to it first.
    const cx = (patch[0].x + patch[1].x + patch[2].x + patch[3].x) / 4;
    const cy = (patch[0].y + patch[1].y + patch[2].y + patch[3].y) / 4;
    const out = patch.map((p) => ({ x: cx + (p.x - cx) / (1 - PATCH_IN), y: cy + (p.y - cy) / (1 - PATCH_IN) })) as Quad;
    // A side that near the photo's edge is the photo's.
    const tol = Math.min(w, h) * 0.02;
    const frame = [0, 1, 2, 3].map((k) => onFrame(out[k], out[(k + 1) % 4], w, h, tol));
    const byPatch = kept({ quad: refine(e, out, frame, 7), frame, how: 'patch' }) ?? kept({ quad: out, frame, how: 'patch' });
    if (byPatch) return byPatch;
  }
  const l = findSheetEdges(img, [], e);
  return l ? kept({ quad: l.quad, frame: l.frame, how: 'lines' }) : null;
}

/** A sheet's sides run within this many degrees of its print's lines. */
const PRINT_OFF = 7;

/** The angle (degrees, -90…90) of a line from a to b. */
const angleOf = (a: Pt, b: Pt) => {
  let d = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  while (d > 90) d -= 180;
  while (d <= -90) d += 180;
  return d;
};

/** Which way a sheet's lines run (degrees): its seen top and bottom, else its seen sides less a quarter turn; none seen — null. */
export function quadAngle(q: Quad, frame: boolean[]): number | null {
  const across: number[] = [];
  if (!frame[0]) across.push(angleOf(q[0], q[1]));
  if (!frame[2]) across.push(angleOf(q[3], q[2]));
  if (across.length) return across.reduce((a, b) => a + b, 0) / across.length;
  const down: number[] = [];
  if (!frame[1]) down.push(angleOf(q[1], q[2]));
  if (!frame[3]) down.push(angleOf(q[0], q[3]));
  if (!down.length) return null;
  const d = down.reduce((a, b) => a + b, 0) / down.length;
  return d > 0 ? d - 90 : d + 90;
}

/**
 * Which way the print's lines run in a photo (degrees, the way `skewOf` turns a page), when it says so clearly (its rows of strokes
 * line up much better at that angle than at none); else null.
 */
export function printAngle(img: Pixels, most = 30): number | null {
  const { data, width: w, height: h } = img;
  const xs: number[] = [];
  const ys: number[] = [];
  const lum = (x: number, y: number) => {
    const j = (y * w + x) * 4;
    return 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
  };
  for (let y = 3; y < h - 3; y++)
    for (let x = 0; x < w; x += 2) {
      const v = lum(x, y);
      if (v < 140 && (lum(x, y - 3) > v + 40 || lum(x, y + 3) > v + 40)) {
        xs.push(x - w / 2);
        ys.push(y - h / 2);
      }
    }
  const count = xs.length;
  if (count < 300) return null;
  const span = Math.ceil(Math.hypot(w, h)) + 2;
  const rows = new Float64Array(span);
  const unevenAt = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    const sin = Math.sin(a);
    const cos = Math.cos(a);
    rows.fill(0);
    for (let k = 0; k < count; k++) rows[Math.round(ys[k] * cos - xs[k] * sin + span / 2)]++;
    let sum = 0;
    for (let r = 0; r < span; r++) sum += rows[r] * rows[r];
    return sum;
  };
  let best = 0;
  let bestAt = 0;
  let worst = Infinity;
  for (let deg = -most; deg <= most; deg += 1) {
    const u = unevenAt(deg);
    if (u > bestAt) {
      bestAt = u;
      best = deg;
    }
    if (u < worst) worst = u;
  }
  for (let deg = best - 0.8; deg <= best + 0.81; deg += 0.2) {
    const u = unevenAt(deg);
    if (u > bestAt) {
      bestAt = u;
      best = deg;
    }
  }
  return bestAt >= worst * PRINT_SURE ? best : null;
}

/** Print's rows say which way they run when at their best they line up this much better than at their worst. */
const PRINT_SURE = 1.6;

/** Print left outside a sheet as found (past a sliver along its sides): at most this share. */
const INK_CUT = 0.03;
/** How far in findPaper sets a sheet's corners (its EDGE_IN). */
const PATCH_IN = 0.012;
