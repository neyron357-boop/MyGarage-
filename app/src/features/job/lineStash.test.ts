import { afterEach, describe, expect, it, vi } from 'vitest';
import { dropStash, stashedLine, stashLine, stashOf, type LineStash } from './lineStash';

const one: LineStash = { order: 'o1', item: 'i1', typed: { price: 29500 }, start: { price: 27500 }, more: { byHand: true, put: {}, was: {}, picked: [], qtyTop: false, files: [] }, read: false };

describe('v1.160 (№40): a card left for a supplier’s message', () => {
  afterEach(() => (dropStash(), vi.useRealTimers()));
  it('waits for its own line and job, until it is taken', () => {
    stashLine(one);
    expect(stashedLine('o1')).toEqual({ item: 'i1', read: false });
    expect(stashedLine('o2')).toBeUndefined();
    expect(stashOf('i2')).toBeUndefined();
    expect(stashOf(undefined)).toBeUndefined();
    expect(stashOf('i1')?.typed).toEqual({ price: 29500 });
    dropStash();
    expect(stashOf('i1')).toBeUndefined();
  });
  it('an hour later it is gone', () => {
    vi.useFakeTimers();
    stashLine(one);
    vi.advanceTimersByTime(61 * 60_000);
    expect(stashedLine('o1')).toBeUndefined();
    expect(stashOf('i1')).toBeUndefined();
  });
});
