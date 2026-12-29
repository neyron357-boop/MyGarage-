import { db } from '../db/db';
import { nowIso } from '../domain/dates';
import { partKey } from '../domain/diagSummary';
import { activeInvoice } from '../domain/invoice';
import { jobLines } from '../domain/flow';
import { sameOnJob } from '../domain/lineTwins';
import { orderLocked } from '../domain/orderLock';
import { isHistory } from '../domain/scanDiag';
import { priceFromEntered, rateFor, vatModeOf } from '../domain/vat';
import type { Customer, Order, OrderItem, ScanLink, Vehicle } from '../domain/types';
import { AppError } from './errors';
import { addItem, removeItem } from './estimate';
import { syncStage } from './flow';
import { placeLabourLast } from './labourLine';
import { syncLabourNames } from './labourName';
import { createOrder, deleteJob } from './orders';
import { setScanLink } from './scanDiags';
import { getSettings } from './settings';
import { aiTrust } from './aiTrust';

/*
 * «В заказ» (v1.105, the owner: «если есть один связанный открытый заказ, одним нажатием добавляй выбранную деталь в черновик с
 * возможностью отмены. При нескольких заказах покажи выбор, при отсутствии предложи создать заказ с подставленными автомобилем и
 * клиентом. Не создавай фиктивного клиента… защищай от дублей… ничего не добавляй автоматически без выбора пользователя и не считай
 * добавление подтверждённой заменой, закупкой или выставленным счётом»): the parts the AI summary named, put on a job only by a
 * person's tap — draft lines (`OrderItem.fromDiag`: the session, its codes), no price unless typed, no labour line brought (a
 * hypothesis, not a decision), the session linked to the job. The same part twice — once (by the session's part, else by the line's
 * name on the job). Each step with «Отменить».
 */

export interface DiagPick {
  name: string;
  qty: number;
  /** The price typed (fils, as the line's prices are typed — with VAT or without, `pricesIncludeVat`); none — no price. */
  priceFils?: number;
  /** The fault codes it stands on (as LAUNCH wrote them). */
  codes: string[];
  key?: string;
}

const OPEN = (o: Order) => !['closed', 'cancelled'].includes(o.stage) && !o.archivedAt;

/** Where the session's parts can go: its own open job, else the car's open jobs; the car and its customer for a new one. */
export async function diagTargets(diagId: string): Promise<{ link?: ScanLink; jobs: Order[]; car?: Vehicle; customer?: Customer; fresh: boolean }> {
  const d = await db.scanDiags.get(diagId);
  const link = await db.scanLinks.get(diagId);
  const own = link?.orderId ? await db.orders.get(link.orderId) : undefined;
  const car = link?.vehicleId ? await db.vehicles.get(link.vehicleId) : own ? await db.vehicles.get(own.vehicleId) : undefined;
  const customer = car?.customerId ? await db.customers.get(car.customerId) : undefined;
  const jobs = own && OPEN(own) ? [own] : car ? (await db.orders.where('vehicleId').equals(car.id).toArray()).filter(OPEN).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : [];
  return { link, jobs, car, customer, fresh: !!d && !isHistory(d) };
}

export interface DiagAdded {
  orderId: string;
  diagId: string;
  added: OrderItem[];
  /** The names already on the job (not added again). */
  already: string[];
  /** The session's link before (for «Отменить»); `linked` — it was linked to this job here. */
  linkWas?: ScanLink;
  linked: boolean;
}

/** The parts on a job: drafts, each once; the session linked to the job (by hand) when it was not. */
export async function addDiagParts(orderId: string, diagId: string, picks: DiagPick[]): Promise<DiagAdded> {
  const order = await db.orders.get(orderId);
  if (!order || !OPEN(order)) throw new AppError('err.notFound');
  if (orderLocked(order)) throw new AppError('lock.on');
  if (activeInvoice(await db.invoices.where('orderId').equals(orderId).toArray())) throw new AppError('err.invoiceExists');
  const settings = await getSettings();
  const items = jobLines(await db.items.where('orderId').equals(orderId).toArray());
  const at = nowIso();
  const out: DiagAdded = { orderId, diagId, added: [], already: [], linked: false };
  const seen = new Set<string>();
  for (const p of picks) {
    const name = p.name.replace(/\s+/g, ' ').trim();
    const key = p.key || partKey(name);
    if (!name || seen.has(key)) continue;
    seen.add(key);
    const twin = items.find((i) => i.fromDiag?.id === diagId && i.fromDiag.key === key) ?? sameOnJob(order, items, name);
    if (twin) {
      out.already.push(name);
      continue;
    }
    const vat = vatModeOf(undefined, settings.pricesIncludeVat);
    const price = p.priceFils && p.priceFils > 0 ? { ...priceFromEntered(p.priceFils, settings.vatRateBp, vat), vatRateBp: rateFor(vat, settings.vatRateBp) } : {};
    const titles = /[а-яё]/i.test(name) ? { titleRu: name } : { titleEn: name };
    const item = await addItem(orderId, { kind: 'part', block: 'A', qty: Math.max(1, Math.min(99, Math.round(p.qty) || 1)), ...titles, ...price, fromDiag: { id: diagId, codes: [...new Set(p.codes)].slice(0, 12), key, at } });
    out.added.push(item);
    items.push(item);
  }
  const link = await db.scanLinks.get(diagId);
  if (out.added.length && link?.orderId !== orderId) {
    out.linkWas = link;
    out.linked = true;
    await setScanLink(diagId, { id: diagId, vehicleId: order.vehicleId, orderId, by: 'hand', at });
  }
  if (out.added.length) {
    await placeLabourLast(orderId);
    await syncStage(orderId);
    aiTrust('diag', 'taken', out.added.length);
  }
  return out;
}

