import { describe, expect, it } from 'vitest';
import { vinCheckDigit } from './vin';
import { bookingOf, goesOn, looksLikeRequest, plateOf, requestPlan, saysWhen } from './waRequest';

// A made-up VIN of a Nissan built in the USA, its check digit put right.
const raw = '1N4AL3AP0FN000123';
const VIN = raw.slice(0, 8) + vinCheckDigit(raw) + raw.slice(9);

describe('a WhatsApp request (v0.90, #69)', () => {
  it('worth asking the AI only when a car is named and something is asked of it', () => {
    const models = new Set(['altima', 'patrol']);
    expect(looksLikeRequest(['I want to change engine mounting.', 'Nissan Altima 2015', 'Original or duplicate?'], models)).toBe(true);
    expect(looksLikeRequest(['my patrol makes noise, how much to check?'], models)).toBe(true);
    expect(looksLikeRequest([`VIN ${VIN}`, 'front brake pads'], models)).toBe(true);
    expect(looksLikeRequest(['Okay', 'Thank you'], models)).toBe(false);
    expect(looksLikeRequest(['How much for the engine mount?'], models)).toBe(false);
    expect(looksLikeRequest(['Nissan'], models)).toBe(false);
    // Audit 27/11: in Arabic too — a car named and something asked.
    expect(looksLikeRequest(['ابغى تغيير فحمات الفرامل كامري 2018'], models)).toBe(true);
    expect(looksLikeRequest(['كم سعر بطارية باترول'], models)).toBe(true);
    expect(looksLikeRequest(['شكرا'], models)).toBe(false);
  });

  it('v1.03: a piece that goes on with a request — work asked, no car of its own; a car of its own is a request of its own', () => {
    const models = new Set(['altima', 'patrol']);
    expect(goesOn(['Also change the front brake pads'], models)).toBe(true);
    expect(goesOn(['and the engine mount'], models)).toBe(true);
    expect(goesOn(['front brake pads too'], models)).toBe(true);
    expect(goesOn(['Okay', 'Thank you'], models)).toBe(false);
    expect(goesOn(['thanks bro'], models)).toBe(false);
    expect(goesOn(['Patrol DXB A 77777 needs AC service'], models)).toBe(false);
    expect(goesOn([''], models)).toBe(false);
  });

  it('the plate only whole', () => {
    expect(plateOf({ emirate: 'Dubai', code: 'v', number: '12345' })).toEqual({ emirate: 'DXB', code: 'V', number: '12345' });
    expect(plateOf({ emirate: 'SHJ', code: '3', number: '4567' })).toEqual({ emirate: 'SHJ', code: '3', number: '4567' });
    expect(plateOf({ emirate: '', code: 'V', number: '12345' })).toBeUndefined();
    expect(plateOf({ emirate: 'DXB', code: '', number: '12345' })).toBeUndefined();
    expect(plateOf({ emirate: 'DXB', code: 'V', number: '1234567' })).toBeUndefined();
    expect(plateOf(undefined)).toBeUndefined();
  });

  it('what is taken: original and duplicate — two lines and two options; the VIN only with its check digit', () => {
    const plan = requestPlan({
      isRequest: true,
      car: { make: 'Nissan', model: 'Altima', year: 2015, plate: { emirate: 'DXB', code: 'V', number: '12345' }, vin: VIN },
      items: [
        { name: 'engine mount full set', kind: 'part', both: true },
        { name: 'Wheel alignment', kind: 'work' },
      ],
      owner: 'Sam',
      confidence: 0.9,
    })!;
    expect(plan.lines).toEqual([
      { titleEn: 'ENGINE MOUNT FULL SET ORIGINAL', kind: 'part', side: 'original' },
      { titleEn: 'ENGINE MOUNT FULL SET AFTERMARKET', kind: 'part', side: 'copy' },
      { titleEn: 'WHEEL ALIGNMENT', kind: 'labor' },
    ]);
    expect([plan.make, plan.model, plan.year, plan.vin, plan.options, plan.owner]).toEqual(['Nissan', 'Altima', 2015, VIN, true, 'Sam']);
    const wrong = VIN.slice(0, 16) + (VIN[16] === '1' ? '2' : '1');
    expect(requestPlan({ isRequest: true, car: { make: 'Nissan', model: 'Altima', vin: wrong }, items: [{ name: 'radiator', kind: 'part' }], confidence: 0.9 })!.vin).toBeUndefined();
    // Of another make — not this car's VIN.
    expect(requestPlan({ isRequest: true, car: { make: 'Toyota', model: 'Corolla', vin: VIN }, items: [{ name: 'radiator', kind: 'part' }], confidence: 0.9 })!.vin).toBeUndefined();
  });

  it('not a request, not sure, nothing asked, a make that is no maker — nothing or no car', () => {
    expect(requestPlan({ isRequest: false, items: [{ name: 'x', kind: 'part' }], confidence: 0.9 })).toBeUndefined();
    expect(requestPlan({ isRequest: true, items: [{ name: 'radiator', kind: 'part' }], confidence: 0.4 })).toBeUndefined();
    expect(requestPlan({ isRequest: true, items: [], confidence: 0.9 })).toBeUndefined();
    const odd = requestPlan({ isRequest: true, car: { make: 'Engine', model: 'Mount', year: 1890 }, items: [{ name: 'radiator', kind: 'part' }], confidence: 0.9 })!;
    expect([odd.make, odd.model, odd.year, odd.options]).toEqual(['', '', undefined, false]);
  });
});

