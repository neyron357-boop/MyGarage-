import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { aiAfterLine, aiAfterPart, aiFixDetail, aiFixPartName, aiReadVin, aiWorking, onAiNotice, setAiTransport, sweepNames, type AiNotice } from './ai';
import { updateVehicle } from './customers';
import { addItem } from './estimate';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

const VIN = 'JTDBR42E39J016456';
let asked: { path: string; body: Record<string, unknown> }[] = [];
let answers: Record<string, unknown> = {};
const notices: AiNotice[] = [];
let stop: () => void;

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
  asked = [];
  notices.length = 0;
  answers = {
    vin: { vin: VIN, make: 'TOYOTA', model: 'Corolla', year: 2009, engine: '1.8L 4-cyl', body: 'sedan', confidence: 0.95 },
    'part-name': { fixed: 'колодки тормозные передние', english: 'FRONT BRAKE PADS', isPart: true, confidence: 0.95 },
  };
  setAiTransport(async (path, body) => {
    asked.push({ path, body: body as Record<string, unknown> });
    return answers[path];
  });
  stop = onAiNotice((n) => notices.push(n));
});
afterEach(() => {
  setAiTransport(undefined);
  stop();
});

async function car(make = '', model = '') {
  const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: String(10000 + Math.floor(Math.random() * 89999)) }, make, model, name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
  return o;
}
const until = async (ok: () => Promise<boolean>) => {
  for (let i = 0; i < 50 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 10));
};

