import { db } from '../db/db';
import { dubaiDate } from '../domain/dates';
import { eveAt, isSelfRemind, leftToSelf, REMIND_AGAIN, remindDue, remindKey, remindOp, REMIND_WORDS, TOLD_TODAY, freshCars, type RemindFacts } from '../domain/remind';
import type { Task, TaskKind } from '../domain/today';
import { waAutoOf, type WaAuto } from '../domain/waAuto';
import { clientsHour, clientsUntil, goesSelf, mayGoSelf, REMIND_OPS, ruleOf, type SelfOp } from '../domain/waSelf';
import { waDigits } from '../domain/whatsapp';
import { snoozedNow } from '../ui/todaySnooze';
import { claimOnce, claimWork, releaseClaim } from './claim';
import { readWaiting, WAIT_MS } from './customerWaiting';
import { carName, customerOf, loadDay, vehicleOf, type Day } from './day';
import { serviceNoticeItem } from './regularService';
import { getSettings } from './settings';
import { SyncError } from './sync/api';
import { onDataChanged, recordsFresh } from './sync/engine';
import { tasksFor } from './today';
import { keepSentToday, todayItems, todayMessageOf } from './todayBatch';
import { waAsks } from './waConfirm';
import { outboxStatus, pullBackWa, type OutItem } from './waOutbox';
import { byHand, claimWeek, clearUnsure, dropReminders, goingSelf, handKey, isRemindKey, keepRemind, madeAnew, onTodo, remindDay, remindSoon, remindWeek, say, stopSoon, takenByHand, triedReminds, undoByHand, waitingThere } from './waSelf';
import { ensureChats, refreshWa, subscribeWa, waCan, waStore, type OutboxFace } from './whatsapp';

/*
 * The customers' reminders put on «Авто» (v1.124; what may go — domain/remind.ts): looked at every ten minutes by whichever device of
 * the garage is open — the first that asks the server for one has it (services/claim.ts), nobody else says it. Handed over through the
 * one door (`say`, services/waSelf.ts): it waits its time on the server, seen in «Автоматизация», taken off there with a tap. Once only,
 * whatever became of it: taken off by hand, or no such number in WhatsApp — it is the person's again, in «Зам».
 */

/** So many at a look: customers are written to one after another, not all at once. */
const AT_ONCE = 3;
const EVERY = 10 * 60_000;
const KINDS: TaskKind[] = ['bookedTomorrow', 'mulkiya', 'service', 'followUp'];

/** What the day knows of a task's customer, car and job. */
export function remindFacts(day: Day, task: Task): RemindFacts {
  const c = customerOf(day, task);
  const v = task.vehicleId ? vehicleOf(day, task) : undefined;
  const o = day.byOrder.get(task.orderId ?? '')?.order ?? day.past.past.find((p) => p.order.id === task.orderId)?.order;
  return {
    company: c?.type === 'company',
    shut:
      !c ||
      !!c.archivedAt ||
      c.preferredChannel === 'telegram' ||
      !!o?.notifyOff ||
      !(waDigits(c.whatsapp || c.phone) || (task.kind === 'service' && c.waGroup?.chat)) ||
      // (the car sold: the Mulkiya is its new owner's)
      (task.kind === 'mulkiya' && !!v && v.customerId !== task.customerId) ||
      // (the words name the garage and the car)
      !day.settings.name?.trim() ||
      (!!task.vehicleId && !carName(v)),
    here: !!task.vehicleId && day.bundles.some((b) => b.vehicle.id === task.vehicleId),
    copy: !!o?.copyOf,
    late: !!o?.backdated,
    ...(o?.createdAt ? { made: o.createdAt } : {}),
  };
}

/** The tasks of the day «Зам» and the day's plan do not say: the app is about to write them itself, or has just written. */
export function leftToApp(day: Day, tasks: Task[], now: string): Set<string> {
  const s = waAutoOf(day.settings.waAuto);
  if (!waCan() || !REMIND_OPS.some((op) => !!s.self.ops[op])) return new Set();
  const at = Date.parse(now);
  const its = (x: Task) => onWay(day, x) || (canSay(remindOp(x.kind)!) && leftToSelf(s, x, remindFacts(day, x), at) && !gaveUp(day, x));
  return new Set(tasks.filter((x) => remindOp(x.kind) && its(x)).map((x) => x.key));
}
/**
 * «Tomorrow at ten» left on a computer switched off for the night is wrong in the morning: a booking goes by itself only through a server
 * that does not send it late (`until`); before that — the person's.
 */
