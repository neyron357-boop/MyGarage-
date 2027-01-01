import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { openAt, turnAt, turnPlan, turnView, type AskTurns } from '../domain/askTurns';
import type { OrderItem, PartAsk } from '../domain/types';
import { settleTurns, stopTurns, turnGo, turnNext } from './askTurns';
import { createCustomer } from './customers';
import { addItem, updateItem } from './estimate';
import { checkIn } from './orders';
import { saveSupplier } from './parts';
import { ensureSeed } from './seed';
import { askSuppliers } from './waAsk';
import type { OutItem } from './waOutbox';
import { keepOutbox, refreshWa, setWaTransport, type WaCallInit } from './whatsapp';
import { setAiTransport } from './ai';
import { parseReply } from '../domain/supplierReply';

/*
 * v1.10 — suppliers asked in turn: the first now, each next one only when the one before had its time (silent 20 min, or
 * «not available» — at once), only for what is still missing; every part priced — nobody else asked. The garage's server
 * (its outbox: times, holds, changes, drops) is played here. Every name and number is made up.
 */

const MIN = 60_000;
// 10:00 in Dubai — the shops open
const TEN = Date.parse('2026-11-29T06:00:00.000Z');
type Face = { state: string; at: number; after?: number; heard?: number; heardFrom?: string; text: string; gate?: OutItem['gate'] };
let box: Map<string, Face>;
let calls: string[];
/** v1.10.2: the suppliers' chats (by chat id) and what the AI says of them. */
let chats: Record<string, { id: string; t: number; me: boolean; type: string; text: string; ack: number; chat: string }[]>;
let aiSays: ((body: { car: string; parts: string[]; talk: string[] }) => { parts: { n: number; state: string }[] }) | undefined;
let aiAsked: { car: string; parts: string[]; talk: string[] }[];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(TEN);
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  box = new Map();
  calls = [];
  chats = {};
  aiSays = undefined;
  aiAsked = [];
  setAiTransport(async (path, body) => {
    if (path !== 'turn' || !aiSays) throw new Error('no ai');
    aiAsked.push(body as never);
    return aiSays(body as never);
  });
  const face = (key: string) => {
    const f = box.get(key);
    return f ? { key, state: f.state, at: f.at, after: f.after, heard: f.heard, heardFrom: f.heardFrom } : { key, state: 'none' };
  };
  setWaTransport(async (path: string, init: WaCallInit) => {
    if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 0, unread: 0, later: true, turns: true };
    if (path === 'chats') return { chats: [], total: 0, unread: 0 };
    if (path === 'number') return { ok: true, chat: `${init.query!.phone}@c.us` };
    // by the number: the chat's id is WhatsApp's (a number's, or a hidden one)
    if (path === 'messages') return { messages: chats[String(init.query!.chat).split('@')[0]] ?? chats[init.query!.chat] ?? [] };
    if (path === 'outbox' && !init.body) return { items: (init.query?.keys ?? '').split(',').filter(Boolean).map(face), queued: 0, failed: 0, sent: 0 };
    if (path === 'outbox') {
      const items = (init.body as { items: OutItem[] }).items;
      // no time — sent at once; a time — waits
      for (const it of items) box.set(it.key, { state: it.after ? 'queued' : 'sent', at: Date.now(), after: it.after, text: it.parts[0].text ?? '', gate: it.gate });
      calls.push(...items.map((it) => `put ${it.key}`));
      return { items: items.map((it) => face(it.key)) };
    }
    if (path === 'outbox-update') {
      const { key, patch } = init.body as { key: string; patch: { parts?: { text: string }[]; after?: number; gate?: OutItem['gate']; hold?: boolean } };
      const f = box.get(key)!;
      if (patch.hold) {
        // held for the manager: its time and words as they were
        Object.assign(f, { state: 'held', heard: f.heard ?? Date.now() });
        calls.push(`hold ${key}`);
        return { item: face(key) };
      }
      Object.assign(f, { text: patch.parts?.[0].text ?? f.text, after: patch.after || undefined, gate: patch.gate, heard: undefined, state: patch.after ? 'queued' : 'sent', at: patch.after ? f.at : Date.now() });
      calls.push(`update ${key} ${patch.after ? 'later' : 'now'}`);
      return { item: face(key) };
    }
    if (path === 'outbox-drop') {
      const { key } = init.body as { key: string };
      box.get(key)!.state = 'dropped';
      calls.push(`drop ${key}`);
      return { item: { key, state: 'dropped' } };
    }
    throw new Error(`not played: ${path}`);
  });
  await refreshWa();
});
afterEach(() => {
  vi.useRealTimers();
  setAiTransport(undefined);
});

