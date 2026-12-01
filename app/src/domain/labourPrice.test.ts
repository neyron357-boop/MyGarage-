import { describe, expect, it } from 'vitest';
import { labourGuess, type LabourJob } from './labourPrice';

const job = (p: Partial<LabourJob> & Pick<LabourJob, 'parts' | 'net'>): LabourJob => ({
  orderId: Math.random().toString(36).slice(2),
  vehicleId: 'v-other',
  customerId: 'c-other',
  make: 'Toyota',
  model: 'Corolla',
  at: '2026-10-01',
  ...p,
});
const ctx = { orderId: 'now', vehicleId: 'v1', customerId: 'c1', make: 'Nissan', model: 'Altima' };

describe('labourGuess (v0.90, #70: the labour charge priced by the history)', () => {
  it('the same work before: its labour, from the nearest job, the newest of the circle', () => {
    const past = [
      job({ parts: ['ENGINE MOUNT FULL SET AFTERMARKET'], net: 30_000, gross: 31_500, at: '2026-09-01' }),
      job({ parts: ['ENGINE MOUNT ORIGINAL'], net: 40_000, at: '2026-11-01' }),
      job({ parts: ['Engine mounting'], net: 33_333, make: 'Nissan', model: 'Altima', at: '2026-05-01' }),
    ];
    // «Engine mounting» on the same model is nearer than the newer ones on other cars.
    expect(labourGuess(['ENGINE MOUNT FULL SET ORIGINAL'], past, ctx, 500, true)).toMatchObject({ fils: 33_333, basis: 'same', jobs: 3 });
    // Without it — the newest of «any».
    expect(labourGuess(['ENGINE MOUNT FULL SET ORIGINAL'], past.slice(0, 2), ctx, 500, true)).toEqual({ fils: 40_000, jobs: 2, basis: 'same' });
    // The price as it was typed: with its VAT.
    expect(labourGuess(['ENGINE MOUNT'], [past[0]], ctx, 500, true)).toEqual({ fils: 30_000, gross: 31_500, jobs: 1, basis: 'same' });
  });

  it('else each part’s labour: its share of the jobs it was in, rounded up to 5 AED as typed', () => {
    const past = [
      job({ parts: ['FRONT BRAKE PADS'], net: 10_000 }),
      job({ parts: ['FRONT BRAKE PADS'], net: 12_000 }),
      job({ parts: ['FRONT BRAKE PADS'], net: 50_000 }),
      job({ parts: ['RADIATOR', 'RADIATOR HOSE'], net: 40_000 }),
    ];
    // Pads: the middle of 100 · 120 · 500 → 120; radiator: 400 shared with the hose by weight → 200. 320 net → 336 with VAT →
    // up to 340 (v1.22: rounded up, not to the nearest).
    const g = labourGuess(['Front brake pads', 'RADIATOR'], past, ctx, 500, true)!;
    expect(g).toMatchObject({ gross: 34_000, basis: 'parts', jobs: 4 });
    expect(g.fils).toBe(32_381);
    // Typed without VAT: the net, rounded.
    expect(labourGuess(['Front brake pads', 'RADIATOR'], past, ctx, 500, false)).toEqual({ fils: 32_000, jobs: 4, basis: 'parts' });
  });

  it('a part never charged for — the garage’s usual one-part labour, only beside one it knows; nothing known — no price', () => {
    const past = [job({ parts: ['ALTERNATOR'], net: 20_000 }), job({ parts: ['STARTER'], net: 30_000 })];
    // Alternator 200, the water pump — the usual one-part job (the higher middle of 200 · 300) — 300 (v1.22; was 250).
    expect(labourGuess(['ALTERNATOR', 'WATER PUMP'], past, ctx, 500, false)).toEqual({ fils: 50_000, jobs: 1, basis: 'parts' });
    expect(labourGuess(['WATER PUMP'], past, ctx, 500, false)).toBeUndefined();
    expect(labourGuess([], past, ctx, 500, false)).toBeUndefined();
    expect(labourGuess(['ALTERNATOR'], [], ctx, 500, false)).toBeUndefined();
  });

  it('this job, and jobs without a labour charge or parts, are not its history', () => {
    const past = [job({ orderId: 'now', parts: ['ALTERNATOR'], net: 99_000 }), job({ parts: ['ALTERNATOR'], net: 0 }), job({ parts: [], net: 5_000 })];
    expect(labourGuess(['ALTERNATOR'], past, ctx, 500, false)).toBeUndefined();
  });

  it('front and rear are two parts', () => {
    const past = [job({ parts: ['REAR BRAKE PADS'], net: 9_000 })];
    expect(labourGuess(['FRONT BRAKE PADS'], past, ctx, 500, false)).toBeUndefined();
  });
});

describe('labourGuess — an original and its copy (v0.90, #72)', () => {
  it('are one part: the same work as one engine mount before', () => {
    const past = [job({ parts: ['ENGINE MOUNT'], net: 30_000, gross: 31_500 })];
    expect(labourGuess(['ENGINE MOUNT ORIGINAL', 'ENGINE MOUNT AFTERMARKET'], past, ctx, 500, true)).toEqual({ fils: 30_000, gross: 31_500, jobs: 1, basis: 'same' });
  });
});