const canSay = (op: SelfOp) => {
  const st = waStore().status;
  // (known not to be linked: nobody would send it)
  return st ? !!st.linked && !!st.later && (op !== 'remind.booking' || !!st.until) : op !== 'remind.booking';
};
const stateOf = (key: string) => waStore().outbox[key];
/** It went — and nothing else was said after it: a booking told as ten, then as two, and put back to ten is not told. */
function went(day: Day, task: Task, f: Pick<OutboxFace, 'state' | 'at'> | undefined): boolean {
  const told = task.kind === 'bookedTomorrow' ? day.byOrder.get(task.orderId ?? '')?.order.bookingRemindedAt : undefined;
  return f?.state === 'sent' && !(told && (f.at ?? 0) < Date.parse(told));
}
/** Handed over or gone — from here, or from another device (what the last look saw on the server): not the person's any more. */
function onWay(day: Day, task: Task): boolean {
  const key = keyOf(day, task, Date.now());
  return goingSelf((k) => k === key).length > 0 || ['queued', 'sending'].includes(stateOf(key)?.state ?? '') || went(day, task, stateOf(key));
}
const OVER = ['failed', 'dropped'];
/** Tried, and not on its way: taken off by hand on whichever device, or it could not go — shown. */
function gaveUp(day: Day, task: Task): boolean {
  const key = keyOf(day, task, Date.now());
  return [...OVER, 'sent'].includes(stateOf(key)?.state ?? '') || triedReminds().some((x) => x.key === key);
}
const keyOf = (day: Day, task: Task, now: number): string =>
  remindKey(task, {
    bookedFor: day.byOrder.get(task.orderId ?? '')?.order.bookedFor,
    ...(task.kind === 'service' ? { cars: freshCars(task, ruleOf(waAutoOf(day.settings.waAuto), 'remind.service').since, now) } : {}),
  });

/**
 * Being written by hand («Написать всем») — or, `off`, put off, not needed: the app leaves them alone. Gives back what «Отменить» does.
 */
export function writtenByHand(day: Day, tasks: Task[], off = false): () => void {
  const now = Date.now();
  // (one on its way at the tap goes again; one taken off by hand before it stays the person's)
  const was = triedReminds().filter((t) => !goingSelf((k) => k === t.key).length);
  const mine = tasks.filter((x) => remindOp(x.kind)).map((x) => ({ op: remindOp(x.kind)!, customerId: x.customerId, key: keyOf(day, x, now) }));
  for (const x of mine) void byHand(x.customerId, x.op, x.key, off).catch(() => undefined);
  return () => mine.forEach((x) => undoByHand(x.customerId, x.op, x.key, was));
}

const remindTasks = (day: Day) => tasksFor(day.bundles, day.past, new Date().toISOString(), [], undefined, [], []).filter((x) => KINDS.includes(x.kind));
/** How many of an operation wait for the person now — not the app's to write (the settings say it beside the switch). */
export async function waitingReminds(): Promise<Partial<Record<SelfOp, number>>> {
  const out: Partial<Record<SelfOp, number>> = {};
  const now = Date.now();
  const day = await loadDay();
  const s = waAutoOf(day.settings.waAuto);
  for (const x of remindTasks(day)) if (remindDue(x, now) && !isSelfRemind(s, x, remindFacts(day, x), now)) out[remindOp(x.kind)!] = (out[remindOp(x.kind)!] ?? 0) + 1;
  return out;
}

async function itemOf(day: Day, task: Task, cars: string[]): Promise<OutItem | undefined> {
  // (a company's or several cars — one message of them all; to its own group, where it has one)
  if (task.kind === 'service' && !task.vehicleId) return serviceNoticeItem(task.customerId, cars);
  const m = todayMessageOf(day, task);
  return m && todayItems([m], dubaiDate())[0];
}

