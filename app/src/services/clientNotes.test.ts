import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { jobsToNote, saysSomething, worthNoting } from '../domain/clientNotes';
import { setAiTransport } from './ai';
import { setClaimTransport } from './claim';
import { CLIENT_QUIET_MS, clientOfChat, readClientChat, sweepClientChats } from './clientNotes';
import { createCustomer } from './customers';
import { checkIn } from './orders';
import { ensureSeed } from './seed';
import { saveWaAuto, setCustomerGroup } from './waAuto';
import { refreshWa, setWaTransport, type WaCallInit } from './whatsapp';

/*
 * v1.14 — a customer's chat in the job's notes: a quiet chat's new messages (a voice written down, a photo) read by the AI (played
 * here) into the customer's job; the AI not asked when nothing is said or there is no job; once; nothing lost when the AI is
 * away. Every name, number and message is made up.
 */

const C = '971501112233@c.us';
const GRP = '120363000000000077@g.us';
const JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQH/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
type M = { id: string; chat: string; t: number; me: boolean; type: string; text: string; ack: number; from?: { id: string; name?: string }; file?: { sec?: number; here: boolean } };
let msgs: Record<string, M[]>;
let says: ((q: { jobs: { n: string }[]; lines: string[]; photos: { id: string; label: string }[]; who: string }) => unknown) | undefined;
let asked: { jobs: { n: string; car: string; plate: string; what: string }[]; lines: string[]; earlier: string[]; photos: { id: string; label: string }[]; who: string }[];
let claims: Set<string>;

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  msgs = {};
  asked = [];
  says = undefined;
  claims = new Set();
  setWaTransport(
    async (path: string, init: WaCallInit) => {
      if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 0, unread: 0 };
      if (path === 'chats')
        return {
          chats: [
            { id: C, name: 'Omar', group: false, phone: '971501112233', unread: 0, t: Date.now() - 10 * 60_000, archived: false, pinned: false, muted: false, self: false, last: null },
            { id: '971509998877@c.us', name: 'Friend', group: false, phone: '971509998877', unread: 0, t: Date.now() - 10 * 60_000, archived: false, pinned: false, muted: false, self: false, last: null },
          ],
          total: 2,
          unread: 0,
        };
      if (path === 'messages') return { messages: msgs[init.query!.chat as string] ?? [] };
      throw new Error(`not played: ${path}`);
    },
    () => JPEG,
  );
  setAiTransport(async (path, body) => {
    if (path === 'voice') return { text: 'bring it thursday after six', english: '', from: 'en' };
    if (path === 'client' && says) {
      asked.push(body as never);
      return says(body as never);
    }
    throw new Error('no ai');
  });
  setClaimTransport(async (key) => (claims.has(key) ? false : (claims.add(key), true)));
  await refreshWa();
});
afterEach(() => {
  setAiTransport(undefined);
  setClaimTransport(undefined);
});

async function omar(withJob = true) {
  const c = await createCustomer({ name: 'Omar Khalid', phone: '050 111 2233', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  const o = withJob ? await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'A', number: '12345' }, make: 'Nissan', model: 'Patrol', name: c.name, phone: c.phone, docLanguage: 'en', complaint: 'Noise front', arrivedNow: true }) : undefined;
  return { c, o };
}
const at = (minAgo: number) => Date.now() - minAgo * 60_000;
const talk = () => {
  msgs[C] = [
    { id: 'false_c_1', chat: C, t: at(30), me: false, type: 'chat', text: 'knocking front right on bumps, worse when cold', ack: 0 },
    { id: 'false_c_2', chat: C, t: at(29), me: false, type: 'image', text: 'here', ack: 0, file: { here: true } },
    { id: 'true_c_3', chat: C, t: at(25), me: true, type: 'chat', text: 'ok, bring it, we check the bushes', ack: 3 },
    { id: 'false_c_4', chat: C, t: at(20), me: false, type: 'ptt', text: '', ack: 0, file: { sec: 6, here: true } },
    { id: 'false_c_5', chat: C, t: at(19), me: false, type: 'chat', text: 'thanks 👍', ack: 0 },
  ];
};

