import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { checkIn } from './orders';
import { ensureSeed } from './seed';
import './waAuto';
import type { OutItem } from './waOutbox';
import { holdMarks, notGone, resetMarks, settleMarks } from './waSentMarks';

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
});
