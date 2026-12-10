import { describe, expect, it } from 'vitest';
import { keepList, keepParts, same } from './keepSame';

describe('same (v1.65)', () => {
  it('data equal by value', () => {
    expect(same({ a: 1, b: [1, { c: 'x' }], d: null }, { a: 1, b: [1, { c: 'x' }], d: null })).toBe(true);
    expect(same({ a: 1 }, { a: 2 })).toBe(false);
    expect(same({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(same([1, 2], [1, 2, 3])).toBe(false);
    expect(same([1], { 0: 1 })).toBe(false);
    expect(same(NaN, NaN)).toBe(true);
    expect(same(new Date(5), new Date(5))).toBe(true);
    expect(same(new Date(5), new Date(6))).toBe(false);
  });
  it('a Blob only as itself', () => {
    const a = new Blob(['x']);
    expect(same({ f: a }, { f: a })).toBe(true);
    expect(same({ f: a }, { f: new Blob(['x']) })).toBe(false);
  });
});

describe('keepList', () => {
  const a = { id: 'a', n: 1 };
  const b = { id: 'b', n: 2 };
  it('nothing changed — the list of before', () => {
    const prev = [a, b];
    expect(keepList(prev, [{ ...a }, { ...b }])).toBe(prev);
  });
  it('one changed — the others are the records of before', () => {
    const out = keepList([a, b], [{ ...a }, { id: 'b', n: 3 }]);
    expect(out[0]).toBe(a);
    expect(out[1]).toEqual({ id: 'b', n: 3 });
  });
  it('moved, added, gone — a new list, the records kept', () => {
    const moved = keepList([a, b], [{ ...b }, { ...a }]);
    expect(moved[0]).toBe(b);
    expect(moved[1]).toBe(a);
    const added = keepList([a], [{ ...a }, { ...b }]);
    expect(added[0]).toBe(a);
    expect(added).toHaveLength(2);
    expect(keepList([a, b], [{ ...a }])).toEqual([a]);
  });
});

describe('keepParts', () => {
  it('a job read again with nothing changed — the job of before', () => {
    const prev = { order: { id: 'o', stage: 'x' }, items: [{ id: 'i', n: 1 }], intake: undefined };
    expect(keepParts(prev, { order: { id: 'o', stage: 'x' }, items: [{ id: 'i', n: 1 }], intake: undefined })).toBe(prev);
  });
  it('a line changed — the job new, its order and its other parts of before', () => {
    const prev = { order: { id: 'o' }, items: [{ id: 'i', n: 1 }, { id: 'j', n: 1 }], events: [{ id: 'e' }] };
    const next = keepParts(prev, { order: { id: 'o' }, items: [{ id: 'i', n: 1 }, { id: 'j', n: 2 }], events: [{ id: 'e' }] });
    expect(next).not.toBe(prev);
    expect(next.order).toBe(prev.order);
    expect(next.events).toBe(prev.events);
    expect(next.items[0]).toBe(prev.items[0]);
    expect(next.items[1]).not.toBe(prev.items[1]);
  });
  it('a part that came — new', () => {
    const prev: { order: { id: string }; intake?: { id: string } } = { order: { id: 'o' } };
    const next = keepParts(prev, { order: { id: 'o' }, intake: { id: 'x' } });
    expect(next).not.toBe(prev);
    expect(next.intake).toEqual({ id: 'x' });
  });
});
