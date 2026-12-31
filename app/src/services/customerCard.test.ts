import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { arrivedFromCard, loadCustomerCard } from './customerCard';
import { addItem, sendVersion } from './estimate';
import { approveAll, archiveJob, closeUnpaid, handOver, leaveOnDebt, repriceLine, setBoardStatus, undoLeave } from './flow';
import { duplicateJob } from './jobCopy';
import { logMessage } from './messages';
import { addPayment, quickInvoice } from './money';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/* v1.149 (the owner: «Номер 16 вариант 1» — «Сначала то, что сейчас»): what the customer's card reads. Made-up people and cars. */
const PHONE = '+971500000016';
async function job(o: { number: string; customerId?: string; phone?: string; booked?: boolean; make?: string; vehicleId?: string }) {
  return checkIn({
    plate: { emirate: 'DXB', code: 'T', number: o.number },
    make: o.make ?? 'Mitsubishi',
    model: 'Lancer',
    name: 'Test Customer',
    phone: o.phone ?? PHONE,
    docLanguage: 'en',
    complaint: 'Brake noise',
    vehicleId: o.vehicleId,
    arrivedNow: !o.booked,
    ...(o.booked ? { bookedFor: new Date().toISOString() } : {}),
  });
}
const priced = (orderId: string, unitPriceFils = 20000) => addItem(orderId, { kind: 'labor', block: 'A', titleEn: 'Diagnostics', unitPriceFils });
const card = async (id: string) => (await loadCustomerCard(id))!;

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

