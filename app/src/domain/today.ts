import { SOON_DAYS, type ServiceKey } from './regularService';
import { SERVICE_MIN_DAYS, type ServiceForecast } from './serviceDue';
import { overdue, type DebtTerm } from './debts';
import { addDays, dubaiDate, hoursBetween, nowIso, shiftDay } from './dates';
import { detailChips } from './lineDetail';
import type { Phase } from './flow';
import { isLate, isOpen, prioOf, todoMoment } from './todos';
import type { Order, OrderItem, Reminder, Todo, Vehicle } from './types';

/**
 * The day's to-do list across all the cars: what needs the manager now, read from the jobs' facts —
 * a car promised for today, a customer who has not answered, parts to order or to collect, a part to
 * return before the seller's deadline, work outside due back, a car ready and not collected, an overdue
 * debt, and the customers to write to (how is the car, time for a service). Nothing is typed in — but the manager's
 * own reminders (v0.74): what he set for himself is due here on its day. v0.74 too: a car booked for today.
 */
export type TaskKind = 'promised' | 'answer' | 'order' | 'pickup' | 'returnBy' | 'outsource' | 'collect' | 'debt' | 'followUp' | 'service' | 'booked' | 'reminder' | 'declined' | 'bookedTomorrow' | 'mulkiya' | 'reply' | 'statement' | 'todo';
/** The kinds that are a message to the customer (a tap opens it, ready; × — not needed). */
export const CUSTOMER_KINDS: TaskKind[] = ['followUp', 'service', 'declined', 'bookedTomorrow', 'mulkiya', 'statement'];

export interface Task {
  kind: TaskKind;
  /** Unique within the list. */
  key: string;
  orderId?: string;
  vehicleId: string;
  customerId: string;
  /** The moment it is about — when it is due, or since when it waits; the list goes by it. */
  at: string;
  /** Past its time: shown in red, first. */
  late: boolean;
  /** How many lines (parts to order or to collect). */
  count?: number;
  /** The line it is about (a part to return, work outside). */
  itemId?: string;
  supplierId?: string;
  amountFils?: number;
  /** v1.53: a customer on account — the month whose term this debt task is about (YYYY-MM); `count` — its jobs. */
  month?: string;
  /** v1.136: a company's statement — the first month it is from, when months before this one are still owed (YYYY-MM). */
  from?: string;
  /** A service by the mileage (audit 27/11): the car's mileage now as its pace says, and at its last service. */
  kmNow?: number;
  kmAt?: number;
  /** The Mulkiya's expiry it is about (YYYY-MM-DD). */
  expires?: string;
  /** A reminder: its record and its words. v1.49: a customer who waits for an answer — their words. */
  reminderId?: string;
  text?: string;
  /** v1.49 (AI audit Н11): the customer's chat that waits for the garage's answer, and their name. */
  chat?: string;
  who?: string;
  /** v1.16, a service due: what (by its day, the earliest first), and the cars (a company's, several — `count` of them). */
  services?: ServiceKey[];
  vehicleIds?: string[];
  dues?: { vehicleId: string; key: ServiceKey; dueAt: string; lastAt?: string; lastKm?: number }[];
  /** v1.19: when the car was last serviced here (the message says it). */
  lastAt?: string;
  /** v1.64: a thing to do of the day — its record; it has its own time (the phone is told then, alone). */
  todoId?: string;
  timed?: boolean;
  /** v1.74: a thing to do that matters most (domain/todos.ts `prioOf`) — first of its section, with a flag; one that can wait — last. */
  important?: boolean;
  minor?: boolean;
}

/** A thing to do as one of the day's (v1.64) — «Все дела» makes one of a thing of another day too (v1.108). */
export function todoTask(x: Todo, now: string): Task {
  const prio = prioOf(x);
  return {
    kind: 'todo',
    key: `todo:${x.id}`,
    vehicleId: '',
    customerId: '',
    at: todoMoment(x),
    late: isLate(x, now),
    todoId: x.id,
    text: x.text,
    ...(x.at ? { timed: true } : {}),
    ...(x.from ? { chat: x.from.chat, who: x.from.who || x.from.name } : {}),
    ...(prio === 'high' ? { important: true } : prio === 'low' ? { minor: true } : {}),
  };
}

