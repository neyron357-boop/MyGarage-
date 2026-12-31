import { describe, expect, it } from 'vitest';
import { jobPhase } from './flow';
import { consentOf, jobStatus, quoteReady, readyFirst, waitingIn, type HoldReason, type StatusFacts, type StatusKind } from './jobStatus';
import type { EstimateVersion, Invoice, ItemDecision, Order, OrderItem, Payment } from './types';

/*
 * v1.52 — «Чей ход» (the status audit 05/12). The cases are the 13 cars in the garage on 05/12 as the audit found them (made up
 * again here: no record of the garage's), with what the app said then and what was true.
 */

const NOW = '2026-12-05T08:00:00Z';
const order = (o: Partial<Order> = {}): Order =>
  ({ id: 'o1', number: 500, customerId: 'c1', vehicleId: 'v1', stage: 'diagnostics', outcome: 'in_progress', complaint: '', docLanguage: 'en', createdAt: '2026-12-02T06:00:00Z', arrivedAt: '2026-12-02T06:00:00Z', stageChangedAt: '2026-12-02T06:00:00Z', updatedAt: '2026-12-02T06:00:00Z', ...o }) as Order;
let n = 0;
const line = (i: Partial<OrderItem> = {}): OrderItem =>
  ({ id: i.id ?? `i${++n}`, orderId: 'o1', kind: 'part', block: 'A', qty: 1, unit: 'pcs', unitPriceFils: 45000, vatRateBp: 500, approvalState: 'draft', createdAt: '2026-12-02T07:00:00Z', ...i }) as OrderItem;
const facts = (f: Partial<StatusFacts>): StatusFacts => ({ order: order(), items: [], invoices: [], payments: [], versions: [], decisions: [], dueFils: 0, consent: 'ask', now: NOW, ...f });
const invoice = (i: Partial<Invoice> = {}): Invoice => ({ id: 'inv', orderId: 'o1', number: 'INV-2026-500', type: 'tax_invoice', status: 'issued', issuedAt: '2026-11-29T10:00:00Z', totalFils: 76834, ...i }) as Invoice;

