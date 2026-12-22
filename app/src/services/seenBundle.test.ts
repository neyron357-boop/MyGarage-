import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { addItem } from './estimate';
import { checkIn, loadOrderBundle, loadRowBundles, seenBundle, startRead, watchSeen } from './orders';
import { ensureSeed } from './seed';

/*
 * v1.65 (the deep pass over adding a line): the job's screen shows the newest read of the job that finished (ui/hooks.ts
 * `useOrderBundle`) — not only its live query's, which Dexie drops when a write comes in the middle of it. Played on made-up data.
 */

const job = () =>
  checkIn({ plate: { emirate: 'DXB', code: 'K', number: String(Math.floor(Math.random() * 90000) + 10000) }, make: 'Toyota', model: 'Camry', name: 'Seen Test', phone: '050 333 4477', docLanguage: 'en', complaint: 'Noise', arrivedNow: true });

const realGet = db.customers.get;

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

afterEach(() => {
  db.customers.get = realGet;
});

describe('v1.65: the job as last read', () => {
  it('tells the screen of a read that changed something, keeping what did not change', async () => {
    const o = await job();
    const first = (await loadOrderBundle(o.id))!;
    let told = 0;
    const stop = watchSeen(o.id, () => told++);
    // Read again, nothing changed: the same job, nobody told.
    expect(await loadOrderBundle(o.id)).toBe(first);
    expect(told).toBe(0);
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'WATER PUMP', unitPriceFils: 20000 });
    const after = (await loadOrderBundle(o.id))!;
    expect(told).toBeGreaterThan(0);
    expect(seenBundle(o.id)).toBe(after);
    expect(after.items.map((i) => i.titleEn)).toContain('WATER PUMP');
    // What did not change is the very same object.
    expect(after.customer).toBe(first.customer);
    expect(after.vehicle).toBe(first.vehicle);
    stop();
  });

  it('a read started before a write and finished after a newer one is not kept over it', async () => {
    const o = await job();
    await loadOrderBundle(o.id);
    // The first read's customer comes late: its lines are read now, before the line is written.
    let slow = true;
    const get = realGet.bind(db.customers);
    db.customers.get = ((key: string) => {
      if (!slow) return get(key);
      slow = false;
      return new Promise((done) => setTimeout(() => done(get(key)), 80));
    }) as typeof db.customers.get;
    const early = loadOrderBundle(o.id);
    await new Promise((r) => setTimeout(r, 20));
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FAN BELT', unitPriceFils: 9000 });
    const late = (await loadOrderBundle(o.id))!;
    const old = (await early)!;
    expect(old.items.map((i) => i.titleEn)).not.toContain('FAN BELT');
    expect(late.items.map((i) => i.titleEn)).toContain('FAN BELT');
    expect(seenBundle(o.id)).toBe(late);
  });

  it('v1.108: the board’s rows read after a change — the job kept whole has its new lines at once; a list read earlier does not go over a newer read', async () => {
    const o = await job();
    const whole = (await loadOrderBundle(o.id))!;
    const before = startRead();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE HOSE', unitPriceFils: 7000 });
    let told = 0;
    const stop = watchSeen(o.id, () => told++);
    await loadRowBundles([(await db.orders.get(o.id))!], startRead());
    const now = seenBundle(o.id)!;
    expect(now.items.map((i) => i.titleEn)).toContain('BRAKE HOSE');
    expect(now.customer).toBe(whole.customer);
    // (its journal — with its own read)
    expect(now.events).toBe(whole.events);
    expect(told).toBe(1);
    // The same rows again: nothing changed, nobody told.
    await loadRowBundles([(await db.orders.get(o.id))!], startRead());
    expect(seenBundle(o.id)).toBe(now);
    expect(told).toBe(1);
    // A list that began before the job's own newer read: left as that read has it.
    const newer = (await loadOrderBundle(o.id))!;
    await loadRowBundles([{ ...o, complaint: 'OLD WORDS' }], before);
    expect(seenBundle(o.id)).toBe(newer);
    stop();
  });

  it('a job gone: nothing kept, the screen told', async () => {
    const o = await job();
    await loadOrderBundle(o.id);
    let told = 0;
    watchSeen(o.id, () => told++);
    await db.orders.delete(o.id);
    expect(await loadOrderBundle(o.id)).toBeUndefined();
    expect(seenBundle(o.id)).toBeUndefined();
    expect(told).toBe(1);
  });
});
