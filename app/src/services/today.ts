import { db, recordsOf } from '../db/db';
import type { WaitingIn } from '../domain/today';
import { waitingNow } from './customerWaiting';
import { addDays, dubaiDate, dubaiTime, formatDate, hoursBetween, nowIso } from '../domain/dates';
import { isAwaitingClient, itemTitle } from '../domain/items';
import { debtTerms, type Debtor } from '../domain/debts';
import { declinedLines, DECLINED_DAYS, DECLINED_UNTIL, FOLLOW_UP_DAYS, mondayOf, SERVICE_DAYS, SERVICE_UNTIL, todayTasks, type OpenJob, type PastJob, type ServiceCarDue, type StatementDue, type Task } from '../domain/today';
import { loadServicePlan, noticeTo, serviceChecks, serviceSaid, untold, type CarService } from './regularService';
import type { Customer, Lang, Order, Reminder, Todo, Vehicle } from '../domain/types';
import { formatKm } from '../domain/odometer';
import { serviceForecast, SERVICE_MIN_DAYS, type KmPoint, type ServiceForecast } from '../domain/serviceDue';
import type { SimpleTemplate } from './messages';
import { DEBTOR_TABLES, loadDebtors } from './debts';
import { mileageOfJob } from './mileage';
import { keptRead } from './tableCache';
import { phaseOf, statusOf } from './flow';
import type { OrderBundle } from './orders';

/** What the Today list needs from a job on the board. */
export function openJobOf(b: OrderBundle): OpenJob {
  const waiting = b.items.filter(isAwaitingClient);
  let since: string | undefined;
  for (const i of waiting) {
    const v = b.versions.find((x) => x.id === i.lastVersionId);
    if (v && (!since || v.sentAt < since)) since = v.sentAt;
  }
  const status = statusOf(b);
  return {
    order: b.order,
    phase: phaseOf(b),
    items: b.items,
    waitingSince: since,
    hasPhone: !!(b.customer?.phone || b.customer?.whatsapp),
    ...(status.left ? { carLeft: true } : {}),
    ...(status.where === 'away' ? { carAway: true } : {}),
  };
}

/**
 * The jobs that already left, for the customers to write to: those closed in the last weeks ("how is
 * the car?") and each car's last job (time for the next service). History from Eaglecart counts for
 * the service, not for "how is the car".
 */