export interface OpenJob {
  order: Pick<Order, 'id' | 'vehicleId' | 'customerId' | 'promisedReadyAt' | 'stageChangedAt' | 'bookedFor'> & Partial<Pick<Order, 'bookingRemindedAt' | 'bookingRemindedFor' | 'stage' | 'copyOf'>>;
  phase: Phase;
  /** The customer can be written to (a booking reminded the evening before). */
  hasPhone?: boolean;
  items: OrderItem[];
  /** When the lines waiting for the customer's answer were sent (the oldest). */
  waitingSince?: string;
  /** v1.139: a copy whose car left with its original — nothing to collect. */
  carLeft?: boolean;
  /** v1.154.1: no car of it here — that, or «Машины нет» said by hand: nobody is waited for to collect it. */
  carAway?: boolean;
}

export interface PastJob {
  order: Pick<Order, 'id' | 'vehicleId' | 'customerId' | 'closedAt' | 'outcome' | 'followedUpAt' | 'imported'> & Partial<Pick<Order, 'declinedOfferedAt' | 'copyOf' | 'notifyOff' | 'createdAt' | 'backdated'>>;
  items: Pick<OrderItem, 'titleEn' | 'titleRu' | 'kind' | 'approvalState'>[];
  /** The customer can be written to. */
  hasPhone: boolean;
  /** Audit 27/11: the next service by the car's mileage (domain/serviceDue.ts), when its visits tell its pace. */
  km?: ServiceForecast;
}

/** A car's regular services due (v1.16): its customer reachable, the car not in the garage now. */
export interface ServiceCarDue {
  vehicleId: string;
  customerId: string;
  /** Its last job (a car alone opens its message from it). */
  orderId?: string;
  /** A company: one line for all its cars. */
  company: boolean;
  due: { key: ServiceKey; dueAt: string; kmAt?: number; kmNow?: number; lastAt?: string; lastKm?: number }[];
}

export interface TodayInput {
  open: OpenJob[];
  /** Closed jobs (the app's and the history carried over). */
  past: PastJob[];
  vehicles: Map<string, Pick<Vehicle, 'id' | 'serviceRemindedAt'> & Partial<Pick<Vehicle, 'regExpires' | 'regRemindedFor'>>>;
  warnHours: number;
  alertHours: number;
  /**
   * What customers owe, by its terms (v1.136, domain/debts.ts `debtTerms`): a customer on account (v1.53) — one thing a month, not one a
   * car by the days signed on each paper; another — a thing a job. Not read off the jobs on the board: those put in the archive owe too.
   */
  debts?: DebtTerm[];
  /** The manager's own reminders (v0.74), not done yet. */
  reminders?: Pick<Reminder, 'id' | 'text' | 'at' | 'orderId' | 'doneAt'>[];
  /**
   * v1.16: the cars' regular services due within the week and not told (services/regularService.ts) — in place of the oil
   * half a year after (the rule before v1.16, kept for a list made without them).
   */
  service?: ServiceCarDue[];
  /**
   * v1.49 (AI audit Н11): customers whose last WhatsApp message waits for the garage's answer (services/customerWaiting.ts — the
   * chats as they are now, the rules of `needsAnswer`): since its time; late after an hour.
   */
  waiting?: WaitingIn[];
  /** v1.58: the companies with invoices issued this month (services/today.ts `loadStatementsDue`) — Monday's «Выписка за месяц». */
  statements?: StatementDue[];
  /** v1.64: the day's things to do (from WhatsApp, or typed) — those due today or without a day, and the late ones. */
  todos?: Todo[];
  now?: string;
}

/** A company's invoices of this month, for its Monday statement (v1.58). */
export interface StatementDue {
  customerId: string;
  /** YYYY-MM — the month of the invoices. */
  month: string;
  /** How many invoices in force, and their sum — with what is still owed of the months before (v1.136). */
  count: number;
  totalFils: number;
  /** v1.136: the first month before this one still owed (YYYY-MM) — the statement is from it. */
  from?: string;
  /** …and the last month with an invoice on it, when none is of this month. */
  to?: string;
  /** The Monday its statement was last sent or put aside (`Customer.statementSentFor`). */
  sentFor?: string;
}

