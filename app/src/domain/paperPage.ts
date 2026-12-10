import type { Pt, Quad } from './paperScan';

/*
 * The flat page a photographed sheet becomes (v1.67.1, the owner: «выравнивание по листу A4… выровнялся по перспективе, из 3D
 * превратился в 2D… после печати не отличишь, фотография это или напечатали оригинальный файл»): what is past the photo's edge
 * (`squareCut`), the sheet's true proportions under the photo's perspective (`trueRatio` — a rectangle seen by a camera), an A-series
 * sheet made exactly A4's √2 (`pageRatio`), the page's pixels (`pageSize`) and where it lies on an A4 page of the PDF (`onA4`). Pure.
 */

/** A4 (and every A-series sheet): its long side √2 its short one. */
export const A_RATIO = Math.SQRT2;
/** A sheet within this share of √2, with all four sides seen, is an A-series sheet. */
const A_NEAR = 0.07;
/** A4 in PDF points. */
export const A4_PT = { w: 595.28, h: 841.89 };
/** A printer's margin (points) around a page that is not a whole A4 sheet. */
const MARGIN_PT = 20;
/** A till receipt: at least this much taller than wide; printed this wide (80 mm paper roll). */
const RECEIPT_RATIO = 1.9;
const RECEIPT_PT = 226.8;

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

interface Ln {
  nx: number;
  ny: number;
  rho: number;
}
const through = (p: Pt, dx: number, dy: number): Ln => {
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  return { nx, ny, rho: nx * p.x + ny * p.y };
};
const meet = (a: Ln, b: Ln): Pt | null => {
  const det = a.nx * b.ny - a.ny * b.nx;
  if (Math.abs(det) < 1e-9) return null;
  return { x: (a.rho * b.ny - b.rho * a.ny) / det, y: (a.nx * b.rho - b.nx * a.rho) / det };
};

/** A convex polygon clipped by a half-plane (nx·x + ny·y ≥ rho kept). */
function clip(poly: Pt[], l: Ln): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const da = a.x * l.nx + a.y * l.ny - l.rho;
    const db = b.x * l.nx + b.y * l.ny - l.rho;
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

/**
 * A sheet the photo cut (`frame` — which of its sides are the photo's own edge): each such side laid square to the sheet's own
 * sides — along the opposite side when that one is seen, else square to a seen neighbour — and as far out as the photo shows any of
 * the sheet; the page keeps all of it, what is past the photo is blank. No side seen — the photo as it is.
 */
