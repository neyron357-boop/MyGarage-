import { describe, expect, it } from 'vitest';
import { arrowHead, boxOf, dragBox, isWhole, labelRim, markWidth, ovalOf, textSize, tooSmall, turnBox, turnedSize, turnMarks, turnPt, wholeBox, type DrawMark } from './drawMarks';

describe('marks drawn on a photo (v1.60.1, feedback #46)', () => {
  it('a line as thick on any photo: 0.8 % of its shorter side, never thinner than 3 px', () => {
    expect(markWidth(1080, 2340)).toBe(9);
    expect(markWidth(4032, 3024)).toBe(24);
    expect(markWidth(200, 120)).toBe(3);
  });

  it('a click is not an arrow or a circle; a pen’s click is a dot', () => {
    const at = (tool: DrawMark['tool'], pts: DrawMark['pts']): DrawMark => ({ tool, color: '#ff3b30', width: 10, pts });
    expect(tooSmall(at('arrow', [{ x: 10, y: 10 }, { x: 15, y: 14 }]))).toBe(true);
    expect(tooSmall(at('oval', [{ x: 10, y: 10 }, { x: 90, y: 60 }]))).toBe(false);
    expect(tooSmall(at('pen', [{ x: 10, y: 10 }]))).toBe(false);
    expect(tooSmall(at('pen', []))).toBe(true);
  });

  it('the arrow’s head at its end, either side of it, no longer than half the arrow', () => {
    const [l, r] = arrowHead({ x: 0, y: 0 }, { x: 100, y: 0 }, 5);
    expect(l.x).toBeLessThan(100);
    expect(r.x).toBeLessThan(100);
    expect(l.y).toBeCloseTo(-r.y, 6);
    expect(100 - l.x).toBeLessThanOrEqual(50);
    const short = arrowHead({ x: 0, y: 0 }, { x: 20, y: 0 }, 5);
    expect(Math.hypot(20 - short[0].x, short[0].y)).toBeLessThanOrEqual(10.0001);
  });

  it('a circle in the box its corners make, whichever way it was dragged', () => {
    expect(ovalOf({ x: 100, y: 80 }, { x: 20, y: 0 })).toEqual({ cx: 60, cy: 40, rx: 40, ry: 40 });
  });
});

describe('the photo cut and turned, a box and a label (v1.66.2, feedback #48)', () => {
  it('a quarter turn to the left: the top right is the new top left, four turns — where it was', () => {
    expect(turnPt({ x: 400, y: 0 }, 400)).toEqual({ x: 0, y: 0 });
    expect(turnPt({ x: 0, y: 0 }, 400)).toEqual({ x: 0, y: 400 });
    let p = { x: 30, y: 70 };
    let size = { w: 400, h: 300 };
    for (let i = 0; i < 4; i++) {
      p = turnPt(p, size.w);
      size = turnedSize(size.w, size.h, 1);
    }
    expect(p).toEqual({ x: 30, y: 70 });
    expect(size).toEqual({ w: 400, h: 300 });
  });

  it('a box turns with the photo and stays the same part of it', () => {
    const b = { x: 10, y: 20, w: 100, h: 50 };
    const t = turnBox(b, 400);
    expect(t).toEqual({ x: 20, y: 290, w: 50, h: 100 });
    // Its corners are the turned corners of the box.
    const c1 = turnPt({ x: b.x + b.w, y: b.y }, 400);
    expect(c1).toEqual({ x: t.x, y: t.y });
  });

  it('a label turns as a point, its words upright; the marks keep their kind', () => {
    const m: DrawMark = { tool: 'text', color: '#ff3b30', width: 40, pts: [{ x: 100, y: 50 }], text: 'HERE' };
    const [t] = turnMarks([m], 400);
    expect(t).toEqual({ ...m, pts: [{ x: 50, y: 300 }] });
  });

  it('the cut box: a corner pulls two edges, kept within the photo, never smaller than its least', () => {
    const start = { x: 100, y: 100, w: 200, h: 100 };
    expect(dragBox(start, 'se', 50, 30, 400, 300, 40)).toEqual({ x: 100, y: 100, w: 250, h: 130 });
    expect(dragBox(start, 'se', 500, 500, 400, 300, 40)).toEqual({ x: 100, y: 100, w: 300, h: 200 });
    expect(dragBox(start, 'nw', -500, -500, 400, 300, 40)).toEqual({ x: 0, y: 0, w: 300, h: 200 });
    expect(dragBox(start, 'nw', 500, 500, 400, 300, 40)).toEqual({ x: 260, y: 160, w: 40, h: 40 });
    expect(dragBox(start, 'e', -500, 0, 400, 300, 40)).toEqual({ x: 100, y: 100, w: 40, h: 100 });
    expect(dragBox(start, 'move', 500, -500, 400, 300, 40)).toEqual({ x: 200, y: 0, w: 200, h: 100 });
  });

  it('a box nothing cut is the whole photo', () => {
    expect(isWhole(null, 400, 300)).toBe(true);
    expect(isWhole(wholeBox(400, 300), 400, 300)).toBe(true);
    expect(isWhole({ x: 0, y: 0, w: 399.6, h: 300 }, 400, 300)).toBe(true);
    expect(isWhole({ x: 0, y: 0, w: 380, h: 300 }, 400, 300)).toBe(false);
  });

  it('a box dragged either way; a label without words or a tiny box is none', () => {
    expect(boxOf({ x: 90, y: 10 }, { x: 10, y: 60 })).toEqual({ x: 10, y: 10, w: 80, h: 50 });
    expect(tooSmall({ tool: 'text', color: '#fff', width: 40, pts: [{ x: 1, y: 1 }], text: '  ' })).toBe(true);
    expect(tooSmall({ tool: 'text', color: '#fff', width: 40, pts: [{ x: 1, y: 1 }], text: 'OK' })).toBe(false);
    expect(tooSmall({ tool: 'rect', color: '#fff', width: 10, pts: [{ x: 1, y: 1 }, { x: 6, y: 4 }] })).toBe(true);
  });

  it('a label’s rim — the other ink: dark round light letters, white round dark ones', () => {
    expect(labelRim('#ffffff')).toMatch(/^rgba\(0, 0, 0/);
    expect(labelRim('#ffd60a')).toMatch(/^rgba\(0, 0, 0/);
    expect(labelRim('#ff3b30')).toBe('#ffffff');
    expect(labelRim('#000000')).toBe('#ffffff');
    expect(textSize(1080, 2340)).toBe(49);
    expect(textSize(200, 120)).toBe(14);
  });
});
