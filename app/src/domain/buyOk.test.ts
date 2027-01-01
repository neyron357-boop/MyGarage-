import { describe, expect, it } from 'vitest';
import { buyStep, buySum, buyWords, cashShort, clientStep, mechanicStep, openBuy, ownerAskText, ownerStep, whenShort, type BuyOkLine, type OwnerAskWords } from './buyOk';
import type { ItemDecision, OrderEvent, OrderItem } from './types';

const at = (hm: string, day = '2026-12-23') => new Date(`${day}T${hm}:00+04:00`).toISOString();
let k = 0;
const ev = (hm: string, type: string, payload: Record<string, unknown>): OrderEvent => ({ id: `e${++k}`, orderId: 'o', at: at(hm), type, payload });
const line = (itemId: string, costFils = 10000, qty = 1, supplierId = 's1'): BuyOkLine => ({ itemId, costFils, qty, supplierId });
const deal = (id: string, lines: BuyOkLine[], more: Record<string, unknown> = {}) => ({ id, lines, sumFils: 0, pay: 'cash', cashFils: 50000, ...more });
const item = (p: Partial<OrderItem> = {}): OrderItem => ({ id: 'a', orderId: 'o', kind: 'part', block: 'A', titleEn: 'WATER PUMP', qty: 1, unit: 'pcs', unitPriceFils: 0, vatRateBp: 500, approvalState: 'approved', done: false, createdAt: at('08:00'), ...p }) as OrderItem;
const yes = (itemId: string, hm: string, p: Partial<ItemDecision> = {}): ItemDecision => ({ id: `d${++k}`, versionId: 'v1', itemId, orderId: 'o', decision: 'approve', via: 'in_person', decidedAt: at(hm), ...p });

describe('v1.111 (№128): what the owner’s word covers', () => {
  const ok = [ev('14:05', 'buy_ok', deal('k1', [line('a', 10000, 2), line('b', 5000)], { by: 'spoken' }))];

  it('the parts he confirmed — no dearer, no more of them, paid so; from another shop at no higher price too', () => {
    const w = buyWords(ok);
    expect(ownerStep([line('a', 10000, 2), line('b', 5000)], 'cash', w)).toMatchObject({ state: 'ok', at: at('14:05'), by: 'spoken', okIds: ['k1'], open: [] });
    // cheaper, fewer, another shop
    expect(ownerStep([line('a', 9000, 1, 's2')], 'cash', w).state).toBe('ok');
    expect(ownerStep([line('a', 10001, 2)], 'cash', w)).toMatchObject({ state: 'changed', changed: 'price', open: ['a'] });
    expect(ownerStep([line('a', 10000, 3)], 'cash', w)).toMatchObject({ state: 'changed', changed: 'qty' });
    expect(ownerStep([line('a', 10000, 2)], 'card', w)).toMatchObject({ state: 'changed', changed: 'pay' });
    expect(ownerStep([line('a', 10000, 2), line('c')], 'cash', w)).toMatchObject({ state: 'changed', changed: 'parts', open: ['c'] });
    expect(ownerStep([line('c')], 'cash', w)).toMatchObject({ state: 'none', open: ['c'] });
    // a part with no price is covered by nobody
    expect(ownerStep([line('a', 0)], 'cash', w).state).not.toBe('ok');
    expect(ownerStep([], 'cash', w).state).toBe('none');
  });

  it('taken back — no longer; the record of it stays, confirmed again it is his newer word', () => {
    const off = [...ok, ev('14:10', 'buy_ok_off', { id: 'k1' })];
    expect(ownerStep([line('a')], 'cash', buyWords(off)).state).toBe('none');
    const again = [...off, ev('14:20', 'buy_ok', deal('k2', [line('a', 10000, 2)], { by: 'shot', mediaIds: ['m1'] }))];
    expect(ownerStep([line('a')], 'cash', buyWords(again))).toMatchObject({ state: 'ok', at: at('14:20'), by: 'shot', mediaIds: ['m1'], okIds: ['k2'] });
  });

  it('asked and not answered; an older question does not answer for what he said since', () => {
    const asked = [ev('13:00', 'buy_asked', deal('q1', [line('a', 12000)]))];
    expect(ownerStep([line('a', 12000)], 'cash', buyWords(asked))).toMatchObject({ state: 'asked', at: at('13:00') });
    expect(ownerStep([line('a', 13000)], 'cash', buyWords(asked))).toMatchObject({ state: 'changed', changed: 'price' });
    // he agreed at 100 to what was asked at 120: 110 is not what he agreed to
    const less = [...asked, ev('13:10', 'buy_ok', deal('k3', [line('a', 10000)], { by: 'spoken' }))];
    expect(ownerStep([line('a', 11000)], 'cash', buyWords(less))).toMatchObject({ state: 'changed', changed: 'price' });
    expect(ownerStep([line('a', 11000)], 'cash', buyWords([...less, ev('13:20', 'buy_asked', deal('q2', [line('a', 11000)]))])).state).toBe('asked');
  });

  it('a journal of other things, and broken records, say nothing', () => {
    const w = buyWords([ev('10:00', 'created', {}), ev('10:01', 'buy_ok', { id: 'x' }), ev('10:02', 'buy_ok', { id: 'y', lines: [{ itemId: 'a' }], pay: 'cash' }), ev('10:03', 'buy_ok', deal('z', [line('a')], { pay: 'gold' }))]);
    expect(w).toEqual({ asks: [], oks: [], shots: [] });
  });
});

