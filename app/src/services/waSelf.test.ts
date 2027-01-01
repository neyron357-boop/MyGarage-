import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { muteLocalWrites } from '../db/syncHooks';
import { dubaiDate, forgetLastNow, shiftDay } from '../domain/dates';
import type { SelfOp } from '../domain/waSelf';
import { createCustomer } from './customers';
import { removeEntry, restoreEntry, splitExpense, updateEntry } from './entries';
import { addItem } from './estimate';
import { approveAll, editInvoice, repriceLine } from './flow';
import { updateExpense } from './ledger';
import { addMedia } from './media';
import { addExpense, addPayment, issueCreditNote, quickInvoice } from './money';
import { checkIn, deleteJob, restoreJob } from './orders';
import { ensureSeed } from './seed';
import { SyncError } from './sync/api';
import { expenseGoes, expenseTold, saveWaAuto, sendAsked, sendAskedAt, sendExpenseToBoss, setCustomerGroup, setSelfMode, setSelfRule, setWaAutoDelays, startWaAuto } from './waAuto';
import { resetWaAsks, waAsks, editAsk } from './waConfirm';
import { sendDailySummary, markDaySent } from './dailySummary';
import { getSettings } from './settings';
import { doTodo, doTodos, keepTodo, resetSelf } from './waSelf';
import { heldMarks, resetMarks, settleMarks } from './waSentMarks';
import type { OutItem } from './waOutbox';
import { refreshWa, setWaTransport, waStore, type WaCallInit } from './whatsapp';

/*
 * v1.122: what goes to WhatsApp by itself. The garage's server is played here as server/src/waOutbox.mjs keeps its queue: a key once sent
 * stays sent, one waiting is not replaced, dropped — gone, changed — in place. Nothing reaches WhatsApp.
 */
const fontDir = decodeURIComponent(new URL('../pdf/fonts/', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
vi.mock('../pdf/fonts/Tinos-Regular.ttf?url', () => ({ default: fontDir + 'Tinos-Regular.ttf' }));
vi.mock('../pdf/fonts/Tinos-Bold.ttf?url', () => ({ default: fontDir + 'Tinos-Bold.ttf' }));
vi.mock('../pdf/fonts/NotoSans-Regular.ttf?url', () => ({ default: fontDir + 'NotoSans-Regular.ttf' }));
vi.mock('../pdf/fonts/NotoSans-Bold.ttf?url', () => ({ default: fontDir + 'NotoSans-Bold.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Regular.ttf?url', () => ({ default: fontDir + 'MarkaziText-Regular.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Bold.ttf?url', () => ({ default: fontDir + 'MarkaziText-Bold.ttf' }));

// (what is still to be said is kept on the device)
const store = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k), clear: () => store.clear(), key: (i: number) => [...store.keys()][i] ?? null, get length() { return store.size; } });

const WORK = { chat: '120363000000000001@g.us', name: 'Garage team' };
const BOSS = { chat: '971500000009@c.us', name: 'Boss' };
const WASH = { chat: '120363000000000002@g.us', name: 'Wash' };

type Kept = OutItem & { state: 'queued' | 'sending' | 'sent' | 'failed' | 'held'; at: number };
let queue: Kept[] = [];
let sent: Kept[] = [];
let away = false;
/** The server gets it, its answer is lost on the way. */
let deaf = false;
let later = true;
let linked = true;
/** Slow: a hand-over waits for this before it reaches the server; so does what is asked of its queue. */
let slowPost: Promise<void> | undefined;
let slowLook: Promise<void> | undefined;
let looks = 0;
/** On its way there, ms; WhatsApp is not answering: what is to go now waits as well; the server's clock ahead of ours, ms. */
let lag = 0;
let idle = false;
let ahead = 0;
const gate = () => {
  let open!: () => void;
  const shut = new Promise<void>((r) => (open = r));
  return { shut, open };
};
const face = (x: Kept) => ({ key: x.key, state: x.state, at: x.at, after: x.after, title: x.title });
const words = (x: Pick<OutItem, 'parts'>) => x.parts.map((p) => p.text ?? p.caption ?? '').join('\n');
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => boolean | Promise<boolean>, ms = 5000) => {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) throw new Error(`not in time: ${JSON.stringify({ queue: queue.map((x) => [x.key, words(x)]), sent: sent.map((x) => [x.key, words(x)]), asks: waAsks().map((a) => a.item.key), held: heldMarks().map((m) => m.item.key) })}`);
    await pause(15);
  }
};
/** Long enough for everything heard to be settled. */
const calm = () => pause(260);
/** The time of all that waits has come: sent, and the app hears of it. */
const deliver = async () => {
  const now = queue.splice(0);
  for (const x of now) x.state = 'sent';
  sent.push(...now);
  await settleMarks(now.map((x) => ({ key: x.key, state: 'sent' as const })));
};

beforeEach(async () => {
  await calm();
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  queue = [];
  sent = [];
  away = false;
  deaf = false;
  later = true;
  linked = true;
  resetWaAsks();
  resetMarks();
  resetSelf();
  slowPost = slowLook = undefined;
  lag = ahead = 0;
  idle = false;
  setWaTransport(played);
  await refreshWa();
  setWaAutoDelays({ agree: 30, checkin: 30, cover: 30, ready: 30, wash: 30, money: 40 });
  startWaAuto();
  await saveWaAuto('boss', { to: BOSS, pdf: false });
  // (the tests run at any hour)
  await saveWaAuto('self', { from: 0, to: 0 });
});

async function played(path: string, init: WaCallInit) {
  if (away) throw new SyncError(0, 'offline');
  if (lag) await pause(lag);
  if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: linked ? 'ready' : 'off', linked, later, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
  if (path === 'chats') return { chats: [], total: 0, unread: 0 };
  const find = (key: string) => queue.find((x) => x.key === key) ?? sent.find((x) => x.key === key);
  if (path === 'outbox' && init.method === 'POST') {
    await slowPost;
    const answer = {
      items: (init.body as { items: OutItem[] }).items.map((x) => {
        for (const k of ['self', 'told', 'boss', 'note', 'day']) expect(x).not.toHaveProperty(k);
        const had = find(x.key);
        if (had) return { key: had.key, state: had.state, at: had.at };
        const it: Kept = { ...x, state: 'queued', at: Date.now() + ahead };
        if (idle || (x.after && x.after > Date.now())) queue.push(it);
        else sent.push({ ...it, state: 'sent' });
        return face(find(x.key)!);
      }),
    };
    if (deaf) throw new SyncError(0, 'timeout');
    return answer;
  }
  if (path === 'outbox') {
    looks++;
    await slowLook;
    const keys = (init.query?.keys ?? '').split(',').filter(Boolean);
    return { items: keys.length ? keys.map((k) => (find(k) ? face(find(k)!) : { key: k, state: 'none' })) : [...queue, ...sent].map(face) };
  }
  const key = (init.body as { key: string }).key;
  const it = queue.find((x) => x.key === key);
  if (path === 'outbox-drop') {
    if (!it) throw new SyncError(404, 'no such item');
    if (it.state === 'sending') throw new SyncError(409, 'sending now');
    queue = queue.filter((x) => x !== it);
    return { item: { key, state: 'dropped' } };
  }
  if (path === 'outbox-update') {
    if (!it) throw new SyncError(404, 'no such item');
    const patch = (init.body as { patch: Partial<OutItem> }).patch;
    const { hold, ...rest } = patch as typeof patch & { hold?: boolean };
    Object.assign(it, rest, 'after' in rest ? { after: rest.after || undefined } : {}, { state: hold ? 'held' : 'queued' });
    return { item: face(it) };
  }
  throw new Error(`not played: ${path}`);
}

