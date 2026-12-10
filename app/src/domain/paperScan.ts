/*
 * A photographed paper as a scanner gives it (v1.67, the owner's note №51: «после того как сфотографировал инвойсы расходов и тд,
 * чтобы отображались не как фото а как после сканирования в принтере, чтобы мог потом напечатать копии»): the sheet found in the
 * photo (`findPaper`), straightened to a flat page (`warpPaper`) and its paper made white, its print dark (`whitenPaper`). Pure —
 * pixels in, pixels out; the canvas work is services/paperScanDraw.ts, what is kept and shown — services/paperScan.ts.
 *
 * Nothing guessed: a sheet is a bright, low-colour four-cornered shape that fills its corners (`PAPER_FILL`), big enough
 * (`PAPER_AREA`), not too slanted; otherwise there is no sheet — the photo stays a photo (a photo of a part, a screenshot).
 *
 * Tuned on the garage's own photos (10/12/2026, 190 — supplier invoices, expense receipts, payment slips; read on the PC only,
 * never in the repository): the phone's shadow across the sheet is paper in shade — joined to the sheet when print goes on in it
 * (`SHADE_STEP`), divided out when whitened (`SHADE_LOW`…`SHADE_TINT`); the desk's light shaped by a shadow is not a sheet (its
 * opposite sides far from parallel — `sidesSpread`): the whole photo is the page then; a side the photo's edge cut is laid along
 * the sheet's own (`uncut`); a receipt on a desk of its own white (its edge is not seen) is levelled by its print (`skewOf`).
 */

export interface Pt {
  x: number;
  y: number;
}

/** The sheet's corners: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Pt, Pt, Pt, Pt];

export interface Pixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

/** A sheet covers at least this share of the photo. */
export const PAPER_AREA = 0.12;
/** Its bright shape fills at least this share of the four corners found (a part, a hand, a glare — not four-cornered). */
export const PAPER_FILL = 0.86;
/** The sheet's brightness less its colour, on average (print included), at least this — paper, not a table or a coloured part. */
export const PAPER_LIGHT = 90;
/** Each corner's angle within this of a right angle (degrees) — a photo taken from the side is still a page, a triangle is not. */
const ANGLE_OFF = 45;
/** Opposite sides at least this share of each other. */
const SIDE_RATIO = 0.45;
/** Corners this close to the photo's own (a share of its side) — the sheet fills the photo. */
const EDGE = 0.04;
/** The light shape brighter than what is around it by at least this (a sheet on a darker table). */
const CONTRAST = 20;
/** A corner this close to the photo's side (a share of the shorter side) — the photo's edge cut the sheet there. */
const CUT_EDGE = 0.01;
/** A shaded sheet: the split lowered this much at a time… */
const SHADE_STEP = 12;
/** …down to this far above the desk's own light. */
const SHADE_ABOVE = 10;
/** A sheet's opposite sides at most this many degrees from parallel when the photo's edge cuts it… */
const SPREAD_AT_EDGE = 12;
/** …and when it does not (a sheet photographed from the side). */
const SPREAD_ANY = 20;
/** The corners moved this share toward the middle: the sheet's very edge (and the table beside it) is not the page. */
const EDGE_IN = 0.012;

/** A cell's light at least this share of the paper's — paper. */
const SHADE_TOP = 0.62;
/** Below this share — print whatever its colour (a black band); between the two — a shadow if it keeps the paper's colour. */
const SHADE_LOW = 0.3;
/** A shadow's channels darker by about the same share of the paper's (at most this many times apart): not a red or blue box. */
const SHADE_TINT = 1.3;

/** The threshold that splits a histogram best in two (Otsu). */
export function otsu(hist: ArrayLike<number>, total: number): number {
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let at = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      at = t;
    }
  }
  return at;
}

