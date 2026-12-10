/*
 * Marks drawn on a photo before it goes to a chat (v1.60.1, feedback #46, the owner: «добавить для фотографий возможность
 * нарисовать, вставить отметку и отправить в текущем чате»): a pen line, an arrow, a circle — in the photo's own pixels, so the
 * same marks are drawn on the screen (scaled) and into the photo that is sent (at its size). The geometry is here, pure; the
 * editor is ui/PhotoDraw.tsx.
 * v1.66.2 (feedback #48, the owner: «добавить тут обрезки и возможность рисовать марки и метки и тд» — the files picked on a PC,
 * before they go): a box and a label of words too, and the photo cut to a box and turned a quarter — the marks and the box in the
 * turned photo's pixels, the photo itself never changed until the copy that goes is drawn (`paintPhoto`).
 */

export type DrawTool = 'pen' | 'arrow' | 'oval' | 'rect' | 'text';
export const DRAW_TOOLS: DrawTool[] = ['pen', 'arrow', 'oval', 'rect', 'text'];

/** The colours, as the iPhone's own markup has them; red first — a mark is mostly «вот здесь». */
export const DRAW_COLORS = [
  { key: 'red', css: '#ff3b30' },
  { key: 'yellow', css: '#ffd60a' },
  { key: 'green', css: '#34c759' },
  { key: 'white', css: '#ffffff' },
  { key: 'black', css: '#000000' },
] as const;
export type DrawColor = (typeof DRAW_COLORS)[number]['key'];

export interface Pt {
  x: number;
  y: number;
}

/** One mark: a pen's points, or an arrow's / a circle's / a box's two corners, or a label's middle — in the photo's pixels. */
export interface DrawMark {
  tool: DrawTool;
  color: string;
  /** The line's width, in the photo's pixels (a label's: the letters' height). */
  width: number;
  pts: Pt[];
  /** A label's words. */
  text?: string;
}

/** A line as thick on any photo as on a phone's own markup: about 0.8 % of the photo's shorter side, never a hair. */
export function markWidth(w: number, h: number): number {
  return Math.max(3, Math.round(Math.min(w, h) * 0.008));
}

/** A label's letters: about 4.5 % of the photo's shorter side — read on a phone's screen as the photo comes, never tiny. */
export function textSize(w: number, h: number): number {
  return Math.max(14, Math.round(Math.min(w, h) * 0.045));
}

/** An arrow, a circle or a box dragged less than this is a click, not a mark; a label without words is none. */
export function tooSmall(m: DrawMark): boolean {
  if (m.tool === 'pen') return m.pts.length === 0;
  if (m.tool === 'text') return !m.text?.trim() || !m.pts[0];
  const [a, b] = m.pts;
  if (!a || !b) return true;
  return Math.hypot(b.x - a.x, b.y - a.y) < m.width * 2.5;
}

/** The arrow's head at `b`: two points back from it, 28° either side; long enough to be seen, not longer than half the arrow. */
export function arrowHead(a: Pt, b: Pt, width: number): [Pt, Pt] {
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const head = Math.min(len * 0.5, Math.max(width * 4, len * 0.18));
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  const spread = (28 * Math.PI) / 180;
  return [
    { x: b.x - head * Math.cos(ang - spread), y: b.y - head * Math.sin(ang - spread) },
    { x: b.x - head * Math.cos(ang + spread), y: b.y - head * Math.sin(ang + spread) },
  ];
}

/** A circle in the box the two corners make. */
export function ovalOf(a: Pt, b: Pt): { cx: number; cy: number; rx: number; ry: number } {
  return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, rx: Math.abs(b.x - a.x) / 2, ry: Math.abs(b.y - a.y) / 2 };
}