describe('the AI reads a VIN put in the card', () => {
  it('fills what is empty, once a VIN; «Отменить» takes back what it wrote', async () => {
    const o = await car('Toyota');
    // Typed in the car's card: asked by itself, not waited for.
    await updateVehicle(o.vehicleId, { vin: VIN.toLowerCase() });
    await until(async () => !!(await db.vehicles.get(o.vehicleId))?.vinAi);
    const v = (await db.vehicles.get(o.vehicleId))!;
    expect([v.make, v.model, v.year, v.engine, v.type]).toEqual(['Toyota', 'Corolla', 2009, '1.8L 4-cyl', 'sedan']);
    expect(v.vinAi).toMatchObject({ vin: VIN, filled: ['model', 'year', 'engine', 'type'] });
    expect(asked).toEqual([{ path: 'vin', body: { vin: VIN } }]);
    // The same VIN is not asked about again.
    expect(await aiReadVin(o.vehicleId)).toBeUndefined();
    expect(asked).toHaveLength(1);
    // «Отменить»: what is still as the AI wrote it goes; the year typed since stays.
    await updateVehicle(o.vehicleId, { year: 2010 });
    const n = notices.find((x) => x.kind === 'car')!;
    await n.undo();
    const back = (await db.vehicles.get(o.vehicleId))!;
    expect([back.make, back.model, back.year, back.engine, back.type]).toEqual(['Toyota', '', 2010, undefined, undefined]);
  });

  it('a card with everything already is not asked about', async () => {
    const o = await car('Toyota', 'Corolla');
    await updateVehicle(o.vehicleId, { year: 2009, engine: '1.8L 4-cyl', type: 'sedan' });
    await updateVehicle(o.vehicleId, { vin: VIN });
    await until(async () => !!(await db.vehicles.get(o.vehicleId))?.vinAi);
    expect(asked).toHaveLength(0);
    expect((await db.vehicles.get(o.vehicleId))!.vinAi).toMatchObject({ vin: VIN, filled: [] });
  });

  it('v0.88: the garage’s own car of the same VIN answers first — a model the AI wrote and a person put right is learned; the AI adds only what is left, never another car’s engine', async () => {
    // A Toyota built in Indonesia, named «Land Cruiser» by the AI; the owner put it right: «Veloz».
    const first = await car('Toyota');
    answers.vin = { vin: 'MHFAB1BY4P3069309', make: 'Toyota', model: 'Land Cruiser', year: 2023, engine: '4.0L V6', body: 'suv', confidence: 0.95 };
    await updateVehicle(first.vehicleId, { vin: 'MHFAB1BY4P3069309' });
    await until(async () => !!(await db.vehicles.get(first.vehicleId))?.vinAi);
    expect((await db.vehicles.get(first.vehicleId))!.model).toBe('Land Cruiser');
    await updateVehicle(first.vehicleId, { model: 'Veloz', engine: '1.5L 4-cyl', type: 'mpv' });
    expect((await db.vehicles.get(first.vehicleId))!.vinAi!.filled).toEqual(['year']);
    // The next car of the same maker and model code: the garage's word; the AI asked for the year only — its «Land
    // Cruiser» engine and body are another car's.
    answers.vin = { vin: 'MHFAB1BY0R3011111', make: 'Toyota', model: 'Land Cruiser', year: 2024, engine: '4.0L V6', body: 'suv', confidence: 0.95 };
    notices.length = 0;
    const second = await car();
    await updateVehicle(second.vehicleId, { vin: 'MHFAB1BY0R3011111' });
    await until(async () => !!(await db.vehicles.get(second.vehicleId))?.vinAi);
    const v = (await db.vehicles.get(second.vehicleId))!;
    expect([v.make, v.model, v.year, v.engine, v.type]).toEqual(['Toyota', 'Veloz', 2024, '1.5L 4-cyl', 'mpv']);
    expect(v.vinAi?.filled).toEqual(['year']);
    // Without the AI at all: the garage's word alone, said as the garage's (not the AI's card).
    setAiTransport(async () => {
      throw new Error('ai off');
    });
    notices.length = 0;
    const third = await car();
    await updateVehicle(third.vehicleId, { vin: 'MHFAB1BY2R3022222' });
    await until(async () => !!(await db.vehicles.get(third.vehicleId))?.model);
    const w = (await db.vehicles.get(third.vehicleId))!;
    expect([w.make, w.model, w.engine, w.type]).toEqual(['Toyota', 'Veloz', '1.5L 4-cyl', 'mpv']);
    expect(notices.find((n) => n.kind === 'car')).toMatchObject({ from: 'garage' });
  });

  it('without the garage’s server (or its key, or a network): nothing happens, quietly', async () => {
    const o = await car();
    setAiTransport(async () => {
      throw new Error('ai off');
    });
    await updateVehicle(o.vehicleId, { vin: VIN });
    expect(await aiReadVin(o.vehicleId)).toBeUndefined();
    const v = (await db.vehicles.get(o.vehicleId))!;
    expect([v.model, v.vinAi]).toEqual(['', undefined]);
  });
});

