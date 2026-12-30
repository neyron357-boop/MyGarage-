import { describe, expect, it } from 'vitest';
import { openAfter } from './askTurns';
import { silentParts, SILENT_MS } from './autopilot';
import type { OrderItem, PartAsk } from './types';

const at = (s: string) => Date.parse(`2026-12-28T${s}:00+04:00`);
const line = (over: Partial<OrderItem>): OrderItem => ({ id: 'pads', orderId: 'o', kind: 'part', approvalState: 'draft', qty: 1, block: 'A', unitPriceFils: 0, vatRateBp: 500, ...over }) as OrderItem;
const ask = (time: string, over: Partial<PartAsk> = {}): PartAsk => ({ id: 'a' + time, supplierId: 's1', phone: '971501112233', at: new Date(at(time)).toISOString(), items: ['pads'], text: '', via: 'server', ...over });

describe('v1.138: the parts nobody named a price of', () => {
  it('two open hours after the newest request — not a minute before', () => {
    expect(silentParts([line({})], [ask('10:00')], at('11:59'))).toEqual({ parts: [], next: at('12:00') });
    expect(silentParts([line({})], [ask('10:00')], at('12:00')).parts).toHaveLength(1);
    // another shop asked later: its two hours
    expect(silentParts([line({})], [ask('10:00'), ask('11:30', { supplierId: 's2' })], at('12:30'))).toEqual({ parts: [], next: at('13:30') });
  });

  it('the night does not count: asked at 20:30 — silent at 10:00, not at 08:31', () => {
    const next = at('10:00') + 24 * 3600_000;
    expect(openAfter(at('20:30'), SILENT_MS)).toBe(next);
    expect(silentParts([line({})], [ask('20:30')], next - 1).parts).toEqual([]);
    expect(silentParts([line({})], [ask('20:30')], next).parts).toHaveLength(1);
    // asked in the night — from the opening
    expect(openAfter(at('03:00'), SILENT_MS)).toBe(at('10:30'));
  });

  it('every shop asked has none — at once; one of two has not said — waited for', () => {
    const no = { heard: { through: 'm', at: '', parts: { pads: 'no' as const } } };
    expect(silentParts([line({})], [ask('10:00', no)], at('10:05')).parts).toHaveLength(1);
    expect(silentParts([line({})], [ask('10:00', no), ask('10:00', { supplierId: 's2' })], at('10:05')).parts).toEqual([]);
    expect(silentParts([line({ offers: [{ id: 'x', kind: 'oem', na: true, supplierId: 's1' }] })], [ask('10:00')], at('10:05')).parts).toHaveLength(1);
  });

  it('a price came, never asked, a request still to go — not silent', () => {
    expect(silentParts([line({ offers: [{ id: 'x', kind: 'oem', costFils: 9_000, supplierId: 's1' }] })], [ask('10:00')], at('15:00')).parts).toEqual([]);
    expect(silentParts([line({})], [], at('15:00'))).toEqual({ parts: [] });
    expect(silentParts([line({})], [ask('16:00')], at('15:00'))).toEqual({ parts: [], next: at('18:00') });
  });
});