/** A box from two corners, whichever way it was dragged. */
export function boxOf(a: Pt, b: Pt): Box {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

/** Light inks (white, yellow, green) get a dark rim round a label's letters, dark ones a white — read on any photo. */
const LIGHT_INK = /^#(fff|ffffff|ffd60a|34c759)$/i;
export const labelRim = (color: string): string => (LIGHT_INK.test(color) ? 'rgba(0, 0, 0, 0.85)' : '#ffffff');
export const LABEL_FONT = '700 {px}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif';

/** Draws the marks, `k` canvas pixels to a photo's pixel (the screen's scale, or the sent photo's). */
export function paintMarks(ctx: CanvasRenderingContext2D, marks: DrawMark[], k: number): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const m of marks) {
    const w = m.width * k;
    const p = m.pts.map((q) => ({ x: q.x * k, y: q.y * k }));
    ctx.strokeStyle = m.color;
    ctx.fillStyle = m.color;
    ctx.lineWidth = w;
    if (m.tool === 'text') {
      if (!p[0] || !m.text) continue;
      // The words centred on the point, a rim of the other ink round the letters.
      ctx.font = LABEL_FONT.replace('{px}', String(w));
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = Math.max(2, w * 0.18);
      ctx.strokeStyle = labelRim(m.color);
      ctx.strokeText(m.text, p[0].x, p[0].y);
      ctx.fillText(m.text, p[0].x, p[0].y);
      continue;
    }
    if (m.tool === 'rect' && p.length >= 2) {
      const r = boxOf(p[0], p[p.length - 1]);
      ctx.strokeRect(r.x, r.y, Math.max(r.w, 0.5), Math.max(r.h, 0.5));
      continue;
    }
    if (m.tool === 'pen') {
      if (p.length === 1) {
        ctx.beginPath();
        ctx.arc(p[0].x, p[0].y, w / 2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      // Smooth: through the middles of the points, the points themselves the curve's handles.
      ctx.beginPath();
      ctx.moveTo(p[0].x, p[0].y);
      for (let i = 1; i < p.length - 1; i++) ctx.quadraticCurveTo(p[i].x, p[i].y, (p[i].x + p[i + 1].x) / 2, (p[i].y + p[i + 1].y) / 2);
      ctx.lineTo(p[p.length - 1].x, p[p.length - 1].y);
      ctx.stroke();
    } else if (m.tool === 'arrow' && p.length >= 2) {
      const [a, b] = [p[0], p[p.length - 1]];
      const [l, r] = arrowHead(a, b, w);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.moveTo(l.x, l.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(r.x, r.y);
      ctx.stroke();
    } else if (m.tool === 'oval' && p.length >= 2) {
      const o = ovalOf(p[0], p[p.length - 1]);
      ctx.beginPath();
      ctx.ellipse(o.cx, o.cy, Math.max(o.rx, 0.5), Math.max(o.ry, 0.5), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/* ---------- The photo cut and turned (v1.66.2, feedback #48) ---------- */

/** A box in the photo's pixels (the part kept, the part shown). */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The photo's size turned `turns` quarters to the left. */
export function turnedSize(w: number, h: number, turns: number): { w: number; h: number } {
  return turns % 2 ? { w: h, h: w } : { w, h };
}

/** A point of a photo `w` × `h` after a quarter turn to the left (the photo `h` × `w` then): its top right is the new top left. */
export function turnPt(p: Pt, w: number): Pt {
  return { x: p.y, y: w - p.x };
}

/** A box after the same quarter turn. */
export function turnBox(b: Box, w: number): Box {
  return { x: b.y, y: w - (b.x + b.w), w: b.h, h: b.w };
}

/** The marks after a quarter turn to the left of a photo `w` wide (the letters of a label stay upright, as a phone's markup does). */
export function turnMarks(marks: DrawMark[], w: number): DrawMark[] {
  return marks.map((m) => ({ ...m, pts: m.pts.map((p) => turnPt(p, w)) }));
}

/** The whole photo as a box — what nothing cut is. */
export const wholeBox = (w: number, h: number): Box => ({ x: 0, y: 0, w, h });

/** Whether a box keeps (about) the whole photo: then nothing is cut. */
export function isWhole(b: Box | null | undefined, w: number, h: number): boolean {
  return !b || (b.x <= 0.5 && b.y <= 0.5 && b.w >= w - 1 && b.h >= h - 1);
}

/**
 * The cut box dragged: `how` — the edges a handle holds (`n` `s` `e` `w`, a corner — two of them) or `move` (the box itself);
 * `dx` `dy` — how far, in the photo's pixels. Kept within the photo and no smaller than `min` either way; a move keeps its size.
 */
export function dragBox(start: Box, how: string, dx: number, dy: number, W: number, H: number, min: number): Box {
  const m = Math.min(min, W, H);
  if (how === 'move') {
    return { ...start, x: Math.max(0, Math.min(W - start.w, start.x + dx)), y: Math.max(0, Math.min(H - start.h, start.y + dy)) };
  }
  let { x, y, w, h } = start;
  const right = start.x + start.w;
  const bottom = start.y + start.h;
  if (how.includes('w')) {
    x = Math.max(0, Math.min(right - m, start.x + dx));
    w = right - x;
  }
  if (how.includes('e')) w = Math.max(m, Math.min(W - start.x, start.w + dx));
  if (how.includes('n')) {
    y = Math.max(0, Math.min(bottom - m, start.y + dy));
    h = bottom - y;
  }
  if (how.includes('s')) h = Math.max(m, Math.min(H - start.y, start.h + dy));
  return { x, y, w, h };
}

/**
 * The photo itself onto a canvas: turned `turns` quarters to the left, the part `view` of the turned photo, `k` canvas pixels to
 * its pixel — the screen's picture and the copy that goes are drawn the same way. Then the marks over it, the same `view`.
 */
export function paintPhoto(ctx: CanvasRenderingContext2D, pic: CanvasImageSource, w: number, h: number, turns: number, view: Box, k: number): void {
  ctx.save();
  ctx.imageSmoothingQuality = 'high';
  ctx.setTransform(k, 0, 0, k, -view.x * k, -view.y * k);
  // The original's (x, y) to the turned photo's — as `turnPt`, once, twice or three times.
  const q = ((turns % 4) + 4) % 4;
  if (q === 1) ctx.transform(0, -1, 1, 0, 0, w);
  else if (q === 2) ctx.transform(-1, 0, 0, -1, w, h);
  else if (q === 3) ctx.transform(0, 1, -1, 0, h, 0);
  ctx.drawImage(pic, 0, 0, w, h);
  ctx.restore();
}

/** The marks over a part `view` of the photo, `k` canvas pixels to its pixel. */
export function paintMarksIn(ctx: CanvasRenderingContext2D, marks: DrawMark[], view: Box, k: number): void {
  ctx.save();
  ctx.translate(-view.x * k, -view.y * k);
  paintMarks(ctx, marks, k);
  ctx.restore();
}
