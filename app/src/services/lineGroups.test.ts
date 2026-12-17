import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { jobPhase, liveLines } from '../domain/flow';
import { activeInvoice } from '../domain/invoice';
import { byPosition, itemAmounts } from '../domain/items';
import { asideFixes, chosenGroup, groupGross, groupLines, groupQuote, groupsAwaiting, groupsOf, groupsToSend, hasGroups, unpricedIn } from '../domain/lineGroups';
import { setDiscount } from './discount';
import { addItem, ensureLabourLine, sendVersion } from './estimate';
import { approveAll, removeLines, restoreLines, setUnconfirmed } from './flow';
import { addLineGroup, chooseLineGroup, copyToGroup, dropCopies, markGroupsSent, moveToGroup, putLinesBack, removeLineGroup, renameLineGroup, restoreLineGroup, takeGroupAnswer } from './lineGroups';
import { quickInvoice } from './money';
import { bundleAmountDue, checkIn, loadOrderBundle } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.45 — the job's groups of lines (the owner's note #40, his choice: alternatives). One group is the job's — its lines the quote,
 * «Готово», the invoice, the money; another group waits aside: its lines drafts out of every total, its own quote and labour charge.
 */

const job = () =>
  checkIn({ plate: { emirate: 'DXB', code: 'G', number: String(Math.floor(Math.random() * 90000) + 10000) }, make: 'Nissan', model: 'Pathfinder', name: 'Group Test', phone: '050 222 3344', docLanguage: 'en', complaint: 'Front noise', arrivedNow: true });

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

const lines = async (orderId: string) => db.items.where('orderId').equals(orderId).toArray();