describe('the customer’s step', () => {
  const words = { shots: [] };
  it('a company is not asked', () => {
    expect(clientStep({ items: [item({ approvalState: 'draft' })], consent: 'none', decisions: [], versions: [], words }).state).toBe('free');
  });
  it('all agreed — the last yes and how; some not — which', () => {
    const items = [item(), item({ id: 'b' })];
    const said = { items, consent: 'ask' as const, versions: [], words };
    expect(clientStep({ ...said, decisions: [yes('a', '11:00'), yes('b', '12:00', { via: 'messenger' })] })).toMatchObject({ state: 'ok', at: at('12:00'), how: 'whatsapp' });
    expect(clientStep({ ...said, items: [items[0], item({ id: 'b', approvalState: 'draft' })], decisions: [yes('a', '11:00')] })).toMatchObject({ state: 'none', left: ['b'] });
    // a line agreed with no record of it (carried over): agreed, nothing made up of when
    expect(clientStep({ ...said, decisions: [] })).toEqual({ state: 'ok', mediaIds: [], left: [], here: [] });
  });
  it('what the row’s × takes back is only what he said here — not his answer to a quote', () => {
    const shots = [{ at: at('12:01'), itemIds: ['b'], mediaIds: ['m1'] }];
    const base = { items: [item(), item({ id: 'b' }), item({ id: 'c' })], consent: 'ask' as const, versions: [], words: { shots } };
    expect(clientStep({ ...base, decisions: [yes('a', '11:00', { via: 'messenger' }), yes('b', '12:00', { via: 'messenger' }), yes('c', '12:30')] }).here).toEqual(['b', 'c']);
    expect(clientStep({ ...base, items: [item()], decisions: [yes('a', '11:00', { via: 'in_person', atInvoice: true })] }).here).toEqual([]);
  });
  it('a quote is with him — asked, since it went', () => {
    const c = clientStep({ items: [item({ approvalState: 'pending', lastVersionId: 'v1' })], consent: 'ask', decisions: [], versions: [{ id: 'v1', sentAt: at('10:30') }], words });
    expect(c).toMatchObject({ state: 'asked', at: at('10:30'), left: ['a'] });
  });
  it('the screenshot belongs to the yes just before it — not to one said again later', () => {
    const shots = [{ at: at('12:01'), itemIds: ['a'], mediaIds: ['m1'] }];
    const base = { items: [item()], consent: 'ask' as const, versions: [], words: { shots } };
    expect(clientStep({ ...base, decisions: [yes('a', '12:00', { via: 'messenger' })] })).toMatchObject({ how: 'shot', mediaIds: ['m1'] });
    expect(clientStep({ ...base, decisions: [yes('a', '12:00', { via: 'messenger' }), yes('a', '15:00')] })).toMatchObject({ how: 'spoken', mediaIds: [] });
  });
});

