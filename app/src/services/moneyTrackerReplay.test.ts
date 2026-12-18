import 'fake-indexeddb/auto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { forgetLastNow } from '../domain/dates';
import type { FinOp } from '../domain/finance';
import { readMoneyWorkbook, type MoneyRow, type ReadMoneySheet } from '../domain/moneySheet';
import { unzip } from '../domain/zip';
import { loadCreditors, payCredit } from './debts';
import { loadFinance, reportOf } from './finance';
import { reportFiles, sheetLookups } from './financePdf';
import { setOpeningBalances } from './ledger';
import { cashState, closeCashDay } from './money';
import { importMoneyPlan, sheetRowOf } from './moneySheet';
import { ensureSeed } from './seed';

/*
 * The Money Tracker (v1.96) against a real Money Tracker workbook — only where the file is (the garage's PC, a developer's
 * machine); the file and its figures never go into the repository:
 *
 *   MONEY_TRACKER_XLSX=<workbook> [MONEY_TRACKER_OUT=<folder>] npx vitest run src/services/moneyTrackerReplay.test.ts
 *
 * The workbook's rows go into an empty book row by row, each at its own moment of its day, the way the app holds them: Cash /
 * Card / Transfer / Cheque / Owner as written, «Owed to …» on credit, «Credit paid to …» as repayments of that person's credits
 * (oldest first), a «Day closing difference» as that day's count. Then the report of the whole period must:
 * - hold every row of the sheet: its totals by the way written, row for row (the workbook's «All Transactions» reads back so);
 * - add up: opening + in − out ± corrections ± counts = the cash at the end — the sheet's own cash at the end; each day too;
 * - find each day the cash went below zero, as low as the sheet went;
 * - take no owner income as an advance while no owner is confirmed (a proposal only); the owner's direct money stays his;
 * - tell bought on credit from still owed;
 * - give a workbook whose checks all say OK, and a PDF.
 * Nothing of the workbook is asserted by value: the figures and the reclassification table are printed (and written to
 * MONEY_TRACKER_OUT with the new PDF, workbook and text) for the person who runs it.
 */

const FILE = process.env.MONEY_TRACKER_XLSX;
const OUT = process.env.MONEY_TRACKER_OUT;

