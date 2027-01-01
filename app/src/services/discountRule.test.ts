import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { STAMP } from '../db/syncHooks';
import { db, GarageDB, setDb, uid } from '../db/db';
import { pageQuotes } from '../domain/clientQuotes';
import { discountLines, grossOf, type DiscountSpec } from '../domain/discount';
import { liveLines } from '../domain/flow';
import { groupGross, groupsOf } from '../domain/lineGroups';
import { optionGross } from '../domain/quoteOptions';
import { toInvoice } from '../domain/oldDiscount';
import type { OrderItem } from '../domain/types';
import { undoneAnswers } from '../domain/wholeQuote';
import { setDiscount, syncDiscount } from './discount';
import { addItem, ensureLabourLine, recordDecisions, removeItem, restoreItem, sendVersion, updateItem } from './estimate';
import { answerLines, approveAll, dropLine, editInvoice, refuseAll, removeLines, repriceLine, restoreFromBin, restoreLines, reviseLine, setLineQty, setUnconfirmed, takeBack } from './flow';
import { withUndo } from './jobUndo';
import { syncLabourNames } from './labourName';
import { addLineGroup, chooseLineGroup, copyToGroup, dropCopies, markGroupsSent, moveToGroup, takeGroupAnswer } from './lineGroups';
import { addPayment, discountInInvoice, quickInvoice } from './money';
import { bundleAmountDue, checkIn, loadOrderBundle } from './orders';
import { addQuoteOption, chooseQuoteOption, markOptionsSent, toggleOptionLine } from './quoteOptions';
import { ensureSeed } from './seed';

/*
 * One rule of a percentage (v1.154.1, domain/discount.ts): it is the percentage of its own lines that still count, and stands where they
 * stand. The cases found on it, and random jobs of a manager against a model that knows nothing but the rule.
 */

let plate = 10000;
const job = async () => checkIn({ plate: { emirate: 'DXB', code: 'T', number: `${++plate}` }, make: 'Mitsubishi', model: 'Lancer', name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
const items = (id: string) => db.items.where('orderId').equals(id).toArray();
const total = async (id: string) => grossOf(liveLines(await items(id)));
const off = async (id: string) => discountLines(await items(id)).map((i) => `${i.approvalState} ${grossOf([i])}`);
const due = async (id: string) => bundleAmountDue((await loadOrderBundle(id))!);
const fee = async (id: string, name: string, unitPriceFils: number, more: Partial<OrderItem> = {}) => (await addItem(id, { kind: 'fee', block: 'A', titleEn: name, unitPriceFils, ...more })).id;
const send = async (id: string) => {
  const v = await sendVersion(id, { via: 'whatsapp' });
  return (v.whole ?? v).fixedGross;
};

/** A job of these prices (AED 1.00 = 100, VAT on top) with a discount, sent. */
async function asked(prices: number[], spec: DiscountSpec | null = { pctBp: 1000 }) {
  const { id } = await job();
  const ids: string[] = [];
  for (const [k, p] of prices.entries()) ids.push(await fee(id, `Check ${'ABC'[k]}`, p));
  if (spec) await setDiscount(id, spec);
  const told = await send(id);
  return { id, a: ids[0], b: ids[1], told };
}
/** The job as v1.144 kept it: its discount without the lines it is of. */
const asBefore = async (id: string) => {
  for (const d of discountLines(await items(id))) await db.items.update(d.id, { discountOf: undefined });
};
/** The same agreed to: 1,890.00, and C after it at its full price — 2,415.00. */
async function withLater() {
  const q = await asked([100000, 100000]);
  await approveAll(q.id);
  const c = await fee(q.id, 'Check C', 50000);
  await send(q.id);
  await answerLines([c], 'approve');
  return { ...q, c };
}

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
});

