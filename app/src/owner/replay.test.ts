import 'fake-indexeddb/auto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb } from '../db/db';
import { loadCreditors, loadDebtors } from '../services/debts';
import { loadFinance, reportOf } from '../services/finance';
import { cashState } from '../services/money';
import { isExpenseOp } from '../domain/financeReport';
import { OWNER_TABLES, ownerFeed } from './feed';
import { cameIn, cashNow, cashOf, lateOf, pick, total, wentOut } from './sums';
import type { Feed } from './types';

/*
 * The owner's app (v1.109) against a COPY of a garage's database — only where the file is; its figures never go into the repository
 * (nothing is asserted by value, only counts are printed):
 *
 *   OWNER_DB=<copy of garage.db> npx vitest run src/owner/replay.test.ts
 *
 * What the owner reads must be what the manager reads: the cash, every debtor and creditor, each operation of the book on its day with
 * its sum and way, each month's came in / went out as the Money Tracker says them; each day's and month's cash adds up line by line.
 */
const FILE = process.env.OWNER_DB;

describe.skipIf(!FILE)('the owner’s app over a copy of the garage’s records', () => {
  let feed: Feed;
  const tables: Record<string, Record<string, unknown>[]> = {};
  beforeAll(async () => {
    const { DatabaseSync } = await import('node:sqlite');
    const base = new DatabaseSync(FILE!, { readOnly: true });
    for (const r of base.prepare('SELECT tbl, id, data FROM records WHERE deleted = 0').all() as { tbl: string; id: string; data: string }[]) (tables[r.tbl] ??= []).push({ ...JSON.parse(r.data), id: r.id });
    base.close();
    setDb(new GarageDB(`owner-replay-${Date.now()}`));
    const known = new Set(db.tables.map((t) => t.name));
    for (const [t, rows] of Object.entries(tables)) if (known.has(t)) await db.table(t).bulkPut(rows);
    feed = ownerFeed({ ...Object.fromEntries(OWNER_TABLES.map((t) => [t, tables[t] ?? []])), settings: tables.settings?.[0] } as never);
  }, 120_000);
  afterAll(() => db.delete());
  const all = () => Object.values(feed.ops).flat().sort((a, b) => (a.d < b.d ? 1 : -1));

  it('the cash is the cash of «Касса»', async () => {
    expect(feed.head.cash.f).toBe((await cashState()).expected);
  });
  it('who owes whom — as «Долги» say', async () => {
    const debtors = (await loadDebtors()).filter((d) => d.totalFils > 0);
    const creditors = (await loadCreditors()).creditors.filter((c) => c.leftFils > 0);
    expect(feed.head.debts.toUs.list.map((d) => d.f).sort((a, b) => a - b)).toEqual(debtors.map((d) => d.totalFils).sort((a, b) => a - b));
    expect(feed.head.debts.weOwe.list.map((d) => d.f).sort((a, b) => a - b)).toEqual(creditors.map((c) => c.leftFils).sort((a, b) => a - b));
    for (const d of feed.head.debts.toUs.list) {
      expect(total(d.rows)).toBe(d.f);
      for (const r of d.rows) expect(total(r.jobs)).toBe(r.f);
      expect(lateOf(d, feed.head.today) > 0).toBe(!!d.late);
    }
    console.log(`debtors ${debtors.length}, creditors ${creditors.length}, late ${feed.head.debts.toUs.list.filter((d) => lateOf(d, feed.head.today) > 0).length}`);
  });
  it('each month — as the Money Tracker says it', async () => {
    const data = await loadFinance();
    const ops = all();
    for (const { m } of feed.head.months) {
      const mine = pick(ops, { m });
      const r = reportOf(data, { from: `${m}-01`, to: `${m}-31` });
      const sum = (ops: { amountFils: number }[]) => ops.reduce((a, o) => a + o.amountFils, 0);
      // Out: every expense paid (what was bought on credit counts when it is paid). In: what customers and others paid, by any way.
      const out = r.ops.filter((o) => isExpenseOp(o) && o.type !== 'credit_purchase');
      const back = r.ops.filter((o) => ['customer_payment', 'customer_deposit', 'other_income', 'owner_direct_collection'].includes(o.type));
      expect([m, total(mine.filter(wentOut))]).toEqual([m, sum(out)]);
      expect([m, total(mine.filter(cameIn))]).toEqual([m, sum(back)]);
      for (const [side, type] of [['fromYou', 'owner_cash_advance'], ['toYou', 'cash_returned_to_owner'], ['credit', 'credit_purchase']] as const) expect([m, side, total(pick(ops, { m, side }))]).toEqual([m, side, sum(r.ops.filter((o) => o.type === type || (side === 'fromYou' && o.type === 'owner_bank_advance')))]);
      expect(mine.length).toBeGreaterThan(0);
    }
  });
  it('the cash of every day and month: line by line it gives the figure under it, and the next begins where it ended', () => {
    const ops = all();
    const now = cashNow(ops, feed.head);
    expect(now.from + now.rows.reduce((s, r) => s + r.f, 0)).toBe(now.to);
    expect(now.to).toBe(feed.head.cash.f);
    if (now.count) expect(now.from).toBe(now.count.count!.actual);
    const days = [...new Set(ops.filter((o) => o.after !== undefined).map((o) => o.d))].sort();
    let last: number | undefined;
    for (const d of days) {
      const c = cashOf(ops, d)!;
      expect(c.from + c.rows.reduce((s, r) => s + r.f, 0)).toBe(c.to);
      if (last !== undefined) expect(c.from).toBe(last);
      last = c.to;
    }
    expect(last).toBe(feed.head.cash.f);
    for (const { m } of feed.head.months) {
      const c = cashOf(ops, m);
      if (c) expect(c.from + c.rows.reduce((s, r) => s + r.f, 0)).toBe(c.to);
    }
    console.log(`operations ${ops.length}, days ${days.length}, in ${ops.filter(cameIn).length}, out ${ops.filter(wentOut).length}`);
  });
});
