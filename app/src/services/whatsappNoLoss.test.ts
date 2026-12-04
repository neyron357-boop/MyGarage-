import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { todayTasks } from '../domain/today';
import { setAiTransport } from './ai';
import { setClaimTransport } from './claim';
import { createCustomer } from './customers';
import { readWaiting, replyNeededAgain, replyNotNeeded, WAIT_MS } from './customerWaiting';
import { addItem } from './estimate';
import { dismissMechanicOffer, mechanicOffersOf, takeMechanicOffer, undoMechanicOffer } from './mechanicFound';
import { checkIn } from './orders';
import { draftReply } from './replyDraft';
import { ensureSeed } from './seed';
import { setTrustTransport } from './aiTrust';
import { saveWaAuto } from './waAuto';
import { loadChats, refreshWa, setWaTransport, type WaCallInit } from './whatsapp';
import { readWorkGroup } from './workNotes';

/*
 * v1.49 (AI audit, package 2 «WhatsApp без потерь»): what the mechanics said becomes a proposal on the job (Н9, Н10); a customer's
 * question nobody answered is a thing of «Сегодня» (Н11); a reply drafted from the job's facts, never money. WhatsApp and the AI are
 * played here; every name, number and message is made up.
 */

const G = '120363000000000002@g.us';
const C = '971507654321@c.us';
type Msg = { id: string; chat: string; t: number; me: boolean; type: string; text: string; ack: number; from?: { id: string; name?: string }; file?: { sec?: number; here: boolean } };
let group: Msg[];
let theirs: Msg[];
let chats: unknown[];
let ai: Record<string, (body: never) => unknown>;
let asked: { path: string; body: Record<string, unknown> }[];
const at = (minAgo: number) => Date.now() - minAgo * 60_000;

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  group = [];
  theirs = [];
  chats = [];
  ai = {};
  asked = [];
  setTrustTransport(async () => undefined);
  setWaTransport(
    async (path: string, init: WaCallInit) => {
      if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: chats.length, unread: 0 };
      if (path === 'chats') return { chats, total: chats.length, unread: 0 };
      if (path === 'messages') return { messages: init.query!.chat === G ? group : init.query!.chat === C ? theirs : [] };
      throw new Error(`not played: ${path}`);
    },
    () => '',
  );
  setAiTransport(async (path, body) => {
    asked.push({ path, body: body as Record<string, unknown> });
    const f = ai[path];
    if (!f) throw new Error(`no ai: ${path}`);
    return f(body as never);
  });
  const claims = new Set<string>();
  setClaimTransport(async (key) => (claims.has(key) ? false : (claims.add(key), true)));
  await refreshWa();
  await loadChats(true);
  await saveWaAuto('work', { to: { chat: G, name: 'Garage team' } });
});
afterEach(() => {
  setAiTransport(undefined);
  setClaimTransport(undefined);
  setTrustTransport(undefined);
});

async function job() {
  const c = await createCustomer({ name: 'Omar Testov', phone: '050 765 4321', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'W', number: '79079' }, make: 'Toyota', model: 'Hiace', name: c.name, phone: c.phone, docLanguage: 'en', complaint: 'Brakes noise', arrivedNow: true });
  const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', qty: 1, unitPriceFils: 18000 });
  await db.items.update(pads.id, { approvalState: 'approved' });
  return { c, o, pads };
}

describe('the mechanics’ words — a proposal on the job (Н9, Н10)', () => {
  it('found and finished, put by one tap; «Отменить» takes it back; × — not needed', async () => {
    const { o, pads } = await job();
    group = [{ id: 'false_g_1', chat: G, t: at(20), me: false, type: 'chat', text: 'hiace pads changed, water pump leaking', ack: 0, from: { id: 'a@c.us', name: 'Ali' } }];
    ai.group = (q: { jobs: { n: string; items: string[] }[] }) => {
      const j = q.jobs[0];
      return { topics: [{ job: j.n, note: 'Али: колодки поменяли, помпа течёт.', photos: [], messages: ['m1'], found: [{ name: 'WATER PUMP', kind: 'part' }, { name: 'FRONT BRAKE PADS', kind: 'part' }], done: [j.items.indexOf('FRONT BRAKE PADS') + 1] }] };
    };
    await readWorkGroup({ now: true });
    // the AI saw the job's lines
    expect((asked.find((a) => a.path === 'group')!.body.jobs as { items: string[] }[])[0].items).toContain('FRONT BRAKE PADS');
    const offers = await mechanicOffersOf(o.id);
    // a line already on the job is not proposed again
    expect(offers).toHaveLength(1);
    expect(offers[0].found).toEqual([{ name: 'WATER PUMP', kind: 'part' }]);
    expect(offers[0].done.map((i) => i.id)).toEqual([pads.id]);

    const r = await takeMechanicOffer(o.id, offers[0]);
    const items = await db.items.where('orderId').equals(o.id).toArray();
    expect(items.find((i) => i.id === r.added[0])).toMatchObject({ titleEn: 'WATER PUMP', approvalState: 'draft', kind: 'part' });
    expect((await db.items.get(pads.id))!.done).toBe(true);
    expect(await mechanicOffersOf(o.id)).toEqual([]);

    await undoMechanicOffer(r);
    expect((await db.items.get(pads.id))!.done).toBe(false);
    expect((await db.items.where('orderId').equals(o.id).toArray()).some((i) => i.titleEn === 'WATER PUMP')).toBe(false);
    expect(await mechanicOffersOf(o.id)).toHaveLength(1);

    await dismissMechanicOffer(offers[0].noteId);
    expect(await mechanicOffersOf(o.id)).toEqual([]);
  });
});