describe('a percentage is of its own lines — the cases found', () => {
  it.each<[string, (id: string) => Promise<unknown>, number]>([
    ['a lower price', (id: string) => repriceLine(id, 52500), 141750],
    ['a higher price', (id: string) => repriceLine(id, 210000), 283500],
    ['a quantity', (id: string) => setLineQty(id, 2), 283500],
  ])('0. %s while he thinks: the next quote says the sum he agrees to and the invoice has', async (_n, change, sum) => {
    for (const yes of ['lines', 'all'] as const) {
      const q = await asked([100000, 100000]);
      expect(q.told).toBe(189000);
      await change(q.a);
      expect(await total(q.id)).toBe(sum);
      expect(await send(q.id)).toBe(sum);
      if (yes === 'all') await approveAll(q.id);
      else for (const i of [q.b, q.a]) await answerLines([i], 'approve');
      expect([await total(q.id), await due(q.id)]).toEqual([sum, sum]);
      expect((await quickInvoice(q.id)).totalFils).toBe(sum);
    }
  });

  it('1. a line agreed to after it is never in it: renamed and agreed again, dropped, priced anew, and each taken back', async () => {
    const q = await withLater();
    expect(await total(q.id)).toBe(241500);
    await reviseLine(q.a);
    await updateItem(q.a, { titleEn: 'Check A1' });
    expect([await total(q.id), await send(q.id)]).toEqual([241500, 241500]);
    await answerLines([q.a], 'approve');
    expect([await total(q.id), await due(q.id)]).toEqual([241500, 241500]);
    for (const act of [() => dropLine(q.b), () => repriceLine(q.a, 60000)] as (() => Promise<unknown>)[]) {
      const { undo } = await withUndo(q.id, act);
      expect(await total(q.id)).not.toBe(241500);
      await undo();
      expect([await total(q.id), await off(q.id)]).toEqual([241500, ['approved -21000']]);
    }
    await dropLine(q.b);
    expect([await total(q.id), await due(q.id)]).toEqual([94500 + 52500, 94500 + 52500]);
    // back from the bin: under a new id, with its 10 %
    await restoreFromBin(q.id, [q.b]);
    expect(await total(q.id)).toBe(241500);
    expect(await send(q.id)).toBe(241500);
    await approveAll(q.id);
    expect((await quickInvoice(q.id)).totalFils).toBe(241500);
  });

  it('1. «Согласен» taken back with a line not sent yet beside it; given anew by hand it is of every line', async () => {
    const q = await asked([100000, 100000]);
    await fee(q.id, 'Check C', 50000);
    const { undo } = await withUndo(q.id, () => answerLines([q.a, q.b], 'approve'));
    await undo();
    expect([await total(q.id), await off(q.id)]).toEqual([241500, ['pending -21000']]);
    await setDiscount(q.id, { pctBp: 1000 });
    expect([await total(q.id), await send(q.id)]).toEqual([236250, 236250]);
  });

  it('2, 5. given on an invoice made while a line waits: of the lines on it, never under what is paid; the answer on the other leaves it', async () => {
    const q = await asked([100000, 100000], null);
    await answerLines([q.a], 'approve');
    await quickInvoice(q.id);
    await addPayment(q.id, { kind: 'payment', amountFils: 90000, method: 'cash' });
    await discountInInvoice(q.id, { pctBp: 1000 });
    expect(await due(q.id)).toBe(4500);
    await answerLines([q.b], 'approve');
    expect([await off(q.id), await total(q.id)]).toEqual([['approved -10500'], 199500]);
    await editInvoice(q.id);
    expect([await off(q.id), await total(q.id)]).toEqual([['approved -10500'], 199500]);
    expect((await quickInvoice(q.id)).totalFils).toBe(199500);
  });

  it('3. a price agreed in person, a line dropped: what is due is the job’s total, paid — nothing is owed', async () => {
    const q = await asked([100000, 100000]);
    await approveAll(q.id);
    await repriceLine(q.a, 115500);
    expect([await total(q.id), await due(q.id)]).toEqual([198450, 198450]);
    await addPayment(q.id, { kind: 'prepayment', amountFils: 198450, method: 'cash' });
    expect(await due(q.id)).toBe(0);
    const d = await asked([100000, 100000]);
    await approveAll(d.id);
    await dropLine(d.b);
    expect([await total(d.id), await due(d.id)]).toEqual([94500, 94500]);
  });

  it('6. refused first or last, by «Отказ» or taken off: the total and the next quote are of what is left at once', async () => {
    const q = await asked([10000, 200000]);
    await answerLines([q.b], 'decline');
    expect([await total(q.id), await off(q.id)]).toEqual([9450, ['pending -1050']]);
    const c = await fee(q.id, 'Check C', 10000);
    expect(await send(q.id)).toBe(9450 + 10500);
    await answerLines([c], 'approve');
    await answerLines([q.a], 'approve');
    expect((await quickInvoice(q.id)).totalFils).toBe(19950);
    const g = await asked([10000, 200000]);
    await removeLines([g.b]);
    await fee(g.id, 'Check C', 10000);
    expect(await send(g.id)).toBe(19950);
  });

  it('7. an invoice while a line waits: the lines agreed to with their part of the percentage, the rest of it for the others', async () => {
    const q = await asked([100000, 100000]);
    await answerLines([q.a], 'approve');
    await answerLines([q.b], 'decline');
    await fee(q.id, 'Check C', 50000);
    await send(q.id);
    expect(await due(q.id)).toBe(94500);
    expect((await quickInvoice(q.id)).totalFils).toBe(94500);
    const w = await asked([100000, 100000]);
    await answerLines([w.a], 'approve');
    expect([await total(w.id), await due(w.id)]).toEqual([189000, 94500]);
    expect((await quickInvoice(w.id)).totalFils).toBe(94500);
    await answerLines([w.b], 'approve');
    expect(await off(w.id)).toEqual(['approved -10500']);
    // changed after his «yes»: B goes on it, with the 10 % he was told
    await editInvoice(w.id);
    expect(await total(w.id)).toBe(189000);
    expect((await quickInvoice(w.id)).totalFils).toBe(189000);
  });

  it('a line without VAT and one with it: each rate its own discount line, kept at nothing while its line is off', async () => {
    const { id } = await job();
    await fee(id, 'Check A', 100000);
    const b = await fee(id, 'RTA fee', 50000, { vatRateBp: 0 });
    await setDiscount(id, { pctBp: 1000 });
    expect(await send(id)).toBe(94500 + 45000);
    await approveAll(id);
    const was = await off(id);
    const { undo } = await withUndo(id, () => dropLine(b));
    expect(await total(id)).toBe(94500);
    expect(liveLines(await items(id))).toHaveLength(2);
    await undo();
    expect(await off(id)).toEqual(was);
    await dropLine(b);
    // (a discount of nothing is no line of the invoice)
    const inv = await quickInvoice(id);
    expect([inv.totalFils, inv.lines.map((l) => l.gross)]).toEqual([94500, [105000, -10500]]);
    const z = await job();
    const [c] = [await fee(z.id, 'Check A', 100000), await fee(z.id, 'RTA fee', 50000, { vatRateBp: 0 })];
    await setDiscount(z.id, { pctBp: 1000 });
    await send(z.id);
    await approveAll(z.id);
    await dropLine(c);
    expect((await quickInvoice(z.id)).lines.map((l) => l.gross)).toEqual([50000, -5000]);
  });

  it('a job of before (no lines kept with its discount): opened — not a fils of it changes; one of its lines changed — the rule', async () => {
    // the sum he agreed to with a line refused, as v1.153 left it; and a line agreed later at its full price
    for (const later of [false, true]) {
      const q = later ? await withLater() : await asked([100000, 100000]);
      if (!later) await approveAll(q.id);
      if (!later) await db.items.update(q.b, { approvalState: 'declined' });
      for (const d of discountLines(await items(q.id))) await db.items.update(d.id, { discountOf: undefined, unitGrossFils: 21000, unitPriceFils: 20000 });
      const before = [await total(q.id), await due(q.id)];
      expect(before[0]).toBe(later ? 241500 : 84000);
      const were = await items(q.id);
      await syncDiscount(q.id);
      expect(await items(q.id)).toEqual(were);
      expect([await total(q.id), await due(q.id)]).toEqual(before);
      await repriceLine(q.a, 210000);
      expect(await total(q.id)).toBe(later ? 94500 + 189000 + 52500 : 189000);
    }
  });
});

