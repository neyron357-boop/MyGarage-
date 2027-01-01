import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { boxDay } from '../domain/cash';
import { dubaiDate, forgetLastNow, shiftDay } from '../domain/dates';
import { isOwnerSlot, OWNER_TABLES, ownerFeed, type OwnerRecords } from '../owner/feed';
import { cashNow, newestFirst } from '../owner/sums';
import { dayToSummarize } from './dailySummary';
import { openCreditors, payDebtTo, undoDebtPaid } from './debtPay';
import { dayChecks, dayText, loadDay } from './dayReport';
import { removeEntry, restoreEntry, splitExpense, undoSplitExpense, updateEntry, type EntryPatch, type EntryRef } from './entries';
import { addItem } from './estimate';
import { loadFinance, reportOf } from './finance';
import { approveAll } from './flow';
import { addIncome, loadLedger, setOpeningBalances } from './ledger';
import { addCashMovement, addExpense, addPayment, cashBoxFor, cashState, closeCashDay, quickInvoice, setClosingReason } from './money';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.154.1 — what a count held is told by the moment it was made; the day it is written on is the last day of its cash. Every case is played
 * day by day through the services, then asked of every place that says it: the cash box, the money book, the day's report, the Money Tracker
 * and its Excel, the owner's app. The clock is set by hand; the days are invented and nothing depends on today.
 */

let D0 = '2027-03-02';
/** Day `n` of the case. */
const d = (n: number) => shiftDay(D0, n);
const at = (n: number, hhmm: string) => vi.setSystemTime(new Date(`${d(n)}T${hhmm}:00+04:00`));
const when = (n: number, hhmm: string) => new Date(`${d(n)}T${hhmm}:00+04:00`).toISOString();
const parts = async () => (await db.expenseCategories.where('code').equals('parts').first())!.id;
const spend = async (n: number, fils: number, method: 'cash' | 'card' = 'cash') => addExpense({ date: d(n), categoryId: await parts(), amountFils: fils, vatFils: 0, method });
const sell = (n: number, fils: number, method: 'cash' | 'card' = 'cash') => addIncome({ date: d(n), category: 'sales', amountFils: fils, method });
const closing = async (id: string) => (await db.cashClosings.get(id))!;
const asks = async () => {
  const st = await cashState();
  return boxDay(st.lines.map((l) => l.date), st.lastClosing, dubaiDate());
};
/** The report of a day: is the count asked for, what it says of the box. */
const report = async (n: number) => {
  const day = await loadDay(d(n));
  return { cash: day.r.cash, asked: (await dayChecks(day, 'ru')).some((c) => c.kind === 'count'), box: dayText(day).split('\n')[1] };
};

/** The records as the garage's server has them for the owner's app. */
async function records(): Promise<OwnerRecords> {
  const out: Record<string, unknown> = {};
  for (const name of OWNER_TABLES) {
    const rows = JSON.parse(JSON.stringify(await db.table(name).toArray())) as { slot?: string; id: string }[];
    out[name] = name === 'settings' ? rows.find((r) => r.id === 'main') : name === 'media' ? rows.filter((r) => isOwnerSlot(r.slot ?? '')) : rows;
  }
  return out as unknown as OwnerRecords;
}

/** What every place says of the cash is one: the box, the book, the owner's app; the cash after each count is the cash counted. */
async function agree(fils: number) {
  const [st, book, r] = await Promise.all([cashState(), loadLedger(), records()]);
  expect([st.expected, book.cash]).toEqual([fils, fils]);
  for (const e of book.entries) if (e.closing) expect(e.cashAfter).toBe(e.closing.actualFils);
  const feed = ownerFeed(r);
  const now = cashNow(newestFirst(feed.ops), feed.head);
  expect([feed.head.cash.f, now.from + now.rows.reduce((s, x) => s + x.f, 0)]).toEqual([fils, fils]);
  if (now.count) expect(now.from).toBe(now.count.count!.actual);
  // The closings go one from another.
  const made = (await db.cashClosings.toArray()).sort((a, b) => a.closedAt.localeCompare(b.closedAt));
  made.forEach((c, i) => i && expect([c.openingFils, c.date >= made[i - 1].date]).toEqual([made[i - 1].actualFils, true]));
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});
beforeEach(() => forgetLastNow());

/** A job to be paid, invoiced. */
async function job() {
  const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '45454' }, make: 'Toyota', model: 'Camry', name: 'Saeed', phone: '050 765 4321', docLanguage: 'en', complaint: '', arrivedNow: true });
  await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Repair', unitPriceFils: 60_000, vatRateBp: 0 });
  await approveAll(o.id);
  await quickInvoice(o.id);
  return o.id;
}
/** All the money, field by field. */
const all = async () => {
  const out: Record<string, unknown> = {};
  for (const t of ['expenses', 'incomes', 'payments', 'cashMovements', 'cashClosings']) out[t] = JSON.parse(JSON.stringify((await db.table(t).orderBy('id').toArray()).map((x) => ({ ...x, _t: undefined }))));
  return out;
};
/** Changed and taken back at once: every field of the money as it was. Returns how the counted days moved. */
async function andBack(ref: EntryRef, patch?: EntryPatch) {
  const was = await all();
  const back = patch ? await updateEntry(ref, patch) : await removeEntry(ref);
  expect(await all()).not.toEqual(was);
  await restoreEntry(back);
  expect(await all()).toEqual(was);
  return back.shifts;
}

