import { describe, expect, it } from 'vitest';
import { movesExplain, noteMove } from './closingMoves';

const m = (key: string, byFils: number, what?: string) => ({ key, byFils, what, at: '2026-12-20T08:00:00.000Z' });

describe('v1.140 (№28): why a day counted before differs now', () => {
  it('one line an operation, its changes together', () => {
    const one = noteMove(undefined, m('expense:a', 1_000, 'Test Shop'));
    expect(noteMove(one, m('expense:a', 500))).toEqual([{ ...m('expense:a', 1_500), what: 'Test Shop' }]);
    expect(noteMove(one, m('expense:b', -500))?.map((x) => x.key)).toEqual(['expense:a', 'expense:b']);
  });
  it('taken back — no line', () => {
    expect(noteMove([m('expense:a', 1_000)], m('expense:a', -1_000))).toBeUndefined();
    expect(noteMove([m('expense:a', 1_000), m('payment:b', 200)], m('expense:a', -1_000))).toEqual([m('payment:b', 200)]);
  });
  it('the whole of the difference, a part of it, none', () => {
    expect(movesExplain({ diffFils: 1_500, moved: [m('a', 1_000), m('b', 500)] })).toBe(true);
    expect(movesExplain({ diffFils: 2_000, moved: [m('a', 1_000)] })).toBe(false);
    expect(movesExplain({ diffFils: 0, moved: [m('a', 1_000), m('b', -1_000)] })).toBe(false);
    expect(movesExplain({ diffFils: -100 })).toBe(false);
  });
});
