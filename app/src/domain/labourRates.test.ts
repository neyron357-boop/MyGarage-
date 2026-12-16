import { describe, expect, it } from 'vitest';
import { LABOUR_CLASSES, LABOUR_WORKS, labourClassOf, labourPhrase, labourWork, listGuess, listPrice, ownRow, roundLabour, splitWorks, workOfLine, worksInWords, workToAsk } from './labourRates';

/*
 * v1.66: the garage's labour price list — each work by the words of its part line, pieces, places of the car shared, free parts, big
 * jobs. v1.85: read again off every labour charge of the garage — four kinds of car, what is already taken apart, whole 50s, never
 * under 100. The figures below are the list's own (net AED).
 */

const one = (title: string, qty = 1, paid?: number) => ({ title, qty, paid });
const guess = (parts: { title: string; qty: number }[], cls: 'car' | 'suv' | 'big' | 'premium' = 'car', own?: Record<string, number[]>) => listGuess(listPrice(parts, cls, own), cls, undefined, 500, false);

describe('the labour price list — a work by the words of its line', () => {
  it('English, Russian, a fixing is not the work', () => {
    expect(workOfLine('FRONT BRAKE PADS')?.id).toBe('padsFront');
    expect(workOfLine('REAR BRAKE PADS')?.id).toBe('padsRear');
    expect(workOfLine('задние колодки')?.id).toBe('padsRear');
    expect(workOfLine('передний подшипник')?.id).toBe('wheelBearing');
    expect(workOfLine('FRONT WHEEL BEARING LEFT & RIGHT')?.id).toBe('wheelBearing');
    expect(workOfLine('ENGINE MOUNT')?.id).toBe('engineMount');
    // «ENGINE MOUNT BOLT» goes with the mount — not another mount.
    expect(workOfLine('ENGINE MOUNT BOLT')?.id).toBe('hardware');
    expect(workOfLine('BATTERY 12 MONTHS WARRANTY')?.free).toBe(true);
    expect(workOfLine('SUNROOF MOTOR')).toBeUndefined();
  });

  it('as the garage types them, its spelling too (v1.85)', () => {
    expect(workOfLine('AC COMPRESOR')?.id).toBe('acCompressor');
    expect(workOfLine('COOOLANT 4LTR')?.id).toBe('fluids');
    expect(workOfLine('REAR BEARING')?.id).toBe('wheelBearingRear');
    expect(workOfLine('LOWER ARM BALL JOINT')?.id).toBe('ballJoint');
    expect(workOfLine('LOWER ARM COMPLETE')?.id).toBe('lowerArm');
    expect(workOfLine('GEAR PAN GASKET')?.id).toBe('gearFilter');
    expect(workOfLine('DIFFERENTIAL OIL')?.id).toBe('diffOil');
    expect(workOfLine('CRANKSHAFT SEAL')?.id).toBe('crankSeal');
    expect(workOfLine('BRAKE LIGHT LEFT')?.id).toBe('lamp');
    expect(workOfLine('WHEEL ALINMENT')?.id).toBe('service');
    expect(workOfLine('LIQUI MOLY RADIATOR CLEANER')?.id).toBe('flush');
    expect(workOfLine('LIQUI MOLY 5W30 ENGINE OIL')?.id).toBe('fluids');
  });

  it('one line naming two works is both; left and right is one', () => {
    expect(splitWorks('FRONT WHEEL BEARINGS & SHOCK ABSORBERS')).toEqual(['FRONT WHEEL BEARINGS', 'SHOCK ABSORBERS']);
    expect(splitWorks('A/C COMPRESSOR, CONDENSER')).toEqual(['A/C COMPRESSOR', 'CONDENSER']);
    expect(splitWorks('FRONT SHOCK ABSORBER LEFT & RIGHT')).toEqual(['FRONT SHOCK ABSORBER LEFT & RIGHT']);
    expect(splitWorks('ENGINE AND GEAR MOUNTS')).toEqual(['ENGINE AND GEAR MOUNTS']);
    expect(listPrice([one('RADIATOR + WATER PUMP')], 'car').works.map((w) => w.id).sort()).toEqual(['radiator', 'waterPump']);
  });

  it('every work has a price for the four kinds of car, a sedan never over a truck; each work once; what it takes is a work of the list', () => {
    for (const w of LABOUR_WORKS) {
      expect(w.rates).toHaveLength(LABOUR_CLASSES.length);
      if (w.free) expect(w.rates).toEqual([0, 0, 0, 0]);
      else expect(w.rates.every((r) => r >= 2500 && r % 500 === 0)).toBe(true);
      for (const t of w.takes ?? []) expect([w.id, t, !!labourWork(t)]).toEqual([w.id, t, true]);
      expect(w.takes ?? []).not.toContain(w.id);
    }
    expect(new Set(LABOUR_WORKS.map((w) => w.id)).size).toBe(LABOUR_WORKS.length);
  });

  it('the kind of car: a sedan, an SUV or van, a truck or bus, a premium car', () => {
    expect(labourClassOf({ make: 'Toyota', model: 'Corolla' })).toBe('car');
    expect(labourClassOf({ make: 'Hyundai', model: 'Creta' })).toBe('car');
    expect(labourClassOf({ make: 'Toyota', model: 'Land Cruiser' })).toBe('suv');
    expect(labourClassOf({ make: 'Nissan', model: 'Terra' })).toBe('suv');
    expect(labourClassOf({ type: 'van', make: 'Nissan', model: 'Urvan' })).toBe('suv');
    expect(labourClassOf({ make: 'Mercedes-Benz', model: 'C200' })).toBe('premium');
    expect(labourClassOf({ type: 'suv', make: 'BMW', model: 'X5' })).toBe('premium');
    expect(labourClassOf({ type: 'truck', make: 'Mercedes-Benz', model: 'Atego' })).toBe('big');
    expect(labourClassOf({ type: 'truck', make: 'Mitsubishi', model: 'Canter' })).toBe('big');
    expect(labourClassOf(undefined)).toBe('car');
  });
});

