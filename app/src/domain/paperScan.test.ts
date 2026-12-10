import { describe, expect, it } from 'vitest';
import { findPaper, homography, paperSize, quadArea, sidesSpread, skewOf, turnPage, uncut, warpPaper, whitenPaper, wholeQuad, type Pixels, type Pt, type Quad } from './paperScan';

/*
 * v1.67 (note №51): a photographed invoice shown as a scan. Made-up pictures: a sheet on a table, the sheet filling the photo, a
 * photo with no sheet, a shadow over the paper.
 */

const inside = (q: Quad, p: Pt) => {
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) < 0) return false;
  }
  return true;
};

/** A picture: a table, a sheet with these corners, lines of print on it. */
function photo(w: number, h: number, q: Quad | null, opts: { table?: number[]; paper?: number[]; print?: boolean; noise?: number } = {}): Pixels {
  const table = opts.table ?? [70, 52, 40];
  const paper = opts.paper ?? [228, 222, 205];
  const data = new Uint8ClampedArray(w * h * 4);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * (opts.noise ?? 8);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const j = (y * w + x) * 4;
      const on = q && inside(q, { x: x + 0.5, y: y + 0.5 });
      // Print: short dark dashes in lines across the middle of the sheet.
      const ink = on && opts.print !== false && y % 14 < 3 && x % 9 < 6 && x > w * 0.3 && x < w * 0.7 && y > h * 0.25 && y < h * 0.75;
      const c = ink ? [35, 35, 40] : on ? paper : table;
      data[j] = c[0] + rnd();
      data[j + 1] = c[1] + rnd();
      data[j + 2] = c[2] + rnd();
      data[j + 3] = 255;
    }
  return { data, width: w, height: h };
}

const quad = (...xy: number[]): Quad => [0, 1, 2, 3].map((i) => ({ x: xy[i * 2], y: xy[i * 2 + 1] })) as Quad;
const near = (a: Quad, b: Quad, by: number) => a.every((p, i) => Math.abs(p.x - b[i].x) <= by && Math.abs(p.y - b[i].y) <= by);

describe('the sheet in a photo', () => {
  it('finds a sheet on a table, turned and seen at an angle', () => {
    const truth = quad(70, 40, 300, 60, 330, 380, 50, 350);
    const found = findPaper(photo(400, 420, truth));
    expect(found).not.toBeNull();
    expect(found!.whole).toBe(false);
    expect(near(found!.quad, truth, 4)).toBe(true);
  });

  it('a sheet that fills the photo is the whole photo', () => {
    const found = findPaper(photo(300, 400, quad(-5, -5, 305, -5, 305, 405, -5, 405)));
    expect(found).not.toBeNull();
    expect(found!.whole).toBe(true);
    expect(found!.quad).toEqual(wholeQuad(300, 400));
  });

  it('no sheet: a small paper far away, a coloured object, nothing bright', () => {
    // A note far away (about 4 % of the photo).
    expect(findPaper(photo(400, 400, quad(180, 180, 260, 180, 260, 260, 180, 260)))).toBeNull();
    // A red part on the table: bright but coloured.
    expect(findPaper(photo(400, 400, quad(60, 60, 340, 70, 330, 330, 70, 320), { paper: [220, 40, 30], print: false }))).toBeNull();
    // A triangle-like shape (a hand, a glare) — not four-cornered.
    expect(findPaper(photo(400, 400, quad(200, 20, 210, 20, 380, 380, 20, 380), { print: false }))).toBeNull();
  });
});

describe('the flat page', () => {
  it('maps the page corners to the sheet corners', () => {
    const q = quad(10, 20, 200, 30, 220, 300, 5, 280);
    const m = homography(q, 100, 140);
    const map = (u: number, v: number) => {
      const z = m[6] * u + m[7] * v + 1;
      return { x: (m[0] * u + m[1] * v + m[2]) / z, y: (m[3] * u + m[4] * v + m[5]) / z };
    };
    for (const [[u, v], p] of [[[0, 0], q[0]], [[100, 0], q[1]], [[100, 140], q[2]], [[0, 140], q[3]]] as const) {
      const got = map(u, v);
      expect(got.x).toBeCloseTo(p.x, 6);
      expect(got.y).toBeCloseTo(p.y, 6);
    }
  });

  it('the page size is the longer of each pair of sides, within the limit', () => {
    expect(paperSize(quad(0, 0, 200, 0, 200, 300, 0, 300), 1000)).toEqual({ w: 200, h: 300 });
    expect(paperSize(quad(0, 0, 200, 0, 200, 300, 0, 300), 150)).toEqual({ w: 100, h: 150 });
    expect(quadArea(quad(0, 0, 200, 0, 200, 300, 0, 300))).toBe(60000);
  });

  it('straightens the sheet: only paper on the page, no table', () => {
    const truth = quad(70, 40, 300, 60, 330, 380, 50, 350);
    const pic = photo(400, 420, truth, { print: false, noise: 0 });
    const page = warpPaper(pic, truth, 120, 160);
    let table = 0;
    for (let i = 0; i < page.data.length; i += 4) if (page.data[i] < 150) table++;
    // A pixel's width of the table at most along the edges.
    expect(table / (120 * 160)).toBeLessThan(0.03);
  });
});