describe('labourGuess — not low (v1.22, the owner: «часто замечаю, вставляет низкую цену»)', () => {
  it('oil, filters, coolant, a bare gasket take little of an earlier job’s labour: the part the work was for keeps it', () => {
    const past = [job({ parts: ['OIL COOLER', 'GASKET', 'COOLANT'], net: 40_000 })];
    // Was 400 / 3 → 135. Now the cooler’s weight against two light ones: 400 × 1 / 1.5 → 267 → 270.
    expect(labourGuess(['OIL COOLER'], past, ctx, 500, false)).toMatchObject({ fils: 27_000, basis: 'parts' });
  });

  it('a part’s share by what it cost alone; a service job does not make a brake disc cheap', () => {
    const past = [
      job({ parts: ['FRONT BRAKE PADS'], net: 15_000 }),
      job({ parts: ['FRONT BRAKE PADS'], net: 16_000 }),
      job({ parts: ['FRONT BRAKE DISC', 'OIL FILTER', 'ENGINE OIL', 'AIR FILTER'], net: 20_000 }),
    ];
    // Was 155 + 200 / 4 = 205. Now pads 160 + the disc’s share 200 × 160 / 280 = 114 → 274 → 275.
    expect(labourGuess(['FRONT BRAKE PADS', 'FRONT BRAKE DISC'], past, ctx, 500, false)).toEqual({ fils: 27_500, jobs: 3, basis: 'parts' });
  });

  it('the same work: a cheap newest job is not the price — the higher of it and the middle', () => {
    const past = [
      job({ parts: ['ALTERNATOR'], net: 30_000, at: '2026-08-01' }),
      job({ parts: ['ALTERNATOR'], net: 32_000, at: '2026-09-01' }),
      job({ parts: ['ALTERNATOR'], net: 15_000, gross: 15_750, at: '2026-11-01' }),
    ];
    expect(labourGuess(['ALTERNATOR'], past, ctx, 500, true)).toEqual({ fils: 30_000, jobs: 3, basis: 'same' });
    // A newer price that is higher — that one (prices go up).
    expect(labourGuess(['ALTERNATOR'], [...past.slice(0, 2), job({ parts: ['ALTERNATOR'], net: 40_000, at: '2026-11-20' })], ctx, 500, true)).toMatchObject({ fils: 40_000 });
    // Three years ago is not the price now: the last 18 months first.
    const old = [job({ parts: ['ALTERNATOR'], net: 50_000, at: '2023-01-01' }), job({ parts: ['ALTERNATOR'], net: 50_000, at: '2023-02-01' }), job({ parts: ['ALTERNATOR'], net: 35_000, at: '2026-10-01' })];
    expect(labourGuess(['ALTERNATOR'], old, ctx, 500, false)).toMatchObject({ fils: 35_000 });
  });

  it('more parts are not cheaper than fewer of them; not dearer than the same and more', () => {
    const fewer = [job({ parts: ['STARTER'], net: 30_000 }), job({ parts: ['STARTER', 'BATTERY TERMINAL', 'FUSE', 'BOLT', 'CLIP'], net: 20_000 })];
    // The terminal’s share of the cheap job is small; the starter alone cost 300 — the two are not under it.
    expect(labourGuess(['STARTER', 'BATTERY TERMINAL'], fewer, ctx, 500, false)!.fils).toBeGreaterThanOrEqual(30_000);
    const more = [
      job({ parts: ['FRONT BRAKE PADS'], net: 15_000 }),
      job({ parts: ['FRONT BRAKE DISC'], net: 15_000 }),
      job({ parts: ['BRAKE CALIPER'], net: 20_000 }),
      job({ parts: ['FRONT BRAKE PADS', 'FRONT BRAKE DISC', 'BRAKE CALIPER', 'BRAKE HOSE'], net: 38_000 }),
    ];
    // 150 + 150 + 200 = 500 alone, but the same and a hose cost 380.
    expect(labourGuess(['FRONT BRAKE PADS', 'FRONT BRAKE DISC', 'BRAKE CALIPER'], more, ctx, 500, false)).toMatchObject({ fils: 38_000, basis: 'parts' });
  });

  it('by parts, not under the lower quarter of the garage’s labour charges — unless the job is of small things only', () => {
    const past = [
      ['STARTER', 30_000],
      ['ALTERNATOR', 32_000],
      ['RADIATOR', 25_000],
      ['WATER PUMP', 28_000],
      ['RADIATOR FAN', 22_000],
      ['AC COMPRESSOR', 40_000],
      ['CONDENSER', 26_000],
      ['HEADLIGHT BULB', 5_000],
    ].map(([p, net]) => job({ parts: [p as string], net: net as number }));
    // A bulb and a horn: 50 + the usual 280 — over the floor anyway.
    expect(labourGuess(['HEADLIGHT BULB', 'HORN'], past, ctx, 500, false)).toMatchObject({ fils: 33_000 });
    // A bulb and a fuse: small things — 50 + 70, no floor.
    expect(labourGuess(['HEADLIGHT BULB', 'FUSE'], past, ctx, 500, false)).toMatchObject({ fils: 12_000 });
    // A horn whose only job was a cheap one with a bulb (its share 51): not under the garage's lower quarter, 220.
    const cheap = [...past, job({ parts: ['HEADLIGHT BULB', 'HORN'], net: 6_000 })];
    expect(labourGuess(['HORN'], cheap, ctx, 500, false)!.fils).toBeGreaterThanOrEqual(22_000);
  });
});
