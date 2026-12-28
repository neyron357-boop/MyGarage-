import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { onLocalWrites } from '../db/syncHooks';
import { dubaiDate } from '../domain/dates';
import type { OilRead, WashRead } from '../domain/groupPhotos';
import { onAiNotice, setAiTransport, type AiNotice } from './ai';
import { setClaimTransport } from './claim';
import { createCustomer } from './customers';
import { addItem, updateItem } from './estimate';
import { forgetGroupPhotos, readGroupPhotos, settleOldWashes } from './groupPhotos';
import { removeLines } from './flow';
import { addPayment, quickInvoice } from './money';
import { checkIn } from './orders';
import { ensureSeed } from './seed';
import { saveWaAuto } from './waAuto';
import { refreshWa, setWaTransport, type WaCallInit } from './whatsapp';

/*
 * v1.80 (the owner's notes #57, #58) — the groups' photos onto the jobs: the work group's oil (its line, its description, the price of the
 * same service on the nearest car; no job — one made), the wash's price (its wash line, corrected; a price typed by hand stays); a job
 * whose invoice is out — said only; each once; «Отменить». The AI is played here. Every plate, name and message is made up.
 */

const WORK = '120363000000000001@g.us';
const WASH = '120363000000000002@g.us';
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
type Msg = { id: string; chat: string; t: number; me: boolean; type: string; text: string; ack: number; from?: { id: string; name?: string }; quote?: { id: string; type: string; text: string; me: boolean } };
let chats: Record<string, Msg[]>;
let reads: Record<string, Partial<OilRead> | Partial<WashRead>>;
let asked: { kind: string; pieces: { key: string; photo: string; words: string[] }[] }[];
let notices: AiNotice[];
let heard: number;
let claims: Set<string>;
const stop: (() => void)[] = [];