async function job() {
  const c = await createCustomer({ name: 'Omar', phone: '050 765 4321', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number: '56565' }, make: 'Toyota', model: 'Prado', name: c.name, phone: c.phone, docLanguage: 'en', complaint: '', arrivedNow: true });
  const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 0 });
  const disc = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE DISC', unitPriceFils: 0 });
  const a = await saveSupplier({ name: 'Desert Star Auto Parts', phone: '050 111 2233' });
  const b = await saveSupplier({ name: 'Blue Gulf Spare Parts', phone: '050 222 3344' });
  const c3 = await saveSupplier({ name: 'Sand Hill Trading', phone: '050 333 4455' });
  return { o, pads, disc, sups: [a, b, c3] };
}
const keyOf = (orderId: string, supplierId: string) => [...box.keys()].find((k) => k.startsWith(`ask:${orderId}:`) && k.endsWith(supplierId))!;
/** A supplier's answer as the reader puts it: its offers on the lines, the message kept with its request. */
async function answer(orderId: string, supplierId: string, said: Record<string, number | 'na'>, at = Date.now()) {
  const msg = `m${uid().slice(0, 6)}`;
  for (const [itemId, v] of Object.entries(said)) {
    const i = (await db.items.get(itemId))!;
    await updateItem(itemId, { offers: [...(i.offers ?? []), { id: uid(), kind: 'oem', supplierId, msg, ...(v === 'na' ? { na: true as const } : { costFils: v }) }] });
  }
  const o = (await db.orders.get(orderId))!;
  await db.orders.update(orderId, { asks: o.asks!.map((a) => (a.supplierId === supplierId ? { ...a, replies: [...(a.replies ?? []), { id: msg, at: new Date(at).toISOString(), text: 'x', lines: Object.values(said).filter((v) => v !== 'na').length }] } : a)) });
}

describe('v1.10: when the next one may be asked', () => {
  it('twenty minutes on; outside the shops’ hours — twenty minutes after they open', () => {
    expect(turnAt(TEN, 20)).toBe(TEN + 20 * MIN);
    // 20:50 in Dubai → the next morning 08:50
    const late = Date.parse('2026-11-29T16:50:00.000Z');
    expect(new Date(turnAt(late, 20)).toISOString()).toBe('2026-11-30T04:50:00.000Z');
    // 07:00 → 08:50 the same day
    expect(new Date(turnAt(Date.parse('2026-11-29T03:00:00.000Z'), 20)).toISOString()).toBe('2026-11-29T04:50:00.000Z');
    expect(new Date(openAt(Date.parse('2026-11-29T19:00:00.000Z'))).toISOString()).toBe('2026-11-30T04:30:00.000Z');
  });
  it('nothing heard and the time not up — nothing changes', () => {
    const q: AskTurns = { id: 'b', at: '', min: 20, parts: ['p'], seen: [], steps: [{ supplierId: 's1', ask: 'a1', key: 'k1', phone: '1' }, { supplierId: 's2', ask: 'a2', key: 'k2', phone: '2' }] };
    const items = new Map([['p', { id: 'p', offers: [] } as unknown as OrderItem]]);
    const asks = new Map<string, PartAsk>([['a1', { id: 'a1', supplierId: 's1', phone: '1', at: new Date(TEN).toISOString(), items: ['p'], text: '', via: 'server' }], ['a2', { id: 'a2', supplierId: 's2', phone: '2', at: new Date(TEN + 20 * MIN).toISOString(), items: ['p'], text: '', via: 'server' }]]);
    expect(turnPlan(q, { items, asks, now: TEN + 5 * MIN, faces: { k1: { state: 'sent', at: TEN }, k2: { state: 'queued', after: TEN + 20 * MIN } } })).toEqual({ kind: 'wait' });
  });
});