describe('a job begun in v1.144 (the discount told keeps its sum, a new one is put beside it)', () => {
  /** The lines as that version left them: A back in the draft, changed; the discount waiting as it was told — 210.00. */
  async function begun(change: Partial<OrderItem>) {
    const q = await asked([100000, 100000]);
    await asBefore(q.id);
    await db.items.update(q.a, { approvalState: 'draft', lastVersionId: undefined, ...change });
    return q;
  }
  const cheaper: Partial<OrderItem> = { unitGrossFils: 52500, unitPriceFils: 50000 };
  it.each<[string, Partial<OrderItem>, number, number]>([
    ['a new price', cheaper, 136500, 141750],
    ['a quantity', { qty: 2 }, 294000, 283500],
  ])('%s, not sent yet: opened — as it was; the quote of now, his «yes» and the invoice are one sum', async (_n, change, was, sum) => {
    for (const given of [false, true]) {
      const q = await begun(change);
      if (given) await db.items.add({ ...discountLines(await items(q.id))[0], id: uid(), approvalState: 'draft', lastVersionId: undefined, unitGrossFils: 5250, unitPriceFils: 5000 });
      const were = await items(q.id);
      await syncDiscount(q.id);
      expect(await items(q.id)).toEqual(were);
      expect([await total(q.id), await due(q.id)]).toEqual([was - (given ? 5250 : 0), 0]);
      expect(grossOf(toInvoice((await loadOrderBundle(q.id))!))).toBe(sum - 94500);
      expect(await send(q.id)).toBe(sum);
      await approveAll(q.id);
      expect([await total(q.id), await due(q.id), (await quickInvoice(q.id)).totalFils]).toEqual([sum, sum, sum]);
    }
  });

  it('the quote went from that version too: what it said is what he agrees to — and what stands until a line of it changes', async () => {
    for (const then of ['invoice', 'price'] as const) {
      const q = await begun(cheaper);
      const [v1] = await db.versions.where('orderId').equals(q.id).toArray();
      const at = (s: (typeof v1.items)[number]) => (s.itemId === q.a ? { ...s, net: 50000, vat: 2500, gross: 52500 } : s);
      await db.versions.add({ ...v1, id: `${v1.id}-2`, number: 2, items: v1.items.filter((s) => s.itemId === q.a).map(at), fixedGross: 52500, whole: { items: v1.items.map(at), fixedGross: 136500, maxGross: 136500, recommendedGross: 0 } });
      await db.items.update(q.a, { approvalState: 'pending', lastVersionId: `${v1.id}-2` });
      const c = await fee(q.id, 'Check C', 10000);
      expect(await send(q.id)).toBe(136500 + 10500);
      await answerLines([q.a], 'approve');
      await answerLines([c, q.b], 'approve');
      expect([await total(q.id), await due(q.id)]).toEqual([147000, 147000]);
      if (then === 'price') await repriceLine(q.a, 105000);
      const sum = then === 'price' ? 189000 + 10500 : 147000;
      expect(grossOf(toInvoice((await loadOrderBundle(q.id))!))).toBe(sum);
      expect((await quickInvoice(q.id)).totalFils).toBe(sum);
    }
  });
});

