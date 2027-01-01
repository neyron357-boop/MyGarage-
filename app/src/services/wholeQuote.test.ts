import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { jobAmount } from '../features/board/jobFacts';
import { jobDocs, quoteReminderOf } from '../features/job/jobDocs';
import { db, GarageDB, setDb, uid } from '../db/db';
import { markRemote } from '../db/syncHooks';
import type { DiscountSpec } from '../domain/discount';
import { liveLines } from '../domain/flow';
import { itemAmounts } from '../domain/items';
import type { OrderItem } from '../domain/types';
import { shownQuote } from '../domain/wholeQuote';
import { createCustomer, createVehicle } from './customers';
import { setDiscount } from './discount';
import { versionPdf } from './documents';
import { addItem, quoteAgain, recordDecisions, sendVersion, withdrawItems } from './estimate';
import { answerLines, approveAll, removeLines, repriceLine, setUnconfirmed, takeBack } from './flow';
import { quoteReminder, versionMessage } from './messages';
import { quickInvoice } from './money';
import { createOrder, loadOrderBundle } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.51 (the owner 05/12: «отправил смету, а в смете не все позиции и не вся сумма»): job 441 played again on made-up data — the
 * first quote went, some lines were agreed and one taken back to change, a new line and a discount were added, and the second
 * quote went with the new lines only. Now every quote shows every line that counts and the total of them all.
 */

// In the app the fonts are bundled files (Vite "?url"); here they are read from disk.
const fontDir = decodeURIComponent(new URL('../pdf/fonts/', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
vi.mock('../pdf/fonts/Tinos-Regular.ttf?url', () => ({ default: fontDir + 'Tinos-Regular.ttf' }));
vi.mock('../pdf/fonts/Tinos-Bold.ttf?url', () => ({ default: fontDir + 'Tinos-Bold.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Regular.ttf?url', () => ({ default: fontDir + 'MarkaziText-Regular.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Bold.ttf?url', () => ({ default: fontDir + 'MarkaziText-Bold.ttf' }));

/** The text of a PDF, as one string (pdf.js, its Node build). */
async function pdfText(blob: Blob): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  const doc = await task.promise;
  const parts: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) for (const it of (await (await doc.getPage(p)).getTextContent()).items) if ('str' in it) parts.push(it.str);
  await task.destroy();
  return parts.join(' ');
}

const TITLES = ['FRONT SHOCK ABSORBER LEFT & RIGHT', 'FRONT DRIVE AXLE LEFT AND RIGHT', 'TYRE', 'LABOUR CHARGE', 'RECOVERY'];

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`whole-${uid()}`));
  await ensureSeed();
});

async function job441() {
  const c = await createCustomer({ name: 'Omar Test', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  const car = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'K', number: String(10000 + Math.floor(Math.random() * 89999)) }, make: 'Cadillac', model: 'SRX' });
  const o = await createOrder({ customerId: c.id, vehicleId: car.id, complaint: '', arrivedNow: true });
  const shock = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT SHOCK ABSORBER LEFT & RIGHT', qty: 2, unitPriceFils: 75000 });
  const axle = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT DRIVE AXLE LEFT AND RIGHT', qty: 2, unitPriceFils: 30000 });
  const tyre = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'TYRE', qty: 1, unitPriceFils: 40000 });
  const labour = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', qty: 1, unitPriceFils: 75000 });
  const v1 = await sendVersion(o.id, { via: 'whatsapp' });
  // The shock absorbers taken back to change their price; the rest agreed by the customer.
  await withdrawItems([shock.id]);
  await recordDecisions(v1.id, [axle, tyre, labour].map((i) => ({ itemId: i.id, decision: 'approve' as const })), 'messenger');
  const recovery = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'RECOVERY', qty: 1, unitPriceFils: 5000 });
  await setDiscount(o.id, { grossFils: 57500 });
  return { c, car, o, shock, axle, tyre, labour, recovery, v1 };
}

const ctx = async (orderId: string) => {
  const b = (await loadOrderBundle(orderId))!;
  return { b, ctx: { customer: b.customer, vehicle: b.vehicle, order: b.order, garageName: b.settings.name } };
};

