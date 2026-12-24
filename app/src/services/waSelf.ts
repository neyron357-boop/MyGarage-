import { dubaiDate, shiftDay } from '../domain/dates';
import { waAutoOf, type WaAuto } from '../domain/waAuto';
import { chatOf, goesSelf, mayGoSelf, opOfKey, ruleOf, selfAt, SELF_OLD_DAYS, SELF_SUMS, type SelfOp } from '../domain/waSelf';
import { liveQuery } from 'dexie';
import { db, uid } from '../db/db';
import { AppError } from './errors';
import { getSettings } from './settings';
import { SyncError } from './sync/api';
import { recordsFresh } from './sync/engine';
import { jobUnsure } from './sync/numbers';
import { askToSend, forgetAsks, waAsks } from './waConfirm';
import { holdWa, outboxStatus, pullBackWa, queueWa, stopLater, type OutItem } from './waOutbox';
import { remakeParts } from './waRemake';
import { forgetMark, handedOver, handOver, heldMarks, holdMarks, markTook, settleMarks, type HeldMark } from './waSentMarks';
import { refreshWa, waCan, waStore, type OutboxFace } from './whatsapp';

/*
 * The one door a message goes through by itself (v1.122, the owner, 24/12: «в некоторых операциях чтобы мог добавить автоматическую
 * отправку… которую я сам могу отрегулировать»; the rules — domain/waSelf.ts). `say`: the operation is on «Сама» and nothing speaks
 * against it — handed to the garage's server to go at its time (its wait, the quiet hours), the app may be closed by then; else — into
 * «Проверить и отправить», as everything was before. Never lost between the two: what could not go comes back for a look with why.
 * What was to be said and was not handed over yet (the app closed, no connection) is kept as a thing to do (`later`) and made anew —
 * from what is so then, not from what was so.
 */

const settingsNow = async (): Promise<WaAuto> => waAutoOf((await getSettings()).waAuto);

/** On the server's list, one that goes by itself is told by the sign before its name (the app shows it as an icon). */
export const SELF_SIGN = '⚡ ';

/** Kept on this device (its room used up: not kept — never an error in the middle of a sending). */
const put = (key: string, value: string) => {
  try {
    globalThis.localStorage?.setItem(key, value);
  } catch {
    // nothing more to do
  }
};

/* ---------- The server's clock ---------- */

const CLOCK = 'mygarage.wa.skew';
/** How far the server's clock is ahead of this device's, ms (it is the server that waits): seen by its answers. */
const skew = () => Number(globalThis.localStorage?.getItem(CLOCK)) || 0;
function seeClock(face: OutboxFace | undefined, sentAt: number) {
  // (its `after` is said back only of a copy the server has just taken: an older one's time is not its clock now)
  if (!face?.at || !face.after || face.state !== 'queued') return;
  const d = face.at - (sentAt + Date.now()) / 2;
  if (Math.abs(d) > 24 * 60 * 60_000) return;
  put(CLOCK, String(Math.abs(d) > 5000 ? Math.round(d) : 0));
}

/* ---------- The door ---------- */

/** So many of one operation in so long is not a day's work: an import, a mistake — the rest waits for a look. */
const MANY = { n: 10, ms: 2 * 60_000 };
const lately = new Map<SelfOp, Map<string, number>>();
function tooMany(op: SelfOp, key: string): boolean {
  const now = Date.now();
  const at = new Map([...(lately.get(op) ?? [])].filter(([, t]) => now - t < MANY.ms));
  lately.set(op, at);
  // (tried again — no connection — is the same one)
  if (at.has(key)) return false;
  if (at.size >= MANY.n) return true;
  at.set(key, now);
  return false;
}
/** Tests. */
export function resetSelf() {
  lately.clear();
  globalThis.localStorage?.removeItem(TODO);
  globalThis.localStorage?.removeItem(UNSURE);
  globalThis.localStorage?.removeItem(OTHERS);
  globalThis.localStorage?.removeItem(CLOCK);
}

/** What happened longer ago than this is told only after a look: a car «in» yesterday, money — the day after. */
const tooOld = (op: SelfOp, made: number) => Date.now() - made > (op.startsWith('boss.') ? 24 : 3) * 60 * 60_000;

/*
 * Handed over, and no answer yet: lost on the way (the connection dropped, the app closed in the middle of it) — the server may have it, or
 * not. Written before it is handed over, off once the server has it. Before anything more is said under it, it is taken back: else the
 * server keeps the first words, and the ones put right since never reach him.
 */
