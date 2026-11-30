import { describe, expect, it } from 'vitest';
import { carPlan, companyEvery, dueNow, ownEvery, servicesDone, servicesOfLine, toldOf, type Done } from './regularService';

/* v1.16 — the regular services of a car: which lines they are, when done, how often this car has them, when next. Made-up lines. */

const at = (day: string) => `${day}T08:00:00.000Z`;

describe('v1.16: which lines are a regular service', () => {
  it('the garage’s own ways of writing them', () => {
    expect(servicesOfLine('CHANGE OIL & FILTER (10K KILOMETERS)')).toEqual(['oil']);
    expect(servicesOfLine('Замена масла и фильтра')).toEqual(['oil']);
    expect(servicesOfLine('GEAR OIL 4LTR')).toEqual(['atf']);
    expect(servicesOfLine('S ERTIGA GEAR FILTER (ORIGINAL)')).toEqual(['atf']);
    expect(servicesOfLine('FRONT BRAKE PADS ORIGINAL')).toEqual(['brakes']);
    expect(servicesOfLine('BREAK PAD')).toEqual(['brakes']);
    expect(servicesOfLine('Колодки задние')).toEqual(['brakes']);
    expect(servicesOfLine('BRAKE FLUID 1LTR')).toEqual(['brakeFluid']);
    expect(servicesOfLine('COOLANT 4LTR')).toEqual(['coolant']);
    expect(servicesOfLine('AC SERVICE INCLUDING AC FREON GAS, VACUUM, COMPRESSOR OIL')).toEqual(['ac']);
    expect(servicesOfLine('AC FILTER')).toEqual(['cabin']);
    expect(servicesOfLine('AIR FILTER')).toEqual(['air']);
    expect(servicesOfLine('SPARK PLUG ORIGINAL')).toEqual(['plugs']);
    expect(servicesOfLine('BATTERY (12 MONTHS WARRANTY)')).toEqual(['battery']);
    expect(servicesOfLine('YOKOHAMA TIRE 2026')).toEqual(['tyres']);
    expect(servicesOfLine('WHEEL BALANCING & ALIGNMENT')).toEqual(['align']);
  });

  it('what only sounds like one: a cooler, a seal, a pipe, a puncture, a clamp, a drier, a cleaning', () => {
    for (const t of ['ENGINE OIL COOLER', 'TRANSMISSION OIL COOLER', 'OIL PAN GASKET', 'STEERING OIL 2LTR', 'COOLANT PIPE SMALL', 'COOLANT LEAKAGE FIX', 'TIRE PUNCTURE REPAIRED', 'BATTERY CLAMP', 'BATTERY TERMINAL', 'AC FILTER DRIER', 'CLEAN SPARKPLUG, CLEAN ALL SENSORS', 'AC CONDENSER', 'IGNITION COIL'])
      expect(servicesOfLine(t), t).toEqual([]);
  });
});

describe('v1.16: when done, how often, when next', () => {
  it('a visit and its invoice a few days apart are one service; each service on its own', () => {
    const done = servicesDone([
      { at: at('2026-01-10'), lines: ['CHANGE OIL & FILTER', 'BRAKE PADS'] },
      { at: at('2026-01-14'), km: 81_000, lines: ['OIL CHANGE 10K KM'] },
      { at: at('2026-04-10'), lines: ['CHANGE OIL'] },
    ]);
    expect(done.get('oil')).toEqual([{ at: at('2026-01-10'), km: 81_000 }, { at: at('2026-04-10') }]);
    expect(done.get('brakes')).toEqual([{ at: at('2026-01-10') }]);
  });

  it('its own way: the middle of its gaps, kept between a third of the usual and twice it', () => {
    const oil = (days: string[]): Done[] => days.map((d) => ({ at: at(d) }));
    // every three months (a fleet's van)
    expect(ownEvery('oil', oil(['2026-01-01', '2026-04-01', '2026-07-01', '2026-10-01']))).toBe(91);
    // once only — no way of its own
    expect(ownEvery('oil', oil(['2026-01-01']))).toBeUndefined();
    // a fortnight apart (a mistake, a redo) — not below a third of half a year
    expect(ownEvery('oil', oil(['2026-01-01', '2026-01-25']))).toBe(60);
  });

  it('a company’s way for its cars with no history of their own', () => {
    const a = servicesDone([{ at: at('2026-01-01'), lines: ['CHANGE OIL'] }, { at: at('2026-03-02'), lines: ['CHANGE OIL'] }]);
    const b = servicesDone([{ at: at('2026-02-01'), lines: ['CHANGE OIL'] }, { at: at('2026-04-12'), lines: ['CHANGE OIL'] }]);
    expect(companyEvery([a, b])).toEqual({ oil: 65 });
  });

  it('the plan: soon within the week, due past it; its own way, the company’s, the usual; long forgotten — left out', () => {
    const done = servicesDone([
      { at: at('2026-06-01'), lines: ['CHANGE OIL', 'BATTERY'] },
      { at: at('2026-09-01'), lines: ['CHANGE OIL', 'AC GAS'] },
      { at: at('2022-01-01'), lines: ['SPARK PLUG'] },
    ]);
    const plan = carPlan(done, { now: at('2026-11-28'), company: { ac: 60 } });
    const by = Object.fromEntries(plan.map((d) => [d.key, d]));
    // oil every 92 days (its own): due 2 December — soon
    expect(by.oil).toMatchObject({ every: 92, by: 'car', state: 'soon', daysLeft: 4 });
    // the AC: the company's two months — due 31 October, past it
    expect(by.ac).toMatchObject({ every: 60, by: 'company', state: 'due' });
    // the battery: the usual two years — not yet
    expect(by.battery).toMatchObject({ by: 'usual', state: 'ok' });
    // plugs from almost five years ago, past their day by more than their own two years — left out
    expect(by.plugs).toBeUndefined();
    expect(dueNow(plan).map((d) => d.key)).toEqual(['ac', 'oil']);
  });

  it('by the km when the car’s pace says it comes sooner', () => {
    const done = servicesDone([{ at: at('2026-10-01'), km: 50_000, lines: ['CHANGE OIL'] }]);
    const [oil] = carPlan(done, { now: at('2026-11-20'), perDay: 250 });
    // 10 000 km at 250 a day — forty days
    expect(oil).toMatchObject({ byKm: true, state: 'due' });
    expect(oil.dueAt.slice(0, 10)).toBe('2026-11-10');
  });

  it('told since it was last done — not again; done again — a new turn', () => {
    const d = { key: 'oil' as const, lastAt: at('2026-09-01') };
    expect(toldOf(d, { oil: at('2026-11-25') })).toBe(true);
    expect(toldOf(d, { oil: at('2026-08-25') })).toBe(false);
    expect(toldOf(d, undefined)).toBe(false);
  });
});