const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
const triArea = (a: Pt, b: Pt, c: Pt) => Math.abs(cross(a, b, c)) / 2;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** The area of a four-cornered shape (corners in order). */
export function quadArea(q: Quad): number {
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

/** The convex hull of the points (monotone chain), counter-clockwise in screen terms. */
export function hull(points: Pt[]): Pt[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const lower: Pt[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Pt[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/** A convex polygon with its least telling corners dropped (Visvalingam) until `max` are left. */
export function simplify(poly: Pt[], max: number): Pt[] {
  const p = [...poly];
  while (p.length > max) {
    let least = Infinity;
    let at = 0;
    for (let i = 0; i < p.length; i++) {
      const a = triArea(p[(i - 1 + p.length) % p.length], p[i], p[(i + 1) % p.length]);
      if (a < least) {
        least = a;
        at = i;
      }
    }
    p.splice(at, 1);
  }
  return p;
}

/** The largest four-cornered shape with corners among the polygon's (convex) corners. */
export function largestQuad(poly: Pt[]): Pt[] | null {
  const n = poly.length;
  if (n < 4) return null;
  let best = -1;
  let out: Pt[] | null = null;
  for (let a = 0; a < n; a++) {
    for (let c = a + 2; c < n; c++) {
      if (a === 0 && c === n - 1) continue;
      let left = -1;
      let b = -1;
      for (let i = a + 1; i < c; i++) {
        const t = triArea(poly[a], poly[i], poly[c]);
        if (t > left) {
          left = t;
          b = i;
        }
      }
      let right = -1;
      let d = -1;
      for (let i = c + 1; i < a + n; i++) {
        const j = i % n;
        const t = triArea(poly[c], poly[j], poly[a]);
        if (t > right) {
          right = t;
          d = j;
        }
      }
      if (b < 0 || d < 0) continue;
      if (left + right > best) {
        best = left + right;
        out = [poly[a], poly[b], poly[c], poly[d]];
      }
    }
  }
  return out;
}

/** Four corners in the order top-left, top-right, bottom-right, bottom-left (clockwise on the screen). */
export function orderCorners(pts: Pt[]): Quad {
  const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const round = [...pts].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
  let first = 0;
  for (let i = 1; i < 4; i++) if (round[i].x + round[i].y < round[first].x + round[first].y) first = i;
  return [0, 1, 2, 3].map((k) => round[(first + k) % 4]) as Quad;
}

const angleAt = (prev: Pt, at: Pt, next: Pt) => {
  const a = Math.atan2(prev.y - at.y, prev.x - at.x);
  const b = Math.atan2(next.y - at.y, next.x - at.x);
  let d = Math.abs(a - b) * (180 / Math.PI);
  if (d > 180) d = 360 - d;
  return d;
};

/** The whole photo as a "sheet". */
export const wholeQuad = (w: number, h: number): Quad => [
  { x: 0, y: 0 },
  { x: w, y: 0 },
  { x: w, y: h },
  { x: 0, y: h },
];

export interface Found {
  quad: Quad;
  /** The sheet fills the photo (no background around it found). */
  whole: boolean;
  /** The share of the sheet that is print (not paper-like). */
  ink: number;
}

/**
 * Is it a paper to show as a scan? A receipt (`sure`) — any sheet found, or the whole photo. Anything else — a sheet with the table
 * around it; one that fills the photo only when it looks printed (some print, not mostly dark — a close-up of an invoice, not a wall).
 */
export function scanWorthy(found: Found | null, sure: boolean): boolean {
  if (sure) return true;
  if (!found) return false;
  return !found.whole || (found.ink >= 0.01 && found.ink <= 0.35);
}

/**
 * The sheet of paper in a small picture (a few hundred pixels across): its four corners, in this picture's pixels. A pixel is
 * paper-like by its brightness less its colour; the background is what is not paper-like and reaches the picture's edge; the sheet
 * is the largest part left (its print inside it is a part of it). No sheet — null.
 */
export function findPaper(img: Pixels): Found | null {
  const { data, width: w, height: h } = img;
  const n = w * h;
  if (n < 64) return null;
  const score = new Uint8Array(n);
  const hist = new Uint32Array(256);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const r = data[j];
    const g = data[j + 1];
    const b = data[j + 2];
    const y = (299 * r + 587 * g + 114 * b) / 1000;
    const c = Math.max(r, g, b) - Math.min(r, g, b);
    const s = Math.max(0, Math.min(255, Math.round(y - 0.6 * c)));
    score[i] = s;
    hist[s]++;
  }
  const cut = otsu(hist, n);
  // Not a sheet but the desk's light, shaped by a shadow (it touches the photo's edge, its sides go every way): straightened by
  // it, the page would come out sheared — worse than the photo. A sheet photographed from above has its opposite sides nearly
  // parallel.
  const doubtful = (s: Sheet) => {
    if (s.whole) return false;
    const spread = sidesSpread(s.quad);
    return spread > SPREAD_ANY || (spread > SPREAD_AT_EDGE && cutSides(s.quad, w, h).some(Boolean));
  };
  let sheet = sheetAt(score, w, h, cut);
  // A shadow across the sheet (the phone over it, from the photo's edge): its shaded part is as dark as the desk, and the sheet
  // found is only its lit part — half a page, slanted. Lower splits (down to just above the desk's own light): a bigger sheet whose
  // added part is printed like the rest is the sheet with its shade. A sheet under it, a stack's edge — not printed — are not.
  if (sheet && !sheet.whole) {
    let dark = 0;
    let darkN = 0;
    for (let v = 0; v <= cut; v++) {
      dark += v * hist[v];
      darkN += hist[v];
    }
    const floor = darkN ? dark / darkN + SHADE_ABOVE : cut;
    const lit = sheet;
    for (let c = cut - SHADE_STEP; c > floor; c -= SHADE_STEP) {
      const more = sheetAt(score, w, h, c);
      if (!more || doubtful(more)) continue;
      if (more.whole) break;
      if (more.area < sheet.area * 1.15) continue;
      let added = 0;
      let printed = 0;
      for (let i = 0; i < n; i++)
        if (more.mask[i] && !lit.mask[i]) {
          added++;
          if (score[i] <= c) printed++;
        }
      if (added && printed / added >= Math.max(0.01, lit.ink * 0.4)) sheet = more;
    }
  }
  if (!sheet) return null;
  if (doubtful(sheet)) {
    // The photo is the page then (its print levelled by the lines, services/paperScanDraw.ts).
    let ink = 0;
    for (let i = 0; i < n; i++) if (score[i] <= cut) ink++;
    return { quad: wholeQuad(w, h), whole: true, ink: ink / n };
  }
  return foundOf(sheet, w, h);
}

/** How far the sheet's opposite sides are from parallel — the larger of the two pairs, degrees. */
export function sidesSpread(q: Quad): number {
  const dir = (a: Pt, b: Pt) => Math.atan2(b.y - a.y, b.x - a.x);
  const apart = (x: number, y: number) => {
    let d = Math.abs(x - y) % Math.PI;
    if (d > Math.PI / 2) d = Math.PI - d;
    return (d * 180) / Math.PI;
  };
  const s = [0, 1, 2, 3].map((i) => dir(q[i], q[(i + 1) % 4]));
  return Math.max(apart(s[0], s[2]), apart(s[1], s[3]));
}

/** Which of the sheet's sides lie along the photo's own edge (the photo cut the sheet there). */
function cutSides(q: Quad, w: number, h: number): boolean[] {
  const tol = Math.max(1, Math.min(w, h) * CUT_EDGE);
  const onEdge = (a: Pt, b: Pt) =>
    (a.x <= tol && b.x <= tol) || (a.x >= w - tol && b.x >= w - tol) || (a.y <= tol && b.y <= tol) || (a.y >= h - tol && b.y >= h - tol);
  return [0, 1, 2, 3].map((i) => onEdge(q[i], q[(i + 1) % 4]));
}

interface Sheet {
  /** Its corners as found (before the sides cut by the photo's edge are set and the corners moved in). */
  quad: Quad;
  area: number;
  /** The share of it that is print. */
  ink: number;
  whole: boolean;
  /** Its pixels. */
  mask: Uint8Array;
}

/**
 * The sheet when everything at most `cut` that reaches the picture's edge is the background: the largest part left, its outline's
 * four corners — if it is a sheet (fills them, big enough, not too slanted, light, brighter than around it).
 */
function sheetAt(score: Uint8Array, w: number, h: number, cut: number): Sheet | null {
  const n = w * h;
  // The background: not paper-like, reaching the edge (4-connected).
  const bg = new Uint8Array(n);
  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  const seed = (i: number) => {
    if (!bg[i] && score[i] <= cut) {
      bg[i] = 1;
      queue[tail++] = i;
    }
  };
  for (let x = 0; x < w; x++) {
    seed(x);
    seed((h - 1) * w + x);
  }
  for (let y = 0; y < h; y++) {
    seed(y * w);
    seed(y * w + w - 1);
  }
  while (head < tail) {
    const i = queue[head++];
    const x = i % w;
    if (x > 0) seed(i - 1);
    if (x < w - 1) seed(i + 1);
    if (i >= w) seed(i - w);
    if (i < n - w) seed(i + w);
  }
  // The largest part of the rest (4-connected).
  const label = new Int32Array(n);
  let next = 0;
  let bestLabel = 0;
  let bestSize = 0;
  for (let s = 0; s < n; s++) {
    if (bg[s] || label[s]) continue;
    next++;
    head = 0;
    tail = 0;
    label[s] = next;
    queue[tail++] = s;
    while (head < tail) {
      const i = queue[head++];
      const x = i % w;
      const go = (k: number) => {
        if (!bg[k] && !label[k]) {
          label[k] = next;
          queue[tail++] = k;
        }
      };
      if (x > 0) go(i - 1);
      if (x < w - 1) go(i + 1);
      if (i >= w) go(i - w);
      if (i < n - w) go(i + w);
    }
    if (tail > bestSize) {
      bestSize = tail;
      bestLabel = next;
    }
  }
  if (!bestLabel || bestSize < n * PAPER_AREA) return null;
  // Its outline: the first and last of it in each row (enough for its hull), and how bright it is against the background.
  const ends: Pt[] = [];
  let inSum = 0;
  const mask = new Uint8Array(n);
  let ink = 0;
  let bgSum = 0;
  let bgCount = 0;
  for (let y = 0; y < h; y++) {
    let first = -1;
    let last = -1;
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (label[i] === bestLabel) {
        mask[i] = 1;
        if (first < 0) first = x;
        last = x;
        inSum += score[i];
        if (score[i] <= cut) ink++;
      } else if (bg[i]) {
        bgSum += score[i];
        bgCount++;
      }
    }
    if (first >= 0) {
      ends.push({ x: first, y });
      ends.push({ x: last + 1, y });
      ends.push({ x: first, y: y + 1 });
      ends.push({ x: last + 1, y: y + 1 });
    }
  }
  const shape = simplify(hull(ends), 40);
  const four = largestQuad(shape);
  if (!four) return null;
  const quad = orderCorners(four);
  const area = quadArea(quad);
  if (area < n * PAPER_AREA) return null;
  if (bestSize / area < PAPER_FILL || bestSize / area > 1.08) return null;
  for (let i = 0; i < 4; i++) {
    const a = angleAt(quad[(i + 3) % 4], quad[i], quad[(i + 1) % 4]);
    if (Math.abs(a - 90) > ANGLE_OFF) return null;
  }
  const [tl, tr, br, bl] = quad;
  const ratio = (a: number, b: number) => Math.min(a, b) / Math.max(a, b);
  if (ratio(dist(tl, tr), dist(bl, br)) < SIDE_RATIO || ratio(dist(tl, bl), dist(tr, br)) < SIDE_RATIO) return null;
  // Paper is light (a dark table, a red part are not), and brighter than what is around it (when something is around it).
  if (inSum / bestSize < PAPER_LIGHT) return null;
  if (bgCount > n * 0.03 && inSum / bestSize - bgSum / bgCount < CONTRAST) return null;
  const near = (p: Pt, q: Pt) => Math.abs(p.x - q.x) <= w * EDGE && Math.abs(p.y - q.y) <= h * EDGE;
  const all = wholeQuad(w, h);
  return { quad, area, mask, ink: ink / bestSize, whole: quad.every((p, i) => near(p, all[i])) };
}

/** The sheet as kept: a side the photo's edge cut set along the sheet's own sides, the corners moved in off its very edge. */
function foundOf(s: Sheet, w: number, h: number): Found {
  if (s.whole) return { quad: wholeQuad(w, h), whole: true, ink: s.ink };
  const quad = uncut(s.quad, w, h);
  // The sheet's own edge left out: a pixel's line of the table along it would print as a dashed frame.
  const cx = quad.reduce((t, p) => t + p.x, 0) / 4;
  const cy = quad.reduce((t, p) => t + p.y, 0) / 4;
  const inset = quad.map((p) => ({ x: p.x + (cx - p.x) * EDGE_IN, y: p.y + (cy - p.y) * EDGE_IN })) as Quad;
  return { quad: inset, whole: false, ink: s.ink };
}

/**
 * A sheet that goes past the photo's edge: its side there is the photo's edge, not the sheet's — straightened by it, the page
 * would lean. Such a side is laid along the sheet's real opposite side (or square to its real neighbours) through its far end — the
 * page keeps all of the sheet the photo shows; what is past the photo is blank.
 */
export function uncut(q: Quad, w: number, h: number): Quad {
  const tol = Math.max(1, Math.min(w, h) * CUT_EDGE);
  const cut = cutSides(q, w, h);
  if (!cut.some(Boolean) || cut.every(Boolean)) return q;
  const out = q.map((p) => ({ ...p })) as Quad;
  for (let i = 0; i < 4; i++) {
    if (!cut[i]) continue;
    const prev = (i + 3) % 4;
    const next = (i + 1) % 4;
    // Its neighbours must be the sheet's own sides — they keep its corners.
    if (cut[prev] || cut[next]) continue;
    const a = q[i];
    const b = q[next];
    const opp = (i + 2) % 4;
    let dx: number;
    let dy: number;
    if (!cut[opp]) {
      // Along the opposite side, the same way round.
      dx = q[opp].x - q[(opp + 1) % 4].x;
      dy = q[opp].y - q[(opp + 1) % 4].y;
    } else {
      // Square to the neighbours' middle direction.
      const ux = q[prev].x - q[i].x + (q[next].x - q[(next + 1) % 4].x);
      const uy = q[prev].y - q[i].y + (q[next].y - q[(next + 1) % 4].y);
      dx = -uy;
      dy = ux;
      if (dx * (b.x - a.x) + dy * (b.y - a.y) < 0) {
        dx = -dx;
        dy = -dy;
      }
    }
    if (!dx && !dy) continue;
    // Through the end farther from the sheet's middle along the new side's normal: all of the sheet shown stays on the page.
    const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
    const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
    const nx = -dy;
    const ny = dx;
    const off = (p: Pt) => Math.abs((p.x - cx) * nx + (p.y - cy) * ny);
    const through = off(a) >= off(b) ? a : b;
    const pa = meet(through, dx, dy, q[prev], q[i]);
    const pb = meet(through, dx, dy, q[next], q[(next + 1) % 4]);
    if (!pa || !pb) continue;
    out[i] = pa;
    out[next] = pb;
  }
  // A side set so is never longer than twice the side it replaced (a near-parallel neighbour would throw a corner far off).
  for (let i = 0; i < 4; i++) if (dist(out[i], out[(i + 1) % 4]) > 2 * dist(q[i], q[(i + 1) % 4]) + tol) return q;
  return out;
}

/** Where the line through `p` along (dx, dy) meets the line through `a` and `b`. */
function meet(p: Pt, dx: number, dy: number, a: Pt, b: Pt): Pt | null {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / den;
  return { x: p.x + t * dx, y: p.y + t * dy };
}

/** The flat page's size for these corners (the longer of each pair of opposite sides), its long side at most `max`. */
export function paperSize(q: Quad, max: number): { w: number; h: number } {
  const [tl, tr, br, bl] = q;
  const w = Math.max(dist(tl, tr), dist(bl, br));
  const h = Math.max(dist(tl, bl), dist(tr, br));
  const k = Math.min(1, max / Math.max(w, h, 1));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** The 3×3 projective map (8 numbers, the last is 1) taking the page's rectangle 0…w × 0…h to the corners. */
export function homography(q: Quad, w: number, h: number): number[] {
  const from = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  const a: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = from[i];
    const { x, y } = q[i];
    a.push([u, v, 1, 0, 0, 0, -u * x, -v * x]);
    b.push(x);
    a.push([0, 0, 0, u, v, 1, -u * y, -v * y]);
    b.push(y);
  }
  // Gaussian elimination with partial pivoting.
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    [b[c], b[p]] = [b[p], b[c]];
    const d = a[c][c] || 1e-12;
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = a[r][c] / d;
      if (!f) continue;
      for (let k = c; k < 8; k++) a[r][k] -= f * a[c][k];
      b[r] -= f * b[c];
    }
  }
  return b.map((v, i) => v / (a[i][i] || 1e-12));
}