const partsCat = async () => (await db.expenseCategories.toArray()).find((x) => x.code === 'parts')!.id;
const spend = async (more: Partial<Parameters<typeof addExpense>[0]> = {}) => addExpense({ date: dubaiDate(), categoryId: await partsCat(), amountFils: 48_000, vatFils: 0, vendor: 'Al Noor Auto', method: 'cash', overLimitComment: 'ok', ...more });
const self = async (...ops: SelfOp[]) => {
  for (const op of ops) await setSelfMode(op, 'self');
};
const job = async (number = '12345') => {
  const c = await createCustomer({ name: 'Ahmed', phone: '050 123 4567', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number }, make: 'Toyota', model: 'Hiace', name: c.name, phone: c.phone, docLanguage: 'en', complaint: 'Noise', arrivedNow: true });
  return { c, o };
};

describe('an expense to the owner', () => {
  it('not picked — waits for a look, as before; picked — on its way in two minutes, no look; then it is known he was told', async () => {
    await spend();
    await until(() => waAsks().length === 1);
    expect(queue).toEqual([]);
    resetWaAsks();
    await self('boss.expense');
    const e = await spend();
    await until(() => queue.length === 1);
    expect(waAsks()).toEqual([]);
    expect(queue[0]).toMatchObject({ key: `boss:expense:${e.id}`, chat: BOSS.chat, title: '⚡ 480.00 AED · Al Noor Auto' });
    expect(words(queue[0])).toContain('480.00 AED · Cash');
    expect(queue[0].after! - Date.now()).toBeGreaterThan(110_000);
    expect(queue[0].after! - Date.now()).toBeLessThan(125_000);
    expect((await expenseGoes(e.id))?.at).toBeGreaterThan(Date.now());
    expect(await expenseTold(e.id)).toBe('no');
    await deliver();
    expect(await expenseTold(e.id)).toBe('told');
    expect(await expenseGoes(e.id)).toBeUndefined();
  });

  it('put right while it waits — one message, the right sum; put right after — «changed»', async () => {
    await self('boss.expense');
    const e = await spend();
    await until(() => queue.length === 1);
    await updateEntry({ source: 'expense', id: e.id }, { amountFils: 52_000 });
    await until(() => queue.length === 1 && words(queue[0]).includes('520.00'));
    expect(words(queue[0])).not.toContain('changed');
    await deliver();
    await updateEntry({ source: 'expense', id: e.id }, { amountFils: 45_000 });
    await until(() => queue.length === 1);
    expect(words(queue[0])).toContain('changed: 520.00 AED → 450.00 AED');
    // …and back to what he was told: nothing to say.
    await updateEntry({ source: 'expense', id: e.id }, { amountFils: 52_000 });
    await until(() => queue.length === 0);
    await calm();
    expect([queue.length, sent.length, waAsks().length]).toEqual([0, 1, 0]);
  });

  it('taken off while it waits — nothing goes; put back — goes', async () => {
    await self('boss.expense');
    const e = await spend();
    await until(() => queue.length === 1);
    const gone = await removeEntry({ source: 'expense', id: e.id });
    await until(() => queue.length === 0);
    await calm();
    expect(sent).toEqual([]);
    await restoreEntry(gone);
    await until(() => queue.length === 1);
    expect(words(queue[0])).toContain('480.00');
    await deliver();
    expect(sent).toHaveLength(1);
  });

  it('taken off after he was told — «cancelled», once; «Отменить» at once — silence; put back later — told anew', async () => {
    await self('boss.expense');
    const e = await spend();
    await until(() => queue.length === 1);
    await deliver();
    const quick = await removeEntry({ source: 'expense', id: e.id });
    await restoreEntry(quick);
    await calm();
    expect([queue.length, sent.length]).toEqual([0, 1]);
    const gone = await removeEntry({ source: 'expense', id: e.id });
    await until(() => queue.length === 1);
    expect(words(queue[0])).toContain('cancelled: 480.00 AED');
    await deliver();
    await restoreEntry(gone);
    await until(() => queue.length === 1);
    expect(words(queue[0])).toContain('Expense* · 480.00 AED');
    expect(words(queue[0])).not.toMatch(/changed|cancelled/);
  });

  it('in parts — one message; one part put right — one message with both', async () => {
    await self('boss.expense');
    const e = await spend({ amountFils: 48_000, parts: [{ method: 'cash', amountFils: 30_000 }, { method: 'card', amountFils: 18_000 }] } as never);
    await until(() => queue.length === 1);
    await calm();
    expect(queue).toHaveLength(1);
    expect(words(queue[0])).toContain('480.00 AED · Cash 300.00 AED + Card 180.00 AED');
    const left = e.splitId ? await db.expenses.filter((x) => x.splitId === e.splitId).toArray() : [];
    if (left.length) {
      for (const p of left) await removeEntry({ source: 'expense', id: p.id });
      await until(() => queue.length === 0);
      await calm();
      expect([queue.length, sent.length]).toEqual([0, 0]);
    }
  });

  it('over the sum set, of days ago, or many at once — for a look', async () => {
    await self('boss.expense');
    await setSelfRule('boss.expense', { over: 100_000 });
    await spend({ amountFils: 150_000 });
    await until(() => waAsks().length === 1);
    await spend({ date: shiftDay(dubaiDate(), -3) });
    await until(() => waAsks().length === 2);
    expect(waAsks()[1].item.parts[0].text).toContain(shiftDay(dubaiDate(), -3).split('-').reverse().join('/'));
    expect(queue).toEqual([]);
    for (let i = 0; i < 14; i++) await spend({ amountFils: 10_000 + i });
    await until(() => queue.length + waAsks().length === 16);
    expect(queue.length).toBeLessThanOrEqual(10);
    expect(waAsks().length).toBeGreaterThanOrEqual(6);
  });

  it('a receipt off the camera with no job: a quarter of an hour for one; its job picked — sooner; not without one, if set so', async () => {
    await self('boss.expense');
    const { o } = await job();
    const e = await spend({ scanned: true });
    await until(() => queue.length === 1);
    expect(queue[0].after! - Date.now()).toBeGreaterThan(14 * 60_000);
    await updateExpense(e.id, { orderId: o.id, vehicleId: o.vehicleId, customerId: o.customerId });
    await until(() => queue.length === 1 && words(queue[0]).includes(`#${o.number}`));
    expect(queue[0].after! - Date.now()).toBeLessThan(3 * 60_000);
    await deliver();
    await setSelfRule('boss.expense', { noJob: false });
    const x = await spend({ scanned: true });
    await calm();
    expect([queue.length, waAsks().length]).toEqual([0, 0]);
    await updateExpense(x.id, { orderId: o.id, vehicleId: o.vehicleId, customerId: o.customerId });
    await until(() => queue.length === 1);
  });

  it('sent by hand while it waits — that same message, now: he hears of it once', async () => {
    await self('boss.expense');
    const { o } = await job();
    const e = await spend({ orderId: o.id });
    await until(() => queue.length === 1);
    await sendExpenseToBoss(e.id);
    expect(queue.map((x) => x.after)).toEqual([undefined]);
    expect(waAsks()).toEqual([]);
    await deliver();
    expect(sent).toHaveLength(1);
    expect(await expenseTold(e.id)).toBe('told');
  });

  it('a receipt’s photo added while it waits goes with it', async () => {
    await self('boss.expense');
    const e = await spend();
    await until(() => queue.length === 1);
    const m = await addMedia({ ownerType: 'expense', ownerId: e.id, slot: 'receipt', file: new Blob([new Uint8Array(3000)], { type: 'image/jpeg' }), compress: false });
    await db.expenses.update(e.id, { receiptMediaId: m.id });
    await until(() => queue.length === 1 && queue[0].parts.some((p) => !!p.media || !!p.data));
  });
});

