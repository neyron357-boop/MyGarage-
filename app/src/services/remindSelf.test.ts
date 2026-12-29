import 'fake-indexeddb/auto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { dubaiDate, forgetLastNow } from '../domain/dates';
import type { Customer } from '../domain/types';
import type { SelfOp } from '../domain/waSelf';
import { setClaimTransport } from './claim';
import { loadDay } from './day';
import { makePlan } from './notify';
import { deleteJob, updateOrder } from './orders';
import { checkWaiting, leftToApp, remindNow, waitingReminds, writtenByHand } from './remindSelf';
import { markServiceTold } from './regularService';
import { ensureSeed } from './seed';
import { getSettings, saveSettings } from './settings';
import { SyncError } from './sync/api';
import { tasksFor } from './today';
import { keepSentToday, markCustomerDone, todayItems, todayMessageOf, writeAllToday } from './todayBatch';
import { saveWaAuto, setClients, setCustomerGroup, setSelfMode, setSelfRule, startWaAuto } from './waAuto';
import { resetWaAsks, waAsks } from './waConfirm';
import { dropOutbox, type OutItem } from './waOutbox';
import { doTodos, resetSelf, triedReminds, untryRemind } from './waSelf';
import { heldMarks, resetMarks, settleMarks } from './waSentMarks';
import { peopleOf, storiesOf } from './zam';
import { keepOutbox, loadChats, refreshWa, setWaTransport, type WaCallInit } from './whatsapp';

/*
 * v1.124: the customers' reminders put on «Авто». The garage's server is played: its queue (server/src/waOutbox.mjs) and its claims.
 * Nothing reaches WhatsApp; every name, number and car is made up.
 */
const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } });

const H = 3_600_000;
const D = 24 * H;
/** A Wednesday, 13:00 in Dubai. */
const NOON = Date.parse('2027-03-10T09:00:00.000Z');
const iso = (ms: number) => new Date(ms).toISOString();
const at = (ms: number) => vi.setSystemTime(ms);

type Kept = OutItem & { state: string; at: number };
let queue: Kept[] = [];
let sent: Kept[] = [];
let away = false;
let chats: object[] = [];
const refreshChats = () => loadChats(true);
/** The garage's server before v1.124. */
let old = false;
let linked = true;
/** The server takes what it is given, its answer does not come back. */
let lost = false;
/** Whose each piece of work is, on the server; this device is «me». */
let claims = new Map<string, string>();
let claimsOff = false;

async function played(path: string, init: WaCallInit) {
  if (away) throw new SyncError(0, 'offline');
  if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked, later: true, ...(old ? {} : { until: true }), qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
  if (path === 'chats') return { chats, total: chats.length, unread: 0 };
  const face = (x: Kept) => ({ key: x.key, state: x.state, at: x.at, after: x.after, title: x.title });
  const find = (key: string) => [...queue, ...sent].find((x) => x.key === key);
  if (path === 'outbox' && init.method === 'POST') {
    const said = {
      items: (init.body as { items: OutItem[] }).items.map((x) => {
        for (const k of ['self', 'today', 'note']) expect(x).not.toHaveProperty(k);
        // never later than the customers' hours of that very day
        if (x.key.startsWith('remind:')) expect(dubaiDate(new Date(x.until! - 1))).toBe(dubaiDate());
        const had = find(x.key);
        if (had && had.state !== 'failed') return face(had);
        const it: Kept = { ...x, state: 'queued', at: Date.now() };
        queue.push(it);
        return face(it);
      }),
    };
    if (lost) throw new SyncError(0, 'the answer did not come');
    return said;
  }
  if (path === 'outbox') {
    const keys = (init.query?.keys ?? '').split(',').filter(Boolean);
    return { items: keys.length ? keys.map((k) => (find(k) ? face(find(k)!) : { key: k, state: 'none' })) : [...queue, ...sent].map(face) };
  }
  if (path === 'outbox-drop') {
    const { key } = init.body as { key: string };
    if (!queue.some((x) => x.key === key)) throw new SyncError(404, 'no such item');
    queue = queue.filter((x) => x.key !== key);
    return { item: { key, state: 'dropped' } };
  }
  throw new Error(`not played: ${path}`);
}
const deliver = async () => {
  const now = queue.splice(0).map((x) => ({ ...x, state: 'sent', at: Date.now() }));
  sent.push(...now);
  await settleMarks(now.map((x) => ({ key: x.key, state: 'sent' as const })));
};
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean, ms = 4000) => {
  const end = performance.now() + ms;
  while (!ok()) {
    if (performance.now() > end) throw new Error(`not in time: ${queue.map((x) => x.key)}`);
    await pause(15);
  }
};
const words = (x: OutItem) => x.parts.map((p) => p.text ?? '').join('\n');

/** Put on «Авто» so many days ago. */
async function self(op: SelfOp, days = 20, now = NOON) {
  at(now - days * D);
  await setSelfMode(op, 'self');
  at(now);
}
let n = 700;
async function customer(c: Partial<Customer> = {}): Promise<Customer> {
  const x = { id: uid(), name: 'Sara', phone: '+971500001122', docLanguage: 'en', preferredChannel: 'whatsapp', type: 'individual', createdAt: iso(NOON - 400 * D), ...c } as Customer;
  await db.customers.add(x);
  return x;
}
async function car(customerId: string, extra: object = {}) {
  const id = uid();
  await db.vehicles.add({ id, customerId, plate: { emirate: 'DXB', code: 'W', number: String(++n) }, plateSearch: `W${n}`, make: 'Kia', model: 'Sportage', createdAt: iso(NOON - 400 * D), ...extra } as never);
  return id;
}
async function gone(customerId: string, vehicleId: string, days: number, extra: object = {}, lines: string[] = []) {
  const id = uid();
  const t = iso(NOON - days * D);
  await db.orders.add({ id, number: ++n, customerId, vehicleId, stage: 'closed', outcome: 'completed', arrivedAt: t, createdAt: t, closedAt: t, updatedAt: t, ...extra } as never);
  await db.items.bulkAdd(lines.map((titleEn, k) => ({ id: uid(), orderId: id, kind: 'part', block: 'A', titleEn, qty: 1, unitPriceFils: 10000, vatRateBp: 500, approvalState: 'approved', createdAt: t, position: k })) as never);
  return id;
}
async function booked(customerId: string, vehicleId: string, bookedFor: string, made = NOON - 2 * D) {
  const id = uid();
  await db.orders.add({ id, number: ++n, customerId, vehicleId, stage: 'booked', outcome: 'in_progress', bookedFor, complaint: '', docLanguage: 'en', stageChangedAt: iso(made), createdAt: iso(made), updatedAt: iso(made) } as never);
  return id;
}
/** What «Зам» has to say of these kinds now. */
async function inZam(kind: string) {
  const day = await loadDay(iso(Date.now()));
  return storiesOf(day, await peopleOf(day), iso(Date.now())).tasks.filter((x) => x.kind === kind);
}

