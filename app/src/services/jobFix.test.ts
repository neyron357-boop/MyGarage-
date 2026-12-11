import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { statementOf } from '../domain/account';
import { activeInvoice, invoicePaidAt } from '../domain/invoice';
import { jobProfit } from '../domain/profit';
import { nameNear } from '../domain/sameName';
import type { Plate } from '../domain/types';
import { customerAccount } from './account';
import { createCustomer, createVehicle } from './customers';
import { loadDebtors } from './debts';
import { removeEntry } from './entries';
import { addItem } from './estimate';
import { amendInvoice, approveAll, canWriteOffRest, leaveOnDebt, reopenJob, statusOf, undoRestOff, writeOffRest } from './flow';
import { setJobNewVehicle, setJobVehicle, undoJobVehicle, visitCarPhotos } from './jobCar';
import { setOpeningBalances } from './ledger';
import { addMedia } from './media';
import { addPayment, cashState, quickInvoice } from './money';
import { bundleAmountDue, changeStage, createOrder, loadOrderBundle, setJobCustomer } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.69 — the owner, 11/12: (1) the job's car was another car — its plate is already in the base, and the car's card would not
 * take it: the job goes to that car, the car it was on stays as it was; (2) the job's customer changed to a new person, the one it
 * had stays as they were; (3) «5000 + VAT 250, paid 5000 cash, 250 not paid at all — the invoice paid, nothing in the cash, not a
 * debt». Made-up people and cars.
 */