describe('it can always be stopped', () => {
  it('paused — what waits comes back for a look, and what is new waits too; on again — by itself', async () => {
    await self('boss.expense');
    await spend();
    await until(() => queue.length === 1);
    await saveWaAuto('self', { paused: true });
    await until(() => queue.length === 0 && waAsks().length === 1);
    expect(waAsks()[0].item).not.toHaveProperty('after', expect.any(Number));
    await spend({ amountFils: 9900 });
    await until(() => waAsks().length === 2);
    await saveWaAuto('self', { paused: false });
    await spend({ amountFils: 7700 });
    await until(() => queue.length === 1);
  });

  it('put back to «Проверяю», or another chat picked — back for a look, to the chat of now', async () => {
    await self('boss.expense');
    await spend();
    await until(() => queue.length === 1);
    await setSelfMode('boss.expense', 'ask');
    await until(() => queue.length === 0 && waAsks().length === 1);
    resetWaAsks();
    await self('boss.expense');
    await spend();
    await until(() => queue.length === 1);
    await saveWaAuto('boss', { to: { chat: '971500000008@c.us', name: 'New boss' } });
    await until(() => queue.length === 0 && waAsks().length === 1);
    expect(waAsks()[0].item).toMatchObject({ chat: '971500000008@c.us', title: 'New boss' });
  });

  it('v1.132: an expense he was not told of, split — no news of it', async () => {
    await saveWaAuto('boss', { on: false });
    const e = await spend();
    await setSelfMode('boss.expense', 'ask');
    resetWaAsks();
    await splitExpense(e.id, [{ method: 'credit', amountFils: 2_000 }, { method: 'cash', amountFils: e.amountFils - 2_000 }], { kind: 'new', name: 'Test Person' });
    await new Promise((r) => setTimeout(r, 400));
    expect([waAsks().length, queue.length]).toEqual([0, 0]);
  });

  it('could not go — back for a look, with why', async () => {
    await self('boss.expense');
    await spend();
    await until(() => queue.length === 1);
    await settleMarks([{ key: queue[0].key, state: 'failed', error: 'no such chat' }]);
    expect(waAsks()[0]).toMatchObject({ auto: true, why: 'no such chat' });
    expect(heldMarks()).toEqual([]);
  });

  it('a group picked as the owner’s chat — money does not go into it by itself', async () => {
    await saveWaAuto('boss', { to: WORK });
    await self('boss.expense');
    await spend();
    await until(() => waAsks().length === 1);
    expect([queue.length, sent.length]).toEqual([0, 0]);
  });

  it('an old server, or WhatsApp not linked — for a look', async () => {
    await self('boss.expense');
    later = false;
    await refreshWa();
    await spend();
    await until(() => waAsks().length === 1);
    later = true;
    linked = false;
    await refreshWa();
    await spend({ amountFils: 9900 });
    await until(() => waAsks().length === 2);
    expect([queue.length, sent.length]).toEqual([0, 0]);
  });

  it('no connection — said when it is back, as things are then; taken off meanwhile — not at all', async () => {
    await self('boss.expense');
    away = true;
    const a = await spend();
    const b = await spend({ amountFils: 9900 });
    await calm();
    expect([queue.length, waAsks().length]).toEqual([0, 0]);
    await updateEntry({ source: 'expense', id: a.id }, { amountFils: 52_000 });
    await removeEntry({ source: 'expense', id: b.id });
    await calm();
    away = false;
    await doTodos();
    await until(() => queue.length === 1);
    await calm();
    expect(queue.map(words).join()).toContain('520.00');
    expect(queue).toHaveLength(1);
    await doTodos();
    expect(queue).toHaveLength(1);
  });

  it('the server got it and its answer was lost; the sum put right since — one message, the right sum', async () => {
    await self('boss.expense');
    deaf = true;
    const e = await spend();
    await until(() => queue.length === 1);
    deaf = false;
    await updateEntry({ source: 'expense', id: e.id }, { amountFils: 52_000 });
    await until(() => queue.length === 1 && words(queue[0]).includes('520.00'));
    await doTodos();
    await calm();
    expect(queue).toHaveLength(1);
    // …and one that had gone by then: told of the change.
    deaf = true;
    const x = await spend({ amountFils: 9900 });
    await until(() => queue.length === 2);
    sent.push(...queue.splice(0).map((q) => ({ ...q, state: 'sent' as const })));
    deaf = false;
    await updateEntry({ source: 'expense', id: x.id }, { amountFils: 9000 });
    await until(() => queue.length === 1);
    expect(words(queue[0])).toContain('changed: 99.00 AED → 90.00 AED');
  });

  it('paused while it is being handed over, or while its paper is being made — it does not go; it is there for a look', async () => {
    await self('boss.expense');
    let g = gate();
    slowPost = g.shut;
    await spend();
    await until(() => heldMarks().length === 1);
    await saveWaAuto('self', { paused: true });
    await pause(80);
    g.open();
    slowPost = undefined;
    await until(() => waAsks().length === 1);
    await calm();
    expect([queue.length, sent.length, heldMarks().length, waAsks().length]).toEqual([0, 0, 0, 1]);
    // …a moment before its mark was held
    await saveWaAuto('self', { paused: false });
    g = gate();
    slowLook = g.shut;
    const was = looks;
    await spend({ amountFils: 9900 });
    await until(() => looks > was);
    await saveWaAuto('self', { paused: true });
    await pause(80);
    g.open();
    slowLook = undefined;
    await until(() => waAsks().length === 2);
    await calm();
    expect([queue.length, sent.length, heldMarks().length, waAsks().length]).toEqual([0, 0, 0, 2]);
  });

  it('several with no connection, tried again and again — still so many as they are: all go by themselves', async () => {
    await self('boss.expense');
    away = true;
    for (let i = 0; i < 5; i++) await spend({ amountFils: 10_000 + i * 100 });
    await calm();
    for (let i = 0; i < 4; i++) await doTodos();
    away = false;
    await doTodos();
    await calm();
    expect([queue.length, waAsks().length]).toEqual([5, 0]);
  });

  it('what came from another device, or was put back by a copy — not said here', async () => {
    await self('boss.expense');
    const e = await spend();
    await until(() => queue.length === 1);
    await deliver();
    await muteLocalWrites(async () => {
      await db.expenses.add({ ...(await db.expenses.get(e.id))!, id: uid(), toBoss: undefined });
    });
    await calm();
    expect([queue.length, waAsks().length]).toEqual([0, 0]);
  });
});

