import { describe, expect, it } from 'vitest';
import { carInFront, DEFAULT_DESK, normalizeDeskBoard, pinnedFirst } from './deskBoard';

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

describe('the PC board: «Список и машина», cards or a list (v0.67, v0.75; v1.88 — no canvas; v1.125)', () => {
  it('nothing stored, or nonsense: «Список и машина»', () => {
    expect(normalizeDeskBoard(undefined)).toEqual(DEFAULT_DESK);
    expect(DEFAULT_DESK.mode).toBe('split');
    expect(normalizeDeskBoard({ mode: 'wall', places: 5, important: 'x' })).toEqual(DEFAULT_DESK);
  });

  it('a way picked since v1.125 is kept; one from before opens as «Список и машина» once, its marks stay', () => {
    expect(normalizeDeskBoard({ looks: 3, mode: 'list', important: ['a', 'a', 3], pinned: ['b'] })).toEqual({ mode: 'list', important: ['a'], pinned: ['b'] });
    expect(normalizeDeskBoard({ looks: 3, mode: 'cards' }).mode).toBe('cards');
    expect(normalizeDeskBoard({ looks: 3, mode: 'split' }).mode).toBe('split');
    for (const mode of ['cards', 'list']) expect(normalizeDeskBoard({ mode, important: ['a'], pinned: ['b'] })).toEqual({ mode: 'split', important: ['a'], pinned: ['b'] });
  });

  it('v1.88 (note #71): a board kept on «Холст» — the marks stay, the places let go', () => {
    const before = { layout: 2, mode: 'canvas', places: { a: { x: 0, y: 0, w: 290 } }, important: ['a'], pinned: ['b'] };
    expect(normalizeDeskBoard(before)).toEqual({ mode: 'split', important: ['a'], pinned: ['b'] });
    // v0.75's «Шаги» too
    expect(normalizeDeskBoard({ mode: 'steps' }).mode).toBe('split');
  });
});

describe('whose job stands beside the list (v1.125)', () => {
  const board = new Set(['a', 'b', 'c', 'd']);
  it('nothing chosen — the first of the list; an empty list — nobody', () => {
    expect(carInFront({ met: true, board, list: ['b', 'c'], was: [] })).toBe('b');
    expect(carInFront({ met: true, board, list: [], was: [] })).toBeUndefined();
  });

  it('the chosen one stays while it is on the board — also when it has left this list (its turn has changed)', () => {
    expect(carInFront({ want: 'c', met: true, board, list: ['a', 'b', 'c'], was: ['a', 'b', 'c'] })).toBe('c');
    expect(carInFront({ want: 'c', met: true, board, list: ['a', 'b'], was: ['a', 'b', 'c'] })).toBe('c');
  });

  it('gone from the board: the car that took its place, at the end — the one above, none known — the first', () => {
    const without = new Set(['a', 'b', 'd']);
    expect(carInFront({ want: 'c', met: true, board: without, list: ['a', 'b', 'd'], was: ['a', 'b', 'c', 'd'] })).toBe('d');
    expect(carInFront({ want: 'c', met: true, board: without, list: ['a', 'b'], was: ['a', 'b', 'c'] })).toBe('b');
    expect(carInFront({ want: 'c', met: true, board: without, list: ['a', 'b'], was: ['a', 'b'] })).toBe('a');
    // the next one has gone with it — the one after
    expect(carInFront({ want: 'b', met: true, board: new Set(['a', 'd']), list: ['a', 'd'], was: ['a', 'b', 'c', 'd'] })).toBe('d');
  });

  it('a copy made a moment ago, not read by the board yet: it is waited for', () => {
    expect(carInFront({ want: 'new', met: false, board, list: ['a', 'b'], was: ['a', 'b'] })).toBe('new');
    // once it was on the board and is no more — gone as any other
    expect(carInFront({ want: 'new', met: true, board, list: ['a', 'b'], was: ['new', 'a', 'b'] })).toBe('a');
  });
});
