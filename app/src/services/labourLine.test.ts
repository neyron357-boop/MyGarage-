import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { byPosition } from '../domain/items';
import { addItem, addLabour, ensureLabourLine, updateItem } from './estimate';
import type { OrderItem } from '../domain/types';
import { removeLines, restoreFromBin, restoreLines, setUnconfirmed } from './flow';
import { syncLabourNames } from './labourName';
import { addLineGroup, moveToGroup, putLinesBack } from './lineGroups';
import { freeLine, unpriced } from '../domain/flow';
import { checkIn } from './orders';
import { chooseQuoteOption, putQuoteOptions } from './quoteOptions';
import { ensureSeed } from './seed';
import { aiFixPartName, aiLabourName, aiLabourPrice, onAiNotice, setAiTransport, type AiNotice } from './ai';
import { keepLabour, labourBefore, labourPreview, saveLabourRates } from './labourLine';
import { getSettings } from './settings';

/*
 * v0.90, the owner's note #70: the labour charge comes by itself with a job's first part, stays last of the lines, is named
 * by the parts and priced by the garage's history while nobody typed its price; taken off by hand — not again.
 */

async function job(make = 'Nissan', model = 'Altima') {
  return checkIn({ plate: { emirate: 'DXB', code: 'V', number: String(Math.floor(Math.random() * 90000) + 10000) }, make, model, name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
}
const lines = async (orderId: string) => (await db.items.where('orderId').equals(orderId).toArray()).sort(byPosition);
// (not a service the parts bring by themselves — v1.76: a skimming, an alignment)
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
    // 125 + 125 × 0.75 = 218.75 → as the garage writes it: 200.
    expect([c.unitPriceFils, c.labourGuess?.basis, c.labourGuess?.cls]).toEqual([20_000, 'list', 'car']);
    expect(c.labourGuess?.works).toEqual([{ id: 'wheelBearing', n: 2, fils: 21_875 }]);
    const s = await job('Toyota', 'Land Cruiser');
    await addItem(s.id, { kind: 'part', block: 'A', titleEn: 'FRONT WHEEL BEARING LEFT & RIGHT' });
    await ensureLabourLine(s.id);
    expect((await charge(s.id))!.unitPriceFils).toBe(30_000);
    // The history knows a side step (100): the list's 218.75 and 80 % of it — 300.
    const a = await job('Toyota', 'Corolla');
    await addItem(a.id, { kind: 'part', block: 'A', titleEn: 'SIDE STEP', unitPriceFils: 18_000 });
    await addItem(a.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGES', unitPriceFils: 10_000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Side step' });
    c = (await charge(o.id))!;
    expect([c.unitPriceFils, c.labourGuess?.other]).toEqual([30_000, 8_000]);
  });

  it('0 typed by hand (v1.100.3, «ставить в оплату труда 0 цену»): a price — stays 0 as parts come and go, not «+ Цена»; a price typed over it — a price again', async () => {
    const o = await job('Toyota', 'Corolla');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front wheel bearing', qty: 2 });
    await ensureLabourLine(o.id);
    let c = (await charge(o.id))!;
    expect(c.unitPriceFils).toBe(20_000);
    // as «+ Цена» writes a 0 typed
    await updateItem(c.id, { unitPriceFils: 0, unitGrossFils: undefined, zeroByHand: true });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Side step' });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads' });
    c = (await charge(o.id))!;
    expect([c.unitPriceFils, c.zeroByHand]).toEqual([0, true]);
    expect(unpriced(c)).toBe(false);
    expect(freeLine(c)).toBe(true);
    // a part with no price is still «+ Цена»
    expect(unpriced((await lines(o.id)).find((i) => i.titleEn === 'BRAKE PADS')!)).toBe(true);
    await updateItem(c.id, { unitPriceFils: 15_000, zeroByHand: undefined });
    c = (await charge(o.id))!;
    expect([c.unitPriceFils, !!c.zeroByHand]).toEqual([15_000, false]);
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
    // (three kinds of car, as before v1.85 — the heavy car's is the premium one's too)
    expect((await getSettings()).labourRates).toEqual({ padsFront: [18_000, 22_000, 30_000, 30_000] });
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

  it('a labour charge that says the work itself, no parts on the job (v1.85): the list’s price of it; renamed to what nobody knows — no price left', async () => {
    const o = await job();
    const c = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Labour charge for wiper motor fix' });
    expect(await db.items.get(c.id)).toMatchObject({ unitPriceFils: 10_000, labourGuess: { basis: 'list', works: [{ id: 'wiperMotor', n: 1, fils: 10_000 }] } });
    await updateItem(c.id, { titleEn: 'Labour charge for sunroof motor' });
    expect((await db.items.get(c.id))?.unitPriceFils).toBe(0);
    // Beside a part of the job: both works.
    await updateItem(c.id, { titleEn: 'Labour charge for wiper motor and alternator' });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Alternator' });
    expect((await db.items.get(c.id))?.labourGuess?.works?.map((w) => w.id)).toEqual(['alternator', 'wiperMotor']);
    // Plain words and no parts — nothing to price.
    const p = await job();
    const bare = await addItem(p.id, { kind: 'labor', block: 'A', titleEn: 'Labour charges' });
    expect((await db.items.get(bare.id))?.unitPriceFils).toBe(0);
  });

  it('the AI’s word for a part the list does not know (v1.85): asked once with the list beside, put in whole figures, refused — not asked again', async () => {
    const asked: { path: string; body: { names: string[]; cls: string; prices: { name: string; aed: number }[] } }[] = [];
    setAiTransport(async (path, body) => {
      if (path !== 'labour-price') return {};
      asked.push({ path, body: body as never });
      return { lines: (body as { names: string[] }).names.map((name) => ({ name, aed: 180, sure: 0.9 })) };
    });
    const said: AiNotice[] = [];
    const off = onAiNotice((n) => said.push(n));
    const o = await job('Nissan', 'Patrol');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Sunroof motor' });
    await ensureLabourLine(o.id);
    expect((await charge(o.id))!.unitPriceFils).toBe(0);
    await aiLabourPrice(o.id);
    expect(asked).toHaveLength(1);
    expect(asked[0].body).toMatchObject({ names: ['SUNROOF MOTOR'], cls: 'suv' });
    expect(asked[0].body.prices).toContainEqual({ name: 'Front brake pads', aed: 200 });
    expect((await charge(o.id))!).toMatchObject({ unitPriceFils: 20_000, labourGuess: { ai: true, other: 18_000 } });
    // Beside a work of the list: 80 % of it, as a work of another place; not asked again.
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads' });
    await aiLabourPrice(o.id);
    expect(asked).toHaveLength(1);
    // 200 + 180 × 0.8 = 344
    expect((await charge(o.id))!.unitPriceFils).toBe(35_000);
    // «Отменить»: the list's alone, the AI's word refused for good on this job.
    const n = said.find((x) => x.kind === 'labourPrice');
    await n?.undo?.();
    expect((await charge(o.id))!.unitPriceFils).toBe(20_000);
    await aiLabourPrice(o.id);
    expect(asked).toHaveLength(1);
    off();
    setAiTransport(undefined);
  });

  it('a part of the same name done before — the garage’s own price, the AI not asked', async () => {
    let asked = 0;
    setAiTransport(async (path) => (path === 'labour-price' && asked++, {}));
    const a = await job('Toyota', 'Corolla');
    await addItem(a.id, { kind: 'part', block: 'A', titleEn: 'Sunroof motor' });
    await addItem(a.id, { kind: 'labor', block: 'A', titleEn: 'Labour charges', unitPriceFils: 25_000 });
    const o = await job('Toyota', 'Corolla');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Sunroof motor' });
    await ensureLabourLine(o.id);
    expect((await charge(o.id))!.unitPriceFils).toBe(25_000);
    await aiLabourPrice(o.id);
    expect(asked).toBe(0);
    setAiTransport(undefined);
  });

  it('what was charged before for this work (v1.85): beside the price, this kind of car, the newest first', async () => {
    const before = async (model: string, net: number) => {
      const j = await job('Toyota', model);
      await addItem(j.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads' });
      await addItem(j.id, { kind: 'labor', block: 'A', titleEn: 'Labour charges', unitPriceFils: net });
      return j;
    };
    await before('Hilux', 20_000);
    await before('Corolla', 15_000);
    const last = await before('Prado', 25_000);
    const o = await job('Nissan', 'Patrol');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads original' });
    await ensureLabourLine(o.id);
    const like = await labourBefore((await charge(o.id))!.id);
    expect(like.map((j) => [j.car, j.net, j.same])).toEqual([
      ['Toyota Prado', 25_000, true],
      ['Toyota Hilux', 20_000, true],
    ]);
    expect(like[0].no).toBe(String(last.number));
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

/*
 * v1.129, the owner's note №150: «иногда запчасти сам клиент привозит, и мне придется только добавить оплату труда и его описание, из него
 * чтобы автоматическая составила умную цену из прайс листа»; «возможность его убрать, потому что бывает работы без оплаты труда».
 */
describe('a labour charge described by hand (v1.129, №150)', () => {
  it('its words kept, its price by them — the same the sheet showed as they were typed', async () => {
    const o = await job();
    expect(await labourPreview(o.id, '')).toEqual({ asks: false });
    const seen = await labourPreview(o.id, 'engine mount');
    expect([seen.guess?.fils, seen.guess?.basis, seen.asks]).toEqual([10_000, 'list', false]);
    const c = await addLabour(o.id, { text: 'engine mount' });
    expect([c.titleEn, c.unitPriceFils, c.labourGuess?.basis]).toEqual(['LABOUR CHARGES: ENGINE MOUNT', seen.guess!.fils, 'list']);
    // A part after it: no second charge, its words stay, last of the lines.
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Gear oil' });
    await ensureLabourLine(o.id);
    expect((await lines(o.id)).map((i) => i.titleEn)).toEqual(['GEAR OIL', 'LABOUR CHARGES: ENGINE MOUNT']);
  });

  it('the labour words typed are not doubled; Russian stays Russian; a price typed by hand wins', async () => {
    const o = await job();
    const c = await addLabour(o.id, { text: 'Labour charge for alternator', price: { unitPriceFils: 7_700 } });
    expect([c.titleEn, c.unitPriceFils]).toEqual(['LABOUR CHARGES: ALTERNATOR', 7_700]);
    const p = await job();
    const r = await addLabour(p.id, { text: 'замена генератора' });
    expect([r.titleRu, r.titleEn]).toEqual(['ОПЛАТА ТРУДА: ЗАМЕНА ГЕНЕРАТОРА', undefined]);
  });

  it('no description: named and priced by the parts', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Engine mount' });
    const c = await addLabour(o.id, {});
    expect([c.titleEn, c.unitPriceFils]).toEqual(['LABOUR CHARGES: ENGINE MOUNT', 10_000]);
  });

  it('another job’s work is no labour words of the garage', async () => {
    for (let k = 0; k < 3; k++) await addItem((await job()).id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE FOR CHECKING', unitPriceFils: 10_000 });
    const o = await job();
    expect((await addLabour(o.id, { text: 'alternator' })).titleEn).toBe('LABOUR CHARGES: ALTERNATOR');
  });

  it('a charge taken off for good beside it does not stop its price', async () => {
    const o = await job();
    const old = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGES', unitPriceFils: 5_000 });
    await db.items.update(old.id, { approvalState: 'cancelled' });
    expect((await addLabour(o.id, { text: 'engine mount' })).unitPriceFils).toBe(10_000);
  });

  it('described in Russian, priced by the AI, then named in English — the price stays; the garage’s words stay English', async () => {
    const o = await job();
    const c = await addLabour(o.id, { text: 'переборка люка' });
    let named = false;
    setAiTransport(async (path, body) => {
      if (path === 'labour-price') return { lines: (body as { names: string[] }).names.map((name) => ({ name, aed: 200, sure: 0.9 })) };
      if (path === 'part-name') return (named = true), { fixed: 'ПЕРЕБОРКА ЛЮКА', english: 'SUNROOF REBUILD', isPart: true, confidence: 0.95 };
      return {};
    });
    try {
      await aiLabourPrice(o.id);
      expect((await db.items.get(c.id))?.unitPriceFils).toBe(20_000);
      await aiFixPartName(c.id);
    } finally {
      setAiTransport(undefined);
    }
    const now = (await db.items.get(c.id))!;
    expect([named, now.titleEn, now.unitPriceFils]).toEqual([true, 'LABOUR CHARGES: SUNROOF REBUILD', 20_000]);
    const p = await job();
    await db.items.update(c.id, { titleEn: undefined });
    expect((await addLabour(p.id, { text: 'alternator' })).titleEn).toBe('LABOUR CHARGES: ALTERNATOR');
  });

  it('named in English by the AI, then priced; the name undone — the price stays', async () => {
    const o = await job();
    const c = await addLabour(o.id, { text: 'переборка люка' });
    const said: AiNotice[] = [];
    const off = onAiNotice((n) => said.push(n));
    setAiTransport(async (path, body) => {
      if (path === 'labour-price') return { lines: (body as { names: string[] }).names.map((name) => ({ name, aed: 200, sure: 0.9 })) };
      if (path === 'part-name') return { fixed: 'ПЕРЕБОРКА ЛЮКА', english: 'SUNROOF REBUILD', isPart: true, confidence: 0.95 };
      return {};
    });
    try {
      await aiFixPartName(c.id);
      await aiLabourPrice(o.id);
      expect((await db.items.get(c.id))?.unitPriceFils).toBe(20_000);
      const card = said.find((n) => n.kind === 'name');
      await (card as { undo: () => Promise<void> }).undo();
    } finally {
      setAiTransport(undefined);
      off();
    }
    const now = (await db.items.get(c.id))!;
    expect([now.titleEn, now.titleRu, now.unitPriceFils]).toEqual([undefined, 'ОПЛАТА ТРУДА: ПЕРЕБОРКА ЛЮКА', 20_000]);
  });

  it('put on the draft — the job stays without its own', async () => {
    const o = await job();
    await keepLabour(o.id, false);
    await db.orders.update(o.id, { lineGroups: [{ id: 'g1' }, { id: 'gd', draft: true }] as never });
    await addLabour(o.id, { text: 'alternator', group: 'gd' });
    expect((await db.orders.get(o.id))?.labourOff).toBe(true);
  });

  it('what the list does not know is said to be asked of the AI', async () => {
    const o = await job();
    const seen = await labourPreview(o.id, 'sunroof motor');
    expect([seen.guess, seen.asks]).toEqual([undefined, true]);
  });

  it('kept off the job: a part brings none; wanted again — it does; put by hand — wanted', async () => {
    const o = await job();
    await keepLabour(o.id, false);
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Engine mount' });
    expect(await ensureLabourLine(o.id)).toBeUndefined();
    await keepLabour(o.id, true);
    expect((await ensureLabourLine(o.id))?.autoLabour).toBe(true);
    await removeLines([(await charge(o.id))!.id]);
    expect((await db.orders.get(o.id))?.labourOff).toBe(true);
    await addLabour(o.id, {});
    expect((await db.orders.get(o.id))?.labourOff).toBeUndefined();
  });

  it('v1.154.1: a part off and «Отменить» — its labour charge, which the app took off with it, is back as it was', async () => {
    const o = await job();
    const part = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR', unitPriceFils: 200_000 });
    const battery = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BATTERY', unitPriceFils: 50_000 });
    await ensureLabourLine(o.id);
    const c = (await charge(o.id))!;
    expect([c.autoLabour, c.unitPriceFils > 0]).toEqual([true, true]);
    const lines = async () => (await db.items.where('orderId').equals(o.id).toArray()).map((i) => `${i.id} ${i.titleEn} ${i.unitPriceFils} ${i.position} ${!!i.autoLabour} ${!!i.labourGuess}`).sort();
    const before = await lines();
    // off, into the archive, off and out of the bin — the app's own again each time: it goes and comes with the part
    for (const [off, back] of [
      [() => removeLines([part.id]), (x: OrderItem[]) => restoreLines(x)],
      [() => setUnconfirmed([part.id], true), () => setUnconfirmed([part.id], false)],
      [() => removeLines([part.id]), () => restoreFromBin(o.id, [part.id])],
    ] as [() => Promise<OrderItem[]>, (x: OrderItem[]) => Promise<unknown>][]) {
      const gone = await off();
      expect(await charge(o.id)).toBeUndefined();
      await back(gone);
      expect(await lines()).toEqual(before);
      expect((await db.orders.get(o.id))?.removedLines).toBeUndefined();
    }
    // a line with no labour of its own back beside it brings none
    await removeLines([part.id]);
    await restoreLines(await removeLines([battery.id]));
    expect(await charge(o.id)).toBeUndefined();
  });

  it('v1.154.1: not one he took off by hand, nor beside another; a work added by mistake and taken off — back', async () => {
    const o = await job();
    const part = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR', unitPriceFils: 200_000 });
    await ensureLabourLine(o.id);
    const c = (await charge(o.id))!;
    const work = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'ALTERNATOR REPLACEMENT', unitPriceFils: 30_000 });
    await syncLabourNames(o.id);
    expect(await db.items.get(c.id)).toBeUndefined();
    await removeLines([work.id], { added: true });
    expect((await charge(o.id))?.id).toBe(c.id);
    // the part off; another and its labour put meanwhile — one charge
    const gone = await removeLines([part.id]);
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'RADIATOR', unitPriceFils: 90_000 });
    await ensureLabourLine(o.id);
    await restoreLines(gone);
    expect((await db.items.where('orderId').equals(o.id).toArray()).filter((i) => i.kind === 'labor')).toHaveLength(1);
    // by hand
    await removeLines([(await charge(o.id))!.id]);
    await restoreLines(await removeLines([part.id]));
    expect(await charge(o.id)).toBeUndefined();
  });

  it('v1.154.1: another line off and back brings no labour charge that went because of something else', async () => {
    const all = async (id: string) => (await lines(id)).filter((i) => i.approvalState !== 'cancelled' && i.approvalState !== 'declined').map((i) => `${i.titleEn} ${i.unitPriceFils} ${i.qty} ${!!i.unconfirmed}`).sort();
    const o = await job();
    const part = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR', unitPriceFils: 105_000 });
    const battery = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BATTERY', unitPriceFils: 31_500 });
    await ensureLabourLine(o.id);
    const wash = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'CAR WASH', unitPriceFils: 5_250 });
    const auto = async () => (await lines(o.id)).filter((i) => i.autoLabour).length;
    expect(await auto()).toBe(1);
    // the labour gives way to the work itself; the work is taken off by hand — the job stays with no labour
    const work = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'ALTERNATOR REPLACEMENT', unitPriceFils: 31_500 });
    await syncLabourNames(o.id);
    expect(await auto()).toBe(0);
    await removeLines([work.id]);
    const before = await all(o.id);
    for (const x of [battery, wash, part]) {
      await restoreLines(await removeLines([x.id]));
      expect(await all(o.id)).toEqual(before);
      await setUnconfirmed([x.id], true);
      await setUnconfirmed([x.id], false);
      expect(await all(o.id)).toEqual(before);
    }
  });

  it('v1.154.1: into the archive or another tab and «Отменить» — its labour and the service it brought are back', async () => {
    const all = async (id: string) => (await lines(id)).map((i) => `${i.id} ${i.titleEn} ${i.unitPriceFils} ${i.qty} ${!!i.unconfirmed} ${i.group ?? ''}`).sort();
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR', unitPriceFils: 105_000 });
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 31_500 });
    await ensureLabourLine(o.id);
    expect((await lines(o.id)).some((i) => i.follow)).toBe(true);
    const before = await all(o.id);
    await setUnconfirmed([pads.id], true);
    expect((await lines(o.id)).some((i) => i.follow)).toBe(false);
    await setUnconfirmed([pads.id], false);
    expect(await all(o.id)).toEqual(before);

    const two = await job();
    const alt = await addItem(two.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 105_000 });
    await ensureLabourLine(two.id);
    const g = await addLineGroup(two.id);
    await addItem(two.id, { kind: 'part', block: 'A', titleEn: 'STARTER MOTOR', unitPriceFils: 52_500, group: g.id });
    await ensureLabourLine(two.id, g.id);
    const was = await all(two.id);
    const moved = await moveToGroup([alt.id], g.id);
    expect(await all(two.id)).not.toEqual(was);
    await putLinesBack(moved!);
    expect(await all(two.id)).toEqual(was);
  });

  it('v1.154.1: an option chosen — the sum he was told, no labour charge come back into it', async () => {
    const o = await job();
    const first = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR ORIGINAL', unitPriceFils: 200_000 });
    const second = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR USED', unitPriceFils: 90_000 });
    await ensureLabourLine(o.id);
    await putQuoteOptions(o.id, [first, second].map((i) => ({ id: `option ${i.id}`, name: '', itemIds: [i.id], createdAt: o.createdAt })));
    await setUnconfirmed([first.id, second.id], true);
    expect(await charge(o.id)).toBeUndefined();
    await chooseQuoteOption(o.id, `option ${first.id}`);
    expect((await lines(o.id)).filter((i) => !i.unconfirmed).map((i) => i.id)).toEqual([first.id]);
  });

  it('a charge taken off and brought back with «Отменить» — wanted on the job', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Engine mount' });
    await ensureLabourLine(o.id);
    const c = (await charge(o.id))!;
    await removeLines([c.id]);
    await restoreFromBin(o.id, [c.id]);
    expect((await charge(o.id))?.id).toBeTruthy();
    expect((await db.orders.get(o.id))?.labourOff).toBeUndefined();
  });

  it('its description put right by the AI — the labour words stay before it', async () => {
    const o = await job();
    const c = await addLabour(o.id, { text: 'переборка люка' });
    let asked = '';
    setAiTransport(async (path, body) => {
      if (path !== 'part-name') return {};
      asked = (body as { name: string }).name;
      return { fixed: 'ПЕРЕБОРКА ЛЮКА', english: 'SUNROOF REBUILD', isPart: true, confidence: 0.95 };
    });
    try {
      await aiFixPartName(c.id);
    } finally {
      setAiTransport(undefined);
    }
    expect(asked).toBe('ПЕРЕБОРКА ЛЮКА');
    const now = (await db.items.get(c.id))!;
    expect([now.titleRu, now.titleEn, now.kind]).toEqual(['ОПЛАТА ТРУДА: ПЕРЕБОРКА ЛЮКА', 'LABOUR CHARGES: SUNROOF REBUILD', 'labor']);
  });

  it('parts added while the AI words the charge: asked again for them all', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Engine mount' });
    await ensureLabourLine(o.id);
    const asked: string[][] = [];
    setAiTransport(async (path, body) => {
      if (path !== 'labour') return {};
      const parts = (body as { parts: string[] }).parts;
      asked.push(parts);
      if (asked.length === 1) await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Alternator' });
      return { text: `WORK ON ${parts.length}` };
    });
    try {
      expect(await aiLabourName(o.id)).toBe(true);
    } finally {
      setAiTransport(undefined);
    }
    expect(asked.map((p) => p.length)).toEqual([1, 2]);
    expect((await charge(o.id))?.titleEn).toBe('LABOUR CHARGES: WORK ON 2');
  });
});
