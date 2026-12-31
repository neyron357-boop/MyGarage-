import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { discountTo, roundChoices } from '../domain/discount';
import type { PartAsk, Supplier } from '../domain/types';
import { askAbout, askedTogether, autopilotOf, lineAsks } from './autopilot';
import { removeEntry } from './entries';
import { addItem, updateItem } from './estimate';
import { handOver, leaveOnDebt, reopenJob, undoLeave } from './flow';
import { linkSplit, setOpeningBalances } from './ledger';
import { addExpense, addPayment, quickInvoice } from './money';
import { bundleAmountDue, checkIn, loadOrderBundle } from './orders';
import { saveSupplier } from './parts';
import { takeReadyPrice } from './priceBook';
import { ensureSeed } from './seed';
import { addTodo, doneTodos, dropTodo, restoreTodo } from './todos';
import { forgetAsks, waAsks } from './waConfirm';

/* v1.138 — package 4 of the audit of 30/12 («меньше касаний»). Made-up jobs, shops and numbers. */

const due = async (orderId: string) => bundleAmountDue((await loadOrderBundle(orderId))!);
const newJob = () => checkIn({ plate: { emirate: 'DXB', code: 'K', number: '34343' }, make: 'Nissan', model: 'Patrol', name: 'Saeed', phone: '050 765 4321', docLanguage: 'en', complaint: '', arrivedNow: true });
/** A part of 330.02 with VAT and work of 10.00. */
async function priced() {
  const o = await newJob();
  await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 31_430, vatRateBp: 500 });
  await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Repair', unitPriceFils: 1_000, vatRateBp: 0 });
  return o;
}

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(100_000, 0);
  forgetAsks(waAsks().map((a) => a.id));
});

describe('paid and handed over in one tap', () => {
  it('closed and paid; «Отменить» — the car and the debt are back as they were', async () => {
    const o = await priced();
    await quickInvoice(o.id);
    const before = (await db.orders.get(o.id))!;
    const p = await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: await due(o.id) });
    const u = await handOver(o.id);
    expect((await db.orders.get(o.id))!.stage).toBe('closed');
    expect(await undoLeave(u)).toBe(true);
    await removeEntry({ source: 'payment', id: p.id });
    const after = (await db.orders.get(o.id))!;
    expect(after.stage).toBe(before.stage);
    expect(after.closedAt).toBeUndefined();
    expect(await due(o.id)).toBe(34_002);
  });

  it('a debt signed before is open again with «Отменить»', async () => {
    const o = await priced();
    await quickInvoice(o.id);
    await leaveOnDebt(o.id, { amountFils: await due(o.id), dueDate: '2027-01-15', signature: new Blob(['s'], { type: 'image/png' }) });
    await reopenJob(o.id);
    const signed = (await db.debts.where('orderId').equals(o.id).toArray()).filter((d) => d.status === 'open').map((d) => d.id);
    expect(signed).toHaveLength(1);
    const p = await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: await due(o.id) });
    expect((await db.debts.get(signed[0]))!.status).toBe('paid');
    const u = { ...(await handOver(o.id)), writtenOff: signed };
    await undoLeave(u);
    await removeEntry({ source: 'payment', id: p.id });
    expect((await db.debts.get(signed[0]))!.status).toBe('open');
    expect(await due(o.id)).toBe(34_002);
  });

  it('not paid in full — the car does not go, nothing changes', async () => {
    const o = await priced();
    await quickInvoice(o.id);
    await expect(handOver(o.id)).rejects.toThrow();
    expect((await db.orders.get(o.id))!.stage).not.toBe('closed');
  });
});

