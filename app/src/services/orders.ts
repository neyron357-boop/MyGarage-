import { db, purge, purgeJournal, recordsOf, uid, whereAnyOf } from '../db/db';
import type { Table } from 'dexie';
import { setJobDriver, type DriverDraft } from './drivers';
import { mechanicsOf, toggled } from '../domain/crew';
import { dubaiDate, hoursBetween, nowIso, onDubaiDay } from '../domain/dates';
import { atDay, jobMoment, lastJobDay } from '../domain/jobDay';
import { whatJobHolds, whyJobStays, type DeleteBlock } from '../domain/deletion';
import { orderDue } from '../domain/debts';
import { activeInvoice, reissueDue } from '../domain/invoice';
import { byPosition } from '../domain/items';
import { flagged } from '../domain/lineGroups';
import { copiesAfter, leftWithOriginal } from '../domain/jobCopy';
import { keepParts } from '../domain/keepSame';
import { carriedTo, marketerAt, marketerNow, stepsMoved, withMarketer } from '../domain/marketers';
import { lockedMonthOf } from '../domain/monthLock';
import { checkTransition, isBackward, type StageContext } from '../domain/stages';
import type {
  CustomerSource,
  Addendum,
  Claim,
  Customer,
  DamageMark,
  Debt,
  Employee,
  EstimateVersion,
  Incident,
  Inspection,
  Invoice,
  ItemDecision,
  JobNote,
  Lang,
  Media,
  MediaBlob,
  MessageLog,
  Order,
  OrderEvent,
  OrderItem,
  Payment,
  Plate,
  Settings,
  Stage,
  SupplierReturn,
  Vehicle,
} from '../domain/types';
import { createCustomer, createVehicle, findCustomerByPhone, isNobody, settleLinks, updateCustomer, updateVehicle } from './customers';
import { restoreEntry, takeJobPayments, type EntryBack } from './entries';
import { AppError } from './errors';
import { jobBeganAt } from './marketers';
import { assertDayOpen, assertJobOpen } from './monthLock';
import { jobMadeHere } from './sync/numbers';
import { getSettings } from './settings';
import { assertUnlocked } from './orderLock';

export async function logEvent(orderId: string, type: string, payload?: Record<string, unknown>): Promise<void> {
  await db.events.add({ id: uid(), orderId, at: nowIso(), type, payload });
}

export interface NewOrderInput {
  customerId: string;
  vehicleId: string;
  complaint: string;
  bookedFor?: string;
  arrivedNow: boolean;
  warrantyOfOrderId?: string;
  /** The day the car came, when it is typed in later (v0.53): YYYY-MM-DD, not after today; none — now. */
  day?: string;
}

/**
 * A new job. A car that is here goes straight on to diagnostics — the mechanic looks at it, the intake act is
 * optional (check-in, a warranty return). It is the job's creation that puts it there, not the first look at it:
 * opening a job never changes it (the board would put it on top).
 */
/**
 * The garage's own job numbers (v0.42.3, the user): Eaglecart's are its jobs' (up to 319 there) — the garage's own go on
 * from 350, never below it, one after another. The garage's server keeps them unique between devices (server/src/numbers.mjs).
 */
export const FIRST_OWN_NUMBER = 350;

export async function nextOrderNumber(): Promise<number> {
  const c = await db.counters.get('order');
  const value = Math.max(FIRST_OWN_NUMBER, (c?.value ?? 0) + 1);
  await db.counters.put({ name: 'order', value });
  return value;
}

export async function createOrder(input: NewOrderInput): Promise<Order> {
  const customer = await db.customers.get(input.customerId);
  if (!customer) throw new AppError('err.notFound');
  const typed = nowIso();
  const today = dubaiDate(typed);
  if (input.day && input.day > today) throw new AppError('err.futureDate');
  // Typed in after the fact (v0.53): the car came on that day, at the time it is typed — not into a closed month (v0.69).
  const past = !!input.day && input.day < today && input.arrivedNow;
  if (past) assertDayOpen(customer, input.day!);
  return db.transaction('rw', db.orders, db.counters, db.events, async () => {
    const now = past ? atDay(input.day, typed) : typed;
    const order: Order = {
      id: uid(),
      number: await nextOrderNumber(),
      customerId: input.customerId,
      vehicleId: input.vehicleId,
      stage: input.arrivedNow ? 'diagnostics' : 'booked',
      outcome: 'in_progress',
      complaint: input.complaint.trim(),
      docLanguage: customer.docLanguage,
      bookedFor: input.bookedFor,
      arrivedAt: input.arrivedNow ? now : undefined,
      warrantyOfOrderId: input.warrantyOfOrderId,
      ...(past ? { backdated: true } : {}),
      stageChangedAt: now,
      createdAt: now,
      updatedAt: typed,
    };
    await db.orders.add(order);
    await logEvent(order.id, 'created', { stage: order.stage, warrantyOf: input.warrantyOfOrderId });
    return order;
  }).then((order) => {
    // Its number is this device's guess until the garage's server has the job (v0.84.2).
    jobMadeHere(order.id);
    return order;
  });
}

export interface CheckInInput {
  /** An existing car picked by its plate; otherwise a new car is created from plate/make/model. */
  vehicleId?: string;
  plate: Plate;
  make: string;
  model: string;
  /** Read off the VIN's photo at check-in and looked at (v0.81): into the car — a car in the base only where it has none. */
  vin?: string;
  year?: number;
  /** An existing customer picked from the suggestions. */
  customerId?: string;
  /**
   * Another customer than the one the app would take (v1.18.6, stress audit А4): not the known car's owner, not the customer
   * of the phone typed — a new customer of the name and phone typed, on this job.
   */
  newCustomer?: boolean;
  name: string;
  phone: string;
  /** Who brought a new customer, and from where (v1.172) — one already written down keeps theirs. */
  marketerId?: string;
  source?: CustomerSource;
  docLanguage: Lang;
  complaint: string;
  arrivedNow: boolean;
  bookedFor?: string;
  /** Who brought the car (v0.43, a company's driver): picked from the list or typed — none when both are empty. */
  driver?: DriverDraft;
  /** The day the car came, for a job typed in later (v0.53). */
  day?: string;
}

/**
 * Fast check-in in one step and one transaction: the plate is enough. A typed phone that already
 * belongs to a customer links to that customer; name and phone may stay empty and be added later
 * (they are filled in on an existing customer only where missing).
 */