describe('a customer who waits for an answer (Н11)', () => {
  const chat = (last: { t: number; text: string; type?: string; me?: boolean; id?: string }) => ({ id: C, name: 'Omar', group: false, phone: '971507654321', unread: 1, t: last.t, archived: false, pinned: false, muted: false, self: false, last: { id: last.id ?? 'false_c_9', t: last.t, me: !!last.me, type: last.type ?? 'chat', text: last.text, ack: 0 } });

  it('their question, fifteen minutes on — a thing of «Сегодня» on their job; «ok», too soon, answered, «Не нужно» — not', async () => {
    const { c, o } = await job();
    chats = [chat({ t: at(20), text: 'when will my car be ready?' })];
    await refreshWa();
    await loadChats(true);
    const w = await readWaiting();
    expect(w).toEqual([expect.objectContaining({ chat: C, customerId: c.id, orderId: o.id, who: 'Omar Testov', text: 'when will my car be ready?' })]);
    const tasks = todayTasks({ open: [], past: [], vehicles: new Map(), warnHours: 2, alertHours: 24, waiting: w });
    expect(tasks).toEqual([expect.objectContaining({ kind: 'reply', chat: C, late: false, orderId: o.id })]);
    // an hour — late
    expect(todayTasks({ open: [], past: [], vehicles: new Map(), warnHours: 2, alertHours: 24, waiting: [{ ...w[0], at: new Date(at(70)).toISOString() }] })[0].late).toBe(true);

    for (const last of [{ t: at(20), text: 'ok thanks' }, { t: Date.now() - WAIT_MS / 2, text: 'when will my car be ready?' }, { t: at(20), text: 'it will be ready at 5', me: true }]) {
      chats = [chat(last)];
      await refreshWa();
      await loadChats(true);
      expect(await readWaiting()).toEqual([]);
    }
    chats = [chat({ t: at(20), text: 'when will my car be ready?' })];
    await refreshWa();
    await loadChats(true);
    await replyNotNeeded(C, 'false_c_9');
    expect(await readWaiting()).toEqual([]);
    await replyNeededAgain(C, 'false_c_9');
    expect(await readWaiting()).toHaveLength(1);
  });

  it('a chat that is not a customer’s waits for nobody here', async () => {
    chats = [{ ...chat({ t: at(20), text: 'when will my car be ready?' }), id: '971509999999@c.us', phone: '971509999999' }];
    await refreshWa();
    await loadChats(true);
    expect(await readWaiting()).toEqual([]);
  });
});

describe('a reply drafted for the customer (Н11)', () => {
  it('from the job’s facts and the talk, never money; a draft that names an amount is dropped', async () => {
    const { o } = await job();
    await db.orders.update(o.id, { promisedReadyAt: new Date(Date.now() + 3 * 3600_000).toISOString() });
    theirs = [
      { id: 'true_c_1', chat: C, t: at(60), me: true, type: 'chat', text: 'Your Hiace is with us', ack: 3 },
      { id: 'false_c_2', chat: C, t: at(20), me: false, type: 'chat', text: 'when will my car be ready? how much?', ack: 0 },
    ];
    ai.draft = () => ({ text: 'Hello Omar, your Hiace will be ready today; the details will be sent.', lang: 'en' });
    expect(await draftReply(C)).toBe('Hello Omar, your Hiace will be ready today; the details will be sent.');
    const q = asked.find((a) => a.path === 'draft')!.body as { facts: string[]; talk: string[]; name: string };
    expect(q.talk).toEqual(['G: Your Hiace is with us', 'C: when will my car be ready? how much?']);
    expect(q.facts.join('\n')).toMatch(/Job №\d+: Toyota Hiace/);
    expect(q.facts.join('\n')).toMatch(/Promised ready:/);
    expect(q.facts.join('\n')).toMatch(/FRONT BRAKE PADS \(agreed\)/);
    // the job's money never goes to the draft
    expect(q.facts.join('\n')).not.toMatch(/180|AED/);
    ai.draft = () => ({ text: 'Hello Omar, it is 180 AED.', lang: 'en' });
    expect(await draftReply(C)).toBeUndefined();
  });
});