describe('the AI looks at a part', () => {
  it('its name by the dictionary, no AI: the typing mistakes put right and its English name; «Отменить» brings the name as typed', async () => {
    const o = await car('Toyota', 'Corolla');
    const it1 = await addItem(o.id, { kind: 'part', block: 'A', titleRu: 'колодки тормазные передние', qty: 1, unitPriceFils: 0 });
    expect(await aiFixPartName(it1.id)).toBe(true);
    expect(asked).toHaveLength(0);
    let i = (await db.items.get(it1.id))!;
    expect([i.titleRu, i.titleEn]).toEqual(['КОЛОДКИ ТОРМОЗНЫЕ ПЕРЕДНИЕ', 'FRONT BRAKE PADS']);
    // Not asked again about the name it gave.
    expect(await aiFixPartName(it1.id)).toBe(false);
    await notices.find((x) => x.kind === 'name')!.undo();
    i = (await db.items.get(it1.id))!;
    expect([i.titleRu, i.titleEn]).toEqual(['КОЛОДКИ ТОРМАЗНЫЕ ПЕРЕДНИЕ', undefined]);
    // …nor about the name brought back.
    expect(await aiFixPartName(it1.id)).toBe(false);
    expect(asked).toHaveLength(0);
  });

  it('v1.143.2: a name of the history with a word in brackets is kept whole', async () => {
    const o = await car('Toyota', 'Corolla');
    const it1 = await addItem(o.id, { kind: 'part', block: 'A', titleRu: 'Колодки передние (комплект)', titleEn: 'Front brake pads (set)', qty: 1, unitPriceFils: 0 });
    expect(await aiFixPartName(it1.id)).toBe(false);
    const i = (await db.items.get(it1.id))!;
    expect([i.titleRu, i.titleEn]).toEqual(['КОЛОДКИ ПЕРЕДНИЕ (КОМПЛЕКТ)', 'FRONT BRAKE PADS (SET)']);
    expect([asked.length, notices.length]).toEqual([0, 0]);
  });

  it('a name the dictionary does not know goes to the AI; a line typed the same later takes that answer without asking', async () => {
    const o = await car('Toyota', 'Corolla');
    answers['part-name'] = { fixed: 'флюгер карбюратора', english: 'CARBURETTOR VANE', isPart: true, confidence: 0.9 };
    const it1 = await addItem(o.id, { kind: 'part', block: 'A', titleRu: 'флюгер карбюратора', qty: 1, unitPriceFils: 0 });
    expect(await aiFixPartName(it1.id)).toBe(true);
    expect(asked).toEqual([{ path: 'part-name', body: { name: 'ФЛЮГЕР КАРБЮРАТОРА', make: 'Toyota', model: 'Corolla', year: '' } }]);
    expect((await db.items.get(it1.id))!.titleEn).toBe('CARBURETTOR VANE');
    const it2 = await addItem(o.id, { kind: 'part', block: 'A', titleRu: 'флюгер карбюратора', qty: 1, unitPriceFils: 0 });
    expect(await aiFixPartName(it2.id)).toBe(true);
    expect((await db.items.get(it2.id))!.titleEn).toBe('CARBURETTOR VANE');
    expect(asked).toHaveLength(1);
  });

  it('v0.91.7: a kind the app only guessed — the AI puts it right (sure); its mark goes; a kind given by hand is not asked', async () => {
    const o = await car('Toyota', 'Corolla');
    // «AC CHECK» added as a service, not sure: the AI says it is work — it stays work; the mark goes.
    answers['part-name'] = { fixed: 'AC CHECK', english: 'AC CHECK', isPart: true, kind: 'service', kindSure: 0.9, confidence: 0.9 };
    const w = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'AC CHECK', qty: 1, unitPriceFils: 0, autoKind: true });
    await aiFixPartName(w.id);
    const wi = (await db.items.get(w.id))!;
    expect([wi.kind, wi.autoKind, asked.at(-1)?.path]).toEqual(['labor', undefined, 'part-name']);
    // «CHECK VALVE» guessed as work: the AI says a part — a part now.
    answers['part-name'] = { fixed: 'CHECK VALVE', english: 'CHECK VALVE', isPart: true, kind: 'part', kindSure: 0.92, confidence: 0.9 };
    const v = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'CHECK VALVE', qty: 1, unitPriceFils: 0, autoKind: true });
    await aiFixPartName(v.id);
    expect((await db.items.get(v.id))!.kind).toBe('part');
    // Not sure — the guess stays.
    answers['part-name'] = { fixed: 'XYZ PIPE', english: 'XYZ PIPE', isPart: true, kind: 'service', kindSure: 0.5, confidence: 0.9 };
    const x = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'XYZ PIPE', qty: 1, unitPriceFils: 0, autoKind: true });
    await aiFixPartName(x.id);
    expect((await db.items.get(x.id))!.kind).toBe('part');
  });

  it('a line sent to the customer keeps its words', async () => {
    const o = await car();
    const it1 = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'alternater', qty: 1, unitPriceFils: 0 });
    await db.items.update(it1.id, { approvalState: 'approved' });
    expect(await aiFixPartName(it1.id)).toBe(false);
    expect(asked).toHaveLength(0);
  });


  it('a part saved: its name put right at once — and nothing else is asked (v0.85: the search for its number is gone)', async () => {
    const o = await car('Toyota', 'Corolla');
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleRu: 'колодки тормазные передние', qty: 1, unitPriceFils: 0 });
    aiAfterPart(pads.id);
    await until(async () => !!(await db.items.get(pads.id))?.titleEn);
    await until(async () => !aiWorking(`name:${pads.id}`));
    await new Promise((r) => setTimeout(r, 30));
    const i = (await db.items.get(pads.id))!;
    expect([i.titleRu, i.titleEn, i.partNumber, i.aiFind, i.diagramIds, i.sampleIds]).toEqual(['КОЛОДКИ ТОРМОЗНЫЕ ПЕРЕДНИЕ', 'FRONT BRAKE PADS', undefined, undefined, undefined, undefined]);
    expect(asked.map((a) => a.path).filter((p) => p !== 'part-name')).toEqual([]);
  });

  it('v1.19: the AI away when the line was added — it is looked at again later, not left as typed for ever', async () => {
    const o = await car('Toyota', 'Corolla');
    answers['part-name'] = { fixed: 'shock absorber front', english: 'SHOCK ABSORBER FRONT', isPart: true, confidence: 0.95 };
    setAiTransport(async () => {
      throw new Error('offline');
    });
    const line = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'shockabsorbr front', qty: 1, unitPriceFils: 0 });
    // a line of a document carried over, never looked at: not the sweep's (v1.19.5)
    const paper = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'shok absorbr rear', qty: 1, unitPriceFils: 0 });
    aiAfterLine(line.id);
    await until(async () => !aiWorking(`name:${line.id}`));
    await new Promise((r) => setTimeout(r, 30));
    expect((await db.items.get(line.id))!.aiName).toBeUndefined();
    // back online: the sweep looks at it
    setAiTransport(async (path, body) => {
      asked.push({ path, body: body as Record<string, unknown> });
      return answers[path];
    });
    expect(await sweepNames()).toBe(1);
    expect((await db.items.get(line.id))!.titleEn).toBe('SHOCK ABSORBER FRONT');
    expect((await db.items.get(paper.id))!.titleEn).toBe('SHOK ABSORBR REAR');
    // looked at: not asked again
    asked = [];
    expect(await sweepNames()).toBe(0);
    expect(asked).toHaveLength(0);
  });

  it('v1.19: the AI away — the dictionary still puts the spelling right, even of a kind only guessed', async () => {
    const o = await car('Toyota', 'Corolla');
    setAiTransport(async () => {
      throw new Error('offline');
    });
    const line = await addItem(o.id, { kind: 'part', block: 'A', titleRu: 'колодки тормазные передние', qty: 1, unitPriceFils: 0, autoKind: true });
    expect(await aiFixPartName(line.id)).toBe(true);
    expect((await db.items.get(line.id))!.titleRu).toBe('КОЛОДКИ ТОРМОЗНЫЕ ПЕРЕДНИЕ');
  });
});