describe('groups and options he chooses between', () => {
  const tab = async (id: string, g: string) => groupGross((await db.orders.get(id))!, await items(id), g);

  it('he changed his mind: the other group is at the sum he was told, whichever version sent them', async () => {
    for (const marked of [true, false]) {
      const { id } = await job();
      await fee(id, 'Check A', 100000);
      await setDiscount(id, { pctBp: 1000 });
      const two = (await addLineGroup(id, 'choice')).id;
      await fee(id, 'Check B', 60000, { group: two });
      const [one] = groupsOf((await db.orders.get(id))!).map((g) => g.id);
      expect([await tab(id, one), await tab(id, two)]).toEqual([94500, 56700]);
      if (marked) await markGroupsSent(id, [one, two]);
      else await db.orders.update(id, { groupsSent: { at: new Date().toISOString(), ids: [one, two] } });
      await takeGroupAnswer(id, one);
      expect([await total(id), await due(id), await tab(id, two)]).toEqual([94500, 94500, 56700]);
      // (typed in after he was told: at its full price)
      if (marked) await fee(id, 'Check C', 10000, { group: two });
      const sum = marked ? 56700 + 10500 : 56700;
      expect(await tab(id, two)).toBe(sum);
      await chooseLineGroup(id, two);
      expect(await total(id)).toBe(sum);
      await approveAll(id);
      expect([await total(id), await due(id), (await quickInvoice(id)).totalFils]).toEqual([sum, sum, sum]);
    }
  });

  /** A (and A2) in the first group, B in the second, 10 %, both sent; the first taken — by v1.144. */
  async function begun(first: 'agreed' | 'sent' = 'agreed') {
    const { id } = await job();
    const a = await fee(id, 'Check A', 100000);
    const a2 = await fee(id, 'Check A2', 20000);
    await setDiscount(id, { pctBp: 1000 });
    const two = (await addLineGroup(id, 'choice')).id;
    const b = await fee(id, 'Check B', 60000, { group: two });
    const [one] = groupsOf((await db.orders.get(id))!).map((g) => g.id);
    await db.orders.update(id, { groupsSent: { at: new Date().toISOString(), ids: [one, two] } });
    if (first === 'sent') await send(id);
    else await takeGroupAnswer(id, one);
    await asBefore(id);
    const sum = async () => [await total(id), await tab(id, two)];
    expect(await sum()).toEqual([113400, 56700]);
    return { id, a, a2, b, one, two, sum };
  }
  const billed = async (id: string) => {
    await approveAll(id);
    return [await total(id), await due(id), grossOf(toInvoice((await loadOrderBundle(id))!)), (await quickInvoice(id)).totalFils];
  };

  it.each(['agreed', 'sent'] as const)('begun in v1.144 (the first %s): whatever is done in the first group, the second is at the sum on its tab — chosen and on the invoice too', async (first) => {
    type Job = Awaited<ReturnType<typeof begun>>;
    for (const [change, one] of [
      [undefined, 113400],
      [(j: Job) => repriceLine(j.a, 52500), 47250 + 18900],
      [(j: Job) => setLineQty(j.a2, 2), 94500 + 37800],
      [(j: Job) => (first === 'sent' ? answerLines([j.a], 'decline') : dropLine(j.a)), 18900],
    ] as const) {
      const j = await begun(first);
      await change?.(j);
      expect(await j.sum()).toEqual([one, 56700]);
      await chooseLineGroup(j.id, j.two);
      expect([...(await j.sum()), await tab(j.id, j.one)]).toEqual([56700, 56700, one]);
      expect(await billed(j.id)).toEqual([56700, 56700, 56700, 56700]);
    }
  });

  it('begun in v1.144: a line of the first group added after his «yes» — at the sum on its tab when he comes back to it', async () => {
    const j = await begun();
    await fee(j.id, 'Check C', 10000);
    await asBefore(j.id);
    await chooseLineGroup(j.id, j.two);
    const back = await tab(j.id, j.one);
    await takeGroupAnswer(j.id, j.one);
    expect([await total(j.id), await tab(j.id, j.two)]).toEqual([back, 56700]);
  });

  it('the second group taken in v1.144 itself (its discount still the first one’s sum): the next quote and a line taken off — by the rule', async () => {
    for (const then of ['quote', 'drop'] as const) {
      const j = await begun();
      const c = await fee(j.id, 'Check C', 40000, { group: j.two });
      for (const i of [j.a, j.a2]) await db.items.update(i, { approvalState: 'draft', unconfirmed: 'group' });
      await db.orders.update(j.id, { groupOn: j.two });
      const on = then === 'quote' ? {} : { approvalState: 'approved' as const };
      for (const i of [j.b, c]) await db.items.update(i, { unconfirmed: undefined, ...on });
      expect(await total(j.id)).toBe(63000 + 42000 - 12600);
      if (then === 'quote') expect(await send(j.id)).toBe(94500);
      else await dropLine(c);
      const sum = then === 'quote' ? 94500 : 56700;
      expect([await total(j.id), await tab(j.id, j.one)]).toEqual([sum, 113400]);
      expect(await billed(j.id)).toEqual([sum, sum, sum, sum]);
    }
  });

  it('a group made after the quote was never told with the discount: its tab, his «yes» and the invoice — in full', async () => {
    const q = await asked([100000]);
    const two = (await addLineGroup(q.id, 'choice')).id;
    await fee(q.id, 'Check B', 60000, { group: two });
    expect(await tab(q.id, two)).toBe(63000);
    await takeGroupAnswer(q.id, two);
    expect((await quickInvoice(q.id)).totalFils).toBe(63000);
  });

  it('the quote’s options: the first chosen and agreed to, the second still at its sum', async () => {
    const { id } = await job();
    const a = await fee(id, 'Check A', 100000);
    const b = await fee(id, 'Check B', 20000);
    const c = await fee(id, 'Check C', 60000);
    await setDiscount(id, { pctBp: 1000 });
    const [x, y] = [await addQuoteOption(id), await addQuoteOption(id)];
    await toggleOptionLine(id, x.id, c);
    await toggleOptionLine(id, y.id, a);
    const gross = async () => Promise.all((await db.orders.get(id))!.quoteOptions!.map(async (o) => optionGross(await items(id), o)));
    expect(await gross()).toEqual([113400, 75600]);
    await markOptionsSent(id, [x.id, y.id]);
    await chooseQuoteOption(id, x.id);
    await approveAll(id);
    expect([await total(id), ...(await gross())]).toEqual([113400, 113400, 75600]);
    // (of v1.144 too, and A, which the second has not, taken off or changed — the second is at its sum)
    for (const was of [undefined, asBefore]) {
      const { undo } = await withUndo(id, async () => {
        await was?.(id);
        await (was ? dropLine(a) : reviseLine(a));
        expect((await gross())[1]).toBe(75600);
        await reviseLine(b);
        await chooseQuoteOption(id, y.id);
        expect([await total(id), (await gross())[1]]).toEqual([75600, 75600]);
      });
      await undo();
      expect(await total(id)).toBe(113400);
    }
  });
});

