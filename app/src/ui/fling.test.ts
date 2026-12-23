import { describe, expect, it } from 'vitest';
import { project, rubber, springEase, springPath, Velocity } from './fling';

describe('a finger let go (v0.57)', () => {
  it('its speed is the last ~60 ms, not the whole drag', () => {
    const v = new Velocity();
    v.reset(0, 0);
    // A slow drag (10 px in 500 ms) ended by a flick (60 px in 40 ms).
    for (let t = 50; t <= 500; t += 50) v.add(t / 50, t);
    v.add(40, 520);
    v.add(70, 540);
    expect(v.now(545)).toBeGreaterThan(1);
  });

  it('a finger held still before it lifts has no speed', () => {
    const v = new Velocity();
    v.reset(0, 0);
    v.add(30, 20);
    v.add(60, 40);
    expect(v.now(200)).toBe(0);
  });

  it('a fling carries on as Apple projects it; a standing finger stays', () => {
    expect(project(1)).toBeCloseTo(499, 0);
    expect(project(1, 0.99)).toBeCloseTo(99, 0);
    expect(project(0)).toBe(0);
    expect(project(-0.5)).toBeLessThan(0);
  });

  it('past an edge the thing gives way less and less, never past its size', () => {
    const a = rubber(50, 100);
    const b = rubber(100, 100);
    const c = rubber(1000, 100);
    expect(a).toBeLessThan(50);
    expect(b - a).toBeLessThan(a);
    expect(c).toBeLessThan(100);
    expect(rubber(-50, 100)).toBeCloseTo(-a, 6);
  });

  it('without linear() (here, as in Safari < 17.2) the spring falls back to the given curve', () => {
    const s = springEase(0, 300, 1, 0.4, 'ease-out');
    expect(s.easing).toBe('ease-out');
    expect(s.ms).toBeGreaterThan(200);
  });

  it('the spring as places (v1.114): from the finger, at its speed, to the very end — never past it', () => {
    const { at, ms } = springPath(120, 390, 1.5, 0.36);
    expect([at[0], at.at(-1)]).toEqual([120, 390]);
    // The first frame goes on as the finger went: ~1.5 px a millisecond.
    const step = ms / (at.length - 1);
    expect((at[1] - at[0]) / step).toBeGreaterThan(1.2);
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeGreaterThanOrEqual(at[i - 1]);
    // However fast it was thrown.
    expect(Math.max(...springPath(120, 390, 40, 0.36).at)).toBeLessThanOrEqual(390);
    expect(Math.min(...springPath(120, 0, -40, 0.36).at)).toBeGreaterThanOrEqual(0);
    // Let go of while it went the other way: it goes on a little, and comes back.
    const back = springPath(120, 0, 1, 0.36).at;
    expect(Math.max(...back)).toBeGreaterThan(120);
    expect(back.at(-1)).toBe(0);
    expect(springPath(5, 5.2, 1)).toEqual({ at: [5, 5.2], ms: 1 });
  });
});
