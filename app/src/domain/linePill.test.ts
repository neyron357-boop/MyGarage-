import { describe, expect, it } from 'vitest';
import { openAfter } from './askTurns';
import { silentFrom, SILENT_MS } from './autopilot';
import { linePill, nextPill, type PillFacts } from './linePill';
import type { OrderItem, PartAsk } from './types';

const at = (s: string) => Date.parse(`2026-12-28T${s}:00+04:00`);
const line = (over: Partial<OrderItem> = {}): OrderItem => ({ id: 'pads', orderId: 'o', kind: 'part', approvalState: 'draft', qty: 1, block: 'A', unitPriceFils: 0, vatRateBp: 500, ...over }) as OrderItem;
const ask = (time: string, over: Partial<PartAsk> = {}): PartAsk => ({ id: 'a' + time, supplierId: 's1', phone: '971501112233', at: new Date(at(time)).toISOString(), items: ['pads'], text: '', via: 'server', ...over });
/** The word at `now`, three more shops there to ask unless said otherwise. */
const word = (i: OrderItem, asks: PartAsk[], now: string, over: Partial<PillFacts> = {}) => linePill(i, { asks, now: at(now), others: 3, asking: true, ...over });

describe('v1.152 (№17): the word of a line without a price', () => {
  it('asked — «Ждём»; two open hours of silence — «Спросить», not a minute before', () => {
    expect(word(line(), [ask('10:00')], '11:59')).toBe('wait');
    expect(word(line(), [ask('10:00')], '12:00')).toBe('ask');
    // another shop asked later: its two hours
    expect(word(line(), [ask('10:00'), ask('11:30', { supplierId: 's2' })], '12:30')).toBe('wait');
  });

  it('the night does not count: asked at 20:30 — silent at 10:00, not at 08:31', () => {
    const next = at('10:00') + 24 * 3600_000;
    expect(silentFrom(line(), [ask('20:30')])).toBe(next);
    expect(linePill(line(), { asks: [ask('20:30')], now: next - 1, others: 1 })).toBe('wait');
    expect(linePill(line(), { asks: [ask('20:30')], now: next, others: 1 })).toBe('ask');
    // asked in the night — from the opening
    expect(openAfter(at('03:00'), SILENT_MS)).toBe(at('10:30'));
  });

  it('every shop asked has none — «Спросить» at once; one of two has not said — waited for', () => {
    const no = { heard: { through: 'm', at: '', parts: { pads: 'no' as const } } };
    expect(word(line(), [ask('10:00', no)], '10:05')).toBe('ask');
    expect(word(line(), [ask('10:00', no), ask('10:00', { supplierId: 's2' })], '10:05')).toBe('wait');
    expect(word(line({ offers: [{ id: 'x', kind: 'oem', na: true, supplierId: 's1' }] }), [ask('10:00')], '10:05')).toBe('ask');
  });

  it('nobody left to ask — «+ Цена»; a request on its way or a queue going on — «Ждём»', () => {
    expect(word(line(), [ask('10:00')], '15:00', { others: 0 })).toBe('price');
    expect(word(line(), [ask('10:00')], '15:00', { busy: true })).toBe('wait');
    expect(word(line(), [], '15:00', { busy: true })).toBe('wait');
    // goes at 16:00
    expect(word(line(), [ask('16:00')], '15:00')).toBe('wait');
  });

  it('never asked about: «Спросить» only on a job whose prices are asked of suppliers', () => {
    expect(word(line({ id: 'disc' }), [ask('10:00')], '10:05')).toBe('ask');
    expect(word(line(), [], '10:05', { asking: false })).toBe('price');
    expect(word(line(), [], '10:05', { others: 0 })).toBe('price');
  });

  it('by the line itself, not by the job: one silent, one waited for, one answered', () => {
    const asks = [ask('10:00', { items: ['a', 'c'] }), ask('12:30', { items: ['b'] })];
    expect(word(line({ id: 'a' }), asks, '13:00')).toBe('ask');
    expect(word(line({ id: 'b' }), asks, '13:00')).toBe('wait');
    expect(word(line({ id: 'c', offers: [{ id: 'x', kind: 'oem', costFils: 9_000, supplierId: 's1' }] }), asks, '13:00')).toBe('price');
  });

  it('nothing to ask of anybody: work, the customer’s own part, a price or 0 by hand, sent, archived', () => {
    for (const over of [{ kind: 'labor' as const }, { customerSupplied: true }, { unitPriceFils: 5_000 }, { zeroByHand: true as const }, { approvalState: 'pending' as const }, { approvalState: 'approved' as const }, { unconfirmed: true as const }])
      expect(word(line(over), [ask('10:00')], '15:00')).toBe('price');
  });

  it('a part of the draft’s tab: waited for and asked about again, but not offered to be asked first', () => {
    const draft = line({ unconfirmed: 'group' });
    expect(word(draft, [ask('10:00')], '11:00')).toBe('wait');
    expect(word(draft, [ask('10:00')], '13:00')).toBe('ask');
    expect(word(draft, [], '13:00')).toBe('price');
  });

  it('when a word changes by itself: the first of those waited for', () => {
    const asks = [ask('10:00', { items: ['a'] }), ask('11:00', { items: ['b'] })];
    expect(nextPill([line({ id: 'b' }), line({ id: 'a' })], asks, at('11:30'))).toBe(at('12:00'));
    expect(nextPill([line({ id: 'b' }), line({ id: 'a' })], asks, at('12:30'))).toBe(at('13:00'));
    expect(nextPill([line({ id: 'a' })], asks, at('15:00'))).toBeUndefined();
  });
});
