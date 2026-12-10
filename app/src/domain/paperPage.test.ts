import { describe, expect, it } from 'vitest';
import { A4_PT, A_RATIO, onA4, pageRatio, pageSize, squareCut, trueRatio } from './paperPage';
import type { Pt, Quad } from './paperScan';

/*
 * v1.67.1 («выровнялся по перспективе, из 3D в 2D… по листу A4»): a sheet seen by a camera at an angle — its true proportions back;
 * a sheet the photo cut — completed square; where the page lies on an A4 PDF page. Made-up sheets and cameras.
 */

/** A w × h sheet on a table, turned by `yaw`, the camera tilted by `pitch` and `roll`, `dist` away: its corners in a W × H photo. */
function seen(w: number, h: number, o: { W: number; H: number; f: number; pitch: number; yaw: number; roll: number; dist: number }): Quad {
  const rot = (p: number[], ax: 'x' | 'y' | 'z', a: number) => {
    const [x, y, z] = p;
    const c = Math.cos(a);
    const s = Math.sin(a);
    if (ax === 'x') return [x, y * c - z * s, y * s + z * c];
    if (ax === 'y') return [x * c + z * s, y, -x * s + z * c];
    return [x * c - y * s, x * s + y * c, z];
  };
  const corners = [
    [-w / 2, -h / 2, 0],
    [w / 2, -h / 2, 0],
    [w / 2, h / 2, 0],
    [-w / 2, h / 2, 0],
  ];
  return corners.map((c) => {
    let p = rot(c, 'z', o.yaw);
    p = rot(p, 'x', o.pitch);
    p = rot(p, 'y', o.roll);
    const z = p[2] + o.dist;
    return { x: o.W / 2 + (o.f * p[0]) / z, y: o.H / 2 + (o.f * p[1]) / z };
  }) as Quad;
}

const bySides = (q: Quad) => {
  const d = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
  return (d(q[0], q[1]) + d(q[3], q[2])) / (d(q[0], q[3]) + d(q[1], q[2]));
};

describe('a sheet seen at an angle — its true proportions', () => {
  it('an A4 sheet photographed leaning back: √2, though its sides in the photo say otherwise', () => {
    const q = seen(210, 297, { W: 3000, H: 4000, f: 3200, pitch: 0.55, yaw: 0.12, roll: 0.08, dist: 520 });
    expect(Math.abs(bySides(q) - 1 / A_RATIO)).toBeGreaterThan(0.05);
    expect(trueRatio(q, 3000, 4000)).toBeCloseTo(1 / A_RATIO, 2);
    expect(pageRatio(q, 3000, 4000, true)).toBe(1 / A_RATIO);
  });

  it('a till receipt at an angle keeps its own long shape (not made A4)', () => {
    const q = seen(80, 230, { W: 3000, H: 4000, f: 3000, pitch: 0.45, yaw: -0.2, roll: 0, dist: 420 });
    const r = pageRatio(q, 3000, 4000, true);
    expect(r).toBeCloseTo(80 / 230, 2);
  });

  it('a sheet seen square on: by its sides', () => {
    const q: Quad = [
      { x: 100, y: 100 },
      { x: 500, y: 100 },
      { x: 500, y: 700 },
      { x: 100, y: 700 },
    ];
    expect(trueRatio(q, 600, 800)).toBeCloseTo(400 / 600, 3);
  });

  it('corners that make no camera (a wrong corner): by its sides', () => {
    const q: Quad = [
      { x: 100, y: 100 },
      { x: 500, y: 140 },
      { x: 520, y: 700 },
      { x: 60, y: 720 },
    ];
    const r = trueRatio(q, 600, 800);
    expect(Math.abs(Math.log(r / bySides(q)))).toBeLessThanOrEqual(0.35);
  });

  it('a sheet cut by the photo: never made A4 by its proportions', () => {
    const q: Quad = [
      { x: 0, y: 0 },
      { x: 600, y: 0 },
      { x: 600, y: 849 },
      { x: 0, y: 849 },
    ];
    expect(pageRatio(q, 600, 849, false)).toBeCloseTo(600 / 849, 3);
  });
});

describe('a sheet the photo cut — completed square', () => {
  it('its bottom past the photo: the sides go on to where the photo shows the sheet last', () => {
    const q: Quad = [
      { x: 100, y: 50 },
      { x: 500, y: 60 },
      { x: 520, y: 800 },
      { x: 80, y: 800 },
    ];
    const out = squareCut(q, [false, false, true, false], 600, 800);
    // The top and the sides stay; the bottom is square to the sides, through the farthest point the photo shows.
    for (const k of [0, 1]) {
      expect(out[k].x).toBeCloseTo(q[k].x, 6);
      expect(out[k].y).toBeCloseTo(q[k].y, 6);
    }
    expect(Math.max(out[2].y, out[3].y)).toBeGreaterThanOrEqual(799);
    const bottom = Math.atan2(out[2].y - out[3].y, out[2].x - out[3].x);
    const top = Math.atan2(q[1].y - q[0].y, q[1].x - q[0].x);
    expect(Math.abs(bottom - top)).toBeLessThan(0.01);
  });

  it('nothing cut: as it is; everything cut: the photo', () => {
    const q: Quad = [
      { x: 10, y: 10 },
      { x: 90, y: 10 },
      { x: 90, y: 90 },
      { x: 10, y: 90 },
    ];
    expect(squareCut(q, [false, false, false, false], 100, 100)).toBe(q);
    expect(squareCut(q, [true, true, true, true], 100, 100)).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 0, y: 100 },
    ]);
  });
});

describe('the page', () => {
  it('as sharp as the photo shows it, its long side at most the kept size', () => {
    const q: Quad = [
      { x: 0, y: 0 },
      { x: 1000, y: 0 },
      { x: 1000, y: 1414 },
      { x: 0, y: 1414 },
    ];
    expect(pageSize(q, 1 / A_RATIO, 2800)).toEqual({ w: 1250, h: 1768 });
    expect(pageSize(q, 1 / A_RATIO, 1080)).toEqual({ w: 764, h: 1080 });
    // To print: at least 2000 long — but never more than 2.5 times what the photo shows.
    expect(pageSize(q, 1 / A_RATIO, 2800, 2000)).toEqual({ w: 1414, h: 2000 });
    const far = q.map((p) => ({ x: p.x / 4, y: p.y / 4 })) as Quad;
    expect(pageSize(far, 1 / A_RATIO, 2800, 2000).h).toBe(884);
  });

  it('on A4: an A-series sheet edge to edge, a receipt at a roll’s width at the top, anything else as large as fits', () => {
    expect(onA4(1414, 2000)).toEqual({ landscape: false, x: 0, y: 0, w: A4_PT.w, h: A4_PT.h });
    expect(onA4(2000, 1414).landscape).toBe(true);
    const receipt = onA4(500, 1600);
    expect(receipt.w).toBeCloseTo(226.8, 1);
    expect(receipt.y).toBe(20);
    expect(receipt.x).toBeCloseTo((A4_PT.w - receipt.w) / 2, 3);
    const form = onA4(1600, 2000);
    expect(form.landscape).toBe(false);
    expect(form.w / form.h).toBeCloseTo(0.8, 3);
    expect(form.x).toBeGreaterThanOrEqual(19.9);
    expect(form.y).toBeGreaterThanOrEqual(19.9);
  });
});