/** What went to this customer: is it too soon for one more. */
async function toldLately(customerId: string, op: SelfOp, now: number): Promise<boolean> {
  const today = dubaiDate();
  const said = await db.messages.where('customerId').equals(customerId).toArray();
  if (said.some((m) => (TOLD_TODAY.includes(m.template) && dubaiDate(m.createdAt) === today) || (REMIND_WORDS[op]!.includes(m.template) && now - Date.parse(m.createdAt) < REMIND_AGAIN))) return true;
  // (what was handed over, or written by hand, and is not in the log yet)
  const same = [`${op.replace('.', ':')}:`, handKey(op, customerId)];
  return triedReminds().some((x) => x.customerId === customerId && !x.off && ((!x.key.startsWith('remind:booking:') && dubaiDate(new Date(x.at)) === today) || (now - x.at < REMIND_AGAIN && same.some((k) => x.key.startsWith(k)))));
}

/** Whose last word in WhatsApp waits for the garage's answer — just written too: «the noise is back» is not answered with «how is the car?». */
async function asking(now: number): Promise<Set<string>> {
  await ensureChats();
  return new Set((await readWaiting(now + WAIT_MS)).map((w) => w.customerId));
}
/** Its card made by hand waits for «Отправить». */
const cardOf = (x: Task) => waAsks().some(({ item: { today } }) => today?.kind === x.kind && today.customerId === x.customerId && (x.kind === 'service' || today.orderId === x.orderId));

/**
 * What another device handed over went, and that device is closed: nobody wrote it down — the thing would be back in «Зам», and written by
 * hand a second time. Written here, a while after (that device's own word comes first, if it is open).
 */
async function settleOthers(day: Day, due: { x: Task; op: SelfOp; key: string }[], faces: Map<string, OutboxFace>, s: WaAuto, now: number): Promise<void> {
  for (const { x, op, key } of due) {
    const f = faces.get(key);
    if (!went(day, x, f) || now - (f!.at || now) < 10 * 60_000 || goingSelf((k) => k === key).length || !(await claimOnce(`told:${key}`))) continue;
    const made = await itemOf(day, x, op === 'remind.service' ? freshCars(x, ruleOf(s, op).since, now) : []);
    if (made) await keepSentToday([{ ...made, key, self: op }]);
  }
}

/** One of the day's number — of the garage, not of a phone: two devices looking at once do not say twice as many. */
async function takeSlot(today: string, max: number): Promise<number | undefined> {
  const mine = new Set(triedReminds().filter((x) => x.slot !== undefined && dubaiDate(new Date(x.at)) === today).map((x) => x.slot));
  for (let n = 0; n < max; n++) if (!mine.has(n) && (await claimOnce(`remind:slot:${today}:${n}`))) return n;
  return undefined;
}

/** Where these stand on the server (so many at a time: they are asked in the address). */
async function facesOf(keys: string[]): Promise<Map<string, OutboxFace>> {
  const out = new Map<string, OutboxFace>();
  for (let i = 0; i < keys.length; i += 40) for (const f of (await outboxStatus(keys.slice(i, i + 40))).items) out.set(f.key, f);
  return out;
}
/** Another device has it, and the server has nothing of it — since when: it may be being handed over this moment. */
const refused = new Map<string, number>();