describe('how a job’s labour is put together', () => {
  it('two front wheel bearings: the second three quarters of the first — one line × 2 or «LEFT & RIGHT»', () => {
    const two = listPrice([one('FRONT WHEEL BEARING', 2)], 'car');
    expect(two.works).toEqual([{ id: 'wheelBearing', pieces: 2, full: 21_875, fils: 21_875 }]);
    expect(listPrice([one('FRONT WHEEL BEARING LEFT & RIGHT')], 'car').fils).toBe(21_875);
    expect(listPrice([one('FRONT WHEEL BEARING', 2)], 'suv').fils).toBe(30_625);
    expect(listPrice([one('AXLE BOOT BOTH SIDES')], 'car').works[0].pieces).toBe(2);
    expect(listPrice([one('ENGINE MOUNT COMPLETE')], 'car').fils).toBe(30_000);
  });

  it('works of one place of the car share the taking apart: the dearest whole, the next 60 % (discs — the pair)', () => {
    const brakes = listPrice([one('FRONT BRAKE PADS'), one('FRONT BRAKE DISCS', 2)], 'car');
    expect(brakes.works.map((w) => [w.id, w.fils, !!w.shared])).toEqual([
      ['padsFront', 15_000, false],
      ['discs', 6_000, true],
    ]);
    expect(brakes.fils).toBe(21_000);
  });

  it('what is taken apart already adds next to nothing (v1.85): the fluid with the pads, the hoses and the fan with the radiator, the oil with the clutch', () => {
    const pads = listPrice([one('FRONT BRAKE PADS'), one('BRAKE FLUID')], 'suv');
    expect(pads.works.map((w) => [w.id, w.fils, !!w.taken])).toEqual([
      ['padsFront', 20_000, false],
      ['brakeFluid', 1_125, true],
    ]);
    expect(guess([one('FRONT BRAKE PADS'), one('BRAKE FLUID')], 'suv')?.fils).toBe(20_000);
    expect(guess([one('RADIATOR'), one('RADIATOR HOSE'), one('COOLANT 4LTR')], 'car')?.fils).toBe(25_000);
    expect(guess([one('CLUTCH FULL SET'), one('GEAR OIL 4LTR')], 'suv')?.fils).toBe(60_000);
    // The belt alone is a work of its own.
    expect(guess([one('ENGINE BELT')], 'suv')?.fils).toBe(15_000);
    // A cheap work does not take a much dearer one with it: the plugs (150) and a timing belt — each its own.
    expect(listPrice([one('SPARK PLUG', 4), one('TIMING BELT')], 'car').works.some((w) => w.taken)).toBe(false);
  });

  it('works of another place of the car — 80 % (v1.85)', () => {
    const two = listPrice([one('FRONT BRAKE PADS'), one('ENGINE MOUNT')], 'car');
    expect(two.works.map((w) => [w.id, w.fils, !!w.apart])).toEqual([
      ['padsFront', 15_000, false],
      ['engineMount', 8_000, true],
    ]);
  });

  it('spark plugs — the set; a V6 or a V8 a third more; the coils with them nearly free', () => {
    expect(guess([one('SPARK PLUG', 4)])?.fils).toBe(15_000);
    expect(guess([one('SPARK PLUG', 6)])?.fils).toBe(20_000);
    expect(guess([one('SPARK PLUG', 4), one('IGNITION COIL', 4)])?.fils).toBe(15_000);
  });

  it('a big job of several works: past 500 AED each dirham counts 0.6 — never under its dearest work', () => {
    const big = listPrice([one('TIMING BELT'), one('FRONT SHOCK ABSORBER', 2)], 'car');
    expect(big.bulk).toBe(true);
    // 550 + 175 × 0.8 = 690 → 500 + 190 × 0.6
    expect(big.fils).toBe(61_400);
    const lone = listPrice([one('AC EVAPORATOR')], 'premium');
    expect(lone.bulk).toBeUndefined();
    expect(lone.fils).toBe(130_000);
    expect(listPrice([one('AC EVAPORATOR')], 'big').fils).toBe(65_000);
  });

  it('parts fitted with no labour: free alone — a battery, tyres, a bulb, a cabin filter; a fixing alone is not known', () => {
    expect(listPrice([one('BATTERY'), one('TYRE 265/65 R17', 4)], 'suv')).toMatchObject({ fils: 0, free: true, works: [] });
    expect(listPrice([one('HEAD LIGHT BULB'), one('AC FILTER')], 'car')).toMatchObject({ fils: 0, free: true });
    expect(listPrice([one('ENGINE MOUNT BOLT')], 'car')).toMatchObject({ free: false, unknown: ['ENGINE MOUNT BOLT'] });
    expect(listPrice([one('ENGINE MOUNT'), one('ENGINE MOUNT BOLT')], 'car')).toMatchObject({ fils: 10_000, unknown: [] });
    expect(listPrice([one('FRONT BRAKE PADS'), one('SUNROOF MOTOR')], 'car').unknown).toEqual(['SUNROOF MOTOR']);
  });

  it('a flush: a bottle of cleaner — its work is in the labour; paid as work — its own', () => {
    expect(listPrice([one('LIQUI MOLY RADIATOR CLEANER', 1, 4_500)], 'car').fils).toBe(10_000);
    expect(listPrice([one('RADIATOR FLUSHING', 1, 15_000)], 'car').works).toEqual([]);
  });

  it('an original and its copy side by side are one part to fit; the same name twice — two pieces', () => {
    expect(listPrice([one('ENGINE MOUNT ORIGINAL'), one('ENGINE MOUNT AFTERMARKET')], 'car').works).toEqual([{ id: 'engineMount', pieces: 1, full: 10_000, fils: 10_000 }]);
    expect(listPrice([one('FRONT SHOCK ABSORBER'), one('FRONT SHOCK ABSORBER')], 'car').works[0].pieces).toBe(2);
  });
});

