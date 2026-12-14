import { db } from '../db/db';
import { liveLines } from '../domain/flow';
import { activeInvoice } from '../domain/invoice';
import { byPosition, lineName } from '../domain/items';
import { withRemoved } from '../domain/bin';
import { nowIso } from '../domain/dates';
import { labourWords, workOfParts } from '../domain/labourName';
import { labourGuess, type LabourJob } from '../domain/labourPrice';
import { labourClassOf, labourWork, listGuess, listPrice, type LabourRates, type PartLine } from '../domain/labourRates';
import { isLabourCharge } from '../domain/linePrices';
import type { Order, OrderItem } from '../domain/types';
import { chosenGroup, groupsOf, hasGroups, linesByGroup } from '../domain/lineGroups';
import { getSettings, saveSettings } from './settings';

/*
 * The labour charge kept by the app (v0.90, the owner's note #70: «всегда внизу должна быть оплата труда — закрепить внизу…
 * чтоб я сам каждый раз не добавлял… в каждом инвойсе есть, если я принудительно это сам не убираю»; «сам заполнял названия
 * и выставлял цены автоматически»): last of the job's lines, priced by the garage's labour price list (v1.66,
 * domain/labourRates.ts — the parts it does not know by the history, domain/labourPrice.ts) while nobody typed its price; named by the parts as before (domain/labourName.ts). Added by itself with a job's first part —
 * `ensureLabourLine` (services/estimate.ts); taken off by hand — not again on that job (`Order.labourOff`).
 */

/** A labour charge: work done here, named by the labour words («LABOUR CHARGES», «LABOR CHARGE: …», «ОПЛАТА ТРУДА»). */
export const isCharge = (i: OrderItem): boolean => i.kind === 'labor' && !i.outsource && isLabourCharge(i.titleEn || i.titleRu || '');

/** The price on it is the history's (or none yet): it may follow the parts. */
const byHistory = (i: OrderItem) => !i.unitPriceFils || (!!i.labourGuess && i.unitPriceFils === i.labourGuess.fils && i.unitGrossFils === i.labourGuess.gross);

/** The parts' names, in the lines' order. */
// A line whose kind the app only guessed («Авто», `autoKind`) is not counted yet (v1.18.4, stress audit Б10: the labour
// charge came and went by itself while the kind was unsure).
const partsOf = (items: OrderItem[]) =>
  liveLines(items)
    .filter((i) => i.kind === 'part' && !i.autoKind)
    .sort(byPosition)
    .map((i) => lineName((i.titleEn || i.titleRu || '').trim()))
    .filter(Boolean);

/** The parts with their quantities (v1.66: the price list counts pieces — «2 × FRONT WHEEL BEARING», «… LEFT & RIGHT»). */
const partLinesOf = (items: OrderItem[]): PartLine[] =>
  liveLines(items)
    .filter((i) => i.kind === 'part' && !i.autoKind)
    .sort(byPosition)
    .map((i) => ({ title: lineName((i.titleEn || i.titleRu || '').trim()), qty: i.qty || 1 }))
    .filter((p) => p.title);

/** Every part is fitted with no labour of its own (a battery, tyres, fluids — v1.66; the owner's price may say otherwise): no labour charge. */
const freeOnly = (items: OrderItem[], own: LabourRates | undefined) => listPrice(partLinesOf(items), 'car', own).free;

let history: { key: string; at: number; jobs: LabourJob[]; words?: string } | undefined;

/** How long the garage's history is kept when nothing was added to or taken from it (a price changed elsewhere). */
const HISTORY_MS = 5 * 60_000;

/**
 * The garage's earlier jobs with a labour charge and parts (read again when the lines or jobs changed, else in five minutes).
 * v1.65: for a job, its own lines are not counted in what "changed" — they are not its history (`labourGuess` leaves its job
 * out), and each part added to a job with the app's labour line read every line, job and car of the garage again (thousands
 * of records on the phone's main thread, at every line).
 */