const UNSURE = 'mygarage.wa.self.unsure';
interface Unsure {
  key: string;
  at: number;
  /** What it means, once it is known to have gone. */
  item: HeldMark['item'];
}
const readUnsure = (): Unsure[] => {
  try {
    return (JSON.parse(globalThis.localStorage?.getItem(UNSURE) ?? '[]') as Unsure[]).filter((u) => !!u.item);
  } catch {
    return [];
  }
};
const writeUnsure = (list: Unsure[]) => put(UNSURE, JSON.stringify(list.slice(-100)));
export const unsureKeys = (mine: (key: string) => boolean): string[] => readUnsure().map((u) => u.key).filter(mine);
const sureOf = (key: string) => readUnsure().some((x) => x.key === key) && writeUnsure(readUnsure().filter((x) => x.key !== key));
/**
 * Stopped before its time: whatever of it is on the server's queue — off it. `sent` — too late (one whose answer was lost and that went all
 * the same: what it means is written); `none` — the server has nothing under this key. One being handed over this moment is waited for:
 * the server did not know it yet, «none» was taken for «stopped» — and it went.
 */
export async function stopSelf(key: string): Promise<'back' | 'sent' | 'none'> {
  await handedOver(key);
  const r = await pullBackWa(key);
  const u = readUnsure().find((x) => x.key === key);
  sureOf(key);
  if (r !== 'sent') forgetMark(key);
  else if (u) await holdMarks([{ ...u.item, parts: [] }], [{ key, state: 'sent' }]);
  return r;
}
/** Those whose answer was lost, asked about now: went, or taken back. */
export async function clearUnsure(mine: (key: string) => boolean): Promise<(Unsure & { went: boolean })[]> {
  const out: (Unsure & { went: boolean })[] = [];
  for (const u of readUnsure().filter((x) => mine(x.key))) {
    await handedOver(u.key);
    if (readUnsure().some((x) => x.key === u.key)) out.push({ ...u, went: (await stopSelf(u.key)) === 'sent' });
  }
  return out;
}

export interface SayOpts {
  /** What it is, in a line, for the list of what waits («480.00 AED · Al Noor Auto»). */
  face?: string;
  fils?: number;
  /** The record's own day (YYYY-MM-DD). */
  day?: string;
  /** At least so long, minutes (a receipt with no job yet). */
  wait?: number;
  /** When it happened (ms). */
  made?: number;
  /** For a look whatever is set (a job typed in after the fact). */
  look?: boolean;
  /** Its job: a number only guessed (made with no connection) is not said by itself — it may be another car's. */
  job?: string;
  /** Only made again (the paper stamped paid meanwhile): it goes when it was to go. */
  keep?: number;
  /** Asked once more as it is handed over: is it still so (the job, its lines)? Not — made anew from what is. */
  still?: () => Promise<boolean>;
}

