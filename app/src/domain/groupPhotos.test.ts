import { describe, expect, it } from 'vitest';
import { carsForPlate, gradeWords, oilDetail, oilInterval, oilCharged, oilLineOf, oilPieces, oilWorthLine, oilTitle, oldWashFix, plateOfRead, washDetail, washLineOf, washPieces, washPrice, type NameLine } from './groupPhotos';
import type { OrderItem, Vehicle } from './types';
import type { WaMessage } from './whatsapp';

/*
 * v1.80 (the owner's notes #57, #58): the work group's oil photos and the wash's prices — the rules. Every plate, name and message is
 * made up.
 */

const msg = (id: string, minute: number, o: Partial<WaMessage> = {}): WaMessage => ({ id, chat: 'g@g.us', t: Date.UTC(2026, 11, 15, 6, minute), me: false, type: 'chat', text: '', ack: 0, from: { id: 'a@c.us', name: 'Ali' }, ...o });
const photo = (id: string, minute: number, o: Partial<WaMessage> = {}) => msg(id, minute, { type: 'image', ...o });
const line = (o: Partial<OrderItem>): OrderItem => ({ id: o.id ?? 'i1', orderId: 'o1', kind: 'labor', block: 'A', qty: 1, unit: 'pcs', unitPriceFils: 0, vatRateBp: 500, approvalState: 'draft', done: false, createdAt: '2026-12-01T08:00:00Z', ...o });
const car = (id: string, emirate: 'DXB' | 'AUH' | 'SHJ', code: string, number: string): Pick<Vehicle, 'id' | 'plate' | 'archivedAt'> => ({ id, plate: { emirate, code, number } });

describe('v1.80: the plate off the photo', () => {
  it('a plate read whole — the emirate and the digits; otherwise none', () => {
    expect(plateOfRead({ emirate: 'DXB', code: 'q', number: '54321' })).toEqual({ emirate: 'DXB', code: 'Q', number: '54321' });
    expect(plateOfRead({ emirate: 'AUH', code: '1', number: '1048' })).toEqual({ emirate: 'AUH', code: '1', number: '1048' });
    expect(plateOfRead({ emirate: '', code: 'Q', number: '54321' })).toBeUndefined();
    expect(plateOfRead({ emirate: 'DUBA', code: 'Q', number: '54321' })).toBeUndefined();
    expect(plateOfRead({ emirate: 'DXB', code: 'Q', number: '' })).toBeUndefined();
    expect(plateOfRead({ emirate: 'DXB', code: 'Q', number: '1234567' })).toBeUndefined();
  });

  it('the car: the same plate; one car without its code — it; two — none', () => {
    const cars = [car('a', 'DXB', 'Q', '54321'), car('b', 'AUH', '', '1048'), car('c', 'SHJ', '2', '777'), car('d', 'SHJ', '3', '777')];
    expect(carsForPlate({ emirate: 'DXB', code: 'Q', number: '54321' }, cars)).toBe('a');
    // typed in without its code — the photo shows «1»
    expect(carsForPlate({ emirate: 'AUH', code: '1', number: '1048' }, cars)).toBe('b');
    // another emirate's car is not it
    expect(carsForPlate({ emirate: 'DXB', code: '', number: '1048' }, cars)).toBeUndefined();
    // the code not seen, two cars of that number — none
    expect(carsForPlate({ emirate: 'SHJ', code: '', number: '777' }, cars)).toBeUndefined();
    // another code — not this car
    expect(carsForPlate({ emirate: 'DXB', code: 'R', number: '54321' }, cars)).toBeUndefined();
  });
});

