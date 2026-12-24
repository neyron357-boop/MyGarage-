import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { dubaiDate } from '../domain/dates';
import { activeInvoice, amendingInvoice, invoiceSince, reissueDue } from '../domain/invoice';
import { invoiceDayOf } from '../domain/jobDay';
import { buildHistory } from '../domain/jobHistory';
import { computeReport } from '../domain/reports';
import { createCustomer, updateCustomer } from './customers';
import { addItem } from './estimate';
import { dropLine, editInvoice, leaveOnDebt, phaseOf, reopenJob, repriceLine } from './flow';
import { addPayment, discountInInvoice, issueCreditNote, issueInvoice, quickInvoice } from './money';
import { bundleAmountDue, checkIn, loadOrderBundle } from './orders';
import { ensureSeed } from './seed';
import { addShelfProduct, countShelf, shelfLefts, shelfProducts } from './shelf';

/* v1.107 — the owner 22/12: «добавить возможность изменить выпущенный инвойс без отмены и перевыпуска» (editInvoice). */
beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
});
const signature = () => new Blob(['sig'], { type: 'image/png' });
async function job(day?: string) {
  const c = await createCustomer({ name: 'Omar Test', phone: '050 765 4321', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  return checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number: '12345' }, make: 'Toyota', model: 'Corolla', name: c.name, phone: c.phone, docLanguage: 'en', complaint: '', arrivedNow: true, ...(day ? { day } : {}) });
}
const bundle = async (id: string) => (await loadOrderBundle(id))!;
const daysAgo = (n: number) => dubaiDate(new Date(Date.now() - n * 86_400_000).toISOString());