describe('the other operations', () => {
  it('a payment and an invoice: by themselves; the invoice changed while it waits — one message; the payment taken off after — «cancelled»', async () => {
    await self('boss.payment', 'boss.invoice');
    await setSelfMode('boss.estimate', 'off');
    const { o } = await job();
    const line = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Brake pads', unitPriceFils: 40_000 });
    await approveAll(o.id);
    const inv = await quickInvoice(o.id);
    await until(() => queue.some((x) => x.key.startsWith('boss:invoice')));
    await editInvoice(o.id);
    await repriceLine(line.id, 50_000);
    await quickInvoice(o.id);
    await until(() => queue.some((x) => words(x).includes('500.00')));
    await calm();
    const invoices = queue.filter((x) => x.key.startsWith('boss:invoice'));
    expect(invoices.map((x) => x.key)).toEqual([`boss:invoice:${inv.id}`]);
    expect(words(invoices[0])).not.toContain('changed');
    const p = await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 20_000 });
    await until(() => queue.some((x) => x.key === `boss:payment:${p.id}`));
    await deliver();
    await removeEntry({ source: 'payment', id: p.id });
    await until(() => queue.some((x) => words(x).includes('cancelled: 200.00 AED')));
  });

  it('the work group — the lines once; no money, no look; a complaint with a sum in it — for a look', async () => {
    await saveWaAuto('boss', { on: false });
    await saveWaAuto('work', { to: WORK });
    await self('work.agreed');
    await setSelfRule('work.agreed', { wait: 5 });
    const { o } = await job();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Brake pads', unitPriceFils: 40_000 });
    await approveAll(o.id);
    await until(() => queue.length === 1);
    expect(words(queue[0])).toContain('BRAKE PADS');
    expect(words(queue[0])).not.toMatch(/400|AED/);
    // more agreed while the first waits: only the new line in the second
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Oil change', unitPriceFils: 10_000 });
    await approveAll(o.id);
    await until(() => queue.length === 2);
    expect(words(queue[1])).toContain('OIL CHANGE');
    expect(words(queue[1])).not.toContain('BRAKE PADS');
    await db.orders.update(o.id, { complaint: 'Paid 500 AED elsewhere' });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Alignment', unitPriceFils: 10_000 });
    await approveAll(o.id);
    await until(() => waAsks().length === 1);
    expect(queue).toHaveLength(2);
  });

  it('the wash: its line taken off while it waits — nothing goes', async () => {
    await saveWaAuto('boss', { on: false });
    await saveWaAuto('wash', { to: WASH });
    await self('wash.on');
    const { o } = await job();
    const line = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Car wash', unitPriceFils: 3000 });
    await until(() => queue.length === 1);
    await db.items.delete(line.id);
    await until(() => queue.length === 0);
    await calm();
    expect([queue.length, sent.length, waAsks().length]).toEqual([0, 0, 0]);
  });

  it('the wash: its line taken off while it is being handed over — it does not go', async () => {
    await saveWaAuto('boss', { on: false });
    await saveWaAuto('wash', { to: WASH });
    await self('wash.on');
    const { o } = await job();
    const g = gate();
    slowPost = g.shut;
    const line = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Car wash', unitPriceFils: 3000 });
    await until(() => heldMarks().length === 1);
    await db.items.delete(line.id);
    await pause(80);
    g.open();
    slowPost = undefined;
    await until(() => heldMarks().length === 0);
    await calm();
    expect([queue.length, sent.length, waAsks().length]).toEqual([0, 0, 0]);
  });

  it('the day’s report with no connection — goes when it is back; sent by hand meanwhile — not a second one', async () => {
    await self('boss.daily');
    const day = dubaiDate();
    const id = `daily:${day}`;
    away = true;
    keepTodo(id);
    await doTodo(id);
    expect([queue.length, sent.length, waAsks().length]).toEqual([0, 0, 0]);
    away = false;
    await doTodos();
    expect(sent.map((x) => x.key)).toEqual([`boss:daily:${day}`]);
    // …by hand
    const before = shiftDay(day, -1);
    away = true;
    keepTodo(`daily:${before}`);
    await doTodo(`daily:${before}`);
    markDaySent(before);
    away = false;
    await doTodos();
    expect(sent).toHaveLength(1);
    // …while it waits for its time
    await setSelfRule('boss.daily', { wait: 15 });
    const next = shiftDay(day, 1);
    await sendDailySummary(next);
    expect(queue).toHaveLength(1);
    markDaySent(next);
    await until(() => queue.length === 0);
    expect(sent).toHaveLength(1);
  });

  it('which day’s report went (v1.164) — known once WhatsApp has it: not prepared, not queued; only forward', async () => {
    const day = dubaiDate();
    const before = shiftDay(day, -1);
    const kept = async () => (await getSettings()).dayReportSent;
    // «Проверить и отправить»: waiting there — not gone; «Отправить», the server took it — not gone yet; «sent» — gone.
    await sendDailySummary(day);
    await until(() => waAsks().some((a) => a.item.key === `boss:daily:${day}`));
    expect(await kept()).toBeUndefined();
    idle = true;
    await sendAsked(waAsks());
    await until(() => queue.length === 1);
    await calm();
    expect(await kept()).toBeUndefined();
    await deliver();
    await until(async () => (await kept()) === day);
    // By hand, an earlier day after it: this one still went.
    markDaySent(before);
    await calm();
    expect(await kept()).toBe(day);
  });

  it('a day’s report the server could not send did not go', async () => {
    const day = dubaiDate();
    await sendDailySummary(day);
    await until(() => waAsks().length === 1);
    idle = true;
    await sendAsked(waAsks());
    await until(() => queue.length === 1);
    await settleMarks([{ key: `boss:daily:${day}`, state: 'failed' as const, error: 'not in WhatsApp' }]);
    await calm();
    expect((await getSettings()).dayReportSent).toBeUndefined();
  });

  it('a company’s group when the car is ready — by itself, without a paper', async () => {
    await saveWaAuto('boss', { on: false });
    const { c, o } = await job();
    await setCustomerGroup(c.id, { chat: '120363000000000003@g.us', name: 'ABC Transport — cars' });
    await self('client.done');
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Brake pads', unitPriceFils: 40_000 });
    await approveAll(o.id);
    await quickInvoice(o.id);
    await until(() => queue.length === 1);
    expect(queue[0]).toMatchObject({ chat: '120363000000000003@g.us', key: `client:done:${o.id}` });
    expect(words(queue[0])).not.toMatch(/AED|400|420/);
    expect(queue[0].parts.some((p) => p.data)).toBe(false);
  });

  it('a look asked for, then «Отправить» — goes once, whatever is picked after', async () => {
    const e = await spend();
    await until(() => waAsks().length === 1);
    await self('boss.expense');
    await calm();
    expect(queue).toEqual([]);
    await sendAsked(waAsks());
    expect(sent.map((x) => x.key)).toEqual([`boss:expense:${e.id}`]);
    await settleMarks(sent.map((x) => ({ key: x.key, state: 'sent' as const })));
    await updateEntry({ source: 'expense', id: e.id }, { note: 'for the lift' });
    await calm();
    expect(queue).toEqual([]);
    expect(waStore().status?.later).toBe(true);
  });
});

