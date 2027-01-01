import { describe, expect, it } from 'vitest';
import { agreedVersions, pageAdvice, pageQuotes } from './clientQuotes';
import type { EstimateVersion, ItemDecision, OrderItem, SnapshotItem } from './types';

// The quotes on the customer's page (v1.63) — on invented jobs.

const snap = (itemId: string, title: string, gross: number, extra: Partial<SnapshotItem> = {}): SnapshotItem => ({
  itemId,
  kind: 'part',
  block: 'A',
  title,
  qty: 1,
  unit: 'pcs',
  net: Math.round(gross / 1.05),
  vat: gross - Math.round(gross / 1.05),
  gross,
  ...extra,
});
const version = (id: string, number: number, items: SnapshotItem[], extra: Partial<EstimateVersion> = {}): EstimateVersion => ({
  id,
  orderId: 'o1',
  number,
  kind: 'initial',
  language: 'en',
  items,
  fixedGross: items.reduce((s, i) => s + i.gross, 0),
  maxGross: 0,
  recommendedGross: 0,
  mediaIds: [],
  status: 'answered',
  validUntil: '2026-12-31T00:00:00.000Z',
  sentAt: `2026-12-0${number}T08:00:00.000Z`,
  sentVia: 'whatsapp',
  ...extra,
});
let k = 0;
const said = (versionId: string, itemId: string, decision: ItemDecision['decision'], at: string, extra: Partial<ItemDecision> = {}): ItemDecision => ({
  id: `d${++k}`,
  versionId,
  itemId,
  orderId: 'o1',
  decision,
  via: 'messenger',
  decidedAt: at,
  ...extra,
});
const none = { items: [], payments: [], invoices: [], pdfs: new Map<string, string>() };
/** The job's lines as they are now (none said — gone off it). */
const now = (approvalState: OrderItem['approvalState'], ...ids: string[]) => ids.map((id) => ({ id, approvalState }));

