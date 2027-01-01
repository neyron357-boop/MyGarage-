import { describe, expect, it } from 'vitest';
import { askedOnJob, type AskedBefore } from './askedBefore';
import { answersOf, askWord, firstAnswerAt, nextToAsk, partsToAsk, shopPrice, usualReply } from './askPick';
import type { Ranked } from './supplierRank';
import type { OrderItem, PartAsk } from './types';

/* v1.157 (№32 «Одна кнопка»): what «Спросить цену» has chosen by itself. Every name and number is made up. */

const part = (id: string, x: Partial<OrderItem> = {}) => ({ id, kind: 'part', ...x }) as OrderItem;
const offer = (supplierId: string, x: { costFils?: number; na?: true }) => ({ id: `${supplierId}-o`, kind: 'oem', supplierId, ...x }) as NonNullable<OrderItem['offers']>[number];
const shop = (id: string, x: Partial<Ranked> & { mark?: string } = {}) => ({ supplier: { id, name: id, mark: x.mark }, score: 1, use: {}, why: [], ...x }) as unknown as Ranked;
const was = (supplierId: string, items: string[], x: Partial<AskedBefore> = {}): AskedBefore => ({ supplierId, phones: [`97150${supplierId}`], items, went: x.waiting || x.later ? [] : items, at: '2026-11-29T06:00:00.000Z', answered: false, ...x });

describe('the parts asked about by themselves', () => {
  it('those with no price of a shop’s', () => {
    const lines = [part('a'), part('cost', { costPriceFils: 9000 }), part('offer', { offers: [offer('s', { costFils: 5000 })] }), part('na', { offers: [offer('s', { na: true })] })];
    expect(partsToAsk(lines).map((i) => i.id)).toEqual(['a', 'na']);
  });
  it('not what is bought, on the shelf, brought by the customer, or a service', () => {
    const lines = [part('ordered', { procurementStatus: 'ordered' }), part('needed', { procurementStatus: 'needed' }), part('shelf'), part('his', { customerSupplied: true }), part('labour', { kind: 'labor' })];
    expect(partsToAsk(lines, { onShelf: (id) => id === 'shelf' }).map((i) => i.id)).toEqual(['needed']);
  });
  it('opened on one line — that one, its price known or not; a line not there any more — all', () => {
    const lines = [part('a'), part('b', { costPriceFils: 100 })];
    expect(partsToAsk(lines, { only: 'b' }).map((i) => i.id)).toEqual(['b']);
    expect(partsToAsk(lines, { only: 'gone' }).map((i) => i.id)).toEqual(['a']);
  });
  it('the price: the line’s own, else the lowest named', () => {
    expect(shopPrice(part('a', { costPriceFils: 700, offers: [offer('s', { costFils: 500 })] }))).toBe(700);
    expect(shopPrice(part('a', { offers: [offer('s', { costFils: 900 }), offer('k', { costFils: 500 }), offer('m', { na: true })] }))).toBe(500);
    expect(shopPrice(part('a'))).toBeUndefined();
  });
});

describe('whom', () => {
  const any = { reachable: () => true };
  const items = [{ id: 'a' }, { id: 'b' }];
  it('the best three nobody asked about these parts, in their order', () => {
    const before = (r: Ranked) => (r.supplier.id === '1' ? was('1', ['a', 'b']) : r.supplier.id === '2' ? was('2', ['a']) : r.supplier.id === '3' ? was('3', ['z']) : undefined);
    expect(nextToAsk(['1', '2', '3', '4', '5', '6'].map((i) => shop(i)), items, { ...any, before }).map((r) => r.supplier.id)).toEqual(['3', '4', '5']);
  });
  it('everybody asked about some — those who do not know of the others; about all — nobody', () => {
    const list = ['1', '2'].map((i) => shop(i));
    expect(nextToAsk(list, items, { ...any, before: (r) => was(r.supplier.id, r.supplier.id === '1' ? ['a', 'b'] : ['a']) }).map((r) => r.supplier.id)).toEqual(['2']);
    expect(nextToAsk(list, items, { ...any, before: (r) => was(r.supplier.id, ['a', 'b']) })).toEqual([]);
  });
  it('not one who is off, silent, of other countries, said «нет», or cannot be written to', () => {
    const list = [shop('off', { mark: 'off' }), shop('silent', { mark: 'silent' }), shop('other', { fit: 'other' }), shop('no', { why: [{ kind: 'saidNo' }] as unknown as Ranked['why'] }), shop('nowa'), shop('ok')];
    expect(nextToAsk(list, items, { before: () => undefined, reachable: (r) => r.supplier.id !== 'nowa' }).map((r) => r.supplier.id)).toEqual(['ok']);
  });
  it('no parts — nobody', () => expect(nextToAsk([shop('1')], [], { ...any, before: () => undefined })).toEqual([]));
});

