import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { setAiTransport } from './ai';
import { setClaimTransport } from './claim';
import { createCustomer } from './customers';
import { addItem } from './estimate';
import { GARAGE_NOTES } from './notes';
import { checkIn } from './orders';
import { ensureSeed } from './seed';
import { saveWaAuto } from './waAuto';
import { refreshWa, setWaTransport, type WaCallInit } from './whatsapp';
import { QUIET_MS, readWorkGroup } from './workNotes';

/*
 * v1.12 — the work group's talk in the jobs' notes: a quiet group's new messages (a voice message written down, a photo) read by
 * the AI (played here) into the job's notes and the garage's; once; not while it still talks; nothing lost when the AI is away.
 * Every name, number and message is made up.
 */

const G = '120363000000000001@g.us';
// a tiny JPEG (the photo's bytes as the server gives them)
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
let msgs: { id: string; chat: string; t: number; me: boolean; type: string; text: string; ack: number; from?: { id: string; name?: string }; file?: { sec?: number; here: boolean } }[];
let says: ((q: { jobs: { n: string }[]; lines: string[]; photos: { id: string; label: string }[] }) => unknown) | undefined;
let asked: { jobs: { n: string; car: string; plate: string }[]; lines: string[]; earlier: string[]; photos: { id: string; label: string }[] }[];
let claims: Set<string>;

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  msgs = [];
  asked = [];
  says = undefined;
  claims = new Set();
  setWaTransport(
    async (path: string, init: WaCallInit) => {
      if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 0, unread: 0 };
      if (path === 'chats') return { chats: [], total: 0, unread: 0 };
      if (path === 'messages') return { messages: init.query!.chat === G ? msgs : [] };
      throw new Error(`not played: ${path}`);
    },
    () => JPEG,
  );
  setAiTransport(async (path, body) => {
    if (path === 'voice') return { text: 'the caliper bolt is broken, need new one', english: '', from: 'en' };
    if (path === 'group' && says) {
      asked.push(body as never);
      return says(body as never);
    }
    throw new Error('no ai');
  });
  // the server's «only once»
  setClaimTransport(async (key) => (claims.has(key) ? false : (claims.add(key), true)));
  await refreshWa();
  await saveWaAuto('work', { to: { chat: G, name: 'Garage team' } });
});
afterEach(() => {
  setAiTransport(undefined);
  setClaimTransport(undefined);
});

async function job() {
  const c = await createCustomer({ name: 'Desert Logistics', phone: '050 765 4321', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  return checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'W', number: '79079' }, make: 'Toyota', model: 'Hiace', name: c.name, phone: c.phone, docLanguage: 'en', complaint: 'Brakes noise', arrivedNow: true });
}
const at = (minAgo: number) => Date.now() - minAgo * 60_000;
const talk = () => {
  msgs = [
    { id: 'false_g_1', chat: G, t: at(20), me: false, type: 'chat', text: 'hiace caliper knocking', ack: 0, from: { id: 'a@c.us', name: 'Ali' } },
    { id: 'false_g_2', chat: G, t: at(19), me: false, type: 'image', text: 'see this', ack: 0, from: { id: 'a@c.us', name: 'Ali' }, file: { here: true } },
    { id: 'false_g_3', chat: G, t: at(18), me: false, type: 'ptt', text: '', ack: 0, from: { id: 'a@c.us', name: 'Ali' }, file: { sec: 12, here: true } },
    { id: 'true_g_4', chat: G, t: at(10), me: true, type: 'chat', text: 'printer paper finished, buy tomorrow', ack: 3 },
  ];
};