vi.useFakeTimers({ toFake: ['Date'], now: NOON });
afterAll(() => vi.useRealTimers());
beforeEach(async () => {
  await pause(60);
  forgetLastNow();
  at(NOON);
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  await saveSettings({ ...(await getSettings()), name: 'Test Garage' });
  queue = [];
  sent = [];
  away = false;
  chats = [];
  old = false;
  linked = true;
  lost = false;
  claims = new Map();
  claimsOff = false;
  setClaimTransport(async (key) => {
    if (claimsOff) throw new Error('no server');
    if (!claims.has(key)) claims.set(key, 'me');
    return claims.get(key) === 'me';
  }, (key) => void (claims.get(key) === 'me' && claims.delete(key)));
  resetWaAsks();
  resetMarks();
  resetSelf();
  for (const x of triedReminds()) untryRemind(x.key);
  setWaTransport(played);
  await refreshWa();
  startWaAuto();
});

describe('the customers’ reminders by themselves (v1.124)', () => {
  it('«Как машина?» three days after: a quarter of an hour on the server, gone — told on the job and in the messages, once', async () => {
    const c = await customer();
    const id = await gone(c.id, await car(c.id), 3.05);
    // nothing until it is picked — it waits in «Зам»
    expect(await remindNow()).toBe(0);
    expect(await inZam('followUp')).toHaveLength(1);
    await self('remind.follow');
    expect(await inZam('followUp')).toHaveLength(0);
    expect(await remindNow()).toBe(1);
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ key: `remind:follow:${c.id}:${id}`, phone: '971500001122', after: NOON + 15 * 60_000 });
    expect(words(queue[0])).toContain('Test Garage');
    expect(queue[0].title).toBe('⚡ Sara · Kia Sportage');
    expect((await db.orders.get(id))!.followedUpAt).toBeUndefined();
    expect(await remindNow()).toBe(0);
    await deliver();
    expect((await db.orders.get(id))!.followedUpAt).toBeTruthy();
    expect((await db.messages.toArray()).map((m) => [m.template, m.customerId])).toEqual([['followUp', c.id]]);
    at(NOON + D);
    expect(await remindNow()).toBe(0);
    expect([queue.length, sent.length, waAsks().length]).toEqual([0, 1, 0]);
  });

  it('what was due before it was picked stays in «Зам»; the settings say how many', async () => {
    const c = await customer();
    await gone(c.id, await car(c.id), 5);
    await self('remind.follow', 1);
    expect(await remindNow()).toBe(0);
    expect(await inZam('followUp')).toHaveLength(1);
    expect(await waitingReminds()).toEqual({ 'remind.follow': 1 });
  });

  it('not at any hour: the customers’ own hours, the wait inside them', async () => {
    const c = await customer();
    await gone(c.id, await car(c.id), 3.6);
    await self('remind.follow');
    for (const h of [21, 23, 7, 9]) {
      at(Date.parse('2027-03-10T00:00:00+04:00') + h * H);
      expect(await remindNow()).toBe(0);
    }
    at(Date.parse('2027-03-10T19:50:00+04:00'));
    expect(await remindNow()).toBe(0);
    at(Date.parse('2027-03-10T19:40:00+04:00'));
    expect(await remindNow()).toBe(1);
  });

  it('one a day to a customer, no more than so many a day in all, three at a look', async () => {
    const c = await customer();
    await gone(c.id, await car(c.id), 3.1);
    await gone(c.id, await car(c.id), 3.2);
    await self('remind.follow');
    expect(await remindNow()).toBe(1);
    expect(await remindNow()).toBe(0);
    // the next day — still not the same question to the same person
    await deliver();
    at(NOON + 0.5 * D + 20 * H);
    expect(await remindNow()).toBe(0);
    at(NOON);
    for (let i = 0; i < 9; i++) {
      const x = await customer({ name: `C${i}`, phone: `+97150000200${i}` });
      await gone(x.id, await car(x.id), 3.1);
    }
    await saveWaAuto('self', { clients: { from: 600, to: 1200, max: 5 } });
    expect(await remindNow()).toBe(3);
    expect(await remindNow()).toBe(1);
    expect(await remindNow()).toBe(0);
  });

  it('taken off the queue by hand: not again by itself — it is in «Зам»', async () => {
    const c = await customer();
    await gone(c.id, await car(c.id), 3.1);
    await self('remind.follow');
    await remindNow();
    const { key } = queue[0];
    queue = [];
    await settleMarks([{ key, state: 'dropped' }], true);
    expect(await remindNow()).toBe(0);
    expect(queue).toHaveLength(0);
    expect(await inZam('followUp')).toHaveLength(1);
  });

  it('no such number in WhatsApp, or its time over (the garage’s computer off): the person’s again, not tried again', async () => {
    const c = await customer();
    await gone(c.id, await car(c.id), 3.1);
    await self('remind.follow');
    await remindNow();
    const it1 = queue[0];
    it1.state = 'failed';
    await settleMarks([{ key: it1.key, state: 'failed', error: 'not on WhatsApp' }]);
    // …in «Зам» — not a second time in «Проверить и отправить»
    expect(waAsks()).toHaveLength(0);
    expect(heldMarks()).toHaveLength(0);
    expect(await inZam('followUp')).toHaveLength(1);
    expect(await remindNow()).toBe(0);
  });

  it('two devices: the first that asks has it; no server to ask — nobody', async () => {
    const c = await customer();
    const id = await gone(c.id, await car(c.id), 3.1);
    await self('remind.follow');
    claims.set(`remind:follow:${c.id}:${id}`, 'pc');
    expect(await remindNow()).toBe(0);
    claims.clear();
    claims.set(`remind:day:${c.id}:${dubaiDate()}`, 'pc');
    expect(await remindNow()).toBe(0);
    claims.clear();
    claimsOff = true;
    expect(await remindNow()).toBe(0);
    expect(triedReminds()).toEqual([]);
    claimsOff = false;
    expect(await remindNow()).toBe(1);
  });

  it('no connection as it is handed over — the next look says it', async () => {
    const c = await customer();
    await gone(c.id, await car(c.id), 3.1);
    await self('remind.follow');
    away = true;
    await remindNow().catch(() => undefined);
    expect([queue.length, waAsks().length, heldMarks().length]).toEqual([0, 0, 0]);
    away = false;
    expect(await remindNow()).toBe(1);
  });

  it('written by hand while it waits — it does not go too; another device’s as well', async () => {
    const c = await customer();
    const id = await gone(c.id, await car(c.id), 3.1);
    await self('remind.follow');
    await remindNow();
    const task = { kind: 'followUp' as const, orderId: id, vehicleId: '', customerId: c.id };
    await markCustomerDone(task);
    await until(() => queue.length === 0);
    expect(heldMarks()).toHaveLength(0);
    // the other device's: only on the server
    queue.push({ key: `remind:follow:${c.id}:${id}`, title: '⚡ Sara', phone: '971500001122', parts: [{ text: 'x' }], state: 'queued', at: Date.now(), after: Date.now() + H });
    await markCustomerDone(task);
    await until(() => queue.length === 0);
  });

  it('«Написать всем» made a card of it: the app does not write it too — not here, not from another device', async () => {
    const c = await customer();
    const id = await gone(c.id, await car(c.id), 3.1);
    const day = async () => { const d = await loadDay(iso(Date.now())); return [d, tasksFor(d.bundles, d.past, iso(Date.now()), [], undefined, [], []).filter((x) => x.kind === 'followUp')] as const; };
    // not on «Авто» — nothing is asked of the server for it
    const [d0, t0] = await day();
    writtenByHand(d0, t0);
    await pause(30);
    expect([claims.size, triedReminds().length]).toEqual([0, 0]);
    await self('remind.follow');
    // on its way — off it
    expect(await remindNow()).toBe(1);
    const [d1, t1] = await day();
    writtenByHand(d1, t1);
    await writeAllToday(t1.map((x) => todayMessageOf(d1, x)!), '2027-03-10');
    await until(() => queue.length === 0);
    expect(waAsks()).toHaveLength(1);
    expect(await remindNow()).toBe(0);
    // (this one, this customer today, and this thing for a week)
    for (const k of [`remind:day:${c.id}:2027-03-10`, `remind:follow:${c.id}:${id}`, `remind:week:remind.follow:${c.id}:2027-03-10`, `remind:week:remind.follow:${c.id}:2027-03-16`]) expect(claims.has(k)).toBe(true);
    // the card lies there till the next day: still one message, not two
    for (const x of triedReminds()) untryRemind(x.key);
    at(NOON + 0.9 * D);
    expect(await remindNow()).toBe(0);
  });

  it('paused — off the queue and back in «Зам»; on again — that stays the person’s, what comes due after goes', async () => {
    const c = await customer();
    await gone(c.id, await car(c.id), 3.1);
    await self('remind.follow');
    await remindNow();
    await saveWaAuto('self', { paused: true });
    await until(() => queue.length === 0);
    await until(() => triedReminds().length === 0);
    expect(waAsks()).toHaveLength(0);
    expect(await inZam('followUp')).toHaveLength(1);
    expect(await remindNow()).toBe(0);
    await saveWaAuto('self', { paused: false });
    expect(await remindNow()).toBe(0);
    expect(await inZam('followUp')).toHaveLength(1);
    const x = await customer({ phone: '+971500001133' });
    await gone(x.id, await car(x.id), 2.98);
    at(NOON + H);
    expect(await remindNow()).toBe(1);
    expect(queue[0].phone).toBe('971500001133');
  });

  it('the car is back in the garage: «Как машина?» is not asked, one on its way is stopped', async () => {
    const c = await customer();
    const v = await car(c.id);
    await gone(c.id, v, 3.1);
    await self('remind.follow');
    await remindNow();
    expect(queue).toHaveLength(1);
    await booked(c.id, v, iso(NOON + 5 * D), NOON);
    await until(() => queue.length === 0);
    expect(await remindNow()).toBe(0);
  });

  it('a company is not asked «Как машина?» unless picked; a Telegram customer, a quiet job, a copy — never', async () => {
    await self('remind.follow');
    const firm = await customer({ type: 'company', companyName: 'Test Movers LLC', phone: '+971500003344' });
    await gone(firm.id, await car(firm.id), 3.1);
    const tg = await customer({ preferredChannel: 'telegram', phone: '+971500003355' });
    await gone(tg.id, await car(tg.id), 3.1);
    const c = await customer();
    await gone(c.id, await car(c.id), 3.1, { notifyOff: true });
    await gone(c.id, await car(c.id), 3.1, { copyOf: { id: 'x', number: 1 } });
    expect(await remindNow()).toBe(0);
    await setSelfRule('remind.follow', { company: true });
    // (those already waiting are the person's, whoever they are)
    expect(await remindNow()).toBe(0);
    await gone(firm.id, await car(firm.id), 2.98);
    at(NOON + H);
    expect(await remindNow()).toBe(1);
    expect(queue[0].phone).toBe('971500003344');
    // switched off while it waits — it does not go
    await setSelfRule('remind.follow', { company: false });
    await until(() => queue.length === 0);
  });
});

