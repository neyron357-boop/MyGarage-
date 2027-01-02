import { describe, expect, it } from 'vitest';
import { initials, isCompany, lookOf, lookOfPurpose } from './looks';
import type { FeedOp } from './types';

const cats = Object.fromEntries(
  [['parts', 'Spare parts', 'Запчасти'], ['fuel', 'Fuel', 'Топливо'], ['taxi', 'Taxi and delivery', 'Такси и доставка'], ['tax', 'Government fees', 'Госпошлины'], ['cup', 'Coffee and tea', 'Кофе и чай'], ['mine', 'Oscar', 'Oscar'], ['wash', 'Car wash', 'Мойка машин'], ['recovery', 'Recovery', 'Эвакуация машин'], ['insurance', 'Car insurance', 'Страховка машины'], ['tyres', 'Tyres', 'Автошины'], ['tyres2', 'Wheels', 'Шины'], ['bank', 'Bank fees', 'Банковские комиссии'], ['wc', 'Toilet supplies', 'Для туалета'], ['shop', 'Supermarket', 'Супермаркет'], ['steam', 'Steam cleaning', 'Чистка паром'], ['sewage', 'Water and sewage', 'Канализация']].map(([k, en, ru]) => [k, { en, ru }]),
);
const signOf = (k: string) => lookOfPurpose(k, cats).sign;

describe('v1.112: the sign of what money was for', () => {
  it('by the garage’s own words', () => expect(['parts', 'fuel', 'taxi', 'cup'].map(signOf)).toEqual(['part', 'pump', 'truck', 'cup']));
  it('v1.114: by whole words — «Мойка машин» is not «шины», a government’s fee is not the bank’s, a toilet is not oil', () =>
    expect(['wash', 'recovery', 'insurance', 'tax', 'bank', 'tyres', 'tyres2', 'wc', 'shop', 'steam', 'sewage'].map(signOf)).toEqual(['drop', 'truck', 'shield', 'paper', 'bank', 'part', 'part', 'tag', 'tag', 'drop', 'bolt']));
  it('nothing says it — a plain tag', () => {
    expect(lookOfPurpose('mine', cats)).toEqual({ sign: 'tag', hue: 'grey' });
    expect(signOf('gone')).toBe('tag');
  });
  it('green is only money that came in', () => {
    for (const k of [...Object.keys(cats), 'debt_paid', 'refund']) expect(lookOfPurpose(k, cats).hue).not.toBe('green');
    expect(lookOf({ kind: 'in', dir: 'in', f: 1 } as unknown as FeedOp, cats).hue).toBe('green');
  });
});

describe('v1.112: whose letters', () => {
  it('two letters, the form of the company is not one of them', () => {
    expect(initials('Desert Line Transport LLC')).toBe('DL');
    expect(initials('Falcon L.L.C')).toBe('F');
    expect(initials('«Омар» Khalid')).toBe('ОK');
    expect(initials('')).toBe('');
  });
  it('a company stands in a square', () => {
    expect(isCompany('Blue Palm Laundry LLC')).toBe(true);
    expect(isCompany('Star AC Parts')).toBe(true);
    expect(isCompany('Sara Mansoor')).toBe(false);
    expect(isCompany('Costa Marco')).toBe(false);
  });
});
