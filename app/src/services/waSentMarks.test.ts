import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { checkIn } from './orders';
import { ensureSeed } from './seed';
import type { OutItem } from './waOutbox';
import { writeSentMarks } from './waAuto';
import { heldMarks, holdMarks, notGone, resetMarks, setMarkWriter, settleMarks } from './waSentMarks';

/* v1.18.7 — the stress audit of 30/11, Е2 / И3: handed to the server is not gone; a job's «отправлено» when it went. */

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
  resetMarks();
});

const job = () => checkIn({ plate: { emirate: 'DXB', code: 'W', number: String(Math.floor(Math.random() * 90000) + 10000) }, make: 'Kia', model: 'Rio', name: 'Marks Test', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });

describe('what a message means is written when it went', () => {
  it('queued — nothing yet; «sent» — on the job', async () => {
    const o = await job();
    const item: OutItem = { key: `work:agreed:${o.id}`, chat: 'g@g.us', parts: [{ text: 'TO DO' }], note: { orderId: o.id, kind: 'work', trigger: 'agreed', items: ['i1'] } };
    await holdMarks([item], [{ key: item.key, state: 'queued' }]);
    expect((await db.orders.get(o.id))!.waSent ?? []).toHaveLength(0);
    await settleMarks([{ key: item.key, state: 'sent' }]);
    const after = (await db.orders.get(o.id))!;
    expect(after.waSent?.map((x) => x.kind)).toEqual(['work']);
    expect(after.waSentItems).toEqual(['i1']);
  });
  it('failed — not on the job, said as not gone with why; queued again — not «failed» any more', async () => {
    const o = await job();
    const item: OutItem = { key: `client:hand:${o.id}`, chat: 'c@g.us', title: 'ABC group', parts: [{ text: 'VISIT' }], note: { orderId: o.id, kind: 'client' } };
    await holdMarks([item], [{ key: item.key, state: 'queued' }]);
    await settleMarks([{ key: item.key, state: 'failed', error: 'the number is not on WhatsApp' }]);
    expect(notGone(o.id).map((m) => m.failed)).toEqual(['the number is not on WhatsApp']);
    expect((await db.orders.get(o.id))!.waSent ?? []).toHaveLength(0);
    await settleMarks([{ key: item.key, state: 'queued' }]);
    expect(notGone(o.id)).toHaveLength(0);
  });
  it('gone, and its writing waits for the sync — kept till it is written; what needs no waiting is not held up, nor is another message', async () => {
    let open!: () => void;
    const shut = new Promise<void>((r) => (open = r));
    const written: string[] = [];
    setMarkWriter(async (items) => {
      if (items.some((i) => i.note)) await shut;
      written.push(...items.map((i) => i.key));
    });
    try {
      const report: OutItem = { key: 'work:done:x', chat: 'g@g.us', parts: [{ text: 'DONE' }], note: { orderId: 'x', kind: 'work', trigger: 'done' } };
      const order: OutItem = { key: 'buy:x', phone: '971500000002', parts: [{ text: 'PLS SEND' }], buy: { orderId: 'x' } as never };
      await holdMarks([report, order]);
      const all = settleMarks([{ key: report.key, state: 'sent' }, { key: order.key, state: 'sent' }]);
      const other: OutItem = { key: 'client:hand:y', chat: 'c@g.us', parts: [{ text: 'VISIT' }], note: { orderId: 'y', kind: 'client' } };
      await holdMarks([other], [{ key: other.key, state: 'queued' }]);
      // (said of twice — written once)
      void settleMarks([{ key: report.key, state: 'sent' }]);
      await new Promise((r) => setTimeout(r, 20));
      expect(written).toEqual([order.key]);
      expect(heldMarks().map((m) => m.item.key)).toEqual([report.key, other.key]);
      open();
      await all;
      await new Promise((r) => setTimeout(r, 20));
      expect(written).toEqual([order.key, report.key]);
      expect(heldMarks().map((m) => m.item.key)).toEqual([other.key]);
    } finally {
      setMarkWriter(writeSentMarks);
    }
  });
});