describe('v1.14: what is worth the AI’s look', () => {
  it('words, a number, a voice, a photo — yes; thanks, «ok», a greeting, a sticker — no; the garage’s own text alone — no', () => {
    expect(saysSomething({ type: 'chat', text: 'Thanks!! 👍' })).toBe(false);
    expect(saysSomething({ type: 'chat', text: 'ок, спасибо' })).toBe(false);
    expect(saysSomething({ type: 'chat', text: 'شكرا' })).toBe(false);
    expect(saysSomething({ type: 'sticker', text: '' })).toBe(false);
    expect(saysSomething({ type: 'chat', text: 'tomorrow' })).toBe(true);
    expect(saysSomething({ type: 'chat', text: 'ok 450' })).toBe(true);
    expect(saysSomething({ type: 'chat', text: 'when will it be ready' })).toBe(true);
    expect(saysSomething({ type: 'ptt', text: '' })).toBe(true);
    expect(saysSomething({ type: 'image', text: '' })).toBe(true);
    expect(worthNoting([{ me: true, type: 'chat', text: 'Dear customer, the estimate for your Nissan Patrol is 1 250 AED' }, { me: false, type: 'chat', text: 'ok' }])).toBe(false);
    expect(worthNoting([{ me: true, type: 'image', text: '' }])).toBe(true);
    expect(worthNoting([{ me: false, type: 'chat', text: 'go ahead, but not the battery' }])).toBe(true);
  });

  it('the jobs: open ones and those closed in three days, the newest first; not cancelled', () => {
    const now = Date.parse('2026-11-29T12:00:00Z');
    const list = [
      { id: 'a', stage: 'in_progress', createdAt: '2026-11-20T08:00:00Z', updatedAt: '2026-11-28T08:00:00Z' },
      { id: 'b', stage: 'closed', createdAt: '2026-11-01T08:00:00Z', closedAt: '2026-11-28T09:00:00Z', updatedAt: '2026-11-28T09:00:00Z' },
      { id: 'c', stage: 'closed', createdAt: '2026-10-01T08:00:00Z', closedAt: '2026-10-05T09:00:00Z' },
      { id: 'd', stage: 'cancelled', createdAt: '2026-11-29T08:00:00Z' },
    ];
    expect(jobsToNote(list, now).map((o) => o.id)).toEqual(['b', 'a']);
  });
});

