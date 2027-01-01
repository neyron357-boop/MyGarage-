import { describe, expect, it } from 'vitest';
import {
  addMonths,
  byUrgency,
  cardCode,
  cardDay,
  cardFill,
  cardRead,
  daysLeft,
  isBatteryLine,
  missingCards,
  plateOfCard,
  warrantiesWaiting,
  warrantyMatches,
  warrantyState,
  warrantyUntil,
} from './batteryWarranty';
import type { BatteryWarranty, OrderItem } from './types';

// Made-up cards and lines (no paper of the garage's).
const line = (titleEn: string, extra: Partial<OrderItem> = {}): OrderItem =>
  ({ id: titleEn, orderId: 'o1', kind: 'part', block: 'A', titleEn, qty: 1, unit: 'pcs', unitPriceFils: 30000, vatRateBp: 500, approvalState: 'approved', done: false, ...extra }) as OrderItem;

const card = (extra: Partial<BatteryWarranty> = {}): BatteryWarranty => ({ id: 'w1', from: '2026-12-14', createdAt: '2026-12-14T10:00:00Z', ...extra });

describe('v1.75: which line is a battery', () => {
  it('a battery — as a part or a service, in English and in Russian', () => {
    expect(isBatteryLine(line('BATTERY 75AH'))).toBe(true);
    expect(isBatteryLine(line('CAR BATTERY VARTA DIN75'))).toBe(true);
    expect(isBatteryLine(line('BATTERY REPLACEMENT', { kind: 'labor' }))).toBe(true);
    expect(isBatteryLine(line('', { titleRu: 'Аккумулятор 70 Ач' }))).toBe(true);
    expect(isBatteryLine(line('АКБ 60', { titleEn: undefined, titleRu: 'АКБ 60' }))).toBe(true);
    expect(isBatteryLine(line('HYBRID BATTERY'))).toBe(true);
  });
  it('not a battery: its terminal, cable, bracket, a charge or a check, a key battery, a booster, the labour of fitting it', () => {
    for (const t of ['BATTERY TERMINAL', 'BATTERY CABLE', 'BATTERY BRACKET', 'BATTERY HOLD DOWN', 'BATTERY CHARGING', 'BATTERY CHECK', 'KEY BATTERY', 'REMOTE KEY BATTERY CR2032', 'JUMP START', 'BATTERY SENSOR'])
      expect(isBatteryLine(line(t)), t).toBe(false);
    expect(isBatteryLine(line('LABOR CHARGE: BATTERY', { kind: 'labor' }))).toBe(false);
    expect(isBatteryLine(line('BATTERY', { customerSupplied: true }))).toBe(false);
    expect(isBatteryLine(line('BATTERY', { kind: 'discount' }))).toBe(false);
    expect(isBatteryLine(line('FRONT BUMPER'))).toBe(false);
  });
});

describe('v1.75: the warranty term', () => {
  it('months later — the last day of a short month', () => {
    expect(addMonths('2026-12-14', 12)).toBe('2027-12-14');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2026-11-30', 18)).toBe('2028-05-30');
  });
  it('the last day — the day before the same day months later; no length — none', () => {
    expect(warrantyUntil({ from: '2026-12-14', months: 12 })).toBe('2027-12-13');
    expect(warrantyUntil({ from: '2026-12-14' })).toBeUndefined();
  });
  it('its state: active, soon, over, no term, with the seller, no card', () => {
    expect(warrantyState(card({ months: 12 }), '2027-06-01')).toBe('active');
    expect(warrantyState(card({ months: 12 }), '2027-11-20')).toBe('soon');
    expect(warrantyState(card({ months: 12 }), '2027-12-13')).toBe('soon');
    expect(warrantyState(card({ months: 12 }), '2027-12-14')).toBe('over');
    expect(warrantyState(card(), '2027-12-14')).toBe('noTerm');
    expect(warrantyState(card({ months: 12, claims: [{ id: 'c', at: '2027-03-01T08:00:00Z', result: 'sent' }] }), '2027-03-02')).toBe('seller');
    expect(warrantyState(card({ months: 12, claims: [{ id: 'c', at: '2027-03-01T08:00:00Z', result: 'sent' }, { id: 'd', at: '2027-03-03T08:00:00Z', result: 'replaced' }] }), '2027-03-04')).toBe('active');
    expect(warrantyState(card({ none: true, months: 12 }), '2027-01-01')).toBe('none');
    expect(daysLeft(card({ months: 12 }), '2027-12-10')).toBe(3);
  });
  it('the list: with the seller first, then ending soonest, the ended last', () => {
    const list = [
      card({ id: 'over', from: '2025-01-01', months: 12 }),
      card({ id: 'active', from: '2026-12-01', months: 24 }),
      card({ id: 'soon2', from: '2026-01-20', months: 12 }),
      card({ id: 'soon1', from: '2026-01-10', months: 12 }),
      card({ id: 'seller', from: '2026-05-01', months: 12, claims: [{ id: 'c', at: '2026-12-10T08:00:00Z', result: 'sent' }] }),
    ];
    expect(byUrgency(list, '2026-12-25').map((w) => w.id)).toEqual(['seller', 'soon1', 'soon2', 'active', 'over']);
    // v1.156: the number in the menu — those to do something about
    expect(warrantiesWaiting(list, '2026-12-25')).toBe(3);
  });
  it('v1.156: nothing waits — active, ended, its length not known, «Карточки нет»', () => {
    expect(warrantiesWaiting([card({ months: 24 }), card({ from: '2025-01-01', months: 12 }), card({}), card({ none: true, months: 12, from: '2026-01-10' })], '2026-12-25')).toBe(0);
  });
});

