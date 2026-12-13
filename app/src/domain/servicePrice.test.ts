import { describe, expect, it } from 'vitest';
import type { HistJob, HistLine, PriceContext } from './linePrices';
import { isService, serviceKey, servicePatch, servicePriceFor, servicePrices, STALE_DAYS } from './servicePrice';

/*
 * v1.73 — the owner: «Верни автовставку цены только для сервисов»; «автоставка исходя из типа автомобиля и клиента»; «если неделю
 * назад меняли точно для такого же авто масла за 180, то сегодня на такой автомобиль такая же цена». Every name made up.
 */
const TODAY = '2026-12-13';
const daysAgo = (n: number) => new Date(Date.parse(`${TODAY}T08:00:00.000Z`) - n * 86_400_000).toISOString();
const line = (orderId: string, titleEn: string, aed: number, ago: number, over: Partial<HistLine> = {}): HistLine => ({ orderId, kind: 'labor', titleEn, unitPriceFils: aed * 100, approvalState: 'approved', createdAt: daysAgo(ago), ...over });

const jobs = new Map<string, HistJob>([
  ['mine', { vehicleId: 'v-camry', customerId: 'c-ahmed', make: 'Toyota', model: 'Camry' }],
  ['fleet', { vehicleId: 'v-camry2', customerId: 'c-ahmed', make: 'Toyota', model: 'Camry' }],
  ['other', { vehicleId: 'v-camry3', customerId: 'c-omar', make: 'Toyota', model: 'Camry' }],
  ['ahmedCorolla', { vehicleId: 'v-corolla', customerId: 'c-ahmed', make: 'Toyota', model: 'Corolla' }],
  ['sunny', { vehicleId: 'v-sunny', customerId: 'c-omar', make: 'Nissan', model: 'Sunny' }],
  ['patrol', { vehicleId: 'v-patrol', customerId: 'c-ahmed', make: 'Nissan', model: 'Patrol' }],
  ['lc', { vehicleId: 'v-lc', customerId: 'c-omar', make: 'Toyota', model: 'Land Cruiser' }],
  ['nothing', { vehicleId: 'v-x', customerId: 'c-omar' }],
  ['now', { vehicleId: 'v-camry', customerId: 'c-ahmed', make: 'Toyota', model: 'Camry' }],
]);
/** A Camry of Ahmed's on the job now. */
const camry: PriceContext = { lang: 'en', orderId: 'now', vehicleId: 'v-camry', customerId: 'c-ahmed', make: 'Toyota', model: 'Camry' };
/** A Camry of someone new. */
const newCamry: PriceContext = { lang: 'en', orderId: 'x', vehicleId: 'v-new', customerId: 'c-new', make: 'TOYOTA', model: 'camry' };
const priceOf = (lines: HistLine[], ctx: PriceContext, title = 'ENGINE OIL CHANGE') => servicePriceFor(servicePrices(lines, jobs, ctx, TODAY), title);