export async function checkIn(input: CheckInInput): Promise<Order> {
  return db.transaction('rw', [db.customers, db.vehicles, db.ownerships, db.orders, db.counters, db.events, db.drivers], async () => {
    let vehicle = input.vehicleId ? await db.vehicles.get(input.vehicleId) : undefined;
    let customer: Customer | undefined;
    const brought = { source: input.source, marketer: withMarketer(undefined, input.marketerId, 'always') };
    if (vehicle) {
      customer = input.newCustomer ? undefined : await db.customers.get(vehicle.customerId);
      if (!customer && input.newCustomer)
        customer = await createCustomer({ name: input.name, phone: input.phone, preferredChannel: 'whatsapp', docLanguage: input.docLanguage, type: 'individual', ...brought });
      const patch: { make?: string; model?: string; vin?: string; year?: number } = {};
      if (!vehicle.make && input.make.trim()) patch.make = input.make.trim();
      if (!vehicle.model && input.model.trim()) patch.model = input.model.trim();
      if (!vehicle.vin && input.vin?.trim()) patch.vin = input.vin.trim().toUpperCase();
      if (!vehicle.year && input.year) patch.year = input.year;
      if (Object.keys(patch).length) await updateVehicle(vehicle.id, patch);
    } else {
      if (input.customerId) customer = await db.customers.get(input.customerId);
      if (!customer && input.phone.trim() && !input.newCustomer) customer = await findCustomerByPhone(input.phone);
      if (!customer)
        customer = await createCustomer({ name: input.name, phone: input.phone, preferredChannel: 'whatsapp', docLanguage: input.docLanguage, type: 'individual', ...brought });
      vehicle = await createVehicle(customer.id, { plate: input.plate, make: input.make.trim(), model: input.model.trim(), vin: input.vin?.trim().toUpperCase() || undefined, year: input.year || undefined });
    }
    if (!customer) throw new AppError('err.notFound');
    // (the car known, its customer not written down till now)
    if (isNobody(customer) && !marketerNow(customer) && brought.marketer) await db.customers.update(customer.id, { marketer: brought.marketer, source: customer.source ?? brought.source });
    const fill: { name?: string; phone?: string } = {};
    if (!customer.name && input.name.trim()) fill.name = input.name;
    if (!customer.phone && input.phone.trim()) fill.phone = input.phone;
    if (fill.name !== undefined || fill.phone !== undefined) await updateCustomer(customer.id, fill);
    const order = await createOrder({ customerId: customer.id, vehicleId: vehicle.id, complaint: input.complaint, arrivedNow: input.arrivedNow, bookedFor: input.bookedFor, day: input.day });
    const dr = input.driver;
    if (!dr || (!dr.id && !dr.name.trim() && !dr.phone.trim())) return order;
    const d = await setJobDriver(order.id, dr);
    return { ...order, driver: { id: d.id, name: d.name, phone: d.phone } };
  });
}

/**
 * The job's customer is someone already in the base (picked while typing a name or a phone on the job):
 * the job, its car, its messages and claims go to them, and the documents follow their language. The
 * customer the job had is deleted when it was an empty one made at check-in (no name, no phone) and
 * nothing else is theirs. Payments and debts keep whom they were taken from (they never change); an
 * invoice already issued keeps its buyer — what that left blank shows the job's customer now (`invoiceBuyer`).
 */
export async function setJobCustomer(orderId: string, customerId: string): Promise<void> {
  // Neither out of a closed month nor into one (audit 25/11; v0.69): the month's statement and debt payments stand.
  await assertJobOpen(orderId);
  const [job, to, invoices] = await Promise.all([db.orders.get(orderId), db.customers.get(customerId), db.invoices.where('orderId').equals(orderId).toArray()]);
  if (job && to && job.customerId !== customerId && lockedMonthOf(job, invoices, to)) throw new AppError('err.monthLocked');
  await db.transaction('rw', [db.orders, db.vehicles, db.ownerships, db.customers, db.messages, db.claims, db.payments, db.debts, db.expenses, db.incomes, db.events, db.clientLinks], async () => {
    const [order, next] = await Promise.all([db.orders.get(orderId), db.customers.get(customerId)]);
    if (!order || !next || next.archivedAt) throw new AppError('err.notFound');
    const prevId = order.customerId;
    if (prevId === customerId) return;
    const now = nowIso();
    await db.orders.update(orderId, { customerId, docLanguage: next.docLanguage, updatedAt: now });
    const vehicle = await db.vehicles.get(order.vehicleId);
    const moved = !!vehicle && vehicle.customerId === prevId;
    if (moved) {
      for (const o of await db.ownerships.where('vehicleId').equals(vehicle.id).filter((o) => !o.to).toArray()) await db.ownerships.update(o.id, { to: now });
      await db.ownerships.add({ id: uid(), vehicleId: vehicle.id, customerId, from: now });
      await db.vehicles.update(vehicle.id, { customerId });
    }
    await db.messages.where('orderId').equals(orderId).modify({ customerId });
    await db.claims.where('orderId').equals(orderId).modify({ customerId });
    const prev = await db.customers.get(prevId);
    if (prev && isNobody(prev)) {
      // v1.172: who brought this car was marked before its customer was written down — from this job on theirs, unless they have one.
      const began = await jobBeganAt(order);
      const by = marketerAt(prev.marketer, began);
      if (by) await db.customers.update(customerId, { marketer: carriedTo(next.marketer, by, began) });
      if (!next.source && prev.source) await db.customers.update(customerId, { source: prev.source });
      const still = await Promise.all([
        db.orders.where('customerId').equals(prevId).count(),
        db.vehicles.where('customerId').equals(prevId).count(),
        db.messages.where('customerId').equals(prevId).count(),
        db.expenses.where('customerId').equals(prevId).count(),
        db.incomes.where('customerId').equals(prevId).count(),
        db.payments.filter((p) => p.customerId === prevId).count(),
        db.debts.filter((d) => d.customerId === prevId).count(),
        db.claims.filter((c) => c.customerId === prevId).count(),
      ]);
      if (still.every((n) => n === 0)) {
        await db.ownerships.where('customerId').equals(prevId).delete();
        await db.customers.delete(prevId);
      }
    }
    // v1.143.5 (the audit Б-06): the car is another's now — the link given before is turned off (nobody's before — stays theirs).
    if (moved) await settleLinks(vehicle.id, now, isNobody(prev) ? prevId : undefined);
    await logEvent(orderId, 'customer_changed', { from: prevId, to: customerId });
  });
}

export interface OrderBundle {
  order: Order;
  customer: Customer;
  vehicle: Vehicle;
  mechanic?: Employee;
  items: OrderItem[];
  versions: EstimateVersion[];
  decisions: ItemDecision[];
  intake?: Inspection;
  handover?: Inspection;
  marks: DamageMark[];
  media: Media[];
  payments: Payment[];
  invoices: Invoice[];
  debts: Debt[];
  events: OrderEvent[];
  messages: MessageLog[];
  incidents: Incident[];
  claims: Claim[];
  /** The manager's notes on the job (text, photo, voice), oldest first. */
  notes: JobNote[];
  settings: Settings;
  /** v1.139: a copy whose original was handed over — the car left with it (set by every read here). */
  carLeft?: boolean;
}

