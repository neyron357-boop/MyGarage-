import { describe, expect, it } from 'vitest';
import { LABOUR_WORKS, labourClassOf, listGuess, listPrice, roundLabour, workOfLine } from './labourRates';

/*
 * v1.66: the garage's labour price list — read off its own jobs (10/12/2026), each work by the words of its part line, three
 * kinds of car, pieces, places of the car shared, free parts, big jobs. The figures below are the list's own (net AED).
 */

const one = (title: string, qty = 1) => ({ title, qty });

describe('the labour price list (v1.66)', () => {
  it('knows a work by the words of its part line — English, Russian, a fixing is not the work', () => {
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

  it('every work is priced for the three kinds of car, dearer or the same up the kinds', () => {
    for (const w of LABOUR_WORKS) {
      expect(w.rates).toHaveLength(3);
      if (w.free) expect(w.rates).toEqual([0, 0, 0]);
      else expect(w.rates[0] <= w.rates[1] && w.rates[1] <= w.rates[2]).toBe(true);
    }
    expect(new Set(LABOUR_WORKS.map((w) => w.id)).size).toBe(LABOUR_WORKS.length);
  });

  it('the kind of car: a sedan, an SUV or van, a truck or a premium car', () => {
    expect(labourClassOf({ make: 'Toyota', model: 'Corolla' })).toBe('car');
    expect(labourClassOf({ make: 'Hyundai', model: 'Creta' })).toBe('car');
    expect(labourClassOf({ make: 'Toyota', model: 'Land Cruiser' })).toBe('suv');
    expect(labourClassOf({ type: 'van', make: 'Nissan', model: 'Urvan' })).toBe('suv');
    expect(labourClassOf({ make: 'Mercedes-Benz', model: 'C200' })).toBe('big');
    expect(labourClassOf({ type: 'truck', make: 'Mitsubishi', model: 'Canter' })).toBe('big');
    expect(labourClassOf(undefined)).toBe('car');
  });

  it('two front wheel bearings: the second three quarters of the first — one line × 2 or «LEFT & RIGHT»', () => {
    const two = listPrice([one('FRONT WHEEL BEARING', 2)], 'car');
    expect(two.works).toEqual([{ id: 'wheelBearing', pieces: 2, full: 26_250, fils: 26_250, more: true }]);
    expect(listPrice([one('FRONT WHEEL BEARING LEFT & RIGHT')], 'car').fils).toBe(26_250);
    expect(listPrice([one('FRONT WHEEL BEARING', 2)], 'suv').fils).toBe(35_000);
    expect(listPrice([one('FRONT WHEEL BEARING')], 'car').fils).toBe(15_000);
  });

  it('works of one place of the car share the taking apart: the dearest whole, the next 60 % (discs — the pair)', () => {
    const brakes = listPrice([one('FRONT BRAKE PADS'), one('FRONT BRAKE DISCS', 2)], 'car');
    expect(brakes.works.map((w) => [w.id, w.fils, !!w.shared])).toEqual([
      ['padsFront', 15_000, false],
      ['discs', 6_000, true],
    ]);
    expect(brakes.fils).toBe(21_000);
  });

  it('a big job of several works: past 600 AED each dirham counts 0.6 — never under its dearest work', () => {
    const big = listPrice([one('TIMING BELT'), one('WATER PUMP')], 'car');
    expect(big.bulk).toBe(true);
    // 500 + 300 × 0.6 = 680 → 600 + 80 × 0.6
    expect(big.fils).toBe(64_800);
    const lone = listPrice([one('AC EVAPORATOR')], 'big');
    expect(lone.bulk).toBeUndefined();
    expect(lone.fils).toBe(100_000);
  });

  it('parts fitted with no labour: free alone; a fixing alone is not known (the history prices it)', () => {
    expect(listPrice([one('BATTERY'), one('TYRE 265/65 R17', 4)], 'suv')).toMatchObject({ fils: 0, free: true, works: [] });
    expect(listPrice([one('ENGINE MOUNT BOLT')], 'car')).toMatchObject({ free: false, unknown: ['ENGINE MOUNT BOLT'] });
    expect(listPrice([one('ENGINE MOUNT'), one('ENGINE MOUNT BOLT')], 'car')).toMatchObject({ fils: 10_000, unknown: [] });
    expect(listPrice([one('FRONT BRAKE PADS'), one('SUNROOF MOTOR')], 'car').unknown).toEqual(['SUNROOF MOTOR']);
  });

  it('the owner’s own price over the list’s', () => {
    expect(listPrice([one('FRONT BRAKE PADS')], 'car', { padsFront: [20_000, 25_000, 30_000] }).fils).toBe(20_000);
    expect(listPrice([one('FRONT BRAKE PADS')], 'suv', { padsFront: [20_000, 25_000, 30_000] }).fils).toBe(25_000);
  });

  it('rounded as the garage writes its labour: 10 AED under 150, 50 AED from 150', () => {
    expect([2_600, 14_400, 14_600, 26_250, 27_500, 64_800, 300, 0].map(roundLabour)).toEqual([3_000, 14_000, 15_000, 25_000, 30_000, 65_000, 1_000, 0]);
  });

  it('the labour charge: the list, the history for the parts it does not know, rounded; nothing known — none', () => {
    const list = listPrice([one('FRONT BRAKE PADS'), one('SUNROOF MOTOR')], 'car');
    expect(listGuess(list, 'car', { fils: 10_000, jobs: 3 }, 500, false)).toMatchObject({ fils: 25_000, jobs: 3, basis: 'list', cls: 'car', other: 10_000 });
    expect(listGuess(list, 'car', undefined, 500, false)).toMatchObject({ fils: 15_000, jobs: 0 });
    expect(listGuess(listPrice([one('SUNROOF MOTOR')], 'car'), 'car', { fils: 10_000, jobs: 3 }, 500, false)).toBeUndefined();
    // Prices typed with VAT: the gross rounded so, the net from it.
    const g = listGuess(listPrice([one('FRONT WHEEL BEARING', 2)], 'car'), 'car', undefined, 500, true);
    expect(g).toMatchObject({ gross: 30_000, fils: 28_571 });
  });
});

describe('the labour price list — one part, two kinds; the owner’s price as it is (v1.66)', () => {
  it('an original and its copy side by side are one part to fit; the same name twice — two pieces', () => {
    expect(listPrice([one('ENGINE MOUNT ORIGINAL'), one('ENGINE MOUNT AFTERMARKET')], 'car').works).toEqual([{ id: 'engineMount', pieces: 1, full: 10_000, fils: 10_000 }]);
    expect(listPrice([one('FRONT SHOCK ABSORBER'), one('FRONT SHOCK ABSORBER')], 'car').works[0].pieces).toBe(2);
  });

  it('the owner’s 180 stays 180: only a figure the list put together is rounded', () => {
    const own = { padsFront: [18_000, 22_000, 30_000] as [number, number, number] };
    expect(listGuess(listPrice([one('FRONT BRAKE PADS')], 'car', own), 'car', undefined, 500, false)?.fils).toBe(18_000);
    expect(listGuess(listPrice([one('FRONT BRAKE PADS'), one('ENGINE MOUNT')], 'car'), 'car', undefined, 500, false)?.fils).toBe(25_000);
    // pads + discs (shared): 150 + 60 = 210 → 200
    expect(listGuess(listPrice([one('FRONT BRAKE PADS'), one('FRONT BRAKE DISCS')], 'car'), 'car', undefined, 500, false)?.fils).toBe(20_000);
  });
});