export function squareCut(q: Quad, frame: boolean[], w: number, h: number): Quad {
  if (!frame.some(Boolean)) return q;
  if (frame.every(Boolean)) return [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
  const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
  const dirOf = (k: number) => ({ x: q[(k + 1) % 4].x - q[k].x, y: q[(k + 1) % 4].y - q[k].y });
  // Each side's line, its inside toward the middle.
  const lineOf = (p: Pt, dx: number, dy: number): Ln => {
    const l = through(p, dx, dy);
    return cx * l.nx + cy * l.ny >= l.rho ? l : { nx: -l.nx, ny: -l.ny, rho: -l.rho };
  };
  // What the photo shows of the sheet: the photo inside its seen sides.
  let shown: Pt[] = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  for (let k = 0; k < 4; k++) if (!frame[k]) shown = clip(shown, lineOf(q[k], dirOf(k).x, dirOf(k).y));
  if (shown.length < 3) return q;
  const lines: Ln[] = [];
  for (let k = 0; k < 4; k++) {
    const d = dirOf(k);
    if (!frame[k]) {
      lines.push(lineOf(q[k], d.x, d.y));
      continue;
    }
    const opp = (k + 2) % 4;
    let dx: number;
    let dy: number;
    if (!frame[opp]) {
      const o = dirOf(opp);
      dx = -o.x;
      dy = -o.y;
    } else {
      // Square to the seen neighbour(s), the way round this side goes.
      const prev = (k + 3) % 4;
      const next = (k + 1) % 4;
      let ux = 0;
      let uy = 0;
      if (!frame[prev]) {
        const p = dirOf(prev);
        ux += p.x / (Math.hypot(p.x, p.y) || 1);
        uy += p.y / (Math.hypot(p.x, p.y) || 1);
      }
      if (!frame[next]) {
        const p = dirOf(next);
        ux -= p.x / (Math.hypot(p.x, p.y) || 1);
        uy -= p.y / (Math.hypot(p.x, p.y) || 1);
      }
      // The neighbour runs into this side: this side runs square to it.
      dx = -uy;
      dy = ux;
      if (dx * d.x + dy * d.y < 0) {
        dx = -dx;
        dy = -dy;
      }
    }
    // Through the point of the shown sheet farthest out past this side.
    const base = lineOf(q[k], dx, dy);
    let far = shown[0];
    let most = Infinity;
    for (const p of shown) {
      const s = p.x * base.nx + p.y * base.ny;
      if (s < most) {
        most = s;
        far = p;
      }
    }
    lines.push(lineOf(far, dx, dy));
  }
  const out: Pt[] = [];
  for (let k = 0; k < 4; k++) {
    const p = meet(lines[(k + 3) % 4], lines[k]);
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return q;
    out.push(p);
  }
  // Far off (a neighbour nearly parallel to the side set) — as it was.
  const span = Math.hypot(w, h);
  if (out.some((p) => p.x < -span || p.y < -span || p.x > w + span || p.y > h + span)) return q;
  return out as Quad;
}

/**
 * The sheet's own width ÷ height, seen through the photo's perspective (Zhang & He, «Whiteboard scanning»: a rectangle's four
 * corners give the camera's focal length and the rectangle's proportions; the photo's middle is where the camera looked). A sheet
 * seen nearly flat, or corners that do not make a camera — by its sides' lengths.
 */
export function trueRatio(q: Quad, w: number, h: number): number {
  const [tl, tr, br, bl] = q;
  const bySides = (dist(tl, tr) + dist(bl, br)) / Math.max(1e-6, dist(tl, bl) + dist(tr, br));
  const v = (p: Pt) => [p.x - w / 2, p.y - h / 2, 1];
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const m1 = v(tl);
  const m2 = v(tr);
  const m3 = v(bl);
  const m4 = v(br);
  const c14 = cross(m1, m4);
  const k2 = dot(c14, m3) / dot(cross(m2, m4), m3);
  const k3 = dot(c14, m2) / dot(cross(m3, m4), m2);
  if (!Number.isFinite(k2) || !Number.isFinite(k3)) return bySides;
  const n2 = [k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 * m2[2] - m1[2]];
  const n3 = [k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 * m3[2] - m1[2]];
  const long = Math.max(w, h);
  // Seen square on: no perspective to read a focal length from.
  if (Math.abs(n2[2] * n3[2]) < 1e-9) return bySides;
  const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
  // A phone's camera: its focal length is about the photo's long side (0.6…2.5 of it).
  if (!(f2 > 0) || Math.sqrt(f2) < long * 0.6 || Math.sqrt(f2) > long * 2.5) return bySides;
  const a = Math.sqrt((n2[0] * n2[0] + n2[1] * n2[1]) / f2 + n2[2] * n2[2]);
  const b = Math.sqrt((n3[0] * n3[0] + n3[1] * n3[1]) / f2 + n3[2] * n3[2]);
  const r = a / b;
  // Far from what its sides say (a corner a little off makes a wild camera) — its sides.
  if (!Number.isFinite(r) || r <= 0 || Math.abs(Math.log(r / bySides)) > 0.35) return bySides;
  return r;
}

/** The page's width ÷ height: the sheet's own (all four sides seen — through the perspective), A4's exactly when it is near √2. */
export function pageRatio(q: Quad, w: number, h: number, seen: boolean): number {
  const [tl, tr, br, bl] = q;
  const r = seen ? trueRatio(q, w, h) : (dist(tl, tr) + dist(bl, br)) / Math.max(1e-6, dist(tl, bl) + dist(tr, br));
  if (!seen) return r;
  if (Math.abs(1 / r - A_RATIO) <= A_RATIO * A_NEAR) return 1 / A_RATIO;
  if (Math.abs(r - A_RATIO) <= A_RATIO * A_NEAR) return A_RATIO;
  return r;
}

/**
 * The page in pixels: as sharp as the photo shows the sheet (a quarter more — print reads better a little larger), at least `least`
 * long (a sheet photographed from afar, printed on A4 — made larger, at most 2.5 times what the photo shows), at most `max`.
 */
export function pageSize(q: Quad, ratio: number, max: number, least = 0): { w: number; h: number } {
  const [tl, tr, br, bl] = q;
  const shown = Math.max(dist(tl, tr), dist(bl, br), dist(tl, bl), dist(tr, br));
  const long = Math.max(1, Math.min(max, Math.round(Math.max(shown * 1.25, Math.min(least, shown * 2.5)))));
  return ratio >= 1 ? { w: long, h: Math.max(1, Math.round(long / ratio)) } : { w: Math.max(1, Math.round(long * ratio)), h: long };
}

/** Where a page lies on A4 (points): an A-series sheet fills it; a till receipt at a roll's width at the top; anything else as large as fits. */
export function onA4(w: number, h: number): { landscape: boolean; x: number; y: number; w: number; h: number } {
  const r = w / h;
  if (Math.abs(1 / r - A_RATIO) < 0.01) return { landscape: false, x: 0, y: 0, w: A4_PT.w, h: A4_PT.h };
  if (Math.abs(r - A_RATIO) < 0.01) return { landscape: true, x: 0, y: 0, w: A4_PT.h, h: A4_PT.w };
  if (h / w >= RECEIPT_RATIO) {
    const room = A4_PT.h - MARGIN_PT * 2;
    const pw = Math.min(RECEIPT_PT, room * r);
    const ph = pw / r;
    return { landscape: false, x: (A4_PT.w - pw) / 2, y: MARGIN_PT, w: pw, h: ph };
  }
  const landscape = r > 1.1;
  const W = landscape ? A4_PT.h : A4_PT.w;
  const H = landscape ? A4_PT.w : A4_PT.h;
  const k = Math.min((W - MARGIN_PT * 2) / w, (H - MARGIN_PT * 2) / h);
  return { landscape, x: (W - w * k) / 2, y: (H - h * k) / 2, w: w * k, h: h * k };
}