/** The copies among these jobs whose car left with the original (domain/jobCopy.ts) — no read at all when there is no copy. */
async function carsLeft(orders: Order[]): Promise<Set<string>> {
  const copies = orders.filter((o) => o.copyOf && o.stage !== 'booked');
  if (!copies.length) return new Set();
  const byId = new Map(orders.map((o) => [o.id, o]));
  let need = copies.map((o) => o.copyOf!.id);
  for (let k = 0; k < 5 && need.length; k++) {
    const missing = [...new Set(need.filter((id) => !byId.has(id)))];
    if (!missing.length) break;
    const got = (await db.orders.bulkGet(missing)).filter((o): o is Order => !!o);
    for (const o of got) byId.set(o.id, o);
    need = got.flatMap((o) => (o.copyOf ? [o.copyOf.id] : []));
  }
  return new Set(copies.filter((o) => leftWithOriginal(o, byId)).map((o) => o.id));
}

/**
 * The jobs read last, kept in memory: a screen opening a job the board has just read shows it at once
 * (no empty frame while the database answers); the live read follows and replaces it.
 */
const seen = new Map<string, OrderBundle>();
/**
 * v1.65: reads are numbered as they start, and a job keeps the newest read that finished — one started earlier and finished
 * later is not kept over it. The job's screen shows what is kept (ui/hooks.ts `useOrderBundle`), told by `watchSeen`.
 */
let reads = 0;
/** A read's place among the others — taken before its first question (the orders themselves, when they are read by the caller). */
export const startRead = (): number => ++reads;
const seenFrom = new Map<string, number>();
const watchers = new Map<string, Set<() => void>>();
export function seenBundle(orderId: string): OrderBundle | undefined {
  return seen.get(orderId);
}
/** Told when a newer read of the job is kept (or the job is gone). Returns the way to stop. */
export function watchSeen(orderId: string, f: () => void): () => void {
  let set = watchers.get(orderId);
  if (!set) watchers.set(orderId, (set = new Set()));
  set.add(f);
  return () => {
    set.delete(f);
    if (!set.size) watchers.delete(orderId);
  };
}
const tell = (orderId: string) => watchers.get(orderId)?.forEach((f) => f());
function remember(read: OrderBundle, from: number): OrderBundle {
  const id = read.order.id;
  const was = seen.get(id);
  // v1.65: what did not change since the last read — the same objects (domain/keepSame.ts): the job's screen draws again only
  // the lines that changed, and nothing when nothing did.
  const b = keepParts(was, read);
  if ((seenFrom.get(id) ?? 0) > from) return b;
  seen.delete(id);
  seen.set(id, b);
  seenFrom.set(id, from);
  if (seen.size > 80) {
    const old = seen.keys().next().value as string;
    seen.delete(old);
    seenFrom.delete(old);
  }
  if (b !== was) tell(id);
  return b;
}
/**
 * What a list has just read of a job — its lines, quotes and money — put into the job as it is kept (v1.108): the board reads its jobs
 * whole only a while after a change, and one tapped in between opened on its old lines for a moment. Its journal, notes and photos come
 * with its own read, which starts as it opens. Not over a read that started later than the list's.
 */
function freshen(row: OrderBundle, from: number): void {
  const id = row.order.id;
  const was = seen.get(id);
  if (!was || (seenFrom.get(id) ?? 0) > from) return;
  const { order, customer, vehicle, items, versions, decisions, payments, invoices, debts, incidents, settings, carLeft } = row;
  const mechanic = was.mechanic?.id === order.mechanicId ? was.mechanic : undefined;
  const b = keepParts(was, { ...was, order, customer, vehicle, mechanic, items, versions, decisions, payments, invoices, debts, incidents, settings, carLeft });
  if (b === was) return;
  seen.set(id, b);
  tell(id);
}

export async function loadOrderBundle(orderId: string): Promise<OrderBundle | undefined> {
  const from = ++reads;
  const order = await db.orders.get(orderId);
  if (!order) {
    if ((seenFrom.get(orderId) ?? 0) < from) {
      seenFrom.set(orderId, from);
      if (seen.delete(orderId)) tell(orderId);
    }
    return undefined;
  }
  const [customer, vehicle, items, versions, decisions, inspections, payments, invoices, debts, events, messages, incidents, claims, settings, notes] =
    await Promise.all([
      db.customers.get(order.customerId),
      db.vehicles.get(order.vehicleId),
      db.items.where('orderId').equals(orderId).sortBy('createdAt').then((list) => flagged(order, list.sort(byPosition))),
      db.versions.where('orderId').equals(orderId).sortBy('number'),
      db.decisions.where('orderId').equals(orderId).sortBy('decidedAt'),
      db.inspections.where('orderId').equals(orderId).toArray(),
      db.payments.where('orderId').equals(orderId).sortBy('receivedAt'),
      db.invoices.where('orderId').equals(orderId).sortBy('issuedAt'),
      db.debts.where('orderId').equals(orderId).toArray(),
      db.events.where('orderId').equals(orderId).sortBy('at'),
      db.messages.where('orderId').equals(orderId).sortBy('createdAt'),
      db.incidents.where('orderId').equals(orderId).toArray(),
      db.claims.where('orderId').equals(orderId).toArray(),
      getSettings(),
      db.notes.where('orderId').equals(orderId).sortBy('createdAt'),
    ]);
  if (!customer || !vehicle) return undefined;
  const carLeft = (await carsLeft([order])).has(orderId);
  // Prefer the signed act if, for any reason, more than one exists.
  const pick = (kind: Inspection['kind']) =>
    inspections.filter((i) => i.kind === kind).sort((a, c) => Number(c.locked) - Number(a.locked) || a.createdAt.localeCompare(c.createdAt))[0];
  const intake = pick('intake');
  const handover = pick('handover');
  const inspIds = inspections.map((i) => i.id);
  const ownerIds = [orderId, ...inspIds, ...items.map((i) => i.id), ...versions.map((v) => v.id), ...debts.map((d) => d.id)];
  const [marks, media, mechanic] = await Promise.all([
    inspIds.length ? db.damageMarks.where('inspectionId').anyOf(inspIds).toArray() : Promise.resolve([] as DamageMark[]),
    // v1.65: a request an owner, all at once — `anyOf` walked one cursor owner by owner (the job, each of its lines, versions):
    // each step waited for the page's thread, and with the screen drawing a line just added it took 0.5–0.7 s at CPU ×4, the
    // new line kept off the screen until it ended. The same records in the same order.
    whereAnyOf(db.media, 'ownerId', ownerIds).then((list) => sortedBy(list, 'createdAt')),
    order.mechanicId ? db.employees.get(order.mechanicId) : Promise.resolve(undefined),
  ]);
  return remember({
    order,
    customer,
    vehicle,
    mechanic,
    items,
    versions,
    decisions,
    intake,
    handover,
    marks,
    media,
    payments,
    invoices,
    debts,
    events,
    messages,
    incidents,
    claims,
    notes,
    settings,
    carLeft,
  }, from);
}