describe('v0.86: every line’s name, the labour charge said by the parts', () => {
  it('a work line’s name is put right too (not only a part’s)', async () => {
    const o = await car('Toyota', 'Corolla');
    answers['part-name'] = { fixed: 'WHEEL ALIGNMENT', english: 'WHEEL ALIGNMENT', isPart: true, confidence: 0.95 };
    const w = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'whel alignmnet', unitPriceFils: 10000 });
    expect(await aiFixPartName(w.id)).toBe(true);
    expect((await db.items.get(w.id))!.titleEn).toBe('WHEEL ALIGNMENT');
  });

  it('«LABOR CHARGE» says what is done with the parts; the parts changed — by the parts again, then said anew', async () => {
    const { aiLabourName } = await import('./ai');
    const o = await car('Toyota', 'Corolla');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads', unitPriceFils: 20000 });
    const labour = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Labor charge', unitPriceFils: 15000 });
    expect((await db.items.get(labour.id))!.titleEn).toBe('LABOR CHARGE: FRONT BRAKE PADS');
    answers.labour = { text: 'REPLACE FRONT BRAKE PADS', v: 2 };
    expect(await aiLabourName(o.id)).toBe(true);
    expect((await db.items.get(labour.id))!.titleEn).toBe('LABOR CHARGE: REPLACE FRONT BRAKE PADS');
    expect(asked.find((a) => a.path === 'labour')!.body).toMatchObject({ parts: ['FRONT BRAKE PADS'] });
    // The same parts: not asked again.
    const n = asked.length;
    expect(await aiLabourName(o.id)).toBe(false);
    expect(asked.length).toBe(n);
    // A part added: the parts' names at once, the AI's words for the new parts after.
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front brake discs', unitPriceFils: 30000 });
    expect((await db.items.get(labour.id))!.titleEn).toBe('LABOR CHARGE: FRONT BRAKE PADS, FRONT BRAKE DISCS');
    answers.labour = { text: 'REPLACE FRONT BRAKE PADS & DISCS', v: 2 };
    await aiLabourName(o.id);
    expect((await db.items.get(labour.id))!.titleEn).toBe('LABOR CHARGE: REPLACE FRONT BRAKE PADS & DISCS');
  });

  it('v1.87 (note #66): each group’s labour charge by its own group’s parts — one question a group, not another group’s words', async () => {
    const { aiLabourName } = await import('./ai');
    const { addLineGroup } = await import('./lineGroups');
    const o = await car('Kia', 'Soul');
    const g2 = (await addLineGroup(o.id)).id;
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Engine gasket kit complete', unitPriceFils: 40000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Radiator cap', unitPriceFils: 5000 });
    const l1 = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Labour charges', unitPriceFils: 50000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front shock absorbers', unitPriceFils: 30000, group: g2 });
    const l2 = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Labour charges', unitPriceFils: 20000, group: g2 });
    expect((await db.items.get(l1.id))!.titleEn).toBe('LABOUR CHARGES: ENGINE GASKET KIT COMPLETE, RADIATOR CAP');
    expect((await db.items.get(l2.id))!.titleEn).toBe('LABOUR CHARGES: FRONT SHOCK ABSORBERS');
    // (the made-up AI: the work of the parts it is asked about)
    Object.defineProperty(answers, 'labour', {
      configurable: true,
      get: () => ({ text: (asked.at(-1)!.body.parts as string[]).includes('ENGINE GASKET KIT COMPLETE') ? 'OVERHAUL ENGINE AND RENEW ALL GASKETS' : 'OVERHAUL FRONT SUSPENSION', v: 2 }),
    });
    expect(await aiLabourName(o.id)).toBe(true);
    expect(asked.filter((a) => a.path === 'labour').map((a) => a.body.parts)).toEqual([['ENGINE GASKET KIT COMPLETE', 'RADIATOR CAP'], ['FRONT SHOCK ABSORBERS']]);
    expect((await db.items.get(l1.id))!.titleEn).toBe('LABOUR CHARGES: OVERHAUL ENGINE AND RENEW ALL GASKETS');
    expect((await db.items.get(l2.id))!.titleEn).toBe('LABOUR CHARGES: OVERHAUL FRONT SUSPENSION');
    // Asked once a group: the same parts — not again.
    const n = asked.length;
    expect(await aiLabourName(o.id)).toBe(false);
    expect(asked.length).toBe(n);
  });

  it('v1.87: words an older server said (no version) stand, and are asked again — the same words write nothing; the new question’s are kept', async () => {
    const { aiLabourName } = await import('./ai');
    const o = await car('Toyota', 'Corolla');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Engine gasket kit complete', unitPriceFils: 40000 });
    const labour = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Labor charge', unitPriceFils: 15000 });
    answers.labour = { text: 'REPLACE ENGINE GASKET KIT' };
    expect(await aiLabourName(o.id)).toBe(true);
    expect((await db.items.get(labour.id))!.labourAi).toEqual({ parts: 'ENGINE GASKET KIT COMPLETE', text: 'REPLACE ENGINE GASKET KIT' });
    const n = asked.length;
    expect(await aiLabourName(o.id)).toBe(false);
    expect(asked.length).toBe(n + 1);
    answers.labour = { text: 'OVERHAUL ENGINE AND RENEW ALL GASKETS', v: 2 };
    expect(await aiLabourName(o.id)).toBe(true);
    expect((await db.items.get(labour.id))!.titleEn).toBe('LABOR CHARGE: OVERHAUL ENGINE AND RENEW ALL GASKETS');
    const m = asked.length;
    expect(await aiLabourName(o.id)).toBe(false);
    expect(asked.length).toBe(m);
  });
});

