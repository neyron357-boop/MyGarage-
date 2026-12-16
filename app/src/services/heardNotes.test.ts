import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import type { JobNote, Todo } from '../domain/types';
import { onAiNotice, setAiTransport, type AiNotice } from './ai';
import { setClaimTransport } from './claim';
import { BACK_MS, hearNote, sweepHeard, toHear } from './heardNotes';
import { ensureSeed } from './seed';
import { SyncError } from './sync/api';
import { dropAskedPrices } from './todos';

/*
 * v1.78 — the talk recorded while a job's lines were added, written down by the garage's AI (played here; note #55): its words kept on
 * the note; no words in it or none to make out — the note taken off, with «Отменить» on the AI's card; its file not on the server yet —
 * later; too long — said so; one device a note. And (note #56) the price asks made things before v1.78 — taken off. All made up.
 */

let said: unknown;
let asked: { id: string; to: string }[];
let claimed: Set<string>;
let others: boolean;
let cards: AiNotice[];
let stop: () => void;

const note = (over: Partial<JobNote> = {}): JobNote => ({
  id: uid(),
  orderId: 'o1',
  kind: 'voice',
  mediaId: `m-${uid()}`,
  seconds: 40,
  heard: true,
  createdAt: new Date(Date.now() - 60_000).toISOString(),
  ...over,
});

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  asked = [];
  claimed = new Set();
  others = false;
  cards = [];
  said = { speech: 'words', text: '— Колодки передние и диски. — Масло тоже.', brief: 'Передние колодки и диски\nЗаменить масло', translated: '', from: 'ru' };
  setAiTransport(async (path, body) => {
    if (path !== 'heard') throw new Error(`not played: ${path}`);
    asked.push(body as { id: string; to: string });
    if (said instanceof Error) throw said;
    return said;
  });
  setClaimTransport(async (key) => (others ? false : (claimed.add(key), true)));
  stop = onAiNotice((n) => cards.push(n));
  await db.orders.put({ id: 'o1', number: 577 } as never);
});
afterEach(() => {
  setAiTransport(undefined);
  setClaimTransport(undefined);
  stop();
});