describe('when the first answer is to be waited for', () => {
  const at = (iso: string) => Date.parse(iso);
  const TEN = at('2026-11-29T06:00:00.000Z'); // 10:00 in Dubai
  const iso = (n?: number) => n && new Date(n).toISOString();
  it('a time only of one who answered twice and at least every other request', () => {
    expect(usualReply({ replyMin: 6, answered: 5, turns: 8 })).toBe(6);
    expect(usualReply({ replyMin: 6, answered: 1, turns: 1 })).toBeUndefined();
    expect(usualReply({ replyMin: 6, answered: 3, turns: 9 })).toBeUndefined();
    expect(usualReply(undefined)).toBeUndefined();
  });
  it('in turn — the first one’s; all at once — the fastest', () => {
    expect(firstAnswerAt([12, 6], TEN, 20)).toBe(TEN + 12 * 60_000);
    expect(firstAnswerAt([12, 6], TEN)).toBe(TEN + 6 * 60_000);
  });
  it('the first takes longer than his turn — the next one may be sooner', () => {
    expect(firstAnswerAt([90, 5], TEN, 20)).toBe(TEN + 25 * 60_000);
  });
  it('at night — after the shops open', () => {
    expect(iso(firstAnswerAt([6], at('2026-11-29T19:00:00.000Z'), 20))).toBe('2026-11-30T04:36:00.000Z');
    // 20:55 and twelve minutes — five of them today
    expect(iso(firstAnswerAt([12], at('2026-11-29T16:55:00.000Z')))).toBe('2026-11-30T04:37:00.000Z');
  });
  it('the first one’s time not known, nobody, or days — nothing is promised', () => {
    expect(firstAnswerAt([undefined, 6], TEN, 20)).toBeUndefined();
    expect(firstAnswerAt([undefined], TEN)).toBeUndefined();
    expect(firstAnswerAt([], TEN)).toBeUndefined();
    expect(firstAnswerAt([60 * 40], TEN)).toBeUndefined();
  });
});

describe('what each one asked has said', () => {
  const mine = (id: string, phone?: string) => id === '1' || phone === '971501';
  const ask = (x: Partial<PartAsk> = {}): PartAsk => ({ id: 'q', supplierId: '1', phone: '971501', at: '2026-11-29T06:00:00.000Z', items: ['a', 'b'], text: '', via: 'server', ...x });
  const heard = (parts: Record<string, string>) => ({ heard: { at: '', parts } }) as unknown as Partial<PartAsk>;
  it('its price, and how many it has not', () => {
    const items = [part('a', { offers: [offer('1', { costFils: 42000 }), offer('2', { costFils: 100 })] }), part('b', { offers: [offer('1', { na: true })] })];
    expect(askWord(was('1', ['a', 'b'], { answered: true }), mine, items, [ask()])).toEqual({ kind: 'price', fils: [42000], no: 1 });
  });
  it('«нет» to all — no; to some, the rest not said — it only answered', () => {
    const no = part('a', { offers: [offer('1', { na: true })] });
    expect(askWord(was('1', ['a', 'b'], { answered: true }), mine, [no, part('b')], [ask(heard({ b: 'no' }))]).kind).toBe('no');
    expect(askWord(was('1', ['a', 'b'], { answered: true }), mine, [no, part('b')], [ask()]).kind).toBe('answered');
  });
  it('another shop’s price is not its own; nothing said — silent since then', () => {
    expect(askWord(was('1', ['a']), mine, [part('a', { offers: [offer('2', { costFils: 100 })] })], [ask()])).toEqual({ kind: 'silent', at: '2026-11-29T06:00:00.000Z' });
  });
  it('the AI’s reading: has, a question, checking; a mere «ok» — answered', () => {
    for (const k of ['has', 'question', 'checking']) expect(askWord(was('1', ['a'], { answered: true }), mine, [part('a')], [ask(heard({ a: k }))]).kind).toBe(k);
    expect(askWord(was('1', ['a'], { answered: true }), mine, [part('a')], [ask(heard({ a: 'none' }))]).kind).toBe('answered');
  });
  it('the truck: of those asked about these parts — how many answered; not sent or not their turn yet — not asked', () => {
    const items = [part('a', { offers: [offer('1', { costFils: 100 })] }), part('b')];
    const list = [was('1', ['a'], { answered: true }), was('2', ['a']), was('3', ['a'], { waiting: true }), was('4', ['a'], { later: true }), was('5', ['b'])];
    expect(answersOf(list, ['a'], items, [ask({ items: ['a'] })])).toEqual({ of: 2, answered: 1 });
    expect(answersOf(list.slice(2, 4), ['a'], items, [])).toBeUndefined();
    expect(answersOf([], ['a'], items, [])).toBeUndefined();
  });
  it('v1.164.1: those who answered stay counted while their request about the next part waits — in turn, or in «Проверить и отправить»', () => {
    const items = [part('a', { offers: [offer('1', { costFils: 100 }), offer('2', { costFils: 120 })] }), part('b')];
    const reply = { replies: [{ id: 'm', at: '', text: '100', lines: 1 }] };
    const first = [ask(reply), ask({ ...reply, id: 'q2', supplierId: '2', phone: '971502' })].map((a) => ({ ...a, items: ['a'] }));
    const next = [ask({ id: 'n1', items: ['b'], key: 'k1' }), ask({ id: 'n2', supplierId: '2', phone: '971502', items: ['b'], key: 'k2' })];
    const count = (list: AskedBefore[], parts = ['a', 'b']) => answersOf(list, parts, items, [...first, ...next]);
    expect(count(askedOnJob(first))).toEqual({ of: 2, answered: 2 });
    expect(count(askedOnJob([...first, ...next], [], { k1: 'sent', k2: 'queued' }))).toEqual({ of: 2, answered: 2 });
    expect(count(askedOnJob(first, next))).toEqual({ of: 2, answered: 2 });
    // of the new part alone: only he whose request about it went
    expect(count(askedOnJob([...first, ...next], [], { k1: 'sent', k2: 'queued' }), ['b'])).toEqual({ of: 1, answered: 1 });
    expect(count(askedOnJob([], next))).toBeUndefined();
  });
});
