import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../db/db';
import { addNote } from '../../services/notes';
import { checkIn, loadRowBundles, seenBundle, type OrderBundle } from '../../services/orders';
import { changedAt, readWhole } from './boardFresh';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage ??= { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };

const rows = async () => (await loadRowBundles(await db.orders.toArray())).filter((b): b is OrderBundle => !!b);
const byFresh = async () => (await rows()).sort((a, b) => changedAt(b).localeCompare(changedAt(a))).map((b) => b.vehicle.plate.number);

describe('features/board/boardFresh — the cards first, the rest of the jobs after them (v1.108)', () => {
  beforeEach(async () => {
    await Promise.all(db.tables.map((t) => t.clear()));
    store.clear();
  });

  it('a note moves its job up once the jobs are read whole, and the board comes up in that order the next time', async () => {
    const make = (number: string) => checkIn({ plate: { emirate: 'DXB', code: 'A', number }, make: 'Toyota', model: 'Camry', name: '', phone: '', complaint: '', docLanguage: 'en', arrivedNow: true } as Parameters<typeof checkIn>[0]);
    const first = await make('11111');
    await new Promise((r) => setTimeout(r, 5));
    await make('22222');
    expect(await byFresh()).toEqual(['22222', '11111']);
    await new Promise((r) => setTimeout(r, 5));
    await addNote(first.id, { text: 'called the customer' });
    const had = await readWhole();
    expect(await byFresh()).toEqual(['11111', '22222']);
    // …read whole, it opens at once, its note with it
    expect(seenBundle(first.id)?.notes).toHaveLength(1);
    // nothing changed — the same answer (the board is not drawn again)
    expect(await readWhole()).toBe(had);
    // kept on this device for the next start
    expect(new Map(JSON.parse(store.get('mygarage.board.changed')!)).get(first.id)).toBe(seenBundle(first.id)!.notes[0].createdAt);
  });
});
