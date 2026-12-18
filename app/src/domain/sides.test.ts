import { describe, expect, it } from 'vitest';
import { countToken, nameCount, nameWithoutCount, qtyShort } from './sides';

describe('how many a part’s name asks for (v0.70)', () => {
  it('both sides — two', () => {
    for (const name of ['STEERING BOOT LEFT & RIGHT', 'FRONT LINK ROD LEFT AND RIGHT', 'Tie rod end L/R', 'Mirror LH+RH', 'HEADLAMP R.H & L.H', 'Door handle both sides', 'Wiper blade pair', 'Brake pads front & rear', 'Пыльник ШРУСа левый и правый', 'Рычаг лев/прав', 'Опора — обе стороны', 'Свечи пара'])
      expect([name, nameCount(name)]).toEqual([name, 2]);
  });
  it('a count said — that many', () => {
    expect(nameCount('SPARK PLUG X4')).toBe(4);
    expect(nameCount('WHEEL BOLT 20 PCS')).toBe(20);
    expect(nameCount('INJECTOR SET OF 6')).toBe(6);
    expect(nameCount('TYRE ALL FOUR')).toBe(4);
    expect(nameCount('Колпачки 4 шт')).toBe(4);
  });
  it('a side alone, a set, numbers that are not a count — nothing', () => {
    for (const name of ['FRONT SHOCK ABSORBER LH', 'BRAKE PADS (SET)', 'ENGINE MOUNT FULL SET', 'ENGINE OIL 5W-30', 'CHANGE OIL & FILTER (10K KILOMETERS)', '4X4 ACTUATOR', 'BATTERY (12 MONTHS WARRANTY)', 'AC PIPE BIG', 'RIGHT FENDER', 'ТОРМОЗНЫЕ КОЛОДКИ ПЕРЕДНИЕ'])
      expect([name, nameCount(name)]).toEqual([name, undefined]);
  });
});

describe('a part short of what its name says (v0.70)', () => {
  const part = { kind: 'part' as const, titleEn: 'STEERING BOOT LEFT & RIGHT', qty: 1 };
  it('one of «left & right»: two asked', () => expect(qtyShort(part)).toBe(2));
  it('two of them, or the price said to be for both, or the customer’s own, or work: nothing', () => {
    expect(qtyShort({ ...part, qty: 2 })).toBeUndefined();
    expect(qtyShort({ ...part, qtyNoted: 2 })).toBeUndefined();
    expect(qtyShort({ ...part, customerSupplied: true })).toBeUndefined();
    expect(qtyShort({ ...part, kind: 'labor' })).toBeUndefined();
  });
  it('the price said for two, the name now asking for four: asked again', () => expect(qtyShort({ ...part, titleEn: 'TYRES X4', qtyNoted: 2 })).toBe(4));
});

describe('a model is not a count (v1.18.4, stress audit Б1)', () => {
  it('«X5» of a model, «FOUR WHEEL DRIVE»', () => {
    for (const name of ['BMW X5 HEADLIGHT LEFT', 'BMW X6 FRONT BUMPER', 'GEELY X7 OIL FILTER', 'FOUR WHEEL DRIVE SENSOR', 'X5 HEADLIGHT', 'TOYOTA 4 WHEEL DRIVE SWITCH', 'BMW X3'])
      expect([name, nameCount(name)]).toEqual([name, undefined]);
  });
  it('counts still read', () => {
    expect(nameCount('BRAKE PADS X4')).toBe(4);
    expect(nameCount('SPARK PLUG (X4) NGK')).toBe(4);
    expect(nameCount('WHEEL BOLT X 5 CHROME')).toBe(5);
    expect(nameCount('TYRE ALL FOUR')).toBe(4);
    expect(nameCount('FOUR TYRES 265/65 R17')).toBe(4);
    expect(nameCount('BMW X5 HEADLIGHT LEFT AND RIGHT')).toBe(2);
    expect(nameCount('BMW X5 SPARK PLUG X6')).toBe(6);
  });
});

describe('a count written as a count — out of the name, into the quantity (the line-items rework, 18/12)', () => {
  it('the count taken out', () => {
    const cases: [string, string, number][] = [
      ['FRONT SHOCK ABSORBER LEFT & RIGHT × 2', 'FRONT SHOCK ABSORBER LEFT & RIGHT', 2],
      ['SPARK PLUG x4', 'SPARK PLUG', 4],
      ['ENGINE MOUNT 3 PCS', 'ENGINE MOUNT', 3],
      ['OIL FILTER ×1', 'OIL FILTER', 1],
      ['BRAKE DISC 2PCS', 'BRAKE DISC', 2],
      ['SPARK PLUG (X4) NGK', 'SPARK PLUG NGK', 4],
      ['WHEEL BOLT X 5 CHROME', 'WHEEL BOLT CHROME', 5],
      ['BMW X5 SPARK PLUG X6', 'BMW X5 SPARK PLUG', 6],
      ['Колпачки 4 шт', 'КОЛПАЧКИ', 4],
      ['BRAKE PADS - X4', 'BRAKE PADS', 4],
    ];
    for (const [typed, name, count] of cases) expect([typed, countToken(typed)]).toEqual([typed, { name, count }]);
  });
  it('not a count: grades, litres, volts, sizes, models, sides, a set — the name as it is', () => {
    for (const typed of ['ENGINE OIL 5W-30', 'ATF 4L', 'BATTERY 12V', 'ENGINE 2.4L', 'TYRE 225/55 R17', 'BMW X5', 'X5 HEADLIGHT', 'GEELY X7 OIL FILTER', 'CHANGAN X7 HEADLIGHT', 'HEADLIGHT CHANGAN X7', 'TIE ROD END LEFT & RIGHT', 'INJECTOR SET OF 6', '4X4 ACTUATOR', 'BATTERY (12 MONTHS WARRANTY)', 'SOMETHING X70', 'CHANGE OIL & FILTER (10K KILOMETERS)'])
      expect([typed, countToken(typed).count]).toEqual([typed, undefined]);
  });
  it('the job shows the name without its count only when the count is the quantity', () => {
    expect(nameWithoutCount('SPARK PLUG X4', 4)).toBe('SPARK PLUG');
    expect(nameWithoutCount('SPARK PLUG X4', 3)).toBe('SPARK PLUG X4');
    expect(nameWithoutCount('FRONT SHOCK ABSORBER LEFT & RIGHT × 2', 2)).toBe('FRONT SHOCK ABSORBER LEFT & RIGHT');
    expect(nameWithoutCount('ENGINE OIL 5W-30', 1)).toBe('ENGINE OIL 5W-30');
  });
});