const fontDir = decodeURIComponent(new URL('../pdf/fonts/', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
vi.mock('../pdf/fonts/Tinos-Regular.ttf?url', () => ({ default: fontDir + 'Tinos-Regular.ttf' }));
vi.mock('../pdf/fonts/Tinos-Bold.ttf?url', () => ({ default: fontDir + 'Tinos-Bold.ttf' }));
vi.mock('../pdf/fonts/NotoSans-Regular.ttf?url', () => ({ default: fontDir + 'NotoSans-Regular.ttf' }));
vi.mock('../pdf/fonts/NotoSans-Bold.ttf?url', () => ({ default: fontDir + 'NotoSans-Bold.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Regular.ttf?url', () => ({ default: fontDir + 'MarkaziText-Regular.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Bold.ttf?url', () => ({ default: fontDir + 'MarkaziText-Bold.ttf' }));

type Way = 'cash' | 'card' | 'transfer' | 'cheque' | 'owner' | 'credit';
const WAYS: Way[] = ['cash', 'card', 'transfer', 'cheque', 'owner', 'credit'];
const WORD: Record<Way, string> = { cash: 'Cash', card: 'Card', transfer: 'Transfer', cheque: 'Cheque', owner: 'Owner', credit: 'Credit' };

const wayOf = (r: MoneyRow, written: string): Way =>
  r.payment === 'Card' ? (/^(transfer|bank transfer|перевод)/i.test(written) ? 'transfer' : /^(cheque|check|чек)/i.test(written) ? 'cheque' : 'card') : r.payment === 'Owner' ? 'owner' : r.payment === 'Credit' ? 'credit' : 'cash';
// «Credit paid to X: …» — after the job's words when the credit was for a job («#422 Honda Civic … — Credit paid to …»).
const REPAID = /(?:^|— )Credit paid(?: to (.+?))?(?:: (.*))?$/s;
const tagOf = (notes: string) => (REPAID.test(notes) ? 'credit repaid' : /^Owed to /.test(notes) ? 'on credit, owed to someone' : notes.includes('Day closing difference') ? 'day closing difference' : /^(Advance|Salary|Bonus) [A-Z][a-z]{2} \d{4}/.test(notes) || / — (Advance|Salary|Bonus) [A-Z][a-z]{2} \d{4}/.test(notes) ? 'wage' : '');
const aed = (fils: number) => `${fils < 0 ? '−' : ''}${(Math.abs(fils) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

interface Recorded {
  rows: number;
  openingFils: number;
  by: Record<Way, { inFils: number; outFils: number; rows: number }>;
  cashRows: number;
  cashEndFils: number;
  /** The days the cash went below zero, as low as it went. */
  negative: { date: string; lowFils: number }[];
}

/** The sheet's own figures, as recorded: each way in and out, the cash after each row and its low points. */
function recorded(read: ReadMoneySheet): Recorded {
  const by = Object.fromEntries(WAYS.map((w) => [w, { inFils: 0, outFils: 0, rows: 0 }])) as Recorded['by'];
  let cash = read.cashStartFils;
  const low = new Map<string, number>();
  read.rows.forEach((r, i) => {
    const w = by[wayOf(r, read.ways[i] ?? '')];
    w.rows++;
    if (r.type === 'Income') w.inFils += r.amountFils;
    else w.outFils += r.amountFils;
    if (wayOf(r, read.ways[i] ?? '') !== 'cash') return;
    cash += r.type === 'Income' ? r.amountFils : -r.amountFils;
    if (cash < 0 && cash < (low.get(r.date) ?? 0)) low.set(r.date, cash);
  });
  return { rows: read.rows.length, openingFils: read.cashStartFils, by, cashRows: by.cash.rows, cashEndFils: cash, negative: [...low].map(([date, lowFils]) => ({ date, lowFils })) };
}

/** Into the empty book, row by row, each at a moment of its own day. Returns what could not go in as the sheet says. */
async function replay(read: ReadMoneySheet): Promise<string[]> {
  const odd: string[] = [];
  let day = '';
  let minute = 0;
  const tick = (date: string) => {
    minute = date === day ? minute + 1 : 0;
    day = date;
    vi.setSystemTime(new Date(`${date}T${String(9 + Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}:00+04:00`));
  };
  tick(read.rows[0]?.date ?? '2026-01-01');
  await setOpeningBalances(read.cashStartFils, read.cardStartFils);
  for (const [i, r] of read.rows.entries()) {
    const written = read.ways[i] ?? '';
    const w = wayOf(r, written);
    tick(r.date);
    // A count: what the box held then — the book's figure and the difference the sheet wrote.
    if (r.notes.includes('Day closing difference')) {
      const expected = (await cashState()).expected;
      await closeCashDay(expected + (r.type === 'Income' ? r.amountFils : -r.amountFils), 'Day closing difference');
      continue;
    }
    // A repayment: one row — one credit of that person (or of nobody), the one its words name (the sheet writes the credit's
    // note after «:»), else one without words, else the oldest that takes it.
    const repaid = r.type === 'Expense' ? REPAID.exec(r.notes) : null;
    if (repaid && w !== 'credit') {
      const { creditors, loose } = await loadCreditors();
      const name = repaid[1]?.trim();
      const want = repaid[2]?.trim() ?? '';
      const pool = (name ? (creditors.find((c) => c.name === name)?.credits ?? []) : loose).filter((d) => d.leftFils >= r.amountFils);
      const named = (note?: string) => !!want && !!note && (note === want || note.endsWith(` — ${want}`));
      const pick = pool.find((d) => named(d.expense.note)) ?? (want ? undefined : pool.find((d) => !d.expense.note)) ?? pool[0];
      if (pick) {
        await payCredit(pick.expense.id, { amountFils: r.amountFils, method: w === 'owner' ? 'outside' : w, date: r.date });
        continue;
      }
      odd.push(`${r.date} ${aed(r.amountFils)} «${r.notes.slice(0, 60)}» — no credit of «${name ?? 'nobody'}» takes it; kept as an expense`);
    }
    try {
      await importMoneyPlan({ sheet: read, rows: [r], ways: [written], incomes: 0, expenses: 0, existing: 0, skipped: 0, opening: false });
    } catch (e) {
      odd.push(`${r.date} ${r.type} ${aed(r.amountFils)} ${written} — not taken: ${String(e)}`);
    }
  }
  return odd;
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterAll(() => {
  vi.useRealTimers();
});

describe.skipIf(!FILE)('a real Money Tracker workbook replayed in the new report (local only)', () => {
  it('every row held, the figures add up, nothing guessed', { timeout: 600_000 }, async () => {
    const fs = await import('node:fs');
    const read = await readMoneyWorkbook(new Uint8Array(fs.readFileSync(FILE!)));
    expect(read.ways).toHaveLength(read.rows.length);
    const rec = recorded(read);
    forgetLastNow();
    db.close();
    setDb(new GarageDB(`replay-${uid()}`));
    await ensureSeed();
    const odd = await replay(read);

    const data = await loadFinance();
    const dates = read.rows.map((r) => r.date).sort();
    const period = { from: dates[0], to: dates[dates.length - 1] };
    const r = reportOf(data, period);
    const s = r.summary;
    const lookups = sheetLookups(data);
    const legacy = r.ops.filter((o) => o.entry).map((o) => ({ op: o, row: sheetRowOf(o.entry!, lookups) }));

    // Every row held: the same rows by day, kind, amount and way.
    const key = (date: string, type: string, fils: number, way: string) => `${date}|${type}|${fils}|${way}`;
    const sheetKeys = read.rows.map((x, i) => key(x.date, x.type, x.amountFils, wayOf(x, read.ways[i] ?? ''))).sort();
    const bookKeys = legacy.map(({ row }) => key(row.date, row.type, row.amountFils, row.way)).sort();
    expect(bookKeys).toEqual(sheetKeys);

    // The figures add up — the sheet's opening and end, every day.
    expect(s.openingFils).toBe(rec.openingFils);
    expect(s.closingFils).toBe(rec.cashEndFils);
    expect(s.openingFils + s.ownerCashFils + s.customerCashFils + s.otherCashFils - s.spentFils - s.returnedFils - s.toBankFils + s.adjustFils + s.countDiffFils).toBe(s.closingFils);
    let open = s.openingFils;
    for (const d of r.flow.days) {
      expect(d.openingFils).toBe(open);
      expect(d.openingFils + d.receivedFils - d.spentFils + d.adjustFils).toBe(d.expectedFils);
      expect(d.expectedFils + d.diffFils).toBe(d.closingFils);
      open = d.closingFils;
    }
    // Below zero: the same days, as low.
    expect(s.negative).toEqual(rec.negative);
    // The owner: no advance taken without his confirmation; his own money in and out stays his.
    expect(s.ownerCashFils + s.ownerBankFils).toBe(0);
    expect(r.advances.filter((a) => a.confirmed)).toHaveLength(0);
    expect(s.ownerDirect.collectedFils).toBe(rec.by.owner.inFils);
    // Credit: bought on credit, repaid, still owed — not the total bought.
    expect(r.credit.takenFils).toBe(rec.by.credit.outFils);
    expect(r.credit.outstandingFils).toBe(r.credit.takenFils - r.credit.repaidFils);
    // The bank: card, transfer and cheque together.
    expect(s.bank.inFils).toBe(rec.by.card.inFils + rec.by.transfer.inFils + rec.by.cheque.inFils);

    // The workbook: every check says OK; «All Transactions» reads back as the sheet's rows.
    const files = await reportFiles(period, 'en', data);
    const xlsx = files.excel();
    const zip = await unzip(new Uint8Array(await xlsx.arrayBuffer()));
    const dec = new TextDecoder();
    const strings = [...dec.decode(zip.get('xl/sharedStrings.xml')!).matchAll(/<si><t[^>]*>([\s\S]*?)<\/t><\/si>/g)].map((m) => m[1]);
    const cached = [...zip.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).flatMap((k) => [...dec.decode(zip.get(k)!).matchAll(/<c r="[A-Z]+\d+"[^>]*t="str"[^>]*><f>[^<]*<\/f><v>([^<]*)<\/v><\/c>/g)].map((m) => m[1]));
    expect(cached.filter((v) => v === 'CHECK')).toEqual([]);
    expect(cached.filter((v) => v === 'OK').length).toBeGreaterThanOrEqual(2);
    const back = await readMoneyWorkbook(new Uint8Array(await xlsx.arrayBuffer()));
    expect(back.rows.map((x, i) => key(x.date, x.type, x.amountFils, wayOf(x, back.ways[i] ?? ''))).sort()).toEqual(sheetKeys);
    expect(strings.length).toBeGreaterThan(0);

    // The printout.
    const proposals = (type: string) => s.proposals.filter((o) => o.proposal?.type === type);
    const total = (list: FinOp[]) => list.reduce((x, o) => x + o.amountFils, 0);
    const rows: string[] = [];
    const line = (...cells: (string | number)[]) => rows.push(`| ${cells.join(' | ')} |`);
    rows.push('# The Money Tracker workbook replayed (local only — not for the repository)', '', `Period: ${period.from} – ${period.to}`, '');
    rows.push('## As recorded (the sheet)', '', '| Figure | Value |', '|---|---|');
    line('Transactions', rec.rows);
    line('Opening cash', aed(rec.openingFils));
    line('Cash in', aed(rec.by.cash.inFils));
    line('Cash out', aed(rec.by.cash.outFils));
    line('Cash at the end', aed(rec.cashEndFils));
    line('Cash transactions', rec.cashRows);
    for (const w of ['card', 'transfer', 'cheque', 'owner'] as Way[]) {
      line(`${WORD[w]} in`, aed(rec.by[w].inFils));
      line(`${WORD[w]} out`, aed(rec.by[w].outFils));
    }
    line('Bought on credit (registered)', aed(rec.by.credit.outFils));
    for (const n of rec.negative) line(`Cash below zero on ${n.date}`, aed(n.lowFils));
    rows.push('', '## The new report (the same book)', '', '| Figure | Value |', '|---|---|');
    line('Opening cash', aed(s.openingFils));
    line('Owner funds received (confirmed advances)', aed(s.ownerCashFils + s.ownerBankFils));
    line('Proposed as owner cash advances — waiting for confirmation', `${aed(total(proposals('owner_cash_advance')))} (${proposals('owner_cash_advance').length})`);
    line('Customer cash received', aed(s.customerCashFils));
    line('Other cash received', aed(s.otherCashFils));
    line('Total cash spent', aed(s.spentFils));
    line('Cash returned to owner', aed(s.returnedFils));
    line('Cash moved to the bank', aed(s.toBankFils));
    line('Cash adjustments', aed(s.adjustFils));
    line('Count differences', aed(s.countDiffFils));
    line('Remaining cash', aed(s.closingFils));
    line('Customers: cash · bank · owner', `${aed(s.customers.cashFils)} · ${aed(s.customers.bankFils)} · ${aed(s.customers.ownerFils)}`);
    line('Bank in · out', `${aed(s.bank.inFils)} · ${aed(s.bank.outFils)}`);
    line('Owner directly: collected · paid', `${aed(s.ownerDirect.collectedFils)} · ${aed(s.ownerDirect.paidFils)}`);
    line('Credit: bought · repaid · still owed', `${aed(r.credit.takenFils)} · ${aed(r.credit.repaidFils)} · ${aed(r.credit.outstandingFils)}`);
    line('Proposed as cash adjustments (a few fils)', `${aed(total(proposals('cash_adjustment')))} (${proposals('cash_adjustment').length})`);
    line('Expenses without a receipt', s.noReceipt.length);
    line('Unexplained count differences', aed(s.unexplainedFils));
    line('Fully reconciled', s.fullyReconciled ? 'yes' : `no — ${s.notReconciled.join(', ')}`);
    rows.push('', '## Reclassification (old row → new type)', '', '| Type | Payment | Category | Notes | New type | Rows | Sum |', '|---|---|---|---|---|---|---|');
    const groups = new Map<string, { n: number; fils: number }>();
    for (const { op, row } of legacy) {
      const to = op.proposal ? `${op.type} (proposed: ${op.proposal.type}, ${op.proposal.why})` : op.count ? 'cash count' : op.type;
      const k = [row.type, WORD[row.way as Way] ?? row.way, row.category, tagOf(row.notes), to].join('\u0001');
      const g = groups.get(k) ?? { n: 0, fils: 0 };
      g.n++;
      g.fils += row.amountFils;
      groups.set(k, g);
    }
    for (const [k, g] of [...groups].sort()) line(...k.split('\u0001'), g.n, aed(g.fils));
    rows.push('', '## Days below zero and what evened them', '');
    for (const n of s.negative) {
      const d = r.flow.days.find((x) => x.date === n.date);
      rows.push(`### ${n.date} — as low as ${aed(n.lowFils)}`, '');
      for (const x of d?.ops ?? []) rows.push(`- ${x.op.time ?? '--:--'} ${x.op.kind === 'in' ? '+' : '−'}${aed(x.op.amountFils)} ${x.op.type}${x.op.proposal ? ` (proposed: ${x.op.proposal.type})` : ''} → cash ${aed(x.afterFils)}`);
      rows.push('');
    }
    if (odd.length) rows.push('## Rows that did not go in as the sheet says', '', ...odd.map((o) => `- ${o}`), '');
    const report = rows.join('\n');
    console.log(report);
    if (OUT) {
      fs.mkdirSync(OUT, { recursive: true });
      fs.writeFileSync(`${OUT}/replay.md`, report);
      fs.writeFileSync(`${OUT}/${xlsx.name}`, Buffer.from(await xlsx.arrayBuffer()));
      const pdf = await files.pdf();
      fs.writeFileSync(`${OUT}/${pdf.name}`, Buffer.from(await pdf.arrayBuffer()));
      fs.writeFileSync(`${OUT}/whatsapp.txt`, files.text);
    }
    expect(odd).toEqual([]);
  });
});
