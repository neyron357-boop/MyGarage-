import { describe, expect, it } from 'vitest';
import { BAR_PX, HOLD_MS, SETTLE_MS, waitToFollow, type Shown } from './keyboardBar';

/** The customer's phone field of the recording of 05/12: the keyboard up for seconds, the visible area 400 px. */
const up = (o: Partial<Shown> = {}): Shown => ({ kb: true, kbWas: true, sameField: true, top: 342.7, h: 400, nextTop: 342.7, nextH: 427, kbSince: 0, tallerSince: 0, now: 5000, ...o });

describe('the keyboard bar blinking', () => {
  it('a little taller visible area for the same field waits — the sheet does not jump 27 px with each tap', () => {
    expect(waitToFollow(up())).toBe(HOLD_MS);
    // still taller 100 ms on: waits the rest
    expect(waitToFollow(up({ tallerSince: 5000, now: 5100 }))).toBe(HOLD_MS - 100);
    // still taller after the hold: followed
    expect(waitToFollow(up({ tallerSince: 5000, now: 5000 + HOLD_MS }))).toBe(0);
  });

  it('back as it was within the hold: nothing to wait for (and nothing moved)', () => {
    expect(waitToFollow(up({ nextH: 400, tallerSince: 5000, now: 5075 }))).toBe(0);
  });

  it('a shorter visible area (the keyboard taller) is followed at once — nothing stays under the keys', () => {
    expect(waitToFollow(up({ h: 427, nextH: 400 }))).toBe(0);
  });

  it('the keyboard going away, a moved visible area, another field — at once', () => {
    expect(waitToFollow(up({ nextH: 797 }))).toBe(0);
    expect(waitToFollow(up({ nextH: 400 + BAR_PX + 1 }))).toBe(0);
    expect(waitToFollow(up({ kb: false, nextH: 797 }))).toBe(0);
    expect(waitToFollow(up({ nextTop: 0 }))).toBe(0);
    expect(waitToFollow(up({ sameField: false }))).toBe(0);
  });

  it('the keyboard just came up: its first settling (the bar away 100–200 ms later) is followed as it comes', () => {
    expect(waitToFollow(up({ kbWas: false }))).toBe(0);
    expect(waitToFollow(up({ kbSince: 4900, now: 5000 }))).toBe(0);
    expect(waitToFollow(up({ kbSince: 5000 - SETTLE_MS, now: 5000 }))).toBe(HOLD_MS);
  });
});