describe('the labour charge', () => {
  it('in the garage’s whole figures: 50s, never under 100', () => {
    expect([2_600, 12_400, 12_500, 17_500, 26_250, 27_500, 64_800, 0].map((f) => roundLabour(f))).toEqual([10_000, 10_000, 15_000, 20_000, 25_000, 30_000, 65_000, 0]);
    expect(guess([one('STABILIZER LINK')])?.fils).toBe(10_000);
  });

  it('the owner’s own price: over the list’s, as he put it — his 180 stays 180, his 60 is not made 100; three prices kept before v1.85', () => {
    const own = { padsFront: [18_000, 22_000, 30_000, 35_000], linkRod: [6_000, 6_000, 8_000] };
    expect(guess([one('FRONT BRAKE PADS')], 'car', own)?.fils).toBe(18_000);
    expect(guess([one('FRONT BRAKE PADS')], 'premium', own)?.fils).toBe(35_000);
    expect(guess([one('STABILIZER LINK')], 'car', own)?.fils).toBe(6_000);
    expect(guess([one('STABILIZER LINK')], 'premium', own)?.fils).toBe(8_000);
    expect(ownRow([1, 2, 3])).toEqual([1, 2, 3, 3]);
    expect(ownRow([1, 2])).toBeUndefined();
  });

  it('what the newest jobs say — over the list’s, under the owner’s', () => {
    const learnt = { 'padsFront|suv': { fils: 15_000, jobs: ['601', '604'] } };
    expect(listPrice([one('FRONT BRAKE PADS')], 'suv', undefined, learnt).fils).toBe(15_000);
    expect(listPrice([one('FRONT BRAKE PADS')], 'car', undefined, learnt).fils).toBe(15_000);
    expect(listPrice([one('FRONT BRAKE PADS')], 'suv', { padsFront: [20_000, 25_000, 30_000, 30_000] }, learnt).fils).toBe(25_000);
  });

  it('the parts it does not know: the history’s or the AI’s word beside the list’s; nothing known — none, or the AI’s alone', () => {
    const list = listPrice([one('FRONT BRAKE PADS'), one('SUNROOF MOTOR')], 'car');
    // 150 + 120 × 0.8
    expect(listGuess(list, 'car', { fils: 12_000, jobs: 3 }, 500, false)).toMatchObject({ fils: 25_000, jobs: 3, basis: 'list', cls: 'car', other: 9_600 });
    expect(listGuess(list, 'car', undefined, 500, false)).toMatchObject({ fils: 15_000, jobs: 0 });
    const alone = listPrice([one('SUNROOF MOTOR')], 'car');
    expect(listGuess(alone, 'car', { fils: 12_000, jobs: 3 }, 500, false)).toBeUndefined();
    expect(listGuess(alone, 'car', { fils: 17_500, jobs: 0, ai: true }, 500, false)).toMatchObject({ fils: 20_000, ai: true, works: [], other: 17_500 });
    expect(listGuess(alone, 'car', { fils: 0, jobs: 0, ai: true }, 500, false)).toBeUndefined();
    // Prices typed with VAT: the gross rounded so, the net from it.
    expect(listGuess(listPrice([one('FRONT WHEEL BEARING', 2)], 'car'), 'car', undefined, 500, true)).toMatchObject({ gross: 25_000, fils: 23_810 });
  });
});