async function labourHistory(orderId = ''): Promise<LabourJob[]> {
  const [allLines, allJobs, own] = await Promise.all([db.items.count(), db.orders.count(), orderId ? db.items.where('orderId').equals(orderId).count() : 0]);
  const key = `${db.name}|${orderId}|${allLines - own}|${allJobs}`;
  if (history && history.key === key && Date.now() - history.at < HISTORY_MS) return history.jobs;
  const [items, orders, vehicles] = await Promise.all([db.items.toArray(), db.orders.toArray(), db.vehicles.toArray()]);
  const cars = new Map(vehicles.map((v) => [v.id, v]));
  const byJob = new Map<string, OrderItem[]>();
  for (const i of items) byJob.set(i.orderId, [...(byJob.get(i.orderId) ?? []), i]);
  const jobs: LabourJob[] = [];
  const said = new Map<string, number>();
  for (const i of items) if (isCharge(i)) said.set(labourWords(i.titleEn || i.titleRu || ''), (said.get(labourWords(i.titleEn || i.titleRu || '')) ?? 0) + 1);
  for (const o of orders) {
    if (o.stage === 'cancelled') continue;
    const lines = byJob.get(o.id) ?? [];
    const parts = partsOf(lines);
    if (!parts.length) continue;
    const said = lines.filter((i) => i.unitPriceFils > 0 && i.approvalState !== 'declined' && i.approvalState !== 'cancelled' && !i.unconfirmed);
    // v1.22 («ещё умнее по истории»): a job with no labour charge but work of its own about its parts («FRONT BRAKE PADS
    // REPLACEMENT · 150») — that work is its labour for those parts.
    const own = said.filter(isCharge);
    const charges = own.length ? own : said.filter((i) => i.kind === 'labor' && !i.outsource && !i.autoKind && !i.follow && workOfParts(lineName((i.titleEn || i.titleRu || '').trim()), parts));
    if (!charges.length) continue;
    const net = charges.reduce((s, i) => s + i.unitPriceFils * (i.qty || 1), 0);
    const typedGross = charges.every((i) => i.unitGrossFils !== undefined);
    const v = cars.get(o.vehicleId);
    jobs.push({
      orderId: o.id,
      vehicleId: o.vehicleId,
      customerId: o.customerId,
      make: v?.make,
      model: v?.model,
      at: o.arrivedAt ?? o.createdAt,
      parts,
      net,
      ...(typedGross ? { gross: charges.reduce((s, i) => s + (i.unitGrossFils ?? 0) * (i.qty || 1), 0) } : {}),
    });
  }
  history = { key, at: Date.now(), jobs, words: [...said].sort((a, b) => b[1] - a[1])[0]?.[0] };
  return jobs;
}

/** The labour words the garage writes most («LABOUR CHARGES», «LABOR CHARGE»…) — the app's own line is called so. */
export async function usualLabourWords(): Promise<string> {
  await labourHistory();
  return history?.words || 'LABOUR CHARGES';
}

/**
 * Work of the job's own that is not the labour charge (a repair, a service — «FRONT BRAKE PADS REPLACEMENT», «OIL CHANGE»):
 * it carries the labour — the app adds none beside it (that would charge the work twice).
 */
// Only work about the job's parts carries their labour (v1.18.4, stress audit Б4: any work typed — a wash, a diagnosis —
// took the labour charge away, silently): `workOfParts` (domain/labourName.ts).
/** Any work of the job's own (it was there first: the app adds no labour charge beside it — v0.90). */
// (Not a service the parts brought by themselves — an alignment, a skimming, v1.76: they are not the labour of the parts.)
const anyOwnWork = (items: OrderItem[]) => items.some((i) => i.kind === 'labor' && !i.autoKind && !i.outsource && !i.follow && !isCharge(i) && ['draft', 'pending', 'approved'].includes(i.approvalState));
/** Work about the parts — it takes the app's labour charge off once it is there (v1.18.4, Б4). */
const ownWork = (items: OrderItem[]) =>
  items.some((i) => i.kind === 'labor' && !i.autoKind && !i.outsource && !i.follow && !isCharge(i) && ['draft', 'pending', 'approved'].includes(i.approvalState) && workOfParts(lineName((i.titleEn || i.titleRu || '').trim()), partsOf(items)));