/** The sheet straightened: each pixel of the flat page read off the photo where its corners map it (bilinear). */
export function warpPaper(src: Pixels, q: Quad, w: number, h: number): Pixels {
  const m = homography(q, w, h);
  const out = new Uint8ClampedArray(w * h * 4);
  const sw = src.width;
  const sh = src.height;
  const d = src.data;
  for (let v = 0; v < h; v++) {
    const vv = v + 0.5;
    for (let u = 0; u < w; u++) {
      const uu = u + 0.5;
      const z = m[6] * uu + m[7] * vv + 1;
      let x = (m[0] * uu + m[1] * vv + m[2]) / z - 0.5;
      let y = (m[3] * uu + m[4] * vv + m[5]) / z - 0.5;
      const o = (v * w + u) * 4;
      // Past the photo (a sheet the photo's edge cut): blank paper.
      if (x < -1 || y < -1 || x > sw || y > sh) {
        out[o] = 255;
        out[o + 1] = 255;
        out[o + 2] = 255;
        out[o + 3] = 255;
        continue;
      }
      if (x < 0) x = 0;
      else if (x > sw - 1) x = sw - 1;
      if (y < 0) y = 0;
      else if (y > sh - 1) y = sh - 1;
      const x0 = x | 0;
      const y0 = y | 0;
      const x1 = x0 < sw - 1 ? x0 + 1 : x0;
      const y1 = y0 < sh - 1 ? y0 + 1 : y0;
      const fx = x - x0;
      const fy = y - y0;
      const i00 = (y0 * sw + x0) * 4;
      const i10 = (y0 * sw + x1) * 4;
      const i01 = (y1 * sw + x0) * 4;
      const i11 = (y1 * sw + x1) * 4;
      for (let c = 0; c < 3; c++) {
        const top = d[i00 + c] + (d[i10 + c] - d[i00 + c]) * fx;
        const bottom = d[i01 + c] + (d[i11 + c] - d[i01 + c]) * fx;
        out[o + c] = top + (bottom - top) * fy;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

/**
 * The paper made white and the print dark, as a scanner gives it: the paper's own light is found cell by cell (its bright end —
 * print, a stamp, a dark band are not paper and take their neighbours' light), each pixel divided by it — shadows and a warm lamp
 * go — then the levels set so the paper is pure white and the print deep. Colours stay (a blue stamp stays blue). In place.
 */
export function whitenPaper(img: Pixels): void {
  const { data, width: w, height: h } = img;
  const n = w * h;
  if (!n) return;
  const cs = Math.max(4, Math.ceil(Math.max(w, h) / 64));
  const gw = Math.ceil(w / cs);
  const gh = Math.ceil(h / cs);
  const cells = gw * gh;
  // Each cell's bright end per channel: its 90th percentile, in 64 steps.
  const hist = new Uint32Array(cells * 3 * 64);
  const count = new Uint32Array(cells);
  for (let y = 0; y < h; y++) {
    const row = ((y / cs) | 0) * gw;
    for (let x = 0; x < w; x++) {
      const cell = row + ((x / cs) | 0);
      const j = (y * w + x) * 4;
      const base = cell * 192;
      hist[base + (data[j] >> 2)]++;
      hist[base + 64 + (data[j + 1] >> 2)]++;
      hist[base + 128 + (data[j + 2] >> 2)]++;
      count[cell]++;
    }
  }
  const light = new Float32Array(cells * 3);
  for (let cell = 0; cell < cells; cell++) {
    const want = count[cell] * 0.1;
    for (let c = 0; c < 3; c++) {
      const base = cell * 192 + c * 64;
      let seen = 0;
      let k = 63;
      for (; k > 0; k--) {
        seen += hist[base + k];
        if (seen >= want) break;
      }
      light[cell * 3 + c] = k * 4 + 2;
    }
  }
  // The paper's light over the whole sheet: the middle of the cells' lights.
  const lum = (cell: number) => 0.299 * light[cell * 3] + 0.587 * light[cell * 3 + 1] + 0.114 * light[cell * 3 + 2];
  const lums = Array.from({ length: cells }, (_, i) => lum(i)).sort((a, b) => a - b);
  const white = Math.max(60, lums[Math.floor(lums.length * 0.6)]);
  // The paper's own colour: the middle of each channel over the bright cells.
  const paper = [0, 1, 2].map((c) => {
    const v: number[] = [];
    for (let i = 0; i < cells; i++) if (lum(i) >= white * 0.85) v.push(light[i * 3 + c]);
    v.sort((a, b) => a - b);
    return Math.max(1, v.length ? v[v.length >> 1] : white);
  });
  // A cell much darker than the paper is either the paper in a shadow (a phone over the sheet, a fold) — the paper's own colour,
  // only darker: its own light, divided out — or print (a black band, a red box, a big bold letter): very dark, or another colour —
  // its light comes from its neighbours.
  const ok = new Uint8Array(cells);
  for (let i = 0; i < cells; i++) {
    const l = lum(i);
    if (l >= white * SHADE_TOP) ok[i] = 1;
    else if (l < white * SHADE_LOW) ok[i] = 0;
    else {
      const r = [0, 1, 2].map((c) => light[i * 3 + c] / paper[c]);
      ok[i] = Math.max(...r) / Math.max(0.01, Math.min(...r)) <= SHADE_TINT ? 1 : 0;
    }
  }
  if (!ok.some(Boolean)) for (let i = 0; i < cells; i++) ok[i] = 1;
  for (let round = 0; round < gw + gh && ok.includes(0); round++) {
    const was = ok.slice();
    for (let gy = 0; gy < gh; gy++)
      for (let gx = 0; gx < gw; gx++) {
        const i = gy * gw + gx;
        if (was[i]) continue;
        let r = 0;
        let g = 0;
        let b = 0;
        let k = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const ny = gy + dy;
            const nx = gx + dx;
            if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
            const j = ny * gw + nx;
            if (!was[j]) continue;
            r += light[j * 3];
            g += light[j * 3 + 1];
            b += light[j * 3 + 2];
            k++;
          }
        if (k) {
          light[i * 3] = r / k;
          light[i * 3 + 1] = g / k;
          light[i * 3 + 2] = b / k;
          ok[i] = 1;
        }
      }
  }
  // Smoothed twice (3×3), never below half the paper's light.
  for (let pass = 0; pass < 1; pass++) {
    const was = light.slice();
    for (let gy = 0; gy < gh; gy++)
      for (let gx = 0; gx < gw; gx++)
        for (let c = 0; c < 3; c++) {
          let s = 0;
          let k = 0;
          for (let dy = -1; dy <= 1; dy++)
            for (let dx = -1; dx <= 1; dx++) {
              const ny = gy + dy;
              const nx = gx + dx;
              if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
              s += was[(ny * gw + nx) * 3 + c];
              k++;
            }
          light[(gy * gw + gx) * 3 + c] = Math.max(white * SHADE_LOW * 0.8, s / k);
        }
  }
  // The light at a pixel: between the four nearest cells' middles — a row's cells first (`fillRow`), then along it.
  const x0s = new Int32Array(w);
  const x1s = new Int32Array(w);
  const axs = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    const fx = Math.max(0, Math.min(gw - 1, (x + 0.5) / cs - 0.5));
    x0s[x] = fx | 0;
    x1s[x] = Math.min(gw - 1, x0s[x] + 1);
    axs[x] = fx - x0s[x];
  }
  const rowLight = new Float32Array(gw * 3);
  const fillRow = (y: number) => {
    const fy = Math.max(0, Math.min(gh - 1, (y + 0.5) / cs - 0.5));
    const y0 = fy | 0;
    const y1 = Math.min(gh - 1, y0 + 1);
    const ay = fy - y0;
    for (let k = 0; k < gw * 3; k++) rowLight[k] = light[y0 * gw * 3 + k] * (1 - ay) + light[y1 * gw * 3 + k] * ay;
  };
  const at = (x: number, c: number) => rowLight[x0s[x] * 3 + c] * (1 - axs[x]) + rowLight[x1s[x] * 3 + c] * axs[x];
  // The print's darkest: a low percentile of the flattened brightness (every 3rd row, every 3rd pixel is enough to know it).
  const darkHist = new Uint32Array(256);
  let sampled = 0;
  for (let y = 0; y < h; y += 3) {
    fillRow(y);
    for (let x = 0; x < w; x += 3) {
      const j = (y * w + x) * 4;
      const v = 0.299 * Math.min(255, (data[j] * 255) / at(x, 0)) + 0.587 * Math.min(255, (data[j + 1] * 255) / at(x, 1)) + 0.114 * Math.min(255, (data[j + 2] * 255) / at(x, 2));
      darkHist[Math.max(0, Math.min(255, Math.round(v)))]++;
      sampled++;
    }
  }
  let lo = 0;
  for (let seen = 0; lo < 255; lo++) {
    seen += darkHist[lo];
    if (seen >= sampled * 0.004) break;
  }
  lo = Math.min(110, lo);
  const hi = 232;
  const span = hi - lo;
  // The levels as a table: stretched, then deepened (a gamma) — the paper white, the strokes full.
  const curve = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    const t = Math.max(0, Math.min(1, (v - lo) / span));
    curve[v] = Math.round(255 * Math.pow(t, 1.4));
  }
  for (let y = 0; y < h; y++) {
    fillRow(y);
    for (let x = 0; x < w; x++) {
      const j = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const v = Math.min(255, (data[j + c] * 255) / at(x, c));
        data[j + c] = curve[v | 0];
      }
    }
  }
}

