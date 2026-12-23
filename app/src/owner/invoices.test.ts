import { describe, expect, it } from 'vitest';
import { findInvoices, invoicesOf, invoiceSums, sideOfInvoice, standOf } from './invoices';
import type { FeedInvoice } from './types';

const inv = (x: Partial<FeedInvoice>): FeedInvoice => ({ id: 'i', n: 'INV-2026-400', j: 400, d: '2026-12-01', at: '2026-12-01T10:00:00.000Z', f: 10_500, vat: 500, paid: 0, due: 10_500, st: 'open', lines: [], ...x });
const today = '2026-12-23';

describe('v1.112: how an invoice stands', () => {
  it('its last day is still in time; the next one is late', () => {
    expect(standOf(inv({ by: today }), today)).toBe('due');
    expect(standOf(inv({ by: '2026-12-22' }), today)).toBe('late');
  });
  it('part paid: in part until its day, then late', () => {
    expect(standOf(inv({ st: 'part', by: '2026-12-25' }), today)).toBe('part');
    expect(standOf(inv({ st: 'part', by: '2026-12-20' }), today)).toBe('late');
  });
  it('no day to pay by — not paid yet, never late', () => expect(standOf(inv({}), today)).toBe('open'));
  it('paid, without payment, cancelled: whatever its day was', () => {
    for (const st of ['paid', 'free', 'off'] as const) expect(standOf(inv({ st, by: '2026-01-01' }), today)).toBe(st);
  });
});

describe('v1.112: the sums over invoices', () => {
  const list = [inv({ id: 'a', st: 'paid', paid: 10_500, due: 0 }), inv({ id: 'b', st: 'part', paid: 5000, due: 5500 }), inv({ id: 'c', st: 'off', f: 99_999, due: 0 }), inv({ id: 'd', st: 'free', due: 0, f: 2100 })];
  it('paid + left to pay + let go is what was issued; a cancelled one is in none of them', () => {
    const s = invoiceSums(list);
    expect(s).toEqual({ n: 3, f: 23_100, got: 15_500, due: 5500, gone: 2100, unpaid: 1, paid: 1, free: 1 });
    expect(s.got + s.due + s.gone).toBe(s.f);
  });
  it('the sides', () => expect(list.map(sideOfInvoice)).toEqual(['paid', 'due', 'off', 'free']));
  it('the newest first, over the months', () => {
    expect(invoicesOf({ '2026-11': [inv({ id: '1' }), inv({ id: '2' })], '2026-12': [inv({ id: '3' }), inv({ id: '4' })] }).map((i) => i.id)).toEqual(['4', '3', '2', '1']);
  });
});

describe('v1.112: an invoice found', () => {
  const list = [
    inv({ id: 'a', n: 'INV-2026-411', who: 'Desert Line Transport LLC', car: 'Toyota Hiace', plate: 'Dubai L 42399', f: 62_790, lines: [{ n: 'FRONT BRAKE PADS', f: 1 }] }),
    inv({ id: 'b', n: 'INV-2026-412', who: 'Алёна', car: 'Kia Sportage', plate: 'Dubai K 81006', f: 136_710 }),
  ];
  const found = (q: string) => findInvoices(list, q).map((i) => i.id).join('');
  it('by any words, in any order', () => {
    expect(found('hiace desert')).toBe('a');
    expect(found('brake')).toBe('a');
    expect(found('алена')).toBe('b');
    expect(found('412')).toBe('b');
    expect(found('')).toBe('ab');
  });
  it('by its sum: whole dirhams, or with fils', () => {
    expect(found('627')).toBe('a');
    expect(found('1,367.1')).toBe('b');
    expect(found('62')).toBe('');
  });
});
