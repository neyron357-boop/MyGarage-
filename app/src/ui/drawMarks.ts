/*
 * Marks drawn on a photo before it goes to a chat (v1.60.1, feedback #46, the owner: «добавить для фотографий возможность
 * нарисовать, вставить отметку и отправить в текущем чате»): a pen line, an arrow, a circle — in the photo's own pixels, so the
 * same marks are drawn on the screen (scaled) and into the photo that is sent (at its size). The geometry is here, pure; the
 * editor is ui/PhotoDraw.tsx.
 */

export type DrawTool = 'pen' | 'arrow' | 'oval';
export const DRAW_TOOLS: DrawTool[] = ['pen', 'arrow', 'oval'];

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

/** One mark: a pen's points, or an arrow's / a circle's two corners — in the photo's pixels. */
export interface DrawMark {
  tool: DrawTool;
  color: string;
  /** The line's width, in the photo's pixels. */
  width: number;
  pts: Pt[];
}

/** A line as thick on any photo as on a phone's own markup: about 0.8 % of the photo's shorter side, never a hair. */
export function markWidth(w: number, h: number): number {
  return Math.max(3, Math.round(Math.min(w, h) * 0.008));
}

/** An arrow or a circle dragged less than this is a click, not a mark. */
export function tooSmall(m: DrawMark): boolean {
  if (m.tool === 'pen') return m.pts.length === 0;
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