/*
 * What the reviewers of v1.122 found (24/12), each played as it was found.
 */
/** Another device of the garage: this one's marks and things to do are not its own. */
const otherDevice = async () => {
  await calm();
  resetMarks();
  const paused = [...store.keys()].filter((k) => k.startsWith('mygarage.wa.self.'));
  for (const k of paused) store.delete(k);
};
const sums = () => queue.map(words).join('\n');

describe('nothing lost, nothing twice', () => {
  it('a late «dropped» of the copy taken off does not take the mark of the new one', async () => {
    await self('boss.expense');
    const e = await spend();
    await until(() => queue.length === 1);
    await updateEntry({ source: 'expense', id: e.id }, { amountFils: 52_000 });
    await until(() => queue.length === 1 && sums().includes('520.00'));
    await calm();
    await settleMarks([{ key: queue[0].key, state: 'dropped' }]);
    await calm();
    expect(heldMarks()).toHaveLength(1);
    // …and one really taken off on another device is not waited for.
    queue = [];
    await settleMarks([{ key: heldMarks()[0].item.key, state: 'dropped' }]);
    await until(() => heldMarks().length === 0);
    expect(waAsks()).toEqual([]);
  });

  it('the answer lost: said again with its mark — the pause finds it; gone meanwhile — written that he was told', async () => {
    await self('boss.expense', 'work.agreed');
    await saveWaAuto('work', { to: WORK });
    const { o } = await job();
    const line = await addItem(o.id, { kind: 'labor', titleRu: 'Замена масла', titleEn: 'Oil change', unitPriceFils: 10_000 } as never);
    deaf = true;
    await approveAll(o.id, { channel: 'phone' } as never).catch(() => undefined);
    await until(() => queue.some((x) => x.key.startsWith('work:agreed')));
    await calm();
    deaf = false;
    await doTodos();
    await until(() => heldMarks().some((m) => m.item.key.startsWith('work:agreed')));
    expect(queue.filter((x) => x.key.startsWith('work:'))).toHaveLength(1);
    expect(line).toBeTruthy();
    deaf = true;
    const e = await spend();
    await until(() => queue.some((x) => x.key.startsWith('boss:')));
    await calm();
    const mine = queue.find((x) => x.key.startsWith('boss:'))!;
    queue = queue.filter((x) => x !== mine);
    sent.push({ ...mine, state: 'sent' });
    deaf = false;
    await doTodos();
    await until(async () => (await expenseTold(e.id)) === 'told');
    expect((await db.expenses.get(e.id))?.toBoss?.fils).toBe(48_000);
    expect(sent.filter((x) => x.key.startsWith('boss:'))).toHaveLength(1);
  });

  it('an error of the phone’s own base — kept to be said, not dropped', async () => {
    await self('boss.expense');
    away = true;
    await spend();
    await calm();
    away = false;
    const get = vi.spyOn(db.expenses, 'get').mockRejectedValue(new Error('Connection to Indexed Database server lost'));
    const where = vi.spyOn(db.settings, 'get').mockRejectedValue(new Error('Connection to Indexed Database server lost'));
    await doTodos();
    get.mockRestore();
    where.mockRestore();
    expect(queue).toEqual([]);
    await doTodos();
    await until(() => queue.length === 1);
  });

  it('paused with no connection — stopped as soon as it is back', async () => {
    await self('boss.expense');
    await spend();
    await until(() => queue.length === 1);
    away = true;
    await saveWaAuto('self', { paused: true });
    await calm();
    expect(queue).toHaveLength(1);
    away = false;
    await doTodos();
    await until(() => queue.length === 0 && waAsks().length === 1);
  });

  it('a car in with no connection — the group hears of it when it is back', async () => {
    await saveWaAuto('work', { to: WORK });
    await self('work.checkin');
    away = true;
    await job();
    await calm();
    expect(queue).toEqual([]);
    away = false;
    await doTodos();
    await until(() => queue.length === 1 && queue[0].key.startsWith('work:checkin:'));
  });

  it('the server’s clock is read off a copy just taken — not off one that waited there', async () => {
    await self('boss.expense');
    await spend();
    await until(() => queue.length === 1);
    queue[0].at -= 5 * 60_000;
    const x = await spend({ amountFils: 9900 });
    await until(() => queue.length === 2);
    expect(queue.find((q) => q.key.endsWith(x.id))!.after! - Date.now()).toBeGreaterThan(100_000);
    expect(Number(store.get('mygarage.wa.skew') ?? 0)).toBe(0);
  });

  it('put right on the PC after it went, the phone not awake to say so — he is told of the change', async () => {
    await self('boss.payment', 'boss.expense');
    const { o } = await job();
    const p = await addPayment(o.id, { kind: 'payment', amountFils: 20_000, method: 'cash' });
    const e = await spend();
    await until(() => queue.length === 2);
    const now = queue.splice(0);
    sent.push(...now.map((x) => ({ ...x, state: 'sent' as const })));
    await otherDevice();
    await updateEntry({ source: 'payment', id: p.id }, { amountFils: 25_000 });
    await updateEntry({ source: 'expense', id: e.id }, { amountFils: 90_000 });
    await until(() => queue.length === 2);
    expect(sums()).toContain('200.00 AED → 250.00 AED');
    expect(sums()).toContain('480.00 AED → 900.00 AED');
  });

  it('paid another way at the same sum — a change too', async () => {
    await self('boss.expense');
    const e = await spend();
    await until(() => queue.length === 1);
    sent.push(...queue.splice(0).map((x) => ({ ...x, state: 'sent' as const })));
    await otherDevice();
    await updateEntry({ source: 'expense', id: e.id }, { method: 'card' } as never);
    await until(() => queue.length === 1);
    expect(sums()).toContain('changed: 480.00 AED');
  });

  it('another device’s «changed» still waits, and it is put back here — nothing wrong goes', async () => {
    await self('boss.expense');
    const e = await spend();
    await until(() => queue.length === 1);
    await deliver();
    await updateEntry({ source: 'expense', id: e.id }, { amountFils: 520_000 });
    await until(() => queue.length === 1);
    await otherDevice();
    await updateEntry({ source: 'expense', id: e.id }, { amountFils: 48_000 });
    await until(() => queue.length === 0);
    await calm();
    expect([queue.length, sent.length]).toEqual([0, 1]);
  });

  it('a pause stops what another device handed over: made here for a look; what cannot be — held on the server', async () => {
    await self('boss.expense');
    await spend({ scanned: true });
    const e = await spend({ amountFils: 60_000 });
    await until(() => queue.length === 2);
    const old = queue.find((q) => q.key.endsWith(e.id))!;
    await deliver();
    expect(old.state).toBe('sent');
    await spend({ amountFils: 7700, scanned: true });
    await updateEntry({ source: 'expense', id: e.id }, { amountFils: 45_000 });
    await until(() => queue.length === 2);
    queue.push({ key: 'boss:expense:gone:x:1', chat: BOSS.chat, title: '⚡ 10.00 AED', parts: [{ text: 'cancelled' }], state: 'queued', at: Date.now(), after: Date.now() + 60_000 });
    await otherDevice();
    await saveWaAuto('self', { paused: true });
    await until(() => waAsks().length === 2 && queue.length === 1);
    expect(queue[0]).toMatchObject({ key: 'boss:expense:gone:x:1', state: 'held' });
    const asked = waAsks().map((a) => words(a.item)).join('\n');
    expect(asked).toContain('changed: 600.00 AED → 450.00 AED');
    expect(asked).toContain('77.00 AED');
  });

  it('deleted long after and undone — on its way again; one over the limit — back in the review, no «cancelled» left', async () => {
    await self('boss.expense');
    await setSelfRule('boss.expense', { wait: 60, over: 100_000 });
    const e = await spend();
    await until(() => queue.length === 1);
    await db.expenses.update(e.id, { createdAt: new Date(Date.now() - 20 * 60_000).toISOString() });
    await calm();
    const gone = await removeEntry({ source: 'expense', id: e.id });
    await until(() => queue.length === 0);
    await calm();
    await restoreEntry(gone);
    await until(() => queue.length === 1);
    const big = await spend({ amountFils: 500_000 });
    await until(() => waAsks().length === 1);
    const off = await removeEntry({ source: 'expense', id: big.id });
    await until(() => waAsks().length === 0);
    await restoreEntry(off);
    await until(() => waAsks().length === 1);
    // …told of it, then taken off: «cancelled» is over the limit too — for a look; put back — it is not said.
    await sendAsked([...waAsks()]);
    await deliver();
    const again = await removeEntry({ source: 'expense', id: big.id });
    await until(() => waAsks().length === 1);
    expect(words(waAsks()[0].item)).toContain('cancelled: 5,000.00 AED');
    await restoreEntry(again);
    await until(() => waAsks().length === 0);
  });

  it('sent by a tap the moment its job is picked — once', async () => {
    await self('boss.expense');
    const { o } = await job();
    const e = await spend({ scanned: true });
    await until(() => queue.length === 1);
    await updateExpense(e.id, { orderId: o.id, vehicleId: o.vehicleId, customerId: o.customerId });
    expect(await sendExpenseToBoss(e.id)).toBe('ask');
    await calm();
    expect(queue).toEqual([]);
    expect(waAsks()).toHaveLength(1);
  });

  it('from another device it went by itself: a tap here does not send it twice', async () => {
    await self('boss.expense');
    const { o } = await job();
    const e = await spend({ orderId: o.id });
    await until(() => queue.length === 1);
    sent.push(...queue.splice(0).map((x) => ({ ...x, state: 'sent' as const })));
    await otherDevice();
    expect(await sendExpenseToBoss(e.id)).toBe('told');
    expect(await expenseTold(e.id)).toBe('told');
    expect([queue.length, waAsks().length]).toEqual([0, 0]);
  });

  it('put off by hand with no job, put right since: sent — the new sum, the old one off; nothing lost on the way', async () => {
    const e = await spend();
    await until(() => waAsks().length === 1);
    const { sendAskedAt } = await import('./waAuto');
    await sendAskedAt([...waAsks()], Date.now() + 3_600_000);
    expect(queue).toHaveLength(1);
    await updateEntry({ source: 'expense', id: e.id }, { amountFils: 52_000 });
    await calm();
    expect((await expenseGoes(e.id))?.old).toBe(true);
    expect(await sendExpenseToBoss(e.id)).toBe('ask');
    expect(queue).toEqual([]);
    expect(waAsks().map((a) => words(a.item)).join()).toContain('520.00');
  });

  it('could not go: one place for it — «Повторить» sends that very card', async () => {
    await self('boss.expense');
    const e = await spend();
    await until(() => queue.length === 1);
    queue[0].state = 'failed';
    await settleMarks([{ key: queue[0].key, state: 'failed', error: 'expired' }]);
    expect(queue).toEqual([]);
    expect(waAsks()).toHaveLength(1);
    await updateEntry({ source: 'expense', id: e.id }, { amountFils: 52_000 });
    await until(() => words(waAsks()[0].item).includes('520.00'));
    const { retrySend } = await import('./waAuto');
    await retrySend(waAsks()[0].item.key);
    expect(waAsks()).toEqual([]);
    expect(words(sent[0])).toContain('520.00');
  });

  it('two settings changed at once — both kept', async () => {
    await Promise.all([setSelfMode('boss.expense', 'self'), setSelfMode('boss.payment', 'self'), setSelfRule('boss.expense', { wait: 5 }), setSelfMode('boss.expense', 'ask')]);
    const { waAutoSettings } = await import('./waAuto');
    const ops = (await waAutoSettings()).self.ops;
    expect([ops['boss.expense']?.on, ops['boss.expense']?.wait, ops['boss.payment']?.on]).toEqual([false, 5, true]);
  });
});