/** A look at the day: what has come due and is the app's to write — handed over. How many. */
export async function remindNow(): Promise<number> {
  if (!waCan()) return 0;
  const set = (x: WaAuto) => REMIND_OPS.filter((op) => !!x.self.ops[op]);
  if (!set(waAutoOf((await getSettings()).waAuto)).length) return 0;
  if (!waStore().status) await refreshWa().catch(() => undefined);
  const st = waStore().status;
  if (!st?.linked || !st.later || !(await recordsFresh())) return 0;
  // One whose answer from the server was lost: taken back, or written down as gone.
  await clearUnsure(isRemindKey);
  const now = Date.now();
  const day = await loadDay();
  // (as they are after the sync: the hours may have been changed on another device while this one slept)
  const s = waAutoOf(day.settings.waAuto);
  // What was handed over may have gone — and been switched off, paused since: written down all the same.
  const on: WaAuto = { ...s, self: { ...s.self, paused: false, ops: Object.fromEntries(set(s).map((op) => [op, { ...s.self.ops[op]!, on: true }])) } };
  const all = remindTasks(day)
    .map((x) => ({ x, op: remindOp(x.kind)!, key: keyOf(day, x, now) }))
    .filter(({ x, op }) => !!s.self.ops[op] && (x.kind === 'bookedTomorrow' || remindDue(x, now)) && isSelfRemind(on, x, remindFacts(day, x), now));
  if (!all.length) return 0;
  const before = new Map(all.map(({ key }) => [key, stateOf(key)?.state]));
  const faces = await facesOf(all.map((d) => d.key));
  await settleOthers(day, all, faces, s, now);
  const off = snoozedNow(now);
  let due = all
    .filter(({ x, op, key }) => goesSelf(s, op) && canSay(op) && !off.has(x.key) && !cardOf(x) && !triedReminds().some((t) => t.key === key))
    .filter(({ x, op }) => (op === 'remind.booking' ? !!eveAt(s, x, now) : clientsHour(s.self, now, ruleOf(s, op).wait)))
    .sort((a, b) => KINDS.indexOf(a.x.kind) - KINDS.indexOf(b.x.kind) || a.x.at.localeCompare(b.x.at));
  if (!due.length) return 0;
  // Who waits for the garage's answer is not written to over it; of the booking — all the same.
  const asks = await asking(now);
  due = due.filter(({ x, op }) => op === 'remind.booking' || !asks.has(x.customerId));
  const today = dubaiDate();
  let n = 0;
  for (const { x, op, key } of due) {
    if (n >= AT_ONCE) break;
    const own = op !== 'remind.booking';
    if (own && (await toldLately(x.customerId, op, now))) continue;
    const made = await itemOf(day, x, op === 'remind.service' ? freshCars(x, ruleOf(s, op).since, now) : []);
    const words = made?.parts.map((p) => p.text ?? '').join('\n') ?? '';
    if (!made || !mayGoSelf(s, op, { words, paper: false, groups: [] })) continue;
    // The first device that asks has this message for good, the customer for today and the thing for a week, one of the day's number.
    const whose = await claimWork(key);
    if (whose !== 'mine') {
      // (taken off there, not gone, or an old word of a booking moved twice: the person's here too)
      const f = faces.get(key)?.state ?? 'none';
      if (whose === 'taken' && !['queued', 'sending'].includes(f)) {
        const since = refused.get(key) ?? now;
        refused.set(key, since);
        if (OVER.includes(before.get(key) ?? '') || OVER.includes(f) || (f === 'sent' && !went(day, x, faces.get(key))) || now - since >= 9 * 60_000) keepRemind({ key, at: now, customerId: x.customerId, off: true });
      }
      continue;
    }
    const slot = own ? await takeSlot(today, s.self.clients.max) : undefined;
    if (own && (slot === undefined || !(await claimOnce(remindDay(x.customerId))) || !(await claimOnce(remindWeek(op, x.customerId, today))))) {
      await releaseClaim(key, false);
      continue;
    }
    const there = (await outboxStatus([key])).items.find((f) => f.key === key);
    if (there && there.state !== 'none') {
      keepRemind({ key, at: there.at || now, customerId: x.customerId });
      continue;
    }
    const from = op === 'remind.booking' ? eveAt(s, x, now) : undefined;
    const after = Math.max(from ?? 0, now + ruleOf(s, op).wait * 60_000);
    const end = clientsUntil(s.self, after);
    const r = await say(op, { ...made, key }, { face: made.title, still: () => stands(key, { ...made, after, until: end }), until: end, ...(from ? { from } : {}) });
    keepRemind({ key, at: Date.now(), customerId: x.customerId, ...(slot === undefined ? {} : { slot }) });
    if (own && r.state !== 'none') remindSoon(`week:${op}:${x.customerId}`, 0);
    if (r.state === 'queued' || r.state === 'sent') n++;
  }
  return n;
}

/**
 * Is this one still so: the booking where it was, the car not here, nobody wrote it by hand, not paused; to the same number or group; at an
 * hour customers are written to. `to` — what is known of the one that waits (of another device's — its group and its time only).
 */
