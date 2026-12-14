import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { byPosition } from '../domain/items';
import { addItem, ensureLabourLine, updateItem } from './estimate';
import { removeLines, setUnconfirmed } from './flow';
import { checkIn } from './orders';
import { ensureSeed } from './seed';
import { saveLabourRates } from './labourLine';
import { getSettings } from './settings';

/*
 * v0.90, the owner's note #70: the labour charge comes by itself with a job's first part, stays last of the lines, is named
 * by the parts and priced by the garage's history while nobody typed its price; taken off by hand — not again.
 */

async function job(make = 'Nissan', model = 'Altima') {
  return checkIn({ plate: { emirate: 'DXB', code: 'V', number: String(Math.floor(Math.random() * 90000) + 10000) }, make, model, name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
}
const lines = async (orderId: string) => (await db.items.where('orderId').equals(orderId).toArray()).sort(byPosition);
// (not a service the parts bring by themselves — v1.74: a skimming, an alignment)
const charge = async (orderId: string) => (await lines(orderId)).find((i) => i.kind === 'labor' && !i.follow);

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

describe('the labour charge by itself (v0.90, #70)', () => {
  it('comes with the first part, once, last of the lines, named by the parts', async () => {
    const o = await job();
    expect(await ensureLabourLine(o.id)).toBeUndefined();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Engine mount' });
    const added = await ensureLabourLine(o.id);
    expect(added?.autoLabour).toBe(true);
    expect(await ensureLabourLine(o.id)).toBeUndefined();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Gear oil' });
    await ensureLabourLine(o.id);
    const all = await lines(o.id);
    expect(all.map((i) => i.titleEn)).toEqual(['ENGINE MOUNT', 'GEAR OIL', 'LABOUR CHARGES: ENGINE MOUNT, GEAR OIL']);
    // v1.66: by the price list — an engine mount and a gear oil change on a sedan, 100 + 150.
    expect([all[2].unitPriceFils, all[2].labourGuess?.basis]).toEqual([25_000, 'list']);
    // A part the list does not know and no history — no price: «+ Цена».
    const p = await job();
    await addItem(p.id, { kind: 'part', block: 'A', titleEn: 'Sunroof motor' });
    await ensureLabourLine(p.id);
    expect((await charge(p.id))?.unitPriceFils).toBe(0);
  });

  it('a labour charge of the job already — none added; a job with no parts — none', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Labor charge', unitPriceFils: 20_000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Alternator' });
    expect(await ensureLabourLine(o.id)).toBeUndefined();
    const p = await job();
    await addItem(p.id, { kind: 'labor', block: 'A', titleEn: 'Wheel alignment', unitPriceFils: 10_000 });
    expect(await ensureLabourLine(p.id)).toBeUndefined();
  });

  it('priced by the history, parts the price list does not know: the same work before; the parts one by one; a price typed by hand stays', async () => {
    // The garage's history: a turbocharger for 300 + VAT, a side step for 100.
    const a = await job('Toyota', 'Corolla');
    await addItem(a.id, { kind: 'part', block: 'A', titleEn: 'TURBOCHARGER AFTERMARKET', unitPriceFils: 40_000 });
    await addItem(a.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGES', unitPriceFils: 30_000, unitGrossFils: 31_500 });
    const b = await job('Toyota', 'Corolla');
    await addItem(b.id, { kind: 'part', block: 'A', titleEn: 'SIDE STEP', unitPriceFils: 18_000 });
    await addItem(b.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGES', unitPriceFils: 10_000 });

    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Turbocharger original' });
    await ensureLabourLine(o.id);
    let c = (await charge(o.id))!;
    expect([c.unitPriceFils, c.unitGrossFils, c.labourGuess?.basis]).toEqual([30_000, 31_500, 'same']);
    // Another part: the price follows (each part's labour) — still the history's.
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Side step' });
    c = (await charge(o.id))!;
    expect(c.labourGuess?.basis).toBe('parts');
    expect(c.unitPriceFils).toBe(c.labourGuess?.fils);
    expect(c.unitPriceFils).toBeGreaterThan(30_000);
    // Typed by hand: it stays when the parts change.
    await updateItem(c.id, { unitPriceFils: 50_000, unitGrossFils: undefined });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads' });
    expect((await charge(o.id))!.unitPriceFils).toBe(50_000);
  });

  it('a job whose labour was work of its own about its parts is history too (v1.22)', async () => {
    const a = await job('Toyota', 'Corolla');
    await addItem(a.id, { kind: 'part', block: 'A', titleEn: 'TURBOCHARGER', unitPriceFils: 90_000 });
    await addItem(a.id, { kind: 'labor', block: 'A', titleEn: 'TURBOCHARGER REPLACEMENT', unitPriceFils: 25_000 });
    // Work about something else (a wash) is not this labour.
    await addItem(a.id, { kind: 'labor', block: 'A', titleEn: 'CAR WASH', unitPriceFils: 3_000 });
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Turbocharger' });
    await ensureLabourLine(o.id);
    const c = (await charge(o.id))!;
    expect([c.unitPriceFils, c.labourGuess?.basis]).toEqual([25_000, 'same']);
  });

  it('priced by the price list (v1.66): two front wheel bearings by the kind of car; the history adds the parts it does not know', async () => {
    const o = await job('Toyota', 'Corolla');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front wheel bearing', qty: 2 });
    await ensureLabourLine(o.id);
    let c = (await charge(o.id))!;
    // 150 + 150 × 0.75 = 262.50 → as the garage writes it: 250.
    expect([c.unitPriceFils, c.labourGuess?.basis, c.labourGuess?.cls]).toEqual([25_000, 'list', 'car']);
    expect(c.labourGuess?.works).toEqual([{ id: 'wheelBearing', n: 2, fils: 26_250 }]);
    const s = await job('Toyota', 'Land Cruiser');
    await addItem(s.id, { kind: 'part', block: 'A', titleEn: 'FRONT WHEEL BEARING LEFT & RIGHT' });
    await ensureLabourLine(s.id);
    expect((await charge(s.id))!.unitPriceFils).toBe(35_000);
    // The history knows a side step (100): the list's 262.50 and it — 350.
    const a = await job('Toyota', 'Corolla');
    await addItem(a.id, { kind: 'part', block: 'A', titleEn: 'SIDE STEP', unitPriceFils: 18_000 });
    await addItem(a.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGES', unitPriceFils: 10_000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Side step' });
    c = (await charge(o.id))!;
    expect([c.unitPriceFils, c.labourGuess?.other]).toEqual([35_000, 10_000]);
  });

  it('the owner’s price (Настройки → Оплата труда) — the app’s labour charges follow it; a price typed by hand stays', async () => {
    const o = await job('Toyota', 'Corolla');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads' });
    await ensureLabourLine(o.id);
    expect((await charge(o.id))!.unitPriceFils).toBe(15_000);
    const p = await job('Toyota', 'Corolla');
    await addItem(p.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads' });
    await ensureLabourLine(p.id);
    await updateItem((await charge(p.id))!.id, { unitPriceFils: 12_000, unitGrossFils: undefined });
    await saveLabourRates({ padsFront: [18_000, 22_000, 30_000] });
    expect((await getSettings()).labourRates).toEqual({ padsFront: [18_000, 22_000, 30_000] });
    expect((await charge(o.id))!.unitPriceFils).toBe(18_000);
    expect((await charge(p.id))!.unitPriceFils).toBe(12_000);
    // Back to the list's.
    await saveLabourRates({});
    expect((await charge(o.id))!.unitPriceFils).toBe(15_000);
  });

  it('parts fitted with no labour (a battery, tyres): no labour charge; it comes with a work and goes when only they are left', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Battery 70Ah' });
    expect(await ensureLabourLine(o.id)).toBeUndefined();
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads' });
    expect((await ensureLabourLine(o.id))?.autoLabour).toBe(true);
    expect((await charge(o.id))!.unitPriceFils).toBe(15_000);
    await removeLines([pads.id]);
    expect(await charge(o.id)).toBeUndefined();
    // Not taken off by hand: a work again — the labour charge again.
    expect((await db.orders.get(o.id))?.labourOff).toBeFalsy();
  });

  it('taken off by hand — not added again; its own, untouched, goes with the last part', async () => {
    const o = await job();
    const part = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Radiator' });
    await ensureLabourLine(o.id);
    // The parts gone (or not confirmed): the app's own labour charge goes too.
    await setUnconfirmed([part.id], true);
    expect(await charge(o.id)).toBeUndefined();
    await setUnconfirmed([part.id], false);
    await ensureLabourLine(o.id);
    const c = (await charge(o.id))!;
    await removeLines([c.id]);
    expect((await db.orders.get(o.id))?.labourOff).toBe(true);
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Radiator hose' });
    expect(await ensureLabourLine(o.id)).toBeUndefined();
    expect(await charge(o.id)).toBeUndefined();
  });

  it('work of the job’s own carries the labour: none added beside it; the app’s own goes when such work comes', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Oil change', unitPriceFils: 8_000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Oil filter' });
    expect(await ensureLabourLine(o.id)).toBeUndefined();
    const p = await job();
    await addItem(p.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads' });
    expect((await ensureLabourLine(p.id))?.autoLabour).toBe(true);
    await addItem(p.id, { kind: 'labor', block: 'A', titleEn: 'Front brake pads replacement', unitPriceFils: 12_000 });
    expect(await charge(p.id)).toMatchObject({ titleEn: 'FRONT BRAKE PADS REPLACEMENT' });
    expect((await lines(p.id)).some((i) => i.autoLabour)).toBe(false);
  });

  it('a labour charge put first by hand goes last as lines are added', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Labour charges', unitPriceFils: 15_000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Water pump' });
    await ensureLabourLine(o.id);
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Wheel alignment', unitPriceFils: 8_000 });
    // A document carried over keeps the paper's order: only a line added by hand puts it last.
    expect((await lines(o.id)).map((i) => i.titleEn)).toEqual(['WATER PUMP', 'LABOUR CHARGES: WATER PUMP', 'WHEEL ALIGNMENT']);
    await ensureLabourLine(o.id);
    expect((await lines(o.id)).map((i) => i.titleEn)).toEqual(['WATER PUMP', 'WHEEL ALIGNMENT', 'LABOUR CHARGES: WATER PUMP']);
  });
});