describe('v1.10: suppliers asked in turn', () => {
  it('the first now; the next ones 20 and 40 minutes on, held while one before them speaks', async () => {
    const { o, pads, disc, sups } = await job();
    const r = await askSuppliers(o.id, sups.map((s) => ({ supplierId: s.id })), { items: [pads, disc], sheets: [], usedFiles: [], seen: true, turns: 20 });
    expect([r.asked, r.next]).toEqual([1, TEN + 20 * MIN]);
    const [k1, k2, k3] = sups.map((s) => keyOf(o.id, s.id));
    expect([box.get(k1)!.state, box.get(k2)!.after, box.get(k3)!.after]).toEqual(['sent', TEN + 20 * MIN, TEN + 40 * MIN]);
    expect(box.get(k3)!.gate!.keys).toEqual([k1, k2]);
    const saved = (await db.orders.get(o.id))!;
    expect(saved.askTurns![0].steps.map((s) => s.supplierId)).toEqual(sups.map((s) => s.id));
    expect(saved.asks!.map((a) => Math.round(Date.parse(a.at) / 1000))).toEqual([TEN, TEN + 20 * MIN, TEN + 40 * MIN].map((t) => t / 1000));
  });
  it('the first has every part — the others are never asked', async () => {
    const { o, pads, disc, sups } = await job();
    await askSuppliers(o.id, sups.map((s) => ({ supplierId: s.id })), { items: [pads, disc], sheets: [], usedFiles: [], seen: true, turns: 20 });
    vi.setSystemTime(TEN + 6 * MIN);
    await answer(o.id, sups[0].id, { [pads.id]: 18000, [disc.id]: 25000 });
    await settleTurns(o.id);
    expect(calls.filter((c) => c.startsWith('drop'))).toHaveLength(2);
    const now = (await db.orders.get(o.id))!;
    expect(now.askTurns![0].done?.why).toBe('priced');
    expect(now.asks!.map((a) => a.supplierId)).toEqual([sups[0].id]);
  });
  it('«not available» to all of it — the next one at once; the one after it 20 minutes later', async () => {
    const { o, pads, disc, sups } = await job();
    await askSuppliers(o.id, sups.map((s) => ({ supplierId: s.id })), { items: [pads, disc], sheets: [], usedFiles: [], seen: true, turns: 20 });
    const [, k2, k3] = sups.map((s) => keyOf(o.id, s.id));
    vi.setSystemTime(TEN + 4 * MIN);
    await answer(o.id, sups[0].id, { [pads.id]: 'na', [disc.id]: 'na' });
    await settleTurns(o.id);
    expect(box.get(k2)!.state).toBe('sent');
    expect(box.get(k3)!.after).toBe(TEN + 24 * MIN);
  });
  it('a price for one part, «not available» for the other — the next one at once, asked only for the other', async () => {
    const { o, pads, disc, sups } = await job();
    await askSuppliers(o.id, sups.map((s) => ({ supplierId: s.id })), { items: [pads, disc], sheets: [], usedFiles: [], seen: true, turns: 20 });
    const k2 = keyOf(o.id, sups[1].id);
    vi.setSystemTime(TEN + 3 * MIN);
    await answer(o.id, sups[0].id, { [pads.id]: 18000, [disc.id]: 'na' });
    await settleTurns(o.id);
    // it said «na» to what is missing: the next one now, for the disc alone
    expect(box.get(k2)!.state).toBe('sent');
    expect(box.get(k2)!.text).toContain('FRONT BRAKE DISC');
    expect(box.get(k2)!.text).not.toContain('FRONT BRAKE PADS');
    expect((await db.orders.get(o.id))!.asks!.find((a) => a.supplierId === sups[1].id)!.items).toEqual([disc.id]);
  });
  it('«checking» (it wrote, nothing priced) — the next step held by the server is given another 20 minutes from that word', async () => {
    const { o, pads, sups } = await job();
    await askSuppliers(o.id, sups.slice(0, 2).map((s) => ({ supplierId: s.id })), { items: [pads], sheets: [], usedFiles: [], seen: true, turns: 20 });
    const k2 = keyOf(o.id, sups[1].id);
    vi.setSystemTime(TEN + 15 * MIN);
    // the server heard it and held the step
    box.get(k2)!.state = 'held';
    box.get(k2)!.heard = TEN + 15 * MIN;
    keepOutbox([{ key: k2, state: 'held', heard: TEN + 15 * MIN }]);
    await answer(o.id, sups[0].id, {}, TEN + 15 * MIN);
    await settleTurns(o.id);
    expect([box.get(k2)!.state, box.get(k2)!.after]).toEqual(['queued', TEN + 35 * MIN]);
  });
  it('«Следующему» — at once; «Стоп» — the rest not asked, «Отменить» puts them back', async () => {
    const { o, pads, sups } = await job();
    await askSuppliers(o.id, sups.map((s) => ({ supplierId: s.id })), { items: [pads], sheets: [], usedFiles: [], seen: true, turns: 20 });
    const [, k2, k3] = sups.map((s) => keyOf(o.id, s.id));
    const turn = (await db.orders.get(o.id))!.askTurns![0].id;
    await turnNext(o.id, turn);
    expect(box.get(k2)!.state).toBe('sent');
    const undo = await stopTurns(o.id, turn);
    expect(box.get(k3)!.state).toBe('dropped');
    expect((await db.orders.get(o.id))!.askTurns![0].done?.why).toBe('stopped');
    await undo();
    expect(box.get(k3)!.state).toBe('queued');
    expect((await db.orders.get(o.id))!.askTurns![0].done).toBeUndefined();
  });
  it('v1.157: his own words go as he wrote them; priced since — the next one gets them without that line', async () => {
    const { o, pads, disc, sups } = await job();
    const words = 'Salam\n1. FRONT BRAKE DISC — genuine only\n2. FRONT BRAKE PADS\nUrgent';
    await askSuppliers(o.id, sups.slice(0, 2).map((s) => ({ supplierId: s.id })), { items: [pads, disc], sheets: [], usedFiles: [], seen: true, turns: 20, words });
    const [k1, k2] = sups.map((s) => keyOf(o.id, s.id));
    expect(box.get(k1)!.text).toBe(words);
    // (numbered as he wrote them: an answer «1 — 350» is the disc's)
    expect((await db.orders.get(o.id))!.asks![0]).toMatchObject({ items: [disc.id, pads.id], edited: true });
    vi.setSystemTime(TEN + 3 * MIN);
    await answer(o.id, sups[0].id, { [disc.id]: 'na', [pads.id]: 18000 });
    await settleTurns(o.id);
    expect(box.get(k2)!.text).toBe('Salam\n1. FRONT BRAKE DISC — genuine only\nUrgent');
    expect((await db.orders.get(o.id))!.asks!.find((a) => a.supplierId === sups[1].id)!.items).toEqual([disc.id]);
  });
  it('v1.157: a line he took out of the words is not asked about', async () => {
    const { o, pads, disc, sups } = await job();
    await askSuppliers(o.id, [{ supplierId: sups[0].id }], { items: [pads, disc], sheets: [], usedFiles: [], seen: true, words: '1. FRONT BRAKE PADS please' });
    expect((await db.orders.get(o.id))!.asks![0].items).toEqual([pads.id]);
  });
  it('v1.164.1: one line taken out and another put in his own words — each price is its own part’s, the one out is not asked; the next shop gets his words', async () => {
    const { o, pads, disc, sups } = await job();
    const rad = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'RADIATOR', unitPriceFils: 0 });
    const words = 'Salam\n1. FRONT PADS ORIGINAL\n2. RADIATOR\nUrgent';
    const items = [pads, disc, rad];
    await askSuppliers(o.id, sups.slice(0, 2).map((s) => ({ supplierId: s.id })), { items, sheets: [], usedFiles: [], seen: true, turns: 20, words });
    const ask = (await db.orders.get(o.id))!.asks![0];
    expect(ask.items).toEqual([pads.id, rad.id]);
    const names = new Map(items.map((i) => [i.id, i.titleEn!]));
    const read = parseReply('1- 180\n2- 450', ask.items.map((id) => ({ name: names.get(id)!, qty: 1 })), { sent: ask.text });
    expect(read.lines.map((l) => [names.get(ask.items[l.index]), l.offers[0]?.unitFils])).toEqual([['FRONT BRAKE PADS', 18000], ['RADIATOR', 45000]]);
    vi.setSystemTime(TEN + 3 * MIN);
    await answer(o.id, sups[0].id, { [pads.id]: 18000, [rad.id]: 'na' });
    await settleTurns(o.id);
    const [, k2] = sups.map((s) => keyOf(o.id, s.id));
    expect(box.get(k2)!.text).toBe('Salam\n1. RADIATOR\nUrgent');
    // the disc was not asked of anyone: it goes to the same shop after
    const again = await askSuppliers(o.id, [{ supplierId: sups[0].id }], { items: [disc], sheets: [], usedFiles: [], seen: true });
    expect([again.asked, again.already]).toEqual([1, []]);
  });
  it('v1.164.1: a line that is no one part — nothing goes, the line is named', async () => {
    const { o, pads, disc, sups } = await job();
    const rad = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'RADIATOR', unitPriceFils: 0 });
    const go = askSuppliers(o.id, [{ supplierId: sups[0].id }], { items: [pads, disc, rad], sheets: [], usedFiles: [], seen: true, words: '1. that round thing\n2. RADIATOR' });
    await expect(go).rejects.toMatchObject({ code: 'ask.unclear', params: { line: '1. that round thing' } });
    expect([(await db.orders.get(o.id))!.asks ?? [], box.size]).toEqual([[], 0]);
  });
  it('one supplier picked — just sent, no queue', async () => {
    const { o, pads, sups } = await job();
    const r = await askSuppliers(o.id, [{ supplierId: sups[0].id }], { items: [pads], sheets: [], usedFiles: [], seen: true, turns: 20 });
    expect([r.asked, r.next, (await db.orders.get(o.id))!.askTurns]).toEqual([1, undefined, undefined]);
  });
  it('v1.10.1: the queue went on, and the one before gave a price late — it stops until «Продолжить»; then only what is still missing', async () => {
    const { o, pads, disc, sups } = await job();
    await askSuppliers(o.id, sups.map((s) => ({ supplierId: s.id })), { items: [pads, disc], sheets: [], usedFiles: [], seen: true, turns: 20 });
    const [, k2, k3] = sups.map((s) => keyOf(o.id, s.id));
    // the first was silent: the second asked at its time
    Object.assign(box.get(k2)!, { state: 'sent', at: TEN + 20 * MIN });
    vi.setSystemTime(TEN + 25 * MIN);
    // the server heard the first one and held the third
    Object.assign(box.get(k3)!, { state: 'held', heard: TEN + 25 * MIN });
    keepOutbox([{ key: k2, state: 'sent', at: TEN + 20 * MIN }, { key: k3, state: 'held', heard: TEN + 25 * MIN, heardFrom: '971501112233' }]);
    await answer(o.id, sups[0].id, { [pads.id]: 18000 });
    await settleTurns(o.id);
    // nothing changed: held for the manager
    expect(box.get(k3)!.state).toBe('held');
    expect(calls.filter((c) => c.startsWith('update'))).toEqual([]);
    const order = (await db.orders.get(o.id))!;
    const items = new Map((await db.items.bulkGet([pads.id, disc.id])).map((i) => [i!.id, i!]));
    const faces = Object.fromEntries([...box].map(([k, v]) => [k, { state: v.state as never, at: v.at, after: v.after, heard: v.heard }]));
    expect(turnView(order.askTurns![0], { items, faces, asks: new Map(order.asks!.map((a) => [a.id, a])) }).late?.supplierId).toBe(sups[0].id);
    // «Продолжить»: the third — at the second one's time (20 minutes from its request), for the disc alone
    await turnGo(o.id, order.askTurns![0].id);
    expect([box.get(k3)!.state, box.get(k3)!.after]).toEqual(['queued', TEN + 40 * MIN]);
    expect(box.get(k3)!.text).toContain('FRONT BRAKE DISC');
    expect(box.get(k3)!.text).not.toContain('FRONT BRAKE PADS');
  });
  it('v1.10.1: the one before says «not available» late — the queue goes on as it was (its word does not move the current one’s time)', async () => {
    const { o, pads, sups } = await job();
    await askSuppliers(o.id, sups.map((s) => ({ supplierId: s.id })), { items: [pads], sheets: [], usedFiles: [], seen: true, turns: 20 });
    const [, k2, k3] = sups.map((s) => keyOf(o.id, s.id));
    Object.assign(box.get(k2)!, { state: 'sent', at: TEN + 20 * MIN });
    vi.setSystemTime(TEN + 25 * MIN);
    Object.assign(box.get(k3)!, { state: 'held', heard: TEN + 25 * MIN });
    keepOutbox([{ key: k2, state: 'sent', at: TEN + 20 * MIN }, { key: k3, state: 'held', heard: TEN + 25 * MIN, heardFrom: '971501112233' }]);
    await answer(o.id, sups[0].id, { [pads.id]: 'na' });
    await settleTurns(o.id);
    expect([box.get(k3)!.state, box.get(k3)!.after]).toEqual(['queued', TEN + 40 * MIN]);
  });
  it('v1.10.2: «NISSAN NOT HAVE», «don’t have», «مافي» — «not available» by the rules', () => {
    const one = [{ name: 'FRONT BRAKE PADS', qty: 1 }];
    for (const text of ['NISSAN NOT HAVE', 'sorry we dont have', 'مافي']) {
      const r = parseReply(text, one);
      expect(r.lines[0]?.offers[0]?.na).toBe(true);
    }
  });
});