export async function loadPast(now = nowIso()): Promise<{ past: PastJob[]; vehicles: Map<string, Vehicle>; customers: Map<string, Customer>; service: ServiceCarDue[]; statements: StatementDue[]; owing: Debtor[] }> {
  const closed = await db.orders.where('stage').equals('closed').toArray();
  const since = addDays(now, -420);
  const recent = closed.filter((o) => (o.closedAt ?? o.updatedAt) >= since);
  // The lines tell one thing only — whether a car's last job was an oil service, half a year to a year ago (the
  // reminder, `todayTasks`): only those jobs' lines are read (v0.37; "how is the car?" needs none), a day either side
  // of that time.
  const last = new Map<string, Order>();
  for (const o of recent) {
    const prev = last.get(o.vehicleId);
    if (o.closedAt && (!prev || (prev.closedAt ?? '') < o.closedAt)) last.set(o.vehicleId, o);
  }
  // The next service by the mileage (audit 27/11, domain/serviceDue.ts): each car's pace from the mileage of its visits.
  const points = new Map<string, KmPoint[]>();
  for (const o of closed) {
    const km = mileageOfJob(o);
    if (km !== undefined) points.set(o.vehicleId, [...(points.get(o.vehicleId) ?? []), { at: o.arrivedAt || o.createdAt, km }]);
  }
  const kmOf = new Map<string, ServiceForecast>();
  for (const o of last.values()) {
    const km = mileageOfJob(o);
    const f = km === undefined ? undefined : serviceForecast(points.get(o.vehicleId) ?? [], { at: o.closedAt!, km }, now);
    if (f) kmOf.set(o.id, f);
  }
  const wanted = [...last.values()].filter((o) => {
    const days = hoursBetween(o.closedAt!, now) / 24;
    // …and (audit 27/11) a month after, for the lines declined on it; and the service due sooner by the mileage.
    const byKm = kmOf.get(o.id);
    return (days >= SERVICE_DAYS - 1 && days <= SERVICE_UNTIL + 1) || (days >= DECLINED_DAYS - 1 && days <= DECLINED_UNTIL + 1) || (!!byKm && byKm.dueAt <= now && days >= SERVICE_MIN_DAYS - 1);
  });
  // v1.136 (the audit 30/12, №9): what customers owe — as «Долги» has it, the jobs in the archive and the invoices from before the app too.
  const owes = owingNow();
  const [items, customers, vehicles, plan, statements, owing] = await Promise.all([
    wanted.length ? db.items.where('orderId').anyOf(wanted.map((o) => o.id)).toArray() : [],
    recordsOf(db.customers, [...new Set(recent.map((o) => o.customerId))]),
    recordsOf(db.vehicles, [...new Set(recent.map((o) => o.vehicleId))]),
    // v1.16: the cars' regular services due within the week, not told — the customer reachable, the car not here
    loadServicePlan({ now }).catch(() => [] as CarService[]),
    // v1.58: the companies' invoices of this month — Monday's statement (v1.136: with the months before still owed)
    owes.then((list) => loadStatementsDue(now, list)).catch(() => [] as StatementDue[]),
    owes,
  ]);
  const stated = statements.length ? await db.customers.bulkGet(statements.map((x) => x.customerId)) : [];
  const byOrder = new Map<string, PastJob['items']>();
  for (const i of items) byOrder.set(i.orderId, [...(byOrder.get(i.orderId) ?? []), i]);
  const phone = new Map(customers.filter((c): c is Customer => !!c).map((c) => [c.id, !!(c.phone || c.whatsapp)]));
  // (a debt's customer and car are said by name though its job is long off the board)
  const debtCars = owing.flatMap((d) => d.cars.map((c) => c.vehicle));
  return {
    statements,
    owing,
    past: recent.map((o) => ({ order: o, items: byOrder.get(o.id) ?? [], hasPhone: phone.get(o.customerId) ?? false, ...(kmOf.has(o.id) ? { km: kmOf.get(o.id) } : {}) })),
    vehicles: new Map([...debtCars, ...vehicles.filter((v): v is Vehicle => !!v)].map((v) => [v.id, v])),
    // (and the companies of Monday's statements — their cars may still be here, no job of theirs closed)
    customers: new Map([...owing.map((d) => d.customer), ...customers, ...stated].filter((c): c is Customer => !!c).map((c) => [c.id, c])),
    service: untold(plan)
      .filter((c) => !!noticeTo(c.customer))
      .map((c) => ({
        vehicleId: c.vehicle.id,
        customerId: c.customer.id,
        orderId: c.lastJob,
        company: c.customer.type === 'company',
        due: c.due
          .filter((d) => !d.told)
          // due by the km (its pace known): the mileage at the service and about now — «Пора на ТО · ~N км»
          .map((d) => ({ key: d.key, dueAt: d.dueAt, lastAt: d.lastAt, ...(d.lastKm ? { lastKm: d.lastKm } : {}), ...(d.byKm && d.lastKm && c.perDay ? { kmAt: d.lastKm, kmNow: Math.round((d.lastKm + c.perDay * Math.max(0, (Date.parse(now) - Date.parse(d.lastAt)) / 86_400_000)) / 500) * 500 } : {}) })),
      })),
  };
}

/** The debts as «Долги» reads them, kept until something of them is written (the day is read again after every change of anything). */
const owingNow = () => keptRead(`${db.name}/dayOwing`, DEBTOR_TABLES, loadDebtors);

/**
 * «Сегодня» of the jobs on the board, the jobs that left, and (v0.74) the manager's own reminders. `warnHours` — given
 * by the notifications' plan (services/notify.ts): 0, a thing is listed as soon as it is so (how long to wait before
 * saying it is the notification's own rule).
 */
