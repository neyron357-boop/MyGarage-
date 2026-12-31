import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { currentDiscount, discountBase, discountWith, grossOf, roundTotals } from '../domain/discount';
import { activeInvoice } from '../domain/invoice';
import { itemAmounts } from '../domain/items';
import { setDiscount, syncDiscount } from './discount';
import { addItem, removeItem, sendVersion } from './estimate';
import { agreeLines, answerLines, approveAll, dropLine, phaseOf, removeLines, repriceLine, reviseLine, takeBack, takeBackYes } from './flow';
import { addPayment, discountIssuedInvoice, quickInvoice } from './money';
import { bundleAmountDue, checkIn, loadOrderBundle } from './orders';
import { ensureSeed } from './seed';

async function job() {
  return checkIn({ plate: { emirate: 'DXB', code: 'T', number: `${Math.floor(Math.random() * 90000) + 10000}` }, make: 'Mitsubishi', model: 'Lancer', name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
}

/** 150 AED labour + 2 × 30 AED parts, VAT on top: 220.50 AED. */
async function lines(orderId: string) {
  await addItem(orderId, { kind: 'labor', block: 'A', titleEn: 'Brake adjustment', unitPriceFils: 15000 });
  await addItem(orderId, { kind: 'part', block: 'A', titleEn: 'Wiper blade', qty: 2, unitPriceFils: 3000 });
}

const total = async (orderId: string) => (await db.items.where('orderId').equals(orderId).toArray()).filter((i) => ['draft', 'approved'].includes(i.approvalState)).reduce((s, i) => s + itemAmounts(i).gross, 0);

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
});