describe('v1.159 (№33): the step the big button does', () => {
  const all = { picked: 2, noShop: 0, noPrice: 0, mechanic: 'ok' as const, client: 'ok' as const, owner: 'ok' as const };
  it('the parts, the shop, the price — then the yeses in their order, then the order', () => {
    expect(buyStep({ ...all, picked: 0, noShop: 1, noPrice: 1, client: 'none', owner: 'none' })).toBe('parts');
    expect(buyStep({ ...all, noShop: 1, noPrice: 1, client: 'none', owner: 'none' })).toBe('supplier');
    expect(buyStep({ ...all, noPrice: 1, client: 'none', owner: 'none' })).toBe('price');
    expect(buyStep({ ...all, client: 'asked', owner: 'none' })).toBe('client');
    expect(buyStep({ ...all, client: 'none', owner: 'ok' })).toBe('client');
    expect(buyStep({ ...all, owner: 'none' })).toBe('ask');
    expect(buyStep({ ...all, owner: 'changed' })).toBe('ask');
    expect(buyStep({ ...all, owner: 'none', asking: true })).toBe('confirm');
    expect(buyStep({ ...all, client: 'free', owner: 'asked' })).toBe('confirm');
    expect(buyStep(all)).toBe('go');
  });
  it('the mechanic first; asked — the yeses go on without him, the order does not', () => {
    expect(buyStep({ ...all, mechanic: 'ask', client: 'none', owner: 'none' })).toBe('mechanic');
    expect(buyStep({ ...all, mechanic: 'wait', client: 'none', owner: 'none' })).toBe('client');
    expect(buyStep({ ...all, mechanic: 'ask', later: true, client: 'ok', owner: 'none' })).toBe('ask');
    expect(buyStep({ ...all, mechanic: 'wait' })).toBe('mechanic');
    expect(buyStep({ ...all, mechanic: 'ask', later: true })).toBe('mechanic');
  });
  it('whom it waits for: him not asked, him asked, the manager’s own check', () => {
    const p = (asked: boolean, ...stops: string[]) => ({ stops, asked });
    expect(mechanicStep([])).toBe('ok');
    expect(mechanicStep([p(false), p(true)])).toBe('ok');
    expect(mechanicStep([p(false, 'unconfirmed')])).toBe('ask');
    expect(mechanicStep([p(false, 'new')])).toBe('ask');
    expect(mechanicStep([p(true, 'unconfirmed')])).toBe('wait');
    expect(mechanicStep([p(true, 'unconfirmed'), p(false, 'clarify', 'oem')])).toBe('ask');
    expect(mechanicStep([p(true, 'rejected')])).toBe('ask');
    // the line changed since he was asked
    expect(mechanicStep([p(true, 'unconfirmed', 'drift')])).toBe('ask');
    // his word is there, the number is the manager's to check — not a question to him
    expect(mechanicStep([p(false, 'oem'), p(true, 'vin_bad')])).toBe('wait');
  });
  it('a quote that never went — said so; one that went and was changed since — not', () => {
    const base = { consent: 'ask' as const, decisions: [], versions: [{ id: 'v1', sentAt: at('10:30') }], words: { shots: [] } };
    expect(clientStep({ ...base, items: [item({ approvalState: 'draft' })] })).toMatchObject({ state: 'none', unsent: true });
    expect(clientStep({ ...base, items: [item({ approvalState: 'draft', lastVersionId: 'v1' })] }).unsent).toBeUndefined();
    expect(clientStep({ ...base, items: [item({ approvalState: 'pending', lastVersionId: 'v1' })] }).unsent).toBeUndefined();
    expect(clientStep({ ...base, items: [] }).unsent).toBeUndefined();
  });
});

describe('the money', () => {
  it('each part with its VAT, as the job counts it; bought without VAT — without', () => {
    expect(buySum([{ item: item({ qty: 2 }), costFils: 10000 }, { item: item({ id: 'b', purchaseVatFils: 0 }), costFils: 5000 }, { item: item({ id: 'c' }) }])).toEqual({ net: 25000, vat: 1000, sum: 26000 });
  });
  it('how much is short; a cash box below zero is an empty one', () => {
    expect(cashShort(33075, 12000)).toBe(21075);
    expect(cashShort(33075, 33075)).toBe(0);
    expect(cashShort(1000, -5000)).toBe(1000);
  });
});