/**
 * Many jobs read whole at once (v1.13: the board's open jobs — 69 at the garage): each exactly as `loadOrderBundle` gives
 * it, and kept the same way (a job opened from the board shows at once), but a table at a time for them all — about
 * twenty reads of the database instead of fifteen for every job (a thousand at the garage's start; on an iPhone each one
 * is a trip to another process). The records of a table come in the same order as a job's own read (the index, then the
 * key), so the same sorting gives the same lists.
 */
export async function loadOrderBundles(orders: Order[], from = startRead()): Promise<(OrderBundle | undefined)[]> {
  if (!orders.length) return [];
  const ids = orders.map((o) => o.id);
  // A job's lines, journal, messages and notes — many records each: a request a job (v1.61.1, the owner's shift of 09/12: the
  // board waited 1.3–2.8 s at every start on the iPhone, 69 open jobs; one cursor walks such a table record by record — v0.37,
  // `whereAnyOf`). A record or two a job (versions, invoices, payments…) — one cursor, as before. The same order either way.
  const many = <T extends { orderId?: string }>(table: Table<T, string>) => whereAnyOf(table, 'orderId', ids).then(byOrder);
  const [settings, customers, vehicles, items, versions, decisions, inspections, payments, invoices, debts, events, messages, incidents, claims, notes, mechanics, left] = await Promise.all([
    getSettings(),
    recordsOf(db.customers, [...new Set(orders.map((o) => o.customerId))]),
    recordsOf(db.vehicles, [...new Set(orders.map((o) => o.vehicleId))]),
    many(db.items),
    db.versions.where('orderId').anyOf(ids).toArray().then(byOrder),
    db.decisions.where('orderId').anyOf(ids).toArray().then(byOrder),
    db.inspections.where('orderId').anyOf(ids).toArray().then(byOrder),
    db.payments.where('orderId').anyOf(ids).toArray().then(byOrder),
    db.invoices.where('orderId').anyOf(ids).toArray().then(byOrder),
    db.debts.where('orderId').anyOf(ids).toArray().then(byOrder),
    many(db.events),
    many(db.messages),
    db.incidents.where('orderId').anyOf(ids).toArray().then(byOrder),
    db.claims.where('orderId').anyOf(ids).toArray().then(byOrder),
    many(db.notes),
    (async () => {
      const want = [...new Set(orders.map((o) => o.mechanicId).filter((m): m is string => !!m))];
      const got = want.length ? await db.employees.bulkGet(want) : [];
      return new Map(got.filter((e): e is Employee => !!e).map((e) => [e.id, e]));
    })(),
    carsLeft(orders),
  ]);
  const customerBy = new Map(customers.filter((c): c is Customer => !!c).map((c) => [c.id, c]));
  const vehicleBy = new Map(vehicles.filter((v): v is Vehicle => !!v).map((v) => [v.id, v]));
  // The photos and the damage marks belong to the job's own records: the job of each owner, then one read for all.
  const ownerJob = new Map<string, string>();
  const inspJob = new Map<string, string>();
  for (const id of ids) {
    ownerJob.set(id, id);
    for (const i of inspections.get(id) ?? []) (ownerJob.set(i.id, id), inspJob.set(i.id, id));
    for (const x of items.get(id) ?? []) ownerJob.set(x.id, id);
    for (const x of versions.get(id) ?? []) ownerJob.set(x.id, id);
    for (const x of debts.get(id) ?? []) ownerJob.set(x.id, id);
  }
  const [marks, media] = await Promise.all([
    inspJob.size ? db.damageMarks.where('inspectionId').anyOf([...inspJob.keys()]).toArray() : Promise.resolve([] as DamageMark[]),
    db.media.where('ownerId').anyOf([...ownerJob.keys()]).toArray(),
  ]);
  const group = <T,>(list: T[], jobOf: (r: T) => string | undefined) => {
    const out = new Map<string, T[]>();
    for (const r of list) {
      const j = jobOf(r);
      if (!j) continue;
      const l = out.get(j);
      if (l) l.push(r);
      else out.set(j, [r]);
    }
    return out;
  };
  const marksBy = group(marks, (m) => inspJob.get(m.inspectionId));
  const mediaBy = group(media, (m) => ownerJob.get(m.ownerId));
  return orders.map((order): OrderBundle | undefined => {
    const id = order.id;
    const customer = customerBy.get(order.customerId);
    const vehicle = vehicleBy.get(order.vehicleId);
    if (!customer || !vehicle) return undefined;
    const insp = inspections.get(id) ?? [];
    const pick = (kind: Inspection['kind']) => insp.filter((i) => i.kind === kind).sort((a, c) => Number(c.locked) - Number(a.locked) || a.createdAt.localeCompare(c.createdAt))[0];
    return remember({
      order,
      customer,
      vehicle,
      mechanic: order.mechanicId ? mechanics.get(order.mechanicId) : undefined,
      items: flagged(order, sortedBy(items.get(id) ?? [], 'createdAt').sort(byPosition)),
      versions: sortedBy(versions.get(id) ?? [], 'number'),
      decisions: sortedBy(decisions.get(id) ?? [], 'decidedAt'),
      intake: pick('intake'),
      handover: pick('handover'),
      marks: marksBy.get(id) ?? [],
      media: sortedBy(mediaBy.get(id) ?? [], 'createdAt'),
      payments: sortedBy(payments.get(id) ?? [], 'receivedAt'),
      invoices: sortedBy(invoices.get(id) ?? [], 'issuedAt'),
      debts: debts.get(id) ?? [],
      events: sortedBy(events.get(id) ?? [], 'at'),
      messages: sortedBy(messages.get(id) ?? [], 'createdAt'),
      incidents: incidents.get(id) ?? [],
      claims: claims.get(id) ?? [],
      notes: sortedBy(notes.get(id) ?? [], 'createdAt'),
      settings,
      carLeft: left.has(id),
    }, from);
  });
}