describe('a booking said in WhatsApp (v1.30, the owner’s note #34)', () => {
  // Wednesday 02/12/2026 14:15 in Dubai
  const sent = new Date('2026-12-02T10:15:00Z');
  const ask = (when: { date?: string; time?: string }, items = [{ name: 'Oil service', kind: 'work' as const }]) => ({
    isRequest: true,
    car: { make: 'Toyota', model: 'Camry', plate: { emirate: 'DXB', code: 'K', number: '55555' } },
    items,
    when,
    confidence: 0.9,
  });

  it('the words speak of a day or a time — in English, Russian, Arabic', () => {
    for (const t of ['Camry tomorrow 10am', 'can I bring it at 5pm?', 'on Monday', 'today at 4', 'booking for 5/12', 'приедет завтра', 'в пятницу утром', 'буду в 10', 'بكرة الساعة ١٠', 'موعد يوم الخميس'])
      expect(saysWhen([t]), t).toBe(true);
    for (const t of ['change the front brake pads', 'how much for the engine mount', 'внутренний пыльник', 'ok thanks', 'Camry 2019 2.5'])
      expect(saysWhen([t]), t).toBe(false);
  });

  it('the moment: the AI’s day and time in Dubai; no time — 09:00 (today: the next full hour); the past and far ahead — none', () => {
    expect(bookingOf({ date: '2026-12-03', time: '10:00' }, sent)).toBe('2026-12-03T06:00:00.000Z');
    expect(bookingOf({ date: '2026-12-03', time: '' }, sent)).toBe('2026-12-03T05:00:00.000Z');
    expect(bookingOf({ date: '2026-12-02', time: '' }, sent)).toBe('2026-12-02T11:00:00.000Z');
    expect(bookingOf({ date: '2026-12-02', time: '17:30' }, sent)).toBe('2026-12-02T13:30:00.000Z');
    expect(bookingOf({ date: '2026-12-02', time: '09:00' }, sent)).toBeUndefined();
    expect(bookingOf({ date: '2026-12-01', time: '10:00' }, sent)).toBeUndefined();
    expect(bookingOf({ date: '2027-03-01', time: '10:00' }, sent)).toBeUndefined();
    expect(bookingOf({ date: '2026-02-30', time: '10:00' }, sent)).toBeUndefined();
    expect(bookingOf({ date: '', time: '10:00' }, sent)).toBeUndefined();
    expect(bookingOf(undefined, sent)).toBeUndefined();
  });

  it('taken only when the words say when; a booking needs no lines; a piece with a day goes on with the request', () => {
    const p = requestPlan(ask({ date: '2026-12-03', time: '10:00' }), sent, ['Camry DXB K 55555 tomorrow 10am for oil service'])!;
    expect(p.bookedFor).toBe('2026-12-03T06:00:00.000Z');
    // The AI’s day with no day in the words — not taken.
    expect(requestPlan(ask({ date: '2026-12-03', time: '10:00' }), sent, ['Camry DXB K 55555 oil service'])!.bookedFor).toBeUndefined();
    // No texts given (an old caller) — none.
    expect(requestPlan(ask({ date: '2026-12-03', time: '10:00' }), sent)!.bookedFor).toBeUndefined();
    // Only the booking: no work named.
    const only = requestPlan(ask({ date: '2026-12-04', time: '' }, []), sent, ['Camry K 55555 comes on Friday'])!;
    expect([only.bookedFor, only.lines]).toEqual(['2026-12-04T05:00:00.000Z', []]);
    expect(requestPlan(ask({ date: '', time: '' }, []), sent, ['Camry K 55555 comes on Friday'])).toBeUndefined();
    expect(goesOn(['tomorrow at 10am'], new Set())).toBe(true);
  });
});