describe('the paper made white', () => {
  it('a shadow goes, the paper is white and the print dark', () => {
    const w = 300;
    const h = 400;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const j = (y * w + x) * 4;
        // Lit from the left: the paper goes from 215 to 120 across; print 30 below the paper's light.
        const paper = 215 - (95 * x) / w;
        const ink = y % 20 < 4 && x % 10 < 7;
        const v = ink ? paper * 0.3 : paper;
        data[j] = v;
        data[j + 1] = v * 0.97;
        data[j + 2] = v * 0.9;
        data[j + 3] = 255;
      }
    const img = { data, width: w, height: h };
    whitenPaper(img);
    const at = (x: number, y: number) => img.data[(y * w + x) * 4 + 1];
    // Paper — left (lit) and right (in the shadow) — white; print dark on both sides.
    expect(at(8, 12)).toBeGreaterThan(245);
    expect(at(290, 12)).toBeGreaterThan(240);
    expect(at(3, 1)).toBeLessThan(60);
    expect(at(283, 1)).toBeLessThan(70);
    // The warm cast is gone: the paper is grey-white, not yellow.
    const j = (12 * w + 150) * 4;
    expect(Math.abs(img.data[j] - img.data[j + 2])).toBeLessThan(8);
  });

  it('a dark band across the page stays dark (not taken for paper)', () => {
    const w = 200;
    const h = 300;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const j = (y * w + x) * 4;
        const v = y > 40 && y < 90 ? 25 : 210;
        data[j] = data[j + 1] = data[j + 2] = v;
        data[j + 3] = 255;
      }
    const img = { data, width: w, height: h };
    whitenPaper(img);
    expect(img.data[(60 * w + 100) * 4]).toBeLessThan(40);
    expect(img.data[(200 * w + 100) * 4]).toBeGreaterThan(245);
  });
});

/*
 * What the garage's own photos taught (10/12/2026, 190 real ones, read on the PC only): the phone's shadow over the sheet, the
 * desk's light shaped by a shadow taken for a sheet, a sheet the photo's edge cut, a receipt askew on a desk of its own white.
 * Made-up pictures of the same.
 */

/** A photo darkened by the phone's shadow below the line y = `from` (the desk and the sheet alike). */
function shaded(pic: Pixels, from: number, by: number): Pixels {
  const { data, width: w, height: h } = pic;
  for (let y = Math.ceil(from); y < h; y++)
    for (let x = 0; x < w; x++) {
      const j = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) data[j + c] = data[j + c] * by;
    }
  return pic;
}
const sideDir = (a: Pt, b: Pt) => (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;

describe('the sheet in a real photo', () => {
  it('the shaded part of the sheet is the sheet too, not half a page', () => {
    const truth = quad(60, 40, 340, 50, 335, 380, 55, 370);
    const found = findPaper(shaded(photo(400, 420, truth, { table: [95, 90, 85] }), 230, 0.5));
    expect(found).not.toBeNull();
    expect(found!.whole).toBe(false);
    expect(near(found!.quad, truth, 8)).toBe(true);
  });

  it("the desk's light shaped by a shadow is not a sheet: the whole photo is the page", () => {
    // Light everywhere but a dark wedge from a corner: a four-cornered light shape whose sides go every way, at the photo's edge.
    const w = 400;
    const h = 400;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const j = (y * w + x) * 4;
        const wedge = x < (150 * y) / h;
        const v = wedge ? 60 : 210;
        data[j] = data[j + 1] = data[j + 2] = v;
        data[j + 3] = 255;
      }
    const found = findPaper({ data, width: w, height: h });
    expect(found).not.toBeNull();
    expect(found!.whole).toBe(true);
    expect(found!.quad).toEqual(wholeQuad(w, h));
  });

  it('how far opposite sides are from parallel', () => {
    expect(sidesSpread(quad(0, 0, 200, 0, 200, 300, 0, 300))).toBeCloseTo(0, 6);
    expect(sidesSpread(quad(0, 0, 400, 0, 400, 400, 150, 400))).toBeCloseTo(20.56, 1);
  });

  it("a sheet the photo's edge cut: its cut side is laid along its own opposite side, not the photo's edge", () => {
    // Turned 4°, its bottom past the photo.
    const truth = quad(60, 20, 340, 40, 310, 470, 30, 450);
    const found = findPaper(photo(400, 400, truth, { print: false }));
    expect(found).not.toBeNull();
    const [tl, tr, br, bl] = found!.quad;
    expect(Math.abs(sideDir(tl, tr) - sideDir(bl, br))).toBeLessThan(1);
    // All of the sheet the photo shows stays on the page: its bottom corners at or past the photo's edge.
    expect(Math.min(br.y, bl.y)).toBeGreaterThan(390);
  });

  it('uncut leaves a sheet inside the photo as it is', () => {
    const q = quad(60, 40, 340, 50, 335, 380, 55, 370);
    expect(uncut(q, 400, 420)).toEqual(q);
  });

  it('past the photo is blank paper on the page', () => {
    const pic = photo(100, 100, quad(-10, -10, 110, -10, 110, 110, -10, 110), { print: false, noise: 0, paper: [200, 200, 200] });
    // Corners past the photo's right side: the right of the page is past it.
    const page = warpPaper(pic, quad(0, 0, 200, 0, 200, 100, 0, 100), 40, 20);
    expect(page.data[(10 * 40 + 5) * 4]).toBe(200);
    expect(page.data[(10 * 40 + 35) * 4]).toBe(255);
  });
});

