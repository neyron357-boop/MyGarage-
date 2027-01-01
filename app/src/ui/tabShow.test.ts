import { describe, expect, it } from 'vitest';
import { TAB_FADE, tabShow } from './tabShow';

/** The tab on the screen after it: its edges from the row's left one. */
const seen = (tab: { left: number; width: number }, row: { scroll: number; view: number; length: number }) => {
  const at = tabShow(tab, row) ?? row.scroll;
  return [tab.left - at, tab.left + tab.width - at];
};

describe('the open tab of a phone’s row', () => {
  // The job's groups beside the truck and the cart, as measured on 390 px: a row of 246, tabs of 219 and 209.
  const row = { scroll: 0, view: 246, length: 741 };

  it('a group in the middle — its «⌄» (14 px in from the end of the tab) not under the fade', () => {
    const [left, right] = seen({ left: 270, width: 219 }, row);
    expect(left).toBeGreaterThan(0);
    expect(right - 14).toBeLessThanOrEqual(row.view - TAB_FADE);
  });

  it('the last one — the same; never scrolled past the end of the row', () => {
    const [, right] = seen({ left: 508, width: 209 }, row);
    expect(right - 14).toBeLessThanOrEqual(row.view - TAB_FADE);
    expect(tabShow({ left: 640, width: 77 }, row)).toBe(495);
  });

  it('room enough — clear of both fades', () => {
    expect(seen({ left: 400, width: 120 }, { scroll: 0, view: 358, length: 900 })).toEqual([24, 144]);
  });

  it('seen whole already — the row does not move', () => {
    expect(tabShow({ left: 0, width: 90 }, row)).toBeUndefined();
    expect(tabShow({ left: 100, width: 100 }, row)).toBeUndefined();
    expect(tabShow({ left: 200, width: 80 }, { scroll: 150, view: 246, length: 741 })).toBeUndefined();
  });

  it('under a fade — not seen: at the right, and at the left once scrolled', () => {
    expect(tabShow({ left: 130, width: 100 }, row)).toBe(106);
    expect(tabShow({ left: 160, width: 80 }, { scroll: 150, view: 246, length: 741 })).toBe(136);
  });

  it('wider than the row (320 px) — from its start', () => {
    expect(tabShow({ left: 270, width: 219 }, { scroll: 0, view: 176, length: 741 })).toBe(270);
  });

  it('a row that fits, and one already at its end — still', () => {
    expect(tabShow({ left: 120, width: 118 }, { scroll: 0, view: 240, length: 240 })).toBeUndefined();
    expect(tabShow({ left: 530, width: 209 }, { scroll: 495, view: 246, length: 741 })).toBeUndefined();
  });
});