/** Who is told when the app's own labour charge goes by itself (the job's screen: «Оплата труда убрана · Отменить»). */
const goneListeners = new Set<(orderId: string, itemId: string) => void>();
export function onLabourGone(f: (orderId: string, itemId: string) => void): () => void {
  goneListeners.add(f);
  return () => goneListeners.delete(f);
}

/**
 * The job wants a labour charge the app adds: open, no invoice, parts and no work of its own, not taken off by hand. v1.45 (#40): of
 * a group — its lines as if it were the job's (each alternative its own labour); none — the job's group.
 */
export async function wantsLabour(orderId: string, group?: string): Promise<boolean> {
  const [order, all, invoices] = await Promise.all([db.orders.get(orderId), db.items.where('orderId').equals(orderId).toArray(), db.invoices.where('orderId').equals(orderId).toArray()]);
  if (!order || order.labourOff || order.imported || order.stage === 'closed' || order.stage === 'cancelled' || activeInvoice(invoices)) return false;
  const items = linesOfGroup(order, all, group);
  return partsOf(items).length > 0 && !items.some(isCharge) && !anyOwnWork(items) && !freeOnly(items, (await getSettings()).labourRates);
}

/** The lines of a group as if it were the job's (v1.45); a job with no groups — all its lines. */
function linesOfGroup(order: Order, items: OrderItem[], group?: string): OrderItem[] {
  if (!hasGroups(order)) return items;
  const at = groupsOf(order).findIndex((g) => g.id === (group ?? chosenGroup(order)));
  return linesByGroup(order, items)[Math.max(0, at)];
}

/**
 * The job's labour charge last of its lines (the owner: «закрепить внизу») — after a line is added by hand (a document
 * carried over keeps the paper's order). Not after the invoice.
 */
export async function placeLabourLast(orderId: string): Promise<void> {
  const [items, invoices] = await Promise.all([db.items.where('orderId').equals(orderId).toArray(), db.invoices.where('orderId').equals(orderId).toArray()]);
  // v1.76: the services the parts brought by themselves (an alignment, a skimming) — after the lines, before the labour charge.
  if (activeInvoice(invoices) || !items.some((i) => isCharge(i) || !!i.follow)) return;
  const sorted = [...items].sort(byPosition);
  const follows = (i: OrderItem) => !!i.follow && !isCharge(i);
  const want = [...sorted.filter((i) => !isCharge(i) && !follows(i)), ...sorted.filter(follows), ...sorted.filter(isCharge)];
  if (!want.some((i, k) => sorted[k].id !== i.id || i.position !== k)) return;
  await db.transaction('rw', db.items, async () => {
    for (let k = 0; k < want.length; k++) if (want[k].position !== k) await db.items.update(want[k].id, { position: k });
  });
}

/**
 * The job's labour charge at its price: the history's while nobody typed one (one labour charge, a draft, one of it); the
 * app's own, untouched, goes when the parts it was for have all gone, or work of the job's own came (that carries the
 * labour). Not on a closed job or after the invoice.
 */
export async function settleLabour(orderId: string): Promise<LabourRead | undefined> {
  const [order, all, invoices] = await Promise.all([db.orders.get(orderId), db.items.where('orderId').equals(orderId).toArray(), db.invoices.where('orderId').equals(orderId).toArray()]);
  if (!order || order.stage === 'closed' || order.stage === 'cancelled' || activeInvoice(invoices)) return { order, items: all };
  // Each group its own labour charge (v1.45, #40): the rules below on its lines, as if it were the job's.
  let wrote = false;
  for (const items of linesByGroup(order, all)) if (await settleIn(order, items)) wrote = true;
  return wrote ? undefined : { order, items: all };
}