describe('what changes while one waits (v1.124)', () => {
  /** «Как машина?» of a car, waiting on the server — this device's, or (its marks taken off here) another's. */
  async function waiting(theirs = false) {
    const c = await customer();
    const v = await car(c.id);
    const id = await gone(c.id, v, 3.1);
    await self('remind.follow');
    expect(await remindNow()).toBe(1);
    if (theirs) (resetMarks(), untryRemind(queue[0].key));
    return { c, v, id };
  }
  const off = () => until(() => queue.length === 0);

  for (const theirs of [false, true]) {
    const who = theirs ? 'another device’s' : 'this device’s';
    it(`${who}: the job told to keep quiet, opened again, the customer archived — it does not go`, async () => {
      const a = await waiting(theirs);
      await db.orders.update(a.id, { notifyOff: true });
      await off();
      const b = await waiting(theirs);
      await db.orders.update(b.id, { stage: 'in_progress' });
      await off();
      const c = await waiting(theirs);
      await db.customers.update(c.c.id, { archivedAt: iso(NOON) });
      await off();
    });
    it(`${who}: another number — off the old one, made anew to the new`, async () => {
      const { c } = await waiting(theirs);
      await db.customers.update(c.id, { phone: '+971500009911' });
      await off();
      expect(await remindNow()).toBe(1);
      expect(queue[0].phone).toBe('971500009911');
    });
    it(`${who}: the hours customers are written to made shorter, all of it paused — it does not go`, async () => {
      await waiting(theirs);
      await saveWaAuto('self', { clients: { from: 600, to: 13 * 60 + 5, max: 10 } });
      await off();
    });
    it(`${who}: what has nothing to do with it leaves it be`, async () => {
      const { c, id } = await waiting(theirs);
      await db.orders.update(id, { complaint: 'Noise', updatedAt: iso(NOON) });
      await db.customers.update(c.id, { archivedAt: undefined, notes: 'Comes on Fridays' });
      const x = await customer({ phone: '+971500007788' });
      await booked(x.id, await car(x.id), iso(NOON + 5 * D));
      await checkWaiting();
      await pause(1700);
      expect(queue).toHaveLength(1);
    });
  }

  it('changed with no connection: taken off as it comes back', async () => {
    const { c } = await waiting(true);
    away = true;
    await db.customers.update(c.id, { archivedAt: iso(NOON) });
    await pause(1700);
    expect(queue).toHaveLength(1);
    away = false;
    await doTodos();
    expect(queue).toHaveLength(0);
  });

  it('the customer wrote meanwhile: «the noise is back» is not answered with «how is the car?»', async () => {
    const { c } = await waiting();
    chats = [{ id: '55500000000009@lid', name: 'Sara', group: false, phone: '971500001122', unread: 1, t: NOON, archived: false, pinned: false, muted: false, self: false, last: { id: 'm1', t: NOON - 60_000, me: false, type: 'chat', text: 'The noise is back, what should I do?' } }];
    await refreshChats();
    await checkWaiting();
    expect(queue).toHaveLength(0);
    expect(await remindNow()).toBe(0);
    chats = [{ ...chats[0], last: { id: 'm2', t: NOON - 30_000, me: true, type: 'chat', text: 'Come tomorrow' } }];
    await refreshChats();
    expect(await remindNow()).toBe(1);
    expect(c.id).toBeTruthy();
  });

  it('the phone that handed it over is closed: another device writes down that it went — once', async () => {
    const { c, id } = await waiting(true);
    const it1 = queue.splice(0)[0];
    sent.push({ ...it1, state: 'sent', at: Date.now() });
    at(NOON + 5 * 60_000);
    await remindNow();
    expect((await db.orders.get(id))!.followedUpAt).toBeUndefined();
    at(NOON + 40 * 60_000);
    expect(await remindNow()).toBe(0);
    expect((await db.orders.get(id))!.followedUpAt).toBeTruthy();
    expect(await db.messages.where('customerId').equals(c.id).count()).toBe(1);
    // the phone opened again says it too
    await keepSentToday([{ ...it1, self: 'remind.follow', today: { kind: 'followUp', orderId: id, vehicleId: (await db.orders.get(id))!.vehicleId, customerId: c.id, template: 'followUp', lang: 'en' } }]);
    expect(await db.messages.where('customerId').equals(c.id).count()).toBe(1);
  });

  it('a job typed in after the fact, a car with no name, a garage with none: the person’s', async () => {
    await self('remind.follow');
    const c = await customer();
    await gone(c.id, await car(c.id), 3.1, { backdated: true });
    const x = await customer({ phone: '+971500001144' });
    await gone(x.id, await car(x.id, { make: '', model: '' }), 3.1);
    expect(await remindNow()).toBe(0);
    expect(await inZam('followUp')).toHaveLength(2);
    const y = await customer({ phone: '+971500001155' });
    await gone(y.id, await car(y.id, { plate: { emirate: 'DXB', code: '', number: '' } }), 3.1);
    await saveSettings({ ...(await getSettings()), name: '' });
    expect(await remindNow()).toBe(0);
    await saveSettings({ ...(await getSettings()), name: 'Test Garage' });
    expect(await remindNow()).toBe(1);
    expect(words(queue[0])).not.toMatch(/\(\)|  /);
  });

  it('the car sold: its Mulkiya is not the old owner’s; a company’s other group — not to the one before', async () => {
    await self('remind.mulkiya', 3);
    const c = await customer();
    const v = await car(c.id, { regExpires: '2027-03-23' });
    await gone(c.id, v, 60);
    await db.vehicles.update(v, { customerId: (await customer({ name: 'Omar', phone: '+971500005566' })).id });
    expect(await remindNow()).toBe(0);
    const firm = await customer({ type: 'company', companyName: 'Test Movers LLC', phone: '+971500003344', waGroup: { chat: '120363000000000077@g.us', name: 'Old' } });
    await gone(firm.id, await car(firm.id), 173.5, {}, ['CHANGE OIL']);
    await gone(firm.id, await car(firm.id), 173.5, {}, ['CHANGE OIL']);
    await self('remind.service', 2);
    expect(await remindNow()).toBe(1);
    await setCustomerGroup(firm.id, { chat: '120363000000000088@g.us', name: 'New' });
    await off();
    expect(await remindNow()).toBe(1);
    expect(queue[0].chat).toBe('120363000000000088@g.us');
  });
});