describe('the print levelled', () => {
  /** A white page with lines of print slanting `deg` degrees (down to the right). */
  const printed = (deg: number): Pixels => {
    const w = 400;
    const h = 300;
    const data = new Uint8ClampedArray(w * h * 4).fill(255);
    const t = Math.tan((deg * Math.PI) / 180);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const along = y - (x - w / 2) * t;
        const line = ((along % 16) + 16) % 16 < 3 && x % 11 < 7 && x > 40 && x < 360 && y > 30 && y < 270;
        if (line) {
          const j = (y * w + x) * 4;
          data[j] = data[j + 1] = data[j + 2] = 30;
        }
      }
    return { data, width: w, height: h };
  };

  it('finds the slant of the lines, either way', () => {
    expect(skewOf(printed(5))).toBeCloseTo(5, 0);
    expect(skewOf(printed(-3))).toBeCloseTo(-3, 0);
  });

  it('a level page, an empty page, a slant past the limit — nothing to do', () => {
    expect(skewOf(printed(0))).toBe(0);
    expect(skewOf({ data: new Uint8ClampedArray(200 * 200 * 4).fill(255), width: 200, height: 200 })).toBe(0);
    expect(skewOf(printed(8), 3)).toBe(0);
  });

  it('turned back, the lines are level; the corners brought in are blank', () => {
    const page = turnPage(printed(6), -6);
    expect(Math.abs(skewOf(page))).toBeLessThan(0.6);
    expect(page.data[0]).toBe(255);
  });
});

describe("the phone's shadow on the paper", () => {
  /** Paper with print; a block of it in a hard shadow (the same colour, `by` as light); a red box with white letters. */
  const page = (by: number) => {
    const w = 320;
    const h = 420;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const j = (y * w + x) * 4;
        const shade = x > 120 && x < 300 && y > 150 && y < 400 ? by : 1;
        const ink = y % 18 < 3 && x % 9 < 6;
        const red = x > 20 && x < 100 && y > 20 && y < 60;
        const letter = red && y % 16 < 2 && x % 9 < 2;
        const c = red ? (letter ? [240, 240, 240] : [200, 40, 35]) : ink ? [40, 40, 45] : [222, 218, 205];
        data[j] = c[0] * shade;
        data[j + 1] = c[1] * shade;
        data[j + 2] = c[2] * shade;
        data[j + 3] = 255;
      }
    const img = { data, width: w, height: h };
    whitenPaper(img);
    return (x: number, y: number) => [img.data[(y * w + x) * 4], img.data[(y * w + x) * 4 + 1], img.data[(y * w + x) * 4 + 2]];
  };

  it('goes: the paper in it is white, its print dark', () => {
    const at = page(0.45);
    // Paper in the shadow, away from its edge.
    expect(at(205, 280 + 9)[1]).toBeGreaterThan(232);
    // Print in the shadow.
    expect(at(207, 288 - 0)[1]).toBeLessThan(90);
  });

  it('a red box stays red, its letters white', () => {
    const at = page(0.45);
    const box = at(41, 45);
    expect(box[0]).toBeGreaterThan(150);
    expect(box[1]).toBeLessThan(90);
  });
});