describe('«Чей ход» — one status of a job, read off its facts (v1.52)', () => {
  it('№367: lines without a price — «Нужна цена · 5», the manager’s move, since the first of them (v1.139: not red — a price is waited for from others)', () => {
    const items = [...Array.from({ length: 4 }, () => line()), ...Array.from({ length: 5 }, () => line({ unitPriceFils: 0, createdAt: '2026-11-16T07:00:00Z' }))];
    const s = jobStatus(facts({ order: order({ stageChangedAt: '2026-11-16T06:00:00Z' }), items }));
    expect([s.kind, s.turn, s.count, s.tab, s.late, s.since]).toEqual(['needPrice', 'me', 5, 'me', false, '2026-11-16T07:00:00Z']);
  });

  it('№495: every line priced, nothing told — «Сказать цену · 4», not «Нужна цена»', () => {
    const s = jobStatus(facts({ items: [line(), line(), line(), line()] }));
    expect([s.kind, s.turn, s.count]).toEqual(['tellPrice', 'me', 4]);
  });

  it('a company is not asked (the owner: «компании — без согласия»): priced lines are in work at once — and the step agrees', () => {
    const items = [line(), line({ kind: 'labor' })];
    expect(jobStatus(facts({ items, consent: 'none' })).kind).toBe('work');
    expect(jobPhase({ order: order(), items, invoices: [], dueFils: 0, consent: 'none' })).toBe('work');
    // A line still without a price waits for the manager there too.
    expect(jobStatus(facts({ items: [...items, line({ unitPriceFils: 0 })], consent: 'none' })).kind).toBe('needPrice');
    expect(jobPhase({ order: order(), items: [...items, line({ unitPriceFils: 0 })], invoices: [], dueFils: 0, consent: 'none' })).toBe('price');
    // A person is asked: as before.
    expect(jobPhase({ order: order(), items, invoices: [], dueFils: 0 })).toBe('price');
  });

  it('the rule of the customer: a company not asked, a person asked — unless set by hand', () => {
    expect(consentOf({ type: 'company' })).toBe('none');
    expect(consentOf({ type: 'individual' })).toBe('ask');
    expect(consentOf({ type: 'company', consent: 'ask' })).toBe('ask');
    expect(consentOf(undefined)).toBe('ask');
  });

  it('lines without a price asked of suppliers — «Ждём цену · 1 из 3», theirs; a price came back — the manager’s again', () => {
    const a = line({ id: 'a', unitPriceFils: 0 });
    const asks = ['s1', 's2', 's3'].map((supplierId, k) => ({ id: `k${k}`, supplierId, phone: '', at: `2026-12-04T0${k + 5}:00:00Z`, items: ['a'], text: '', via: 'server' as const, ...(k === 0 ? { replies: [{ id: 'm', at: NOW, text: 'checking', lines: 0 }] } : {}) }));
    const s = jobStatus(facts({ order: order({ asks }), items: [a] }));
    expect([s.kind, s.turn, s.count, s.of, s.since]).toEqual(['waitPrice', 'supplier', 1, 3, '2026-12-04T05:00:00Z']);
    const priced = { ...a, offers: [{ id: 'x', kind: 'oem' as const, costFils: 30000 }] };
    expect(jobStatus(facts({ order: order({ asks }), items: [priced] })).kind).toBe('needPrice');
  });

  it('№468, №497: a quote went four days ago, the car is not here — «Ждём ответ», the customer’s, under «Машины нет»', () => {
    const v = { id: 'v1', sentAt: '2026-12-01T09:00:00Z' } as EstimateVersion;
    const items = [line({ approvalState: 'pending', lastVersionId: 'v1' }), line({ approvalState: 'pending', lastVersionId: 'v1' })];
    const s = jobStatus(facts({ order: order({ boardTab: 'request', stage: 'awaiting_approval' }), items, versions: [v] }));
    expect([s.kind, s.turn, s.where, s.tab, s.since, s.late]).toEqual(['waitAnswer', 'client', 'away', 'away', '2026-12-01T09:00:00Z', false]);
  });

  it('№441: five lines wait for the second quote, five agreed — «Ждём ответ»', () => {
    const items = [...Array.from({ length: 5 }, () => line({ approvalState: 'approved' })), ...Array.from({ length: 5 }, () => line({ approvalState: 'pending', lastVersionId: 'v2' }))];
    expect(jobStatus(facts({ items, versions: [{ id: 'v2', sentAt: '2026-12-05T07:00:00Z' } as EstimateVersion] })).kind).toBe('waitAnswer');
  });

  it('№419: agreed, nothing done, «Ожидание» put by hand — the facts say «В работе» (the old tab means nothing); «Стоит» says why', () => {
    const items = Array.from({ length: 8 }, (_, k) => line({ id: `w${k}`, approvalState: 'approved' }));
    const decisions = items.map((i) => ({ itemId: i.id, decision: 'approve', decidedAt: '2026-11-25T10:00:00Z' }) as ItemDecision);
    const o = order({ stage: 'awaiting_parts', boardTab: 'wait' });
    const s = jobStatus(facts({ order: o, items, decisions }));
    expect([s.kind, s.turn, s.tab, s.since, s.late, s.hold]).toEqual(['work', 'mech', 'mech', '2026-11-25T10:00:00Z', false, undefined]);
    // «Стоит · Деталь едет» till the 8th: under «Поставщик», not late before its day.
    const held = jobStatus(facts({ order: { ...o, hold: { reason: 'part', at: '2026-12-04T10:00:00Z', on: 'work', until: '2026-12-08' } }, items, decisions }));
    expect([held.kind, held.hold?.reason, held.tab, held.late]).toEqual(['work', 'part', 'supplier', false]);
    // its day passed — red; no day named — not, however long (v1.139)
    const late = (until?: string) => jobStatus(facts({ order: { ...o, hold: { reason: 'part', at: '2026-11-26T10:00:00Z', on: 'work', until } }, items, decisions })).late;
    expect([late('2026-12-04'), late()]).toEqual([true, false]);
  });

  it('«Стоит» is over by itself once the facts move on (the invoice issued, the customer answered)', () => {
    const items = [line({ approvalState: 'approved' })];
    const hold = { reason: 'client' as const, at: '2026-12-04T10:00:00Z', on: 'work' as const };
    const s = jobStatus(facts({ order: order({ hold, stage: 'ready' }), items, invoices: [invoice()], dueFils: 47250 }));
    expect([s.kind, s.hold, s.tab]).toEqual(['waitPay', undefined, 'client']);
    // «Другое» — where its facts put it.
    const other = jobStatus(facts({ order: order({ hold: { ...hold, reason: 'other' } }), items }));
    expect([other.hold?.reason, other.tab]).toEqual(['other', 'mech']);
  });

  it('№459: invoiced, money due, the car here — «Ждём оплату», the customer’s, since the invoice', () => {
    const s = jobStatus(facts({ order: order({ stage: 'ready' }), items: [line({ approvalState: 'approved', done: true })], invoices: [invoice()], dueFils: 76834 }));
    expect([s.kind, s.turn, s.since]).toEqual(['waitPay', 'client', '2026-11-29T10:00:00Z']);
  });

  it('«Оплачено» only with money: paid — «Оплачено — забрать»; an invoice of nothing — «Готова — забрать»', () => {
    const paid = [{ id: 'p', receivedAt: '2026-12-05T07:30:00Z', amountFils: 76834, kind: 'payment' } as Payment];
    expect(jobStatus(facts({ order: order({ stage: 'ready' }), invoices: [invoice()], payments: paid, dueFils: 0 })).kind).toBe('pickUp');
    expect(jobStatus(facts({ order: order({ stage: 'ready' }), invoices: [invoice({ totalFils: 0 })], dueFils: 0 })).kind).toBe('ready');
  });

  it('a car gone with money due is not on the board; one gone owing nothing is closed (it never comes back as «Выдать»)', () => {
    const owes = jobStatus(facts({ order: order({ stage: 'delivered', deliveredAt: '2026-11-30T10:00:00Z' }), dueFils: 52500 }));
    expect([owes.kind, owes.where, owes.tab]).toEqual(['owes', 'gone', undefined]);
    expect(jobStatus(facts({ order: order({ stage: 'delivered' }), dueFils: 0 })).kind).toBe('closed');
  });

  it('v1.54 (С7): a closed job says how it closed — paid, without payment, paid to the owner; nothing to pay — only «Закрыт»', () => {
    const closed = (o: Partial<Order>, payments: Payment[] = []) => jobStatus(facts({ order: order({ stage: 'closed', closedAt: NOW, ...o }), payments })).how;
    expect(closed({}, [{ id: 'p', orderId: 'o1', kind: 'payment', amountFils: 10000, method: 'cash', receivedAt: NOW } as Payment])).toBe('paid');
    expect(closed({ waived: { at: NOW, fils: 10000 } } as Partial<Order>)).toBe('unpaid');
    expect(closed({ waived: { at: NOW, fils: 10000, via: 'owner' } } as Partial<Order>)).toBe('owner');
    expect(closed({})).toBeUndefined();
  });

  it('here and nothing typed — «Осмотр», the mechanics’; everything refused — «Отказ — вернуть машину»', () => {
    expect(jobStatus(facts({})).kind).toBe('inspect');
    expect(jobStatus(facts({ items: [line({ approvalState: 'declined' })] })).kind).toBe('refused');
    // Only the garage's own «?» — still nothing to tell: «Осмотр».
    expect(jobStatus(facts({ items: [line({ unconfirmed: true })] })).kind).toBe('inspect');
  });

  it('a booking with nothing on it — «Ждём машину» under «Машины нет», late once its time passed', () => {
    const s = jobStatus(facts({ order: order({ stage: 'booked', bookedFor: '2026-12-05T06:00:00Z' }) }));
    expect([s.kind, s.where, s.tab, s.late]).toEqual(['coming', 'away', 'away', true]);
    expect(jobStatus(facts({ order: order({ stage: 'booked', bookedFor: '2026-12-06T06:00:00Z' }) })).late).toBe(false);
  });

  it('v1.139 (№24): a copy whose car left with its original — under «Машины нет» by itself; said by hand that it stayed — here', () => {
    const s = jobStatus(facts({ items: [line()], carLeft: true }));
    expect([s.kind, s.where, s.tab, s.left, s.late]).toEqual(['tellPrice', 'away', 'away', true, false]);
    const here = jobStatus(facts({ order: order({ boardTab: 'here' }), items: [line()], carLeft: true }));
    expect([here.where, here.tab, here.left]).toEqual(['here', 'me', undefined]);
  });

  it('v1.139: a copy left with its original — its unpaid invoice is under «Клиент»; empty — not «Ждём машину»', () => {
    const o = order({ stage: 'ready' });
    const pay = jobStatus(facts({ order: o, items: [line({ approvalState: 'approved' })], invoices: [invoice()], dueFils: 10_000, carLeft: true }));
    expect([pay.kind, pay.where, pay.tab, pay.left]).toEqual(['waitPay', 'away', 'client', true]);
    const empty = jobStatus(facts({ order: order({ bookedFor: '2026-11-01T06:00:00Z' }), carLeft: true }));
    expect([empty.kind, empty.tab, empty.late]).toEqual(['inspect', 'away', false]);
  });

  it('v1.139 (№40): red — a day since the price came, not since the line; not while options are with the customer; a request too', () => {
    const old = '2026-11-20T06:00:00Z';
    const late = (f: Partial<StatusFacts>) => jobStatus(facts(f)).late;
    expect(late({ items: [line({ createdAt: old })] })).toBe(true);
    expect(late({ items: [line({ createdAt: old, pricedAt: NOW })] })).toBe(false);
    const i = line({ createdAt: old });
    expect(late({ order: order({ quoteOptions: [{ id: 'q', name: 'A', itemIds: [i.id], sentAt: old }] as never }), items: [i] })).toBe(false);
    expect(late({ order: order({ stage: 'booked', boardTab: 'request' }), items: [line({ createdAt: old })] })).toBe(true);
    expect(late({ order: order({ stage: 'booked', bookedFor: old }), items: [line({ createdAt: NOW, unitPriceFils: 0 })] })).toBe(true);
    expect(late({ items: [line({ createdAt: old })], carLeft: true })).toBe(false);
  });

  it('v1.139 (№6): a quote ready to go — not with an unpriced line, not one that stands; the ready first, the rest as they were', () => {
    const ready = (f: Partial<StatusFacts>) => quoteReady(jobStatus(facts(f)));
    expect(ready({ items: [line(), line()] })).toBe(true);
    expect(ready({ items: [line(), line({ unitPriceFils: 0 })] })).toBe(false);
    expect(ready({ items: [line()], consent: 'none' })).toBe(false);
    expect(ready({ items: [line()], order: order({ hold: { reason: 'client', at: NOW, on: 'tellPrice' } }) })).toBe(false);
    expect(readyFirst([1, 2, 3, 4, 5], (x) => x % 2 === 0)).toEqual([2, 4, 1, 3, 5]);
    const all = [1, 3];
    expect(readyFirst(all, () => false)).toBe(all);
  });

  it('v1.145 (№10): what waits in a list — each job once, by its hold or its fact, the most first; cars to come alone say nothing', () => {
    const j = (kind: StatusKind, reason?: HoldReason) => ({ kind, ...(reason ? { hold: { reason, at: NOW, on: kind } } : {}) });
    const list = [j('needPrice'), j('tellPrice'), j('tellPrice'), j('needPrice', 'other'), j('tellPrice')];
    const parts = waitingIn(list);
    expect(parts).toEqual([{ kind: 'tellPrice', n: 3 }, { kind: 'needPrice', n: 1 }, { kind: 'needPrice', hold: 'other', n: 1 }]);
    expect(parts.reduce((s, p) => s + p.n, 0)).toBe(list.length);
    expect(waitingIn([j('waitAnswer', 'client'), j('waitPay', 'client')])).toEqual([{ kind: 'waitAnswer', hold: 'client', n: 2 }]);
    expect(waitingIn([])).toEqual([]);
    expect(waitingIn([j('coming'), j('coming')])).toEqual([]);
    expect(waitingIn([j('coming'), j('needPrice')])).toHaveLength(2);
    expect(waitingIn([j('coming', 'part')])).toHaveLength(1);
  });

  it('one threshold — a day (the owner: «один порог — 1 день»): 23 hours is not late, 25 is', () => {
    const at = (h: number) => new Date(Date.parse(NOW) - h * 3600_000).toISOString();
    expect(jobStatus(facts({ items: [line({ createdAt: at(23) })] })).late).toBe(false);
    expect(jobStatus(facts({ items: [line({ createdAt: at(25) })] })).late).toBe(true);
  });
});