describe('a labour line’s own words (v1.85)', () => {
  it('the works they name', () => {
    expect(labourPhrase('LABOUR CHARGES FOR REPLACEMENT SPARK PLUGS AND IGNITION COILS')).toBe('SPARK PLUGS AND IGNITION COILS');
    expect(worksInWords('LABOUR CHARGES FOR REPLACEMENT SPARK PLUGS AND IGNITION COILS').map((p) => workOfLine(p.title)?.id)).toEqual(['plugs', 'coil']);
    expect(worksInWords('LABOUR CHARGE FOR WIPER MOTOR FIX').map((p) => workOfLine(p.title)?.id)).toEqual(['wiperMotor']);
    expect(worksInWords('LABOUR CHARGE (DOOR HANDLE REPAIR)').map((p) => workOfLine(p.title)?.id)).toEqual(['door']);
    expect(worksInWords('LABOUR CHARGES')).toEqual([]);
    // its wiring, an adjustment — not the part's price
    expect(worksInWords('LABOUR CHARGES FOR AC FAN MOTOR WIRING')).toEqual([]);
  });

  it('what to ask about when the list knows nothing in them — not a service with a price of its own', () => {
    expect(workToAsk('LABOUR CHARGE FOR BRAKE ADJUST AND CLEAN')).toBe('BRAKE ADJUST AND CLEAN');
    expect(workToAsk('LABOUR CHARGE FOR OIL CHANGE AND FILTER')).toBe('');
    expect(workToAsk('LABOUR CHARGES')).toBe('');
  });
});