describe('another device, a lost answer, a hand on it (v1.124)', () => {
  /** Another phone of the garage: its marks and tries are its own, its claims are not this one's. */
  function another() {
    for (const x of triedReminds()) untryRemind(x.key);
    resetMarks();
    for (const [k, v] of claims) claims.set(k, v === 'me' ? 'other' : 'me');
  }

  it('the server took it and its answer was lost: known at the next look, written down when it went — once', async () => {
    const c = await customer();
    const id = await gone(c.id, await car(c.id), 3.1);
    await self('remind.follow');
    lost = true;
    await remindNow().catch(() => 0);
    lost = false;
    expect(queue).toHaveLength(1);
    sent.push(...queue.splice(0).map((x) => ({ ...x, state: 'sent', at: Date.now() })));
    at(NOON + 20 * 60_000);
    await remindNow();
    expect((await db.orders.get(id))!.followedUpAt).toBeTruthy();
    const log = await db.messages.where('customerId').equals(c.id).toArray();
    expect(log).toHaveLength(1);
    expect(log[0].text).toContain('Test Garage');
    expect([queue.length, sent.length]).toEqual([0, 1]);
  });

  it('the same thing once a week, though the phone that said it is closed: another car of theirs is not asked about by the next one', async () => {
    const c = await customer();
    await gone(c.id, await car(c.id), 3.1);
    await gone(c.id, await car(c.id), 2.05);
    await self('remind.follow');
    expect(await remindNow()).toBe(1);
    await until(() => claims.size >= 10);
    sent.push(...queue.splice(0).map((x) => ({ ...x, state: 'sent', at: Date.now() })));
    another();
    at(NOON + D);
    expect(await remindNow()).toBe(0);
    expect(queue).toHaveLength(0);
    // (…written down here all the same: the first is not in «Зам»)
    at(NOON + 1.97 * D);
    expect(await inZam('followUp')).toHaveLength(1);
  });

  it('the day’s number is of the garage: two devices do not say twice as many', async () => {
    await self('remind.follow');
    await setClients({ max: 5 });
    for (let k = 0; k < 8; k++) {
      const c = await customer({ phone: `+97150000220${k}` });
      await gone(c.id, await car(c.id), 3.1);
    }
    expect(await remindNow()).toBe(3);
    another();
    let more = 0;
    for (let k = 0; k < 4; k++) more += await remindNow();
    expect([more, queue.length]).toEqual([2, 5]);
  });

  it('put off by hand, not needed: off the queue at once; «Отменить» gives it back', async () => {
    const c = await customer();
    await gone(c.id, await car(c.id), 3.1);
    await self('remind.follow');
    await remindNow();
    const day = await loadDay(iso(Date.now()));
    const back = writtenByHand(day, tasksFor(day.bundles, day.past, iso(Date.now()), [], undefined, [], []).filter((x) => x.kind === 'followUp'));
    await until(() => queue.length === 0);
    expect(await inZam('followUp')).toHaveLength(1);
    expect(await remindNow()).toBe(0);
    back();
    expect(await inZam('followUp')).toHaveLength(0);
    expect(await remindNow()).toBe(1);
  });

  it('WhatsApp not linked: nothing is hidden from «Зам» that cannot go; taken off on another device — here too', async () => {
    const c = await customer();
    await gone(c.id, await car(c.id), 3.1);
    await self('remind.follow');
    linked = false;
    await refreshWa();
    expect(await inZam('followUp')).toHaveLength(1);
    linked = true;
    await refreshWa();
    expect(await inZam('followUp')).toHaveLength(0);
    await remindNow();
    const { key } = queue[0];
    another();
    keepOutbox([{ key, state: 'dropped', at: NOON } as never]);
    expect(await inZam('followUp')).toHaveLength(1);
  });

  it('a service come due after the message went is not told by it', async () => {
    const c = await customer({ type: 'company', companyName: 'Test Movers LLC' });
    const v = await car(c.id);
    await gone(c.id, v, 173.5, {}, ['CHANGE OIL']);
    const day = await loadDay(iso(Date.now()));
    const due = tasksFor(day.bundles, day.past, iso(Date.now()), [], undefined, [], []).find((x) => x.kind === 'service')!;
    expect(due.dues!.map((d) => d.key)).toEqual(['oil']);
    await markServiceTold(c.id, [v], { [v]: ['brakes'] });
    expect((await db.vehicles.get(v))!.serviceTold).toBeUndefined();
    await markServiceTold(c.id, [v], { [v]: ['oil'] });
    expect((await db.vehicles.get(v))!.serviceTold).toHaveProperty('oil');
  });

  it('two of the customers’ hours changed one right after another: both kept; what a newer version put there stays', async () => {
    await Promise.all([setClients({ to: 18 * 60 }), setClients({ max: 5 })]);
    expect((await getSettings()).waAuto!.self!.clients).toMatchObject({ from: 600, to: 1080, max: 5 });
    await saveSettings({ ...(await getSettings()), waAuto: { self: { ops: { 'later.version': { on: true, wait: 5 } } } } as never });
    await setSelfMode('remind.follow', 'self');
    await setSelfRule('remind.follow', { wait: 5 });
    expect((await getSettings()).waAuto!.self!.ops).toMatchObject({ 'later.version': { on: true, wait: 5 }, 'remind.follow': { on: true, wait: 5 } });
  });
});

