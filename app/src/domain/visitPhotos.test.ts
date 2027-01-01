import { describe, expect, it } from 'vitest';
import { photoWhose } from './visitPhotos';

const visit = (id: string, arrivedAt: string, createdAt = arrivedAt) => ({ id, arrivedAt, createdAt });
const a = visit('a', '2026-03-01T06:00:00.000Z');
const b = visit('b', '2026-06-01T06:00:00.000Z');
const c = visit('c', '2026-09-01T06:00:00.000Z');
const all = [c, a, b];

describe('whose the photo on a job is (v1.155)', () => {
  it('this visit’s, the visit’s before, an older one’s by its day', () => {
    expect(photoWhose('c', c, all)).toEqual({ of: 'this' });
    expect(photoWhose('b', c, all)).toEqual({ of: 'last' });
    expect(photoWhose('a', c, all)).toEqual({ of: 'visit', at: a.arrivedAt });
  });
  it('a later visit’s (the car was never photographed before) — its day, never «last visit»', () => {
    expect(photoWhose('b', a, all)).toEqual({ of: 'visit', at: b.arrivedAt });
  });
  it('a job typed in later stands by the day the car came, not by when it was typed in', () => {
    const late = visit('d', '2026-07-15T06:00:00.000Z', '2026-12-01T06:00:00.000Z');
    expect(photoWhose('d', c, [...all, late])).toEqual({ of: 'last' });
    expect(photoWhose('b', c, [...all, late])).toEqual({ of: 'visit', at: b.arrivedAt });
  });
  it('of no visit, or of a job not there any more — nothing is made up', () => {
    expect(photoWhose(undefined, c, all)).toBeUndefined();
    expect(photoWhose('gone', c, all)).toBeUndefined();
  });
});
