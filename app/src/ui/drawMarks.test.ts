import { describe, expect, it } from 'vitest';
import { arrowHead, markWidth, ovalOf, tooSmall, type DrawMark } from './drawMarks';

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
