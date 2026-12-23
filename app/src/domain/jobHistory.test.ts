import { describe, expect, it } from 'vitest';
import { buildHistory, lineChangeOf, sentWhatOf, type HistoryInput } from './jobHistory';
import type { EstimateVersion, ItemDecision, MessageLog, OrderEvent, OrderItem, Payment } from './types';

function item(p: Partial<OrderItem> = {}): OrderItem {
  return {
    id: 'i1',
    orderId: 'o1',
    kind: 'part',
    block: 'A',
    titleEn: 'brake pads',
    qty: 1,
    unit: 'pcs',
    unitPriceFils: 0,
    vatRateBp: 500,
    approvalState: 'draft',
    done: false,
    createdAt: '2026-12-01T06:00:00.000Z',
    ...p,
  } as OrderItem;
}

const ev = (id: string, at: string, type: string, payload?: Record<string, unknown>): OrderEvent => ({ id, orderId: 'o1', at: `2026-12-01T${at}:00.000Z`, type, payload });

function input(p: Partial<HistoryInput>): HistoryInput {
  return {
    order: { id: 'o1', createdAt: '2026-12-01T05:00:00.000Z' },
    items: [],
    events: [],
    versions: [],
    decisions: [],
    invoices: [],
    payments: [],
    debts: [],
    messages: [],
    ...p,
  };
}

describe('lineChangeOf', () => {
  it('says the price with VAT, the cost and the name as they were and are', () => {
    const c = lineChangeOf(item(), item({ unitPriceFils: 10000, costPriceFils: 8000, titleEn: 'front brake pads' }));
    expect(c).toMatchObject({ itemId: 'i1', title: 'FRONT BRAKE PADS', price: [0, 10500], cost: [undefined, 8000], name: ['BRAKE PADS', 'FRONT BRAKE PADS'] });
    expect(c?.by).toBeUndefined();
  });
  it('nothing seen changed — nothing to say', () => {
    expect(lineChangeOf(item({ unitPriceFils: 500 }), item({ unitPriceFils: 500, mediaIds: ['m'] }))).toBeUndefined();
  });
  it('a supplier’s answer is named', () => {
    const c = lineChangeOf(item(), item({ costPriceFils: 9000, costBy: { offer: 'x', fils: 9000, who: 'AL NOOR' } }));
    expect(c).toMatchObject({ cost: [undefined, 9000], by: 'reply', who: 'AL NOOR' });
  });
});

describe('v1.110: the time promised and the customer’s words (the calm-decisions audit, D4, D5)', () => {
  const due = (id: string, at: string, from: string | null, to: string | null) => ev(id, at, 'updated', { fields: ['promisedReadyAt'], moved: { promisedReadyAt: [from, to] } });
  const A = '2026-12-05T13:00:00.000Z';
  const B = '2026-12-07T08:00:00.000Z';
  const fields = (events: OrderEvent[]) => buildHistory(input({ events })).filter((e) => e.what === 'field');

  it('from when to when; taps in a row — from the first to the last; put back — nothing said', () => {
    expect(fields([due('e1', '09:00', A, B)])).toMatchObject([{ word: 'due', from: A, to: B }]);
    expect(fields([due('e1', '09:00', null, A), due('e2', '09:03', A, B)])).toEqual([expect.objectContaining({ to: B })]);
    expect(fields([due('e1', '09:00', null, A), due('e2', '09:03', A, B)])[0].from).toBeUndefined();
    expect(fields([due('e1', '09:00', A, B), due('e2', '09:01', B, A)])).toEqual([]);
    // an hour apart — two changes; an old entry says only that it changed
    expect(fields([due('e1', '09:00', null, A), due('e2', '10:00', A, B)]).length).toBe(2);
    expect(fields([ev('e1', '09:00', 'updated', { fields: ['promisedReadyAt'] })])).toMatchObject([{ word: 'due' }]);
  });

  it('his words with his answer, without the service words round them', () => {
    const d = (note?: string) => ({ id: 'd', versionId: 'v', itemId: 'i1', orderId: 'o1', decision: 'approve', via: 'messenger', decidedAt: '2026-12-01T08:00:00.000Z', note }) as ItemDecision;
    const said = (note?: string) => buildHistory(input({ items: [item()], decisions: [d(note)] })).find((e) => e.what === 'agreed')?.said;
    expect(said('WhatsApp 12:40: «ok, go ahead»')).toBe('ok, go ahead');
    expect(said('WhatsApp 12:40: «да, делайте» (voice)')).toBe('да, делайте');
    expect(said()).toBeUndefined();
  });
});