/** «Отменить»: the lines added go (still drafts — never sent), the session's link back as it was. */
export async function undoDiagParts(r: DiagAdded): Promise<void> {
  for (const i of r.added) {
    const now = await db.items.get(i.id);
    if (now?.approvalState === 'draft') await removeItem(i.id);
  }
  if (r.linked) await setScanLink(r.diagId, r.linkWas);
  if (r.added.length) {
    await syncLabourNames(r.orderId);
    await syncStage(r.orderId);
    aiTrust('diag', 'undone', r.added.length);
  }
}

export interface DiagJobMade extends DiagAdded {
  made: true;
}

/**
 * No open job: one made for the car and its own customer (never a customer made up — a car without one goes to «Новый заказ»), the
 * parts on it, the session linked. «Отменить» — `undoDiagJob`.
 */
export async function diagJob(diagId: string, picks: DiagPick[]): Promise<DiagJobMade> {
  const t = await diagTargets(diagId);
  if (!t.car || !t.customer) throw new AppError('err.notFound');
  const linkWas = t.link;
  const o = await createOrder({ customerId: t.customer.id, vehicleId: t.car.id, complaint: '', arrivedNow: t.fresh });
  const r = await addDiagParts(o.id, diagId, picks);
  if (!r.linked) await setScanLink(diagId, { id: diagId, vehicleId: t.car.id, orderId: o.id, by: 'hand', at: nowIso() });
  return { ...r, linkWas, linked: true, made: true };
}

export async function undoDiagJob(r: DiagJobMade): Promise<void> {
  await deleteJob(r.orderId).catch(() => undefined);
  await setScanLink(r.diagId, r.linkWas);
  if (r.added.length) aiTrust('diag', 'undone', r.added.length);
}

/** The session's parts already on its jobs: the part's key → the job's number (a card says «В заказе №…»). */
export async function diagPartsOnJobs(diagId: string): Promise<Map<string, { orderId: string; number: number; itemId: string }>> {
  const out = new Map<string, { orderId: string; number: number; itemId: string }>();
  const links = await db.scanLinks.get(diagId);
  const d = await db.scanDiags.get(diagId);
  if (!d) return out;
  const orderIds = new Set<string>();
  if (links?.orderId) orderIds.add(links.orderId);
  if (links?.vehicleId) for (const o of await db.orders.where('vehicleId').equals(links.vehicleId).toArray()) orderIds.add(o.id);
  for (const id of orderIds) {
    const o = await db.orders.get(id);
    if (!o) continue;
    for (const i of jobLines(await db.items.where('orderId').equals(id).toArray())) if (i.fromDiag?.id === diagId) out.set(i.fromDiag.key, { orderId: id, number: o.number, itemId: i.id });
  }
  return out;
}

/* ---------- From «Новый заказ» (no car or no customer in the base) ---------- */

const PENDING = 'mygarage.diagParts';
type Held = { diagId: string; picks: DiagPick[]; at: number };
let held: Held | undefined;

/** The parts chosen for a job not made yet: kept on this device until «Новый заказ» makes it (this tab only). */
export function holdDiagParts(diagId: string, picks: DiagPick[]) {
  held = { diagId, picks, at: Date.now() };
  try {
    sessionStorage.setItem(PENDING, JSON.stringify(held));
  } catch {
    // no storage (a test) — the memory holds them
  }
}

function takeHeld(): Held | undefined {
  let h = held;
  held = undefined;
  try {
    h ??= JSON.parse(sessionStorage.getItem(PENDING) ?? 'null') ?? undefined;
    sessionStorage.removeItem(PENDING);
  } catch {
    // none
  }
  return h;
}

/** The new job made from the session (`/orders/new?scan=`): linked to it, the parts held for it put on it (once). */
export async function afterJobFromDiag(diagId: string, orderId: string): Promise<DiagAdded | undefined> {
  const link = await db.scanLinks.get(diagId);
  if (!link?.orderId) await db.scanLinks.put({ id: diagId, vehicleId: (await db.orders.get(orderId))?.vehicleId, orderId, by: 'hand', at: nowIso() });
  const h = takeHeld();
  if (!h || h.diagId !== diagId || Date.now() - h.at > 3_600_000 || !h.picks?.length) return undefined;
  return addDiagParts(orderId, diagId, h.picks);
}