/**
 * Jobs as a row of a list shows them (v0.37: the archive's sixty latest) — their order, customer and car, lines,
 * versions, invoices, payments, debts and incidents: what the row, its step, its flags and its sums are made of. Their
 * journal, messages, notes, photos and acts are not read (a row shows none of them; a job's journal is the most of
 * it), and these bundles are not kept to open a job by — a touch on the row reads it whole (`prefetchBundle`). One
 * read a table for all the rows. v1.108: the customer's answers too — «В работе» and «Отказ» say since when by them. `from` (the
 * board's, `startRead()` before it read the orders) — the jobs kept whole are brought up to what was read here (`freshen`).
 */
export async function loadRowBundles(orders: Order[], from?: number): Promise<(OrderBundle | undefined)[]> {
  if (!orders.length) return [];
  const ids = orders.map((o) => o.id);
  const [settings, customers, vehicles, items, versions, decisions, payments, invoices, debts, incidents, left] = await Promise.all([
    getSettings(),
    recordsOf(db.customers, [...new Set(orders.map((o) => o.customerId))]),
    recordsOf(db.vehicles, [...new Set(orders.map((o) => o.vehicleId))]),
    db.items.where('orderId').anyOf(ids).toArray().then(byOrder),
    db.versions.where('orderId').anyOf(ids).toArray().then(byOrder),
    db.decisions.where('orderId').anyOf(ids).toArray().then(byOrder),
    db.payments.where('orderId').anyOf(ids).toArray().then(byOrder),
    db.invoices.where('orderId').anyOf(ids).toArray().then(byOrder),
    db.debts.where('orderId').anyOf(ids).toArray().then(byOrder),
    db.incidents.where('orderId').anyOf(ids).toArray().then(byOrder),
    carsLeft(orders),
  ]);
  const customerBy = new Map(customers.filter((c): c is Customer => !!c).map((c) => [c.id, c]));
  const vehicleBy = new Map(vehicles.filter((v): v is Vehicle => !!v).map((v) => [v.id, v]));
  return orders.map((order): OrderBundle | undefined => {
    const customer = customerBy.get(order.customerId);
    const vehicle = vehicleBy.get(order.vehicleId);
    if (!customer || !vehicle) return undefined;
    const id = order.id;
    const row: OrderBundle = {
      order,
      customer,
      vehicle,
      // In the order a job's own read gives them (`loadOrderBundle`: Dexie's `sortBy`, ties as they came).
      items: flagged(order, sortedBy(items.get(id) ?? [], 'createdAt').sort(byPosition)),
      versions: sortedBy(versions.get(id) ?? [], 'number'),
      payments: sortedBy(payments.get(id) ?? [], 'receivedAt'),
      invoices: sortedBy(invoices.get(id) ?? [], 'issuedAt'),
      debts: debts.get(id) ?? [],
      incidents: incidents.get(id) ?? [],
      decisions: sortedBy(decisions.get(id) ?? [], 'decidedAt'),
      marks: [],
      media: [],
      events: [],
      messages: [],
      claims: [],
      notes: [],
      settings,
      carLeft: left.has(id),
    };
    if (from !== undefined) freshen(row, from);
    return row;
  });
}

/** Sorted by one field, as Dexie's `sortBy` does it (ties keep the order they came in). */
function sortedBy<T>(list: T[], key: keyof T): T[] {
  return list.sort((a, b) => (a[key] < b[key] ? -1 : a[key] > b[key] ? 1 : 0));
}

/** Records by the job they belong to, in the order they came. */
function byOrder<T extends { orderId?: string }>(list: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const r of list) {
    if (!r.orderId) continue;
    const l = out.get(r.orderId);
    if (l) l.push(r);
    else out.set(r.orderId, [r]);
  }
  return out;
}

/** A job about to be opened (a finger on its row) read whole now: the job's screen shows it at once (`seenBundle`). */
export function prefetchBundle(orderId: string): void {
  if (!seen.has(orderId)) void loadOrderBundle(orderId).catch(() => undefined);
}

/** What the job still owes — the one sum everywhere (the job, the board's "Debts", "Money → Debts"): `orderDue`. */
export function bundleAmountDue(b: Pick<OrderBundle, 'order' | 'items' | 'invoices' | 'payments'>): number {
  return orderDue(b.order, b.items, b.invoices, b.payments);
}

export function stageContext(b: OrderBundle): StageContext {
  return {
    order: b.order,
    items: b.items,
    intakeDone: !!b.intake?.locked || !!b.intake?.completedAt,
    sentVersions: b.versions.length,
    amountDueFils: bundleAmountDue(b),
    debtSigned: b.debts.some((d) => d.status === 'open'),
    qcComplete: !!b.order.qcDoneAt,
    // A credit note is issued too — it is not an invoice in force (audit 25/11).
    invoiced: !!activeInvoice(b.invoices),
    reissue: reissueDue(b.invoices),
  };
}

/**
 * Storage days beyond the free period while the car waits in "ready". Only acts signed before the
 * fast check-in carry a free-parking term; new jobs have no parking charge.
 */
export function storageDaysOver(b: OrderBundle, now = nowIso()): number {
  const free = b.intake?.conditions?.freeStorageDays;
  if (free === undefined || b.order.stage !== 'ready' || !b.order.readyAt || b.order.storageWaived) return 0;
  const days = Math.floor(hoursBetween(b.order.readyAt, now) / 24);
  return Math.max(0, days - free);
}

const STAMP: Partial<Record<Stage, keyof Order>> = {
  intake: 'arrivedAt',
  ready: 'readyAt',
  delivered: 'deliveredAt',
  closed: 'closedAt',
};

export async function changeStage(orderId: string, to: Stage, reason?: string): Promise<void> {
  const b = await loadOrderBundle(orderId);
  if (!b) throw new AppError('err.notFound');
  const from = b.order.stage;
  const check = checkTransition(from, to, stageContext(b));
  if (!check.ok) throw new AppError(check.reason);
  const backward = isBackward(from, to);
  if (backward && !reason?.trim()) throw new AppError('stageErr.reasonRequired');
  const typed = nowIso();
  // A job typed in after the fact (v0.53): its steps are stamped with its own last moment (the car's day, its invoice,
  // its payments) — the archive, the reports and the car's history put it on the day it was.
  const now = jobMoment(b, typed);
  const patch: Partial<Order> = { stage: to, stageChangedAt: now, updatedAt: typed };
  const stamp = STAMP[to];
  if (stamp && !b.order[stamp]) (patch as Record<string, unknown>)[stamp] = now;
  if (to === 'cancelled') {
    patch.outcome = 'cancelled';
    patch.cancelReason = reason;
  }
  if (to === 'delivered' && b.order.outcome === 'in_progress') patch.outcome = 'completed';
  // Quick close: the car is handed over at the same moment.
  if (to === 'closed' && from !== 'delivered') {
    if (!b.order.deliveredAt) patch.deliveredAt = now;
    if (b.order.outcome === 'in_progress') patch.outcome = 'completed';
  }
  if (backward && stageIndexOf(to) < stageIndexOf('ready')) patch.qcDoneAt = undefined;
  await db.transaction('rw', db.orders, db.events, async () => {
    await db.orders.update(orderId, patch);
    await logEvent(orderId, 'stage', { from, to, reason, backward });
  });
}

