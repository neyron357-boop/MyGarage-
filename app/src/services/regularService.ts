import { db } from '../db/db';
import { tFor } from '../i18n';
import { dubaiDate, formatDate, nowIso } from '../domain/dates';
import { formatPlate } from '../domain/plates';
import { carPlan, companyEvery, dueNow, servicesDone, toldOf, type ServiceDue, type ServiceKey, type Visit } from '../domain/regularService';
import { kmPerDay, type KmPoint } from '../domain/serviceDue';
import type { Customer, Lang, Order, Vehicle } from '../domain/types';
import { waDigits } from '../domain/whatsapp';
import { mileageOfJob } from './mileage';
import { getSettings } from './settings';
import { keptRead } from './tableCache';
import { queueWa, type OutItem } from './waOutbox';
import { byHand } from './waSelf';

/*
 * The regular services of the garage's cars (v1.16, the owner: «постоянные клиенты — компании… если они меняют что-то, мы
 * должны отправлять уведомления о предполагаемых сроках окончания… приложение должно анализировать, через сколько этот
 * автомобиль обычно меняет масло… в приложении я должен увидеть, чтобы я мог отправить уведомление… сообщать компании, чтобы
 * привезли автомобиль для сервиса»): each car's services read from its jobs and its invoices from before the app
 * (domain/regularService.ts), its company's way for the cars without their own, when each is due — and the message to the
 * company: one for all its cars due, through «Проверить и отправить» (nothing goes by itself, v0.84.4); told — the car's
 * services are not said again until they are done again (`Vehicle.serviceTold`).
 */

export interface CarService {
  vehicle: Vehicle;
  customer: Customer;
  /** In the garage now: its open job (not told — it is here). */
  hereJob?: string;
  /** Its last job (the one «Сегодня» opens). */
  lastJob?: string;
  /** Who brought it last (a company's driver). */
  driver?: string;
  /** Its km a day, when its visits tell it. */
  perDay?: number;
  /** Every regular service it had, and when each is next. */
  plan: ServiceDue[];
  /** Those due now or within the week — and whether the customer was told since each was last done. */
  due: (ServiceDue & { told: boolean })[];
}

const OPEN_DONE = new Set(['closed', 'cancelled']);

/**
 * The plan of the cars: all of them, a customer's, or one. Read from the jobs (their agreed lines, the day the car came, its
 * mileage) and the invoices from before the app.
 */