describe('v1.45: a job’s groups of lines', () => {
  it('«＋» — an empty group aside; a line added on its tab is aside (out of the job’s total), with its own labour charge', async () => {
    const o = await job();
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS ORIGINAL', unitPriceFils: 30000 });
    await ensureLabourLine(o.id);
    const total = groupGross((await db.orders.get(o.id))!, await lines(o.id), chosenGroup((await db.orders.get(o.id))!));

    const g2 = await addLineGroup(o.id, 'choice');
    let order = (await db.orders.get(o.id))!;
    expect([hasGroups(order), groupsOf(order).length, chosenGroup(order)]).toEqual([true, 2, groupsOf(order)[0].id]);
    expect(groupLines(order, await lines(o.id), g2.id)).toEqual([]);

    const copy = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS AFTERMARKET', unitPriceFils: 15000, group: g2.id });
    await ensureLabourLine(o.id, g2.id);
    const all = await lines(o.id);
    expect((await db.items.get(copy.id))!.unconfirmed).toBe('group');
    // The job's money: its own group only.
    expect(liveLines(all).map((i) => i.id)).not.toContain(copy.id);
    expect(groupGross(order, all, chosenGroup(order))).toBe(total);
    // The group aside: its quote — its part and its own labour charge, named by its part (no «AFTERMARKET» in it: v0.80).
    const q2 = groupQuote(order, all, g2.id);
    // v1.76: an option is a job of its own — its pads bring its own discs' skimming
    expect(q2.map((i) => i.titleEn)).toEqual(['FRONT BRAKE PADS AFTERMARKET', 'DISC SKIMMING', 'LABOUR CHARGES: FRONT BRAKE PADS']);
    expect(groupLines(order, all, chosenGroup(order)).map((i) => i.id)).toContain(pads.id);
    // Its «?» cannot make a line aside count.
    await setUnconfirmed([copy.id], false);
    expect((await db.items.get(copy.id))!.unconfirmed).toBe('group');
    await renameLineGroup(o.id, g2.id, '  Aftermarket  ');
    order = (await db.orders.get(o.id))!;
    expect(groupsOf(order)[1].name).toBe('Aftermarket');
  });

  it('move and copy between groups: drafts move (and back with «Отменить»), a copy is a draft of its own there', async () => {
    const o = await job();
    const a = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'LOWER ARM LEFT', unitPriceFils: 26000 });
    const b = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'AXLE BOOT', unitPriceFils: 2800 });
    const g2 = await addLineGroup(o.id, 'choice');
    const moved = (await moveToGroup([b.id], g2.id))!;
    expect((await db.items.get(b.id))!).toMatchObject({ group: g2.id, unconfirmed: 'group' });
    await putLinesBack(moved);
    expect((await db.items.get(b.id))!.unconfirmed).toBeUndefined();

    const copied = (await copyToGroup([a.id, b.id], g2.id))!;
    expect(copied.ids).toHaveLength(2);
    const order = (await db.orders.get(o.id))!;
    const all = await lines(o.id);
    expect(groupLines(order, all, g2.id).sort(byPosition).map((i) => i.titleEn)).toEqual(['LOWER ARM LEFT', 'AXLE BOOT']);
    expect(groupLines(order, all, g2.id).every((i) => i.approvalState === 'draft' && i.unconfirmed === 'group')).toBe(true);
    // The originals stay the job's.
    expect(liveLines(all).map((i) => i.id).sort()).toEqual([a.id, b.id].sort());
    await dropCopies(copied);
    expect(groupLines((await db.orders.get(o.id))!, await lines(o.id), g2.id)).toEqual([]);
  });

  it('a line the customer was told of does not move (a copy can go); choosing the other group takes the quote back', async () => {
    const o = await job();
    const a = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'WHEEL BEARING ORIGINAL', unitPriceFils: 40000 });
    await sendVersion(o.id, { via: 'whatsapp' });
    expect((await db.items.get(a.id))!.approvalState).toBe('pending');
    const g2 = await addLineGroup(o.id, 'choice');
    expect(await moveToGroup([a.id], g2.id)).toBeNull();
    const copy = (await copyToGroup([a.id], g2.id))!;
    await db.items.update(copy.ids[0], { titleEn: 'WHEEL BEARING AFTERMARKET', unitPriceFils: 19000 });

    // The customer chose the copy.
    const r = await chooseLineGroup(o.id, g2.id);
    expect(r.told).toBe(true);
    const b = (await loadOrderBundle(o.id))!;
    expect(chosenGroup(b.order)).toBe(g2.id);
    expect((await db.items.get(a.id))!).toMatchObject({ approvalState: 'draft', unconfirmed: 'group' });
    expect((await db.items.get(copy.ids[0]))!.unconfirmed).toBeUndefined();
    expect(liveLines(b.items).map((i) => i.id)).toEqual([copy.ids[0]]);
    expect(jobPhase({ order: b.order, items: b.items, invoices: b.invoices, dueFils: bundleAmountDue(b) })).toBe('price');
    expect(asideFixes(b.order, b.items)).toEqual([]);

    // Agreed and invoiced: the chosen group's lines only.
    await approveAll(o.id);
    const inv = await quickInvoice(o.id);
    expect(inv.lines.map((l) => l.description)).toEqual(['WHEEL BEARING AFTERMARKET']);
    expect(activeInvoice((await loadOrderBundle(o.id))!.invoices)?.totalFils).toBe(itemAmounts((await db.items.get(copy.ids[0]))!).gross);
    // After the invoice the groups do not change.
    await expect(chooseLineGroup(o.id, groupsOf(b.order)[0].id)).rejects.toThrow();
  });

  it('only drafts: choosing back and forth with nothing told — no question; the discount follows the group chosen', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE DISC', unitPriceFils: 40000 });
    await setDiscount(o.id, { pctBp: 1000 });
    const g2 = await addLineGroup(o.id, 'choice');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE DISC COPY', unitPriceFils: 20000, group: g2.id });
    const first = chosenGroup((await db.orders.get(o.id))!);
    const r = await chooseLineGroup(o.id, g2.id);
    expect(r).toEqual({ from: first, told: false });
    const b = (await loadOrderBundle(o.id))!;
    const off = liveLines(b.items).filter((i) => i.kind === 'discount');
    // 10 % of the copy's 200 + VAT.
    expect(off.reduce((s, i) => s + itemAmounts(i).gross, 0)).toBe(-2100);
    await chooseLineGroup(o.id, r.from);
    expect(chosenGroup((await db.orders.get(o.id))!)).toBe(first);
  });

  it('a group off the job: its drafts into the bin; «Отменить» brings the group and its lines back; the job’s own group stays', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'RADIATOR', unitPriceFils: 50000 });
    const g2 = await addLineGroup(o.id, 'choice');
    const x = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'RADIATOR COPY', unitPriceFils: 25000, group: g2.id });
    const first = chosenGroup((await db.orders.get(o.id))!);
    await expect(removeLineGroup(o.id, first)).rejects.toThrow();
    const gone = await removeLineGroup(o.id, g2.id);
    expect(await db.items.get(x.id)).toBeUndefined();
    expect(hasGroups((await db.orders.get(o.id))!)).toBe(false);
    await restoreLineGroup(gone);
    const order = (await db.orders.get(o.id))!;
    expect(groupLines(order, await lines(o.id), g2.id).map((i) => i.id)).toEqual([x.id]);
    expect((await db.items.get(x.id))!.unconfirmed).toBe('group');
  });

  it('v1.45.1: every group to the customer — the groups with lines, unpriced ones stop it; his «2» agrees group 2, asked no more', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'CV JOINT ORIGINAL', unitPriceFils: 60000 });
    const g2 = await addLineGroup(o.id, 'choice');
    let order = (await db.orders.get(o.id))!;
    // One group with lines — nothing to choose between.
    expect(groupsToSend(order, await lines(o.id), 'en')).toEqual([]);
    const copy = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'CV JOINT AFTERMARKET', group: g2.id });
    let out = groupsToSend(order, await lines(o.id), 'en');
    expect(out.map((g) => g.name)).toEqual(['Main works', 'Group 2']);
    expect(unpricedIn(out)).toBe(1);
    await db.items.update(copy.id, { unitPriceFils: 30000 });
    out = groupsToSend(order, await lines(o.id), 'en');
    expect(unpricedIn(out)).toBe(0);

    await markGroupsSent(o.id, out.map((g) => g.id));
    order = (await db.orders.get(o.id))!;
    expect(groupsAwaiting(order)).toEqual(out.map((g) => g.id));
    // Nothing frozen, nothing agreed: still drafts, the job's total its own group's.
    expect((await lines(o.id)).every((i) => i.approvalState === 'draft')).toBe(true);

    await takeGroupAnswer(o.id, g2.id);
    const b = (await loadOrderBundle(o.id))!;
    expect(chosenGroup(b.order)).toBe(g2.id);
    expect(groupsAwaiting(b.order)).toEqual([]);
    expect(b.items.find((i) => i.id === copy.id)!.approvalState).toBe('approved');
    expect(b.items.find((i) => i.titleEn === 'CV JOINT ORIGINAL')!).toMatchObject({ approvalState: 'draft', unconfirmed: 'group' });
  });

  it('v1.45.1: choosing a group by hand after the groups went — he chose (his later «2» is not asked)', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'HEADLIGHT LEFT ORIGINAL', unitPriceFils: 90000 });
    const g2 = await addLineGroup(o.id, 'choice');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'HEADLIGHT LEFT COPY', unitPriceFils: 40000, group: g2.id });
    const order = (await db.orders.get(o.id))!;
    await markGroupsSent(o.id, groupsToSend(order, await lines(o.id), 'en').map((g) => g.id));
    await chooseLineGroup(o.id, g2.id);
    expect((await db.orders.get(o.id))!.groupsSent?.answered).toBeTruthy();
  });

  it('a line back from the bin after another group was chosen: its flag follows the group chosen now', async () => {
    const o = await job();
    const a = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'SPARK PLUGS', unitPriceFils: 12000 });
    const g2 = await addLineGroup(o.id, 'choice');
    const [removed] = await removeLines([a.id]);
    await chooseLineGroup(o.id, g2.id);
    await restoreLines([removed]);
    expect((await db.items.get(a.id))!.unconfirmed).toBe('group');
  });
});