function stageIndexOf(s: Stage): number {
  return ['booked', 'intake', 'diagnostics', 'awaiting_approval', 'awaiting_parts', 'in_progress', 'quality_check', 'ready'].indexOf(s);
}

/** Try a transition and ignore rule failures (used for automatic moves). */
export async function tryStage(orderId: string, to: Stage): Promise<boolean> {
  try {
    await changeStage(orderId, to);
    return true;
  } catch (e) {
    if (e instanceof AppError) return false;
    throw e;
  }
}

export async function updateOrder(orderId: string, patch: Partial<Pick<Order, 'complaint' | 'promisedReadyAt' | 'bookedFor' | 'docLanguage' | 'storageWaived'>>) {
  await db.transaction('rw', db.orders, db.events, async () => {
    // The promised time and the booking: before and after (v1.110, the calm-decisions audit, D5 — «История» said only «Срок изменён»).
    const was = await db.orders.get(orderId);
    const moved: Partial<Record<'promisedReadyAt' | 'bookedFor', [string | null, string | null]>> = {};
    for (const f of ['promisedReadyAt', 'bookedFor'] as const) if (f in patch && was?.[f] !== patch[f]) moved[f] = [was?.[f] ?? null, patch[f] ?? null];
    // (v1.124: moved to another time — the customer was reminded of the one before: `bookingRemindedFor`)
    await db.orders.update(orderId, { ...patch, ...(moved.bookedFor && was?.bookingRemindedAt && !was.bookingRemindedFor ? { bookingRemindedFor: was.bookedFor } : {}), updatedAt: nowIso() });
    await logEvent(orderId, 'updated', { fields: Object.keys(patch), ...(Object.keys(moved).length ? { moved } : {}) });
  });
}

/**
 * The day of a job (v0.53, «…» → «День»): the car came that day — a day before today makes it a job typed in after the
 * fact (`backdated`), today makes it an ordinary one again. Not after today, nor after its first invoice or payment
 * (those keep their days); its steps already stamped keep theirs.
 */
export async function setJobDay(orderId: string, day: string): Promise<void> {
  // A job of a closed month stays on its day; none goes onto a day of one (v0.69).
  await assertJobOpen(orderId);
  await assertUnlocked(orderId);
  const job = await db.orders.get(orderId);
  if (job) assertDayOpen(await db.customers.get(job.customerId), day);
  await db.transaction('rw', [db.orders, db.invoices, db.payments, db.events, db.customers], async () => {
    const order = await db.orders.get(orderId);
    if (!order) throw new AppError('err.notFound');
    const [invoices, payments] = await Promise.all([db.invoices.where('orderId').equals(orderId).toArray(), db.payments.where('orderId').equals(orderId).toArray()]);
    const now = nowIso();
    const today = dubaiDate(now);
    if (day > today) throw new AppError('err.futureDate');
    if (day > lastJobDay(invoices, payments, today)) throw new AppError('err.afterJobDocs');
    const moved = (at: string) => onDubaiDay(at, day);
    const patch: Partial<Order> = { createdAt: moved(order.createdAt), backdated: day < today ? true : undefined, updatedAt: now };
    if (order.arrivedAt) patch.arrivedAt = moved(order.arrivedAt);
    // Not stamped yet with anything of its own: the step it is on starts that day too.
    if (order.stageChangedAt < patch.createdAt! || dubaiDate(order.stageChangedAt) === dubaiDate(order.createdAt)) patch.stageChangedAt = patch.createdAt;
    await db.orders.update(orderId, patch);
    // v1.172: the customer is a marketer's from this very job on — from its new day then.
    const steps = stepsMoved((await db.customers.get(order.customerId))?.marketer, order.createdAt, patch.createdAt!);
    if (steps) await db.customers.update(order.customerId, { marketer: steps });
    await logEvent(orderId, 'updated', { fields: ['day'], day });
  });
}

/** The job's mechanics, as a list (one, several or none); `mechanicId` keeps the first. */
async function setMechanics(orderId: string, ids: string[]): Promise<void> {
  await db.orders.update(orderId, { mechanicIds: ids, mechanicId: ids[0], updatedAt: nowIso() });
  await logEvent(orderId, 'mechanic', { employeeIds: ids });
}

/** One mechanic on the job and no other (or nobody). */
export async function assignMechanic(orderId: string, employeeId: string | undefined): Promise<void> {
  await db.transaction('rw', db.orders, db.events, () => setMechanics(orderId, employeeId ? [employeeId] : []));
}

/** A mechanic put on the job, or taken off it — a job can have several (domain/crew.ts). */
export async function toggleMechanic(orderId: string, employeeId: string): Promise<string[]> {
  return db.transaction('rw', db.orders, db.events, async () => {
    const order = await db.orders.get(orderId);
    if (!order) throw new AppError('err.notFound');
    const ids = toggled(mechanicsOf(order), employeeId);
    await setMechanics(orderId, ids);
    return ids;
  });
}

/** Everything a deleted job took with it, to bring it back ("Undo"). */
export interface DeletedJob {
  order: Order;
  events: OrderEvent[];
  items: OrderItem[];
  inspections: Inspection[];
  marks: DamageMark[];
  media: Media[];
  blobs: MediaBlob[];
  messages: MessageLog[];
  incidents: Incident[];
  notes?: JobNote[];
  /** v1.154.1: its copies, now of the job it was itself made from (domain/jobCopy.ts `copiesAfter`) — what they said before. */
  copies?: { id: string; copyOf: NonNullable<Order['copyOf']>; was: NonNullable<Order['copyOf']> }[];
  /** Money-book entries that were for this job: they stay in the book, only unlinked from it. */
  expenseIds: string[];
  incomeIds: string[];
  /** Deleted with its records (v0.38): its documents, answers, debts, claims, returns — and its money, for "Undo". */
  records?: {
    invoices: Invoice[];
    debts: Debt[];
    versions: EstimateVersion[];
    decisions: ItemDecision[];
    addenda: Addendum[];
    claims: Claim[];
    supplierReturns: SupplierReturn[];
    /** Claims whose warranty job this was: they forget it. */
    warrantyClaimIds: string[];
    money: EntryBack;
  };
}

const JOB_TABLES = () => [
  db.orders,
  db.events,
  db.items,
  db.inspections,
  db.damageMarks,
  db.media,
  db.mediaBlobs,
  db.messages,
  db.incidents,
  db.notes,
  db.claims,
  db.invoices,
  db.payments,
  db.debts,
  db.versions,
  db.decisions,
  db.supplierReturns,
  db.expenses,
  db.incomes,
];

