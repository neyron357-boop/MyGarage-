import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import type { Phase } from '../domain/flow';
import { queueText } from '../domain/waAuto';
import { queueFirst, queueOpen, queueRanks } from '../domain/workQueue';
import { phaseOf } from './flow';
import { checkIn, loadOrderBundle } from './orders';
import { ensureSeed } from './seed';
import { addToQueue, setQueue, takeFromQueue, undoQueue } from './workQueue';

/*
 * v1.106 — the owner's note №107: «добавить очередь на каждый заказ, например первым закончит эту машину, вторым эту, после ту и тд».
 * Made-up cars: the queue's places, the board's order, a car finished leaving the queue by itself, «Отменить».
 */

const car = (n: number) => checkIn({ plate: { emirate: 'DXB', code: 'R', number: String(20000 + n) }, make: 'Nissan', model: 'Urvan', name: `Queue ${n}`, phone: `050 444 ${String(1000 + n)}`, docLanguage: 'en', complaint: 'Service', arrivedNow: true });

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

const jobs = async (ids: string[]) => Promise.all(ids.map(async (id) => ({ b: (await loadOrderBundle(id))!, phase: phaseOf((await loadOrderBundle(id))!) as Phase })));
const ranksOf = async (ids: string[]) => queueRanks(await jobs(ids), (j) => j.b.order, (j) => j.phase);

describe('v1.106: the queue of cars to finish', () => {
  it('first, second, third — as set; one moved up; taken out and back with «Отменить»', async () => {
    const [a, b, c] = await Promise.all([car(1), car(2), car(3)]);
    const ids = [a.id, b.id, c.id];
    await setQueue([b.id, a.id, c.id]);
    expect([...(await ranksOf(ids))]).toEqual([
      [b.id, 1],
      [a.id, 2],
      [c.id, 3],
    ]);
    await setQueue([c.id, b.id, a.id]);
    expect((await ranksOf(ids)).get(c.id)).toBe(1);
    const undo = await takeFromQueue(c.id);
    expect((await ranksOf(ids)).get(b.id)).toBe(1);
    expect((await ranksOf(ids)).has(c.id)).toBe(false);
    await undoQueue(undo);
    expect((await ranksOf(ids)).get(c.id)).toBe(1);
  });

  it('a car to the end; the board puts the queue first, the rest as they were', async () => {
    const [a, b, c] = await Promise.all([car(4), car(5), car(6)]);
    await addToQueue(c.id);
    await addToQueue(a.id);
    await addToQueue(a.id);
    const ranks = await ranksOf([a.id, b.id, c.id]);
    expect([...ranks]).toEqual([
      [c.id, 1],
      [a.id, 2],
    ]);
    expect(queueFirst([b.id, a.id, c.id], (x) => x, ranks)).toEqual([c.id, a.id, b.id]);
  });

  it('a car finished leaves the queue by itself — the ones after it move up', () => {
    expect(queueOpen('work')).toBe(true);
    expect(queueOpen('pay')).toBe(false);
    const list = [
      { id: 'x', number: 1, queue: 1, phase: 'pay' as Phase },
      { id: 'y', number: 2, queue: 2, phase: 'work' as Phase },
    ];
    expect([...queueRanks(list, (j) => j, (j) => j.phase)]).toEqual([['y', 1]]);
  });

  it('to the work group: each car in its place, never a price', () => {
    const text = queueText(
      [
        { number: 358, car: { make: 'Nissan', model: 'Urvan', plate: { emirate: 'DXB', code: 'W', number: '93527' } } },
        { number: 609, car: { make: 'Audi', model: 'A6' } },
      ],
      'ru',
    );
    expect(text.split('\n')[0]).toBe('*Очередь работ*');
    expect(text).toContain('1. *Nissan Urvan*');
    expect(text).toContain('Заказ #358');
    expect(text).toContain('2. *Audi A6* · Заказ #609');
    expect(text).not.toMatch(/AED/);
  });
});