const plate = (number: string): Plate => ({ emirate: 'DXB', code: 'K', number });
const signature = () => new Blob(['sig'], { type: 'image/png' });
const due = async (orderId: string) => bundleAmountDue((await loadOrderBundle(orderId))!);

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`jobfix-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(100_000, 0);
});

async function person(name: string, phone = '') {
  return createCustomer({ name, phone, preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
}

/** A job of 5,000 + VAT 5 % = 5,250, invoiced. */
async function invoiced(customerId?: string) {
  const c = customerId ? (await db.customers.get(customerId))! : await person('Rashid');
  const car = await createVehicle(c.id, { plate: plate(String(10000 + Math.floor(Math.random() * 89999))), make: 'Nissan', model: 'Patrol' });
  const o = await createOrder({ customerId: c.id, vehicleId: car.id, complaint: '', arrivedNow: true });
  await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'ENGINE REPAIR', unitPriceFils: 500_000, vatRateBp: 500 });
  await approveAll(o.id);
  await quickInvoice(o.id);
  return { o, c, car };
}

describe('v1.69: the rest of the invoice let go — paid, not in the cash, not a debt', () => {
  it('5,250 invoiced, 5,000 paid in cash, 250 let go: the invoice is paid, the cash has 5,000, nobody owes', async () => {
    const { o, c } = await invoiced();
    expect(await due(o.id)).toBe(525_000);
    const cashBefore = (await cashState()).expected;
    const b0 = (await loadOrderBundle(o.id))!;
    expect(canWriteOffRest(b0)).toBe(false); // nothing paid yet — that is «Без оплаты», not this
    expect(canWriteOffRest(b0, 500_000)).toBe(true); // paid in the same tap
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 500_000 });
    const u = await writeOffRest(o.id);
    const b = (await loadOrderBundle(o.id))!;
    expect(b.order.waived).toMatchObject({ fils: 25_000, via: 'rest' });
    expect(await due(o.id)).toBe(0);
    // Nothing for the 250 in the cash.
    expect((await cashState()).expected - cashBefore).toBe(500_000);
    // The invoice is paid (its PDF has the PAID stamp).
    expect(invoicePaidAt(activeInvoice(b.invoices)!, b.invoices, b.payments, b.order)).toBeTruthy();
    // Not a debt, and the car waits to be given out, as after a payment in full.
    expect((await loadDebtors()).some((d) => d.customer.id === c.id)).toBe(false);
    expect(b.order.stage).toBe('ready');
    expect(statusOf(b).kind).toBe('pickUp');
    // The money did not come: the profit counts 5,000.
    expect(jobProfit({ order: b.order, items: b.items, invoices: b.invoices, expenses: [] }).revenue).toBe(500_000);
    // Given out: closed, and said so — paid.
    await changeStage(o.id, 'closed');
    const closed = (await loadOrderBundle(o.id))!;
    expect(closed.order.stage).toBe('closed');
    expect(statusOf(closed).how).toBe('paid');
    // The statement: the invoice PAID — 5,000 cash and 250 written off.
    const acc = (await customerAccount(c.id, { issued: true }))!;
    const day = acc.lines[0].date;
    const s = statementOf(acc.lines, acc.payments, day, day, '9999-12-31');
    expect(s.lines[0].status).toBe('paid');
    expect(s.dueFils).toBe(0);
    expect(s.payments.find((p) => p.off)?.amountFils).toBe(25_000);
    // …and «Отменить» is gone once it moved (closed by hand since).
    expect(await undoRestOff(u)).toBe(false);
    // The hand-over taken back (`reopenJob`): still paid — the rest stays let go.
    await reopenJob(o.id);
    expect(await due(o.id)).toBe(0);
    expect((await db.orders.get(o.id))!.waived?.via).toBe('rest');
  });

  it('the invoice changed (a credit note): the new one is owed as it stands', async () => {
    const { o } = await invoiced();
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 500_000 });
    await writeOffRest(o.id);
    await amendInvoice(o.id);
    expect((await db.orders.get(o.id))!.waived).toBeUndefined();
  });

  it('«Отменить»: owed again, as before', async () => {
    const { o } = await invoiced();
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 500_000 });
    const u = await writeOffRest(o.id);
    expect(await undoRestOff(u)).toBe(true);
    expect((await db.orders.get(o.id))!.waived).toBeUndefined();
    expect(await due(o.id)).toBe(25_000);
    expect(await undoRestOff(u)).toBe(false);
  });

  it('a car gone on credit: the rest let go closes it, the signed debt is written off; «Отменить» — gone on credit again', async () => {
    const { o, c } = await invoiced();
    await addPayment(o.id, { kind: 'payment', method: 'card', amountFils: 300_000 });
    await leaveOnDebt(o.id, { amountFils: 225_000, dueDate: '2026-12-31', signature: signature() });
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 200_000 });
    const u = await writeOffRest(o.id);
    const b = (await loadOrderBundle(o.id))!;
    expect(b.order.stage).toBe('closed');
    expect(b.debts[0].status).toBe('written_off');
    expect((await loadDebtors()).some((d) => d.customer.id === c.id)).toBe(false);
    expect(await undoRestOff(u)).toBe(true);
    const back = (await loadOrderBundle(o.id))!;
    expect(back.order.stage).toBe('delivered');
    expect(back.debts[0].status).toBe('open');
    expect(await due(o.id)).toBe(25_000);
  });

  it('its payment taken back: let go without payment, not «paid»', async () => {
    const { o } = await invoiced();
    const p = await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 500_000 });
    await writeOffRest(o.id);
    await removeEntry({ source: 'payment', id: p.id });
    const b = (await loadOrderBundle(o.id))!;
    expect(b.order.waived?.via).toBeUndefined();
    expect(b.order.waived?.fils).toBe(525_000);
    expect(invoicePaidAt(activeInvoice(b.invoices)!, b.invoices, b.payments, b.order)).toBeUndefined();
  });
});

describe('v1.69: the job put on another car — the car it was on stays as it was', () => {
  it('another car of the base (by its plate): the job, its photos of this visit and its customer go there', async () => {
    const x = await person('Wrong Owner', '0501112233');
    const y = await person('Right Owner', '0504445566');
    const carA = await createVehicle(x.id, { plate: plate('11111'), make: 'Toyota', model: 'Camry' });
    const carB = await createVehicle(y.id, { plate: plate('22222'), make: 'Toyota', model: 'Corolla' });
    const old = await createOrder({ customerId: x.id, vehicleId: carA.id, complaint: '', arrivedNow: true });
    await db.orders.update(old.id, { arrivedAt: '2026-01-05T08:00:00.000Z', createdAt: '2026-01-05T08:00:00.000Z' });
    const earlier = await addMedia({ ownerType: 'vehicle', ownerId: carA.id, slot: 'cover', file: new Blob([new Uint8Array(4000)], { type: 'image/jpeg' }), compress: false });
    await db.media.update(earlier.id, { createdAt: '2026-01-05T09:00:00.000Z' });
    const o = await createOrder({ customerId: x.id, vehicleId: carA.id, complaint: 'NOISE', arrivedNow: true });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'BRAKE PADS', unitPriceFils: 20_000 });
    const today = await addMedia({ ownerType: 'vehicle', ownerId: carA.id, slot: 'cover', file: new Blob([new Uint8Array(4000)], { type: 'image/jpeg' }), compress: false });
    expect((await visitCarPhotos(o.id)).map((m) => m.id)).toEqual([today.id]);

    const u = await setJobVehicle(o.id, carB.id, { customer: true, photos: true });
    const job = (await db.orders.get(o.id))!;
    expect(job.vehicleId).toBe(carB.id);
    expect(job.customerId).toBe(y.id);
    expect(job.carSetAt).toBeTruthy();
    expect((await db.media.get(today.id))!.ownerId).toBe(carB.id);
    // The car it was on: as it was — its plate, its owner, its earlier visit and photo.
    const a = (await db.vehicles.get(carA.id))!;
    expect(a.plate.number).toBe('11111');
    expect(a.customerId).toBe(x.id);
    expect((await db.orders.get(old.id))!.vehicleId).toBe(carA.id);
    expect((await db.media.get(earlier.id))!.ownerId).toBe(carA.id);
    expect((await db.customers.get(x.id))!.name).toBe('Wrong Owner');
    expect((await db.events.where('orderId').equals(o.id).toArray()).some((e) => e.type === 'car_changed')).toBe(true);

    expect(await undoJobVehicle(u)).toBe(true);
    const back = (await db.orders.get(o.id))!;
    expect(back.vehicleId).toBe(carA.id);
    expect(back.customerId).toBe(x.id);
    expect((await db.media.get(today.id))!.ownerId).toBe(carA.id);
  });

  it('the job’s customer kept when asked', async () => {
    const x = await person('Fleet Co');
    const y = await person('Other');
    const carA = await createVehicle(x.id, { plate: plate('33333'), make: 'Kia', model: 'Rio' });
    const carB = await createVehicle(y.id, { plate: plate('44444'), make: 'Kia', model: 'Pegas' });
    const o = await createOrder({ customerId: x.id, vehicleId: carA.id, complaint: '', arrivedNow: true });
    await setJobVehicle(o.id, carB.id, { customer: false });
    const job = (await db.orders.get(o.id))!;
    expect(job.vehicleId).toBe(carB.id);
    expect(job.customerId).toBe(x.id);
    expect((await db.vehicles.get(carB.id))!.customerId).toBe(y.id);
  });

  it('a new car for the job: the old one stays; a plate that is another car’s is refused; «Отменить» takes the new car away', async () => {
    const x = await person('Owner');
    const carA = await createVehicle(x.id, { plate: plate('55555'), make: 'Honda', model: 'Civic' });
    await createVehicle(x.id, { plate: plate('66666'), make: 'Honda', model: 'Accord' });
    const o = await createOrder({ customerId: x.id, vehicleId: carA.id, complaint: '', arrivedNow: true });
    await expect(setJobNewVehicle(o.id, { plate: plate('66666'), make: 'Honda', model: 'Accord' })).rejects.toMatchObject({ code: "err.plateExists" });
    const u = await setJobNewVehicle(o.id, { plate: plate('77777'), make: 'Honda', model: 'CR-V' });
    const job = (await db.orders.get(o.id))!;
    const made = (await db.vehicles.get(job.vehicleId))!;
    expect(made.plate.number).toBe('77777');
    expect(made.customerId).toBe(x.id);
    expect((await db.vehicles.get(carA.id))!.plate.number).toBe('55555');
    expect(await undoJobVehicle(u)).toBe(true);
    expect((await db.orders.get(o.id))!.vehicleId).toBe(carA.id);
    expect(await db.vehicles.get(made.id)).toBeUndefined();
  });
});

describe('v1.69: a new customer for the job — the one it had stays as they were', () => {
  it('their car with visits of theirs stays theirs; the job goes to the new person', async () => {
    const x = await person('Ahmed', '0501234567');
    const car = await createVehicle(x.id, { plate: plate('88888'), make: 'Lexus', model: 'LX' });
    await createOrder({ customerId: x.id, vehicleId: car.id, complaint: '', arrivedNow: true });
    const o = await createOrder({ customerId: x.id, vehicleId: car.id, complaint: '', arrivedNow: true });
    const z = await person('Salim', '0559876543');
    await setJobCustomer(o.id, z.id, { keepOwner: true });
    expect((await db.orders.get(o.id))!.customerId).toBe(z.id);
    expect((await db.vehicles.get(car.id))!.customerId).toBe(x.id);
    expect((await db.customers.get(x.id))!.name).toBe('Ahmed');
  });

  it('a car of this job alone goes with it', async () => {
    const x = await person('Typed Wrong', '0501230000');
    const car = await createVehicle(x.id, { plate: plate('99999'), make: 'Mazda', model: '6' });
    const o = await createOrder({ customerId: x.id, vehicleId: car.id, complaint: '', arrivedNow: true });
    const z = await person('Real One', '0551230000');
    await setJobCustomer(o.id, z.id, { keepOwner: true });
    expect((await db.vehicles.get(car.id))!.customerId).toBe(z.id);
  });

  it('nameNear: a fix of a name, not another person', () => {
    expect(nameNear('Ahmed Ali', 'Ahmad Ali')).toBe(true);
    expect(nameNear('Ahmed', 'Ahmed Ali')).toBe(true);
    expect(nameNear('', 'Salim')).toBe(true);
    expect(nameNear('Ahmed Ali', 'Salim Khan')).toBe(false);
    expect(nameNear('Desert Logistics', 'Gulf Trading')).toBe(false);
  });
});