/** A message the app prepared by itself: goes by itself, or waits for a look — as its operation is set. */
export async function say(op: SelfOp, item: OutItem, x: SayOpts = {}): Promise<{ key: string; state: string }> {
  const s = await settingsNow();
  const ask = async () => {
    // One of it may be on the server's queue (its answer lost; the mode put back, all of it paused since): off it — seen here, it is not to
    // go by itself too.
    if (unsureKeys((k) => k === item.key).length || goingSelf((k) => k === item.key).length) {
      const r = await stopSelf(item.key).catch(() => {
        stopLater(item.key);
        sureOf(item.key);
        forgetMark(item.key);
        return 'back' as const;
      });
      if (r === 'sent') return { key: item.key, state: 'sent' };
    }
    return (await queueWa([item], { auto: true }))[0];
  };
  if (!waCan() || !goesSelf(s, op) || x.look) return ask();
  const rule = ruleOf(s, op);
  if (rule.over && SELF_SUMS.includes(op) && (x.fils ?? 0) > rule.over) return ask();
  if ((x.day && x.day < shiftDay(dubaiDate(), -SELF_OLD_DAYS)) || (x.made && tooOld(op, x.made))) return ask();
  const groups = op.startsWith('boss.') ? (await db.customers.filter((c) => !!c.waGroup).toArray()).map((c) => c.waGroup!.chat) : [];
  if (!mayGoSelf(s, op, { chat: item.chat, words: item.parts.map((p) => p.text ?? p.caption ?? '').join('\n'), paper: item.parts.some((p) => !!p.data || !!p.remake), groups })) return ask();
  if (!waStore().status) await refreshWa().catch(() => undefined);
  const st = waStore().status;
  // Not linked — nobody would send it for days; a server that keeps no message for its time would send it at once.
  if (!st?.linked || !st.later) return ask();
  // (its words are made anew, with the number it has then)
  const job = x.job ?? item.note?.orderId;
  if (job && jobUnsure(job)) throw new SyncError(0, 'the job’s number is not sure yet');
  const parts = await remakeParts(item.parts);
  if (parts.some((p) => p.lost)) return ask();
  if (tooMany(op, item.key)) return ask();
  // Never two of one key: the server keeps the first, whatever comes under it after.
  if ((await stopSelf(item.key)) === 'sent') return { key: item.key, state: 'sent' };
  const r = await handOver(item.key, async () => {
    const now = Date.now();
    const at = x.keep ? Math.max(x.keep, now + 60_000) : selfAt({ night: rule.night, wait: Math.max(rule.wait, x.wait ?? 0) }, s.self, now);
    const waits = at > now + 1000;
    const v = now;
    const it: OutItem = { ...item, parts, self: op, ...(item.boss ? { boss: { ...item.boss, v } } : {}), ...(item.told ? { told: { ...item.told, v } } : {}), ...(waits ? { after: at } : {}) };
    // What it means is kept before it is handed over: the app closed in between loses nothing — asked about when it is opened.
    const { parts: _parts, ...mark } = it;
    writeUnsure([...readUnsure().filter((u) => u.key !== item.key), { key: item.key, at: now, item: { ...mark, parts: [] } }]);
    await holdMarks([it]);
    const not = () => (sureOf(item.key), forgetMark(item.key));
    // Its paper took seconds to make: paused, another chat picked, its line taken off meanwhile — what was changed before its mark was held
    // did not find it to stop; what is changed after does.
    const s2 = await settingsNow();
    if (!goesSelf(s2, op)) return void not();
    if ((op.startsWith('client.') ? (await groupOf(item.note?.orderId))?.chat : chatOf(s2, op)) !== item.chat || (x.still && !(await x.still()))) {
      not();
      throw new SyncError(0, 'not so any more: made anew');
    }
    try {
      const [r] = await queueWa([{ ...it, title: SELF_SIGN + (x.face || item.title || ''), ...(waits ? { after: at + skew() } : {}) }], { confirmed: true, strict: true });
      sureOf(item.key);
      const face = waStore().outbox[item.key];
      markTook(item.key, face?.at);
      seeClock(face, now);
      forgetAsks(waAsks().filter((a) => a.item.key === item.key).map((a) => a.id));
      await settleMarks([{ key: item.key, state: r.state as OutboxFace['state'] }]);
      return r;
    } catch (e) {
      forgetMark(item.key);
      // The server refused the message itself (too large): a look. Out of reach — the caller's thing to do stays, and what is not sure.
      if (e instanceof SyncError && e.status >= 400 && e.status < 500 && e.status !== 401 && e.status !== 409) return void sureOf(item.key);
      throw e;
    }
  });
  return r ?? ask();
}

/** Is it on its way by itself: handed over here, not gone as far as this device knows. */
export const goingSelf = (mine: (key: string) => boolean) => heldMarks().filter((m) => !m.failed && !!m.item.self && mine(m.item.key));

/** Stopped, whatever the connection: not reached now — first of all when it is back. */
export async function stopSoon(keys: string[]): Promise<void> {
  await Promise.all([...new Set(keys)].map((key) => stopSelf(key).catch(() => (stopLater(key), sureOf(key), forgetMark(key)))));
}

/** …and back for a look (the pause, a mode put back, another chat picked). */
async function backToAsk(key: string, to?: { chat: string; name: string }): Promise<void> {
  const m = heldMarks().find((x) => x.item.key === key);
  if (!m || (await stopSelf(key)) === 'sent') return;
  // (another chat picked meanwhile — it is that one's; a report's title ends with the chat's name)
  const moved = to && to.chat !== m.item.chat ? { chat: to.chat, title: m.item.title?.includes(' · ') ? m.item.title.replace(/ · [^·]*$/, () => ` · ${to.name}`) : to.name } : {};
  askToSend([{ ...m.item, ...moved, parts: m.item.parts ?? [], after: undefined, self: undefined }], { auto: true });
}

