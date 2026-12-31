import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { arrivedFromCard, loadCustomerCard } from './customerCard';
import { addItem, sendVersion } from './estimate';
import { approveAll, archiveJob, closeUnpaid, handOver, leaveOnDebt, undoLeave } from './flow';
import { logMessage } from './messages';
import { addPayment, quickInvoice } from './money';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/* v1.149 (the owner: «Номер 16 вариант 1» — «Сначала то, что сейчас»): what the customer's card reads. Made-up people and cars. */
const PHONE = '+971500000016';
async function job(o: { number: string; customerId?: string; phone?: string; booked?: boolean; make?: string }) {
  return checkIn({
    plate: { emirate: 'DXB', code: 'T', number: o.number },
    make: o.make ?? 'Mitsubishi',
    model: 'Lancer',
    name: 'Test Customer',
    phone: o.phone ?? PHONE,
    docLanguage: 'en',
    complaint: 'Brake noise',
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