describe('papers and the job’s reports follow what they tell of', () => {
  const invoice = async () => {
    const { o, c } = await job();
    await addItem(o.id, { kind: 'labor', titleRu: 'Замена масла', titleEn: 'Oil change', unitPriceFils: 40_000 } as never);
    return { o, c };
  };

  it('a line taken off the job, or another group picked — the waiting report is made anew', async () => {
    await saveWaAuto('work', { to: WORK });
    await self('work.agreed');
    const { o } = await invoice();
    const two = await addItem(o.id, { kind: 'labor', titleRu: 'Развал', titleEn: 'Wheel alignment', unitPriceFils: 10_000 } as never);
    await approveAll(o.id, { channel: 'phone' } as never);
    await until(() => queue.length === 1);
    expect(sums()).toContain('WHEEL ALIGNMENT');
    await db.items.update((two as { id: string }).id, { approvalState: 'cancelled' } as never);
    await until(() => queue.length === 1 && !sums().includes('WHEEL ALIGNMENT'));
    expect(sums()).toContain('OIL CHANGE');
  });

  it('a company’s group picked anew while its report waits — not into the old one', async () => {
    const { o, c } = await invoice();
    await setCustomerGroup(c.id, { chat: '120363000000000009@g.us', name: 'Old' });
    await self('client.done');
    await approveAll(o.id, { channel: 'phone' } as never);
    await quickInvoice(o.id);
    await until(() => queue.some((x) => x.key.startsWith('client:done')));
    await setCustomerGroup(c.id, { chat: '120363000000000008@g.us', name: 'New' });
    await until(() => queue.every((x) => !x.key.startsWith('client:done')) && waAsks().some((a) => a.item.chat === '120363000000000008@g.us'));
  });
});