describe('the second look at it all (v1.124)', () => {
  const others = () => { for (const [k, v] of claims) claims.set(k, v === 'me' ? 'other' : 'me'); };
  const forget = () => { for (const x of triedReminds()) untryRemind(x.key); resetMarks(); };
  const tasks = async (kind: string) => { const d = await loadDay(iso(Date.now())); return [d, tasksFor(d.bundles, d.past, iso(Date.now()), [], undefined, [], []).filter((x) => x.kind === kind)] as const; };

  it('put off with no connection: the claims are taken as it comes back — another device does not write it', async () => {
    const c = await customer();
    const id = await gone(c.id, await car(c.id), 3.1);
    await self('remind.follow');
    away = claimsOff = true;
    const [d, t] = await tasks('followUp');
    writtenByHand(d, t, true);
    await pause(60);
    expect(claims.size).toBe(0);
    away = claimsOff = false;
    await doTodos();
    expect([...claims.keys()]).toEqual([`remind:follow:${c.id}:${id}`]);
    others();
    forget();
    expect(await remindNow()).toBe(0);
    expect(queue).toHaveLength(0);
  });

  it('put off, not needed — nothing was said: their other car is still asked about; written by hand — not this week', async () => {
    const c = await customer();
    await gone(c.id, await car(c.id), 3.1);
    await self('remind.follow');
    const [d, t] = await tasks('followUp');
    writtenByHand(d, t, true);
    const two = await gone(c.id, await car(c.id), 3.05);
    await pause(60);
    expect(await remindNow()).toBe(1);
    expect(queue[0].key).toContain(two);
    const x = await customer({ phone: '+971500001166' });
    await gone(x.id, await car(x.id), 3.1);
    const [d2, t2] = await tasks('followUp');
    writtenByHand(d2, t2.filter((y) => y.customerId === x.id));
    await gone(x.id, await car(x.id), 3.05);
    await until(() => [...claims.keys()].filter((k) => k.startsWith(`remind:week:remind.follow:${x.id}`)).length === 7);
    expect(await remindNow()).toBe(0);
  });

  it('taken off the queue by hand, then put off and «Отменить»: still never by itself', async () => {
    const c = await customer();
    await gone(c.id, await car(c.id), 3.1);
    await self('remind.follow');
    await remindNow();
    const { key } = queue[0];
    await dropOutbox(key);
    // (heard from the server's stream — services/waSentMarks.ts `startWaSentMarks`)
    await settleMarks([{ key, state: 'dropped' }]);
    await until(() => heldMarks().length === 0);
    expect(await inZam('followUp')).toHaveLength(1);
    const [d, t] = await tasks('followUp');
    const back = writtenByHand(d, t, true);
    await pause(60);
    back();
    expect(await inZam('followUp')).toHaveLength(1);
    expect(await remindNow()).toBe(0);
  });

  it('three not needed do not use up the day’s number', async () => {
    await self('remind.follow');
    await setClients({ max: 3 });
    for (let k = 0; k < 3; k++) {
      const c = await customer({ phone: `+97150000330${k}` });
      await gone(c.id, await car(c.id), 3.2);
    }
    const [d, t] = await tasks('followUp');
    writtenByHand(d, t, true);
    const c = await customer({ phone: '+971500003309' });
    await gone(c.id, await car(c.id), 3.05);
    expect(await remindNow()).toBe(1);
  });

  it('the customer writes while another, closed device’s message waits: this one takes it off', async () => {
    const c = await customer();
    await gone(c.id, await car(c.id), 3.1);
    await self('remind.follow');
    await remindNow();
    forget();
    others();
    chats = [{ id: '55500000000009@lid', name: 'Sara', group: false, phone: '971500001122', unread: 1, t: NOON, archived: false, pinned: false, muted: false, self: false, last: { id: 'm1', t: NOON - 60_000, me: false, type: 'chat', text: 'The noise is back' } }];
    await refreshChats();
    await checkWaiting();
    expect(queue).toHaveLength(0);
    // (…and it is the person's here, for good)
    await remindNow();
    chats = [];
    await refreshChats();
    await remindNow();
    expect(queue).toHaveLength(0);
  });

  it('another car under the booking, its name put right: said of the car as it is now', async () => {
    const c = await customer();
    const v = await car(c.id);
    const id = await booked(c.id, v, '2027-03-11T06:00:00.000Z');
    await self('remind.booking');
    await remindNow();
    expect(words(queue[0])).toContain('Sportage');
    await db.vehicles.update(v, { make: 'Nissan', model: 'Patrol' });
    await until(() => queue.length === 0);
    expect(await inZam('bookedTomorrow')).toHaveLength(0);
    expect(await remindNow()).toBe(1);
    expect(words(queue[0])).toContain('Patrol');
    await db.orders.update(id, { vehicleId: await car(c.id, { make: 'Toyota', model: 'Yaris' }) });
    await until(() => queue.length === 0);
    expect(await remindNow()).toBe(1);
    expect(words(queue[0])).toContain('Yaris');
  });

  for (const who of ['this device', 'another device'])
    it(`told ten, told two, put back to ten (${who}): the person’s — the last word they had was «two»`, async () => {
      const c = await customer();
      const id = await booked(c.id, await car(c.id), '2027-03-11T06:00:00.000Z');
      await self('remind.booking');
      const five = Date.parse('2027-03-10T13:00:00.000Z');
      for (const [k, time] of [[1, '06'], [2, '10']] as const) {
        at(five + k * 10 * 60_000);
        await updateOrder(id, { bookedFor: `2027-03-11T${time}:00:00.000Z` });
        await pause(40);
        expect(await remindNow()).toBe(1);
        await deliver();
      }
      expect(sent).toHaveLength(2);
      at(five + H);
      await updateOrder(id, { bookedFor: '2027-03-11T06:00:00.000Z' });
      if (who === 'another device') (forget(), others());
      await remindNow();
      expect(queue).toHaveLength(0);
      expect((await db.orders.get(id))!.bookingRemindedFor).toBe('2027-03-11T10:00:00.000Z');
      expect(await inZam('bookedTomorrow')).toHaveLength(1);
      // by hand — another message than the one of the first ten
      const [d, t] = await tasks('bookedTomorrow');
      expect(todayItems([todayMessageOf(d, t[0])!], '2027-03-10')[0].key).toMatch(/:2027-03-10:20270311T0600$/);
    });

  it('gone from a phone that is closed, and the operation switched off since: written down, not asked for again', async () => {
    const c = await customer();
    const id = await gone(c.id, await car(c.id), 3.1);
    await self('remind.follow');
    await remindNow();
    forget();
    others();
    sent.push(...queue.splice(0).map((x) => ({ ...x, state: 'sent', at: Date.now() })));
    await setSelfMode('remind.follow', 'ask');
    at(NOON + 30 * 60_000);
    expect(await remindNow()).toBe(0);
    expect((await db.orders.get(id))!.followedUpAt).toBeTruthy();
    expect(await inZam('followUp')).toHaveLength(0);
  });

  it('the hours made shorter: one that could go after their end is handed over anew', async () => {
    const c = await customer();
    await booked(c.id, await car(c.id), '2027-03-11T06:00:00.000Z');
    await self('remind.booking');
    await remindNow();
    await setClients({ to: 17 * 60 + 30 });
    await until(() => queue.length === 0);
    expect(await remindNow()).toBe(1);
    expect(queue[0].until).toBe(Date.parse('2027-03-10T13:30:00.000Z'));
  });

  it('taken off on another device: the person’s here as well, and stays so', async () => {
    const c = await customer();
    await gone(c.id, await car(c.id), 3.1);
    await self('remind.follow');
    await remindNow();
    forget();
    others();
    await dropOutbox(queue[0].key);
    expect(await inZam('followUp')).toHaveLength(1);
    await remindNow();
    expect(await inZam('followUp')).toHaveLength(1);
    // one that opened after it was taken off: nobody hands it over — the person's in ten minutes
    forget();
    keepOutbox([{ key: triedKey(c.id), state: 'none' } as never]);
    await remindNow();
    at(NOON + 10 * 60_000);
    await remindNow();
    expect(await inZam('followUp')).toHaveLength(1);
  });

  it('told of the brakes only: the oil is still to be said', async () => {
    const c = await customer();
    const v = await car(c.id);
    await gone(c.id, v, 173.5, {}, ['CHANGE OIL', 'FRONT BRAKE PADS']);
    await markServiceTold(c.id, [v], { [v]: ['brakes'] });
    expect((await db.vehicles.get(v))!.serviceRemindedAt).toBeUndefined();
  });
});
const triedKey = (customerId: string) => [...claims.keys()].find((k) => k.startsWith(`remind:follow:${customerId}:`))!;