/** A fresh book of 1,000.00; cash comes on day 0 (500.00), and is not counted that evening. */
async function open(from: string) {
  D0 = from;
  at(0, '08:00');
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  await setOpeningBalances(100_000, 0);
  at(0, '15:00');
  await sell(0, 50_000);
}

// Each case in the middle of a month, over the end of one, over the New Year.
describe.each([['2027-03-02'], ['2027-02-27'], ['2026-12-30']])('cash and its count, from %s', (from) => {
  beforeEach(() => open(from));

  it.each([
    ['an expense', -1],
    ['an income', 1],
  ] as const)('a day skipped: counted on the 3rd morning as the first day’s, %s of the day between comes after', async (_what, sign) => {
    at(2, '09:00');
    const c = await closeCashDay(150_000 + sign * 10_000, 'not written');
    expect([c.date, c.diffFils]).toEqual([d(0), sign * 10_000]);
    expect(await cashBoxFor(d(1))).toBeUndefined();
    at(2, '11:00');
    const e = await (sign < 0 ? spend(1, 10_000) : sell(1, 10_000));
    // The count held it: the box as it was, the difference gone; its last cash is the second day's — so is the count.
    expect(await closing(c.id)).toMatchObject({ diffFils: 0, date: d(1), dayWas: d(0) });
    expect(await asks()).toEqual({ state: 'closed', day: d(1) });
    await agree(150_000 + sign * 10_000);
    expect(await report(1)).toMatchObject({ asked: false, cash: { closings: 1, end: 150_000 + sign * 10_000 } });
    expect(await report(0)).toMatchObject({ asked: false, cash: { countedLater: d(1), end: 150_000 } });
    expect(await report(2)).toMatchObject({ asked: false, cash: { still: d(1) } });
    // «Отменить» — all as it was, and back again.
    const gone = await removeEntry({ source: sign < 0 ? 'expense' : 'income', id: e.id });
    expect(await closing(c.id)).toMatchObject({ diffFils: sign * 10_000, date: d(0) });
    expect((await closing(c.id)).dayWas).toBeUndefined();
    await agree(150_000 + sign * 10_000);
    await restoreEntry(gone);
    expect(await closing(c.id)).toMatchObject({ diffFils: 0, date: d(1) });
    await agree(150_000 + sign * 10_000);
  });

  it('yesterday’s box counted in the evening: a forgotten expense of the very day it was counted on, written the next morning, is in it', async () => {
    at(1, '19:00');
    const c = await closeCashDay(140_000, 'not written');
    expect([c.date, c.diffFils]).toEqual([d(0), -10_000]);
    at(2, '09:00');
    expect(await cashBoxFor(d(1))).toBeUndefined();
    const e = await spend(1, 10_000);
    expect(await closing(c.id)).toMatchObject({ diffFils: 0, date: d(1), dayWas: d(0) });
    expect(await asks()).toEqual({ state: 'closed', day: d(1) });
    await agree(140_000);
    for (const n of [0, 1, 2]) expect((await report(n)).asked).toBe(false);
    expect((await report(1)).cash).toMatchObject({ closings: 1, end: 140_000 });
    const gone = await removeEntry({ source: 'expense', id: e.id });
    expect(await closing(c.id)).toMatchObject({ diffFils: -10_000, date: d(0) });
    await agree(140_000);
    await restoreEntry(gone);
    expect(await closing(c.id)).toMatchObject({ diffFils: 0, date: d(1) });
    await agree(140_000);
    // One of today — after it.
    await spend(2, 1_000);
    await agree(139_000);
  });

  it('…counted in the morning, with the day still ahead: the expense came after — the box is less by it', async () => {
    at(1, '09:00');
    const c = await closeCashDay(150_000);
    at(2, '09:00');
    expect(await cashBoxFor(d(1))).toBe(150_000);
    await spend(1, 10_000);
    expect(await closing(c.id)).toMatchObject({ diffFils: 0, date: d(0) });
    expect(await asks()).toEqual({ state: 'ask', day: d(1) });
    await agree(140_000);
  });

  it.each([
    ['the next morning, as that day’s', '09:05', '09:00', 1, false],
    ['the next morning, the first made at noon', '12:00', '09:00', 1, false],
    ['the next evening, as its own', '09:05', '19:00', 2, false],
    ['the next morning, the expense written before it', '09:05', '09:00', 1, true],
  ] as const)('counted in the morning as its own day, a forgotten expense of that day; counted again %s: both are right', async (_what, first, second, date, before) => {
    at(0, '19:00');
    await closeCashDay(150_000);
    at(1, '09:00');
    await sell(1, 1_000);
    at(1, first);
    const c1 = await closeCashDay(151_000);
    expect([c1.date, c1.diffFils]).toEqual([d(1), 0]);
    at(1, '15:00');
    await sell(1, 50_000);
    // (16:00 — 100.00 spent and not written)
    at(2, '08:30');
    let e = before ? await spend(1, 10_000) : undefined;
    if (date === 2) await sell(2, 2_000);
    const box = date === 2 ? 193_000 : 191_000;
    at(2, second);
    const c2 = await closeCashDay(box, before ? undefined : 'not written');
    expect([c2.date, c2.diffFils]).toEqual([d(date), before ? 0 : -10_000]);
    at(2, '19:20');
    e ??= await spend(1, 10_000);
    const two = async () => [await closing(c1.id), await closing(c2.id)].map((c) => [c.date, c.diffFils]);
    expect(await two()).toEqual([[d(1), 0], [d(date), 0]]);
    await agree(box);
    const ref: EntryRef = { source: 'expense', id: e.id };
    for (const patch of [{ method: 'card' }, { date: d(0) }, { amountFils: 7_000 }, undefined] as (EntryPatch | undefined)[]) await andBack(ref, patch);
    expect(await two()).toEqual([[d(1), 0], [d(date), 0]]);
    await agree(box);
  });

  // A short day: everything was before its one count, at 13:30 — 100.00 spent and not written (and 30.00 come in, in one of the cases).
  it.each([
    ['the next morning', 0, 2, 0],
    ['after the next count', 0, 2, 1],
    ['money in forgotten too, written first', 3_000, 2, 0],
    ['…written last, after the next count', 3_000, 2, 2],
    ['counted again the same evening, written after', 0, 1, 1],
  ] as const)('counted at 13:30 and the day was over: the forgotten expense written %s is in that count', async (_what, came, second, first) => {
    at(0, '19:00');
    await closeCashDay(150_000);
    at(1, '11:00');
    await sell(1, 50_000);
    at(1, '13:30');
    const c1 = await closeCashDay(190_000 + came, 'not written');
    expect([c1.date, c1.diffFils]).toEqual([d(1), came - 10_000]);
    const more = async () => {
      at(second, '19:00');
      await sell(second, 1_000);
      return closeCashDay(191_000 + came);
    };
    const early = second === 1 ? await more() : undefined;
    at(2, '09:00');
    let c2 = early;
    if (!c2 && first) c2 = await more();
    if (came && first < 2) await sell(1, came);
    // (said before it is written: the day is counted, the box of now does not move — 30.00 alone tells nothing yet)
    if (!came) expect(await cashBoxFor(d(1), 10_000)).toBeUndefined();
    const e: EntryRef = { source: 'expense', id: (await spend(1, 10_000)).id };
    if (came && first === 2) await sell(1, came);
    const box = c2 ? 191_000 + came : 190_000 + came;
    await agree(box);
    c2 ??= await more();
    const two = async () => [(await closing(c1.id)).diffFils, (await closing(c2!.id)).diffFils];
    expect(await two()).toEqual([0, 0]);
    for (const patch of [{ method: 'card' }, { date: d(0) }, { amountFils: 90_000 }, { amountFils: 2_000 }, undefined] as (EntryPatch | undefined)[]) await andBack(e, patch);
    // Put right by hand, not by «Отменить» — the same.
    for (const [wrong, right] of [[{ amountFils: 90_000 }, { amountFils: 10_000 }], [{ date: d(0) }, { date: d(1) }], [{ method: 'card' }, { method: 'cash' }]] as [EntryPatch, EntryPatch][]) {
      await updateEntry(e, wrong);
      await updateEntry(e, right);
      expect(await two()).toEqual([0, 0]);
    }
    await agree(191_000 + came);
  });

  it.each([
    ['5.00 too many in the drawer', 500],
    ['5.00 too few', -500],
  ])('a short day, %s, 100.00 spent and not written: written the next morning it is in that count — the slip alone is left', async (_what, slip) => {
    at(0, '19:00');
    await closeCashDay(150_000);
    at(1, '12:00');
    await sell(1, 20_000);
    at(1, '13:30');
    const c1 = await closeCashDay(160_000 + slip, 'not written');
    expect(c1.diffFils).toBe(slip - 10_000);
    at(2, '08:30');
    expect(await cashBoxFor(d(1), 10_000)).toBeUndefined();
    const e: EntryRef = { source: 'expense', id: (await spend(1, 10_000)).id };
    expect((await closing(c1.id)).diffFils).toBe(slip);
    await agree(160_000 + slip);
    for (const patch of [{ method: 'card' }, { date: d(0) }, { amountFils: 2_000 }, undefined] as (EntryPatch | undefined)[]) await andBack(e, patch);
    at(2, '19:00');
    await sell(2, 1_000);
    const c2 = await closeCashDay(161_000 + slip);
    expect([(await closing(c1.id)).diffFils, c2.diffFils]).toEqual([slip, 0]);
  });

  it('the morning’s count short of something else, more spent after it and forgotten: the next count says whose it is — that count taken back, all as before it', async () => {
    at(0, '19:00');
    await closeCashDay(150_000);
    at(1, '09:00');
    await sell(1, 1_000);
    const c1 = await closeCashDay(149_000, 'change');
    // (16:00 — 30.00 spent and not written)
    at(2, '08:30');
    await spend(1, 3_000);
    // Nobody counted since: the morning's one is nearer with it.
    const before = async () => {
      expect(await closing(c1.id)).toMatchObject({ diffFils: 1_000, moved: [{ byFils: 3_000 }] });
      await agree(149_000);
    };
    await before();
    at(2, '09:00');
    await sell(2, 2_000);
    const open = await all();
    const c2 = await closeCashDay(148_000, 'not written');
    const counted = async () => {
      expect([(await closing(c1.id)).diffFils, (await closing(c1.id)).moved, (await closing(c2.id)).diffFils, (await closing(c2.id)).moved]).toEqual([-2_000, undefined, 0, undefined]);
      await agree(148_000);
    };
    await counted();
    // «Отменить» at once — to the field; there again — the same.
    const gone = await removeEntry({ source: 'closing', id: c2.id });
    expect(await all()).toEqual(open);
    await restoreEntry(gone);
    await counted();
    // Taken back with something changed since: decided anew — the same.
    await setClosingReason(c2.id, 'why');
    const later = await removeEntry({ source: 'closing', id: c2.id });
    expect((await closing(c1.id)).diffFils).toBe(1_000);
    await agree(151_000);
    await restoreEntry(later);
    await counted();
  });

  it.each([
    ['more', 12_000],
    ['less', 3_000],
    ['as much', 10_000],
  ])('two short days one after another, %s forgotten on the second: each keeps its own — what its card said, what the sheet said stays', async (_what, second) => {
    at(0, '19:00');
    await closeCashDay(150_000);
    at(1, '12:00');
    await sell(1, 20_000);
    at(1, '13:30');
    // (100.00 spent and not written, 5.00 too many)
    const c1 = await closeCashDay(160_500, 'not written');
    at(2, '08:30');
    await spend(1, 10_000);
    await agree(160_500);
    at(2, '12:00');
    await sell(2, 20_000);
    at(2, '13:30');
    const box = 180_000 - second;
    const shown = box - (await cashState()).expected;
    expect(shown).toBe(-second - 500);
    const c2 = await closeCashDay(box, 'not written');
    const two = async () => [(await closing(c1.id)).diffFils, (await closing(c2.id)).diffFils];
    expect(await two()).toEqual([500, shown]);
    at(3, '08:30');
    expect(await cashBoxFor(d(2), second)).toBeUndefined();
    const e: EntryRef = { source: 'expense', id: (await spend(2, second)).id };
    expect(await two()).toEqual([500, -500]);
    await agree(box);
    for (const patch of [{ method: 'card' }, { date: d(1) }, { amountFils: 2_000 }, undefined] as (EntryPatch | undefined)[]) await andBack(e, patch);
  });

  it.each([
    ['09:00', '13:00'],
    ['09:00', '19:00'],
    ['15:00', '19:00'],
  ])('a day counted twice, at %s and at %s, an expense forgotten before the first: it is in the first, the box does not move', async (first, second) => {
    at(0, '19:00');
    await closeCashDay(150_000);
    at(1, '08:30');
    await sell(1, 20_000);
    at(1, first);
    const c1 = await closeCashDay(165_000, 'not written');
    at(1, second);
    await sell(1, 10_000);
    const c2 = await closeCashDay(175_000);
    at(2, '08:30');
    expect(await cashBoxFor(d(1), 5_000)).toBeUndefined();
    const e: EntryRef = { source: 'expense', id: (await spend(1, 5_000)).id };
    const two = async () => [(await closing(c1.id)).diffFils, (await closing(c2.id)).diffFils];
    expect(await two()).toEqual([0, 0]);
    await agree(175_000);
    for (const patch of [{ method: 'card' }, { date: d(0) }, { amountFils: 2_000 }, undefined] as (EntryPatch | undefined)[]) await andBack(e, patch);
    at(2, '10:00');
    await sell(2, 1_000);
    expect((await closeCashDay(176_000)).diffFils).toBe(0);
    expect(await two()).toEqual([0, 0]);
  });

  it('a sheet says what stays in the box with another’s forgotten cash it moves there or out of it', async () => {
    at(0, '19:00');
    await closeCashDay(150_000);
    at(1, '12:00');
    await sell(1, 1_000);
    at(1, '13:00');
    const c = await closeCashDay(144_000, 'not written');
    at(2, '08:30');
    // 120.00 of 70.00 short: nearer with it; then 70.00 — that one alone is right, and the 120.00 is not counted yet
    await spend(1, 12_000);
    expect((await closing(c.id)).diffFils).toBe(5_000);
    await agree(144_000);
    const stays = (await cashBoxFor(d(1), 7_000))! - 7_000;
    await spend(1, 7_000);
    expect([stays, (await closing(c.id)).diffFils]).toEqual([132_000, 0]);
    await agree(132_000);
  });

  it.each([
    ['an income', 1, async (): Promise<EntryRef> => ({ source: 'income', id: (await sell(1, 2_000)).id })],
    ['an expense', -1, async (): Promise<EntryRef> => ({ source: 'expense', id: (await spend(1, 2_000)).id })],
    ['money on a job', 1, async (o: string): Promise<EntryRef> => ({ source: 'payment', id: (await addPayment(o, { kind: 'payment', method: 'cash', amountFils: 2_000, date: d(1) })).id })],
  ] as const)('%s of yesterday written and «Отменить» at once: the cash and the counts as they stood, another’s money among them', async (_what, sign, write) => {
    const o = await job();
    at(0, '18:00');
    const e = await spend(0, 5_000);
    at(1, '09:00');
    await closeCashDay(140_000, 'not written');
    at(1, '11:00');
    await updateEntry({ source: 'expense', id: e.id }, { date: d(1) });
    await agree(135_000);
    const was = await all();
    at(2, '08:30');
    const ref = await write(o);
    // (the box moves by it alone, or not at all: the expense moved to that day is not counted, whatever else is written)
    await agree(135_000 + (sign > 0 ? 2_000 : 0));
    const gone = await removeEntry(ref);
    expect(await all()).toEqual(was);
    await agree(135_000);
    // …and that taken back too: written, and off once more
    await restoreEntry(gone);
    await removeEntry({ source: gone.cause!.key.split(':')[0] as EntryRef['source'], id: gone.cause!.key.split(':')[1] });
    expect(await all()).toEqual(was);
  });

  it('written beside another forgotten one it takes that one into the count; «Отменить» — that one is open again, as it was', async () => {
    at(0, '19:00');
    await closeCashDay(150_000);
    at(1, '12:00');
    await sell(1, 1_000);
    at(1, '13:00');
    const c = await closeCashDay(149_000, 'not written');
    at(2, '08:30');
    // 40.00 of 20.00 short: as near with it as without — not counted yet
    await spend(1, 4_000);
    await agree(145_000);
    const was = await all();
    const i = await sell(1, 2_000);
    expect((await closing(c.id)).diffFils).toBe(0);
    await agree(149_000);
    expect((await removeEntry({ source: 'income', id: i.id })).shifts).toMatchObject([{ was: 0, now: -2_000 }]);
    expect(await all()).toEqual(was);
    await agree(145_000);
  });

  it('a debt given back for yesterday — several payments and an expense at once — and «Отменить»: all as it stood', async () => {
    const to = { kind: 'new' as const, name: 'Test Person' };
    for (const fils of [3_000, 4_000]) await addExpense({ date: d(0), categoryId: await parts(), amountFils: fils, vatFils: 0, method: 'credit', owedTo: to });
    at(0, '19:00');
    await closeCashDay(150_000);
    at(1, '13:00');
    await sell(1, 1_000);
    const c = await closeCashDay(146_000, 'not written');
    at(2, '08:30');
    await spend(1, 2_500);
    const was = await all();
    const before = (await closing(c.id)).diffFils;
    const paid = await payDebtTo({ to: (await openCreditors())[0].pick, amountFils: 9_000, method: 'cash', date: d(1) });
    expect([paid.payments.length, !!paid.expense]).toEqual([2, true]);
    await undoDebtPaid(paid);
    expect(await all()).toEqual(was);
    expect((await closing(c.id)).diffFils).toBe(before);
  });

  it('a count taken back and back again: cash open before it went stays open, what is moved while it is gone goes by its new day', async () => {
    const id = (await db.incomes.filter((i) => i.date === d(0)).first())!.id;
    const held = async () => (await db.cashMovements.filter((m) => m.incomeId === id).first())!.closingId;
    at(0, '19:00');
    const c1 = await closeCashDay(150_000);
    at(1, '12:00');
    const e = await spend(1, 1_000);
    at(1, '19:00');
    const c2 = await closeCashDay(149_000);
    // Yesterday's income was today's — not counted yet.
    at(1, '20:00');
    await updateEntry({ source: 'income', id }, { date: d(1) });
    await agree(199_000);
    const rows = async () => (await db.cashClosings.orderBy('id').toArray()).map((c) => ({ ...c, _t: 0 }));
    const before = await rows();
    // The next day the count is taken back, and back at once.
    at(2, '09:00');
    await restoreEntry(await removeEntry({ source: 'closing', id: c2.id }));
    expect(await held()).toBeUndefined();
    expect(await rows()).toEqual(before);
    await agree(199_000);
    // Moved back to its day while the count is gone — in the count of that day, as with it there.
    const gone = await removeEntry({ source: 'closing', id: c2.id });
    await updateEntry({ source: 'income', id }, { date: d(0) });
    await updateEntry({ source: 'expense', id: e.id }, { date: d(2) });
    await restoreEntry(gone);
    expect(await held()).toBe(c1.id);
    expect(await closing(c1.id)).toMatchObject({ diffFils: 0, date: d(0) });
    // …and the expense moved to today meanwhile is not in it: not counted yet.
    expect((await db.cashMovements.filter((m) => m.expenseId === e.id).first())!.closingId).toBeUndefined();
    expect((await closing(c2.id)).diffFils).toBe(-1_000);
    await agree(148_000);
  });

  it('forgotten yesterday, counted this morning; what is written for yesterday before the count and after it', async () => {
    at(1, '08:30');
    await spend(0, 2_000);
    at(1, '09:00');
    const c = await closeCashDay(145_000, 'not written');
    expect([c.date, c.diffFils]).toEqual([d(0), -3_000]);
    at(1, '20:00');
    await spend(0, 3_000);
    expect(await closing(c.id)).toMatchObject({ diffFils: 0, date: d(0) });
    await agree(145_000);
    // cash of today, after it — today's
    await spend(1, 1_000);
    expect(await closing(c.id)).toMatchObject({ diffFils: 0, date: d(0) });
    expect(await asks()).toMatchObject({ state: 'ask', day: d(1) });
    await agree(144_000);
    expect((await report(1)).asked).toBe(true);
  });

  it('counted in the evening, an expense of that day written the next evening: the day stays counted, everywhere', async () => {
    at(0, '19:00');
    const c = await closeCashDay(140_000, 'not written');
    at(1, '20:00');
    await spend(0, 10_000);
    expect(await closing(c.id)).toMatchObject({ diffFils: 0, date: d(0) });
    await agree(140_000);
    const next = await report(1);
    expect(next).toMatchObject({ asked: false, cash: { still: d(0), end: 140_000 } });
    expect(next.box).toContain('no cash moved since');
    expect((await report(0)).cash).toMatchObject({ closings: 1, end: 140_000 });
    // The Money Tracker and its Excel: counted at the end of the day, nothing after it.
    const r = reportOf(await loadFinance(), { from: d(0), to: d(1) });
    expect(r.summary).toMatchObject({ countedAtEnd: true, closingFils: 140_000 });
    expect(r.flow.days[0]).toMatchObject({ closingFils: 140_000, final: { later: 0, actualFils: 140_000 } });
    // …and one of today is after it, and is asked about.
    await spend(1, 1_000);
    expect(await report(1)).toMatchObject({ asked: true, cash: { end: 139_000 } });
    expect((await report(1)).cash.still).toBeUndefined();
    await agree(139_000);
  });

  it('a card this morning, the count of yesterday’s box, then the card was cash: that count had it gone', async () => {
    at(1, '08:30');
    const e = await spend(1, 10_000, 'card');
    at(1, '09:00');
    const c = await closeCashDay(140_000, 'not written');
    expect(c.date).toBe(d(0));
    at(1, '10:00');
    await updateEntry({ source: 'expense', id: e.id }, { method: 'cash' });
    expect(await closing(c.id)).toMatchObject({ diffFils: 0, date: d(1) });
    expect(await asks()).toEqual({ state: 'closed', day: d(1) });
    await agree(140_000);
    // cash → card again: as it was
    await updateEntry({ source: 'expense', id: e.id }, { method: 'card' });
    expect(await closing(c.id)).toMatchObject({ diffFils: -10_000, date: d(0) });
    await agree(140_000);
    // …and one paid by card after the count became cash: the box is open for it
    at(1, '12:00');
    const later = await spend(1, 4_000, 'card');
    await updateEntry({ source: 'expense', id: later.id }, { method: 'cash' });
    expect((await asks()).state).toBe('ask');
    await agree(136_000);
  });

  it('a customer’s card this morning is in the count written on its day — once, whichever day the count moves to', async () => {
    const id = await job();
    at(1, '08:30');
    await addPayment(id, { kind: 'payment', method: 'card', amountFils: 60_000 });
    const e = await spend(1, 10_000, 'card');
    at(1, '09:00');
    const c1 = await closeCashDay(140_000, 'not written');
    at(1, '18:00');
    await sell(1, 5_000);
    at(1, '19:00');
    const c2 = await closeCashDay(145_000);
    const cards = async () => [(await closing(c1.id)).cardTotalFils, (await closing(c2.id)).cardTotalFils];
    expect(await cards()).toEqual([0, 60_000]);
    await updateEntry({ source: 'expense', id: e.id }, { method: 'cash' });
    expect(await cards()).toEqual([60_000, 0]);
    await agree(145_000);
    await updateEntry({ source: 'expense', id: e.id }, { method: 'card' });
    expect(await cards()).toEqual([0, 60_000]);
  });

  it('the count taken back, an expense of the day between written, the count back again: it held it', async () => {
    at(2, '09:00');
    const c = await closeCashDay(140_000, 'not written');
    const gone = await removeEntry({ source: 'closing', id: c.id });
    expect(await asks()).toMatchObject({ state: 'ask', day: d(0) });
    await agree(150_000);
    at(2, '09:10');
    await spend(1, 10_000);
    expect(await asks()).toMatchObject({ state: 'ask', day: d(1) });
    const today = await spend(2, 1_000);
    await agree(139_000);
    await restoreEntry(gone);
    expect(await closing(c.id)).toMatchObject({ diffFils: 0, date: d(1) });
    // (the one of this morning came after it — still open)
    expect((await db.cashMovements.filter((m) => m.expenseId === today.id).first())!.closingId).toBeUndefined();
    await agree(139_000);
    // counted anew instead — the same
    await removeEntry({ source: 'expense', id: today.id });
    await removeEntry({ source: 'closing', id: c.id });
    at(2, '09:30');
    expect(await closeCashDay(140_000)).toMatchObject({ date: d(1), diffFils: 0 });
    await agree(140_000);
  });

  it('two days without cash: nothing to count, the owner is told from 20:00 — a day of cards alone too', async () => {
    at(0, '19:00');
    await closeCashDay(150_000);
    at(1, '12:00');
    await spend(1, 7_000, 'card');
    for (const n of [1, 2]) {
      at(n, '20:30');
      expect(await asks()).toEqual({ state: 'closed', day: d(0) });
      expect(await report(n)).toMatchObject({ asked: false, cash: { still: d(0) } });
      expect(await dayToSummarize(when(n, '20:30'), '')).toBe(d(n));
      expect(await dayToSummarize(when(n, '19:30'), '')).toBeUndefined();
    }
    await agree(150_000);
    // Cash of the first of them written on the second: no count after that day — the box is open, and the owner's waits till 22:00.
    await spend(1, 1_000);
    expect(await asks()).toEqual({ state: 'ask', day: d(1) });
    expect(await report(2)).toMatchObject({ asked: true });
    expect(await dayToSummarize(when(2, '20:30'), '')).toBeUndefined();
    expect(await dayToSummarize(when(2, '22:05'), '')).toBe(d(2));
    await agree(149_000);
  });

  it('counted after 20:00 as yesterday’s, no cash today: the owner is told at once; never counted — he waits till 22:00', async () => {
    at(1, '20:05');
    expect(await dayToSummarize(when(1, '20:05'), '')).toBeUndefined();
    at(1, '20:10');
    expect((await closeCashDay(150_000)).date).toBe(d(0));
    expect(await dayToSummarize(when(1, '20:15'), '')).toBe(d(1));
  });

  it('an expense moved to today after today’s count is after it in the book, though it was typed in the morning', async () => {
    at(0, '16:00');
    const e = await spend(0, 2_000);
    at(0, '19:00');
    await closeCashDay(148_000);
    at(1, '10:00');
    await sell(1, 1_000);
    at(1, '19:00');
    const c = await closeCashDay(149_000);
    at(1, '20:00');
    await updateEntry({ source: 'expense', id: e.id }, { date: d(1) });
    expect(await report(1)).toMatchObject({ cash: { closing: { id: c.id }, end: 147_000 } });
    const book = await loadLedger();
    expect(book.entries.filter((x) => x.date === d(1)).map((x) => x.source)).toEqual(['income', 'closing', 'expense']);
    // (it was in the count of its first day: that day's difference is its own again)
    expect(book.cash).toBe(147_000);
    await agree(147_000);
  });

  /** Counted in the evening 100.00 short, 50.00 more came after; the next morning the forgotten 100.00 is written — `before` the box is counted once more, or after. */
  async function twice(before: boolean) {
    at(0, '19:00');
    const c1 = await closeCashDay(140_000, 'not written');
    at(0, '20:30');
    await sell(0, 5_000);
    at(1, '09:00');
    let e = before ? await spend(0, 10_000) : undefined;
    at(1, '09:10');
    const c2 = await closeCashDay(145_000);
    at(1, '10:00');
    e ??= await spend(0, 10_000);
    const two = async () => [await closing(c1.id), await closing(c2.id)];
    return { c1, c2, e: { source: 'expense', id: e.id } as EntryRef, two };
  }

  it.each([
    ['before the second count', true],
    ['after it', false],
  ])('two counts of one day, the forgotten expense written %s: in the one made on that evening — both are right', async (_what, before) => {
    const { e, two } = await twice(before);
    expect((await two()).map((c) => [c.date, c.diffFils])).toEqual([[d(0), 0], [d(0), 0]]);
    expect((await two())[0].moved).toMatchObject([{ byFils: 10_000 }]);
    // Its way, its day, its sum changed, itself deleted — and back: all as it was, «what changed since» with its clock too.
    expect((await andBack(e, { method: 'card' }))!.map((x) => [x.was, x.now])).toEqual([[0, -10_000]]);
    // (written before the second count, moved to its own day: that count had the money gone)
    expect((await andBack(e, { date: d(1) }))!.map((x) => [x.was, x.now])).toEqual(before ? [[0, -10_000], [0, 10_000]] : [[0, -10_000]]);
    await andBack(e, { amountFils: 7_000 });
    await andBack(e);
    // …the way put back by hand, not by «Отменить» — the same count
    await updateEntry(e, { method: 'card' });
    await updateEntry(e, { method: 'cash' });
    expect((await two()).map((c) => c.diffFils)).toEqual([0, 0]);
    await agree(145_000);
  });

  it('a count written on another day by the change of one expense: the difference of both is told with its cause, and goes with it', async () => {
    at(0, '19:00');
    const c1 = await closeCashDay(150_000);
    at(0, '20:30');
    await sell(0, 5_000);
    at(1, '08:30');
    const e = { source: 'expense', id: (await spend(1, 10_000, 'card')).id } as EntryRef;
    at(1, '09:00');
    const c2 = await closeCashDay(145_000, 'short');
    at(1, '10:00');
    await updateEntry(e, { method: 'cash' });
    expect([await closing(c1.id), await closing(c2.id)].map((c) => [c.date, c.diffFils, c.moved?.length ?? 0])).toEqual([[d(0), 0, 0], [d(1), 0, 1]]);
    // Moved to the day before: out of the second count, into the first — both said at once, each with its line.
    const moved = (await andBack(e, { date: d(0) }))!;
    expect(moved.map((x) => [x.id, x.was, x.now])).toEqual([[c1.id, 0, 10_000], [c2.id, 0, -10_000]]);
    await updateEntry(e, { date: d(0) });
    expect([await closing(c1.id), await closing(c2.id)].map((c) => [c.diffFils, (c.moved ?? []).reduce((s, m) => s + m.byFils, 0)])).toEqual([[10_000, 10_000], [-10_000, 0]]);
    await updateEntry(e, { date: d(1) });
    expect((await closing(c1.id)).moved).toBeUndefined();
    await agree(145_000);
  });

  it('a customer’s card of yesterday written this morning, then yesterday’s box counted once more: in one total', async () => {
    const id = await job();
    at(0, '19:00');
    const c1 = await closeCashDay(150_000);
    at(0, '20:30');
    await sell(0, 5_000);
    at(1, '09:00');
    const p = await addPayment(id, { kind: 'payment', method: 'card', amountFils: 60_000, date: d(0) });
    at(1, '09:10');
    const c2 = await closeCashDay(155_000);
    const cards = async () => [(await db.cashClosings.get(c1.id))?.cardTotalFils, (await db.cashClosings.get(c2.id))?.cardTotalFils];
    expect(await cards()).toEqual([60_000, 0]);
    // The first count taken back: the card is in the second; back again — in the first.
    const gone = await removeEntry({ source: 'closing', id: c1.id });
    expect(await cards()).toEqual([undefined, 60_000]);
    await restoreEntry(gone);
    expect(await cards()).toEqual([60_000, 0]);
    await andBack({ source: 'payment', id: p.id }, { method: 'cash' });
    await andBack({ source: 'payment', id: p.id }, { date: d(1) });
    await andBack({ source: 'payment', id: p.id });
    expect(await cards()).toEqual([60_000, 0]);
  });

  /** 300.00 in — as each kind of money. */
  const comes = {
    payment: async (id: string) => (await addPayment(id, { kind: 'payment', method: 'cash', amountFils: 30_000 })).id,
    income: async () => (await sell(dubaiDate() === d(0) ? 0 : 1, 30_000)).id,
    movement: () => addCashMovement({ direction: 'in', amountFils: 30_000, reason: 'other', note: 'Test' }),
  };
  it.each(['payment', 'income', 'movement'] as const)('%s after the count, moved to today and back — by «Отменить» or by hand: the box as it was', async (source) => {
    const o = await job();
    at(0, '19:00');
    const c = await closeCashDay(150_000);
    at(0, '20:30');
    const ref = { source, id: await comes[source](o) };
    at(1, '09:00');
    await andBack(ref, { date: d(1) });
    await updateEntry(ref, { date: d(1) });
    await updateEntry(ref, { date: d(0) });
    expect((await closing(c.id)).diffFils).toBe(0);
    await agree(180_000);
  });
  it.each(['payment', 'income', 'movement'] as const)('%s counted today, moved to yesterday and back: in today’s count, not in the box a second time', async (source) => {
    const o = await job();
    at(0, '19:00');
    const c1 = await closeCashDay(150_000);
    at(1, '12:00');
    const ref = { source, id: await comes[source](o) };
    at(1, '19:00');
    const c2 = await closeCashDay(180_000);
    at(1, '19:30');
    await andBack(ref, { date: d(0) });
    await updateEntry(ref, { date: d(0) });
    await updateEntry(ref, { date: d(1) });
    expect([(await closing(c1.id)).diffFils, (await closing(c2.id)).diffFils]).toEqual([0, 0]);
    await agree(180_000);
  });

  it('moved to today after today’s count: the next day its way changed, it split, it deleted — and back: still not counted', async () => {
    at(0, '16:00');
    const id = (await spend(0, 10_000)).id;
    const e: EntryRef = { source: 'expense', id };
    at(0, '19:00');
    await closeCashDay(140_000);
    at(1, '12:00');
    await sell(1, 1_000);
    at(1, '19:00');
    const c = await closeCashDay(141_000);
    at(1, '20:00');
    await updateEntry(e, { date: d(1) });
    await agree(131_000);
    at(2, '09:00');
    await andBack(e, { method: 'card' });
    await andBack(e, { amountFils: 4_000 });
    await andBack(e);
    const was = await all();
    await undoSplitExpense(await splitExpense(id, [{ method: 'credit', amountFils: 2_000 }, { method: 'card', amountFils: 8_000 }], { kind: 'new', name: 'Test Person' }));
    expect(await all()).toEqual(was);
    expect((await closing(c.id)).diffFils).toBe(0);
    await agree(131_000);
  });

  it('«Отменить» with something done since: the box counted — that count takes it; the sum put right — the way alone goes back', async () => {
    at(0, '19:00');
    await closeCashDay(150_000);
    at(1, '10:00');
    const e: EntryRef = { source: 'expense', id: (await spend(1, 10_000)).id };
    const back = await updateEntry(e, { method: 'card' });
    at(1, '10:01');
    await sell(1, 1_000);
    const c = await closeCashDay(141_000, 'not written');
    await restoreEntry(back);
    expect(await closing(c.id)).toMatchObject({ diffFils: 0, cashOutFils: 10_000 });
    await agree(141_000);
    const again = await updateEntry(e, { method: 'card' });
    await updateEntry(e, { amountFils: 9_000 });
    await restoreEntry(again);
    expect(await db.expenses.get(e.id)).toMatchObject({ method: 'cash', amountFils: 9_000 });
    expect((await closing(c.id)).diffFils).toBe(-1_000);
    await agree(141_000);
  });

  it('a count taken back, an operation deleted, both back: money that came after the count is not in it, money before it is', async () => {
    const before: EntryRef = { source: 'income', id: (await db.incomes.toArray())[0].id };
    at(0, '16:00');
    const c = await closeCashDay(150_000);
    at(0, '20:00');
    const after: EntryRef = { source: 'income', id: (await sell(0, 8_000)).id };
    for (const ref of [after, before]) {
      const count = await removeEntry({ source: 'closing', id: c.id });
      const gone = await removeEntry(ref);
      await restoreEntry(count);
      await restoreEntry(gone);
      expect((await closing(c.id)).diffFils).toBe(0);
      await agree(158_000);
    }
  });
});