describe('v1.80: the oil change off the photo', () => {
  it('the description as the owner writes it — «4LTR 5W30»', () => {
    expect(oilDetail({ oil: 'engine', grade: 'SAE 5W-30', litres: 4 })).toBe('4LTR 5W30');
    expect(oilDetail({ oil: 'engine', grade: '10W-40', litres: 0 })).toBe('10W40');
    expect(oilDetail({ oil: 'engine', grade: '', litres: 5 })).toBe('5LTR');
    expect(oilDetail({ oil: 'gear', grade: 'ATF DW-1', litres: 4 })).toBe('4LTR ATF DW-1');
    expect(oilDetail({ oil: 'engine', grade: 'PREMIUM', litres: 4.5 })).toBe('4.5LTR');
    expect(gradeWords({ oil: 'gear', grade: '75W-90' })).toBe('75W90');
  });

  it('the interval — the oil’s base, else its grade, else 10K', () => {
    expect(oilInterval({ base: 'full', grade: '10W-40' })).toBe(10);
    expect(oilInterval({ base: 'mineral', grade: '5W-30' })).toBe(5);
    expect(oilInterval({ base: '', grade: '5W-30' })).toBe(10);
    expect(oilInterval({ base: 'semi', grade: '20W-50' })).toBe(5);
    expect(oilInterval({ base: '', grade: '' })).toBe(10);
  });

  it('the name — the garage’s own most usual one for that interval; none — the owner’s words', () => {
    const history: NameLine[] = [
      line({ titleEn: 'CHANGE OIL & FILTER (10K KILOMETERS)' }),
      line({ titleEn: 'CHANGE OIL & FILTER (10K KILOMETERS)' }),
      line({ titleEn: 'OIL CHANGE & FILTER (10 000KM)' }),
      line({ titleEn: 'CHANGE OIL & FILTER (5K KILOMETERS)' }),
      line({ titleEn: 'OIL CHANGE 10K KM' }),
      line({ titleEn: 'GEAR OIL CHANGE 4 LTR' }),
      line({ titleEn: 'GEAR OIL CHANGE' }),
      line({ titleEn: 'OIL COOLER', kind: 'part' }),
      line({ titleEn: 'ENGINE OIL 5W30', kind: 'part' }),
    ];
    expect(oilTitle({ oil: 'engine', base: 'full', grade: '5W-30' }, history)).toBe('CHANGE OIL & FILTER (10K KILOMETERS)');
    expect(oilTitle({ oil: 'engine', base: 'mineral', grade: '20W-50' }, history)).toBe('CHANGE OIL & FILTER (5K KILOMETERS)');
    expect(oilTitle({ oil: 'gear', base: '', grade: 'ATF' }, history)).toBe('GEAR OIL CHANGE');
    expect(oilTitle({ oil: 'engine', base: '', grade: '5W-30' }, [])).toBe('OIL CHANGE & FILTER (10K)');
    expect(oilTitle({ oil: 'gear', base: '', grade: '' }, [])).toBe('GEAR OIL CHANGE');
  });

  it('the job’s own line: its oil change (work first), its gear oil; not the cooler, not one declined', () => {
    const lines = [
      line({ id: 'cool', titleEn: 'OIL COOLER GASKET', kind: 'part' }),
      line({ id: 'part', titleEn: 'ENGINE OIL 5W30', kind: 'part' }),
      line({ id: 'svc', titleEn: 'CHANGE OIL & FILTER (10K KILOMETERS)' }),
      line({ id: 'gear', titleEn: 'ATF CHANGE', approvalState: 'declined' }),
    ];
    expect(oilLineOf(lines, 'engine')?.id).toBe('svc');
    expect(oilLineOf(lines, 'gear')).toBeUndefined();
    expect(oilLineOf([line({ id: 'g', titleEn: 'GEAR OIL CHANGE' })], 'gear')?.id).toBe('g');
    // the labour charge is the manager's words: not its line, but it says the oil already
    const charged = [line({ id: 'lc', titleEn: 'LABOR CHARGE: REPLACE GEAR OIL, SPARK PLUGS' }), line({ id: 'gp', titleEn: 'GEAR OIL', kind: 'part' })];
    expect(oilLineOf(charged, 'gear')?.id).toBe('gp');
    expect(oilLineOf([charged[0]], 'gear')).toBeUndefined();
    expect(oilCharged([charged[0]], 'gear')).toBe(true);
    expect(oilCharged([line({ titleEn: 'LABOUR CHARGE FOR OIL CHANGE AND FILTER' })], 'engine')).toBe(true);
    expect(oilCharged(lines, 'engine')).toBe(false);
  });

  it('a line of its own — only with something of the oil read, or very sure', () => {
    expect(oilWorthLine({ oil: 'engine', grade: '5W-30', litres: 0, sure: 0.7 })).toBe(true);
    expect(oilWorthLine({ oil: 'engine', grade: '', litres: 0, sure: 0.7 })).toBe(false);
    expect(oilWorthLine({ oil: 'engine', grade: '', litres: 0, sure: 0.9 })).toBe(true);
  });

  it('a photo’s words: its caption, its author’s next words, the replies to it; the garage’s own photos are not', () => {
    const msgs = [
      photo('p1', 0, { text: '' }),
      msg('t1', 1, { text: 'use honda oil' }),
      msg('t2', 1, { text: 'ok', from: { id: 'b@c.us', name: 'Babar' } }),
      msg('t3', 9, { text: 'later words' }),
      photo('p2', 10, { me: true, text: 'Toyota Camry · Q 12345 — in' }),
      photo('p3', 12, { text: '4 litre' }),
      msg('t4', 20, { text: 'which car?', from: { id: 'b@c.us' }, quote: { id: 'p3', type: 'image', text: '', me: false } }),
    ];
    const pieces = oilPieces(msgs);
    expect(pieces.map((p) => p.msg.id)).toEqual(['p1', 'p3']);
    expect(pieces[0].words).toEqual(['use honda oil']);
    expect(pieces[1].words).toEqual(['4 litre', 'which car?']);
  });
});