describe('a service’s own price by the nearest car (v1.73)', () => {
  it('the owner’s example: a week ago the same car (another customer’s Camry) — 180; today a new Camry — 180', () => {
    const p = priceOf([line('other', 'ENGINE OIL CHANGE', 180, 7)], newCamry);
    expect(p).toMatchObject({ fils: 18000, from: 'model', car: 'Camry', orderId: 'other', at: daysAgo(7).slice(0, 10) });
  });

  it('nearest first: this car → the customer’s same model → the same model → the customer’s same kind → the same kind', () => {
    const all = [
      line('sunny', 'ENGINE OIL CHANGE', 150, 1),
      line('ahmedCorolla', 'ENGINE OIL CHANGE', 160, 2),
      line('other', 'ENGINE OIL CHANGE', 170, 3),
      line('fleet', 'ENGINE OIL CHANGE', 175, 4),
      line('mine', 'ENGINE OIL CHANGE', 165, 300),
    ];
    expect(priceOf(all, camry)).toMatchObject({ fils: 16500, from: 'car' });
    expect(priceOf(all.slice(0, 4), camry)).toMatchObject({ fils: 17500, from: 'fleet', car: 'Camry' });
    expect(priceOf(all.slice(0, 3), camry)).toMatchObject({ fils: 17000, from: 'model' });
    expect(priceOf(all.slice(0, 2), camry)).toMatchObject({ fils: 16000, from: 'customer', car: 'Corolla' });
    expect(priceOf(all.slice(0, 1), camry)).toMatchObject({ fils: 15000, from: 'kind', car: 'Sunny' });
  });

  it('another kind of car is no measure: an SUV’s wash, the customer’s own Patrol — nothing for a Camry', () => {
    const lines = [line('patrol', 'CAR WASH', 60, 2), line('lc', 'CAR WASH', 50, 1)];
    expect(priceOf(lines, camry, 'CAR WASH')).toBeUndefined();
    // …and an SUV takes the SUV's: Ahmed's Patrol (same customer, same kind) before anyone's Land Cruiser.
    const patrol: PriceContext = { lang: 'en', vehicleId: 'v-new-suv', customerId: 'c-ahmed', make: 'Mitsubishi', model: 'Pajero' };
    expect(priceOf(lines, patrol, 'CAR WASH')).toMatchObject({ fils: 6000, from: 'customer' });
    // The body set by hand on the card says the kind (a model the app does not know).
    const unknown: PriceContext = { lang: 'en', vehicleId: 'v-q', customerId: 'c-new', make: 'Geely', model: 'Okavango', type: 'suv' };
    expect(priceOf(lines, unknown, 'CAR WASH')).toMatchObject({ fils: 5000, from: 'kind', car: 'Land Cruiser' });
  });

  it('in a circle — the newest, whatever order the lines come in', () => {
    const p = priceOf([line('other', 'ENGINE OIL CHANGE', 150, 40), line('other', 'ENGINE OIL CHANGE', 180, 7), line('other', 'ENGINE OIL CHANGE', 160, 20)], newCamry);
    expect(p?.fils).toBe(18000);
  });

  it('only services: a part and the labour charge — no price; declined, cancelled, unpriced, this very job, too old — none', () => {
    const lines = [
      line('other', 'ENGINE OIL', 120, 1, { kind: 'part' }),
      line('other', 'LABOUR CHARGES', 200, 1),
      line('other', 'LABOR CHARGE: OIL FILTER', 90, 1),
      line('other', 'WHEEL ALIGNMENT', 120, 1, { approvalState: 'declined' }),
      line('other', 'AC GAS REFILL', 150, 1, { approvalState: 'cancelled' }),
      line('other', 'TYRE ROTATION', 0, 1),
      line('now', 'CAR WASH', 30, 1),
      line('other', 'ENGINE FLUSH', 90, STALE_DAYS + 1),
    ];
    const got = servicePrices(lines, jobs, camry, TODAY);
    expect([...got.keys()]).toEqual([]);
    // A draft priced by the manager is a price (his own word); the day limit itself still counts.
    expect(servicePrices([line('other', 'ENGINE FLUSH', 90, STALE_DAYS, { approvalState: 'draft' })], jobs, camry, TODAY).size).toBe(1);
  });

  it('a car of nothing known — only its own history; a history job of nothing known — never a kind', () => {
    const bare: PriceContext = { lang: 'en', vehicleId: 'v-x', customerId: 'c-omar' };
    expect(priceOf([line('other', 'ENGINE OIL CHANGE', 180, 1), line('sunny', 'ENGINE OIL CHANGE', 150, 1)], bare)).toBeUndefined();
    expect(priceOf([line('nothing', 'ENGINE OIL CHANGE', 140, 3)], bare)).toMatchObject({ fils: 14000, from: 'car' });
    expect(priceOf([line('nothing', 'ENGINE OIL CHANGE', 140, 3)], newCamry)).toBeUndefined();
  });

  it('either language, words only: «Замена масла.» finds the line «ЗАМЕНА МАСЛА» / «OIL CHANGE»', () => {
    const p = servicePrices([line('other', 'OIL CHANGE', 180, 2, { titleRu: 'ЗАМЕНА МАСЛА' })], jobs, newCamry, TODAY);
    expect(servicePriceFor(p, undefined, 'Замена масла.')?.fils).toBe(18000);
    expect(servicePriceFor(p, 'oil  change')?.fils).toBe(18000);
    expect(serviceKey('A/C gas — refill')).toBe('A C GAS REFILL');
  });

  it('a line takes it as it was typed (with VAT — gross) and the mark of where it is from', () => {
    const p = priceOf([line('other', 'ENGINE OIL CHANGE', 0, 7, { unitPriceFils: 17143, unitGrossFils: 18000, vatRateBp: 500 })], newCamry)!;
    expect(servicePatch(p)).toEqual({ unitPriceFils: 17143, unitGrossFils: 18000, vatRateBp: 500, histPrice: { fils: 17143, from: 'model', at: daysAgo(7).slice(0, 10), car: 'Camry', orderId: 'other' } });
  });

  it('what a service is: work that is not the labour charge', () => {
    expect(isService('labor', 'ENGINE OIL CHANGE')).toBe(true);
    expect(isService('labor', undefined, 'МОЙКА')).toBe(true);
    expect(isService('labor', 'LABOUR CHARGES')).toBe(false);
    expect(isService('labor', 'LABOR CHARGE: BRAKE PADS')).toBe(false);
    expect(isService('labor', 'WHEEL ALIGNMENT', 'РАБОТА')).toBe(false);
    expect(isService('part', 'ENGINE OIL')).toBe(false);
    expect(isService('labor')).toBe(false);
  });
});