export function tasksFor(bundles: OrderBundle[], past: Awaited<ReturnType<typeof loadPast>> | undefined, now = nowIso(), reminders: Reminder[] = [], warnHours?: number, waiting: WaitingIn[] = waitingNow(), todos: Todo[] = []): Task[] {
  const s = bundles[0]?.settings;
  return todayTasks({
    open: bundles.filter((b) => !b.order.archivedAt).map(openJobOf),
    past: past?.past ?? [],
    vehicles: past?.vehicles ?? new Map(),
    debts: past?.owing.flatMap(debtTerms) ?? [],
    warnHours: warnHours ?? s?.boardWarnHours ?? 2,
    alertHours: s?.boardAlertHours ?? 24,
    reminders,
    ...(past?.service ? { service: past.service } : {}),
    ...(past?.statements ? { statements: past.statements } : {}),
    // v1.49 (AI audit Н11): customers who wait for an answer in WhatsApp
    waiting,
    // v1.64: the day's things to do (from WhatsApp, or typed)
    todos,
    now,
  });
}

/**
 * The customer's message of a «Сегодня» thing: "how is the car?" — with the Google review link when the garage has one,
 * to every customer alike (audit 27/11: asking only the happy ones is «review gating», which Google's rules forbid);
 * "time for a service"; the lines declined last time, by name; tomorrow's booking, its time.
 */
export function customerMessage(task: Pick<Task, 'kind' | 'at' | 'kmNow' | 'kmAt' | 'expires' | 'dues' | 'lastAt'>, lang: Lang, mapsUrl: string | undefined, items: PastJob['items'], bookedFor?: string): { tpl: SimpleTemplate; vars: Record<string, string> } {
  switch (task.kind) {
    case 'service':
      // v1.16: its regular services due, each with its day (past — said so)
      // v1.19: when each was last done here (not «overdue»: the garage does not know what was done elsewhere), and what the
      // customer can check — no booking offered
      if (task.dues?.length) {
        const list = task.dues.map((d) => serviceSaid(d, lang));
        return { tpl: 'serviceDueList', vars: { services: list.join('; '), checks: serviceChecks(task.dues.map((d) => d.key), lang) } };
      }
      const last = task.lastAt ? formatDate(dubaiDate(task.lastAt)) : '';
      // By the mileage (audit 27/11): about how far the car has gone since its last service here.
      return task.kmNow && task.kmAt ? { tpl: 'serviceDueKm', vars: { km: formatKm(Math.max(0, task.kmNow - task.kmAt)), lastKm: formatKm(task.kmAt), last } } : { tpl: 'serviceDue', vars: { last } };
    case 'declined':
      return { tpl: 'declinedOffer', vars: { lines: declinedLines(items).map((i) => itemTitle(i, lang)).filter(Boolean).join(', ') } };
    case 'bookedTomorrow':
      return { tpl: 'bookedTomorrow', vars: { time: dubaiTime(bookedFor ?? task.at) } };
    case 'mulkiya':
      return { tpl: 'mulkiyaDue', vars: { date: formatDate(task.expires) } };
    default:
      return mapsUrl?.trim() ? { tpl: 'reviewRequest', vars: { link: mapsUrl.trim() } } : { tpl: 'followUp', vars: {} };
  }
}

/**
 * v1.58: the companies with invoices in force issued this month (Dubai), for Monday's «Выписка за месяц» — how many and their sum,
 * and the Monday its statement was last sent. A company the garage cannot write to (no group, no number) — none. Only the
 * invoices of this month are read (by the index of the day issued), never the whole table.
 *
 * v1.136 (the audit 30/12, №11): with it the months before still owed (`owing` — «Долги» as they are): on the first Mondays of a month
 * the statement listed two new invoices and was silent about the whole month to be paid by the 15th. A company owing only for the
 * months before is listed too.
 */