/** The quote as v1.50 kept it — without the whole job (written the way the server's changes are: past the guards). */
const asBefore = (id: string) =>
  db.transaction('rw', db.versions, async (tx) => {
    markRemote(tx);
    const v = (await db.versions.get(id))!;
    delete v.whole;
    await db.versions.put(v);
  });

const totalOf = (items: OrderItem[]) => liveLines(items).reduce((s, i) => s + itemAmounts(i).gross, 0);

describe('every quote shows the whole job (v1.51)', () => {
  it('a second quote: asks about its own lines, prints every line and the total of them all', async () => {
    const j = await job441();
    const v2 = await sendVersion(j.o.id, { via: 'whatsapp' });
    // Asked about: the changed and the new lines and the discount — as before.
    expect(v2.items.filter((s) => s.kind !== 'discount').map((s) => s.itemId).sort()).toEqual([j.shock.id, j.recovery.id].sort());
    // Shown: every line, in the job's order, with the whole total.
    const { b, ctx: c } = await ctx(j.o.id);
    const q = shownQuote(v2);
    expect(q.items.filter((s) => s.kind !== 'discount').map((s) => s.itemId)).toEqual([j.shock.id, j.axle.id, j.tyre.id, j.labour.id, j.recovery.id]);
    expect(q.fixedGross).toBe(totalOf(b.items));
    expect(q.fixedGross).toBe(157500 + 63000 + 42000 + 78750 + 5250 - 57500);
    const text = versionMessage(c, v2);
    for (const title of ['FRONT SHOCK ABSORBER', 'FRONT DRIVE AXLE', 'TYRE', 'LABOUR CHARGE', 'RECOVERY']) expect(text).toContain(title);
    expect(text).toContain('Updated quotation');
    expect(text).toContain('Total: 2,890.00 AED');
    expect(quoteReminder(c, v2)).toContain('2,890.00 AED');
  });

  it('the first quote of a job is as it was (its lines are all of it)', async () => {
    const c = await createCustomer({ name: 'Omar Test', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const car = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'K', number: '55155' }, make: 'Toyota', model: 'Camry' });
    const o = await createOrder({ customerId: c.id, vehicleId: car.id, complaint: '', arrivedNow: true });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS', qty: 1, unitPriceFils: 20000 });
    const v1 = await sendVersion(o.id, { via: 'whatsapp' });
    expect(v1.whole).toBeUndefined();
    expect(shownQuote(v1).fixedGross).toBe(21000);
  });

  it('done lines and parts in any state are in it; an unconfirmed «?» line is not (the manager kept it out)', async () => {
    const j = await job441();
    await db.items.update(j.axle.id, { done: true, doneAt: new Date().toISOString(), procurement: { status: 'received' } } as Partial<OrderItem>);
    const maybe = await addItem(j.o.id, { kind: 'part', block: 'A', titleEn: 'STEERING RACK', qty: 1, unitPriceFils: 90000 });
    await setUnconfirmed([maybe.id], true);
    const v2 = await sendVersion(j.o.id, { via: 'whatsapp' });
    const ids = shownQuote(v2).items.map((s) => s.itemId);
    expect(ids).toContain(j.axle.id);
    expect(ids).not.toContain(maybe.id);
  });

  it('a quote sent before v1.51 with only its own lines goes again with the whole job as told now', async () => {
    const j = await job441();
    const v2 = await sendVersion(j.o.id, { via: 'whatsapp' });
    // As v1.50 kept it: no whole.
    await asBefore(v2.id);
    const old = (await db.versions.get(v2.id))!;
    // A draft added since is not told yet: not in it.
    const later = await addItem(j.o.id, { kind: 'part', block: 'A', titleEn: 'WIPER BLADES', qty: 1, unitPriceFils: 3000 });
    const { b, ctx: c } = await ctx(j.o.id);
    const again = quoteAgain(old, b.items, b);
    const ids = shownQuote(again).items.map((s) => s.itemId);
    expect(ids).toEqual(expect.arrayContaining([j.shock.id, j.axle.id, j.tyre.id, j.labour.id, j.recovery.id]));
    expect(ids).not.toContain(later.id);
    expect(shownQuote(again).fixedGross).toBe(289000);
    expect(versionMessage(c, again)).toContain('Total: 2,890.00 AED');
    // A new quote is already whole: sent again, it is itself.
    const v3 = await sendVersion(j.o.id, { via: 'whatsapp' });
    const last = (await loadOrderBundle(j.o.id))!;
    expect(quoteAgain(v3, last.items, last)).toBe(v3);
  });

  it('the PDF the customer gets: every line and the whole total — a new quote kept, an old one going again drawn anew', async () => {
    const j = await job441();
    const v2 = await sendVersion(j.o.id, { via: 'whatsapp' });
    const text = await pdfText((await versionPdf(v2.id)).blob);
    for (const title of TITLES) expect(text).toContain(title);
    expect(text).toMatch(/2,890\.00/);
    // Kept: what went.
    expect(await db.media.where('ownerId').equals(v2.id).count()).toBe(1);

    // A quote kept by v1.50 (only its own lines), going again: the whole job, drawn each time — the one kept stays.
    const j2 = await job441();
    const old = await sendVersion(j2.o.id, { via: 'whatsapp' });
    await asBefore(old.id);
    const again = await pdfText((await versionPdf(old.id)).blob);
    for (const title of TITLES) expect(again).toContain(title);
    expect(again).toMatch(/2,890\.00/);
    expect(await db.media.where('ownerId').equals(old.id).count()).toBe(0);
  }, 60_000);
});

