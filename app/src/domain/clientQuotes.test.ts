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
const none = { payments: [], invoices: [], pdfs: new Map<string, string>() };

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
    const q = pageQuotes({ versions: [v1, v2], decisions, ...none });
    expect(q[1].lines.map((l) => l.name)).toEqual(['BELT', 'PADS']);
    expect(q[1].removed).toEqual(['BULB']);
  });

  it('the discount — its share of what was agreed, and the total after it', () => {
    const v1 = version('v1', 1, [snap('a', 'PADS', 40000), snap('b', 'DISCS', 60000), snap('d', 'DISCOUNT', -10000, { kind: 'discount', vat: -476 })]);
    const decisions = [said('v1', 'a', 'approve', '2026-12-01T10:00:00.000Z'), said('v1', 'b', 'decline', '2026-12-01T10:00:00.000Z')];
    const [q] = pageQuotes({ versions: [v1], decisions, ...none });
    expect(q.before).toBe(40000);
    expect(q.discount).toBe(4000);
    expect(q.total).toBe(36000);
    expect(q.lines.some((l) => l.name.includes('DISCOUNT'))).toBe(false);
  });

  it('a hidden quote is off the page; the next is numbered and compared with the one the customer sees', () => {
    const v1 = version('v1', 1, [snap('a', 'PADS', 40000)]);
    const v2 = version('v2', 2, [snap('b', 'OIL', 15000)]);
    const v3 = version('v3', 3, [snap('c', 'AIR FILTER', 5000)]);
    const decisions = [said('v1', 'a', 'approve', '2026-12-01T10:00:00.000Z'), said('v2', 'b', 'approve', '2026-12-02T10:00:00.000Z'), said('v3', 'c', 'approve', '2026-12-03T10:00:00.000Z')];
    const q = pageQuotes({ versions: [v1, v2, v3], decisions, ...none }, new Set(['v2']));
    expect(q.map((x) => [x.id, x.n])).toEqual([
      ['v1', 1],
      ['v3', 2],
    ]);
    expect(new Set(q[1].added)).toEqual(new Set(['OIL', 'AIR FILTER']));
  });

  it('gives the kept PDF of the version', () => {
    const v1 = version('v1', 1, [snap('a', 'PADS', 40000)]);
    const [q] = pageQuotes({ versions: [v1], decisions: [said('v1', 'a', 'approve', '2026-12-01T10:00:00.000Z')], payments: [], invoices: [], pdfs: new Map([['v1', 'm-pdf']]) });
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