describe('v1.10.2: the AI reads what a supplier wrote, the queue goes by it', () => {
  // an hour after the other tests' times: the app's clock never goes back (`nowIso`)
  const T = TEN + 60 * MIN;
  /** A queue of three on a job; the first one asked; then it writes (the server holds the second). */
  async function wrote(text: string) {
    vi.setSystemTime(T);
    const { o, pads, sups } = await job();
    await askSuppliers(o.id, sups.map((s) => ({ supplierId: s.id })), { items: [pads], sheets: [], usedFiles: [], seen: true, turns: 20 });
    const [k1, k2] = sups.map((s) => keyOf(o.id, s.id));
    vi.setSystemTime(T + 6 * MIN);
    const chat = '971501112233@c.us';
    chats['971501112233'] = [
      { id: 'm1', chat, t: T + 1000, me: true, type: 'chat', text: box.get(k1)!.text, ack: 3 },
      { id: 'm2', chat, t: T + 6 * MIN, me: false, type: 'chat', text, ack: 0 },
    ];
    Object.assign(box.get(k2)!, { state: 'held', heard: T + 6 * MIN, heardFrom: '971501112233' });
    keepOutbox([{ key: k2, state: 'held', heard: T + 6 * MIN, heardFrom: '971501112233' }]);
    await settleTurns(o.id);
    return { o, pads, sups, k2, k3: keyOf(o.id, sups[2].id) };
  }
  it('«this model we keep no more» — the AI says «no»: the next one at once; its word kept on the request', async () => {
    aiSays = () => ({ parts: [{ n: 1, state: 'no' }] });
    const { o, pads, sups, k2, k3 } = await wrote('this model we keep no more bro');
    expect(box.get(k2)!.state).toBe('sent');
    expect(box.get(k3)!.after).toBe(T + 26 * MIN);
    expect(aiAsked[0].talk).toEqual([expect.stringMatching(/^G: /), 'S: this model we keep no more bro']);
    expect(aiAsked[0].parts).toEqual(['FRONT BRAKE PADS']);
    const ask = (await db.orders.get(o.id))!.asks!.find((a) => a.supplierId === sups[0].id)!;
    expect(ask.heard?.parts[pads.id]).toBe('no');
    // asked once: the same last message is not asked again
    await settleTurns(o.id);
    expect(aiAsked).toHaveLength(1);
  });
  it('«let me check, I will tell you» — «checking»: the next one 20 minutes from that word', async () => {
    aiSays = () => ({ parts: [{ n: 1, state: 'checking' }] });
    const { k2 } = await wrote('let me check, I will tell you');
    expect([box.get(k2)!.state, box.get(k2)!.after]).toEqual(['queued', T + 26 * MIN]);
  });
  it('«yes available» — «has»: nobody else is asked', async () => {
    aiSays = () => ({ parts: [{ n: 1, state: 'has' }] });
    const { o, k2, k3 } = await wrote('yes available brother');
    expect([box.get(k2)!.state, box.get(k3)!.state]).toEqual(['dropped', 'dropped']);
    expect((await db.orders.get(o.id))!.askTurns![0].done?.why).toBe('priced');
  });
  it('«hello» — «none»: its time stays as it was', async () => {
    aiSays = () => ({ parts: [{ n: 1, state: 'none' }] });
    const { k2 } = await wrote('hello');
    expect([box.get(k2)!.state, box.get(k2)!.after]).toEqual(['queued', T + 20 * MIN]);
  });
  it('no AI (no key, no server) — the rules: a word it wrote is its time again', async () => {
    const { k2 } = await wrote('this model we keep no more bro');
    expect([box.get(k2)!.state, box.get(k2)!.after]).toEqual(['queued', T + 26 * MIN]);
  });
});