/** A company's own group, as its card says now. */
const groupOf = async (orderId: string | undefined) => {
  const o = orderId ? await db.orders.get(orderId) : undefined;
  return (o && (await db.customers.get(o.customerId)))?.waGroup;
};

/**
 * The settings changed — here or on another device: what waits for its time and is not to go by itself any more (all paused, the mode
 * put back, another chat) comes back for a look; its chat's new words are made by the person's tap. Not reached — looked at again
 * (`doTodos`): nothing goes behind a pause because it was tapped with no connection.
 */
export async function reviewWaiting(): Promise<void> {
  if (!goingSelf(() => true).length) return;
  const s = await settingsNow();
  // (all at once: one still being handed over is waited for, the rest are not to go meanwhile)
  await Promise.all(
    goingSelf(() => true).map(async (m) => {
      const op = m.item.self!;
      const own = op.startsWith('client.');
      const to = own ? await groupOf(m.item.note?.orderId) : { boss: s.boss, work: s.work, wash: s.wash }[op.split('.')[0] as 'boss' | 'work' | 'wash'].to;
      if (goesSelf(s, op) && (own ? to?.chat === m.item.chat : !to || to.chat === m.item.chat)) return;
      await backToAsk(m.item.key, to).catch(() => undefined);
    }),
  );
}

const OTHERS = 'mygarage.wa.self.others';
/** What waits on the server to go by itself under these keys, whichever device handed it over. */
export async function waitingThere(mine: (key: string) => boolean): Promise<OutboxFace[]> {
  return (await outboxStatus()).items.filter((f) => (f.state === 'queued' || f.state === 'held') && !!f.title?.startsWith(SELF_SIGN.trim()) && mine(f.key));
}
/** What is made again when a message of this key was taken off the queue. */
export function todoOfKey(key: string): string | undefined {
  const [a, b, id] = key.split(':');
  if (a === 'wash') return `wash:${b}`;
  if (a === 'boss') return b === 'invoice' || b === 'estimate' ? `${b}:${id}` : b === 'daily' ? `daily:${id}` : `money:${b}:${id}`;
  if (b === 'done') return `ready:${id}`;
  return b === 'checkin' ? `checkin:${id}` : b === 'agreed' || b === 'added' ? `agreed:${id}` : undefined;
}
/** Is what it tells of on this device: it can be made anew here. */
async function known(todo: string): Promise<boolean> {
  const [kind, a, b] = todo.split(':');
  if (kind === 'daily') return true;
  if (kind === 'money' && a === 'expense') return !!(await db.expenses.get(b)) || !!(await db.expenses.filter((x) => x.splitId === b).first());
  const table = kind === 'money' ? (a === 'payment' ? db.payments : db.incomes) : kind === 'invoice' ? db.invoices : kind === 'estimate' ? db.versions : db.orders;
  return !!(await table.get(kind === 'money' ? b : a));
}
/**
 * What another device handed over — it may be closed, its marks are its own: off the queue as well, and prepared here for a look. What
 * cannot be made anew here (its record is gone, or not here yet) is held on the server: not sent, and for a look on the device it is of.
 */
async function reviewOthers(): Promise<void> {
  await recordsFresh();
  const s = await settingsNow();
  const own = new Set(heldMarks().map((m) => m.item.key));
  for (const f of await waitingThere((key) => !own.has(key))) {
    if (f.state === 'held') continue;
    const op = opOfKey(f.key);
    if (!op || (goesSelf(s, op) && (op.startsWith('client.') || f.chat === chatOf(s, op)))) continue;
    const id = todoOfKey(f.key);
    if (!id || f.key.includes(':x:') || !(await known(id))) {
      await holdWa(f.key).catch(() => undefined);
      continue;
    }
    if ((await pullBackWa(f.key)) !== 'back') continue;
    keepTodo(id, id.startsWith('money:') ? { created: f.key.split(':').length === 3, again: true } : undefined);
    void doTodo(id);
  }
}
/** The settings were changed on this device: everything that waits is looked at. */
export function settingsChanged(): void {
  void settingsNow()
    .then((s) => Object.keys(s.self.ops).length > 0 && put(OTHERS, '1'))
    .then(lookAgain)
    .catch(() => undefined);
}
async function lookAgain(): Promise<void> {
  await reviewWaiting();
  if (!globalThis.localStorage?.getItem(OTHERS) || !waCan()) return;
  await reviewOthers();
  globalThis.localStorage?.removeItem(OTHERS);
}