describe('v1.80: the wash’s price off the photo', () => {
  it('the words from the photo to the wash’s next one, the replies to it wherever; priced — a number of the wash’s', () => {
    const msgs = [
      photo('w1', 0),
      msg('a', 1, { text: 'فل وش' }),
      photo('mine', 2, { me: true }),
      msg('b', 30, { text: '35' }),
      photo('w2', 40),
      msg('c', 41, { text: 'Price ?', me: true, quote: { id: 'w1', type: 'image', text: '', me: false } }),
      msg('d', 42, { text: '30', quote: { id: 'w1', type: 'image', text: '', me: false } }),
      msg('e', 43, { text: 'بدي' }),
    ];
    const [w1, w2] = washPieces(msgs);
    expect(w1.words).toEqual(['W: فل وش', 'W: 35', 'G: Price ? (a reply to this photo)', 'W: 30 (a reply to this photo)']);
    expect(w1.priced).toBe(true);
    expect(w2.words).toEqual(['W: بدي']);
    expect(w2.priced).toBe(false);
  });

  it('the wash’s price — the purchase; the customer’s — +10 AED before VAT (the owner, 15/12), or the markup set', () => {
    expect(washPrice({ price: 35 })).toEqual({ costFils: 3500, unitPriceFils: 4500 });
    expect(washPrice({ price: 30 }, 5)).toEqual({ costFils: 3000, unitPriceFils: 3500 });
    expect(washPrice({ price: 35 }, 0)).toEqual({ costFils: 3500, unitPriceFils: 3500 });
    expect(washPrice({ price: 160.5 }, -3)).toEqual({ costFils: 16050, unitPriceFils: 16050 });
  });

  it('a wash line of the first v1.80 build (no markup) — the markup now; changed by hand, said to the customer — not', () => {
    const fromPhoto = { kind: 'wash' as const, chat: 'w@g.us', msg: 'm1', at: '2026-12-15T06:24:04.000Z', fils: 2500 };
    const line = { approvalState: 'draft', unitPriceFils: 2500, costPriceFils: 2500, fromPhoto } as OrderItem;
    expect(oldWashFix(line, 10)).toEqual({ unitPriceFils: 3500, unitGrossFils: undefined, fromPhoto: { ...fromPhoto, fils: 3500, cost: 2500 } });
    expect(oldWashFix({ ...line, unitPriceFils: 3000 }, 10)).toBeUndefined();
    expect(oldWashFix({ ...line, approvalState: 'approved' }, 10)).toBeUndefined();
    expect(oldWashFix({ ...line, fromPhoto: { ...fromPhoto, fils: 3500, cost: 2500 } }, 10)).toBeUndefined();
    expect(oldWashFix(line, 0)).toBeUndefined();
  });

  it('the description — what wash; «CAR WASH» says nothing more; the job’s wash line by the settings’ words', () => {
    expect(washDetail({ wash: 'full wash' })).toBe('FULL WASH');
    expect(washDetail({ wash: 'FULL WASH, DIESEL & GREASE' })).toBe('FULL WASH, DIESEL & GREASE');
    expect(washDetail({ wash: 'car wash' })).toBe('');
    const lines = [line({ id: 'washer', titleEn: 'WINDSHIELD WASHER PUMP', kind: 'part' }), line({ id: 'w', titleEn: 'SUV CAR WASH' })];
    expect(washLineOf(lines)?.id).toBe('w');
    expect(washLineOf([lines[0]])).toBeUndefined();
  });
});
