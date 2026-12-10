import { describe, expect, it } from 'vitest';
import { findSheet, printAngle, quadAngle } from './paperEdges';
import type { Pixels, Pt, Quad } from './paperScan';

/*
 * v1.67.1 («края скана — только края самого инвойса, а не фото»): the sheet found by its own edges — on a desk, turned and seen at an
 * angle, with ruled tables printed on it (their lines are not its edges), cut by the photo's edge; a desk with no sheet. Made-up
 * pictures (the real ones — 190 photos of the garage's papers — stay on its computer).
 */

const inside = (q: Quad, p: Pt) => {
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) < 0) return false;
  }
  return true;
};

/** Where a point of the sheet (u, v in 0…1) is in the photo (the sheet's corners — bilinear, near enough for drawing). */
const onSheet = (q: Quad, u: number, v: number): Pt => ({
  x: (1 - v) * ((1 - u) * q[0].x + u * q[1].x) + v * ((1 - u) * q[3].x + u * q[2].x),
  y: (1 - v) * ((1 - u) * q[0].y + u * q[1].y) + v * ((1 - u) * q[3].y + u * q[2].y),
});

/** A photo: a desk, a sheet with these corners, rows of print and a ruled table on it. */
function photo(w: number, h: number, q: Quad | null, opts: { desk?: number[]; table?: boolean; seed?: number } = {}): Pixels {
  const desk = opts.desk ?? [92, 74, 58];
  const data = new Uint8ClampedArray(w * h * 4);
  let seed = opts.seed ?? 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 10;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const j = (y * w + x) * 4;
      const on = q && inside(q, { x: x + 0.5, y: y + 0.5 });
      // A little light falling off across the desk and the paper.
      const shade = 1 - 0.12 * (x / w);
      const c = on ? [236, 233, 224] : desk;
      data[j] = c[0] * shade + rnd();
      data[j + 1] = c[1] * shade + rnd();
      data[j + 2] = c[2] * shade + rnd();
      data[j + 3] = 255;
    }
  if (q) {
    const dot = (p: Pt, ink = 30) => {
      const x = Math.round(p.x);
      const y = Math.round(p.y);
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const j = (y * w + x) * 4;
      data[j] = data[j + 1] = data[j + 2] = ink;
    };
    // Rows of print: dashes along the sheet.
    for (let v = 0.12; v < 0.4; v += 0.03)
      for (let u = 0.1; u < 0.9; u += 0.002) if (Math.floor(u * 90) % 5 < 3) for (let t = 0; t < 0.006; t += 0.002) dot(onSheet(q, u, v + t));
    // A ruled table: long lines across and down, near the sheet's edges.
    if (opts.table !== false) {
      for (const v of [0.45, 0.5, 0.55, 0.6, 0.85]) for (let u = 0.04; u <= 0.96; u += 0.001) dot(onSheet(q, u, v));
      for (const u of [0.04, 0.3, 0.7, 0.96]) for (let v = 0.45; v <= 0.85; v += 0.001) dot(onSheet(q, u, v));
    }
  }
  return { data, width: w, height: h };
}

const quad = (...xy: number[]): Quad => [0, 1, 2, 3].map((i) => ({ x: xy[i * 2], y: xy[i * 2 + 1] })) as Quad;
const off = (a: Quad, b: Quad) => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));

describe('the sheet by its own edges', () => {
  it('a sheet on a desk, turned and seen at an angle: its corners, not the table printed on it', () => {
    const truth = quad(150, 60, 470, 85, 500, 430, 120, 410);
    const s = findSheet(photo(640, 480, truth));
    expect(s).not.toBeNull();
    expect(s!.frame.some(Boolean)).toBe(false);
    expect(off(s!.quad, truth)).toBeLessThan(6);
  });

  it('a sheet on a light desk of another colour', () => {
    const truth = quad(120, 40, 500, 50, 520, 450, 100, 440);
    const s = findSheet(photo(640, 480, truth, { desk: [170, 160, 150], seed: 5 }));
    expect(s).not.toBeNull();
    expect(off(s!.quad, truth)).toBeLessThan(8);
  });

  it('a sheet the photo cut at its bottom: that side is the photo’s, the others its own', () => {
    const truth = quad(140, 70, 480, 60, 500, 520, 130, 530);
    const s = findSheet(photo(640, 480, truth));
    expect(s).not.toBeNull();
    expect(s!.frame[2]).toBe(true);
    expect(s!.frame[0]).toBe(false);
    expect(Math.hypot(s!.quad[0].x - 140, s!.quad[0].y - 70)).toBeLessThan(6);
    expect(Math.hypot(s!.quad[1].x - 480, s!.quad[1].y - 60)).toBeLessThan(6);
  });

  it('a desk with no sheet: nothing', () => {
    expect(findSheet(photo(640, 480, null))).toBeNull();
  });
});

describe('which way the print runs', () => {
  it('rows of print turned by a few degrees — that angle; the sheet’s top runs the same way', () => {
    const a = (6 * Math.PI) / 180;
    const c = { x: 320, y: 240 };
    const turn = (p: Pt): Pt => ({ x: c.x + (p.x - c.x) * Math.cos(a) - (p.y - c.y) * Math.sin(a), y: c.y + (p.x - c.x) * Math.sin(a) + (p.y - c.y) * Math.cos(a) });
    const q = quad(160, 80, 480, 80, 480, 400, 160, 400).map(turn) as Quad;
    const img = photo(640, 480, q, { table: false });
    const print = printAngle(img);
    expect(print).not.toBeNull();
    expect(Math.abs(Math.abs(print!) - 6)).toBeLessThan(1);
    const along = quadAngle(q, [false, false, false, false])!;
    expect(Math.abs(Math.abs(along) - 6)).toBeLessThan(0.5);
    expect(Math.sign(along)).toBe(Math.sign(print!));
  });
});