async function stands(key: string, to: { chat?: string; phone?: string; after?: number; until?: number }, asks?: Set<string>): Promise<boolean> {
  const day = await loadDay();
  const s = waAutoOf(day.settings.waAuto);
  const now = Date.now();
  const x = remindTasks(day).find((y) => keyOf(day, y, now) === key && isSelfRemind(s, y, remindFacts(day, y), now));
  if (!x || cardOf(x) || (x.kind !== 'bookedTomorrow' && asks?.has(x.customerId))) return false;
  const when = Math.max(to.after ?? 0, now);
  if ((to.after && !clientsHour(s.self, when)) || (to.until && to.until > clientsUntil(s.self, when) + 60_000)) return false;
  const c = customerOf(day, x)!;
  const group = x.kind === 'service' && !x.vehicleId ? c.waGroup?.chat : undefined;
  if (group !== (to.chat?.endsWith('@g.us') ? to.chat : undefined)) return false;
  return !to.phone || !!group || waDigits(to.phone) === waDigits(c.whatsapp || c.phone);
}

/**
 * All that waits to go, looked at again: what is not so any more is off the queue — this device's own first (no connection needed), then
 * what another one handed over (it may be closed). Not reached — it throws, and is tried again (services/waSelf.ts `remindSoon`).
 */
export async function checkWaiting(): Promise<void> {
  const s = waAutoOf((await getSettings()).waAuto);
  if (!REMIND_OPS.some((op) => !!s.self.ops[op])) return;
  const asks = await asking(Date.now()).catch(() => undefined);
  const own = goingSelf(isRemindKey).map((m) => m.item);
  for (const it of own) {
    if (await stands(it.key, it, asks)) continue;
    await stopSoon([it.key]);
    // (so again later — the booking put back — it may go)
    madeAnew([it.key]);
  }
  if (!waCan()) return;
  const rest = await waitingThere((key) => isRemindKey(key) && !own.some((it) => it.key === key));
  if (!rest.length) return;
  // (another device's is judged only by the garage as it is now)
  if (!(await recordsFresh())) throw new SyncError(0, 'not in step with the garage yet');
  for (const f of rest) if (!(await stands(f.key, f, asks))) await pullBackWa(f.key);
}
onTodo('reminds', async (rest, _h, at) => {
  if (rest === 'check') return checkWaiting();
  // (`new:<customer>`; `week|hand|off:<op>:<customer>[:<key>]`)
  const [what, a, b, ...key] = rest.split(':');
  if (what === 'new') return dropReminders(a, REMIND_OPS, { anew: true });
  return what === 'week' ? claimWeek(a as SelfOp, b, at) : takenByHand(what === 'off', a as SelfOp, b, key.join(':'), at);
});

/** One of them waits to go — handed over here, or by another device (the server's word: that one may be closed by now). */
const waits = () => goingSelf(isRemindKey).length > 0 || Object.values(waStore().outbox).some((f) => isRemindKey(f.key) && f.state === 'queued');

let looking = false;
let lastLook = 0;
async function look() {
  if (looking) return;
  looking = true;
  lastLook = Date.now();
  if (waits()) remindSoon('check', 0);
  try {
    await remindNow();
  } catch {
    // no connection, or not so any more: the next look
  } finally {
    looking = false;
  }
}
let started = false;
/** While the app is open: a look a minute after the start, then every ten; and when it is taken up again. */
export function startRemindSelf(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  setTimeout(() => void look(), 60_000);
  setInterval(() => void look(), EVERY);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastLook > EVERY) setTimeout(() => void look(), 8000);
  });
  // While one of them waits (a booking's — from the morning): something came from another device, the customer wrote — looked at again,
  // not at each of a hundred words. (The chats only: the check itself asks the server's queue, and would call itself for ever.)
  let timer: ReturnType<typeof setTimeout> | undefined;
  const again = () => {
    if (timer || !waits()) return;
    timer = setTimeout(() => ((timer = undefined), remindSoon('check', 0)), 15_000);
  };
  onDataChanged(again);
  let { chats } = waStore();
  subscribeWa(() => {
    if (waStore().chats === chats) return;
    ({ chats } = waStore());
    again();
  });
}