describe('the customer’s card', () => {
  it('nobody — nothing', async () => expect(await loadCustomerCard('no-such')).toBeNull());

  it('a car in the garage goes through its steps; gone — it is the last visit', async () => {
    const o = await job({ number: '10016' });
    const step = async () => (await card(o.customerId)).now[0]?.step;
    expect(await step()).toBe('add');
    const line = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Brake pads', unitPriceFils: 0 });
    expect((await card(o.customerId)).now[0]).toMatchObject({ step: 'price', unpriced: 1 });
    await db.items.update(line.id, { unitPriceFils: 30000 });
    expect(await step()).toBe('toClient');
    await sendVersion(o.id, { via: 'whatsapp' });
    expect(await step()).toBe('remind');
    await approveAll(o.id);
    expect(await step()).toBe('finish');
    const inv = await quickInvoice(o.id);
    expect(await step()).toBe('pay');
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
    expect(await step()).toBe('collect');
    // told the car is ready — the keys are next
    await logMessage({ orderId: o.id, customerId: o.customerId, channel: 'whatsapp', template: 'pickUp', language: 'en', text: 'ready' });
    expect(await step()).toBe('handOver');
    const u = await handOver(o.id);
    const after = await card(o.customerId);
    expect([after.now.length, after.visits.length, after.visits[0].dueFils, after.invoicedFils]).toEqual([0, 1, 0, inv.totalFils]);
    expect(after.visits[0].b.items).toHaveLength(1);
    expect(await undoLeave(u)).toBe(true);
    expect(await step()).toBe('handOver');
  });

  it('the invoice’s own message says ready only once the car is — an unpaid one keeps «Оплата»', async () => {
    const o = await job({ number: '10017' });
    await priced(o.id);
    await approveAll(o.id);
    await quickInvoice(o.id);
    await logMessage({ orderId: o.id, customerId: o.customerId, channel: 'whatsapp', template: 'carReady', language: 'en', text: 'ready' });
    expect((await card(o.customerId)).now[0].step).toBe('pay');
  });

  it('gone on credit: a visit with its debt, and the debt on the card; written off by «Без оплаты» — none', async () => {
    const o = await job({ number: '10018' });
    await priced(o.id);
    await approveAll(o.id);
    const inv = await quickInvoice(o.id);
    await leaveOnDebt(o.id, { amountFils: inv.totalFils, dueDate: '2030-12-01', signature: new Blob(['sig'], { type: 'image/png' }) });
    let c = await card(o.customerId);
    expect([c.now.length, c.visits[0].dueFils, c.line.owesFils, c.line.lateDays]).toEqual([0, inv.totalFils, inv.totalFils, 0]);
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
    c = await card(o.customerId);
    expect([c.visits[0].dueFils, c.line.owesFils]).toEqual([0, 0]);

    const p = await job({ number: '10019', phone: '+971500000019' });
    await priced(p.id);
    await approveAll(p.id);
    await quickInvoice(p.id);
    await closeUnpaid(p.id);
    c = await card(p.customerId);
    expect([c.now.length, c.visits[0].dueFils, c.line.owesFils]).toEqual([0, 0, 0]);
  });

  it('several cars here: the manager’s move on top; one taken off the board is not «now»', async () => {
    const a = await job({ number: '10021' });
    await priced(a.id);
    await sendVersion(a.id, { via: 'whatsapp' });
    const b = await job({ number: '10022', make: 'Kia' });
    await priced(b.id, 0);
    const c = await job({ number: '10023', make: 'Honda' });
    expect(new Set([a.customerId, b.customerId, c.customerId]).size).toBe(1);
    await archiveJob(c.id, true);
    const k = await card(a.customerId);
    expect(k.now.map((x) => x.b.order.id)).toEqual([b.id, a.id]);
    expect(k.visits.map((x) => x.b.order.id)).toEqual([c.id]);
    expect(k.cars).toHaveLength(3);
  });

  it('no phone — he is not reminded from here', async () => {
    const o = await job({ number: '10024', phone: '' });
    await priced(o.id);
    await sendVersion(o.id, { via: 'whatsapp' });
    expect((await card(o.customerId)).now[0].step).toBe('open');
  });

  it('v1.154.1: something new beside the quote he has — it goes to him, he is not reminded of the old sum', async () => {
    const o = await job({ number: '10026' });
    const first = await priced(o.id);
    await sendVersion(o.id, { via: 'whatsapp' });
    const now = async () => (await card(o.customerId)).now[0];
    expect((await now()).step).toBe('remind');
    const more = await priced(o.id, 0);
    expect(await now()).toMatchObject({ step: 'price', unpriced: 1 });
    await db.items.update(more.id, { unitPriceFils: 30000 });
    expect((await now()).step).toBe('toClient');
    await sendVersion(o.id, { via: 'whatsapp' });
    expect((await now()).step).toBe('remind');
    // a waiting line priced anew is new to him too
    await repriceLine(first.id, 25000, 'send');
    expect((await now()).step).toBe('toClient');
  });

  it('v1.154.1: the car left with the original — he is not called to come for its copy; said to be here — he is', async () => {
    const o = await job({ number: '10027' });
    await priced(o.id);
    const copy = await duplicateJob(o.id);
    const pay = async (id: string) => {
      await approveAll(id);
      const inv = await quickInvoice(id);
      await addPayment(id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
    };
    await pay(o.id);
    await handOver(o.id);
    await pay(copy.id);
    const now = async () => (await card(o.customerId)).now[0];
    expect((await now()).b.order.id).toBe(copy.id);
    expect(await now()).toMatchObject({ step: 'handOver', status: { left: true } });
    await setBoardStatus([copy.id], 'here');
    expect((await now()).step).toBe('collect');
  });

  it('v1.154.1: the last visit is the one the car came for, not a booking put in the archive after it', async () => {
    const o = await job({ number: '10028' });
    await priced(o.id);
    await approveAll(o.id);
    const inv = await quickInvoice(o.id);
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: inv.totalFils });
    await handOver(o.id);
    await db.orders.update(o.id, { createdAt: '2026-10-01T08:00:00.000Z', arrivedAt: '2026-10-01T08:00:00.000Z' });
    const booked = await job({ number: '10028', booked: true, vehicleId: o.vehicleId });
    await archiveJob(booked.id, true);
    let c = await card(o.customerId);
    expect([c.now.length, c.last?.b.order.id]).toEqual([0, o.id]);
    expect(c.visits.map((x) => x.b.order.id)).toEqual([booked.id, o.id]);
    // he only ever booked: no last visit
    const p = await job({ number: '10029', phone: '+971500000029', booked: true });
    await archiveJob(p.id, true);
    c = await card(p.customerId);
    expect([c.now.length, c.visits.length, c.last]).toEqual([0, 1, undefined]);
  });

  it('v1.154.1: the car came, went («Машины нет») and the job is in the archive — that was his last visit', async () => {
    const o = await job({ number: '10030' });
    await priced(o.id);
    await setBoardStatus([o.id], 'request');
    await archiveJob(o.id, true);
    const c = await card(o.customerId);
    expect([c.now.length, c.last?.b.order.id]).toEqual([0, o.id]);
  });

  it('a booked car: «Приехал», and «Отменить» books it again', async () => {
    const o = await job({ number: '10025', booked: true });
    expect((await card(o.customerId)).now[0].step).toBe('arrived');
    const u = await arrivedFromCard(o.id);
    expect((await card(o.customerId)).now[0].step).toBe('add');
    expect(await undoLeave(u)).toBe(true);
    const back = (await db.orders.get(o.id))!;
    expect([back.stage, back.arrivedAt]).toEqual(['booked', undefined]);
  });
});