describe('v1.78 — the lines recording written down', () => {
  it('words — kept on the note: the gist, word for word; asked by the file, in the manager’s language', async () => {
    const n = note();
    await db.notes.put(n);
    expect(await hearNote(n.id)).toBe('kept');
    const after = await db.notes.get(n.id);
    expect(after?.heardText).toMatchObject({ text: '— Колодки передние и диски. — Масло тоже.', brief: 'Передние колодки и диски\nЗаменить масло', from: 'ru' });
    expect(after?.heardText?.translated).toBeUndefined();
    expect(asked).toEqual([{ id: n.mediaId, to: 'ru' }]);
    expect([...claimed]).toEqual([`heard:${n.id}`]);
    // written down — not asked again
    expect(await hearNote(n.id)).toBe('skip');
    expect(asked).toHaveLength(1);
  });

  it('no words, or none to make out — the note taken off at once; the AI’s card brings it back whole', async () => {
    for (const speech of ['none', 'unclear'] as const) {
      said = { speech, text: '', brief: '', translated: '', from: '' };
      const n = note();
      await db.notes.put(n);
      await db.media.put({ id: n.mediaId!, ownerType: 'note', ownerId: n.id, kind: 'voice', createdAt: n.createdAt } as never);
      expect(await hearNote(n.id)).toBe('removed');
      expect(await db.notes.get(n.id)).toBeUndefined();
      expect(await db.media.get(n.mediaId!)).toBeUndefined();
      const card = cards.at(-1);
      expect(card).toMatchObject({ kind: 'heard', orderId: 'o1', number: 577, why: speech });
      await (card as { undo: () => Promise<void> }).undo();
      expect((await db.notes.get(n.id))?.heard).toBe(true);
      expect(await db.media.get(n.mediaId!)).toBeDefined();
    }
  });

  it('its file not on the server yet (404) or no answer — later, nothing written; too long — said so', async () => {
    const n = note();
    await db.notes.put(n);
    said = new SyncError(404, 'not here yet');
    expect(await hearNote(n.id)).toBe('later');
    said = new Error('down');
    expect(await hearNote(n.id)).toBe('later');
    expect((await db.notes.get(n.id))?.heardText).toBeUndefined();
    said = { long: true };
    expect(await hearNote(n.id)).toBe('kept');
    expect((await db.notes.get(n.id))?.heardText).toMatchObject({ long: true });
  });

  it('v1.86 (the AI audit Н5): three tries a recording — the AI silent: let go, a try; its file not there yet: let go, no try', async () => {
    const n = note();
    await db.notes.put(n);
    const released: [string, boolean][] = [];
    setClaimTransport(async () => true, (key, tried) => void released.push([key, tried]));
    said = new SyncError(404, 'not here yet');
    expect(await hearNote(n.id)).toBe('later');
    said = new Error('down');
    for (let k = 0; k < 3; k++) expect(await hearNote(n.id)).toBe('later');
    expect(await hearNote(n.id)).toBe('skip');
    expect(asked).toHaveLength(4);
    expect(released).toEqual([[`heard:${n.id}`, false], [`heard:${n.id}`, true], [`heard:${n.id}`, true], [`heard:${n.id}`, true]]);
    // tried enough by the other devices — not asked here
    const m = note();
    await db.notes.put(m);
    setClaimTransport(async () => ({ mine: false, spent: true }));
    expect(await hearNote(m.id)).toBe('skip');
    expect(asked).toHaveLength(4);
  });

  it('only the lines recording, a voice one, not too old; another device at it — not here', async () => {
    const now = Date.now();
    expect(toHear(note(), now)).toBe(true);
    expect(toHear(note({ heard: undefined }), now)).toBe(false);
    expect(toHear(note({ kind: 'video' }), now)).toBe(false);
    expect(toHear(note({ heardText: { at: '2026-12-14T08:00:00.000Z' } }), now)).toBe(false);
    expect(toHear(note({ createdAt: new Date(now - BACK_MS - 1000).toISOString() }), now)).toBe(false);
    const n = note();
    await db.notes.put(n);
    others = true;
    expect(await hearNote(n.id)).toBe('skip');
    expect(asked).toEqual([]);
  });

  it('the sweep writes down what is left, newest first, and leaves the rest alone', async () => {
    const a = note({ createdAt: new Date(Date.now() - 3 * 60_000).toISOString() });
    const b = note({ createdAt: new Date(Date.now() - 60_000).toISOString() });
    const plain = note({ heard: undefined });
    await db.notes.bulkPut([a, b, plain]);
    expect(await sweepHeard()).toBe(2);
    expect(asked.map((x) => x.id)).toEqual([b.mediaId, a.mediaId]);
    expect((await db.notes.get(plain.id))?.heardText).toBeUndefined();
  });
});

describe('v1.78 — the price asks made things before v1.78 taken off (note #56)', () => {
  const thing = (over: Partial<Todo>): Todo => ({
    id: uid(),
    text: 'Find price and availability for front shock absorbers for Cadillac SRX 2015',
    kind: 'promise',
    from: { chat: '971500000000@c.us', name: 'Made Up Parts', msg: 'true_x', t: Date.parse('2026-12-12T08:00:00Z'), mine: true },
    createdAt: '2026-12-12T08:05:00.000Z',
    ...over,
  });

  it('the manager’s own asks of parts prices — gone as the AI’s; typed ones, said by others, in groups, made since — left', async () => {
    const asks = thing({});
    const typed = thing({ kind: 'hand', from: undefined });
    const theirs = thing({ from: { chat: 'c', name: 'Omar', msg: 'false_y', t: 0 } });
    const group = thing({ from: { chat: 'g@g.us', name: 'Team', msg: 'true_z', t: 0, mine: true, group: true } });
    const since = thing({ createdAt: '2026-12-16T08:00:00.000Z' });
    const money = thing({ text: 'Send 100 AED advance to the parts shop' });
    await db.todos.bulkPut([asks, typed, theirs, group, since, money]);
    expect(await dropAskedPrices('2026-12-15T09:00:00.000Z')).toBe(1);
    expect(await db.todos.get(asks.id)).toMatchObject({ goneAt: '2026-12-15T09:00:00.000Z', goneBy: 'ai' });
    for (const x of [typed, theirs, group, since, money]) expect((await db.todos.get(x.id))?.goneAt).toBeUndefined();
    expect(await dropAskedPrices('2026-12-15T09:01:00.000Z')).toBe(0);
  });
});
