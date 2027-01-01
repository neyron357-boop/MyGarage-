import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import type { ClientLink, ItemDecision, OrderEvent, OrderItem } from '../domain/types';
import { undoneAnswers } from '../domain/wholeQuote';
import { makePage } from './clientPage';
import { addItem, sendVersion } from './estimate';
import { answerLines, approveAll, dropLine, removeLines, repriceLine, takeBack } from './flow';
import { withUndo } from './jobUndo';
import { bundleAmountDue, checkIn, loadOrderBundle } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.154.1: an answer taken back with «Отменить» is never on the customer's page again — whatever becomes of its lines since. Until then it was
 * out only while they waited for the same quote: «Согласен» → «Отменить» → the line «Убрать», and the page showed it agreed to, 525.00.
 */

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
});

let plate = 61000;
async function asked() {
  const o = await checkIn({ plate: { emirate: 'DXB', code: 'U', number: String(++plate) }, make: 'Toyota', model: 'Camry', name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
  const link: ClientLink = { id: `Link${plate}`, vehicleId: o.vehicleId, customerId: o.customerId, createdAt: o.createdAt };
  await db.clientLinks.add(link);
  const put = async (titleEn: string, unitPriceFils: number) => (await addItem(o.id, { kind: 'fee', block: 'A', titleEn, unitPriceFils })).id;
  const [a, b] = [await put('CHECK A', 100_000), await put('CHECK B', 50_000)];
  await sendVersion(o.id, { via: 'whatsapp' });
  const quotes = async () => (await makePage(link.id))!.page.visits.flatMap((v) => v.quotes ?? []).map((q) => `${q.lines.map((l) => l.name).join(' + ')} ${q.total}`);
  const due = async () => bundleAmountDue((await loadOrderBundle(o.id))!);
  return { id: o.id, a, b, put, quotes, due };
}
type Job = Awaited<ReturnType<typeof asked>>;
/** The lines whose answers are taken back by the journal — and by one of before v1.154.1, which said only from when. */
async function undone(id: string) {
  const [said, items, events] = await Promise.all([db.decisions, db.items, db.events].map((t) => t.where('orderId').equals(id).toArray())) as [ItemDecision[], OrderItem[], OrderEvent[]];
  const old = events.map((e) => (e.type === 'answer_undone' ? { ...e, payload: { since: e.payload!.since } } : e));
  return [events, old].map((j) => said.filter((d) => undoneAnswers(said, items, j).has(d.id)).map((d) => d.itemId).sort());
}

const ANSWERS: [string, (j: Job) => Promise<() => Promise<unknown>>][] = [
  ['«Согласен»', async (j) => (await withUndo(j.id, () => approveAll(j.id))).undo],
  ['lines swiped', async (j) => (await withUndo(j.id, () => answerLines([j.a, j.b], 'approve'))).undo],
];
const SINCE: [string, (j: Job) => Promise<unknown>][] = [
  ['a new price', (j) => repriceLine(j.a, 200_000)],
  ['taken back', (j) => takeBack([j.a])],
  ['off the job', (j) => takeBack([j.b], { cancel: true })],
  ['picked and removed', (j) => removeLines([j.a, j.b])],
  ['refused', (j) => answerLines([j.b], 'decline')],
];

describe('an answer taken back is not on the customer’s page', () => {
  for (const [how, answer] of ANSWERS)
    it.each(SINCE)(`${how} → «Отменить» → %s`, async (_n, then) => {
      const j = await asked();
      await (await answer(j))();
      expect([await j.quotes(), await j.due()]).toEqual([[], 0]);
      await then(j);
      expect([await j.quotes(), await j.due()]).toEqual([[], 0]);
      const both = [j.a, j.b].sort();
      expect(await undone(j.id)).toEqual([both, both]);
    });

  it('agreed to after all — there again; another answer given meanwhile stays', async () => {
    const j = await asked();
    const { undo } = await withUndo(j.id, () => answerLines([j.a], 'approve'));
    await answerLines([j.b], 'approve');
    await undo();
    expect(await j.quotes()).toEqual(['CHECK B 52500']);
    await repriceLine(j.a, 200_000);
    expect(await j.quotes()).toEqual(['CHECK B 52500']);
    expect(await undone(j.id)).toEqual([[j.a], [j.a]]);
    await sendVersion(j.id, { via: 'whatsapp' });
    await answerLines([j.a], 'approve');
    expect((await j.quotes()).at(-1)).toMatch(/ 252500$/);
    expect(await j.due()).toBe(252_500);
  });

  it('agreed, and a line dropped since: what he agreed to is still there', async () => {
    const j = await asked();
    await approveAll(j.id);
    const was = await j.quotes();
    expect(was).toEqual(['CHECK A + CHECK B 157500']);
    const { undo } = await withUndo(j.id, () => dropLine(j.b));
    await undo();
    expect(await j.quotes()).toEqual(was);
  });
});