describe('v0.89: the car off its photo, then its VIN', () => {
  const VELOZ = 'MHFAB1BY4P3069309';
  const photo = () => new Blob([new Uint8Array(4000).fill(7)], { type: 'image/jpeg' });

  it('a car with no make: its photo looked at once — the card filled (said as the photo’s); the VIN says another model — the person is asked; chosen — the question goes', async () => {
    const { carPhotoLater, settleCarCheck } = await import('./carPhoto');
    answers.car = { isCar: true, make: 'TOYOTA', model: 'Land Cruiser', confidence: 0.92 };
    answers.vin = { vin: VELOZ, make: 'Toyota', model: 'Veloz', year: 2023, confidence: 0.95 };
    const o = await car();
    const file = photo();
    carPhotoLater(o.vehicleId, file);
    await until(async () => !!(await db.vehicles.get(o.vehicleId))?.photoAi);
    let v = (await db.vehicles.get(o.vehicleId))!;
    expect([v.make, v.model]).toEqual(['Toyota', 'Land Cruiser']);
    expect(notices.find((n) => n.kind === 'car')).toMatchObject({ from: 'photo', filled: { make: 'Toyota', model: 'Land Cruiser' } });
    const pic = asked.find((a) => a.path === 'car')!.body.image as { type: string; data: string };
    expect(pic.type).toBe('image/jpeg');
    // The same photo again: not asked again.
    carPhotoLater(o.vehicleId, file);
    await new Promise((r) => setTimeout(r, 30));
    expect(asked.filter((a) => a.path === 'car')).toHaveLength(1);
    // The VIN: the card is the photo's guess — the VIN's model is asked of the AI and held against it.
    await updateVehicle(o.vehicleId, { vin: VELOZ });
    await until(async () => !!(await db.vehicles.get(o.vehicleId))?.carCheck);
    v = (await db.vehicles.get(o.vehicleId))!;
    expect(v.carCheck).toMatchObject({ photo: { make: 'Toyota', model: 'Land Cruiser' }, vin: { make: 'Toyota', model: 'Veloz' } });
    // What the photo said stays in the card until a person chooses — the VIN does not write over it.
    expect(v.model).toBe('Land Cruiser');
    await settleCarCheck(o.vehicleId, { make: 'Toyota', model: 'Veloz' });
    v = (await db.vehicles.get(o.vehicleId))!;
    expect([v.make, v.model, v.carCheck]).toEqual(['Toyota', 'Veloz', undefined]);
  });

  it('the photo and the VIN say the same car: nothing asked — the photo is proven; a car with its make and model typed is not looked at', async () => {
    const { carPhotoLater } = await import('./carPhoto');
    answers.car = { isCar: true, make: 'Toyota', model: 'Veloz', confidence: 0.92 };
    answers.vin = { vin: VELOZ, make: 'Toyota', model: 'Veloz', year: 2023, confidence: 0.95 };
    const o = await car();
    carPhotoLater(o.vehicleId, photo());
    await until(async () => !!(await db.vehicles.get(o.vehicleId))?.photoAi);
    await updateVehicle(o.vehicleId, { vin: VELOZ });
    await until(async () => !!(await db.vehicles.get(o.vehicleId))?.photoAi?.checked);
    const v = (await db.vehicles.get(o.vehicleId))!;
    expect([v.model, v.photoAi?.checked, v.carCheck]).toEqual(['Veloz', true, undefined]);
    // Typed, its colour too: no tokens on its photo.
    const typed = await car('Nissan', 'Patrol');
    await updateVehicle(typed.vehicleId, { color: 'White' });
    const before = asked.length;
    carPhotoLater(typed.vehicleId, photo());
    await new Promise((r) => setTimeout(r, 30));
    expect(asked.length).toBe(before);
  });

  it('v1.38: the colour off the photo — only into an empty colour, said with «Отменить»; one question for the car and its colour', async () => {
    const { carPhotoLater, colorFromPhoto } = await import('./carPhoto');
    answers.car = { isCar: true, make: 'Toyota', model: 'Camry', confidence: 0.9, color: 'silver' };
    const o = await car();
    const file = photo();
    const before = asked.filter((a) => a.path === 'car').length;
    carPhotoLater(o.vehicleId, file, 'm1');
    await until(async () => !!(await db.vehicles.get(o.vehicleId))?.colorAi);
    await until(async () => !!(await db.vehicles.get(o.vehicleId))?.photoAi);
    let v = (await db.vehicles.get(o.vehicleId))!;
    expect([v.make, v.model, v.color, v.colorAi?.photo]).toEqual(['Toyota', 'Camry', 'Silver', 'm1']);
    // The make, the model and the colour: one question.
    expect(asked.filter((a) => a.path === 'car').length - before).toBe(1);
    const said = notices.filter((n) => n.kind === 'car' && n.filled.color === 'Silver');
    expect(said).toHaveLength(1);
    await said[0].undo!();
    expect((await db.vehicles.get(o.vehicleId))!.color).toBeUndefined();
    // The same photo is not asked again; a colour typed is never written over.
    await colorFromPhoto(o.vehicleId, file, 'm1');
    expect((await db.vehicles.get(o.vehicleId))!.color).toBeUndefined();
    await updateVehicle(o.vehicleId, { color: 'Red' });
    await colorFromPhoto(o.vehicleId, photo(), 'm2');
    v = (await db.vehicles.get(o.vehicleId))!;
    expect(v.color).toBe('Red');
  });

  it('v1.55: the colours of cars whose main photo the AI never saw — a few a day, each photo once, quietly; a typed colour never', async () => {
    const { sweepColors } = await import('./carPhoto');
    const { setClaimTransport } = await import('./claim');
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
    setClaimTransport(async () => true);
    try {
      answers.car = { isCar: true, make: 'Toyota', model: 'Camry', confidence: 0.9, color: 'white' };
      const cars = [await car('Toyota', 'Camry'), await car('Toyota', 'Camry'), await car('Toyota', 'Camry')];
      for (const [i, o] of cars.entries()) {
        const id = `cover-${i}`;
        await db.media.put({ id, ownerType: 'vehicle', ownerId: o.vehicleId, slot: 'cover', kind: 'photo', mime: 'image/jpeg', size: 3000, sha256: id, locked: false, createdAt: new Date().toISOString() });
        await db.mediaBlobs.put({ id, blob: photo(), thumb: photo() });
      }
      await updateVehicle(cars[2].vehicleId, { color: 'Red' });
      const now = Date.parse('2026-12-05T08:00:00Z');
      // Two a day here: the first two; the third has its colour typed — never asked.
      expect(await sweepColors(1, now)).toBe(1);
      expect(await sweepColors(1, now)).toBe(0);
      expect(await sweepColors(1, now + 86_400_000)).toBe(1);
      const colors = await Promise.all(cars.map(async (o) => (await db.vehicles.get(o.vehicleId))!.color));
      expect(colors).toEqual(['White', 'White', 'Red']);
      expect(notices.filter((n) => n.kind === 'car')).toHaveLength(0);
      // Nothing left: the day is not looked at again, nothing asked.
      const before = asked.length;
      expect(await sweepColors(4, now + 2 * 86_400_000)).toBe(0);
      expect(await sweepColors(4, now + 2 * 86_400_000)).toBe(0);
      expect(asked.length).toBe(before);
    } finally {
      vi.unstubAllGlobals();
      setClaimTransport(undefined);
    }
  });

  it('a person writing the make or model answers the question', async () => {
    const { askCarCheck } = await import('./carPhoto');
    const o = await car('Toyota', 'Land Cruiser');
    await askCarCheck(o.vehicleId, { photo: { make: 'Toyota', model: 'Land Cruiser' }, vin: { make: 'Toyota', model: 'Veloz' } });
    await updateVehicle(o.vehicleId, { color: 'white' });
    expect((await db.vehicles.get(o.vehicleId))!.carCheck).toBeDefined();
    await updateVehicle(o.vehicleId, { model: 'Veloz' });
    expect((await db.vehicles.get(o.vehicleId))!.carCheck).toBeUndefined();
  });
});

