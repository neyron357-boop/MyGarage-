import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { createCustomer } from './customers';
import { addItem } from './estimate';
import { amendInvoice, approveAll, dropLine } from './flow';
import { checkIn } from './orders';
import { ensureSeed } from './seed';
import {
  addShelfProduct,
  countShelf,
  countShelfRow,
  keysOnShelf,
  loadShelf,
  restockSeen,
  restockShelf,
  setLineShelf,
  shelfForJob,
  shelfLefts,
  shelfProducts,
  undoShelfMoves,
} from './shelf';
import { loadStock, stockForJob } from './stock';
import { addExpense, quickInvoice } from './money';
import { computeReport } from '../domain/reports';
import { dubaiDate } from '../domain/dates';

/* v1.78: the standing stock at work — oils and filters onto the shelf, off it at the invoice. Every product, car and customer is made up. */

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
});

async function job(plate = '12345', model = 'Corolla') {
  const c = await createCustomer({ name: 'Omar Test', phone: '050 765 4321', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  return checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number: plate }, make: 'Toyota', model, name: c.name, phone: c.phone, docLanguage: 'en', complaint: '', arrivedNow: true });
}
async function shelf() {
  const oil = await addShelfProduct({ name: 'SAMPLELUBE ULTRA 5W-30 4L', role: 'engineOil', brand: 'SAMPLELUBE' });
  const filter = await addShelfProduct({ name: 'OIL FILTER SF-7741', role: 'oilFilter', brand: 'SAMPLEFILT', partNumber: 'SF-7741', make: 'Toyota', model: 'Corolla' });
  await countShelf(oil.id, 20);
  await countShelf(filter.id, 6);
  return { oil, filter };
}
const left = async (id: string) => (await shelfLefts(await shelfProducts())).get(id);

describe('v1.78: a product of the shelf', () => {
  it('its grade and can from its name; a count — the difference as a move; an arrival — keyed once', async () => {
    const { oil } = await shelf();
    expect(oil).toMatchObject({ role: 'engineOil', grade: '5W-30', packL: 4, qty: 0 });
    expect(await left(oil.id)).toBe(20);
    const m = await countShelf(oil.id, 18.5);
    expect(m.qty).toBe(-1.5);
    expect(await left(oil.id)).toBe(18.5);
    const a = await restockShelf(oil.id, 16, { key: 'paper:p1:0', costFils: 2250 });
    expect(await restockShelf(oil.id, 16, { key: 'paper:p1:0' })).toMatchObject({ id: a.id });
    expect(await left(oil.id)).toBe(34.5);
    expect((await db.stock.get(oil.id))?.costFils).toBe(2250);
    expect([...(await keysOnShelf(['paper:p1:0', 'paper:p1:1']))]).toEqual(['paper:p1:0']);
    await undoShelfMoves([a.id, m.id]);
    expect(await left(oil.id)).toBe(20);
  });
  it('the one-off parts of v1.24 do not see it: not on «Склад»\'s parts, never offered to «Взять»', async () => {
    await shelf();
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'OIL FILTER', unitPriceFils: 2500 });
    expect((await loadStock()).length).toBe(0);
    expect((await stockForJob(o.id)).size).toBe(0);
  });
});

describe('v1.78: an oil change takes its oil and filter off the shelf at the invoice', () => {
  it('planned by the car before; out at «Готово»; refused after — given back; the next time this car — its own', async () => {
    const { oil, filter } = await shelf();
    const o = await job();
    const change = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'ENGINE OIL CHANGE + FILTER (10K)', unitPriceFils: 15000 });
    const plan = await shelfForJob(o.id);
    expect(plan?.plan.map((u) => [u.role, u.id, u.qty, u.from])).toEqual([
      ['engineOil', oil.id, 4, 'only'],
      ['oilFilter', filter.id, 1, 'fit'],
    ]);
    // the manager says the litres
    await setLineShelf(change.id, 'engineOil', { id: oil.id, qty: 4.5 });
    // nothing goes before the invoice
    expect(await left(oil.id)).toBe(20);
    await approveAll(o.id);
    await quickInvoice(o.id, { shelf: true });
    expect(await left(oil.id)).toBe(15.5);
    expect(await left(filter.id)).toBe(5);
    const kept = (await db.items.get(change.id))?.shelf ?? [];
    expect(kept.map((u) => [u.role, u.qty, u.by, !!u.out])).toEqual([
      ['engineOil', 4.5, 'hand', true],
      ['oilFilter', 1, 'app', true],
    ]);

    // the invoice amended, the line dropped — the shelf gets it back by itself
    await amendInvoice(o.id);
    await dropLine(change.id);
    expect(await left(oil.id)).toBe(20);
    expect(await left(filter.id)).toBe(6);
  });
  it('the same car again — the litres it took last time; an import (no `shelf`) takes nothing', async () => {
    const { oil } = await shelf();
    const o = await job();
    const a = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'ENGINE OIL CHANGE + FILTER (10K)', unitPriceFils: 15000 });
    await setLineShelf(a.id, 'engineOil', { id: oil.id, qty: 3.7 });
    await approveAll(o.id);
    await quickInvoice(o.id, { shelf: true });
    const o2 = await checkIn({ vehicleId: o.vehicleId, customerId: o.customerId, docLanguage: 'en', complaint: '', arrivedNow: true } as Parameters<typeof checkIn>[0]);
    await addItem(o2.id, { kind: 'labor', block: 'A', titleEn: 'ENGINE OIL CHANGE + FILTER (10K)', unitPriceFils: 15000 });
    const plan = await shelfForJob(o2.id);
    expect(plan?.plan.find((u) => u.role === 'engineOil')).toMatchObject({ id: oil.id, qty: 3.7, from: 'car', litres: 'car' });
    await approveAll(o2.id);
    await quickInvoice(o2.id);
    expect(await left(oil.id)).toBe(16.3);
  });
  it('«не с полки» — nothing taken for that role', async () => {
    const { oil, filter } = await shelf();
    const o = await job();
    const change = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'ENGINE OIL CHANGE + FILTER', unitPriceFils: 15000 });
    await setLineShelf(change.id, 'oilFilter', 'off');
    await approveAll(o.id);
    await quickInvoice(o.id, { shelf: true });
    expect(await left(oil.id)).toBe(16);
    expect(await left(filter.id)).toBe(6);
  });
});