describe('taken off, put back, cancelled — what waits follows', () => {
  const agreedJob = async () => {
    const { o, c } = await job();
    const line = (await addItem(o.id, { kind: 'labor', titleRu: 'Замена масла', titleEn: 'Oil change', unitPriceFils: 40_000 } as never)) as { id: string };
    return { o, c, line };
  };

  it('a told line taken off — what was agreed since is still on its way', async () => {
    await saveWaAuto('work', { to: WORK });
    await self('work.agreed');
    const { o, line } = await agreedJob();
    await approveAll(o.id, { channel: 'phone' } as never);
    await until(() => queue.length === 1);
    await deliver();
    await addItem(o.id, { kind: 'labor', titleRu: 'Развал', titleEn: 'Wheel alignment', unitPriceFils: 10_000 } as never);
    await approveAll(o.id, { channel: 'phone' } as never);
    await until(() => queue.length === 1);
    lag = 40;
    await db.items.delete(line.id);
    await pause(500);
    expect(sums()).toContain('WHEEL ALIGNMENT');
    expect([queue.length, heldMarks().length]).toEqual([1, 1]);
  });

  it('«Позже» by hand, its expense deleted and put back — goes at that time, whatever is set for the rest', async () => {
    const { o } = await job();
    for (const on of [true, false]) {
      await saveWaAuto('boss', { on });
      const e = await spend({ scanned: true, orderId: o.id });
      expect(await sendExpenseToBoss(e.id)).toBe('ask');
      const at = Date.now() + 3_600_000;
      await sendAskedAt([...waAsks()], at);
      expect(queue).toHaveLength(1);
      const back = await removeEntry({ source: 'expense', id: e.id });
      await until(() => queue.length === 0);
      await restoreEntry(back);
      await until(() => queue.length === 1);
      expect(queue[0].after).toBe(at);
      expect(sums()).toContain('480.00');
      await calm();
      expect([queue.length, waAsks().length, (await expenseGoes(e.id))?.at]).toEqual([1, 0, at]);
      queue = [];
      resetMarks();
    }
  });

  it('sent by hand twice while the server still has it — one message', async () => {
    const { o } = await job();
    idle = true;
    const e = await spend({ orderId: o.id });
    await until(() => waAsks().length === 1);
    for (let i = 0; i < 2; i++) {
      await sendExpenseToBoss(e.id);
      await sendAsked([...waAsks()]);
    }
    expect(queue).toHaveLength(1);
  });

  it('an old job deleted and put back — nothing goes by itself: its «Готово» and its quote are not news', async () => {
    await saveWaAuto('work', { to: WORK });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.now() - 40 * 86_400_000);
    forgetLastNow();
    const { o, c } = await agreedJob();
    await setCustomerGroup(c.id, { chat: '120363000000000009@g.us', name: 'Fleet' });
    await approveAll(o.id, { channel: 'phone' } as never);
    await quickInvoice(o.id);
    vi.useRealTimers();
    await calm();
    resetWaAsks();
    await self('work.agreed', 'work.done', 'client.done', 'boss.estimate', 'boss.invoice');
    await restoreJob(await deleteJob(o.id, { withRecords: true }));
    await calm();
    await calm();
    expect([...queue, ...sent].map((x) => x.key)).toEqual([]);
  });

  it('a job deleted with no connection and put back — what is said of it anew is not taken off after', async () => {
    await saveWaAuto('wash', { to: WASH });
    await self('wash.on');
    const { o } = await job();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Car wash', unitPriceFils: 3000 });
    await until(() => queue.length === 1);
    away = true;
    const was = await deleteJob(o.id, { withRecords: true });
    await calm();
    away = false;
    await restoreJob(was);
    await calm();
    await doTodos();
    await doTodos();
    await calm();
    expect(queue.map((x) => x.key)).toEqual([`wash:${o.id}`]);
  });

  it('the invoice cancelled while «Готово» waits — nobody is told the car is ready; made anew — told', async () => {
    await saveWaAuto('work', { to: WORK });
    const { o, c } = await agreedJob();
    await setCustomerGroup(c.id, { chat: '120363000000000009@g.us', name: 'Fleet' });
    await self('work.done', 'client.done');
    await approveAll(o.id, { channel: 'phone' } as never);
    const inv = await quickInvoice(o.id);
    const ready = () => queue.filter((x) => /^(work|client):done/.test(x.key)).length;
    await until(() => ready() === 2);
    await issueCreditNote(inv.id, 'mistake');
    await until(() => ready() === 0);
    await calm();
    expect(waAsks().filter((a) => /^(work|client):done/.test(a.item.key))).toEqual([]);
    await quickInvoice(o.id);
    await until(() => ready() === 2);
  });

  it('a job deleted — its expense is not a news; its sum put right as well, before or after — it is', async () => {
    await self('boss.expense');
    for (const [i, when] of ['never', 'before', 'after'].entries()) {
      const { o } = await job(`100${i}`);
      const e = await spend({ orderId: o.id });
      await until(() => queue.length === 1);
      await deliver();
      away = true;
      if (when === 'before') await updateEntry({ source: 'expense', id: e.id }, { amountFils: 52_000 });
      await deleteJob(o.id);
      await calm();
      if (when === 'after') await updateEntry({ source: 'expense', id: e.id }, { amountFils: 52_000 });
      await calm();
      away = false;
      await doTodos();
      await calm();
      expect([when, queue.length]).toEqual([when, when === 'never' ? 0 : 1]);
      if (queue.length) expect(sums()).toContain('changed: 480.00 AED → 520.00 AED');
      queue = [];
      resetMarks();
    }
  });

  it('deleted, put back and deleted again with no connection — «cancelled» once, its sum once', async () => {
    await self('boss.expense');
    const e = await spend();
    await until(() => queue.length === 1);
    await deliver();
    away = true;
    await restoreEntry(await removeEntry({ source: 'expense', id: e.id }));
    await calm();
    await removeEntry({ source: 'expense', id: e.id });
    await calm();
    away = false;
    await doTodos();
    await until(() => queue.length === 1);
    expect(sums()).toContain('cancelled');
    expect(sums()).not.toContain('+');
    expect(queue[0].title).toContain('480.00');
  });

  it('the server’s clock ahead of the phone’s: what he was told by hand is not another’s newer word', async () => {
    const { o } = await job();
    ahead = 120_000;
    const e = await spend({ orderId: o.id });
    await until(() => waAsks().length === 1);
    await sendExpenseToBoss(e.id);
    await sendAsked([...waAsks()]);
    expect(await expenseTold(e.id)).toBe('told');
    await self('boss.expense');
    await updateEntry({ source: 'expense', id: e.id }, { note: 'Front left' } as never);
    await calm();
    await calm();
    expect([queue.length, sent.length, waAsks().length]).toEqual([0, 1, 0]);
  });
});