describe('a booking’s eve (v1.124)', () => {
  const FIVE = Date.parse('2027-03-10T13:00:00.000Z');
  const MORNING = '2027-03-11T06:00:00.000Z';

  it('from five the day before — with its time; moved — the old one stopped, the new one said', async () => {
    const c = await customer();
    const id = await booked(c.id, await car(c.id), MORNING);
    await self('remind.booking');
    at(FIVE + 5 * 60_000);
    expect(await remindNow()).toBe(1);
    expect(queue[0]).toMatchObject({ after: FIVE + 20 * 60_000 });
    expect(words(queue[0])).toContain('10:00');
    await updateOrder(id, { bookedFor: '2027-03-11T10:00:00.000Z' });
    await until(() => queue.length === 0);
    await pause(50);
    expect(await remindNow()).toBe(1);
    expect(words(queue[0])).toContain('14:00');
    await deliver();
    expect((await db.orders.get(id))!.bookingRemindedAt).toBeTruthy();
    // told — and moved again: told anew
    await updateOrder(id, { bookedFor: '2027-03-11T11:00:00.000Z' });
    expect((await db.orders.get(id))!.bookingRemindedFor).toBe('2027-03-11T10:00:00.000Z');
    expect(await inZam('bookedTomorrow')).toHaveLength(0);
    // moved by mistake and put back — the time they were told: not said again
    await updateOrder(id, { bookedFor: '2027-03-11T10:00:00.000Z' });
    expect(await remindNow()).toBe(0);
    expect(await inZam('bookedTomorrow')).toHaveLength(0);
    await updateOrder(id, { bookedFor: '2027-03-11T11:00:00.000Z' });
    expect(await remindNow()).toBe(1);
    // the same time typed again takes no mark off
    await deliver();
    await updateOrder(id, { bookedFor: '2027-03-11T11:00:00.000Z', complaint: 'Noise' });
    expect((await db.orders.get(id))!.bookingRemindedAt).toBeTruthy();
  });

  it('no device open at five: handed over at any look of that day, said after five — and moved, taken off all the same', async () => {
    const c = await customer();
    const id = await booked(c.id, await car(c.id), MORNING);
    await self('remind.booking');
    expect(await remindNow()).toBe(1);
    expect(queue[0]).toMatchObject({ after: FIVE, until: Date.parse('2027-03-10T16:00:00.000Z') });
    expect(await inZam('bookedTomorrow')).toHaveLength(0);
    await checkWaiting();
    expect(queue).toHaveLength(1);
    // still on its way past the time it is left to itself — not the person's
    at(FIVE + 2 * H);
    expect(await inZam('bookedTomorrow')).toHaveLength(0);
    at(NOON + H);
    await updateOrder(id, { bookedFor: '2027-03-15T06:00:00.000Z' });
    await until(() => queue.length === 0);
  });

  it('the customers’ hours leave no room for it: the person’s from the morning, not hidden till the evening', async () => {
    const c = await customer();
    await booked(c.id, await car(c.id), MORNING);
    await self('remind.booking');
    await setClients({ to: 17 * 60 });
    expect(await inZam('bookedTomorrow')).toHaveLength(1);
    expect(await remindNow()).toBe(0);
    // an hour's wait is gone by five, when it is handed over at one
    await setClients({ to: 17 * 60 + 30 });
    await setSelfRule('remind.booking', { wait: 60 });
    expect(await remindNow()).toBe(1);
    expect(queue[0].after).toBe(FIVE);
    // …made earlier meanwhile — off it
    await setClients({ to: 17 * 60 });
    await until(() => queue.length === 0);
  });

  it('said of the old time by a phone opened after the booking was moved: the new time is still to be said', async () => {
    const c = await customer();
    const id = await booked(c.id, await car(c.id), MORNING);
    await self('remind.booking');
    at(FIVE + 60_000);
    await remindNow();
    const it1 = heldMarks().find((m) => m.item.key === queue[0].key)!.item;
    sent.push({ ...queue.splice(0)[0], state: 'sent' });
    await db.orders.update(id, { bookedFor: '2027-03-11T11:00:00.000Z' });
    await keepSentToday([{ ...it1, parts: sent[0].parts }]);
    expect((await db.orders.get(id))!.bookingRemindedFor).toBe(MORNING);
    expect(await remindNow()).toBe(1);
    expect(words(queue[0])).toContain('15:00');
  });

  it('a server that would send it the next morning is not given it: the person’s, at once', async () => {
    const c = await customer();
    await booked(c.id, await car(c.id), MORNING);
    await self('remind.booking');
    old = true;
    await refreshWa();
    at(FIVE + 5 * 60_000);
    expect(await inZam('bookedTomorrow')).toHaveLength(1);
    expect(await remindNow()).toBe(0);
    old = false;
    await refreshWa();
    expect(await inZam('bookedTomorrow')).toHaveLength(0);
    expect(await remindNow()).toBe(1);
  });

  it('the job deleted while it waits — it does not go; one booked this afternoon needs none', async () => {
    const c = await customer();
    const id = await booked(c.id, await car(c.id), MORNING);
    await self('remind.booking');
    at(FIVE + 5 * 60_000);
    await remindNow();
    expect(queue).toHaveLength(1);
    await deleteJob(id);
    await until(() => queue.length === 0);
    await booked(c.id, await car(c.id), MORNING, FIVE - H);
    expect(await remindNow()).toBe(0);
  });

  it('a booking split into two papers: one reminder, not two', async () => {
    const c = await customer();
    const v = await car(c.id);
    const id = await booked(c.id, v, MORNING);
    const two = await booked(c.id, v, MORNING);
    await db.orders.update(two, { copyOf: { id, number: 1 } });
    await self('remind.booking');
    at(FIVE + 60_000);
    expect(await remindNow()).toBe(1);
    expect(await remindNow()).toBe(0);
  });

  it('past the day’s number and a customer’s one — a booking goes all the same', async () => {
    const c = await customer();
    await gone(c.id, await car(c.id), 3.1);
    await booked(c.id, await car(c.id), MORNING);
    await self('remind.booking');
    await self('remind.follow');
    await saveWaAuto('self', { clients: { from: 600, to: 1200, max: 1 } });
    at(FIVE + 60_000);
    expect(await remindNow()).toBe(2);
    expect(queue.map((x) => x.key.split(':')[1]).sort()).toEqual(['booking', 'follow']);
  });
});