describe('v1.78: the stocktaking and the arrivals', () => {
  it('a product on two shelves is counted once, whole; a new one is made of what was read', async () => {
    const { oil } = await shelf();
    const seen = { name: 'SAMPLELUBE ULTRA 5W-30 4L', brand: 'SAMPLELUBE', role: 'engineOil' as const, grade: '5W-30', packL: 4, count: 3 };
    const one = await countShelfRow([{ seen }], {}, 'Shelf 1');
    expect(one.counted[oil.id]).toBe(12);
    expect(await left(oil.id)).toBe(12);
    const two = await countShelfRow([{ seen: { ...seen, count: 2, openL: 1.5 } }, { seen: { name: 'COOLANT GREEN 5L', role: 'coolant', packL: 5, count: 2 } }], one.counted, 'Shelf 2');
    expect(two.counted[oil.id]).toBe(21.5);
    expect(await left(oil.id)).toBe(21.5);
    expect(two.made).toHaveLength(1);
    const coolant = await db.stock.get(two.made[0]);
    expect(coolant).toMatchObject({ role: 'coolant', packL: 5, place: 'Shelf 2' });
    expect(await left(coolant!.id)).toBe(10);
    // «Отменить» — the shelf's counts and the product it made
    await undoShelfMoves(two.moves, two.made);
    expect(await left(oil.id)).toBe(12);
    expect((await db.stock.get(coolant!.id))?.goneAt).toBeDefined();
  });
  it('an arrival off a paper: each line once; its cost a litre\'s', async () => {
    const { oil } = await shelf();
    const rows = [{ seen: { name: 'SAMPLELUBE ULTRA 5W-30 4L', brand: 'SAMPLELUBE', role: 'engineOil' as const, packL: 4, count: 6, costFils: 9000 }, key: 'paper:p9:0' }];
    const a = await restockSeen(rows);
    expect(await left(oil.id)).toBe(44);
    expect((await db.stock.get(oil.id))?.costFils).toBe(2250);
    await restockSeen(rows);
    expect(await left(oil.id)).toBe(44);
    await undoShelfMoves(a.moves, a.made);
    expect(await left(oil.id)).toBe(20);
  });
  it('the shelf as «Склад» shows it: what is left, the low first', async () => {
    const { oil, filter } = await shelf();
    await countShelf(filter.id, 0);
    const rows = await loadShelf();
    expect(rows.map((r) => [r.part.id, r.left, r.pace.low])).toEqual([
      [filter.id, 0, true],
      [oil.id, 20, false],
    ]);
  });
});

describe('v1.78: the report — the shelf\'s purchase is not a job\'s part to look for', () => {
  it('a «Запчасти» expense put onto the shelf is not «без заказа»; another one is', async () => {
    const { oil } = await shelf();
    const parts = (await db.expenseCategories.toArray()).find((c) => c.code === 'parts')!;
    const day = dubaiDate();
    const forShelf = await addExpense({ date: day, categoryId: parts.id, amountFils: 37800, vatFils: 1800, method: 'cash', vendor: 'SAMPLE LUBES', note: '' });
    const loose = await addExpense({ date: day, categoryId: parts.id, amountFils: 10500, vatFils: 500, method: 'cash', vendor: 'SAMPLE PARTS', note: '' });
    await restockShelf(oil.id, 16, { expenseId: forShelf.id });
    const stockExpenseIds = (await db.stockMoves.toArray()).map((m) => m.expenseId).filter((x): x is string => !!x);
    const r = computeReport({ from: day, to: day, orders: [], invoices: [], items: [], expenses: await db.expenses.toArray(), payments: [], closings: [], partsCategoryId: parts.id, stockExpenseIds });
    expect(r.partsLoose.ids).toEqual([loose.id]);
    expect(r.expensesGross).toBe(48300);
  });
});
