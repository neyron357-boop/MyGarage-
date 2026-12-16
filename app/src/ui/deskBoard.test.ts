import { describe, expect, it } from 'vitest';
import { DEFAULT_DESK, normalizeDeskBoard, pinnedFirst } from './deskBoard';

describe('cars pinned to the top (v0.73, a phone too)', () => {
  it('pinned first — the one pinned last on top — the rest in their own order; nothing pinned, the list as it was', () => {
    const list = ['a', 'b', 'c', 'd', 'e'];
    const id = (x: string) => x;
    expect(pinnedFirst(list, id, [])).toBe(list);
    expect(pinnedFirst(list, id, ['d'])).toEqual(['d', 'a', 'b', 'c', 'e']);
    expect(pinnedFirst(list, id, ['d', 'b'])).toEqual(['b', 'd', 'a', 'c', 'e']);
    // A pinned job not in this tab (another step, gone off the board): nothing changes for it.
    expect(pinnedFirst(list, id, ['z'])).toBe(list);
  });
});

describe('the PC board: cards or a list (v0.67, v0.75; v1.88 — no canvas)', () => {
  it('nothing stored, or nonsense: the cards', () => {
    expect(normalizeDeskBoard(undefined)).toEqual(DEFAULT_DESK);
    expect(DEFAULT_DESK.mode).toBe('cards');
    expect(normalizeDeskBoard({ mode: 'wall', places: 5, important: 'x' })).toEqual(DEFAULT_DESK);
    expect(normalizeDeskBoard({ mode: 'list', important: ['a', 'a', 3], pinned: ['b'] })).toEqual({ mode: 'list', important: ['a'], pinned: ['b'] });
  });

  it('v1.88 (note #71): a board kept on «Холст» — its cards, the marks stay, the places let go', () => {
    const before = { layout: 2, mode: 'canvas', places: { a: { x: 0, y: 0, w: 290 } }, important: ['a'], pinned: ['b'] };
    expect(normalizeDeskBoard(before)).toEqual({ mode: 'cards', important: ['a'], pinned: ['b'] });
    // v0.75's «Шаги» — the cards too
    expect(normalizeDeskBoard({ mode: 'steps' }).mode).toBe('cards');
  });
});