describe('a service and the Mulkiya (v1.124)', () => {
  it('a company’s cars due — one message to its own group, no price in it, and a week’s peace', async () => {
    const firm = await customer({ name: 'Ali', type: 'company', companyName: 'Test Movers LLC', waGroup: { chat: '120363000000000077@g.us', name: 'Test Movers — cars' } });
    const a = await car(firm.id);
    const b = await car(firm.id, { model: 'Sorento' });
    await gone(firm.id, a, 173.5, {}, ['CHANGE OIL']);
    await gone(firm.id, b, 400, {}, ['CHANGE OIL']);
    await self('remind.service', 2);
    const due = tasksFor((await loadDay()).bundles, (await loadDay()).past, iso(NOON), [], undefined, [], []).filter((x) => x.kind === 'service');
    expect(due).toHaveLength(1);
    expect(await remindNow()).toBe(1);
    expect(queue[0].chat).toBe('120363000000000077@g.us');
    // only the car that came due since: the other lay there before
    expect(words(queue[0])).toContain('Sportage');
    expect(words(queue[0])).not.toContain('Sorento');
    await deliver();
    expect((await db.vehicles.get(a))!.serviceTold).toBeTruthy();
    expect((await db.vehicles.get(b))!.serviceTold).toBeUndefined();
    at(NOON + 3 * D);
    expect(await remindNow()).toBe(0);
  });

  it('the Mulkiya two weeks before — once for that day', async () => {
    const c = await customer();
    const v = await car(c.id, { regExpires: '2027-03-23' });
    await gone(c.id, v, 60);
    await self('remind.mulkiya', 3);
    expect(await remindNow()).toBe(1);
    expect(words(queue[0])).toContain('23/03/2027');
    await deliver();
    expect((await db.vehicles.get(v))!.regRemindedFor).toBe('2027-03-23');
    at(NOON + D);
    expect(await remindNow()).toBe(0);
  });

  it('left to the app — neither in the day’s plan; a day later, not gone — there again', async () => {
    const c = await customer();
    const v = await car(c.id, { regExpires: '2027-03-24' });
    await gone(c.id, v, 60);
    await self('remind.mulkiya', 3);
    const day = await loadDay(iso(NOON));
    const tasks = tasksFor(day.bundles, day.past, iso(NOON), [], undefined, [], []);
    expect(leftToApp(day, tasks, iso(NOON)).size).toBe(1);
    expect(leftToApp(day, tasks, iso(NOON + 2 * D)).size).toBe(0);
    // the plan tells the manager only from the next day on (nothing gone by then); by hand — from today
    const said = async () => (await makePlan(iso(NOON))).groups.find((g) => g.key === 'mulkiya')?.members[0].notBefore?.slice(0, 10);
    expect(await said()).toBe('2027-03-11');
    await setSelfMode('remind.mulkiya', 'ask');
    expect(await said()).toBeUndefined();
  });
});