/** What a job holds that a plain deletion must not take (v0.38: the sheet lists it) and the money taken for it. */
export interface JobHolds {
  holds: DeleteBlock[];
  invoices: string[];
  paidFils: number;
}

export async function jobHolds(orderId: string): Promise<JobHolds> {
  const [invoices, payments, debts, versions, decisions, inspections, claims, supplierReturns] = await Promise.all([
    db.invoices.where('orderId').equals(orderId).toArray(),
    db.payments.where('orderId').equals(orderId).toArray(),
    db.debts.where('orderId').equals(orderId).toArray(),
    db.versions.where('orderId').equals(orderId).toArray(),
    db.decisions.where('orderId').equals(orderId).toArray(),
    db.inspections.where('orderId').equals(orderId).toArray(),
    db.claims.where('orderId').equals(orderId).toArray(),
    db.supplierReturns.where('orderId').equals(orderId).toArray(),
  ]);
  const items = await db.items.where('orderId').equals(orderId).primaryKeys();
  const owners = [orderId, ...inspections.map((i) => i.id), ...items];
  const lockedMedia = (await db.media.where('ownerId').anyOf(owners).toArray()).some((m) => m.locked);
  const paidFils = payments.reduce((s, p) => s + (p.kind === 'refund' ? -p.amountFils : p.amountFils), 0);
  return {
    holds: whatJobHolds({ invoices, payments, debts, versions, decisions, inspections, claims, supplierReturns, lockedMedia }),
    invoices: invoices.sort((a, b) => a.issuedAt.localeCompare(b.issuedAt)).map((i) => i.number),
    paidFils,
  };
}

/** Why this job cannot be deleted (domain/deletion.ts), or undefined when it can. */
export async function jobDeleteBlock(orderId: string): Promise<DeleteBlock | undefined> {
  const [invoices, payments, debts, versions, decisions, inspections, claims, supplierReturns] = await Promise.all([
    db.invoices.where('orderId').equals(orderId).toArray(),
    db.payments.where('orderId').equals(orderId).toArray(),
    db.debts.where('orderId').equals(orderId).toArray(),
    db.versions.where('orderId').equals(orderId).toArray(),
    db.decisions.where('orderId').equals(orderId).toArray(),
    db.inspections.where('orderId').equals(orderId).toArray(),
    db.claims.where('orderId').equals(orderId).toArray(),
    db.supplierReturns.where('orderId').equals(orderId).toArray(),
  ]);
  const items = await db.items.where('orderId').equals(orderId).primaryKeys();
  const owners = [orderId, ...inspections.map((i) => i.id), ...items];
  const lockedMedia = (await db.media.where('ownerId').anyOf(owners).toArray()).some((m) => m.locked);
  return whyJobStays({ invoices, payments, debts, versions, decisions, inspections, claims, supplierReturns, lockedMedia });
}

/**
 * Delete a job opened by mistake, with everything in it (works, photos, unsigned reports, messages, its
 * journal). Plainly — only a job without documents and money (see jobDeleteBlock); `withRecords` (v0.38, the user's
 * call, after the manager confirmed it): any job — its invoices and credit notes, debts, sent estimates and the
 * customer's answers, signed reports, claims, returns to suppliers and their stored PDFs go too, and its payments as
 * each would by itself (`takeJobPayments`: the cash box and the day closings follow). Invoice numbers are not given
 * again (the counter goes on). Its car and customer stay, money-book entries for it stay in the book unlinked.
 * Returns what is needed to undo it.
 */
export async function deleteJob(orderId: string, opts: { withRecords?: boolean } = {}): Promise<DeletedJob> {
  await assertJobOpen(orderId);
  return db.transaction('rw', opts.withRecords ? db.tables : JOB_TABLES(), async () => {
    const order = await db.orders.get(orderId);
    if (!order) throw new AppError('err.notFound');
    const block = opts.withRecords ? undefined : await jobDeleteBlock(orderId);
    if (block) throw new AppError(`order.deleteBlock.${block}`);
    const records = opts.withRecords ? await takeRecords(orderId) : undefined;
    const [events, items, inspections, messages, incidents, expenses, incomes, notes] = await Promise.all([
      db.events.where('orderId').equals(orderId).toArray(),
      db.items.where('orderId').equals(orderId).toArray(),
      db.inspections.where('orderId').equals(orderId).toArray(),
      db.messages.where('orderId').equals(orderId).toArray(),
      db.incidents.where('orderId').equals(orderId).toArray(),
      db.expenses.where('orderId').equals(orderId).toArray(),
      db.incomes.where('orderId').equals(orderId).toArray(),
      db.notes.where('orderId').equals(orderId).toArray(),
    ]);
    const inspIds = inspections.map((i) => i.id);
    // The bin's lines (v0.68) keep their photos until the job goes.
    const owners = [orderId, ...inspIds, ...items.map((i) => i.id), ...(order.removedLines ?? []).map((r) => r.item.id), ...incidents.map((i) => i.id), ...notes.map((n) => n.id)];
    if (records) {
      // Their papers: invoices' and estimates' PDFs, a debt's signature and paper, a receipt, a claim's photos.
      const r = records;
      owners.push(...[r.invoices, r.debts, r.versions, r.claims, r.supplierReturns].flat().map((x) => x.id), ...((r.money.gone.payments ?? []) as { id: string }[]).map((p) => p.id));
    }
    const media = await db.media.where('ownerId').anyOf(owners).toArray();
    const blobs = (await db.mediaBlobs.bulkGet(media.map((m) => m.id))).filter((b): b is NonNullable<typeof b> => !!b);
    const marks = inspIds.length ? await db.damageMarks.where('inspectionId').anyOf(inspIds).toArray() : [];
    for (const e of expenses) await db.expenses.update(e.id, { orderId: undefined });
    for (const i of incomes) await db.incomes.update(i.id, { orderId: undefined });
    await db.damageMarks.bulkDelete(marks.map((m) => m.id));
    await db.mediaBlobs.bulkDelete(media.map((m) => m.id));
    if (records) await purge(db.media, media.map((m) => m.id));
    else await db.media.bulkDelete(media.map((m) => m.id));
    if (records) await purge(db.inspections, inspIds);
    else await db.inspections.bulkDelete(inspIds);
    await db.items.bulkDelete(items.map((i) => i.id));
    await db.messages.bulkDelete(messages.map((m) => m.id));
    await db.incidents.bulkDelete(incidents.map((i) => i.id));
    await db.notes.bulkDelete(notes.map((n) => n.id));
    await purgeJournal(events.map((e) => e.id));
    const copies = order.copyOf ? copiesAfter(order, await db.orders.filter((o) => o.copyOf?.id === orderId).toArray()) : [];
    for (const c of copies) await db.orders.update(c.id, { copyOf: c.copyOf });
    await db.orders.delete(orderId);
    return { order, events, items, inspections, marks, media, blobs, messages, incidents, notes, copies, expenseIds: expenses.map((e) => e.id), incomeIds: incomes.map((i) => i.id), records };
  });
}