/** The print's lines are looked for within this many degrees of level. */
const SKEW_MAX = 10;
/** …and the page is turned only when they are this much more even at that angle than as they stand (the lines' rows' unevenness). */
const SKEW_SURE = 1.15;
/** Smaller slants are left. */
const SKEW_MIN = 0.4;

/**
 * How far the print's lines slant on a straightened page, in degrees — positive when they run down to the right; 0 when there is
 * nothing to level or it is not clear. A receipt lying askew on a desk of its own white (the page is straightened by the desk's
 * corners — the receipt's own edge is not seen) still prints level. The way a scanner finds it: the dark pixels' rows taken across
 * each angle — at the lines' own angle the rows are most uneven (lines and the gaps between them).
 */
export function skewOf(img: Pixels, most = SKEW_MAX): number {
  const { data, width: w, height: h } = img;
  const step = Math.max(1, Math.round(Math.max(w, h) / 500));
  const xs: number[] = [];
  const ys: number[] = [];
  const cx = w / 2;
  const cy = h / 2;
  const lum = (x: number, y: number) => {
    const j = (y * w + x) * 4;
    return 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
  };
  // A stroke's dark pixel: paper close above or below it (a black band's or the desk's inside is not a line of print).
  const near = 3 * step;
  for (let y = near; y < h - near; y += step)
    for (let x = 0; x < w; x += step) {
      if (lum(x, y) < 140 && (lum(x, y - near) > 180 || lum(x, y + near) > 180)) {
        xs.push((x - cx) / step);
        ys.push((y - cy) / step);
      }
    }
  const count = xs.length;
  if (count < 150 || count > (w / step) * (h / step) * 0.4) return 0;
  const span = Math.ceil(Math.hypot(w, h) / step) + 2;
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
  const level = unevenAt(0);
  let best = 0;
  let bestAt = level;
  for (let deg = -most; deg <= most; deg += 0.5) {
    const u = unevenAt(deg);
    if (u > bestAt) {
      bestAt = u;
      best = deg;
    }
  }
  for (let deg = Math.max(-most, best - 0.4); deg <= Math.min(most, best + 0.4) + 0.01; deg += 0.1) {
    const u = unevenAt(deg);
    if (u > bestAt) {
      bestAt = u;
      best = deg;
    }
  }
  if (Math.abs(best) < SKEW_MIN || bestAt < level * SKEW_SURE) return 0;
  return Math.round(best * 10) / 10;
}

