import { SOON_DAYS } from './regularService';
import type { Task, TaskKind } from './today';
import type { WaAuto } from './waAuto';
import { clientsFrom, clientsHour, goesSelf, ruleOf, type SelfOp } from './waSelf';

/*
 * The customers' reminders that may go by themselves (v1.124, the owner, 24/12: «напоминания… после подтверждения… Это правильно, но…
 * добавить настройки, которые я сам могу отрегулировать, и в некоторых операциях… автоматическую отправку»): tomorrow's booking, a service
 * due, the Mulkiya, «Как машина?». The day finds them (domain/today.ts), «Зам» shows them, the person writes — as before; one put on
 * «Авто» is written by the app. A customer is not the owner's own chat: only what has just come due (what lay there before is the
 * person's), in the hours set for customers, one a day to each, and never to who waits for an answer or has a car here.
 * Not here, on purpose: a debt, a month's statement (the owner: «после проверки»), what was declined last time (an offer).
 */

const OP_OF: Partial<Record<TaskKind, SelfOp>> = { bookedTomorrow: 'remind.booking', service: 'remind.service', mulkiya: 'remind.mulkiya', followUp: 'remind.follow' };
export const remindOp = (kind: TaskKind): SelfOp | undefined => OP_OF[kind];

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
/** Later than this after it came due it is not said by itself any more (the app was closed for days): the person's. */
const FRESH: Record<string, number> = { 'remind.booking': 7 * 60 * MIN, 'remind.follow': 4 * DAY, 'remind.mulkiya': 14 * DAY, 'remind.service': 14 * DAY };
/** Left to itself for so long — not in «Зам» meanwhile; not gone by then (no connection, the day's number reached) — it is there. */
const LEFT: Record<string, number> = { 'remind.booking': 45 * MIN, 'remind.follow': DAY, 'remind.mulkiya': DAY, 'remind.service': DAY };
/** A booking made just now needs no reminder of itself. */
const JUST_BOOKED = 6 * 60 * MIN;
/** The same kind of message to the same customer — once in so long. */
export const REMIND_AGAIN = 7 * DAY;

/** What the day's task does not say of itself. */
export interface RemindFacts {
  company: boolean;
  /**
   * Not written to by the app at all: archived, no WhatsApp number, written to in Telegram, the job told to keep quiet; the car another's
   * now; a name missing that the words need (the garage's, the car's) — a person sees the hole, nobody looks here.
   */
  shut: boolean;
  /** The car is in the garage, or on its way there. */
  here: boolean;
  /** The job is a copy of another (one visit, two papers). */
  copy: boolean;
  /** Typed in after the fact (a job of last week, for the books): it never speaks for itself. */
  late?: boolean;
  /** When the job was made (a booking's). */
  made?: string;
}

/**
 * The cars of a service task with something that came due since it was put on «Авто» — each by its own day. A check-up (v1.169) is
 * nobody's service: an invitation, the person's to send.
 */
export function freshCars(task: Pick<Task, 'dues'>, since: string, now: number): string[] {
  const from = Math.max(Date.parse(since) || Infinity, now - FRESH['remind.service']);
  return [...new Set((task.dues ?? []).filter((d) => { if (d.key === 'check') return false; const at = Date.parse(d.dueAt) - SOON_DAYS * DAY; return at >= from && at <= now; }).map((d) => d.vehicleId))];
}

/** Is it the app's to write: put on «Авто», come due after that and not long ago, and nothing speaks against it. */
export function isSelfRemind(s: WaAuto, task: Task, f: RemindFacts, now: number): boolean {
  const op = remindOp(task.kind);
  if (!op || !goesSelf(s, op) || f.shut) return false;
  const rule = ruleOf(s, op);
  if ((f.company && !rule.company) || !rule.since) return false;
  if (op === 'remind.service') return freshCars(task, rule.since, now).length > 0;
  const at = Date.parse(task.at);
  if (at < Date.parse(rule.since) || now - at > FRESH[op]) return false;
  // (a copy: the same visit — its first job says it)
  if (op === 'remind.follow') return !f.here && !f.copy && !f.late;
  if (op === 'remind.booking') return !f.copy && (!f.made || at - Date.parse(f.made) >= JUST_BOOKED);
  return !f.here;
}