/* v1.154.1: a line of it refused or gone since — the reminder asked for a «yes» to 2,415.00 of which 2,205.00 nobody asked any more. */
describe('a quote going again after its lines changed', () => {
  let plate = 44010;
  async function asked(discount?: number, spec?: DiscountSpec) {
    const c = await createCustomer({ name: 'Omar Test', phone: '+971500000001', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const car = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'K', number: `${plate++}` }, make: 'Toyota', model: 'Camry' });
    const o = await createOrder({ customerId: c.id, vehicleId: car.id, complaint: '', arrivedNow: true });
    const line = (titleEn: string, unitPriceFils: number) => addItem(o.id, { kind: 'labor', block: 'A', titleEn, qty: 1, unitPriceFils });
    const pads = await line('BRAKE SERVICE', 20000);
    const box = await line('GEARBOX REPAIR', 210000);
    const oil = await line('OIL CHANGE', 10000);
    if (discount || spec) await setDiscount(o.id, spec ?? { pctBp: discount! });
    const v = await sendVersion(o.id, { via: 'whatsapp' });
    return { o, pads, box, oil, v };
  }
  const aed = (f: number) => `${(f / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })} AED`;

  it.each([
    ['refused', (j: Awaited<ReturnType<typeof asked>>) => answerLines([j.box.id], 'decline')],
    ['taken off the job', (j: Awaited<ReturnType<typeof asked>>) => removeLines([j.box.id])],
    ['taken back', (j: Awaited<ReturnType<typeof asked>>) => takeBack([j.box.id], { cancel: true })],
  ])('a line %s: the card, the words and the paper — one sum, without it; the quote sent is as it was', async (_name, change) => {
    const j = await asked();
    await change(j);
    const b = (await loadOrderBundle(j.o.id))!;
    const r = quoteReminderOf(b)!;
    expect(jobAmount(b)).toBe(31500);
    expect(r.text).toContain(`: ${aed(31500)}.`);
    const estimate = jobDocs(b).estimate!;
    expect(estimate).toMatchObject({ fresh: false, again: { number: 1 } });
    const whole = await estimate.make();
    expect(whole.text).toContain(`Total: ${aed(31500)}`);
    expect(whole.text).not.toContain('GEARBOX');
    for (const pdf of [r.pdf!, whole.pdf!]) {
      const words = await pdfText((await pdf()).blob);
      expect(words).toContain('315.00');
      expect(words).not.toContain('GEARBOX');
    }
    // What went stays: the version, and its own paper opened from the history.
    const { status, answeredAt, ...went } = (await db.versions.get(j.v.id))!;
    expect({ ...went, status: 'sent' }).toEqual(j.v);
    void status, answeredAt;
    expect(await pdfText((await versionPdf(j.v.id)).blob)).toContain('GEARBOX');
  }, 60_000);

  it('agreed at another price in person, one still waiting — the total of the job as it is', async () => {
    const j = await asked();
    await answerLines([j.box.id], 'approve');
    await repriceLine(j.box.id, 180000);
    const b = (await loadOrderBundle(j.o.id))!;
    expect(jobAmount(b)).toBe(180000 + 31500);
    expect(quoteReminderOf(b)!.text).toContain(aed(211500));
  });

  it('every line refused: «Смета» of the chat is the quote he had, not an empty one; nothing changed — the kept paper itself', async () => {
    const j = await asked();
    const b = (await loadOrderBundle(j.o.id))!;
    expect(quoteAgain(b.versions[0], b.items, b)).toBe(b.versions[0]);
    await quoteReminderOf(b)!.pdf!();
    expect(await db.media.where('ownerId').equals(j.v.id).count()).toBe(1);
    await answerLines([j.pads.id, j.box.id, j.oil.id], 'decline');
    const after = (await loadOrderBundle(j.o.id))!;
    expect(quoteReminderOf(after)).toBeUndefined();
    expect((await jobDocs(after).estimate!.make()).text).toContain('GEARBOX');
  }, 60_000);

  it('with its discount too: the words name the job’s own total', async () => {
    const j = await asked(1000);
    await answerLines([j.oil.id], 'decline');
    const b = (await loadOrderBundle(j.o.id))!;
    expect(quoteReminderOf(b)!.text).toContain(aed(jobAmount(b)));
  });

  // The one sum (v1.154.1): the reminder's words, the paper's total, the job's card and what he comes to agree to — whatever changed beside.
  it.each([
    ['10 %', { pctBp: 1000 }],
    ['an amount', { grossFils: 10000 }],
  ] as const)('with %s off: refused, taken off, a new price in person, new lines beside — the reminder is the card, his «yes» and the invoice', async (_name, spec) => {
    const acts = [
      (j: Awaited<ReturnType<typeof asked>>) => answerLines([j.box.id], 'decline'),
      (j: Awaited<ReturnType<typeof asked>>) => removeLines([j.box.id]),
      async (j: Awaited<ReturnType<typeof asked>>) => (await answerLines([j.pads.id], 'approve'), await repriceLine(j.pads.id, 30000)),
      async (j: Awaited<ReturnType<typeof asked>>) => (await addItem(j.o.id, { kind: 'labor', block: 'A', titleEn: 'ALIGNMENT', qty: 1, unitPriceFils: 5000 }), await sendVersion(j.o.id, { via: 'whatsapp' })),
      async (j: Awaited<ReturnType<typeof asked>>) => (await setUnconfirmed([(await addItem(j.o.id, { kind: 'labor', block: 'A', titleEn: 'POLISH', qty: 1, unitPriceFils: 7000 })).id], true)),
    ];
    for (let mask = 0; mask < 32; mask++) {
      if ((mask & 3) === 3) continue;
      const j = await asked(undefined, spec);
      for (const [k, act] of acts.entries()) if (mask & (1 << k)) await act(j);
      const b = (await loadOrderBundle(j.o.id))!;
      const card = jobAmount(b);
      expect([mask, quoteReminderOf(b)!.text.includes(`: ${aed(card)}.`)]).toEqual([mask, true]);
      // (something new and not sent — there is nothing to remind of, and what he was told stays the same)
      const extra = await addItem(j.o.id, { kind: 'labor', block: 'A', titleEn: 'BULB', qty: 1, unitPriceFils: 1000 });
      const more = (await loadOrderBundle(j.o.id))!;
      expect(quoteReminderOf(more)).toBeUndefined();
      expect([mask, quoteAgain(b.versions.at(-1)!, more.items, more)].map((x) => (typeof x === 'number' ? x : shownQuote(x).fixedGross))).toEqual([mask, card]);
      await removeLines([extra.id]);
      await approveAll(j.o.id);
      expect([mask, (await quickInvoice(j.o.id)).totalFils]).toEqual([mask, card]);
    }
  }, 60_000);

  it('an amount off bigger than what is left — no reminder of a sum below nothing until it is put right', async () => {
    const j = await asked(undefined, { grossFils: 100000 });
    await answerLines([j.box.id], 'decline');
    expect(quoteReminderOf((await loadOrderBundle(j.o.id))!)).toBeUndefined();
    await setDiscount(j.o.id, { grossFils: 10000 });
    expect(shownQuote(await sendVersion(j.o.id, { via: 'whatsapp' })).fixedGross).toBe(21500);
    expect(quoteReminderOf((await loadOrderBundle(j.o.id))!)!.text).toContain(aed(21500));
  });
});