describe('«Округлить» in the invoice window', () => {
  it('the round sums — not under what is paid', () => {
    expect(roundChoices(33_001)).toEqual([33_000, 30_000]);
    expect(roundChoices(33_001, 31_000)).toEqual([33_000]);
    expect(discountTo([], 100)).toBeUndefined();
  });

  it('the invoice comes to the sum picked, to the fils; the lines keep their prices', async () => {
    const o = await priced();
    const inv = await quickInvoice(o.id, { total: 34_000 });
    expect(inv.totalFils).toBe(34_000);
    expect(inv.lines.filter((l) => l.kind !== 'discount').map((l) => l.gross)).toEqual([33_002, 1_000]);
    expect(await due(o.id)).toBe(34_000);
  });

  it('refused — no discount is left on the job; a sum not under the total — no discount', async () => {
    const o = await priced();
    await expect(quickInvoice(o.id, { day: '2099-01-01', total: 34_000 })).rejects.toMatchObject({ code: 'err.futureDate' });
    expect((await db.items.where('orderId').equals(o.id).toArray()).some((i) => i.kind === 'discount')).toBe(false);
    expect((await quickInvoice(o.id, { total: 40_000 })).totalFils).toBe(34_002);
  });
});

describe('a part’s ready price', () => {
  it('from its cost — the price only; from an offer — its cost and the shop too; «Отменить» gives back what was', async () => {
    const o = await newJob();
    const a = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 0, costPriceFils: 10_000 });
    const was = await takeReadyPrice(a.id);
    expect(await db.items.get(a.id)).toMatchObject({ unitPriceFils: 12_000, costPriceFils: 10_000 });
    await updateItem(a.id, was!);
    expect((await db.items.get(a.id))!.unitPriceFils).toBe(0);

    const s = await saveSupplier({ name: 'Test Parts', phone: '050 111 2233' });
    const b = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE DISC', unitPriceFils: 0 });
    await db.items.update(b.id, { offers: [{ id: 'x', kind: 'oem', costFils: 30_000, supplierId: s.id }] });
    const had = await takeReadyPrice(b.id);
    expect(await db.items.get(b.id)).toMatchObject({ unitPriceFils: 33_000, costPriceFils: 30_000, supplierId: s.id, costBy: { offer: 'x', who: 'Test Parts' } });
    await updateItem(b.id, had!);
    const back = (await db.items.get(b.id))!;
    expect([back.unitPriceFils, back.costPriceFils, back.supplierId, back.costBy]).toEqual([0, undefined, undefined, undefined]);
    // a price already — nothing is moved
    await updateItem(b.id, { unitPriceFils: 5_000 });
    expect(await takeReadyPrice(b.id)).toBeUndefined();
  });
});

it('a receipt paid in parts goes on the job whole, and off it', async () => {
  const a = await newJob();
  const cat = (await db.expenseCategories.toCollection().first())!;
  const e = await addExpense({ date: '2026-12-30', categoryId: cat.id, amountFils: 50_000, vatFils: 0, method: 'cash', note: '', parts: [{ method: 'cash', amountFils: 30_000 }, { method: 'card', amountFils: 20_000 }] });
  const at = async () => (await db.expenses.toArray()).map((x) => x.orderId);
  await linkSplit(e.id, { orderId: a.id });
  expect(await at()).toEqual([a.id, a.id]);
  // one of them moved by hand since — it stays where it was put
  await db.expenses.update((await db.expenses.toArray()).find((x) => x.id !== e.id)!.id, { orderId: 'another' });
  await linkSplit(e.id, {});
  expect((await db.expenses.get(e.id))!.orderId).toBeUndefined();
  expect((await at()).filter(Boolean)).toEqual(['another']);
});