/** The Monday of the week of a day (YYYY-MM-DD). */
export function mondayOf(day: string): string {
  return shiftDay(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
}
/** Monday's statement shows from 8:00 Dubai. */
const STATEMENT_AT_UTC = 'T04:00:00.000Z';

/**
 * v1.58 (the owner 09/12: «для инвойсов компании каждый понедельник… рекомендует отправить в группу компании клиента инвойсы
 * стейтмент за текущий месяц, но не сразу, а после проверки»): every Monday, each company with invoices issued this month — one
 * line «Выписка за месяц»; it stays the week until sent (after the manager looked at it in the statement's sheet) or put aside.
 * Nothing goes by itself.
 */
export function statementTasks(list: StatementDue[], today: string): Task[] {
  const monday = mondayOf(today);
  return list
    .filter((s) => s.count > 0 && s.month === today.slice(0, 7) && s.sentFor !== monday)
    .map((s) => ({ kind: 'statement' as const, key: `statement:${s.customerId}:${monday}`, vehicleId: '', customerId: s.customerId, at: `${monday}${STATEMENT_AT_UTC}`, late: false, month: s.to ?? s.month, ...(s.from ? { from: s.from } : {}), count: s.count, amountFils: s.totalFils }));
}

export interface WaitingIn {
  chat: string;
  msgId: string;
  customerId: string;
  who: string;
  orderId?: string;
  vehicleId?: string;
  /** Their message's time (ISO) and its words (a voice message — ''). */
  at: string;
  text: string;
}
/** A customer waiting this long for an answer is late. */
export const REPLY_LATE_HOURS = 1;

/** Ask "how is the car?" this many days after it left, and not after the second week. */
export const FOLLOW_UP_DAYS = 3;
const FOLLOW_UP_UNTIL = 14;
/** An oil service is due again after about half a year (not reminded after more than a year). */
export const SERVICE_DAYS = 180;
export const SERVICE_UNTIL = 400;
/** Audit 27/11: the customer reminded of the Mulkiya's expiry this many days before it, and not after this many days past it. */
export const MULKIYA_AHEAD = 14;
export const MULKIYA_AFTER = 30;
/** Audit 27/11: what the customer declined on the car's last visit — offered again this many days after (not after `DECLINED_UNTIL`). */
export const DECLINED_DAYS = 30;
export const DECLINED_UNTIL = 60;
/** The customer reminded of a booking the day before, from this hour (Dubai). */
const BOOKED_EVE_UTC = 'T13:00:00.000Z';
/** A part's return deadline shows this many days ahead. */
const RETURN_AHEAD = 2;
/** …a used one a day earlier (v1.113, A19): it is to be put on and tried before it can go back. */
const RETURN_AHEAD_USED = 3;

const OIL = /\boil\b|масл/i;
/** A job that was an oil service (the reminder for the next one). */
export function wasOilService(items: PastJob['items']): boolean {
  return items.some((i) => i.kind !== 'discount' && i.approvalState === 'approved' && OIL.test(`${i.titleEn ?? ''} ${i.titleRu ?? ''}`));
}

/** The lines the customer said no to (a discount is not work): what can be offered again. */
export function declinedLines<T extends Pick<OrderItem, 'kind' | 'approvalState'>>(items: T[]): T[] {
  return items.filter((i) => i.kind !== 'discount' && i.kind !== 'fee' && i.approvalState === 'declined');
}

const working: Phase[] = ['look', 'price', 'wait', 'work'];

export function todayTasks(input: TodayInput): Task[] {
  const now = input.now ?? nowIso();
  const today = dubaiDate(now);
  const tasks: Task[] = [];
  const openVehicles = new Set<string>();
  const hereAgain = new Set<string>();
  for (const j of input.open) {
    const o = j.order;
    openVehicles.add(o.vehicleId);
    // (gone already, a copy's car gone with the first paper too — `carLeft` — not here)
    if (!j.carLeft && o.stage !== 'delivered') hereAgain.add(o.vehicleId);
    const base = { orderId: o.id, vehicleId: o.vehicleId, customerId: o.customerId };
    const since = (at: string) => hoursBetween(at, now);
    // A booking tomorrow (audit 27/11): the customer reminded the day before — a message ready, from 17:00 Dubai.
    if (j.phase === 'booked' && o.bookedFor && j.hasPhone && !(o.bookingRemindedAt && (o.bookingRemindedFor ?? o.bookedFor) === o.bookedFor) && dubaiDate(o.bookedFor) === shiftDay(today, 1))
      tasks.push({ ...base, kind: 'bookedTomorrow', key: `bookedTomorrow:${o.id}`, at: `${today}${BOOKED_EVE_UTC}`, late: false });
    // A car booked for today (v0.74): due at its time; its time gone and the car not here — late.
    if (j.phase === 'booked' && o.bookedFor && dubaiDate(o.bookedFor) <= today) tasks.push({ ...base, kind: 'booked', key: `booked:${o.id}`, at: o.bookedFor, late: o.bookedFor < now });
    if (o.promisedReadyAt && !j.carLeft && working.includes(j.phase) && dubaiDate(o.promisedReadyAt) <= today)
      tasks.push({ ...base, kind: 'promised', key: `promised:${o.id}`, at: o.promisedReadyAt, late: o.promisedReadyAt < now });
    // (v1.126, №146: a booked car's quote is waited for too)
    if ((j.phase === 'wait' || j.phase === 'booked') && j.waitingSince && since(j.waitingSince) >= input.warnHours)
      tasks.push({ ...base, kind: 'answer', key: `answer:${o.id}`, at: j.waitingSince, late: since(j.waitingSince) >= input.alertHours });
    // A price not told yet is no task of its own (v0.81, the user's brief: «убрать автоматические уведомления «Нужно
    // отправить цену»… напоминание — только по явному действию для конкретного заказа»): the job says it itself (its quote
    // «not sent»), a reminder is set on the job by hand.
    // v1.52.1 (the status audit 05/12, С4 — the owner: «привозим в тот же день»): no «Заказать запчасти» / «Забрать запчасти» —
    // read off states nobody kept («Заказано» marked 12 times in three weeks), they said what was not so.
    // A bought part not fitted yet, the seller's return deadline close: return it or decide.
    for (const i of j.items) {
      // (v1.52.1: its return terms are set only for a part bought — no state of buying needed for it)
      if (i.kind !== 'part' || !i.returnBy || i.noReturn || i.done) continue;
      if (i.returnBy > shiftDay(today, detailChips(i.detail).kind === 'used' ? RETURN_AHEAD_USED : RETURN_AHEAD)) continue;
      tasks.push({ ...base, kind: 'returnBy', key: `return:${i.id}`, at: `${i.returnBy}T00:00:00.000Z`, late: i.returnBy < today, itemId: i.id, supplierId: i.supplierId });
    }
    // Work outside due back.
    for (const i of j.items) {
      const out = i.outsource;
      if (!out || out.state !== 'out' || i.approvalState === 'declined' || i.approvalState === 'cancelled') continue;
      const day = out.dueAt ?? (out.sentAt ? dubaiDate(addDays(out.sentAt, 1)) : today);
      if (day > today) continue;
      tasks.push({ ...base, kind: 'outsource', key: `outsource:${i.id}`, at: `${day}T00:00:00.000Z`, late: day < today, itemId: i.id, supplierId: out.supplierId });
    }
    // Ready and not collected for a day — a car still here (v1.54, the status audit З8: a car gone, its invoice changed by a credit
    // note and paid, came back as «Готова · ждёт»).
    if ((j.phase === 'out' || j.phase === 'pay') && o.stage !== 'delivered' && !j.carLeft && !j.carAway && since(o.stageChangedAt) >= input.alertHours)
      tasks.push({ ...base, kind: 'collect', key: `collect:${o.id}`, at: o.stageChangedAt, late: since(o.stageChangedAt) >= input.alertHours * 3 });
  }

  // Debts — from their term on: «срок сегодня», then overdue. A month on account (v1.53) opens the customer's months page.
  for (const d of input.debts ?? []) {
    if (d.due > today || d.dueFils <= 0) continue;
    const said = { kind: 'debt' as const, ...(d.orderId ? { orderId: d.orderId } : {}), customerId: d.customerId, at: `${d.due}T00:00:00.000Z`, late: overdue(d.due, today), amountFils: d.dueFils };
    if (d.month) tasks.push({ ...said, key: `debt:m:${d.customerId}:${d.month}`, vehicleId: '', month: d.month, count: d.count });
    else tasks.push({ ...said, key: `debt:${d.debtId ?? d.orderId}`, vehicleId: d.vehicleId ?? '' });
  }

  // What the manager set for himself (v0.74): from its day on, until it is done; its time gone — late.
  for (const w of input.waiting ?? [])
    tasks.push({ kind: 'reply', key: `reply:${w.chat}:${w.msgId}`, orderId: w.orderId, vehicleId: w.vehicleId ?? '', customerId: w.customerId, at: w.at, late: hoursBetween(w.at, now) >= REPLY_LATE_HOURS, chat: w.chat, who: w.who, text: w.text });
  for (const r of input.reminders ?? []) {
    if (r.doneAt || dubaiDate(r.at) > today) continue;
    tasks.push({ kind: 'reminder', key: `reminder:${r.id}`, orderId: r.orderId, vehicleId: '', customerId: '', at: r.at, late: r.at <= now, reminderId: r.id, text: r.text });
  }
  // v1.64: the day's things to do — from their day on (none — at once), until done or taken off; their time gone — late.
  // v1.74: what can wait («Не срочно») and has no day — only on «Дела», not here and not in the phone's plan of the day.
  for (const x of input.todos ?? []) {
    if (!isOpen(x) || (x.day && x.day > today)) continue;
    if (prioOf(x) === 'low' && !x.day) continue;
    tasks.push(todoTask(x, now));
  }

  // "How is the car?" a few days after it left (the app's own jobs, repaired, with a phone to write to).
  const daysAgo = (iso: string) => hoursBetween(iso, now) / 24;
  const last = new Map<string, PastJob>();
  const lastDone = new Map<string, PastJob>();
  const asked = new Map<string, string>();
  for (const p of input.past) {
    const o = p.order;
    const prev = last.get(o.vehicleId);
    if (o.closedAt && (!prev || (prev.order.closedAt ?? '') < o.closedAt)) last.set(o.vehicleId, p);
    // (v1.169: the last repaired — the same visit's refused work, on a paper of its own, is not it)
    if (o.closedAt && o.outcome === 'completed' && (lastDone.get(o.vehicleId)?.order.closedAt ?? '') < o.closedAt) lastDone.set(o.vehicleId, p);
    if (o.followedUpAt && (asked.get(o.vehicleId) ?? '') < o.followedUpAt) asked.set(o.vehicleId, o.followedUpAt);
  }
  // v1.169 (№15): once a car — about its last visit, not while it is here again or on its way; asked after it left (a job's copy, the
  // same visit) — not again.
  for (const p of input.past) {
    const o = p.order;
    if (hereAgain.has(o.vehicleId) || lastDone.get(o.vehicleId) !== p || (asked.get(o.vehicleId) ?? '') > (o.closedAt ?? '')) continue;
    if (!o.closedAt || o.imported || o.followedUpAt || o.outcome !== 'completed' || !p.hasPhone) continue;
    const d = daysAgo(o.closedAt);
    if (d < FOLLOW_UP_DAYS || d > FOLLOW_UP_UNTIL) continue;
    tasks.push({ kind: 'followUp', key: `followUp:${o.id}`, orderId: o.id, vehicleId: o.vehicleId, customerId: o.customerId, at: addDays(o.closedAt, FOLLOW_UP_DAYS), late: false });
  }

  // Time for the next oil service: the car's last job was one, about half a year ago, and it is not here now.
  if (input.service) tasks.push(...serviceTasks(input.service, openVehicles));
  else for (const [vehicleId, p] of last) {
    const o = p.order;
    if (!o.closedAt || openVehicles.has(vehicleId) || !p.hasPhone || !wasOilService(p.items)) continue;
    const d = daysAgo(o.closedAt);
    // Half a year — or sooner, when the car's mileage says its next 10 000 km come first (audit 27/11).
    const byTime = addDays(o.closedAt, SERVICE_DAYS);
    const byKm = p.km && p.km.dueAt < byTime ? p.km : undefined;
    const due = byKm?.dueAt ?? byTime;
    if (now < due || d < SERVICE_MIN_DAYS || d > SERVICE_UNTIL) continue;
    const reminded = input.vehicles.get(vehicleId)?.serviceRemindedAt;
    if (reminded && reminded > o.closedAt) continue;
    tasks.push({ kind: 'service', key: `service:${vehicleId}`, orderId: o.id, vehicleId, customerId: o.customerId, at: due, late: false, lastAt: o.closedAt, ...(byKm ? { kmNow: byKm.nowKm, kmAt: byKm.atKm } : {}) });
  }

  // Audit 27/11: the Mulkiya runs out — the customer reminded two weeks before (until a month after), once for that day;
  // the garage offers the check before the test.
  for (const [vehicleId, p] of last) {
    const v = input.vehicles.get(vehicleId);
    const exp = v?.regExpires;
    if (!exp || openVehicles.has(vehicleId) || !p.hasPhone || v.regRemindedFor === exp) continue;
    const days = (Date.parse(`${exp}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000;
    if (days > MULKIYA_AHEAD || days < -MULKIYA_AFTER) continue;
    tasks.push({ kind: 'mulkiya', key: `mulkiya:${vehicleId}`, orderId: p.order.id, vehicleId, customerId: p.order.customerId, at: new Date(Date.parse(`${exp}T05:00:00Z`) - MULKIYA_AHEAD * 86_400_000).toISOString(), late: days < 0, expires: exp });
  }

  // Audit 27/11: the lines declined on the car's last visit, offered again a month later (the car not here, not offered yet).
  for (const [vehicleId, p] of last) {
    const o = p.order;
    if (!o.closedAt || o.imported || o.declinedOfferedAt || openVehicles.has(vehicleId) || !p.hasPhone) continue;
    const d = daysAgo(o.closedAt);
    if (d < DECLINED_DAYS || d > DECLINED_UNTIL) continue;
    const n = declinedLines(p.items).length;
    if (n) tasks.push({ kind: 'declined', key: `declined:${o.id}`, orderId: o.id, vehicleId, customerId: o.customerId, at: addDays(o.closedAt, DECLINED_DAYS), late: false, count: n });
  }

  if (input.statements) tasks.push(...statementTasks(input.statements, today));

  // Late first, then by time; the customers to write to after the cars on the ground; v1.74 — an important thing to do first of its
  // section, one that can wait last.
  const rank = (t: Task) => (t.late ? 0 : CUSTOMER_KINDS.includes(t.kind) ? 2 : 1);
  const weight = (t: Task) => (t.important ? 0 : t.minor ? 2 : 1);
  return tasks.sort((a, b) => rank(a) - rank(b) || weight(a) - weight(b) || a.at.localeCompare(b.at));
}

/**
 * v1.16: the regular services due as «Сегодня» lines — a week before the first of them: a company's cars as one line (its cars
 * and what each is due for — the manager sends one message for them all), another customer's car on its own.
 */
export function serviceTasks(list: ServiceCarDue[], here: Set<string> = new Set()): Task[] {
  const by = new Map<string, ServiceCarDue[]>();
  for (const c of list) if (c.due.length && !here.has(c.vehicleId)) by.set(c.customerId, [...(by.get(c.customerId) ?? []), c]);
  const out: Task[] = [];
  for (const [customerId, cars] of by) {
    const dues = cars.flatMap((c) => c.due.map((d) => ({ vehicleId: c.vehicleId, key: d.key, dueAt: d.dueAt, ...(d.lastAt ? { lastAt: d.lastAt } : {}), ...(d.lastKm ? { lastKm: d.lastKm } : {}) }))).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
    const services = [...new Set(dues.map((d) => d.key))];
    const at = new Date(Date.parse(dues[0].dueAt) - SOON_DAYS * 86_400_000).toISOString();
    const vehicleIds = cars.map((c) => c.vehicleId);
    if (cars[0].company || cars.length > 1) out.push({ kind: 'service', key: `service:c:${customerId}`, vehicleId: '', customerId, at, late: false, count: cars.length, services, vehicleIds, dues });
    else {
      const km = cars[0].due.find((d) => d.kmAt && d.kmNow);
      out.push({ kind: 'service', key: `service:${cars[0].vehicleId}`, orderId: cars[0].orderId, vehicleId: cars[0].vehicleId, customerId, at, late: false, count: 1, services, vehicleIds, dues, ...(km ? { kmAt: km.kmAt, kmNow: km.kmNow } : {}) });
    }
  }
  return out;
}