describe('v1.14: a customer’s chat in the job’s notes', () => {
  it('the customer’s talk — the job’s notes (the AI’s note, the photo under it); once', async () => {
    const { o } = await omar();
    talk();
    says = (q) => ({ topics: [{ job: q.jobs[0].n, note: 'Клиент: стук справа спереди на кочках, сильнее на холодную. Привезёт в четверг после 18:00.', photos: ['m2'], messages: ['m1', 'm2', 'm4'] }] });
    expect(await readClientChat(C, { now: true })).toBe(2);
    // what the AI saw: the customer's job, the lines with the customer's name, the voice written down, the photo by its id
    expect(asked[0].who).toBe('Omar Khalid');
    expect(asked[0].jobs).toEqual([expect.objectContaining({ n: String(o!.number), car: 'Nissan Patrol', plate: expect.stringContaining('12345'), what: 'Noise front' })]);
    expect(asked[0].lines[0]).toMatch(/^\[m1\] .* Omar Khalid: knocking front right/);
    expect(asked[0].lines[2]).toMatch(/Garage: ok, bring it/);
    expect(asked[0].lines[3]).toMatch(/Omar Khalid: \(voice\) bring it thursday after six/);
    expect(asked[0].photos).toEqual([{ id: 'false_c_2', label: 'm2' }]);
    const notes = await db.notes.where('orderId').equals(o!.id).sortBy('createdAt');
    expect(notes.map((n) => n.kind)).toEqual(['text', 'photo']);
    expect(notes[0].text).toMatch(/четверг/);
    expect(notes[0].ai).toMatchObject({ from: 'client', msgs: ['false_c_1', 'false_c_2', 'false_c_4'] });
    expect(notes[1].replyTo).toBe(notes[0].id);
    // read again: nothing new — nothing written, the AI not asked
    expect(await readClientChat(C, { now: true })).toBe(0);
    expect(asked).toHaveLength(1);
  });

  it('only thanks and «ok» — the AI not asked, read up to there; a new question later — asked, the thanks for the context', async () => {
    await omar();
    says = () => ({ topics: [] });
    msgs[C] = [
      { id: 'true_c_1', chat: C, t: at(40), me: true, type: 'chat', text: 'Dear Omar, your Nissan Patrol is ready. Total 1 250 AED.', ack: 3 },
      { id: 'false_c_2', chat: C, t: at(30), me: false, type: 'chat', text: 'ok thanks', ack: 0 },
    ];
    expect(await readClientChat(C, { now: true })).toBe(0);
    expect(asked).toHaveLength(0);
    msgs[C].push({ id: 'false_c_3', chat: C, t: at(10), me: false, type: 'chat', text: 'can I pay by card on pickup?', ack: 0 });
    await readClientChat(C, { now: true });
    expect(asked).toHaveLength(1);
    expect(asked[0].lines).toEqual([expect.stringMatching(/^\[m1\] .* Omar Khalid: can I pay by card on pickup\?$/)]);
    expect(asked[0].earlier.at(-1)).toMatch(/ok thanks/);
  });

  it('still talking — waits; no job — the AI not asked; a stranger’s chat — not read', async () => {
    await omar(false);
    talk();
    says = () => ({ topics: [] });
    // no job of theirs to note it on
    expect(await readClientChat(C, { now: true })).toBe(0);
    expect(asked).toHaveLength(0);
    // a job now: the talk waits while it goes on
    const c = (await db.customers.toArray()).find((x) => x.name === 'Omar Khalid')!;
    await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'A', number: '12345' }, make: 'Nissan', model: 'Patrol', name: c.name, phone: c.phone, docLanguage: 'en', complaint: '', arrivedNow: true });
    msgs[C].push({ id: 'false_c_6', chat: C, t: Date.now() - 30_000, me: false, type: 'chat', text: 'and the AC is weak', ack: 0 });
    expect(Date.now() - msgs[C].at(-1)!.t).toBeLessThan(CLIENT_QUIET_MS);
    expect(await readClientChat(C)).toBe(0);
    expect(asked).toHaveLength(0);
    expect(await readClientChat(C, { now: true })).toBe(0);
    expect(asked).toHaveLength(1);
    // a number not in the base — not a customer's chat
    expect(await clientOfChat('971509998877@c.us')).toBeUndefined();
  });

  it('a company’s own group is its chat; the work group is not; off — nothing read', async () => {
    const { c, o } = await omar();
    await setCustomerGroup(c.id, { chat: GRP, name: 'Omar fleet' });
    expect((await clientOfChat(GRP))?.id).toBe(c.id);
    await saveWaAuto('work', { to: { chat: GRP, name: 'Garage team' } });
    expect(await clientOfChat(GRP)).toBeUndefined();
    await saveWaAuto('work', { to: undefined });
    msgs[GRP] = [{ id: 'false_g_1', chat: GRP, t: at(20), me: false, type: 'chat', text: 'the Patrol driver will bring it at 4 pm', ack: 0, from: { id: 'd@c.us', name: 'Driver Ali' } }];
    says = (q) => ({ topics: [{ job: q.jobs[0].n, note: 'Водитель привезёт Patrol в 16:00.', photos: [], messages: ['m1'] }] });
    expect(await readClientChat(GRP, { now: true })).toBe(1);
    expect(asked[0].lines[0]).toMatch(/Driver Ali: the Patrol driver/);
    expect((await db.notes.where('orderId').equals(o!.id).toArray()).map((n) => n.ai?.from)).toEqual(['client']);
    await saveWaAuto('chats', { notes: false });
    msgs[GRP].push({ id: 'false_g_2', chat: GRP, t: at(10), me: false, type: 'chat', text: 'he is late, 5 pm', ack: 0 });
    expect(await readClientChat(GRP, { now: true })).toBe(0);
  });

  it('the AI away — nothing written, read again from the same place; the sweep reads the customers’ chats that spoke, not the others', async () => {
    const { o } = await omar();
    talk();
    // the AI away
    expect(await readClientChat(C, { now: true })).toBe(0);
    expect(await db.notes.where('orderId').equals(o!.id).count()).toBe(0);
    says = (q) => ({ topics: [{ job: q.jobs[0].n, note: 'Стук справа спереди.', photos: [], messages: ['m1'] }] });
    // the server gives the same device its own claim again (played here as a fresh one)
    claims.clear();
    msgs['971509998877@c.us'] = [{ id: 'false_f_1', chat: '971509998877@c.us', t: at(20), me: false, type: 'chat', text: 'are we meeting tonight at the cafe', ack: 0 }];
    expect(await sweepClientChats()).toBe(1);
    expect(asked).toHaveLength(1);
    expect(asked[0].lines.join(' ')).not.toMatch(/cafe/);
    expect(await sweepClientChats()).toBe(0);
    expect(asked).toHaveLength(1);
  });
});