describe('discounts', () => {
  it('an amount off: the customer pays that much less, VAT goes down with it', async () => {
    const o = await job();
    await lines(o.id);
    expect(await total(o.id)).toBe(22050);
    await setDiscount(o.id, { grossFils: 2050 });
    expect(await total(o.id)).toBe(20000);
    const inv = await quickInvoice(o.id);
    expect(inv.totalFils).toBe(20000);
    expect(inv.vatFils).toBe(1050 - 98); // 20.50 off with VAT inside: 0.98 of it is VAT
    expect(inv.lines.find((l) => l.kind === 'discount')).toMatchObject({ description: 'Discount', gross: -2050, vat: -98 });
  });

  it('a percentage follows the lines until the invoice', async () => {
    const o = await job();
    await lines(o.id);
    await setDiscount(o.id, { pctBp: 1000 });
    expect(await total(o.id)).toBe(22050 - 2205);
    const extra = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Wheel alignment', unitPriceFils: 10000 });
    await syncDiscount(o.id);
    expect(await total(o.id)).toBe(32550 - 3255);
    await removeItem(extra.id);
    const inv = await quickInvoice(o.id); // counted again before it is issued
    expect(inv.totalFils).toBe(22050 - 2205);
    expect(inv.lines.find((l) => l.kind === 'discount')?.description).toBe('Discount 10%');
  });

  it('lines without VAT take their share of the discount without VAT', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Service', unitPriceFils: 10000 }); // 105.00
    await addItem(o.id, { kind: 'fee', block: 'A', titleEn: 'RTA test fee', unitPriceFils: 10000, vatRateBp: 0 }); // 100.00
    await setDiscount(o.id, { grossFils: 2050 });
    const discounts = (await db.items.where('orderId').equals(o.id).toArray()).filter((i) => i.kind === 'discount');
    expect(discounts.map((d) => [d.vatRateBp, itemAmounts(d).gross]).sort()).toEqual([[0, -1000], [500, -1050]]);
    const inv = await quickInvoice(o.id);
    expect(inv.totalFils).toBe(20500 - 2050);
    expect(inv.vatFils).toBe(500 - 50);
  });

  it('removed before the invoice, the lines are as they were', async () => {
    const o = await job();
    await lines(o.id);
    await setDiscount(o.id, { grossFils: 50 });
    await setDiscount(o.id, null);
    expect(await total(o.id)).toBe(22050);
    expect((await db.items.where('orderId').equals(o.id).toArray()).some((i) => i.kind === 'discount')).toBe(false);
    await expect(setDiscount(o.id, { grossFils: 99999 })).rejects.toBeTruthy(); // more than the lines
  });

  it('after the invoice: a credit note and a new invoice with the discount; payments count', async () => {
    const o = await job();
    await lines(o.id);
    const first = await quickInvoice(o.id);
    expect(first.totalFils).toBe(22050);
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 10000 });
    const { credit, invoice } = await discountIssuedInvoice(o.id, { grossFils: 2050 });
    expect(credit.type).toBe('credit_note');
    expect(credit.originalInvoiceId).toBe(first.id);
    expect((await db.invoices.get(first.id))!.status).toBe('credited');
    expect(invoice.totalFils).toBe(20000);
    expect(invoice.type).toBe(first.type);
    const b = (await loadOrderBundle(o.id))!;
    expect(activeInvoice(b.invoices)!.id).toBe(invoice.id);
    expect(bundleAmountDue(b)).toBe(20000 - 10000);
    // Changed again: the discount is replaced, not added on top.
    const again = await discountIssuedInvoice(o.id, { pctBp: 1000 });
    expect(again.invoice.totalFils).toBe(22050 - 2205);
    // Not below what was paid.
    await expect(discountIssuedInvoice(o.id, { grossFils: 15000 })).rejects.toMatchObject({ code: 'err.discountOverPaid' });
    // Taken off again: the full price.
    const none = await discountIssuedInvoice(o.id, null);
    expect(none.invoice.totalFils).toBe(22050);
  });

  // v1.151: the discount of a quote the customer has not answered was not seen: the sheet at 0.00, a second line added — 100 off for 50.
  describe('a quote waiting for the answer', () => {
    const items = (id: string) => db.items.where('orderId').equals(id).toArray();
    const lived = async (id: string) => (await items(id)).filter((i) => !['declined', 'cancelled'].includes(i.approvalState));
    async function asked(spec: Parameters<typeof setDiscount>[1] = { grossFils: 5000 }) {
      const o = await job();
      await lines(o.id);
      if (spec) await setDiscount(o.id, spec);
      const v = await sendVersion(o.id, { via: 'whatsapp' });
      return { o, v };
    }

    it('is read as it is: its lines and its discount', async () => {
      const { o } = await asked();
      const now = await items(o.id);
      expect(grossOf(discountBase(now))).toBe(22050);
      expect(currentDiscount(now)).toEqual({ grossFils: 5000 });
    });

    it('changed: one discount instead of the other, the sent quote as it was, a new one to send', async () => {
      const { o, v } = await asked();
      await setDiscount(o.id, { grossFils: 7000 });
      const live = await lived(o.id);
      expect(live.filter((i) => i.kind === 'discount').map((i) => itemAmounts(i).gross)).toEqual([-7000]);
      expect(grossOf(live)).toBe(22050 - 7000);
      expect(live.every((i) => i.approvalState === 'draft')).toBe(true);
      expect(phaseOf((await loadOrderBundle(o.id))!)).toBe('price');
      const sent = (await db.versions.get(v.id))!;
      expect([sent.items, sent.fixedGross, sent.status]).toEqual([v.items, 22050 - 5000, 'withdrawn']);
      const next = await sendVersion(o.id, { via: 'whatsapp' });
      expect([next.number, next.fixedGross]).toEqual([2, 22050 - 7000]);
      await approveAll(o.id);
      expect((await quickInvoice(o.id)).totalFils).toBe(22050 - 7000);
    });

    it('the same one saved again is not added to it; taken off — the full price', async () => {
      const { o } = await asked();
      await setDiscount(o.id, { grossFils: 5000 });
      expect(grossOf(await lived(o.id))).toBe(22050 - 5000);
      await setDiscount(o.id, null);
      expect(grossOf(await lived(o.id))).toBe(22050);
    });

    it('the first discount on a quote already sent', async () => {
      const { o } = await asked(null);
      await setDiscount(o.id, { pctBp: 1000 });
      expect(grossOf(await lived(o.id))).toBe(22050 - 2205);
    });

    it('lines agreed stay agreed; opening the job changes nothing of what was sent', async () => {
      const { o } = await asked({ pctBp: 1000 });
      await syncDiscount(o.id);
      expect((await lived(o.id)).every((i) => i.approvalState === 'pending')).toBe(true);
      await approveAll(o.id);
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Wheel alignment', unitPriceFils: 10000 });
      await sendVersion(o.id, { via: 'whatsapp' });
      await setDiscount(o.id, { pctBp: 1000 });
      const live = await lived(o.id);
      expect(live.filter((i) => i.approvalState === 'approved' && i.kind !== 'discount')).toHaveLength(2);
      expect(live.filter((i) => i.kind === 'discount').map((i) => itemAmounts(i).gross)).toEqual([-3255]);
    });
  });

  // v1.154.1: agreed line by line (a swipe), the quote's discount stayed waiting alone — «Отказ · Согласен» with nothing left to ask.
  describe('the discount of a sent quote goes with its lines', () => {
    async function asked(spec: Parameters<typeof setDiscount>[1] = { grossFils: 5000 }) {
      const o = await job();
      await lines(o.id);
      await setDiscount(o.id, spec);
      const v = await sendVersion(o.id, { via: 'whatsapp' });
      const all = await db.items.where('orderId').equals(o.id).toArray();
      const [a, b] = all.filter((i) => i.kind !== 'discount').map((i) => i.id);
      const off = all.find((i) => i.kind === 'discount')!.id;
      const state = async () => {
        const at = await db.items.bulkGet([a, b, off]);
        return [...at.map((i) => i?.approvalState), phaseOf((await loadOrderBundle(o.id))!)];
      };
      return { o, v, a, b, off, state };
    }

    it('one agreed, one not yet — it waits; the last agreed — agreed with it, in his words, the quote answered', async () => {
      const q = await asked();
      await answerLines([q.a], 'approve');
      expect(await q.state()).toEqual(['approved', 'pending', 'pending', 'wait']);
      await answerLines([q.b], 'approve');
      expect(await q.state()).toEqual(['approved', 'approved', 'approved', 'work']);
      const yes = await db.decisions.where('orderId').equals(q.o.id).toArray();
      expect(yes.map((d) => [d.itemId === q.off, d.decision, d.via])).toEqual(expect.arrayContaining([[true, 'approve', 'messenger']]));
      expect(yes).toHaveLength(3);
      expect((await db.versions.get(q.v.id))!.status).toBe('answered');
    });

    it('the last one refused: agreed with the rest; all refused — a draft, nothing to answer', async () => {
      const q = await asked();
      await answerLines([q.a], 'approve');
      await answerLines([q.b], 'decline');
      expect(await q.state()).toEqual(['approved', 'declined', 'approved', 'work']);
      const none = await asked();
      await answerLines([none.a, none.b], 'decline');
      expect((await none.state()).slice(2)).toEqual(['draft', 'look']);
    });

    it('the last one taken off, its new price, taken back — the discount is not left waiting', async () => {
      const gone = await asked();
      await answerLines([gone.a], 'approve');
      await removeLines([gone.b]);
      expect(await gone.state()).toEqual(['approved', 'cancelled', 'approved', 'work']);
      const dear = await asked();
      await answerLines([dear.a], 'approve');
      await repriceLine(dear.b, 9000);
      expect(await dear.state()).toEqual(['approved', 'draft', 'draft', 'price']);
      const back = await asked();
      await takeBack([back.a, back.b]);
      expect(await back.state()).toEqual(['draft', 'draft', 'draft', 'price']);
      expect((await db.versions.get(back.v.id))!.status).toBe('withdrawn');
    });

    it('a line told anew in a second quote: the discount waits for it, and is agreed with it', async () => {
      const q = await asked();
      await repriceLine(q.a, 9000);
      await sendVersion(q.o.id, { via: 'whatsapp' });
      await answerLines([q.b], 'approve');
      expect(await q.state()).toEqual(['pending', 'approved', 'pending', 'wait']);
      await answerLines([q.a], 'approve');
      expect(await q.state()).toEqual(['approved', 'approved', 'approved', 'work']);
      expect((await db.versions.where('orderId').equals(q.o.id).toArray()).map((v) => v.status)).toEqual(['answered', 'answered']);
    });

    it('«Отменить» of the last yes — the line and the discount are drafts, the next quote has both', async () => {
      const q = await asked({ pctBp: 1000 });
      await answerLines([q.a], 'approve');
      await answerLines([q.b], 'approve');
      await takeBackYes([q.b]);
      expect(await q.state()).toEqual(['approved', 'draft', 'draft', 'price']);
      expect((await sendVersion(q.o.id, { via: 'whatsapp' })).items.map((i) => i.itemId).sort()).toEqual([q.b, q.off].sort());
    });

    it('agreed whole: one line changed — the discount stays agreed; the last of them too — a draft with it', async () => {
      const q = await asked();
      await approveAll(q.o.id);
      await reviseLine(q.a);
      expect(await q.state()).toEqual(['draft', 'approved', 'approved', 'price']);
      await reviseLine(q.b);
      expect(await q.state()).toEqual(['draft', 'draft', 'draft', 'price']);
    });

    it('agreed by his screenshot, dropped after — the same', async () => {
      const q = await asked();
      await agreeLines(q.o.id, [q.a, q.b], 'messenger');
      expect(await q.state()).toEqual(['approved', 'approved', 'approved', 'work']);
      await dropLine(q.a);
      expect((await q.state())[2]).toBe('approved');
      await dropLine(q.b);
      expect((await q.state())[2]).toBe('draft');
    });

    it('left waiting alone by an older version — «Согласен» and its «Отменить» still answer it', async () => {
      const q = await asked();
      await db.items.bulkUpdate([q.a, q.b].map((key) => ({ key, changes: { approvalState: 'approved' as const } })));
      await answerLines([q.off], 'approve');
      expect((await q.state()).slice(2)).toEqual(['approved', 'work']);
      await takeBackYes([q.off]);
      expect((await db.items.get(q.off))!.approvalState).toBe('draft');
    });

    it('a line he said «do if needed» to is his yes: it holds nothing', () => {
      const x = (approvalState: 'pending' | 'draft', over = {}) => ({ kind: 'part' as const, block: 'B' as const, approvalState, unconfirmed: undefined, ...over });
      expect(discountWith([x('pending', { bChoice: 'do_if_needed' })])).toBe('approve');
      expect(discountWith([x('pending')])).toBeUndefined();
      expect(discountWith([x('draft', { unconfirmed: true }), x('pending', { bChoice: 'do_if_needed' })])).toBe('approve');
    });
  });

  it('round totals for one-tap discounts', () => {
    expect(roundTotals(33001)).toEqual([33000, 30000]);
    expect(roundTotals(10500)).toEqual([10000]);
    expect(roundTotals(5)).toEqual([]);
  });
});
