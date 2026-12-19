import { describe, expect, it } from 'vitest';
import { keptMakeRules, notForMake, pickMake, splitForMake } from './supplierMakes';
import type { Ranked } from './supplierRank';
import type { Supplier } from './types';

const sup = (id: string, x: Partial<Supplier> = {}): Supplier => ({ id, name: id, createdAt: '2026-12-01T08:00:00.000Z', ...x });
const ranked = (s: Supplier, score: number): Ranked => ({ supplier: s, score, why: [], use: { jobs: 0, lines: 0, returns: 0, makeJobs: {} } as unknown as Ranked['use'] });

describe('make rules on a supplier’s card (v1.98, note #86)', () => {
  it('excluded makes — not for such a car, whatever the spelling; any other make — it is', () => {
    const s = { notMakes: ['Kia', 'Hyundai'] };
    expect(notForMake(s, 'KIA')).toBe('not');
    expect(notForMake(s, 'hyundai')).toBe('not');
    expect(notForMake(s, 'Toyota')).toBeUndefined();
    // no make known — nothing to say
    expect(notForMake(s, undefined)).toBeUndefined();
    expect(notForMake(s, '  ')).toBeUndefined();
  });
  it('«only these makes» — not for a car of any other make; its own makes and a card without makes are not touched', () => {
    expect(notForMake({ makes: ['Toyota', 'Lexus'], onlyMakes: true }, 'Nissan')).toBe('only');
    expect(notForMake({ makes: ['Toyota', 'Lexus'], onlyMakes: true }, 'LEXUS')).toBeUndefined();
    // the switch without a single make says nothing
    expect(notForMake({ makes: [], onlyMakes: true }, 'Nissan')).toBeUndefined();
    // makes alone (no switch) are a preference, not a rule
    expect(notForMake({ makes: ['Toyota'] }, 'Nissan')).toBeUndefined();
  });
  it('a make tapped is in one list or the other — never both; tapped again, out of it', () => {
    let c = pickMake({ makes: ['Toyota'] }, 'Kia', 'not');
    expect(c).toEqual({ makes: ['Toyota'], notMakes: ['Kia'] });
    // made one it works with — out of the exclusions
    c = pickMake(c, 'kia', 'yes');
    expect(c).toEqual({ makes: ['Toyota', 'Kia'], notMakes: undefined });
    // excluded — out of its makes
    c = pickMake(c, 'Toyota', 'not');
    expect(c).toEqual({ makes: ['Kia'], notMakes: ['Toyota'] });
    // tapped again — gone, an empty list is none
    c = pickMake(c, 'Toyota', 'not');
    expect(c).toEqual({ makes: ['Kia'], notMakes: undefined });
    c = pickMake(c, 'Kia', 'yes');
    expect(c).toEqual({ makes: undefined, notMakes: undefined });
  });
  it('kept as it means: «only these» only with makes (and then no exclusions), exclusions otherwise', () => {
    expect(keptMakeRules({ makes: ['Toyota'], onlyMakes: true, notMakes: ['Kia'] })).toEqual({ makes: ['Toyota'], onlyMakes: true, notMakes: undefined });
    expect(keptMakeRules({ makes: [], onlyMakes: true, notMakes: ['Kia'] })).toEqual({ makes: undefined, onlyMakes: undefined, notMakes: ['Kia'] });
    expect(keptMakeRules({ makes: ['Toyota'], notMakes: [] })).toEqual({ makes: ['Toyota'], onlyMakes: undefined, notMakes: undefined });
  });
  it('a job’s list: those not for its car out of it, in their order, the reason said first', () => {
    const list = [
      ranked(sup('a', { notMakes: ['Kia'] }), 300),
      ranked(sup('b'), 200),
      ranked(sup('c', { makes: ['Toyota'], onlyMakes: true }), 100),
      ranked(sup('d', { makes: ['Kia'], onlyMakes: true }), 50),
    ];
    const kia = splitForMake(list, 'KIA');
    expect(kia.fit.map((r) => r.supplier.id)).toEqual(['b', 'd']);
    expect(kia.notFor.map((r) => r.supplier.id)).toEqual(['a', 'c']);
    expect(kia.notFor[0].why[0]).toEqual({ kind: 'notFor', make: 'Kia', how: 'not' });
    expect(kia.notFor[1].why[0]).toEqual({ kind: 'notFor', make: 'Kia', how: 'only', makes: ['Toyota'] });
    // no make known — all of them, as they were
    expect(splitForMake(list, undefined).fit).toEqual(list);
  });
});