describe('v1.75: batteries sold with no card', () => {
  it('a sold battery with no card is asked about; one with a card, said to have none, or older than a year — not', () => {
    const sold = [
      { item: line('BATTERY', { id: 'a' }), day: '2026-12-10' },
      { item: line('BATTERY', { id: 'b' }), day: '2026-12-12' },
      { item: line('BATTERY', { id: 'c' }), day: '2026-11-01' },
      { item: line('BATTERY', { id: 'old' }), day: '2025-11-01' },
    ];
    const kept = [{ itemId: 'a' }, { itemId: 'c', goneAt: '2026-12-13T00:00:00Z' }];
    expect(missingCards(sold, kept, '2026-12-14').map((s) => s.item.id)).toEqual(['b', 'c']);
  });
});

describe('v1.75: finding a card', () => {
  const who = { plateKey: 'Q12345', car: 'Toyota Camry', name: 'Ahmed Saleh', phones: ['+971501234567'], supplier: 'Battery World' };
  const w = card({ code: 'VW-2291-77', serial: 'SN 88123', brand: 'VARTA', size: 'DIN75' });
  it('by the plate as typed, the code without dashes, the serial, the battery, the car, the name, the phone, the seller', () => {
    for (const q of ['Q 12345', '12345', 'q12345', 'VW229177', 'vw-2291', '88123', 'varta', 'camry', 'ahmed', '0501234567', '1234567', 'battery world', 'varta camry'])
      expect(warrantyMatches(w, who, q), q).toBe(true);
  });
  it('not another car, code or name', () => {
    for (const q of ['Q 54321', 'bosch', 'nissan', 'omar', 'varta nissan']) expect(warrantyMatches(w, who, q), q).toBe(false);
    expect(warrantyMatches(w, who, '')).toBe(true);
  });
  it('a card with no car — by the plate written on it', () => {
    expect(warrantyMatches(card({ plate: 'DXB K 7788' }), {}, 'K 7788')).toBe(true);
    expect(plateOfCard('DXB K 7788')).toEqual({ key: 'K7788', number: '7788' });
    expect(plateOfCard('Q-12345')?.key).toBe('Q12345');
    expect(plateOfCard('')).toBeUndefined();
  });
});

describe('v1.75: the card read off its photo by the garage’s AI', () => {
  const today = '2026-12-14';
  it('takes a sure read: the code as printed, the battery in capitals, the months, the day, the plate', () => {
    expect(cardRead({ isCard: true, code: 'Warranty code: vw-2291-77', serial: 'SN88123', brand: 'Varta', size: 'din75', months: 18, date: '10/12/2026', plate: 'q 12345', confidence: 0.9 }, today)).toEqual({
      code: 'VW-2291-77',
      serial: 'SN88123',
      brand: 'VARTA',
      size: 'DIN75',
      months: 18,
      from: '2026-12-10',
      plate: 'Q 12345',
    });
  });
  it('nothing when not a card, not sure, or nothing readable; a day in the future or a strange length — not taken', () => {
    expect(cardRead({ isCard: false, code: 'AB12345', confidence: 0.9 }, today)).toBeUndefined();
    expect(cardRead({ isCard: true, code: 'AB12345', confidence: 0.3 }, today)).toBeUndefined();
    expect(cardRead({ isCard: true, code: 'warranty', confidence: 0.9 }, today)).toBeUndefined();
    expect(cardRead({ isCard: true, code: 'AB12345', date: '20/12/2026', months: 240, confidence: 0.9 }, today)).toEqual({ code: 'AB12345' });
  });
  it('a code is letters and digits with a digit; a day — the day first, in the last five years', () => {
    expect(cardCode('S/N: 1234-AB')).toBe('1234-AB');
    expect(cardCode('ABCDEF')).toBeUndefined();
    expect(cardCode('12')).toBeUndefined();
    expect(cardDay('14-12-26', today)).toBe('2026-12-14');
    expect(cardDay('2026-11-02', today)).toBe('2026-11-02');
    expect(cardDay('31/02/2026', today)).toBeUndefined();
    expect(cardDay('01/01/2019', today)).toBeUndefined();
  });
  it('only into empty fields: the typed code stays; the day only on a card with no job; the plate only with no car', () => {
    const read = { code: 'NEW1', brand: 'VARTA', months: 12, from: '2026-12-01', plate: 'Q 12345' };
    expect(cardFill({ code: 'MINE9', from: '2026-12-14', orderId: 'o1', vehicleId: 'v1' }, read)).toEqual({ patch: { brand: 'VARTA', months: 12 }, filled: ['brand', 'months'] });
    expect(cardFill({ from: '2026-12-14' }, read).filled).toEqual(['code', 'brand', 'months', 'from', 'plate']);
  });
});