describe('pageQuotes', () => {
  it('shows a quote only once the customer agreed and the app was told so', () => {
    const v1 = version('v1', 1, [snap('a', 'BRAKE PADS', 42000)], { status: 'sent' });
    expect(pageQuotes({ versions: [v1], decisions: [], ...none })).toEqual([]);
    const q = pageQuotes({ versions: [v1], decisions: [said('v1', 'a', 'approve', '2026-12-01T10:00:00.000Z')], ...none });
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({ id: 'v1', n: 1, at: '2026-12-01T10:00:00.000Z', total: 42000, lines: [{ name: 'BRAKE PADS', qty: 1, gross: 42000 }] });
  });

  it('never shows what «Готово» agreed at the invoice, nor a withdrawn quote', () => {
    const v1 = version('v1', 1, [snap('a', 'OIL', 15000)], { atInvoice: true });
    const v2 = version('v2', 2, [snap('b', 'FILTER', 5000)], { status: 'withdrawn' });
    const decisions = [said('v1', 'a', 'approve', '2026-12-01T10:00:00.000Z', { atInvoice: true }), said('v2', 'b', 'approve', '2026-12-02T10:00:00.000Z')];
    expect(agreedVersions([v1, v2], decisions)).toEqual([]);
    expect(pageQuotes({ versions: [v1, v2], decisions, ...none })).toEqual([]);
  });

  it('a refused line is not on it', () => {
    const v1 = version('v1', 1, [snap('a', 'PADS', 40000), snap('b', 'DISCS', 90000)]);
    const q = pageQuotes({ versions: [v1], decisions: [said('v1', 'a', 'approve', '2026-12-01T10:00:00.000Z'), said('v1', 'b', 'decline', '2026-12-01T10:00:00.000Z')], ...none });
    expect(q[0].lines.map((l) => l.name)).toEqual(['PADS']);
    expect(q[0].total).toBe(40000);
  });

  it('version 2 holds everything agreed so far and says what came and what changed its price', () => {
    const v1 = version('v1', 1, [snap('a', 'PADS', 40000)]);
    const v2 = version('v2', 2, [snap('b', 'WIPERS', 6000)], { whole: { items: [snap('a', 'PADS', 45000), snap('b', 'WIPERS', 6000)], fixedGross: 51000, maxGross: 0, recommendedGross: 0 } });
    const decisions = [said('v1', 'a', 'approve', '2026-12-01T10:00:00.000Z'), said('v2', 'b', 'approve', '2026-12-02T10:00:00.000Z'), said('v2', 'a', 'approve', '2026-12-02T10:00:00.000Z')];
    const q = pageQuotes({ versions: [v1, v2], decisions, ...none });
    expect(q.map((x) => x.n)).toEqual([1, 2]);
    expect(q[1].lines.map((l) => [l.name, l.gross])).toEqual([
      ['PADS', 45000],
      ['WIPERS', 6000],
    ]);
    expect(q[1].total).toBe(51000);
    expect(q[1].added).toEqual(['WIPERS']);
    expect(q[1].repriced).toEqual(['PADS']);
    expect(q[0].added).toBeUndefined();
  });

  it('a line refused after it was agreed leaves the next quote, and the next quote says so', () => {
    const v1 = version('v1', 1, [snap('a', 'PADS', 40000), snap('b', 'BULB', 2000)]);
    const v2 = version('v2', 2, [snap('c', 'BELT', 30000)]);
    const decisions = [
      said('v1', 'a', 'approve', '2026-12-01T10:00:00.000Z'),
      said('v1', 'b', 'approve', '2026-12-01T10:00:00.000Z'),
      said('v2', 'c', 'approve', '2026-12-02T10:00:00.000Z'),
      said('v2', 'b', 'decline', '2026-12-02T10:00:01.000Z'),
    ];
    const q = pageQuotes({ versions: [v1, v2], decisions, ...none, items: now('approved', 'a', 'c') });
    expect(q[1].lines.map((l) => l.name)).toEqual(['BELT', 'PADS']);
    expect(q[1].removed).toEqual(['BULB']);
  });

  const off = (gross: number, title = 'Discount', extra: Partial<SnapshotItem> = {}) => snap('d', title, -gross, { kind: 'discount', ...extra });
  const whole = (items: SnapshotItem[]) => ({ whole: { items, fixedGross: items.reduce((n, s) => n + s.gross, 0), maxGross: 0, recommendedGross: 0 } });
  const [a, b, c] = [snap('a', 'PADS', 105000), snap('b', 'DISCS', 105000), snap('c', 'BELT', 52500)];
  const at = (d: number) => `2026-12-0${d}T10:00:00.000Z`;

  it('an amount off is off what he agreed to, whole — once nothing of it waits', () => {
    const v1 = version('v1', 1, [a, b, off(10000)]);
    const yes = [said('v1', 'a', 'approve', at(1))];
    const [q] = pageQuotes({ versions: [v1], decisions: [...yes, said('v1', 'b', 'decline', at(1))], ...none, items: [...now('approved', 'a'), ...now('declined', 'b')] });
    expect(q).toMatchObject({ before: 105000, discount: 10000, total: 95000, vat: 4524 });
    expect(q.lines.map((l) => l.name)).toEqual(['PADS']);
    // he has not answered the other — the discount is not agreed yet, as «к оплате» of the job
    const [open] = pageQuotes({ versions: [v1], decisions: yes, ...none, items: [...now('approved', 'a'), ...now('pending', 'b')] });
    expect([open.total, open.discount]).toEqual([105000, undefined]);
    // taken off the job without his answer — nothing waits
    expect(pageQuotes({ versions: [v1], decisions: yes, ...none, items: [...now('approved', 'a'), ...now('cancelled', 'b')] })[0].total).toBe(95000);
    // more than the line left: no discount of it
    const big = version('v1', 1, [snap('e', 'BULB', 5000), b, off(10000)]);
    expect(pageQuotes({ versions: [big], decisions: [said('v1', 'e', 'approve', at(1)), said('v1', 'b', 'decline', at(1))], ...none, items: now('approved', 'e') })[0].total).toBe(5000);
  });

  it('a percentage is of its own lines: one told after it is at its full price', () => {
    const v1 = version('v1', 1, [a, b, off(21000, 'Discount 10%')]);
    const decisions = [said('v1', 'a', 'approve', at(2)), said('v1', 'b', 'decline', at(2)), said('v2', 'c', 'approve', at(2))];
    for (const d of [off(21000, 'Discount 10%', { discountOf: ['a', 'b'] }), off(21000, 'Discount 10%')]) {
      const q = pageQuotes({ versions: [v1, version('v2', 2, [c], whole([a, b, c, d]))], decisions, ...none, items: now('approved', 'a', 'c') });
      expect(q.map((x) => [x.before, x.discount, x.total])).toEqual([
        [105000, 10500, 94500],
        [157500, 10500, 147000],
      ]);
    }
    // told anew in the second one — of all its lines
    const all = pageQuotes({ versions: [v1, version('v2', 2, [b, c, off(26250, 'Скидка 10 %')], whole([a, b, c, off(26250, 'Скидка 10 %')]))], decisions, ...none, items: now('approved', 'a', 'c') });
    expect(all[1].total).toBe(141750);
  });

  it('agreed to all of it — the sum the quote said, whatever its discount was counted from', () => {
    const v1 = version('v1', 1, [a, b, off(20000, 'Discount 10%')]);
    const decisions = ['a', 'b'].map((id) => said('v1', id, 'approve', at(1)));
    expect(pageQuotes({ versions: [v1], decisions, ...none })[0].total).toBe(190000);
  });

  it('a line taken off the job before the next quote is not in it', () => {
    const v1 = version('v1', 1, [a, b]);
    const decisions = [said('v1', 'a', 'approve', at(1)), said('v1', 'b', 'approve', at(1)), said('v2', 'c', 'approve', at(2))];
    const q = pageQuotes({ versions: [v1, version('v2', 2, [c], whole([b, c]))], decisions, ...none, items: [...now('approved', 'b', 'c'), ...now('cancelled', 'a')] });
    expect([q[1].total, q[1].removed]).toEqual([157500, ['PADS']]);
  });

  it('a hidden quote is off the page; the next is numbered and compared with the one the customer sees', () => {
    const v1 = version('v1', 1, [snap('a', 'PADS', 40000)]);
    const v2 = version('v2', 2, [snap('b', 'OIL', 15000)]);
    const v3 = version('v3', 3, [snap('c', 'AIR FILTER', 5000)]);
    const decisions = [said('v1', 'a', 'approve', '2026-12-01T10:00:00.000Z'), said('v2', 'b', 'approve', '2026-12-02T10:00:00.000Z'), said('v3', 'c', 'approve', '2026-12-03T10:00:00.000Z')];
    const q = pageQuotes({ versions: [v1, v2, v3], decisions, ...none, items: now('approved', 'a', 'b', 'c') }, new Set(['v2']));
    expect(q.map((x) => [x.id, x.n])).toEqual([
      ['v1', 1],
      ['v3', 2],
    ]);
    expect(new Set(q[1].added)).toEqual(new Set(['OIL', 'AIR FILTER']));
  });

  it('gives the kept PDF of the version', () => {
    const v1 = version('v1', 1, [snap('a', 'PADS', 40000)]);
    const [q] = pageQuotes({ versions: [v1], decisions: [said('v1', 'a', 'approve', '2026-12-01T10:00:00.000Z')], ...none, pdfs: new Map([['v1', 'm-pdf']]) });
    expect(q.file).toBe('m-pdf');
  });
});