describe('an issued invoice changed in place', () => {
  it('opened: the job at work again, the book as it was; «Готово» — the same invoice, number and day, what it said kept', async () => {
    const o = await job(daysAgo(3));
    const oil = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Oil change', unitPriceFils: 10000 });
    const first = await quickInvoice(o.id, { day: daysAgo(2) });
    expect((await bundle(o.id)).order.stage).toBe('ready');
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 4000 });

    await editInvoice(o.id);
    let b = await bundle(o.id);
    expect(activeInvoice(b.invoices)).toBeUndefined();
    expect(amendingInvoice(b.invoices)?.id).toBe(first.id);
    expect(reissueDue(b.invoices)).toBe(true);
    expect([b.order.stage, phaseOf(b)]).toEqual(['in_progress', 'work']);
    expect(invoiceDayOf(b.order, b.invoices)).toBe(daysAgo(2));
    // the reports still count what was issued
    expect(b.invoices.map((i) => [i.status, i.totalFils])).toEqual([['issued', 10500]]);

    await repriceLine(oil.id, 12000);
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Oil filter', unitPriceFils: 3000 });
    const again = await quickInvoice(o.id, { day: daysAgo(2) });
    b = await bundle(o.id);
    expect(b.invoices).toHaveLength(1);
    expect(again).toMatchObject({ id: first.id, number: first.number, issuedAt: first.issuedAt, totalFils: 15150 });
    const kept = b.invoices[0];
    expect(kept).toMatchObject({ number: first.number, issuedAt: first.issuedAt, status: 'issued', totalFils: 15150 });
    expect(kept.amending).toBeUndefined();
    expect(kept.lines.map((l) => l.description)).toEqual(['OIL CHANGE', 'OIL FILTER']);
    expect(kept.edits).toHaveLength(1);
    expect(kept.edits![0].was).toMatchObject({ totalFils: 10500, number: first.number, issuedAt: first.issuedAt });
    expect(invoiceSince(kept)).toBe(kept.edits![0].at);
    expect(bundleAmountDue(b)).toBe(11150);
    expect(b.order.stage).toBe('ready');

    // a second change; the history says each, the issue with what it was issued with
    await editInvoice(o.id);
    await dropLine(oil.id);
    await quickInvoice(o.id);
    b = await bundle(o.id);
    expect(b.invoices[0].edits).toHaveLength(2);
    const h = buildHistory({ order: b.order, items: b.items, events: b.events, versions: b.versions, decisions: b.decisions, invoices: b.invoices, payments: b.payments, debts: b.debts, messages: b.messages });
    expect(h.filter((e) => e.what === 'invoice').map((e) => e.fils)).toEqual([10500]);
    expect(h.filter((e) => e.what === 'invoiceChanged').map((e) => [e.from, e.to])).toEqual([
      [10500, 15150],
      [15150, 3150],
    ]);
    expect(h.some((e) => e.what === 'credit')).toBe(false);
    // …and the reports count it once, with what it says now
    const r = computeReport({ from: daysAgo(5), to: dubaiDate(), invoices: b.invoices, items: b.items, orders: [b.order], payments: b.payments, expenses: [], incomes: [], closings: [], categories: [] } as unknown as Parameters<typeof computeReport>[0]);
    // (v1.117: what is paid — 40 of it before the changes, more than it asks for now)
    expect([r.received, r.jobs.length, r.jobs[0].part]).toEqual([4000, 1, undefined]);
  });

  it('nothing changed — closed as it was; «Отменить» at once — the same; after a change it is not taken back', async () => {
    const o = await job();
    const oil = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Oil change', unitPriceFils: 10000 });
    const inv = await quickInvoice(o.id);
    const back = await editInvoice(o.id);
    expect(await back()).toBe(true);
    let b = await bundle(o.id);
    expect(activeInvoice(b.invoices)?.id).toBe(inv.id);
    expect(b.order.stage).toBe('ready');
    expect(await back()).toBe(false);

    const later = await editInvoice(o.id);
    await quickInvoice(o.id);
    b = await bundle(o.id);
    expect(b.invoices[0].edits).toBeUndefined();
    expect(b.invoices[0].amending).toBeUndefined();
    expect(await later()).toBe(false);

    const third = await editInvoice(o.id);
    await repriceLine(oil.id, 9000);
    expect(await third()).toBe(false);
    expect(amendingInvoice((await bundle(o.id)).invoices)?.id).toBe(inv.id);
  });

  it('a car gone on credit stays gone, owes what the invoice says now; paid meanwhile — closed only once it is saved', async () => {
    const o = await job();
    const oil = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Oil change', unitPriceFils: 10000 });
    await quickInvoice(o.id);
    await leaveOnDebt(o.id, { amountFils: 10500, dueDate: '2030-12-01', signature: signature() });
    await editInvoice(o.id);
    await repriceLine(oil.id, 8000);
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 8000 });
    let b = await bundle(o.id);
    expect(b.order.stage).toBe('delivered');
    await quickInvoice(o.id);
    b = await bundle(o.id);
    expect([b.order.stage, bundleAmountDue(b), b.invoices.length, b.debts[0].status]).toEqual(['closed', 0, 1, 'paid']);
    // closed — not changed until opened again
    await expect(editInvoice(o.id)).rejects.toMatchObject({ code: 'stageErr.notAllowed' });
    await reopenJob(o.id);
    await editInvoice(o.id);
    expect(amendingInvoice((await bundle(o.id)).invoices)).toBeTruthy();
  });

  it('a discount into the invoice: no credit note; the buyer’s new TRN and another day — on it too', async () => {
    const o = await job(daysAgo(6));
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Oil change', unitPriceFils: 10000 });
    const inv = await quickInvoice(o.id, { day: daysAgo(5) });
    const cut = await discountInInvoice(o.id, { grossFils: 1050 });
    expect(cut).toMatchObject({ id: inv.id, number: inv.number, issuedAt: inv.issuedAt, totalFils: 9450 });
    let b = await bundle(o.id);
    expect(b.invoices).toHaveLength(1);
    expect(b.order.stage).toBe('ready');

    await updateCustomer(o.customerId, { type: 'company', companyName: 'Sample Cars LLC', trn: '100000000000003' });
    await editInvoice(o.id);
    const moved = await quickInvoice(o.id, { day: daysAgo(4) });
    expect(moved).toMatchObject({ id: inv.id, type: 'tax_invoice', number: inv.number, buyer: { name: 'Sample Cars LLC', trn: '100000000000003' } });
    expect(dubaiDate(moved.issuedAt)).toBe(daysAgo(4));
    b = await bundle(o.id);
    expect(b.invoices[0].edits?.map((e) => [e.was.type, e.was.totalFils])).toEqual([
      ['simplified_tax_invoice', 10500],
      ['simplified_tax_invoice', 9450],
    ]);
  });

  it('nothing else changes an issued invoice: the database refuses it; a credit note over an open one closes the change', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Oil change', unitPriceFils: 10000 });
    const inv = await quickInvoice(o.id);
    await expect(db.invoices.update(inv.id, { totalFils: 1 })).rejects.toThrow();
    await expect(db.invoices.update(inv.id, { amending: { at: 'x', stage: 'ready' } })).rejects.toThrow();
    await expect(issueInvoice(o.id)).rejects.toMatchObject({ code: 'err.invoiceExists' });
    await editInvoice(o.id);
    await issueCreditNote(inv.id, 'x');
    const kept = await db.invoices.get(inv.id);
    expect([kept?.status, kept?.amending]).toEqual(['credited', undefined]);
    await expect(db.invoices.update(inv.id, { totalFils: 1 })).rejects.toThrow();
  });

  it('the oil goes off the shelf once', async () => {
    const oil = await addShelfProduct({ name: 'SAMPLELUBE ULTRA 5W-30 4L', role: 'engineOil', brand: 'SAMPLELUBE' });
    await countShelf(oil.id, 20);
    const left = async () => (await shelfLefts(await shelfProducts())).get(oil.id);
    const o = await job();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'ENGINE OIL CHANGE + FILTER (10K)', unitPriceFils: 15000 });
    await quickInvoice(o.id, { shelf: true });
    expect(await left()).toBe(16);
    await editInvoice(o.id);
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Wiper blade', unitPriceFils: 3000 });
    await quickInvoice(o.id, { shelf: true });
    expect(await left()).toBe(16);
  });
});