/** A job deleted with its records (v0.38): they go — the guarded ones only by this deletion (`purge`) — and its money. */
async function takeRecords(orderId: string): Promise<NonNullable<DeletedJob['records']>> {
  const [invoices, debts, versions, decisions, claims, supplierReturns, inspIds, warranty] = await Promise.all([
    db.invoices.where('orderId').equals(orderId).toArray(),
    db.debts.where('orderId').equals(orderId).toArray(),
    db.versions.where('orderId').equals(orderId).toArray(),
    db.decisions.where('orderId').equals(orderId).toArray(),
    db.claims.where('orderId').equals(orderId).toArray(),
    db.supplierReturns.where('orderId').equals(orderId).toArray(),
    db.inspections.where('orderId').equals(orderId).primaryKeys(),
    db.claims.filter((c) => c.warrantyOrderId === orderId).toArray(),
  ]);
  const addenda = inspIds.length ? await db.addenda.where('inspectionId').anyOf(inspIds).toArray() : [];
  const money = await takeJobPayments(orderId);
  await purge(db.decisions, decisions.map((x) => x.id));
  await purge(db.versions, versions.map((x) => x.id));
  await purge(db.invoices, invoices.map((x) => x.id));
  await purge(db.debts, debts.map((x) => x.id));
  await purge(db.addenda, addenda.map((x) => x.id));
  await db.claims.bulkDelete(claims.map((x) => x.id));
  await db.supplierReturns.bulkDelete(supplierReturns.map((x) => x.id));
  for (const c of warranty) await db.claims.update(c.id, { warrantyOrderId: undefined });
  return { invoices, debts, versions, decisions, addenda, claims, supplierReturns, warrantyClaimIds: warranty.map((c) => c.id), money };
}

/** "Undo" right after deleting a job: everything comes back as it was (its money — as an operation's "Undo" brings it). */
export async function restoreJob(d: DeletedJob): Promise<void> {
  await db.transaction('rw', d.records ? db.tables : JOB_TABLES(), async () => {
    const r = d.records;
    if (r) {
      await db.invoices.bulkPut(r.invoices);
      await db.debts.bulkPut(r.debts);
      await db.versions.bulkPut(r.versions);
      await db.decisions.bulkPut(r.decisions);
      await db.addenda.bulkPut(r.addenda);
      await db.claims.bulkPut(r.claims);
      await db.supplierReturns.bulkPut(r.supplierReturns);
      for (const id of r.warrantyClaimIds) await db.claims.update(id, { warrantyOrderId: d.order.id });
    }
    await db.orders.put(d.order);
    // (one linked on since — its own next job deleted too — keeps what it says now: the visit is the same)
    for (const c of d.copies ?? []) if ((await db.orders.get(c.id))?.copyOf?.id === c.copyOf.id) await db.orders.update(c.id, { copyOf: c.was });
    await db.events.bulkPut(d.events);
    await db.items.bulkPut(d.items);
    await db.inspections.bulkPut(d.inspections);
    await db.damageMarks.bulkPut(d.marks);
    await db.media.bulkPut(d.media);
    await db.mediaBlobs.bulkPut(d.blobs);
    await db.messages.bulkPut(d.messages);
    await db.incidents.bulkPut(d.incidents);
    if (d.notes) await db.notes.bulkPut(d.notes);
    for (const id of d.expenseIds) await db.expenses.update(id, { orderId: d.order.id });
    for (const id of d.incomeIds) await db.incomes.update(id, { orderId: d.order.id });
  });
  if (d.records) await restoreEntry(d.records.money);
}

export async function markNoShow(orderId: string, reason: string): Promise<void> {
  await changeStage(orderId, 'cancelled', reason || 'no_show');
  await db.orders.update(orderId, { outcome: 'no_show' });
}

/**
 * The customer refused the repair after diagnostics: open items are cancelled, the diagnostics fee
 * agreed in the intake act stays, and the car goes to "ready" for handover.
 */
export async function declineRepair(orderId: string): Promise<void> {
  const b = await loadOrderBundle(orderId);
  if (!b) throw new AppError('err.notFound');
  if (!['diagnostics', 'awaiting_approval'].includes(b.order.stage)) throw new AppError('stageErr.notAllowed');
  const fee = b.intake?.conditions?.diagnosticsFeeFils ?? 0;
  const now = nowIso();
  await db.transaction('rw', [db.items, db.orders, db.events], async () => {
    for (const i of b.items) {
      if (i.approvalState === 'draft' || i.approvalState === 'pending') {
        if (i.approvalState === 'draft') await db.items.delete(i.id);
        else await db.items.update(i.id, { approvalState: 'declined' });
      }
    }
    if (fee > 0 && !b.items.some((i) => i.kind === 'fee' && i.approvalState === 'approved')) {
      await db.items.add({
        id: uid(),
        orderId,
        kind: 'fee',
        block: 'A',
        titleRu: 'Диагностика',
        titleEn: 'Diagnostics',
        qty: 1,
        unit: 'pcs',
        unitPriceFils: fee,
        vatRateBp: b.settings.vatRateBp,
        approvalState: 'approved',
        done: true,
        doneAt: now,
        createdAt: now,
      });
    }
    await db.orders.update(orderId, { outcome: 'repair_declined', stage: 'ready', readyAt: now, stageChangedAt: now, updatedAt: now });
    await logEvent(orderId, 'repair_declined', { diagnosticsFee: fee });
  });
}

export async function saveQc(orderId: string, checks: Record<string, boolean>): Promise<void> {
  await db.orders.update(orderId, { qcChecks: checks, updatedAt: nowIso() });
}

export async function completeQc(orderId: string, checks: Record<string, boolean>): Promise<void> {
  await db.transaction('rw', db.orders, db.events, async () => {
    await db.orders.update(orderId, { qcChecks: checks, qcDoneAt: nowIso() });
    await logEvent(orderId, 'qc_done', { checks });
  });
  await changeStage(orderId, 'ready');
}

export async function setTestDrive(orderId: string, patch: { testDriveStartKm?: number; testDriveEndKm?: number }) {
  await db.transaction('rw', db.orders, db.events, async () => {
    await db.orders.update(orderId, { ...patch, updatedAt: nowIso() });
    await logEvent(orderId, 'test_drive', patch);
  });
}