export async function loadStatementsDue(now = nowIso(), owing?: readonly Debtor[]): Promise<StatementDue[]> {
  const month = dubaiDate(now).slice(0, 7);
  const start = new Date(Date.parse(`${month}-01T00:00:00+04:00`)).toISOString();
  const invoices = (await db.invoices.where('issuedAt').aboveOrEqual(start).toArray()).filter((i) => i.type !== 'credit_note' && i.status === 'issued');
  const before = (owing ?? (await loadDebtors())).flatMap((d) => {
    const months = d.months.filter((m) => m.month < month && m.dueFils > 0);
    return months.length ? [{ customer: d.customer, months }] : [];
  });
  if (!invoices.length && !before.length) return [];
  const orders = await db.orders.bulkGet([...new Set(invoices.map((i) => i.orderId))]);
  const whose = new Map(orders.filter((o): o is Order => !!o).map((o) => [o.id, o.customerId]));
  const customers = [...before.map((x) => x.customer), ...(await db.customers.bulkGet([...new Set(whose.values())]))];
  const companies = new Map(customers.filter((c): c is Customer => !!c && c.type === 'company' && !c.archivedAt && !!(c.waGroup?.chat || c.whatsapp || c.phone)).map((c) => [c.id, c]));
  const by = new Map<string, StatementDue>();
  const dueOf = (c: Customer) => by.get(c.id) ?? by.set(c.id, { customerId: c.id, month, count: 0, totalFils: 0, ...(c.statementSentFor ? { sentFor: c.statementSentFor } : {}) }).get(c.id)!;
  for (const i of invoices) {
    const c = companies.get(whose.get(i.orderId) ?? '');
    if (!c) continue;
    const s = dueOf(c);
    s.count++;
    s.totalFils += i.totalFils;
  }
  for (const { customer, months } of before) {
    const c = companies.get(customer.id);
    if (!c) continue;
    const s = dueOf(c);
    if (!s.count) s.to = months[months.length - 1].month;
    s.from = months[0].month;
    s.count += months.reduce((a, m) => a + m.jobs.length + m.history.length, 0);
    s.totalFils += months.reduce((a, m) => a + m.dueFils, 0);
  }
  return [...by.values()];
}

/** Monday's statement sent (or not needed, v1.58): not said again this week. */
export async function markStatementSent(customerId: string, now = nowIso()): Promise<void> {
  if (customerId) await db.customers.update(customerId, { statementSentFor: mondayOf(dubaiDate(now)) });
}

/** "How is the car?" asked (or not needed): the job leaves the Today list. */
export async function markFollowedUp(orderId: string): Promise<void> {
  // A closed job: only this mark changes (its stage, documents and money stay).
  await db.orders.update(orderId, { followedUpAt: nowIso() });
}

/** The declined lines offered again (or not needed, audit 27/11): the job leaves the Today list. */
export async function markDeclinedOffered(orderId: string): Promise<void> {
  await db.orders.update(orderId, { declinedOfferedAt: nowIso() });
}

/** The customer reminded of tomorrow's booking (or not needed, audit 27/11). */
export async function markBookingReminded(orderId: string, said?: string): Promise<void> {
  // (`said` — the time in the message: it may have been moved since)
  const o = await db.orders.get(orderId);
  const of = said ?? o?.bookedFor;
  // (word of the old time comes late — a phone opened after the new one was said: the last word stays)
  if (o?.bookingRemindedFor && o.bookingRemindedFor === o.bookedFor && of !== o.bookedFor) return;
  await db.orders.update(orderId, { bookingRemindedAt: nowIso(), ...(of ? { bookingRemindedFor: of } : {}) });
}

/** The Mulkiya's expiry told (or not needed, audit 27/11): not again for that day — a new expiry is told again. */
export async function markMulkiyaReminded(vehicleId: string, expires: string | undefined): Promise<void> {
  if (expires) await db.vehicles.update(vehicleId, { regRemindedFor: expires });
}

/** "Time for a service" sent (or not needed): the car leaves the list until its next job. */
export async function markServiceReminded(vehicleId: string): Promise<void> {
  await db.vehicles.update(vehicleId, { serviceRemindedAt: nowIso() });
}

export { FOLLOW_UP_DAYS };