/** Its time has come. */
export const remindDue = (task: Pick<Task, 'at'>, now: number): boolean => Date.parse(task.at) <= now;

/**
 * When a booking's eve is said: from five, in the customers' hours, its wait gone. Handed to the server at any look of that day — the
 * server keeps it till then, though no device is open at five. No room for it in the hours set — nothing: the person's from the morning.
 */
export function eveAt(s: WaAuto, task: Pick<Task, 'at'>, now: number): number | undefined {
  const wait = ruleOf(s, 'remind.booking').wait * MIN;
  const five = Date.parse(task.at);
  const at = Math.max(now + wait, five, clientsFrom(s.self, five));
  return clientsHour(s.self, at) && at < five + 7 * 60 * MIN ? at : undefined;
}

/** Do the hours set for customers leave room for a booking's eve at all — with none it stays the person's, and the settings say so. */
export const eveFits = (s: WaAuto, today: string): boolean => {
  const at = `${today}T13:00:00.000Z`;
  return eveAt(s, { at }, Date.parse(at)) !== undefined;
};

/** Out of «Зам» for now: the app is about to write it (all of it — a company with a car of the person's own is shown). */
export function leftToSelf(s: WaAuto, task: Task, f: RemindFacts, now: number): boolean {
  if (!isSelfRemind(s, task, f, now)) return false;
  const op = remindOp(task.kind)!;
  if (op === 'remind.booking') return eveAt(s, task, now) !== undefined && now - Math.max(Date.parse(task.at), clientsFrom(s.self, now)) < LEFT[op];
  if (op !== 'remind.service') return now - Date.parse(task.at) < LEFT[op];
  const since = ruleOf(s, op).since;
  const cars = new Set((task.dues ?? []).map((d) => d.vehicleId));
  if (freshCars(task, since, now).length < cars.size) return false;
  // (a company's cars, one more every day: by the first of them that waits)
  const from = Math.max(Date.parse(since), now - FRESH[op]);
  const first = Math.min(...(task.dues ?? []).map((d) => Date.parse(d.dueAt) - SOON_DAYS * DAY).filter((at) => at >= from && at <= now));
  return now - first < LEFT[op];
}

const hash = (words: string): string => {
  let h = 5381;
  for (let i = 0; i < words.length; i++) h = ((h << 5) + h + words.charCodeAt(i)) >>> 0;
  return h.toString(36);
};
/**
 * Its key, the same on every device: once said — never again under it. A booking moved is another one; a service — by when it was last
 * done; `cars` — the cars of a service it is about.
 */
export function remindKey(task: Pick<Task, 'kind' | 'customerId' | 'orderId' | 'vehicleId' | 'expires' | 'dues'>, o: { bookedFor?: string; cars?: string[] } = {}): string {
  const of = `${remindOp(task.kind)!.replace('.', ':')}:${task.customerId}`;
  switch (task.kind) {
    case 'bookedTomorrow':
      return `${of}:${task.orderId}:${(o.bookedFor ?? '').slice(0, 16).replace(/[^0-9T]/g, '')}`;
    case 'mulkiya':
      return `${of}:${task.vehicleId}:${task.expires}`;
    case 'service':
      return `${of}:${hash((task.dues ?? []).filter((d) => !o.cars || o.cars.includes(d.vehicleId)).map((d) => `${d.vehicleId}/${d.key}/${d.lastAt ?? ''}`).sort().join('|'))}`;
    default:
      return `${of}:${task.orderId}`;
  }
}

/** The message logs' names of each (services/messages.ts) — how the garage knows it was said, by whatever way. */
export const REMIND_WORDS: Partial<Record<SelfOp, string[]>> = {
  'remind.booking': ['bookedTomorrow'],
  'remind.service': ['serviceNotice', 'serviceDueList', 'serviceDueKm', 'serviceDue'],
  'remind.mulkiya': ['mulkiyaDue'],
  'remind.follow': ['followUp', 'reviewRequest'],
};
/** One of these today — nothing more by itself to that customer today. */
export const TOLD_TODAY = [...Object.values(REMIND_WORDS).flat(), 'declinedOffer', 'debtReminder', 'statement'];
