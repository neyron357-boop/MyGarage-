import { describe, expect, it } from 'vitest';
import { originFit, originOfMake, originsInName, originsOf } from './carOrigin';
import { rankForJob, supplierUse } from './supplierRank';
import type { Supplier } from './types';

/*
 * v1.15 — the countries of the parts: a make's (its maker's), a supplier's (by hand, its name, its makes), and a request's order —
 * the car's country first, a shop of other countries only after the rest. Every name is made up.
 */
const NOW = '2026-11-29T08:00:00.000Z';
const sup = (id: string, extra: Partial<Supplier> = {}): Supplier => ({ id, name: id, createdAt: '2026-01-01T00:00:00.000Z', ...extra });

describe('v1.15: a make’s country', () => {
  it('the maker’s, as the trade splits its shops; written any way', () => {
    expect(originOfMake('Toyota')).toBe('jp');
    expect(originOfMake('lexus')).toBe('jp');
    expect(originOfMake('KIA')).toBe('kr');
    expect(originOfMake('Genesis')).toBe('kr');
    expect(originOfMake('GMC')).toBe('us');
    expect(originOfMake('Dodge')).toBe('us');
    expect(originOfMake('Mercedes')).toBe('de');
    expect(originOfMake('Mercedes-Benz')).toBe('de');
    expect(originOfMake('Land Rover')).toBe('eu');
    expect(originOfMake('MG')).toBe('cn');
    expect(originOfMake('Ashok Leyland')).toBe('in');
    expect(originOfMake('Zil')).toBeUndefined();
    expect(originOfMake('')).toBeUndefined();
  });

  it('a shop’s name says its countries — English or Arabic; «Indian Ocean» is not India', () => {
    expect(originsInName('AL NOOR JAPANESE AUTO SPARE PARTS')).toEqual(['jp']);
    expect(originsInName('Korea Motors Parts Trading')).toEqual(['kr']);
    expect(originsInName('American & German Spare Parts LLC')).toEqual(['us', 'de']);
    expect(originsInName('STAR AUTO', 'قطع غيار سيارات كورية')).toEqual(['kr']);
    expect(originsInName('EURO CARS SERVICE')).toEqual(['eu']);
    expect(originsInName('INDIAN OCEAN TRADING')).toEqual([]);
    expect(originsInName('AL QUOZ AUTO PARTS')).toEqual([]);
  });
});

describe('v1.15: a supplier’s countries', () => {
  it('set by hand first; else its name, then its makes — the most spoken of first; a contractor has none', () => {
    expect(originsOf(sup('a', { origins: ['us', 'kr'], makes: ['Toyota'] }))).toEqual({ list: ['kr', 'us'], by: 'hand' });
    expect(originsOf(sup('JAPANESE PARTS HOUSE', { makes: ['Hyundai'] }))).toEqual({ list: ['jp', 'kr'], by: 'name' });
    expect(originsOf(sup('b', { makes: ['Kia'] }), ['Toyota', 'Nissan', 'Lexus'])).toEqual({ list: ['jp', 'kr'], by: 'makes' });
    expect(originsOf(sup('c', { makes: ['Zil'] }))).toEqual({ list: [], by: 'none' });
    expect(originsOf(sup('d', { service: true, makes: ['Toyota'] }))).toEqual({ list: [], by: 'none' });
  });

  it('how a supplier meets a car: its country, only others, nothing known', () => {
    expect(originFit(originsOf(sup('a', { makes: ['Hyundai'] })), 'kr')).toBe('yes');
    expect(originFit(originsOf(sup('a', { makes: ['Toyota'] })), 'kr')).toBe('other');
    expect(originFit(originsOf(sup('a')), 'kr')).toBe('unknown');
    expect(originFit(originsOf(sup('a', { makes: ['Toyota'] })), undefined)).toBe('unknown');
  });
});

describe('v1.15: a request’s order by the car’s country', () => {
  const list = [sup('japan only', { makes: ['Toyota', 'Nissan'] }), sup('nobody knows'), sup('KOREAN AUTO PARTS'), sup('kia shop', { makes: ['Kia'] })];
  const use = supplierUse([]);
  const job = (make: string) => ({ make, parts: [{ name: 'HEADLIGHT LH', title: 'Headlight LH' }], onJob: new Set<string>() });

  it('a Korean car: the Korean shops first (said why), a Japanese-only one last', () => {
    const r = rankForJob(list, use, [], job('Hyundai'), NOW);
    expect(r.map((x) => x.supplier.id)).toEqual(['KOREAN AUTO PARTS', 'kia shop', 'nobody knows', 'japan only']);
    expect(r[0].why).toContainEqual({ kind: 'origin', origin: 'kr' });
    expect(r.at(-1)!.why.some((w) => w.kind === 'origin')).toBe(false);
  });

  it('a Japanese car: the other way round; a car of no known make — as before', () => {
    expect(rankForJob(list, use, [], job('Lexus'), NOW)[0].supplier.id).toBe('japan only');
    const none = rankForJob(list, use, [], job('Zil'), NOW);
    expect(none.every((x) => !x.why.some((w) => w.kind === 'origin'))).toBe(true);
  });

  it('the history still comes first: the part bought for this car from a Japanese shop outranks a Korean one', () => {
    const history = [{ supplierId: 'japan only', orderId: 'o1', title: 'Headlight LH', name: 'HEADLIGHT LH', make: 'Hyundai', model: 'Tucson', at: '2026-11-01T08:00:00.000Z' }];
    const r = rankForJob(list, supplierUse(history as never), history as never, { ...job('Hyundai'), model: 'Tucson' }, NOW);
    expect(r[0].supplier.id).toBe('japan only');
  });
});