export async function loadServicePlan(opts: { customerId?: string; vehicleId?: string; now?: string } = {}): Promise<CarService[]> {
  const now = opts.now ?? nowIso();
  const vehicles = opts.vehicleId
    ? ((await db.vehicles.get(opts.vehicleId)) ? [(await db.vehicles.get(opts.vehicleId))!] : [])
    : opts.customerId
      ? await db.vehicles.where('customerId').equals(opts.customerId).toArray()
      : await db.vehicles.toArray();
  if (!vehicles.length) return [];
  const carIds = vehicles.map((v) => v.id);
  const owners = [...new Set(vehicles.map((v) => v.customerId))];
  // The company's way needs its other cars too: all the cars of these customers.
  const [customers, fleet] = await Promise.all([
    db.customers.bulkGet(owners),
    opts.vehicleId ? db.vehicles.where('customerId').anyOf(owners).toArray() : Promise.resolve(vehicles),
  ]);
  const fleetIds = [...new Set([...carIds, ...fleet.map((v) => v.id)])];
  const [orders, history] = await Promise.all([db.orders.where('vehicleId').anyOf(fleetIds).toArray(), db.historyInvoices.where('vehicleId').anyOf(fleetIds).toArray()]);
  const live = orders.filter((o) => o.stage !== 'cancelled');
  const items = live.length ? await db.items.where('orderId').anyOf(live.map((o) => o.id)).toArray() : [];
  const lines = new Map<string, string[]>();
  for (const i of items) {
    if (i.approvalState !== 'approved' || i.kind === 'discount' || i.kind === 'fee') continue;
    const words = [i.titleEn, i.titleRu].filter(Boolean).join(' ');
    if (words) lines.set(i.orderId, [...(lines.get(i.orderId) ?? []), words]);
  }
  // Each car's visits (its jobs and old invoices) and mileage.
  const visits = new Map<string, (Visit & { booked?: boolean })[]>();
  const points = new Map<string, KmPoint[]>();
  const jobsOf = new Map<string, Order[]>();
  for (const o of live) {
    const at = o.arrivedAt || o.createdAt;
    const km = mileageOfJob(o);
    visits.set(o.vehicleId, [...(visits.get(o.vehicleId) ?? []), { at, ...(km ? { km } : {}), lines: lines.get(o.id) ?? [], booked: o.stage === 'booked' }]);
    if (km) points.set(o.vehicleId, [...(points.get(o.vehicleId) ?? []), { at, km }]);
    jobsOf.set(o.vehicleId, [...(jobsOf.get(o.vehicleId) ?? []), o]);
  }
  for (const h of history) visits.set(h.vehicleId, [...(visits.get(h.vehicleId) ?? []), { at: `${h.date}T08:00:00.000Z`, lines: h.lines.map((l) => l.description) }]);
  const done = new Map(fleetIds.map((id) => [id, servicesDone(visits.get(id) ?? [])]));
  // A company's way: its cars' own (two cars or more).
  const companyOf = new Map<string, ReturnType<typeof companyEvery>>();
  for (const c of owners) {
    const cars = fleet.filter((v) => v.customerId === c);
    if (cars.length >= 2) companyOf.set(c, companyEvery(cars.map((v) => done.get(v.id)!)));
  }
  const customerBy = new Map(customers.filter((c): c is Customer => !!c).map((c) => [c.id, c]));
  const out: CarService[] = [];
  for (const v of vehicles) {
    const customer = customerBy.get(v.customerId);
    if (!customer) continue;
    const perDay = kmPerDay(points.get(v.id) ?? []);
    // (looked at only, or refused every time — not a customer's car to call in; else — from its last visit, whatever it was)
    const came = (visits.get(v.id) ?? []).filter((x) => !x.booked).sort((a, b) => a.at.localeCompare(b.at));
    const visit = came.some((x) => x.lines.length) ? came.at(-1) : undefined;
    const plan = carPlan(done.get(v.id)!, { now, perDay, company: companyOf.get(v.customerId), ...(visit ? { visit } : {}) });
    if (!plan.length) continue;
    const jobs = (jobsOf.get(v.id) ?? []).sort((a, b) => (b.arrivedAt || b.createdAt).localeCompare(a.arrivedAt || a.createdAt));
    // v1.169: a service of its own due — the check-up is not said beside it (and so never goes with what «Авто» sends)
    const now7 = dueNow(plan);
    const own = now7.filter((d) => d.key !== 'check');
    const here = jobs.find((o) => !OPEN_DONE.has(o.stage) && o.stage !== 'booked');
    // the old «Пора на ТО» (before v1.16): said of the oil after its last job
    const told = { ...(v.serviceRemindedAt ? { oil: v.serviceRemindedAt } : {}), ...v.serviceTold };
    out.push({
      vehicle: v,
      customer,
      ...(here ? { hereJob: here.id } : {}),
      ...(jobs[0] ? { lastJob: jobs[0].id } : {}),
      ...(jobs.find((o) => o.driver?.name)?.driver?.name ? { driver: jobs.find((o) => o.driver?.name)!.driver!.name } : {}),
      ...(perDay ? { perDay } : {}),
      plan,
      due: (own.length ? own : now7).map((d) => ({ ...d, told: toldOf(d, told) })),
    });
  }
  // The cars with something due first — the most past first; then the rest by their next.
  const first = (c: CarService) => c.due[0]?.dueAt ?? `~${c.plan[0]?.dueAt ?? ''}`;
  return out.sort((a, b) => first(a).localeCompare(first(b)));
}

/** A customer's cars due (and not told), for «Сегодня»: the cars here now and those told are left out. */
export function untold(cars: CarService[]): CarService[] {
  return cars.filter((c) => !c.hereJob && c.due.some((d) => !d.told));
}

/**
 * v1.156: how many cars are still to be told — the number in the menu. Every car's visits are read for it, so it is kept for the day,
 * until one of them changes.
 */
export const carsToTell = (): Promise<number> =>
  keptRead(`service/toTell/${dubaiDate()}`, ['vehicles', 'customers', 'orders', 'items', 'historyInvoices'], async () => untold(await loadServicePlan()).length);

/** Where a customer's message goes: its company's own group, else its WhatsApp number (none — not on WhatsApp). */
export function noticeTo(c: Pick<Customer, 'waGroup' | 'whatsapp' | 'phone'>): { chat: string } | { phone: string } | undefined {
  if (c.waGroup?.chat) return { chat: c.waGroup.chat };
  const phone = waDigits(c.whatsapp || c.phone);
  return phone ? { phone } : undefined;
}

/** A service's name in the customer's language. */
export const serviceName = (key: ServiceKey, lang: Lang): string => tFor(lang)(`service.kind.${key}`);

/**
 * The message to the customer: its cars and what each is due for — past its day, or by when; the garage's name under it. In
 * the customer's documents' language.
 */
export function serviceNoticeText(customer: Pick<Customer, 'name' | 'companyName' | 'type'>, cars: CarService[], lang: Lang, garage: string): string {
  const t = tFor(lang);
  const name = ((customer.type === 'company' && customer.companyName) || customer.name || '').trim();
  // v1.19 (the owner: «добавить, когда был последний сервис; убрать „запишем на удобное время“; не утверждать уверенно, что
  // нужно менять, а предупреждать — проверить стикеры, масло»): each car, under it each service with when it was last done here
  const rows = cars.flatMap((c) => [`• ${[[c.vehicle.make, c.vehicle.model].filter(Boolean).join(' '), c.vehicle.plate ? formatPlate(c.vehicle.plate, lang) : ''].filter(Boolean).join(' · ')}`, ...c.due.map((d) => `   – ${serviceSaid(d, lang)}`)]);
  const checks = serviceChecks(cars.flatMap((c) => c.due.map((d) => d.key)), lang);
  return [name ? t('service.msg.hello', { name }) : t('service.msg.helloNo'), t(cars.length > 1 ? 'service.msg.headMany' : 'service.msg.headOne'), ...rows, '', t('service.msg.foot', { checks }), ...(garage.trim() ? [garage.trim()] : [])].join('\n');
}