beforeEach(async () => {
  // noon in Dubai: a job is made only for today's photo, and «9 minutes ago» just after midnight is yesterday (v1.132.1, the build of 00:06)
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${dubaiDate()}T12:00:00+04:00`) });
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  chats = { [WORK]: [], [WASH]: [] };
  reads = {};
  asked = [];
  notices = [];
  heard = 0;
  claims = new Set();
  forgetGroupPhotos();
  setWaTransport(
    async (path: string, init: WaCallInit) => {
      if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 0, unread: 0 };
      if (path === 'chats') return { chats: [], total: 0, unread: 0 };
      if (path === 'messages') return { messages: chats[init.query!.chat as string] ?? [] };
      throw new Error(`not played: ${path}`);
    },
    () => JPEG,
  );
  setAiTransport(async (path, body) => {
    if (path !== 'group-photos') throw new Error('no ai');
    const q = body as (typeof asked)[number];
    asked.push(q);
    return { photos: q.pieces.filter((p) => reads[p.photo]).map((p) => ({ ...reads[p.photo], key: p.key })) };
  });
  setClaimTransport(async (key) => (claims.has(key) ? false : (claims.add(key), true)));
  stop.push(onAiNotice((n) => notices.push(n)));
  // the writes are not news: nothing heard (the wash's own report of a wash line, the work group's «принята»)
  stop.push(onLocalWrites(() => heard++));
  await refreshWa();
  await saveWaAuto('work', { to: { chat: WORK, name: 'Garage team' } });
  await saveWaAuto('wash', { to: { chat: WASH, name: 'Car wash' } });
  heard = 0;
});
afterEach(() => {
  vi.useRealTimers();
  setAiTransport(undefined);
  setClaimTransport(undefined);
  while (stop.length) stop.pop()!();
});

const ago = (min: number) => Date.now() - min * 60_000;
const plate = { emirate: 'DXB', code: 'Q', number: '54321' };
const oil = (o: Partial<OilRead> = {}): Partial<OilRead> => ({ oil: 'engine', plate, make: 'Honda', model: 'Civic', grade: '5W-30', litres: 4, cans: 1, base: 'full', filter: true, brand: 'SAMPLELUBE', sure: 0.95, ...o });
const wash = (o: Partial<WashRead> = {}): Partial<WashRead> => ({ car: true, plate, wash: 'FULL WASH', price: 35, tax: '', sure: 0.9, ...o });

async function civic() {
  const c = await createCustomer({ name: 'Sample Customer', phone: '050 111 2233', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  return checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'Q', number: '54321' }, make: 'Honda', model: 'Civic', name: c.name, phone: c.phone, docLanguage: 'en', complaint: 'Service', arrivedNow: true });
}
const linesOf = async (orderId: string) => (await db.items.where('orderId').equals(orderId).toArray()).filter((i) => i.kind !== 'discount');

describe('v1.80: the work group’s oil photos', () => {
  it('a car at the garage — its oil change with «4LTR 5W30» and the price of the same service before; once; «Отменить»', async () => {
    // the history: the same service on this model a week ago
    const before = await civic();
    await addItem(before.id, { kind: 'labor', block: 'A', titleEn: 'CHANGE OIL & FILTER (10K KILOMETERS)', unitPriceFils: 18000 });
    await db.orders.update(before.id, { stage: 'closed', closedAt: new Date(ago(7 * 24 * 60)).toISOString() });
    const o = await checkIn({ vehicleId: (await db.orders.get(before.id))!.vehicleId, plate: { emirate: 'DXB', code: 'Q', number: '54321' }, make: '', model: '', name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
    chats[WORK] = [{ id: 'false_w_1', chat: WORK, t: ago(5), me: false, type: 'image', text: '', ack: 0, from: { id: 'm@c.us', name: 'Mechanic' } }];
    reads.false_w_1 = oil();
    heard = 0;
    expect(await readGroupPhotos()).toBe(1);
    const [line] = await linesOf(o.id);
    expect(line).toMatchObject({ titleEn: 'CHANGE OIL & FILTER (10K KILOMETERS)', detail: '4LTR 5W30', unitPriceFils: 18000, fromPhoto: { kind: 'oil', msg: 'false_w_1', detail: '4LTR 5W30' } });
    expect(heard).toBe(0);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ kind: 'oil', orderId: o.id, line: 'CHANGE OIL & FILTER (10K KILOMETERS)', detail: '4LTR 5W30' });
    // the same photo — never again
    expect(await readGroupPhotos()).toBe(0);
    expect(asked).toHaveLength(1);
    await notices[0].undo!();
    expect(await linesOf(o.id)).toHaveLength(0);
  });

  it('the job’s own oil change without a description — gets it; one typed by hand — stays', async () => {
    const o = await civic();
    const own = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'OIL CHANGE 10K KM' });
    chats[WORK] = [{ id: 'false_w_2', chat: WORK, t: ago(5), me: false, type: 'image', text: '', ack: 0, from: { id: 'm@c.us' } }];
    reads.false_w_2 = oil({ grade: '0W-20', litres: 3.5 });
    await readGroupPhotos();
    expect(await linesOf(o.id)).toHaveLength(1);
    expect((await db.items.get(own.id))!.detail).toBe('3.5LTR 0W20');
    // typed by hand — a newer photo does not write over it
    await updateItem(own.id, { detail: '4LTR 0W20 GENUINE' });
    chats[WORK].push({ id: 'false_w_3', chat: WORK, t: ago(2), me: false, type: 'image', text: '', ack: 0, from: { id: 'm@c.us' } });
    reads.false_w_3 = oil({ grade: '5W-30' });
    await readGroupPhotos();
    expect((await db.items.get(own.id))!.detail).toBe('4LTR 0W20 GENUINE');
  });

  it('no job of the car — one made today (the car in the base, or a new car read sure); «Отменить» takes it away', async () => {
    chats[WORK] = [{ id: 'false_w_4', chat: WORK, t: ago(3), me: false, type: 'image', text: '', ack: 0, from: { id: 'm@c.us' } }];
    reads.false_w_4 = oil({ plate: { emirate: 'SHJ', code: '2', number: '4455' }, make: 'Nissan', model: 'Sunny', oil: 'gear', grade: 'CVT FLUID NS-3', litres: 6, sure: 0.92 });
    expect(await readGroupPhotos()).toBe(1);
    const n = notices[0];
    expect(n).toMatchObject({ kind: 'oil', made: true });
    const job = (await db.orders.get(n.kind === 'oil' ? n.orderId : ''))!;
    const v = (await db.vehicles.get(job.vehicleId))!;
    expect([v.plate, v.make, v.model]).toEqual([{ emirate: 'SHJ', code: '2', number: '4455' }, 'Nissan', 'Sunny']);
    expect((await linesOf(job.id)).map((i) => [i.titleEn, i.detail])).toEqual([['GEAR OIL CHANGE', '6LTR CVT FLUID NS-3']]);
    await n.undo!();
    expect(await db.orders.get(job.id)).toBeUndefined();
  });

  it('v1.110 (the calm-decisions audit, Н1): the job made for the photo with money or a line typed since — «Отменить» deletes nothing, it asks', async () => {
    chats[WORK] = [{ id: 'false_w_41', chat: WORK, t: ago(3), me: false, type: 'image', text: '', ack: 0, from: { id: 'm@c.us' } }];
    reads.false_w_41 = oil({ plate: { emirate: 'SHJ', code: '2', number: '4466' }, make: 'Nissan', model: 'Sunny' });
    expect(await readGroupPhotos()).toBe(1);
    const n = notices[0];
    if (n.kind !== 'oil') throw new Error('no card');
    const typed = await addItem(n.orderId, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR' });
    expect(await n.undo!()).toEqual({ ask: { id: n.orderId, number: n.number } });
    await removeLines([typed.id]);
    await addPayment(n.orderId, { kind: 'prepayment', method: 'cash', amountFils: 5000 });
    expect(await n.undo!()).toEqual({ ask: { id: n.orderId, number: n.number } });
    expect(await db.payments.where('orderId').equals(n.orderId).count()).toBe(1);
    expect(await linesOf(n.orderId)).toHaveLength(1);
  });

  it('v1.110: a second photo of the same oil only fills the app’s own words in — the job goes whole, nothing asked', async () => {
    const plate = { emirate: 'SHJ', code: '2', number: '4477' };
    chats[WORK] = [{ id: 'false_w_42', chat: WORK, t: ago(9), me: false, type: 'image', text: '', ack: 0, from: { id: 'm@c.us' } }];
    reads.false_w_42 = oil({ plate, make: 'Nissan', model: 'Sunny', grade: '5W-30', litres: undefined });
    expect(await readGroupPhotos()).toBe(1);
    const n = notices[0];
    if (n.kind !== 'oil') throw new Error('no card');
    const was = (await linesOf(n.orderId))[0].detail;
    chats[WORK].push({ id: 'false_w_43', chat: WORK, t: ago(3), me: false, type: 'image', text: '', ack: 0, from: { id: 'm@c.us' } });
    reads.false_w_43 = oil({ plate, make: 'Nissan', model: 'Sunny', grade: '5W-30', litres: 4 });
    await readGroupPhotos();
    expect((await linesOf(n.orderId))[0].detail).not.toBe(was);
    expect(await n.undo!()).toBeUndefined();
    expect(await db.orders.get(n.orderId)).toBeUndefined();
  });

  it('not taken: not oil, not sure, no plate read whole, a new car not read sure enough, the garage’s own photo', async () => {
    chats[WORK] = [
      { id: 'false_w_5', chat: WORK, t: ago(9), me: false, type: 'image', text: '', ack: 0, from: { id: 'm@c.us' } },
      { id: 'false_w_6', chat: WORK, t: ago(8), me: false, type: 'image', text: '', ack: 0, from: { id: 'm@c.us' } },
      { id: 'false_w_7', chat: WORK, t: ago(7), me: false, type: 'image', text: '', ack: 0, from: { id: 'm@c.us' } },
      { id: 'false_w_8', chat: WORK, t: ago(6), me: false, type: 'image', text: '', ack: 0, from: { id: 'm@c.us' } },
      { id: 'true_w_9', chat: WORK, t: ago(5), me: true, type: 'image', text: 'Honda Civic · Q 54321 — in', ack: 3 },
    ];
    reads.false_w_5 = oil({ oil: 'none' });
    reads.false_w_6 = oil({ sure: 0.5 });
    reads.false_w_7 = oil({ plate: { emirate: '', code: 'Q', number: '54321' } });
    reads.false_w_8 = oil({ plate: { emirate: 'AJM', code: 'A', number: '999' }, sure: 0.8 });
    expect(await readGroupPhotos()).toBe(0);
    expect(await db.orders.count()).toBe(0);
    expect(asked[0].pieces.map((p) => p.photo)).toEqual(['false_w_5', 'false_w_6', 'false_w_7', 'false_w_8']);
  });

  it('a job whose invoice is out — nothing put, said only', async () => {
    const o = await civic();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'BRAKE PADS REPLACEMENT', unitPriceFils: 20000 });
    await quickInvoice(o.id);
    chats[WORK] = [{ id: 'false_w_10', chat: WORK, t: ago(5), me: false, type: 'image', text: '', ack: 0, from: { id: 'm@c.us' } }];
    reads.false_w_10 = oil();
    await db.orders.update(o.id, { stage: 'ready' });
    expect(await readGroupPhotos()).toBe(0);
    expect(await linesOf(o.id)).toHaveLength(1);
    expect(notices[0]).toMatchObject({ kind: 'oil', late: true });
    expect(notices[0].undo).toBeUndefined();
  });
});

describe('v1.80: the wash’s photos and prices', () => {
  it('the car’s job — «CAR WASH» at the wash’s price and its cost; a correction puts it right; not before the price is said', async () => {
    const o = await civic();
    chats[WASH] = [{ id: 'false_x_1', chat: WASH, t: ago(30), me: false, type: 'image', text: '', ack: 0, from: { id: 'w@c.us' } }];
    reads.false_x_1 = wash();
    // no price said yet — not asked
    expect(await readGroupPhotos()).toBe(0);
    expect(asked).toHaveLength(0);
    chats[WASH].push({ id: 'false_x_2', chat: WASH, t: ago(20), me: false, type: 'chat', text: 'فل وش 35', ack: 0, from: { id: 'w@c.us' } });
    heard = 0;
    expect(await readGroupPhotos()).toBe(1);
    const [line] = await linesOf(o.id);
    // the wash's 35 — the purchase; the customer's — +10 AED before VAT (the owner, 15/12)
    expect(line).toMatchObject({ titleEn: 'CAR WASH', detail: 'FULL WASH', unitPriceFils: 4500, costPriceFils: 3500, fromPhoto: { kind: 'wash', fils: 4500, cost: 3500 } });
    expect(line.unitGrossFils).toBeUndefined();
    expect(notices[0]).toMatchObject({ kind: 'wash', fils: 4500, cost: 3500 });
    expect(heard).toBe(0);
    expect(asked[0].pieces[0].words).toEqual(['W: فل وش 35']);
    // «why all 35?» — «30»: asked again, put right
    chats[WASH].push(
      { id: 'true_x_3', chat: WASH, t: ago(10), me: true, type: 'chat', text: 'Bro why all 35', ack: 3, quote: { id: 'false_x_1', type: 'image', text: '', me: false } },
      { id: 'false_x_4', chat: WASH, t: ago(9), me: false, type: 'chat', text: '30', ack: 0, from: { id: 'w@c.us' }, quote: { id: 'false_x_1', type: 'image', text: '', me: false } },
    );
    reads.false_x_1 = wash({ price: 30 });
    expect(await readGroupPhotos()).toBe(1);
    expect(await linesOf(o.id)).toHaveLength(1);
    expect((await linesOf(o.id))[0]).toMatchObject({ unitPriceFils: 4000, costPriceFils: 3000 });
  });

  it('a line the first v1.80 build put at the wash’s own price — the markup once; «Отменить» puts it back', async () => {
    const o = await civic();
    const old = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'CAR WASH', unitPriceFils: 2500, costPriceFils: 2500, fromPhoto: { kind: 'wash', chat: WASH, msg: 'false_x_0', at: new Date(ago(60)).toISOString(), fils: 2500 } });
    expect(await settleOldWashes()).toBe(1);
    expect(await db.items.get(old.id)).toMatchObject({ unitPriceFils: 3500, costPriceFils: 2500, fromPhoto: { fils: 3500, cost: 2500 } });
    expect(notices.at(-1)).toMatchObject({ kind: 'wash', fils: 3500, cost: 2500 });
    expect(await settleOldWashes()).toBe(0);
    await notices.at(-1)!.undo!();
    expect(await db.items.get(old.id)).toMatchObject({ unitPriceFils: 2500, costPriceFils: 2500 });
  });

  it('the markup set in «WhatsApp сам → Мойка» (+5) — the customer’s price with it', async () => {
    const o = await civic();
    await saveWaAuto('wash', { markup: 5 });
    chats[WASH] = [
      { id: 'false_x_9', chat: WASH, t: ago(30), me: false, type: 'image', text: '', ack: 0, from: { id: 'w@c.us' } },
      { id: 'false_x_10', chat: WASH, t: ago(29), me: false, type: 'chat', text: '40', ack: 0, from: { id: 'w@c.us' } },
    ];
    reads.false_x_9 = wash({ price: 40 });
    expect(await readGroupPhotos()).toBe(1);
    expect((await linesOf(o.id))[0]).toMatchObject({ unitPriceFils: 4500, costPriceFils: 4000 });
  });

  it('a wash line priced by hand keeps its price — the wash’s price is its cost; the car not in the base — nothing', async () => {
    const o = await civic();
    const own = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'SUV CAR WASH', unitPriceFils: 4500 });
    chats[WASH] = [
      { id: 'false_x_5', chat: WASH, t: ago(30), me: false, type: 'image', text: '', ack: 0, from: { id: 'w@c.us' } },
      { id: 'false_x_6', chat: WASH, t: ago(29), me: false, type: 'chat', text: '35 plus teist', ack: 0, from: { id: 'w@c.us' } },
      { id: 'false_x_7', chat: WASH, t: ago(20), me: false, type: 'image', text: '', ack: 0, from: { id: 'w@c.us' } },
      { id: 'false_x_8', chat: WASH, t: ago(19), me: false, type: 'chat', text: '40', ack: 0, from: { id: 'w@c.us' } },
    ];
    reads.false_x_5 = wash({ tax: 'plus', wash: '' });
    reads.false_x_7 = wash({ plate: { emirate: 'DXB', code: 'Z', number: '1' } });
    expect(await readGroupPhotos()).toBe(1);
    expect(await linesOf(o.id)).toHaveLength(1);
    expect((await db.items.get(own.id))!).toMatchObject({ unitPriceFils: 4500, costPriceFils: 3500 });
    expect(notices[0]).toMatchObject({ kind: 'wash', line: 'SUV CAR WASH' });
    await notices[0].undo!();
    expect((await db.items.get(own.id))!.costPriceFils).toBeUndefined();
  });
});
