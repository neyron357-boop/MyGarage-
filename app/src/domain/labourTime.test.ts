import { describe, expect, it } from 'vitest';
import { timeAsks, timeSaid, timeShown, timeText } from './labourTime';
import type { OrderItem } from './types';

let n = 0;
const line = (p: Partial<OrderItem>): OrderItem => ({ id: `i${++n}`, orderId: 'o', kind: 'part', block: 'A', approvalState: 'draft', qty: 1, unitPriceFils: 0, position: n, createdAt: '', ...p }) as OrderItem;
const CAR = { make: 'Honda', model: 'Civic', year: 2013, engine: '2.0L' };
const job = {};

describe('what the AI is asked of the time (v1.130, №152)', () => {
  const pads = line({ titleEn: 'FRONT BRAKE PADS (ORIGINAL)' });
  const arm = line({ titleEn: 'REAR UPPER ARM', qty: 2 });
  const charge = line({ kind: 'labor', titleEn: 'LABOUR CHARGES: OVERHAUL SUSPENSION' });

  it('the car, the parts with how many, the work done here — on the labour charge', () => {
    const [a, ...more] = timeAsks(job, [pads, arm, line({ kind: 'labor', titleEn: 'ALIGNMENT', outsource: { state: 'todo' } }), line({ kind: 'labor', titleEn: 'DISC SKIMMING', follow: { id: 'skim' } as OrderItem['follow'] }), line({ kind: 'labor', titleEn: 'OIL CHANGE' }), charge], CAR);
    expect(more).toEqual([]);
    expect(a).toMatchObject({ itemId: charge.id, car: '2013 Honda Civic 2.0L', parts: ['2 x REAR UPPER ARM', 'FRONT BRAKE PADS'], work: ['OIL CHANGE'] });
  });

  it('the same work — the same question: lines moved, priced, sent, the charge worded by the AI; another part, count or car — another one', () => {
    const key = (items: OrderItem[], car = CAR) => timeAsks(job, items, car)[0].key;
    const was = key([pads, arm, charge]);
    expect(key([{ ...arm, position: 0, unitPriceFils: 5000 }, { ...pads, approvalState: 'approved' }, { ...charge, titleEn: 'LABOUR CHARGES', approvalState: 'approved' }])).toBe(was);
    expect(key([pads, { ...arm, qty: 1 }, charge])).not.toBe(was);
    expect(key([pads, charge])).not.toBe(was);
    expect(key([pads, arm, charge], { ...CAR, model: 'Pajero' })).not.toBe(was);
    expect(key([pads, arm, { ...charge, ownName: true }])).not.toBe(was);
  });

  it('an original and its copy are one part; two lines of one part — two', () => {
    const parts = (items: OrderItem[]) => timeAsks(job, [...items, charge], CAR)[0].parts;
    expect(parts([pads, line({ titleEn: 'FRONT BRAKE PADS (COPY)' })])).toEqual(['FRONT BRAKE PADS']);
    expect(parts([line({ titleEn: 'SHOCK ABSORBER' }), line({ titleEn: 'SHOCK ABSORBER' })])).toEqual(['2 x SHOCK ABSORBER']);
  });

  it('nothing to ask: no labour charge, a refused one, no work said, only archived parts', () => {
    expect(timeAsks(job, [pads], CAR)).toEqual([]);
    expect(timeAsks(job, [pads, { ...charge, approvalState: 'declined' }], CAR)).toEqual([]);
    expect(timeAsks(job, [charge], CAR)).toEqual([]);
    expect(timeAsks(job, [{ ...pads, unconfirmed: true }, charge], CAR)).toEqual([]);
  });

  it('each group its own; the recommendations — none', () => {
    const order = { lineGroups: [{ id: 'g1', name: '', createdAt: '' }, { id: 'g2', name: '', createdAt: '' }, { id: 'r', name: '', createdAt: '', advice: true as const }] };
    const second = [line({ titleEn: 'RADIATOR', group: 'g2', unconfirmed: 'group' }), line({ kind: 'labor', titleEn: 'LABOUR CHARGES', group: 'g2', unconfirmed: 'group' })];
    const asks = timeAsks(order, [pads, charge, ...second, line({ titleEn: 'TYRE', group: 'r', unconfirmed: 'group' })], CAR);
    expect(asks.map((a) => [a.itemId, a.parts])).toEqual([[charge.id, ['FRONT BRAKE PADS']], [second[1].id, ['RADIATOR']]]);
  });

  it('shown only for the very work it was said of', () => {
    const time = { key: 'a', lo: 60, hi: 120 };
    expect(timeShown({ labourTime: time }, { key: 'a' })).toBe(time);
    expect(timeShown({ labourTime: time }, { key: 'b' })).toBeUndefined();
    expect(timeShown({ labourTime: { key: 'a', lo: 0, hi: 0 } }, { key: 'a' })).toBeUndefined();
  });
});

describe('what of the answer is shown', () => {
  const say = (min: unknown, max: unknown, sure: unknown = 0.9) => {
    const r = timeSaid({ min, max, sure });
    return r.hi ? timeText(r, 'en').replace(/\u00a0/g, ' ') : '';
  };
  it('a round range, always a range', () => {
    expect(say(32, 47)).toBe('30–45 min');
    expect(say(5, 8)).toBe('15–30 min');
    expect(say(60, 60)).toBe('60–75 min');
    expect(say(55, 70)).toBe('60–75 min');
    expect(say(60, 90)).toBe('60–90 min');
    expect(say(90, 90)).toBe('90–105 min');
    expect(say(80, 125)).toBe('1.5–2 h');
    expect(say(290, 430)).toBe('5–7 h');
    expect(say(700, 980)).toBe('12–16 h');
    expect(timeText({ lo: 90, hi: 120 }, 'ru')).toBe('1.5–2\u00a0ч');
  });
  it('not sure, no sense in it — nothing', () => {
    expect([say(60, 90, 0.3), say(0, 0), say(90, 60), say(60, 90_000), say('x', 60), say(60, 90, null)].join('')).toBe('');
    expect(timeSaid(undefined)).toEqual({ lo: 0, hi: 0 });
  });
});
