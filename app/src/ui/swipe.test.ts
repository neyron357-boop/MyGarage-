import { describe, expect, it } from 'vitest';
import { swipeEnd, swipeSpecs, swipeWidth, type SwipeSpec } from './swipe';

const spec = (label: string, full?: boolean): SwipeSpec => ({ label, color: 'gray', icon: (() => null) as never, onCommit: () => undefined, full });

describe('a row with several actions of one side (v1.145)', () => {
  it('one action is as it was: 88 px, its own long swipe', () => {
    expect(swipeEnd(spec('a'))).toMatchObject({ full: undefined, width: 88 });
    expect(swipeEnd([spec('a', false)])).toMatchObject({ full: false, width: 88 });
  });
  it('several only uncover, 76 px each — a long swipe does none of them', () => {
    expect(swipeEnd([spec('a'), spec('b'), spec('c')])).toMatchObject({ full: false, width: 228 });
    expect(swipeWidth(2)).toBe(152);
  });
  it('none — the side does not move', () => {
    expect(swipeEnd(undefined)).toBeUndefined();
    expect(swipeEnd([])).toBeUndefined();
    expect(swipeSpecs(undefined)).toEqual([]);
  });
});
