import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { currentDiscount, discountBase, discountHolds, discountLines, discountWith, grossOf, roundTotals } from '../domain/discount';
import { liveLines, nothingToBill } from '../domain/flow';
import { activeInvoice } from '../domain/invoice';
import { itemAmounts } from '../domain/items';
import type { OrderItem } from '../domain/types';
import { setDiscount, syncDiscount } from './discount';
import { addItem, recordDecisions, removeItem, sendVersion } from './estimate';
import { agreeLines, answerLines, approveAll, dropLine, phaseOf, refuseAll, removeLines, repriceLine, restoreFromBin, restoreLines, reviseLine, setLineQty, takeBack, takeBackYes } from './flow';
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
      const x = (approvalState: 'pending' | 'draft', over = {}) => ({ kind: 'part', block: 'B', approvalState, qty: 1, unitPriceFils: 10000, vatRateBp: 0, ...over }) as OrderItem;
      const off = [x('pending', { kind: 'discount', unitPriceFils: 1000 })];
      const said = (told: OrderItem[]) => discountWith(told, off, told);
      expect(said([x('pending', { bChoice: 'do_if_needed' })])).toBe('approve');
      expect(said([x('pending')])).toBeUndefined();
      expect(said([x('draft', { unconfirmed: true }), x('pending', { bChoice: 'do_if_needed' })])).toBe('approve');
    });

    it('it is agreed as it is only while its lines are: 10 % of all of them, an amount no more than they come to', () => {
      const x = (approvalState: OrderItem['approvalState'], unitPriceFils: number, over = {}) => ({ kind: 'part', block: 'A', approvalState, qty: 1, unitPriceFils, vatRateBp: 0, ...over }) as OrderItem;
      const pct = [x('pending', 3000, { kind: 'discount', discountPctBp: 1000 })];
      const sum = [x('pending', 3000, { kind: 'discount' })];
      const [a, b] = [x('approved', 10000), x('approved', 20000)];
      expect(discountWith([a, b], pct, [a, b])).toBe('approve');
      const no = { ...b, approvalState: 'declined' as const };
      expect([discountWith([a, no], pct, [a, no]), discountWith([a, no], sum, [a, no])]).toEqual(['draft', 'approve']);
      expect(discountHolds([x('pending', 10001, { kind: 'discount' })], [a, no])).toBe(false);
      // a line of the job beside the quote's own (agreed before) counts: the percentage was of it too
      expect([discountWith([b], pct, [a, b]), discountWith([b], pct, [no, b])]).toEqual(['approve', 'draft']);
    });
  });

  // v1.154.1, the second look: 10 % of a refused gearbox was taken off the battery check — the invoice below nothing.
  describe('a percentage follows what is left of the job, whatever took a line away', () => {
    const items = (id: string) => db.items.where('orderId').equals(id).toArray();
    /** Lines of these prices (with VAT 105 % of them) in one quote with this discount. */
    async function asked(prices: number[], spec: Parameters<typeof setDiscount>[1] = { pctBp: 1000 }) {
      const o = await job();
      const ids: string[] = [];
      for (const [k, unitPriceFils] of prices.entries()) ids.push((await addItem(o.id, { kind: 'fee', block: 'A', titleEn: `Check ${'ABC'[k]}`, unitPriceFils })).id);
      await setDiscount(o.id, spec);
      const v = await sendVersion(o.id, { via: 'whatsapp' });
      return { o, v, ids, total: async () => grossOf(liveLines(await items(o.id))), off: async () => discountLines(await items(o.id)).map((i) => [i.approvalState, 0 + itemAmounts(i).gross]), phase: async () => phaseOf((await loadOrderBundle(o.id))!) };
    }

    it.each([
      [[10000, 200000], 9450],
      [[30000, 20000], 28350],
    ])('%j: the first agreed, the second refused — 10 %% of the first, on the invoice too', async (prices, total) => {
      const q = await asked(prices);
      await answerLines([q.ids[0]], 'approve');
      await answerLines([q.ids[1]], 'decline');
      expect([await q.total(), await q.phase()]).toEqual([total, 'work']);
      expect((await quickInvoice(q.o.id)).totalFils).toBe(total);
      expect((await db.versions.get(q.v.id))!.items.find((i) => i.kind === 'discount')!.gross).toBe(-(prices[0] + prices[1]) * 0.105);
    });

    it('the same in one answer, by «Отказ» of the rest, and with the waiting line taken off the job', async () => {
      const both = await asked([10000, 200000]);
      await recordDecisions(both.v.id, both.v.items.map((s) => ({ itemId: s.itemId, decision: s.itemId === both.ids[1] ? 'decline' : 'approve' })), 'messenger');
      expect(await both.total()).toBe(9450);
      const rest = await asked([10000, 200000]);
      await answerLines([rest.ids[0]], 'approve');
      expect(await refuseAll(rest.o.id)).toBe('open');
      expect([await rest.total(), await rest.phase()]).toEqual([9450, 'work']);
      const gone = await asked([10000, 200000]);
      await answerLines([gone.ids[0]], 'approve');
      await removeLines([gone.ids[1]]);
      expect([await gone.total(), await gone.phase()]).toEqual([9450, 'work']);
      expect((await quickInvoice(gone.o.id)).totalFils).toBe(9450);
    });

    it('all agreed as sent — agreed, and stays so; what he agreed to alone, then a line of it dropped, revised, at a new price or quantity', async () => {
      const q = await asked([10000, 200000]);
      await answerLines([q.ids[0]], 'approve');
      await answerLines([q.ids[1]], 'approve');
      expect(await q.off()).toEqual([['approved', -22050]]);
      await dropLine(q.ids[1]);
      expect([await q.total(), await q.phase()]).toEqual([9450, 'work']);
      const dear = await asked([10000, 200000]);
      await approveAll(dear.o.id);
      expect(await repriceLine(dear.ids[1], 10500)).toBe('agreed');
      expect([await dear.total(), await dear.phase()]).toEqual([18900, 'work']);
      // the version of the new price says the job as it is now
      const last = (await db.versions.where('orderId').equals(dear.o.id).sortBy('number')).at(-1)!;
      expect([last.kind, last.whole!.fixedGross]).toEqual(['price_change', 18900]);
      const many = await asked([10000, 20000]);
      await approveAll(many.o.id);
      await setLineQty(many.ids[0], 3);
      expect(await many.total()).toBe(47250);
      const again = await asked([10000, 200000]);
      await approveAll(again.o.id);
      await reviseLine(again.ids[1]);
      expect(await again.off()).toEqual([['draft', -22050]]);
      await db.items.update(again.ids[1], { unitPriceFils: 20000, unitGrossFils: undefined });
      expect((await sendVersion(again.o.id, { via: 'whatsapp' })).items.map((i) => i.gross).sort((a, b) => a - b)).toEqual([-3150, 21000]);
    });

    it('a second quote full of its own: refused, the first keeps its discount; one still waiting is not on the invoice, nor its 10 %', async () => {
      const q = await asked([10000, 200000]);
      const more = await addItem(q.o.id, { kind: 'fee', block: 'A', titleEn: 'Check D', unitPriceFils: 50000 });
      await sendVersion(q.o.id, { via: 'whatsapp' });
      await approveAll(q.o.id, { only: q.ids });
      expect(await q.off()).toEqual([['approved', -22050]]);
      await answerLines([more.id], 'decline');
      expect(await q.off()).toEqual([['approved', -22050]]);
      const w = await asked([10000, 200000]);
      await addItem(w.o.id, { kind: 'fee', block: 'A', titleEn: 'Check D', unitPriceFils: 50000 });
      await sendVersion(w.o.id, { via: 'whatsapp' });
      await answerLines([w.ids[0]], 'approve');
      await answerLines([w.ids[1]], 'decline');
      expect(await w.phase()).toBe('wait');
      expect((await quickInvoice(w.o.id)).totalFils).toBe(9450);
    });

    it('an amount bigger than what is left: not agreed by itself, no invoice below nothing — the sheet puts it right', async () => {
      const q = await asked([10000, 200000], { grossFils: 50000 });
      await answerLines([q.ids[0]], 'approve');
      await answerLines([q.ids[1]], 'decline');
      expect(await q.off()).toEqual([['draft', -50000]]);
      await expect(quickInvoice(q.o.id)).rejects.toMatchObject({ code: 'err.discountTooBig' });
      expect(await db.versions.where('orderId').equals(q.o.id).count()).toBe(1);
      await setDiscount(q.o.id, { grossFils: 500 });
      expect((await quickInvoice(q.o.id)).totalFils).toBe(10000);
      // …while the rest covers it, it is theirs as it is
      const ok = await asked([10000, 200000], { grossFils: 5000 });
      await answerLines([ok.ids[0]], 'approve');
      await answerLines([ok.ids[1]], 'decline');
      expect(await ok.off()).toEqual([['approved', -5000]]);
    });

    it('«Убрать» and «Отменить»: the discount is back with the line — one line, two taken off by one, one waiting, a draft', async () => {
      const one = await asked([30000]);
      await approveAll(one.o.id);
      await dropLine(one.ids[0]);
      expect([await one.off(), await one.phase()]).toEqual([[['draft', 0]], 'look']);
      await expect(sendVersion(one.o.id, { via: 'whatsapp' })).rejects.toMatchObject({ code: 'err.nothingToSend' });
      await expect(quickInvoice(one.o.id)).rejects.toMatchObject({ code: 'err.nothingToInvoice' });
      await restoreFromBin(one.o.id, one.ids);
      expect(await one.total()).toBe(28350);
      expect((await quickInvoice(one.o.id)).totalFils).toBe(28350);
      const two = await asked([10000, 200000]);
      await approveAll(two.o.id);
      for (const id of two.ids) await dropLine(id);
      for (const id of two.ids) await restoreFromBin(two.o.id, [id]);
      expect(await two.total()).toBe(220500 * 0.9);
      const waits = await asked([30000]);
      await takeBack(waits.ids, { cancel: true });
      await restoreFromBin(waits.o.id, waits.ids);
      expect(await waits.total()).toBe(28350);
      const o = await job();
      const line = await addItem(o.id, { kind: 'fee', block: 'A', titleEn: 'Check A', unitPriceFils: 30000 });
      await setDiscount(o.id, { pctBp: 1000 });
      await restoreLines(await removeLines([line.id]));
      expect(grossOf(liveLines(await items(o.id)))).toBe(28350);
    });

    it('nothing left but the discount: the car just leaves; taken off by hand it is gone', async () => {
      const q = await asked([30000]);
      await answerLines(q.ids, 'decline');
      expect(nothingToBill(await items(q.o.id))).toBe(true);
      const sum = await asked([30000], { grossFils: 5000 });
      await answerLines(sum.ids, 'decline');
      expect([await sum.off(), await sum.total(), nothingToBill(await items(sum.o.id))]).toEqual([[['draft', -5000]], 0, true]);
      await setDiscount(q.o.id, null);
      expect(await q.off()).toEqual([]);
    });
  });

  it('round totals for one-tap discounts', () => {
    expect(roundTotals(33001)).toEqual([33000, 30000]);
    expect(roundTotals(10500)).toEqual([10000]);
    expect(roundTotals(5)).toEqual([]);
  });
});