describe('the purchase not ordered yet', () => {
  it('the last asked or confirmed, only its parts still to buy; ordered — none', () => {
    const ask = ev('14:05', 'buy_asked', deal('q1', [line('a'), line('b')], { pay: 'card' }));
    expect(openBuy(buyWords([ask]), new Set(['a', 'b']))).toMatchObject({ state: 'asked', at: at('14:05'), pay: 'card' });
    const all = buyWords([ask, ev('14:20', 'buy_ok', deal('k1', [line('a'), line('b')], { by: 'spoken', pay: 'card' }))]);
    const o = openBuy(all, new Set(['b', 'c']))!;
    expect([o.state, o.at, o.by, o.lines.map((l) => l.itemId)]).toEqual(['ok', at('14:20'), 'spoken', ['b']]);
    expect(openBuy(all, new Set(['c']))).toBeUndefined();
    // the server's «sent» heard after he had said yes: confirmed all the same
    const late = buyWords([ev('14:00', 'buy_ok', deal('k2', [line('a')], { by: 'spoken' })), ev('14:01', 'buy_asked', deal('q2', [line('a')]))]);
    expect(openBuy(late, new Set(['a']))).toMatchObject({ state: 'ok', at: at('14:00') });
  });
});

describe('the words to the owner', () => {
  const base: OwnerAskWords = {
    car: 'Toyota Camry 2019',
    plate: 'Dubai Q 12345',
    number: 351,
    shops: [
      { name: 'Desert Parts', lines: [{ name: 'WATER PUMP', qty: 1, costFils: 21000, kind: 'oem' }, { name: 'THERMOSTAT', qty: 2, costFils: 3000, kind: 'aftermarket', brand: 'Aisin' }] },
      { name: 'Al Noor', lines: [{ name: 'RADIATOR CAP', qty: 1, costFils: 4500 }] },
    ],
    net: 31500,
    vat: 1575,
    sum: 33075,
    client: { state: 'ok', at: at('14:05'), how: 'spoken' },
    pay: 'cash',
    cashFils: 50000,
  };

  it('the parts by shop at the shops’ prices, the total with VAT, the customer’s yes and when, how it is paid', () => {
    expect(ownerAskText(base, 'en')).toBe(
      [
        '*Parts to buy — please confirm*',
        'Toyota Camry 2019 · Dubai Q 12345 · №351',
        '',
        '*Desert Parts*',
        '1. WATER PUMP (original) — 210.00 AED',
        '2. THERMOSTAT (copy Aisin) × 2 — 30.00 AED each = 60.00 AED',
        '',
        '*Al Noor*',
        '3. RADIATOR CAP — 45.00 AED',
        '',
        'Total: 315.00 + VAT 15.75 = *330.75 AED*',
        'Customer agreed · 23/12/2026 14:05 · in person',
        'Payment: cash (in the till 500.00 AED)',
        '',
        'Please confirm the order and the payment.',
      ].join('\n'),
    );
  });

  it('the cash is not enough — said by itself, card only; on credit — only that it is short', () => {
    const t = ownerAskText({ ...base, pay: 'card', cashFils: 12000 }, 'en');
    expect(t).toContain('Cash in the till 120.00 AED — not enough, short 210.75 AED. Card payment only.');
    expect(t).not.toContain('Payment: card');
    const c = ownerAskText({ ...base, pay: 'credit', cashFils: -100 }, 'en');
    expect(c).toContain('Cash in the till 0.00 AED — not enough, short 330.75 AED.\nPayment: on credit');
    expect(c).not.toContain('Card payment only');
    // enough, and paid by card all the same: only how it is paid
    expect(ownerAskText({ ...base, pay: 'card' }, 'en')).toContain('Payment: card\n');
  });

  it('a company; in Russian', () => {
    expect(ownerAskText({ ...base, client: { state: 'free' }, company: true }, 'en')).toContain('Company — no separate consent');
    const ru = ownerAskText({ ...base, pay: 'card', cashFils: 12000 }, 'ru');
    expect(ru).toContain('*Закупка деталей — подтвердите, пожалуйста*');
    expect(ru).toContain('2. THERMOSTAT (копия Aisin) × 2 — 30.00 AED за шт. = 60.00 AED');
    expect(ru).toContain('Клиент согласен · 23/12/2026 14:05 · устно');
    expect(ru).toContain('В кассе 120.00 AED — не хватает 210.75 AED. Оплата только картой.');
  });

  it('a moment as short as a row takes it', () => {
    expect(whenShort(at('14:05'), at('18:00'))).toBe('14:05');
    expect(whenShort(at('14:05', '2026-12-22'), at('18:00'))).toBe('22/12 14:05');
  });
});