/* ---------- To be said, not handed over yet ---------- */

const TODO = 'mygarage.wa.self.todo';
interface Todo {
  id: string;
  at: number;
  /** Written anew each time it is heard: said while it was being heard again — said once more. */
  v?: string;
  /** What was known when it was heard (JSON). */
  h?: unknown;
  /** Not before (its photo, the rest of the agreement is awaited). */
  from?: number;
  /** Tries that ended in an error of this device's own. */
  n?: number;
}
const TRIES = 30;
type Doer = (rest: string, h: unknown, at: number) => Promise<unknown>;
const doers = new Map<string, Doer>();
/** Who says it: by the word before the first «:» of its id. */
export function onTodo(kind: string, fn: Doer) {
  doers.set(kind, fn);
}
const readTodo = (): Todo[] => {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(TODO) ?? '[]') as Todo[];
  } catch {
    return [];
  }
};
const writeTodo = (list: Todo[]) => put(TODO, JSON.stringify(list.slice(-200)));
/** Kept until it is said (the app may be closed before): written at once, as it is heard. `born` — when it happened, if not now. */
export function keepTodo(id: string, h?: unknown, ms = 0, born?: number) {
  const had = readTodo().find((x) => x.id === id);
  writeTodo([...readTodo().filter((x) => x.id !== id), { id, at: Math.min(had?.at ?? Date.now(), born || Infinity), v: uid().slice(0, 8), h: h ?? had?.h, ...(ms ? { from: Date.now() + ms } : {}) }]);
}
/** What was heard of it before, not said yet. */
export const todoOf = (id: string): unknown => readTodo().find((x) => x.id === id)?.h;
export const dropTodo = (id: string) => {
  if (readTodo().some((x) => x.id === id)) writeTodo(readTodo().filter((x) => x.id !== id));
};

const chains = new Map<string, Promise<unknown>>();
/** One at a time for the same thing: said by itself, sent by a tap. */
export function inChain<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const run = (chains.get(id) ?? Promise.resolve()).catch(() => undefined).then(fn);
  chains.set(id, run);
  const done = () => void (chains.get(id) === run && chains.delete(id));
  run.then(done, done);
  return run;
}
/**
 * Said now. Not said — no connection, the phone's base lost while the app was away, anything but «there is nothing to say it of» — it
 * stays to be said.
 */
export function doTodo(id: string, h?: unknown): Promise<void> {
  const [kind] = id.split(':');
  return inChain(id, async () => {
    const kept = readTodo().find((x) => x.id === id);
    try {
      await doers.get(kind)?.(id.slice(kind.length + 1), h ?? kept?.h, kept?.at ?? Date.now());
    } catch (e) {
      const away = e instanceof SyncError && (e.status === 0 || e.status === 401 || e.status === 409 || e.status >= 500);
      const n = (kept?.n ?? 0) + (away ? 0 : 1);
      if (kept && !(e instanceof AppError) && n < TRIES) {
        if (!away) writeTodo(readTodo().map((x) => (x.id === id ? { ...x, n } : x)));
        return;
      }
    }
    // (heard again while it was being said — said again)
    if (kept && readTodo().find((x) => x.id === id)?.v === kept.v) dropTodo(id);
  });
}

let retrying = false;
/** What was left to be said (the app opened again, the connection back). */
export async function doTodos(): Promise<void> {
  if (retrying || !waCan()) return;
  retrying = true;
  try {
    // (a pause tapped with no connection first of all)
    await lookAgain().catch(() => undefined);
    for (const x of readTodo()) if (!x.from || x.from <= Date.now()) await doTodo(x.id);
  } finally {
    retrying = false;
  }
}

let started = false;
export function startSelf() {
  if (started || typeof window === 'undefined') return;
  started = true;
  setTimeout(() => void doTodos(), 6000);
  setInterval(() => void doTodos(), 60_000);
  // Paused, a mode put back or another chat picked on another device: what waits here is stopped too.
  let was: string | undefined;
  liveQuery(async () => JSON.stringify((await getSettings()).waAuto ?? {})).subscribe({
    next: (now) => {
      if (was !== undefined && was !== now) void reviewWaiting().catch(() => undefined);
      was = now;
    },
    error: () => undefined,
  });
  window.addEventListener('online', () => void doTodos());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void doTodos());
}