describe('silent shops — whom else to ask', () => {
  it('never one asked about the part already; a queue on them goes on by itself', async () => {
    const o = await newJob();
    const i = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 0 });
    const shops: Supplier[] = [];
    for (const n of [1, 2, 3, 4, 5]) shops.push(await saveSupplier({ name: `Shop ${n}`, phone: `050 111 000${n}` }));
    const ask: PartAsk = { id: 'a', supplierId: shops[0].id, phone: '971501110001', at: new Date(Date.now() - 3 * 86_400_000).toISOString(), items: [i.id], text: '', via: 'link' };
    await db.orders.update(o.id, { asks: [ask] });
    expect((await autopilotOf(o.id))!.step).toBe('wait');
    const v = (await lineAsks(o.id)).who.get(i.id)!;
    expect(v).toHaveLength(3);
    expect(v.map((x) => x.id)).not.toContain(shops[0].id);
    const turn = (at: number) => ({ asks: [ask, { ...ask, id: 'b', key: 'kb', supplierId: shops[1].id, phone: '971501110002', at: new Date(at).toISOString() }], askTurns: [{ id: 't', at: ask.at, min: 20, parts: [i.id], steps: [{ supplierId: shops[1].id, ask: 'b', key: 'kb', phone: '971501110002' }], seen: [] }] });
    await db.orders.update(o.id, turn(Date.now() + 600_000));
    const going = await lineAsks(o.id);
    expect([going.busy.has(i.id), going.who.size]).toEqual([true, 0]);
    // the queue has asked everyone, nobody named a price — whom else (not the two of the queue)
    await db.orders.update(o.id, turn(Date.now() - 2 * 86_400_000));
    const q = await lineAsks(o.id);
    expect(q.busy.has(i.id)).toBe(false);
    expect(q.who.get(i.id)!.map((x) => x.id).sort()).toEqual(shops.slice(2).map((s) => s.id).sort());
    // asked a minute ago — waited for
    await db.orders.update(o.id, { askTurns: [], asks: [{ ...ask, at: new Date().toISOString() }] });
    const w = await lineAsks(o.id);
    expect(w.who.size).toBe(0);
    expect(w.next).toBeGreaterThan(Date.now());
    await expect(askAbout(o.id, i.id)).rejects.toMatchObject({ code: 'autopilot.nothingToAsk' });
  });

  it('v1.152: by the part itself — a silent one offers its shops, one just asked waits, a new one is asked with the silent one', async () => {
    const o = await newJob();
    const add = (titleEn: string) => addItem(o.id, { kind: 'part', block: 'A', titleEn, unitPriceFils: 0 });
    const [pads, disc, belt, wash] = [await add('FRONT BRAKE PADS'), await add('BRAKE DISC'), await add('FAN BELT'), await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'CAR WASH', unitPriceFils: 0 })];
    const shops: Supplier[] = [];
    for (const n of [1, 2]) shops.push(await saveSupplier({ name: `Shop ${n}`, phone: `050 222 000${n}` }));
    // nobody asked, not a request's job: nothing is offered
    expect((await lineAsks(o.id)).who.size).toBe(0);
    const ask = (id: string, ago: number, items: string[]): PartAsk => ({ id, supplierId: shops[0].id, phone: '971502220001', at: new Date(Date.now() - ago).toISOString(), items, text: '', via: 'link' });
    await db.orders.update(o.id, { asks: [ask('a', 3 * 86_400_000, [pads.id]), ask('b', 60_000, [disc.id])] });
    const l = await lineAsks(o.id);
    expect([...l.who.keys()].sort()).toEqual([pads.id, belt.id].sort());
    // the silent one — not of the shop that was asked; the new one — of both
    expect(l.who.get(pads.id)!.map((x) => x.id)).toEqual([shops[1].id]);
    expect(l.who.get(belt.id)).toHaveLength(2);
    const items = await db.items.where('orderId').equals(o.id).toArray();
    expect(askedTogether(l, items, pads.id).map((i) => i.id)).toEqual([pads.id, belt.id]);
    expect(askedTogether(l, items, wash.id).map((i) => i.id)).not.toContain(disc.id);
  });
});

describe('«Отметить все»', () => {
  it('the open ones only; «Отменить» brings back exactly those', async () => {
    const [a, b, c] = [await addTodo('Call the shop'), await addTodo('Send the photo'), await addTodo('Buy oil')];
    await dropTodo(c.id);
    const was = await doneTodos([a.id, b.id, c.id, 'nobody']);
    expect(was.map((x) => x.id)).toEqual([a.id, b.id]);
    expect((await db.todos.get(a.id))!).toMatchObject({ doneBy: 'hand' });
    expect((await db.todos.get(c.id))!.doneAt).toBeUndefined();
    for (const x of was) await restoreTodo(x);
    expect((await db.todos.get(b.id))!.doneAt).toBeUndefined();
  });
});