describe('v1.33: a line’s description looked at', () => {
  it('the chips’ words alone — not asked; typed words — put right, with «Отменить»; the same words on another line — that answer, no AI', async () => {
    const o = await car('Toyota', 'Corolla');
    const chips = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR', qty: 1, unitPriceFils: 0 });
    await db.items.update(chips.id, { detail: 'USED · WARRANTY 3 MONTHS' });
    expect(await aiFixDetail(chips.id)).toBe(false);
    expect(asked).toHaveLength(0);

    answers.detail = { fixed: 'used from japan', english: 'USED FROM JAPAN', confidence: 0.9 };
    const a = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR', qty: 1, unitPriceFils: 0 });
    await db.items.update(a.id, { detail: 'USED FROM JAPN' });
    expect(await aiFixDetail(a.id)).toBe(true);
    expect(asked).toEqual([{ path: 'detail', body: { detail: 'USED FROM JAPN', part: 'ALTERNATOR', make: 'Toyota', model: 'Corolla', year: '' } }]);
    expect((await db.items.get(a.id))!.detail).toBe('USED FROM JAPAN');
    const told = notices.find((x) => x.kind === 'detail')!;
    expect([told.from, told.to]).toEqual(['USED FROM JAPN', 'USED FROM JAPAN']);
    // not asked again about what it gave
    expect(await aiFixDetail(a.id)).toBe(false);

    const b = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'STARTER', qty: 1, unitPriceFils: 0 });
    await db.items.update(b.id, { detail: 'USED FROM JAPN' });
    expect(await aiFixDetail(b.id)).toBe(true);
    expect((await db.items.get(b.id))!.detail).toBe('USED FROM JAPAN');
    expect(asked).toHaveLength(1);

    // «Отменить»: the words as typed come back — and are not asked about again
    await told.undo();
    expect((await db.items.get(a.id))!.detail).toBe('USED FROM JAPN');
    expect(await aiFixDetail(a.id)).toBe(false);
    expect(asked).toHaveLength(1);
  });

  it('saved by hand: after the name, the description — nothing asked of a line without one', async () => {
    const o = await car('Toyota', 'Corolla');
    answers['part-name'] = { fixed: 'STARTER', english: 'STARTER', isPart: true, confidence: 0.9 };
    answers.detail = { fixed: 'genuine from dubai', english: 'GENUINE FROM DUBAI', confidence: 0.9 };
    const it1 = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'STARTRE', qty: 1, unitPriceFils: 0 });
    await db.items.update(it1.id, { detail: 'GENUIN FROM DUBAI' });
    aiAfterLine(it1.id);
    await until(async () => (await db.items.get(it1.id))!.detail === 'GENUINE FROM DUBAI');
    expect((await db.items.get(it1.id))!.detail).toBe('GENUINE FROM DUBAI');
    // the name put right first (the dictionary knows it — no AI), then the description
    expect([(await db.items.get(it1.id))!.titleEn, asked.map((a) => a.path)]).toEqual(['STARTER', ['detail']]);
  });
});