/** v1.19: a service as the customer reads it — its name and when it was last done here, with the mileage then. */
export function serviceSaid(d: { key: ServiceKey; lastAt?: string; lastKm?: number }, lang: Lang): string {
  const t = tFor(lang);
  const when = d.lastAt ? t(d.key === 'check' ? 'service.msg.visit' : 'service.msg.last', { date: formatDate(dubaiDate(d.lastAt)) }) : '';
  const km = d.lastKm ? `${d.lastKm.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-US')} ${t('unit.km')}` : '';
  return [serviceName(d.key, lang), [when, km].filter(Boolean).join(', ')].filter(Boolean).join(' — ');
}

/** v1.19: what the customer can look at to tell whether it is due — the oil sticker, a squeal when braking… (each once). */
export function serviceChecks(keys: ServiceKey[], lang: Lang): string {
  const t = tFor(lang);
  return [...new Set(keys)].map((k) => t(`service.check.${k}`)).join('; ');
}

/**
 * The message to a customer about its cars due (all of them, or these) — to «Проверить и отправить», seen there first; once it
 * really went, the cars' services are told (`markServiceTold`, through `keepSentToday`). False — the customer has no WhatsApp.
 */
export async function askServiceNotice(customerId: string, vehicleIds?: string[]): Promise<boolean> {
  const item = await serviceNoticeItem(customerId, vehicleIds);
  // (v1.124: written by hand — the app does not write it too)
  if (item) void byHand(customerId, 'remind.service').catch(() => undefined);
  if (item) await queueWa([item]);
  return !!item;
}
/** …itself, as it is to be sent. */
export async function serviceNoticeItem(customerId: string, vehicleIds?: string[]): Promise<OutItem | undefined> {
  const cars = (await loadServicePlan({ customerId })).filter((c) => !c.hereJob && c.due.length && (!vehicleIds || vehicleIds.includes(c.vehicle.id)));
  const customer = cars[0]?.customer ?? (await db.customers.get(customerId));
  const to = customer ? noticeTo(customer) : undefined;
  if (!customer || !to || !cars.length) return undefined;
  const settings = await getSettings();
  const lang = customer.docLanguage;
  return {
    key: `service:${customerId}:${dubaiDate()}`,
    ...to,
    title: [(customer.type === 'company' && customer.companyName) || customer.name, tFor('ru')('service.title')].filter(Boolean).join(' · '),
    parts: [{ text: serviceNoticeText(customer, cars, lang, settings.name ?? '') }],
    today: { kind: 'service', vehicleId: cars[0].vehicle.id, vehicleIds: cars.map((c) => c.vehicle.id), customerId, template: 'serviceNotice', lang, said: Object.fromEntries(cars.map((c) => [c.vehicle.id, c.due.map((d) => d.key)])) },
  };
}

/** All the customers with cars due and not told — each its message, all of them in «Проверить и отправить». */
export async function askAllServiceNotices(): Promise<number> {
  const due = untold(await loadServicePlan());
  let n = 0;
  for (const id of new Set(due.map((c) => c.customer.id))) if (await askServiceNotice(id, due.filter((c) => c.customer.id === id).map((c) => c.vehicle.id))) n++;
  return n;
}

/**
 * Told (the message went), or not needed: the cars' services due now are not said again until they are done again. A customer's
 * cars, or these; `said` (v1.124) — what the message named of each car: come due after it went, it is not told.
 */
export async function markServiceTold(customerId: string | undefined, vehicleIds?: string[], said?: Record<string, string[]>): Promise<void> {
  const cars = vehicleIds?.length === 1 && !customerId ? await loadServicePlan({ vehicleId: vehicleIds[0] }) : await loadServicePlan(customerId ? { customerId } : {});
  const at = nowIso();
  for (const c of cars) {
    if (vehicleIds && !vehicleIds.includes(c.vehicle.id)) continue;
    const due = said ? c.due.filter((d) => said[c.vehicle.id]?.includes(d.key)) : c.due;
    if (!due.length) continue;
    const told = { ...c.vehicle.serviceTold };
    for (const d of due) told[d.key] = at;
    // (v1.124: `serviceRemindedAt` is the oil's — of the brakes only, the oil is still to be said)
    await db.vehicles.update(c.vehicle.id, { serviceTold: told, ...(due.some((d) => d.key === 'oil') ? { serviceRemindedAt: at } : {}) });
  }
}