describe('v1.12: the work group’s talk in the notes', () => {
  it('a job’s subject — its notes (the AI’s note, the photo under it); the garage’s — the garage’s notes; once', async () => {
    const o = await job();
    talk();
    says = (q) => ({ topics: [{ job: q.jobs[0].n, note: 'Али: на Hiace стучит суппорт, сломан болт — нужен новый.', photos: ['m2'], messages: ['m1', 'm2', 'm3'] }, { job: 'garage', note: 'Закончилась бумага для принтера — купить завтра.', photos: [], messages: ['m4'] }] });
    expect(await readWorkGroup({ now: true })).toBe(3);
    // what the AI saw: the job, the lines with their ids, the voice written down, the photo by its id
    expect(asked[0].jobs[0]).toMatchObject({ n: String(o.number), car: 'Toyota Hiace', plate: expect.stringContaining('79079') });
    expect(asked[0].lines[2]).toMatch(/^\[m3\] .* Ali: \(voice\) the caliper bolt is broken/);
    expect(asked[0].photos).toEqual([{ id: 'false_g_2', label: 'm2' }]);
    const notes = await db.notes.where('orderId').equals(o.id).sortBy('createdAt');
    expect(notes.map((n) => n.kind)).toEqual(['text', 'photo']);
    expect(notes[0].text).toMatch(/суппорт/);
    expect(notes[0].ai?.from).toBe('work');
    expect(notes[1].replyTo).toBe(notes[0].id);
    expect(notes[1].mediaId).toBeTruthy();
    const garage = await db.notes.where('orderId').equals(GARAGE_NOTES).toArray();
    expect(garage.map((n) => n.text)).toEqual(['Закончилась бумага для принтера — купить завтра.']);
    // read again: nothing new — nothing written, the AI not asked
    expect(await readWorkGroup({ now: true })).toBe(0);
    expect(asked).toHaveLength(1);
  });

  it('still talking — waits; then only the new messages, the earlier ones for the context', async () => {
    await job();
    talk();
    says = () => ({ topics: [] });
    await readWorkGroup({ now: true });
    msgs.push({ id: 'false_g_5', chat: G, t: Date.now() - 30_000, me: false, type: 'chat', text: 'pads also finished', ack: 0, from: { id: 'a@c.us', name: 'Ali' } });
    expect(Date.now() - msgs.at(-1)!.t).toBeLessThan(QUIET_MS);
    expect(await readWorkGroup()).toBe(0);
    expect(asked).toHaveLength(1);
    await readWorkGroup({ now: true });
    expect(asked[1].lines).toEqual([expect.stringMatching(/^\[m1\] .* Ali: pads also finished$/)]);
    expect(asked[1].earlier.at(-1)).toMatch(/printer paper finished/);
  });

  it('the AI away — nothing written, read again later from the same place; the setting off — nothing read', async () => {
    const o = await job();
    talk();
    expect(await readWorkGroup({ now: true })).toBe(0);
    expect(await db.notes.where('orderId').equals(o.id).count()).toBe(0);
    says = (q) => ({ topics: [{ job: q.jobs[0].n, note: 'Суппорт.', photos: [], messages: ['m1'] }] });
    claims.clear();
    expect(await readWorkGroup({ now: true })).toBe(1);
    // off
    await saveWaAuto('work', { notes: false });
    msgs.push({ id: 'false_g_6', chat: G, t: at(5), me: false, type: 'chat', text: 'done', ack: 0 });
    expect(await readWorkGroup({ now: true })).toBe(0);
  });

  it('v1.50: a car handed over long ago is not sent; one handed over lately — without its lines', async () => {
    const here = await job();
    const c = await createCustomer({ name: 'Made Up Trading', phone: '050 111 2233', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const gone = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number: '11223' }, make: 'Nissan', model: 'Patrol', name: c.name, phone: c.phone, docLanguage: 'en', complaint: '', arrivedNow: true });
    const lately = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number: '44556' }, make: 'Honda', model: 'Accord', name: c.name, phone: c.phone, docLanguage: 'en', complaint: '', arrivedNow: true });
    await addItem(here.id, { kind: 'part', block: 'A', titleRu: 'FRONT BRAKE PADS', qty: 1, unitPriceFils: 10_000 });
    await addItem(gone.id, { kind: 'part', block: 'A', titleRu: 'OIL FILTER', qty: 1, unitPriceFils: 10_000 });
    await addItem(lately.id, { kind: 'part', block: 'A', titleRu: 'AIR FILTER', qty: 1, unitPriceFils: 10_000 });
    const old = new Date(Date.now() - 10 * 24 * 3600_000).toISOString();
    await db.orders.update(gone.id, { stage: 'delivered', updatedAt: old });
    await db.orders.update(lately.id, { stage: 'delivered', updatedAt: new Date(Date.now() - 24 * 3600_000).toISOString() });
    talk();
    says = () => ({ topics: [] });
    await readWorkGroup({ now: true });
    const sent = asked[0].jobs as unknown as { n: string; items: string[] }[];
    const of = (o: { number: number }) => sent.find((j) => j.n === String(o.number));
    expect(of(gone)).toBeUndefined();
    expect(of(lately)?.items).toEqual([]);
    expect(of(here)?.items).toContain('FRONT BRAKE PADS');
  });
});

describe('v1.86 (the AI audit Т7, Н6): nothing paid for twice, nothing lost', () => {
  it('a photo read as an oil change (its line on a job) — in the talk, its picture not shown to the AI again', async () => {
    const o = await job();
    talk();
    const line = await addItem(o.id, { kind: 'service', block: 'A', titleRu: 'OIL CHANGE & FILTER (10K)', qty: 1, unitPriceFils: 0 });
    await db.items.update(line.id, { fromPhoto: { kind: 'oil', chat: G, msg: 'false_g_2', at: new Date(at(19)).toISOString() } });
    says = (q) => ({ topics: [{ job: q.jobs[0].n, note: 'Суппорт.', photos: [], messages: ['m1'] }] });
    expect(await readWorkGroup({ now: true })).toBe(1);
    expect(asked[0].photos).toEqual([]);
    expect(asked[0].lines[1]).toMatch(/^\[m2\] /);
  });

  it('the AI away — the talk let go for any device, a try counted', async () => {
    await job();
    talk();
    const released: [string, boolean][] = [];
    setClaimTransport(
      async (key) => (claims.has(key) ? false : (claims.add(key), true)),
      (key, tried) => {
        released.push([key, tried]);
        claims.delete(key);
      },
    );
    expect(await readWorkGroup({ now: true })).toBe(0);
    expect(released).toEqual([[`worknote:${G}:false_g_1`, true]]);
    // the next look — of this device or another — takes it
    says = (q) => ({ topics: [{ job: q.jobs[0].n, note: 'Суппорт.', photos: [], messages: ['m1'] }] });
    expect(await readWorkGroup({ now: true })).toBe(1);
  });
});
