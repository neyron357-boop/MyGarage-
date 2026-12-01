import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { notesToParts } from '../domain/noteForward';
import { addNote } from './notes';
import { checkIn } from './orders';
import { ensureSeed } from './seed';

const queued: unknown[] = [];
vi.mock('./waOutbox', () => ({ queueWa: async (items: { key: string }[], opts: unknown) => (queued.push({ items, opts }), items.map((i) => ({ key: i.key, state: 'queued' }))) }));

const { addSnap, forwardNotes, moveNotes, moveNotesBack, SNAPS, snapNotes } = await import('./snaps');

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
  queued.length = 0;
});

const job = () => checkIn({ plate: { emirate: 'DXB', code: 'S', number: String(10000 + Math.floor(Math.random() * 89999)) }, make: 'Kia', model: 'Rio', name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });

describe('«Снимки» and notes passed on (v1.19.3)', () => {
  it('a shot is a note of the shots — a photo, or the video as it was taken', async () => {
    await addSnap(new File([new Uint8Array(10)], 'a.mp4', { type: 'video/mp4' }));
    const list = await snapNotes();
    expect(list.map((n) => [n.orderId, n.kind])).toEqual([[SNAPS, 'video']]);
    await expect(addSnap(new File(['x'], 'a.txt', { type: 'text/plain' }))).rejects.toThrow();
  });

  it('moved into a job — that job’s notes; «Отменить» brings them back', async () => {
    const o = await job();
    const a = await addNote(SNAPS, { text: 'scratch on the door' });
    const b = await addNote(SNAPS, { text: 'and the bumper', replyTo: a.id });
    const moved = await moveNotes([a.id, b.id], o.id);
    expect(moved).toHaveLength(2);
    expect((await db.notes.where('orderId').equals(o.id).toArray()).map((n) => n.text).sort()).toEqual(['and the bumper', 'scratch on the door']);
    expect((await db.notes.get(b.id))!.replyTo).toBeUndefined();
    await moveNotesBack(moved);
    expect(await snapNotes()).toHaveLength(2);
  });

  it('each note as it is, in order: words, the photo with its words as caption, a voice message', () => {
    const parts = notesToParts([
      { kind: 'voice', mediaId: 'v1', text: undefined, createdAt: '2026-12-01T10:02:00Z' },
      { kind: 'text', text: ' brake pads ', createdAt: '2026-12-01T10:00:00Z' },
      { kind: 'photo', mediaId: 'p1', text: 'worn', createdAt: '2026-12-01T10:01:00Z' },
      { kind: 'video', mediaId: 'm1', createdAt: '2026-12-01T10:03:00Z' },
    ]);
    expect(parts).toEqual([{ text: 'brake pads' }, { media: 'p1', full: true, caption: 'worn' }, { media: 'v1', voice: true }, { media: 'm1', full: true }]);
  });

  it('forwarded to a chat — sent at once (the person picked the chat), one item with every note', async () => {
    const a = await addNote(SNAPS, { text: 'call the customer' });
    await forwardNotes([a], { chat: '971500000001@c.us', name: 'Ali' });
    expect(queued).toHaveLength(1);
    const q = queued[0] as { items: { chat: string; parts: unknown[] }[]; opts: { confirmed: boolean } };
    expect(q.opts.confirmed).toBe(true);
    expect(q.items[0].chat).toBe('971500000001@c.us');
    expect(q.items[0].parts).toEqual([{ text: 'call the customer' }]);
  });
});