/** The page turned `deg` degrees clockwise about its middle, the same size; what comes in from past its corners is blank paper. */
export function turnPage(img: Pixels, deg: number): Pixels {
  const { data, width: w, height: h } = img;
  const out = new Uint8ClampedArray(w * h * 4);
  const a = (deg * Math.PI) / 180;
  const sin = Math.sin(a);
  const cos = Math.cos(a);
  const cx = w / 2;
  const cy = h / 2;
  for (let v = 0; v < h; v++)
    for (let u = 0; u < w; u++) {
      const dx = u + 0.5 - cx;
      const dy = v + 0.5 - cy;
      const x = dx * cos + dy * sin + cx - 0.5;
      const y = -dx * sin + dy * cos + cy - 0.5;
      const o = (v * w + u) * 4;
      out[o + 3] = 255;
      if (x < 0 || y < 0 || x > w - 1 || y > h - 1) {
        out[o] = 255;
        out[o + 1] = 255;
        out[o + 2] = 255;
        continue;
      }
      const x0 = x | 0;
      const y0 = y | 0;
      const x1 = x0 < w - 1 ? x0 + 1 : x0;
      const y1 = y0 < h - 1 ? y0 + 1 : y0;
      const fx = x - x0;
      const fy = y - y0;
      const i00 = (y0 * w + x0) * 4;
      const i10 = (y0 * w + x1) * 4;
      const i01 = (y1 * w + x0) * 4;
      const i11 = (y1 * w + x1) * 4;
      for (let c = 0; c < 3; c++) {
        const top = data[i00 + c] + (data[i10 + c] - data[i00 + c]) * fx;
        const bottom = data[i01 + c] + (data[i11 + c] - data[i01 + c]) * fx;
        out[o + c] = top + (bottom - top) * fy;
      }
    }
  return { data: out, width: w, height: h };
}

