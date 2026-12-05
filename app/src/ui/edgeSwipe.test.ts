import { describe, expect, it } from 'vitest';
import { edgeLock } from './edgeSwipe';

describe('the back swipe from the left edge', () => {
  it('hardly moved — nothing decided', () => {
    expect(edgeLock(3, -4)).toBeNull();
  });

  it('across — the back swipe, as before', () => {
    expect(edgeLock(8, -2)).toBe('h');
    expect(edgeLock(10, 7)).toBe('h');
  });

  it('a thumb from the side going up first, then across (the eleven of the recording of 05/12) — waits, then swipes back', () => {
    // its first pixels: more up than across — no longer «the screen's scroll»
    expect(edgeLock(4, -7)).toBe('wait');
    expect(edgeLock(10, -11)).toBe('wait');
    // and across after it
    expect(edgeLock(20, -14)).toBe('h');
    expect(edgeLock(150, -17)).toBe('h');
  });

  it('to the left, steeply up or down, or far along without going across — the screen scrolls', () => {
    expect(edgeLock(-6, 2)).toBe('v');
    expect(edgeLock(1, -7)).toBe('v');
    expect(edgeLock(3, 9)).toBe('v');
    expect(edgeLock(12, -24)).toBe('v');
  });
});