describe('buildHistory', () => {
  it('an old job with no journal starts at its own record', () => {
    expect(buildHistory(input({})).map((e) => e.what)).toEqual(['created']);
  });

  it('lines added within minutes are one entry; a line’s changes in a row are one from → to', () => {
    const h = buildHistory(
      input({
        events: [
          ev('e1', '06:00', 'created', { stage: 'diagnostics' }),
          ev('e2', '06:01', 'item_added', { itemId: 'a', title: 'oil filter' }),
          ev('e3', '06:03', 'item_added', { itemId: 'b', title: 'Engine oil' }),
          ev('e4', '06:05', 'line_changed', { itemId: 'b', title: 'ENGINE OIL', price: [0, 10000] }),
          ev('e5', '06:06', 'line_changed', { itemId: 'b', title: 'ENGINE OIL', price: [10000, 12000], cost: [null, 9000] }),
        ],
      }),
    );
    expect(h.map((e) => e.what)).toEqual(['created', 'added', 'changed']);
    expect(h[1].names).toEqual(['OIL FILTER', 'ENGINE OIL']);
    expect(h[2].change).toMatchObject({ price: [0, 12000], cost: [undefined, 9000] });
  });

  it('a change put back at once is not said', () => {
    const h = buildHistory(
      input({
        events: [
          ev('e1', '06:00', 'created'),
          ev('e2', '06:05', 'line_changed', { itemId: 'b', title: 'X', price: [0, 10000] }),
          ev('e3', '06:06', 'line_changed', { itemId: 'b', title: 'X', price: [10000, 0] }),
        ],
      }),
    );
    expect(h.map((e) => e.what)).toEqual(['created']);
  });

  it('the records say the quote, the answers, the payment — their journal lines are not said twice', () => {
    const version = { id: 'v1', orderId: 'o1', number: 1, kind: 'initial', sentAt: '2026-12-01T07:00:00.000Z', sentVia: 'whatsapp', fixedGross: 21000 } as EstimateVersion;
    const decisions = ['a', 'b'].map((itemId, k) => ({ id: `d${k}`, versionId: 'v1', itemId, orderId: 'o1', decision: 'approve', via: 'messenger', decidedAt: '2026-12-01T08:00:10.000Z' }) as ItemDecision);
    const payment = { id: 'p1', orderId: 'o1', kind: 'payment', method: 'cash', amountFils: 21000, receivedAt: '2026-12-01T12:00:00.000Z' } as Payment;
    const message = { id: 'm1', orderId: 'o1', customerId: 'c', channel: 'whatsapp', template: 'estimate', language: 'en', text: '', createdAt: '2026-12-01T07:00:02.000Z' } as MessageLog;
    const sentInvoice = { ...message, id: 'm2', template: 'carReady', createdAt: '2026-12-01T11:00:00.000Z' } as MessageLog;
    const h = buildHistory(
      input({
        items: [item({ id: 'a', titleEn: 'oil' }), item({ id: 'b', titleEn: 'filter' })],
        events: [
          ev('e1', '06:00', 'created'),
          ev('e2', '07:00', 'version_sent', { number: 1 }),
          ev('e3', '08:00', 'decision', {}),
          ev('e4', '12:00', 'payment', { amount: 21000 }),
          ev('e5', '10:00', 'stage', { from: 'in_progress', to: 'ready' }),
          ev('e6', '07:30', 'stage', { from: 'awaiting_approval', to: 'in_progress' }),
        ],
        versions: [version],
        decisions,
        payments: [payment],
        messages: [message, sentInvoice],
      }),
    );
    expect(h.map((e) => e.what)).toEqual(['created', 'quote', 'agreed', 'step', 'sent', 'payment']);
    expect(h[2].names).toEqual(['OIL', 'FILTER']);
    expect(h[3].word).toBe('ready');
    expect(h[4].word).toBe('invoice');
  });

  it('the car that came for its booking; a quantity put right reads as the line’s change', () => {
    const h = buildHistory(
      input({
        items: [item({ id: 'a', titleEn: 'link rod left and right' })],
        events: [
          ev('e1', '06:00', 'created', { stage: 'booked' }),
          ev('e2', '09:00', 'stage', { from: 'booked', to: 'diagnostics' }),
          ev('e3', '09:30', 'updated', { fields: ['qty'], itemId: 'a', from: 1, to: 2 }),
          ev('e4', '09:40', 'updated', { fields: ['boardTab'] }),
        ],
      }),
    );
    expect(h.map((e) => e.what)).toEqual(['booked', 'arrived', 'changed']);
    expect(h[2].change).toMatchObject({ qty: [1, 2], title: 'LINK ROD LEFT AND RIGHT' });
  });

  it('a message’s template — what went to the customer', () => {
    expect(sentWhatOf('carReady')).toBe('invoice');
    expect(sentWhatOf('supplement')).toBe('quote');
    expect(sentWhatOf('serviceNotice')).toBe('service');
    expect(sentWhatOf('whatever')).toBe('other');
  });
});