/**
 * The print as a printer lays it (v1.67.1, «после печати не отличишь»): its edges a little crisper (an unsharp mask of one pixel) and
 * its grey a little deeper (a tone curve that keeps the white paper white and black black). In place.
 */
export function crispPaper(img: Pixels, amount = CRISP, gamma = DEEPEN): void {
  const { data, width: w, height: h } = img;
  if (w < 3 || h < 3) return;
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.round(255 * Math.pow(v / 255, gamma));
  const src = new Uint8ClampedArray(data);
  // A 3×3 mean, by rows then columns, each channel.
  const row = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const l = Math.max(0, x - 1);
      const r = Math.min(w - 1, x + 1);
      for (let c = 0; c < 3; c++) row[(y * w + x) * 3 + c] = (src[(y * w + l) * 4 + c] + src[(y * w + x) * 4 + c] + src[(y * w + r) * 4 + c]) / 3;
    }
  for (let y = 0; y < h; y++) {
    const u = Math.max(0, y - 1);
    const d = Math.min(h - 1, y + 1);
    for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const mean = (row[(u * w + x) * 3 + c] + row[(y * w + x) * 3 + c] + row[(d * w + x) * 3 + c]) / 3;
        const v = src[o + c];
        data[o + c] = lut[Math.max(0, Math.min(255, Math.round(v + (v - mean) * amount)))];
      }
    }
  }
}

/** How much crisper the print's edges (an unsharp mask's amount) and deeper its grey (the tone curve's power). */
const CRISP = 0.55;
const DEEPEN = 1.3;