/* The last of all: the modules are read anew, those after it would hold others. */
describe('opened again', () => {
  it('the app closed in the middle of the hand-over — said when it is opened again, once', async () => {
    await self('boss.expense');
    slowPost = new Promise(() => undefined);
    await spend();
    await until(() => heldMarks().length === 1);
    expect(queue).toHaveLength(0);
    // Opened again: the same base and the same storage, nothing else left of it.
    slowPost = undefined;
    const name = db.name;
    vi.resetModules();
    const [d, wa, marks, door, asks] = [await import('../db/db'), await import('./whatsapp'), await import('./waSentMarks'), await import('./waSelf'), await import('./waConfirm')];
    await import('./waAuto');
    d.setDb(new d.GarageDB(name));
    wa.setWaTransport(played);
    await wa.refreshWa();
    expect(marks.heldMarks()).toHaveLength(1);
    await door.doTodos();
    expect(queue.map(words).join()).toContain('480.00');
    expect([queue.length, marks.heldMarks().length, asks.waAsks().length]).toEqual([1, 1, 0]);
    await door.doTodos();
    expect(queue).toHaveLength(1);
    d.db.close();
  });
});

describe('v1.139: the way the paper did not say, picked before the boss hears', () => {
  // (any without a month's limit: the ids are random, the first one had it now and then)
  const cat = async () => (await db.expenseCategories.filter((c) => !c.monthlyLimitFils).first())!.id;
  const spend = async () => addExpense({ date: dubaiDate(), categoryId: await cat(), amountFils: 48_000, vatFils: 0, method: 'cash', note: 'Test part', wayAsk: true });
  for (const mode of ['ask', 'self'] as const)
    it(`${mode === 'ask' ? 'in the review' : 'waiting for its time'}: «Cash?» becomes «Cash»`, async () => {
      await setSelfMode('boss.expense', mode);
      if (mode === 'self') await setSelfRule('boss.expense', { wait: 5 });
      const now = () => (mode === 'ask' ? waAsks().map((a) => words(a.item)) : queue.map(words)).join('\n');
      const e = await spend();
      await until(() => now().includes('Cash?'));
      await updateEntry({ source: 'expense', id: e.id }, { method: 'cash' });
      await until(() => /Cash(?!\?)/.test(now()) && !now().includes('Cash?'));
      expect(mode === 'ask' ? waAsks() : queue).toHaveLength(1);
    });
  it('its words put right by hand stay; a part in cash of a split — too; told already and asked to say again — it stays in the review', async () => {
    await setSelfMode('boss.expense', 'ask');
    const now = () => waAsks().map((a) => words(a.item)).join('\n');
    const e = await spend();
    await until(() => now().includes('Cash?'));
    const a = waAsks()[0]!;
    editAsk(a.id, { ...a.item, parts: a.item.parts.map((p) => (p.text ? { ...p, text: `${p.text}\nMine` } : { ...p, caption: `${p.caption}\nMine` })) });
    await updateEntry({ source: 'expense', id: e.id }, { method: 'cash' });
    await until(() => !now().includes('Cash?'));
    expect(now()).toContain('Mine');
    resetWaAsks();
    const s = await addExpense({ date: dubaiDate(), categoryId: await cat(), amountFils: 48_000, vatFils: 0, method: 'credit', parts: [{ method: 'credit', amountFils: 40_000 }, { method: 'cash', amountFils: 8_000 }], wayAsk: true });
    await until(() => now().includes('Cash? 80.00'));
    const cash = (await db.expenses.filter((x) => x.splitId === s.splitId && x.method === 'cash').first())!;
    await updateEntry({ source: 'expense', id: cash.id }, { method: 'cash' });
    await until(() => now().includes('Cash 80.00'));
    expect(waAsks()).toHaveLength(1);
  });
  it('part of it on another way: the question at the part in cash only', async () => {
    const e = await addExpense({ date: dubaiDate(), categoryId: await cat(), amountFils: 48_000, vatFils: 0, method: 'credit', parts: [{ method: 'credit', amountFils: 40_000 }, { method: 'cash', amountFils: 8_000 }], wayAsk: true });
    const parts = await db.expenses.filter((x) => x.splitId === e.splitId).toArray();
    expect(parts.map((p) => [p.method, !!p.wayAsk]).sort()).toEqual([['cash', true], ['credit', false]]);
  });
});