it('an amount off goes whole: with a line of it back in the draft and another waiting — «Выписать инвойс?» says what the invoice is', async () => {
  const q = await asked([100000, 100000], { grossFils: 10000 });
  expect(q.told).toBe(200000);
  await setLineQty(q.b, 2);
  expect(grossOf(toInvoice((await loadOrderBundle(q.id))!))).toBe(210000);
  expect((await quickInvoice(q.id)).totalFils).toBe(210000);
});

describe('a draft’s line changed — the discount with it, in the same write: nothing is left to the screen', () => {
  type Ids = { id: string; a: string; b: string };
  const cases: [string, (j: Ids) => Promise<unknown>, number][] = [
    ['× 2', (j) => updateItem(j.a, { qty: 2 }), 283500],
    ['a price', (j) => updateItem(j.a, { unitPriceFils: 50000 }), 141750],
    ['its own discount', (j) => updateItem(j.a, { lineOff: { pctBp: 2000 } }), 170100],
    ['without VAT', (j) => updateItem(j.a, { vatRateBp: 0 }), 184500],
    ['a line added', (j) => fee(j.id, 'Check C', 50000), 236250],
    ['taken off', (j) => removeItem(j.a), 94500],
    ['taken off and back', async (j) => restoreItem((await removeItem(j.a))!), 189000],
    ['not confirmed yet', (j) => setUnconfirmed([j.a], true), 94500],
    ['moved to the draft', async (j) => moveToGroup([j.a], (await addLineGroup(j.id, 'draft')).id), 94500],
    ['copied into an addition, and the copy dropped', async (j) => dropCopies((await copyToGroup([j.a], (await addLineGroup(j.id, 'parts')).id))!), 189000],
  ];
  it.each(cases)('%s', async (_name, change, sum) => {
    const { id } = await job();
    const a = await fee(id, 'Check A', 100000);
    const b = await fee(id, 'Check B', 100000);
    await setDiscount(id, { pctBp: 1000 });
    await change({ id, a, b });
    expect(await total(id)).toBe(sum);
    expect(await syncDiscount(id)).toBe(false);
    expect(await send(id)).toBe(sum);
    await approveAll(id);
    expect([await due(id), (await quickInvoice(id)).totalFils]).toEqual([sum, sum]);
  });

  it('one line × 2, as its sheet saves it: 1,890.00 at once, and the quote the same', async () => {
    const { id } = await job();
    const a = (await addItem(id, { kind: 'part', block: 'A', titleEn: 'Alternator', unitPriceFils: 100000 })).id;
    await setDiscount(id, { pctBp: 1000 });
    expect(await total(id)).toBe(94500);
    await updateItem(a, { qty: 2 });
    expect([await total(id), await off(id)]).toEqual([189000, ['draft -21000']]);
    expect(await send(id)).toBe(189000);
  });

  it('the labour charge the app prices itself: its new price with the discount', async () => {
    const { id } = await job();
    await addItem(id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS FRONT', unitPriceFils: 20000 });
    await ensureLabourLine(id);
    await setDiscount(id, { pctBp: 1000 });
    const rule = async () => {
      const l = (await items(id)).filter((i) => i.kind !== 'discount' && i.approvalState === 'draft' && !i.unconfirmed);
      expect(await total(id)).toBe(grossOf(l) - Math.round(grossOf(l) / 10));
      return grossOf(l);
    };
    const one = await rule();
    const p = await addItem(id, { kind: 'part', block: 'A', titleEn: 'TIMING CHAIN KIT', unitPriceFils: 50000 });
    await ensureLabourLine(id);
    expect(await rule()).toBeGreaterThan(one);
    await removeItem(p.id);
    await syncLabourNames(id);
    expect(await rule()).toBe(one);
  });

  it('a part off and «Отменить»: its labour charge with it — the sum as it was, and told so', async () => {
    const { id } = await job();
    const part = await addItem(id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR', unitPriceFils: 200000 });
    await addItem(id, { kind: 'part', block: 'A', titleEn: 'BATTERY', unitPriceFils: 50000 });
    await ensureLabourLine(id);
    await setDiscount(id, { pctBp: 1000 });
    const was = await total(id);
    expect(was).toBeGreaterThan(236250);
    const gone = await removeLines([part.id]);
    expect(await total(id)).toBe(47250);
    await restoreLines(gone);
    expect([await total(id), await send(id)]).toEqual([was, was]);
  });
});

/* ---------------- Random jobs ---------------- */

/** What a line, a quote or a job is, the moment it was written aside. */
const bare = <T extends object>(x: T) => JSON.stringify(Object.fromEntries(Object.entries(x).filter(([k, v]) => k !== STAMP && k !== 'updatedAt' && v !== undefined).sort(([a], [b]) => a.localeCompare(b))));

function random(seed: number) {
  let s = seed;
  const next = () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
  return { next, int: (n: number) => Math.floor(next() * n), pick: <T,>(l: readonly T[]) => l[Math.floor(next() * l.length)] };
}

const ACTS = ['add', 'send', 'send', 'send', 'yes', 'yes', 'yesAll', 'no', 'no', 'drop', 'revise', 'price', 'price', 'qty', 'takeBack', 'bin', 'remove', 'refuseAll', 'again', 'edit', 'edit'] as const;

/** One job: the percentage by the rule from the test's own notes (its lines by name) against the app after every step. */
async function play(seed: number): Promise<number> {
  const r = random(seed);
  const { id } = await job();
  const pctBp = r.pick([1000, 750, 333]);
  const log: string[] = [`seed ${seed}, ${pctBp}`];
  let n = 0;
  // its own lines: undefined — nobody was told, all of them
  let own: Set<string> | undefined;
  const say = (what: string) => `${what}\n${log.join(' | ')}`;
  const add = async () => {
    const name = `L${n++}`;
    await fee(id, name, 100 * (1 + r.int(3000)) + r.pick([0, 0, 33]), { qty: r.pick([1, 1, 3]), vatRateBp: r.pick([500, 500, 0]) });
    log.push(`add ${name}`);
  };
  const lines = async () => (await items(id)).filter((i) => i.kind !== 'discount' && ['draft', 'pending', 'approved'].includes(i.approvalState));
  const part = (l: OrderItem[]) => Math.round((grossOf(l.filter((i) => !own || own.has(i.titleEn!))) * pctBp) / 10000);
  const versions = new Map<string, string>();
  const answers = new Map<string, string>();
  const check = async () => {
    const l = await lines();
    const t = await total(id);
    // I2, I3: the percentage of its own lines, whatever happened to them; never below nothing
    expect(t, say('the total')).toBe(grossOf(l) - part(l));
    expect(t, say('below nothing')).toBeGreaterThanOrEqual(0);
    // opened — the same
    await syncDiscount(id);
    expect(await total(id), say('opened')).toBe(t);
    // I5: what is due is the lines agreed to with their part of it; all agreed — the total
    const yes = l.filter((i) => i.approvalState === 'approved');
    expect(await due(id), say('due')).toBe(grossOf(yes) - part(yes));
    // I4: what he was sent and answered does not change
    for (const v of await db.versions.where('orderId').equals(id).toArray()) {
      const now = JSON.stringify([v.items, v.whole, v.fixedGross]);
      expect(now, say('a quote changed')).toBe(versions.get(v.id) ?? now);
      versions.set(v.id, now);
    }
    const ds = await db.decisions.where('orderId').equals(id).toArray();
    for (const [k, d] of answers) expect(ds.some((x) => x.id === k && bare(x) === d), say('an answer changed')).toBe(true);
    for (const d of ds) answers.set(d.id, bare(d));
    expect(new Set(discountLines(await items(id)).map((i) => i.approvalState)).size, say('in two states')).toBe(1);
  };
  await add();
  await add();
  await setDiscount(id, { pctBp });
  await check();
  let steps = 0;
  for (let k = 0; k < 9; k++) {
    const l = await lines();
    const of = (s: string) => l.filter((i) => i.approvalState === s);
    const [draft, waiting, agreed] = [of('draft'), of('pending'), of('approved')];
    const act = r.pick(ACTS);
    const name = (i: OrderItem) => i.titleEn!;
    let change: (() => Promise<unknown>) | undefined;
    if (act === 'add' && n < 6) await add();
    else if (act === 'send' && draft.length) {
      const before = await total(id);
      log.push('send');
      // I1: he is told the job’s total of now
      expect(await send(id), say('told')).toBe(before);
      own ??= new Set(l.map(name));
    } else if (act === 'again' && l.length) {
      log.push('discount again');
      await setDiscount(id, { pctBp });
      own = undefined;
    } else if (act === 'yes' && waiting.length) {
      const i = r.pick(waiting);
      log.push(`yes ${name(i)}`);
      change = () => answerLines([i.id], 'approve');
    } else if (act === 'yesAll' && waiting.length) {
      log.push('yes to all');
      const by = r.pick([0, 1]);
      change = async () => {
        if (by) return answerLines(waiting.map((i) => i.id), 'approve');
        // his answer on a quote whole, its discount lines with it
        for (const v of await db.versions.where('orderId').equals(id).toArray()) {
          const open = (await db.items.bulkGet(v.items.map((s) => s.itemId))).filter((i) => i?.approvalState === 'pending' && i.lastVersionId === v.id);
          if (open.length) await recordDecisions(v.id, open.map((i) => ({ itemId: i!.id, decision: 'approve' as const })), 'messenger');
        }
      };
    } else if (act === 'no' && waiting.length) {
      const i = r.pick(waiting);
      log.push(`no ${name(i)}`);
      change = () => answerLines([i.id], 'decline');
    } else if (act === 'refuseAll' && waiting.length && agreed.length) {
      log.push('no to all');
      await refuseAll(id);
    } else if (act === 'drop' && agreed.length) {
      const i = r.pick(agreed);
      log.push(`drop ${name(i)}`);
      change = () => dropLine(i.id);
    } else if (act === 'bin' && agreed.length) {
      const i = r.pick(agreed);
      const before = await total(id);
      log.push(`drop and bin ${name(i)}`);
      await dropLine(i.id);
      await restoreFromBin(id, [i.id]);
      expect(await total(id), say('back from the bin')).toBe(before);
    } else if (act === 'remove' && draft.length) {
      const i = r.pick(draft);
      const before = await total(id);
      log.push(`remove, undo ${name(i)}`);
      await restoreLines(await removeLines([i.id]));
      expect(await total(id), say('removed and back')).toBe(before);
    } else if (act === 'edit' && draft.length) {
      // a draft as its sheet saves it: its price, how many, its own discount
      const i = r.pick(draft);
      log.push(`edit ${name(i)}`);
      await updateItem(i.id, r.pick<Partial<OrderItem>>([{ unitPriceFils: 100 * (1 + r.int(3000)), unitGrossFils: undefined }, { qty: (i.qty || 1) + 1 }, { lineOff: i.lineOff ? undefined : { pctBp: 1500 } }]));
    } else if (act === 'revise' && agreed.length) {
      const i = r.pick(agreed);
      log.push(`revise ${name(i)}`);
      change = () => reviseLine(i.id);
    } else if (act === 'takeBack' && waiting.length) {
      const i = r.pick(waiting);
      const cancel = r.next() < 0.5;
      log.push(`take back ${name(i)}${cancel ? ' off' : ''}`);
      change = () => takeBack([i.id], { cancel });
    } else if ((act === 'price' || act === 'qty') && (waiting.length || agreed.length)) {
      const i = r.pick([...waiting, ...agreed]);
      const to = 100 * (1 + r.int(3000));
      log.push(`${act} ${name(i)}`);
      change = () => (act === 'price' ? repriceLine(i.id, to) : setLineQty(i.id, i.qty + 1));
    } else continue;
    if (change) {
      const shot = async () => [...(await items(id)).map(bare).sort(), String(await total(id)), String(await due(id))];
      const before = await shot();
      const had = new Map((await db.versions.where('orderId').equals(id).toArray()).map((v) => [v.id, v.status]));
      if (r.next() < 0.4) {
        // I6: «Отменить» — the lines, the discount, its state and the sums as they were
        const { undo } = await withUndo(id, change);
        await undo();
        log.push('undo');
        expect(await shot(), say('undone')).toEqual(before);
        for (const v of await db.versions.where('orderId').equals(id).toArray()) expect(v.status, say('a quote undone')).toBe(had.get(v.id) ?? 'withdrawn');
      } else await change();
    }
    await check();
    steps++;
  }
  // The end. The button says what the invoice will be (I5); told and agreed whole — it is that sum (I1).
  const l = await lines();
  if (r.next() < 0.6 && l.some((i) => i.approvalState === 'draft')) {
    log.push('send');
    await send(id);
    own ??= new Set(l.map((i) => i.titleEn!));
  }
  const waits = (await lines()).filter((i) => i.approvalState === 'pending');
  const all = r.next() < 0.6;
  if (all && waits.length) {
    const told = await total(id);
    await answerLines(waits.map((i) => i.id), 'approve');
    log.push('yes to all');
    expect(await total(id), say('agreed')).toBe(told);
    await check();
  }
  const button = grossOf(toInvoice((await loadOrderBundle(id))!));
  const going = (await lines()).filter((i) => i.approvalState !== 'pending');
  expect(button, say('«Готово»')).toBe(grossOf(going) - part(going));
  if (!going.length || button <= 0) return steps;
  const inv = await quickInvoice(id);
  log.push('invoice');
  expect(inv.totalFils, say('the invoice')).toBe(button);
  if (all) expect(await total(id), say('the total is the invoice')).toBe(button);
  expect(await due(id), say('due by the invoice')).toBe(button);
  // I4: an answer after it changes neither the invoice nor its discount
  const kept = [JSON.stringify(await db.invoices.get(inv.id)), ...(await off(id))];
  for (const i of (await lines()).filter((x) => x.approvalState === 'pending')) await answerLines([i.id], r.pick(['approve', 'decline'] as const));
  expect([JSON.stringify(await db.invoices.get(inv.id)), ...(await off(id))], say('after the invoice')).toEqual(kept);
  return steps;
}

describe('random jobs against the rule', () => {
  it('the sum told, agreed, due and invoiced is one; taken back — as it was', async () => {
    let steps = 0;
    for (let seed = 1; seed <= 50; seed++) steps += await play(seed * 7919);
    expect(steps).toBeGreaterThan(150);
  }, 30000);

  it('an amount off: what is told is the total, «Готово» is the invoice', async () => {
    for (let seed = 1; seed <= 20; seed++) {
      const r = random(seed * 104729);
      const q = await asked([100000, 60000, 30000], { grossFils: 100 * (1 + r.int(200)) });
      const say = (what: string) => `${what}, seed ${seed}`;
      for (let k = 0; k < 6; k++) {
        const l = (await items(q.id)).filter((i) => i.kind !== 'discount' && ['draft', 'pending', 'approved'].includes(i.approvalState));
        const i = r.pick(l);
        const act = r.int(6);
        if (act === 0 && l.length < 6) await fee(q.id, 'Check', 50000);
        else if (act === 1 && l.some((x) => x.approvalState === 'draft')) expect(await total(q.id), say('told')).toBe(await send(q.id));
        else if (act === 2) await answerLines([i.id], 'approve');
        else if (act === 3 && l.length > 2) await answerLines([i.id], 'decline');
        else if (act === 4) await setLineQty(i.id, i.qty + 1);
        else if (act === 5 && i.approvalState !== 'draft') await repriceLine(i.id, 52500 + 100 * r.int(300));
      }
      const b = (await loadOrderBundle(q.id))!;
      if (b.items.every((i) => i.kind === 'discount' || !['draft', 'approved'].includes(i.approvalState))) continue;
      const button = grossOf(toInvoice(b));
      expect((await quickInvoice(q.id)).totalFils, say('«Готово»')).toBe(button);
    }
  });

  it('the customer’s page: what he agreed to there is what the job has', async () => {
    const page = async (id: string) => {
      const b = (await loadOrderBundle(id))!;
      const undone = undoneAnswers(b.decisions, b.items, b.events);
      return pageQuotes({ items: b.items, versions: b.versions.filter((v) => v.status !== 'withdrawn'), decisions: b.decisions.filter((d) => !undone.has(d.id)), payments: [], invoices: [], pdfs: new Map() }).at(-1)?.total;
    };
    // the two found: 1,000.00 and 1,449.00 on the page
    const one = await asked([100000, 100000], { grossFils: 10000 });
    await answerLines([one.b], 'decline');
    await answerLines([one.a], 'approve');
    expect([await page(one.id), (await quickInvoice(one.id)).totalFils]).toEqual([95000, 95000]);
    const two = await asked([100000, 100000]);
    const c = await fee(two.id, 'Check C', 50000);
    await send(two.id);
    await answerLines([two.b], 'decline');
    await answerLines([two.a, c], 'approve');
    expect([await page(two.id), (await quickInvoice(two.id)).totalFils]).toEqual([147000, 147000]);
    let steps = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const r = random(seed * 6700417);
      const { id } = await job();
      const log: string[] = [`seed ${seed}`];
      const add = (k: string) => fee(id, `Check ${k}`, 100 * (100 + r.int(3000)), { vatRateBp: r.pick([500, 500, 0]) });
      for (const k of ['A', 'B', 'C']) await add(k);
      const spec = r.int(3) ? { pctBp: r.pick([1000, 750, 333]) } : { grossFils: 100 * (1 + r.int(150)) };
      await setDiscount(id, spec);
      log.push(JSON.stringify(spec));
      await send(id);
      for (let k = 0; k < 7; k++) {
        const l = (await items(id)).filter((i) => i.kind !== 'discount');
        const [waits, yes] = ['pending', 'approved'].map((x) => l.filter((i) => i.approvalState === x));
        const act = r.int(9);
        if (act === 8 && waits.length) {
          // (answered, taken back, and the line at another price or off: nothing of it on the page)
          const i = r.pick(waits);
          await (await withUndo(id, () => answerLines([i.id], r.pick(['approve', 'decline'] as const)))).undo();
          if (r.int(2)) await repriceLine(i.id, 52500 + 100 * r.int(900));
          else await takeBack([i.id], { cancel: true });
        } else if (act < 3 && waits.length) await answerLines([r.pick(waits).id], 'approve');
        else if (act < 5 && waits.length) await answerLines([r.pick(waits).id], 'decline');
        else if (act === 5) (await add(`L${k}`), await send(id));
        else if (act === 6 && yes.length) await repriceLine(r.pick(yes).id, 52500 + 100 * r.int(900));
        else if (act === 7 && yes.length > 1) {
          // (off the job — and a quote after it)
          await dropLine(r.pick(yes).id);
          await add(`N${k}`);
          await send(id);
          await answerLines((await items(id)).filter((i) => i.approvalState === 'pending' && i.kind !== 'discount').map((i) => i.id), 'approve');
        } else continue;
        log.push(String(act));
        steps++;
        expect((await page(id)) ?? 0, log.join(' | ')).toBe(await due(id));
      }
    }
    expect(steps).toBeGreaterThan(150);
  }, 30000);

  it('groups sent, one taken and then another: the sum on the tab is the total, the quote and the invoice', async () => {
    for (let seed = 1; seed <= 12; seed++) {
      const r = random(seed * 15485863);
      const say = (what: string) => `${what}, seed ${seed}`;
      const { id } = await job();
      const price = () => 100 * (100 + r.int(3000));
      await fee(id, 'Check', price());
      const ids = [groupsOf((await db.orders.get(id))!)[0].id];
      for (let k = 0; k < 2; k++) ids.push((await addLineGroup(id, 'choice')).id);
      for (const g of ids) for (let k = 0; k < 1 + r.int(2); k++) await fee(id, 'Check', price(), { group: g, vatRateBp: r.pick([500, 0]) });
      await setDiscount(id, { pctBp: r.pick([1000, 750]) });
      const tab = async (g: string) => groupGross((await db.orders.get(id))!, await items(id), g);
      const told = new Map<string, number>();
      for (const g of ids) told.set(g, await tab(g));
      await markGroupsSent(id, ids);
      let on = ids[0];
      for (let k = 0; k < 4; k++) {
        on = r.pick(ids);
        if (r.int(2)) await takeGroupAnswer(id, on);
        else {
          await chooseLineGroup(id, on);
          if (r.int(2) && (await items(id)).some((i) => i.approvalState === 'draft' && !i.unconfirmed && i.kind !== 'discount')) expect(await send(id), say('sent')).toBe(told.get(on));
        }
        expect(await total(id), say('the total')).toBe(told.get(on));
        for (const g of ids) expect(await tab(g), say('a tab')).toBe(told.get(g));
        // (every other job — as v1.144 left it)
        if (seed % 2 && r.int(2)) await asBefore(id);
      }
      await approveAll(id);
      expect([await due(id), (await quickInvoice(id)).totalFils], say('the invoice')).toEqual([told.get(on), told.get(on)]);
    }
  });
});