describe('pageAdvice', () => {
  const item = (id: string, extra: Partial<OrderItem>): OrderItem =>
    ({ id, orderId: 'o1', kind: 'part', titleEn: 'X', titleRu: '', qty: 1, unit: 'pcs', unitPriceFils: 0, vatRateBp: 500, approvalState: 'draft', position: 1, ...extra }) as OrderItem;
  const order = { lineGroups: [{ id: 'g1', name: '', createdAt: '2026-12-01T00:00:00.000Z' }, { id: 'adv', name: '', createdAt: '2026-12-01T00:00:00.000Z', advice: true as const }] };

  it('the advice group’s lines — a price only when the manager put one, never another group’s', () => {
    const items = [
      item('a', { titleEn: 'TIMING BELT', group: 'adv', unconfirmed: 'group', position: 2 }),
      item('b', { titleEn: 'BRAKE FLUID', group: 'adv', unconfirmed: 'group', unitPriceFils: 10000, position: 1 }),
      item('c', { titleEn: 'OIL', group: 'g1' }),
    ];
    const a = pageAdvice(order, items, 'en');
    expect(a.map((x) => x.name)).toEqual(['BRAKE FLUID', 'TIMING BELT']);
    expect(a[0].gross).toBe(10500);
    expect(a[1].gross).toBeUndefined();
  });
});