/** The job and its lines as `settleLabour` read them, when it changed nothing (v1.65: `syncLabourNames` read them again). */
export interface LabourRead {
  order?: Order;
  items: OrderItem[];
}

/** True — it changed the lines. */
async function settleIn(order: Order, items: OrderItem[]): Promise<boolean> {
  const orderId = order.id;
  const charges = items.filter(isCharge);
  if (!charges.length) return false;
  const parts = partsOf(items);

  // Its own line, nobody's work in it, the parts gone, the job's own work come, or only parts fitted free (v1.66: a battery, tyres
  // — the garage charges no labour for them): off again (as it came).
  const lone = charges.length === 1 ? charges[0] : undefined;
  if (lone?.autoLabour && (!parts.length || ownWork(items) || freeOnly(items, (await getSettings()).labourRates)) && lone.approvalState === 'draft' && !lone.ownName && byHistory(lone) && !lone.mediaIds?.length) {
    // Into the job's bin, not gone for good (v1.18.4, Б4): back with «Отменить» as a line of the job's own.
    await db.transaction('rw', db.items, db.orders, async () => {
      await db.items.delete(lone.id);
      const { autoLabour: _own, labourGuess: _guess, ...kept } = lone;
      // (read again: another group's labour charge may have gone into the bin a moment ago)
      await db.orders.update(orderId, { removedLines: withRemoved((await db.orders.get(orderId)) ?? order, [kept as OrderItem], nowIso()) });
    });
    goneListeners.forEach((f) => f(orderId, lone.id));
    return true;
  }

  // Its price from the price list (v1.66) and the history, while it is the app's.
  if (!lone || lone.approvalState !== 'draft' || (lone.qty || 1) !== 1 || lone.lineOff || !byHistory(lone) || !parts.length) return false;
  const settings = await getSettings();
  const rate = lone.vatRateBp ?? settings.vatRateBp;
  const vehicle = await db.vehicles.get(order.vehicleId);
  const cls = labourClassOf(vehicle);
  const list = listPrice(partLinesOf(items), cls, settings.labourRates);
  // The parts the list does not know — by the history, those alone (all of them: the history prices the job, as before v1.66).
  const ctx = { orderId, vehicleId: order.vehicleId, customerId: order.customerId, make: vehicle?.make, model: vehicle?.model };
  const rest = list.unknown.length ? labourGuess(list.unknown, await labourHistory(orderId), ctx, rate, settings.pricesIncludeVat) : undefined;
  const guess = listGuess(list, cls, rest, rate, settings.pricesIncludeVat) ?? rest;
  if (!guess || (guess.fils === lone.unitPriceFils && guess.gross === lone.unitGrossFils && JSON.stringify(guess) === JSON.stringify(lone.labourGuess))) return false;
  await db.items.update(lone.id, { unitPriceFils: guess.fils, unitGrossFils: guess.gross, labourGuess: guess });
  return true;
}

/**
 * The owner's labour prices over the list's (v1.66, «Настройки → Оплата труда»): kept (a work's own price — the three kinds of car;
 * none — the list's), and the app's own labour charges the app still prices (drafts of open jobs nobody typed a price on) priced
 * again by them. A price typed by hand stays.
 */
export async function saveLabourRates(own: LabourRates): Promise<void> {
  const kept: LabourRates = {};
  for (const [id, r] of Object.entries(own)) if (labourWork(id) && r.length === 3 && r.every((n) => Number.isFinite(n) && n >= 0)) kept[id] = [Math.round(r[0]), Math.round(r[1]), Math.round(r[2])];
  await saveSettings({ labourRates: Object.keys(kept).length ? kept : undefined });
  const lines = await db.items.filter((i) => !!i.autoLabour && i.approvalState === 'draft' && byHistory(i)).toArray();
  for (const id of new Set(lines.map((i) => i.orderId))) await settleLabour(id);
}
