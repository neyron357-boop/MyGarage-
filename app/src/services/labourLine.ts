import { db } from '../db/db';
import { wholeTable } from './tableCache';
import { liveLines } from '../domain/flow';
import { activeInvoice } from '../domain/invoice';
import { byPosition, lineName } from '../domain/items';
import { withoutRemoved, withRemoved } from '../domain/bin';
import { nowIso } from '../domain/dates';
import { labourWords, plainLabour, workOfParts, workSaid } from '../domain/labourName';
import { labourGuess, type LabourJob } from '../domain/labourPrice';
import { labourClassOf, labourPhrase, labourWork, listGuess, listPrice, ownRow, rateOf, LABOUR_WORKS, workOfLine, worksInWords, workToAsk, type LabourClass, type LabourRates, type LearntRates, type ListPrice, type PartLine } from '../domain/labourRates';
import { likeJobs, type LearnJob, type LikeJob } from '../domain/labourLearn';
import { isLabourCharge } from '../domain/linePrices';
import type { Order, OrderItem, Vehicle } from '../domain/types';
import { chosenGroup, groupOf, groupsOf, hasGroups, linesByGroup } from '../domain/lineGroups';
import { changeLines } from './discount';
import { learntRates } from './labourLearn';
import { getSettings, saveSettings } from './settings';

/*
 * The labour charge kept by the app (v0.90, the owner's note #70: «всегда внизу должна быть оплата труда — закрепить внизу…
 * чтоб я сам каждый раз не добавлял… в каждом инвойсе есть, если я принудительно это сам не убираю»; «сам заполнял названия
 * и выставлял цены автоматически»): last of the job's lines, priced by the garage's labour price list (v1.66,
 * domain/labourRates.ts; v1.85 — the garage's newest jobs over it, services/labourLearn.ts; the parts it does not know by the history,
 * domain/labourPrice.ts, or the AI's word, services/ai.ts `aiLabourPrice`) while nobody typed its price; named by the parts as before (domain/labourName.ts). Added by itself with a job's first part —
 * `ensureLabourLine` (services/estimate.ts); taken off by hand — not again on that job (`Order.labourOff`).
 */

/** A labour charge: work done here, named by the labour words («LABOUR CHARGES», «LABOR CHARGE: …», «ОПЛАТА ТРУДА»). */
export const isCharge = (i: OrderItem): boolean => i.kind === 'labor' && !i.outsource && isLabourCharge(i.titleEn || i.titleRu || '');

/** The price on it is the history's (or none yet): it may follow the parts. */
const byHistory = (i: OrderItem) => (!i.unitPriceFils && !i.zeroByHand) || (!!i.labourGuess && i.unitPriceFils === i.labourGuess.fils && i.unitGrossFils === i.labourGuess.gross);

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
    .map((i) => ({ title: lineName((i.titleEn || i.titleRu || '').trim()), qty: i.qty || 1, paid: i.unitPriceFils }))
    .filter((p) => p.title);

/**
 * A cheap cooling flush written as a service («RADIATOR FLUSH – LIQUI MOLY · 45»): its price is the bottle's, its work is in the labour
 * charge (v1.85). One paid as work (100 AED and more), or not priced yet — its own.
 */
const flushesOf = (items: OrderItem[]): PartLine[] =>
  liveLines(items)
    .filter((i) => i.kind === 'labor' && !i.autoKind && !i.outsource && !isCharge(i) && i.unitPriceFils > 0 && i.unitPriceFils < 10_000)
    .map((i) => ({ title: lineName((i.titleEn || i.titleRu || '').trim()), qty: 1, paid: i.unitPriceFils }))
    .filter((p) => workOfLine(p.title)?.id === 'flush');

/**
 * What a labour charge named by hand says it is for (v1.85: «LABOUR CHARGE FOR WIPER MOTOR FIX» — a fifth of the garage's labour lines
 * have no parts beside them). None — it is named by the job's parts.
 */
const ownWords = (i: OrderItem): string => {
  const title = i.titleEn || i.titleRu || '';
  return i.ownName || !plainLabour(title) ? labourPhrase(lineName(title.trim())) : '';
};

/** The labour of a job's lines by the list: its parts, and the works its labour charge names itself. */
interface Listed {
  list: ListPrice;
  /** The names the list does not know: the parts', or the charge's own words when nothing of them is known. */
  unknown: string[];
  cls: LabourClass;
  learnt: LearntRates;
}
async function listed(items: OrderItem[], charge: OrderItem, cls: LabourClass, own: LabourRates | undefined): Promise<Listed> {
  const learnt = await learntRates(own);
  const words = ownWords(charge);
  const parts = partLinesOf(items);
  const named = new Set(parts.map((p) => workOfLine(p.title)?.id));
  const said = words ? worksInWords(words).filter((p) => !named.has(workOfLine(p.title)?.id)) : [];
  const list = listPrice([...parts, ...(parts.length ? flushesOf(items) : []), ...said], cls, own, learnt);
  // Its own words and nothing known in them — asked about as one work (a service with a price of its own, an oil change, is not).
  const phrase = !list.works.length && !list.unknown.length && words ? workToAsk(words) : '';
  return { list, unknown: list.unknown.length ? list.unknown : phrase ? [phrase] : [], cls, learnt };
}

/** Every part is fitted with no labour of its own (a battery, tyres, fluids — v1.66; the owner's price may say otherwise): no labour charge. */
const freeOnly = (items: OrderItem[], own: LabourRates | undefined) => listPrice(partLinesOf(items), 'car', own).free;

const learnJob = (o: Order, v: Vehicle | undefined, lines: PartLine[], net: number): LearnJob => ({
  orderId: o.id,
  no: String(o.number),
  at: o.arrivedAt ?? o.createdAt,
  cls: labourClassOf(v),
  lines,
  net,
  car: [v?.make, v?.model].filter(Boolean).join(' '),
});

let history: { key: string; at: number; jobs: LabourJob[]; past: LearnJob[]; words?: string } | undefined;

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
  const [items, orders, vehicles] = await Promise.all([wholeTable(db.items), wholeTable(db.orders), wholeTable(db.vehicles)]);
  const cars = new Map(vehicles.map((v) => [v.id, v]));
  const byJob = new Map<string, OrderItem[]>(orders.map((o) => [o.id, []]));
  for (const i of items) byJob.get(i.orderId)?.push(i);
  const jobs: LabourJob[] = [];
  const past: LearnJob[] = [];
  const said = new Map<string, number>();
  // (v1.129: plain labour words only — «LABOUR CHARGE FOR CHECKING», the most used, would name every job's charge by another job's work)
  // (…and English ones: they are put as the English title)
  for (const i of items) {
    const title = i.titleEn ?? '';
    if (isCharge(i) && plainLabour(title) && !/[а-яё]/i.test(title)) said.set(labourWords(title), (said.get(labourWords(title)) ?? 0) + 1);
  }
  for (const o of orders) {
    if (o.stage === 'cancelled') continue;
    const lines = byJob.get(o.id) ?? [];
    const parts = partsOf(lines);
    // v1.85: a price the app put and nobody has agreed to yet is no word of the garage's — not shown as «раньше», not counted from.
    if (lines.some((i) => isCharge(i) && i.labourGuess && i.unitPriceFils === i.labourGuess.fils && i.approvalState === 'draft' && !i.doneAt)) continue;
    if (!parts.length) {
      // v1.85: no parts — the labour charge's own words say the work («LABOUR CHARGE FOR WIPER MOTOR FIX · 100»).
      const alone = lines.filter((i) => isCharge(i) && i.unitPriceFils > 0 && i.approvalState !== 'declined' && i.approvalState !== 'cancelled' && !i.unconfirmed);
      const works = alone.flatMap((i) => worksInWords(lineName((i.titleEn || i.titleRu || '').trim())));
      if (works.length) past.push(learnJob(o, cars.get(o.vehicleId), works, alone.reduce((s, i) => s + i.unitPriceFils * (i.qty || 1), 0)));
      continue;
    }
    const said = lines.filter((i) => i.unitPriceFils > 0 && i.approvalState !== 'declined' && i.approvalState !== 'cancelled' && !i.unconfirmed);
    // v1.22 («ещё умнее по истории»): a job with no labour charge but work of its own about its parts («FRONT BRAKE PADS
    // REPLACEMENT · 150») — that work is its labour for those parts.
    const own = said.filter(isCharge);
    const charges = own.length ? own : said.filter((i) => i.kind === 'labor' && !i.outsource && !i.autoKind && !i.follow && workOfParts(lineName((i.titleEn || i.titleRu || '').trim()), parts));
    if (!charges.length) continue;
    const net = charges.reduce((s, i) => s + i.unitPriceFils * (i.qty || 1), 0);
    const typedGross = charges.every((i) => i.unitGrossFils !== undefined);
    const v = cars.get(o.vehicleId);
    past.push(learnJob(o, v, partLinesOf(lines), net));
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
  history = { key, at: Date.now(), jobs, past, words: [...said].sort((a, b) => b[1] - a[1])[0]?.[0] };
  return jobs;
}

/** The labour words the garage writes most («LABOUR CHARGES», «LABOR CHARGE»…) — the app's own line is called so. */
export async function usualLabourWords(): Promise<string> {
  await labourHistory();
  return history?.words || 'LABOUR CHARGES';
}

/** A labour charge wanted on this job, or kept off it (v1.129, №150: «возможность его убрать, потому что бывает работы без оплаты труда»). */
export async function keepLabour(orderId: string, on: boolean): Promise<void> {
  await db.orders.update(orderId, { labourOff: on ? undefined : true });
}

/** What a labour charge would cost with these words (v1.129): shown while they are typed. */
export interface LabourPreview {
  guess?: NonNullable<OrderItem['labourGuess']>;
  /** Something in it neither the list nor the history knows: the garage's AI says its labour once the line is saved. */
  asks: boolean;
}

/** The price of a labour charge not on the job yet: by the job's parts and what is typed of the work, as `settleLabour` would put it. */
export async function labourPreview(orderId: string, text: string, group?: string): Promise<LabourPreview> {
  const [order, all] = await Promise.all([db.orders.get(orderId), db.items.where('orderId').equals(orderId).toArray()]);
  if (!order) return { asks: false };
  const items = linesOfGroup(order, all, group);
  const said = workSaid(text);
  if (!said && !partsOf(items).length) return { asks: false };
  const line = { id: '', orderId, kind: 'labor', block: 'A', approvalState: 'draft', qty: 1, unitPriceFils: 0, titleEn: said ? `LABOUR CHARGES: ${said}` : 'LABOUR CHARGES', ...(said ? { ownName: true } : {}) } as OrderItem;
  const { guess, before, unknown } = await priceOf(order, items, line);
  return { ...(guess ? { guess } : {}), asks: unknown.length > 0 && before?.basis !== 'same' };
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
const ownWorks = (items: OrderItem[]) =>
  items.filter((i) => i.kind === 'labor' && !i.autoKind && !i.outsource && !i.follow && !isCharge(i) && ['draft', 'pending', 'approved'].includes(i.approvalState) && workOfParts(lineName((i.titleEn || i.titleRu || '').trim()), partsOf(items)));

/** Nothing for a labour charge of the app's: the parts gone, the job's own work come, or only parts fitted free (v1.66: a battery, tyres). */
const noLabourFor = (items: OrderItem[], rates: LabourRates | undefined) => !partsOf(items).length || ownWorks(items).length > 0 || freeOnly(items, rates);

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
export async function settleLabour(orderId: string, left?: string[]): Promise<LabourRead | undefined> {
  const [order, all, invoices] = await Promise.all([db.orders.get(orderId), db.items.where('orderId').equals(orderId).toArray(), db.invoices.where('orderId').equals(orderId).toArray()]);
  if (!order || order.stage === 'closed' || order.stage === 'cancelled' || activeInvoice(invoices)) return { order, items: all };
  // Each group its own labour charge (v1.45, #40): the rules below on its lines, as if it were the job's.
  let wrote = false;
  for (const items of linesByGroup(order, all)) if (await settleIn(order, items, left)) wrote = true;
  return wrote ? undefined : { order, items: all };
}

/**
 * The labour charge the app took off itself comes back with the parts it was for (v1.154.1, the check: a part off the job and «Отменить» —
 * the part back, its labour not: 2,362.50 in place of 2,551.50): the same line, the app's own as before; its price and name follow the
 * parts (`syncLabourNames`). Called where lines are brought back (`ids`) — only one that went because of them: another line back beside
 * it brings none. Not one taken off by hand (`labourOff`), nor beside another charge.
 */
export async function labourBack(orderId: string, ids: string[]): Promise<void> {
  const [order, all, invoices] = await Promise.all([db.orders.get(orderId), db.items.where('orderId').equals(orderId).toArray(), db.invoices.where('orderId').equals(orderId).toArray()]);
  const here = new Set(all.map((i) => i.id));
  const taken = order?.removedLines?.filter((r) => r.own && r.with?.some((id) => ids.includes(id)) && !here.has(r.item.id)) ?? [];
  if (!order || !taken.length || order.labourOff || order.stage === 'closed' || order.stage === 'cancelled' || activeInvoice(invoices)) return;
  const rates = (await getSettings()).labourRates;
  const groups = groupsOf(order);
  for (const [k, items] of linesByGroup(order, all).entries()) {
    const line = taken.find((r) => !hasGroups(order) || groupOf(r.item, groups) === groups[k].id);
    if (!line || items.some(liveCharge) || noLabourFor(items, rates)) continue;
    await changeLines(orderId, async () => {
      await db.items.put({ ...line.item, ...line.own });
      await db.orders.update(orderId, { removedLines: withoutRemoved((await db.orders.get(orderId)) ?? order, [line.item.id]) });
    });
  }
}

/** The job and its lines as `settleLabour` read them, when it changed nothing (v1.65: `syncLabourNames` read them again). */
export interface LabourRead {
  order?: Order;
  items: OrderItem[];
}

/** The app may put the charge's price: a draft, one of it, no discount of its own, nobody typed one. */
const priced = (i: OrderItem) => i.approvalState === 'draft' && (i.qty || 1) === 1 && !i.lineOff && byHistory(i);

/** What the AI said these names cost to fit, all of them (none — one of them not asked yet, or its word refused by hand). */
const aiKey = (name: string) => name.toLocaleUpperCase('en');
function aiSum(i: OrderItem, names: string[]): number | undefined {
  if (!names.length) return undefined;
  const said = names.map((n) => i.labourSaid?.[aiKey(n)]);
  return said.every((x) => x !== undefined && x >= 0) ? said.reduce<number>((s, x) => s + x!, 0) : undefined;
}

/** A labour charge's price as the app counts it (none — nothing says its labour), and the names the list does not know. */
async function priceOf(order: Order, items: OrderItem[], line: OrderItem) {
  const settings = await getSettings();
  const rate = line.vatRateBp ?? settings.vatRateBp;
  const vehicle = await db.vehicles.get(order.vehicleId);
  const cls = labourClassOf(vehicle);
  const { list, unknown } = await listed(items, line, cls, settings.labourRates);
  // The parts the list does not know: the same part alone before — its labour then; else the AI's word for them (v1.85, asked after the
  // line is saved — `labourUnknown`); else by the history, those alone (all of them: the history prices the job, as before v1.66).
  const ctx = { orderId: order.id, vehicleId: order.vehicleId, customerId: order.customerId, make: vehicle?.make, model: vehicle?.model };
  const before = list.unknown.length ? labourGuess(list.unknown, await labourHistory(order.id), ctx, rate, settings.pricesIncludeVat) : undefined;
  const ai = before?.basis === 'same' ? undefined : aiSum(line, unknown);
  const guess = listGuess(list, cls, ai === undefined ? before : { fils: ai, jobs: 0, ai: true }, rate, settings.pricesIncludeVat) ?? (ai === undefined ? before : undefined);
  return { guess, before, unknown };
}

/** A charge that counts (v1.129): one taken off or refused stays among the lines, and stopped the price of the one put after it. */
const liveCharge = (i: OrderItem) => isCharge(i) && i.approvalState !== 'cancelled' && i.approvalState !== 'declined';

/**
 * A described charge called otherwise (v1.129: its English name put, its spelling put right): what the AI said it costs is said of the
 * new words too — else its price would go with the old ones. None — nothing to carry.
 */
export function labourSaidAs(was: OrderItem, now: OrderItem): Record<string, number> | undefined {
  if (!was.labourSaid || !isCharge(was) || !isCharge(now)) return undefined;
  const [from, to] = [was, now].map((i) => aiKey(workToAsk(ownWords(i))));
  const fils = from ? was.labourSaid[from] : undefined;
  return fils === undefined || !to || was.labourSaid[to] !== undefined ? undefined : { ...was.labourSaid, [to]: fils };
}

/** True — it changed the lines. */
async function settleIn(order: Order, items: OrderItem[], left?: string[]): Promise<boolean> {
  const orderId = order.id;
  const charges = items.filter(liveCharge);
  if (!charges.length) return false;
  const parts = partsOf(items);

  // Its own line, nobody's work in it, and nothing for it any more: off again (as it came).
  const lone = charges.length === 1 ? charges[0] : undefined;
  if (lone?.autoLabour && noLabourFor(items, (await getSettings()).labourRates) && lone.approvalState === 'draft' && !lone.ownName && byHistory(lone) && !lone.mediaIds?.length) {
    // (what it went because of: the work that carries the labour now, else the lines that left)
    const work = ownWorks(items);
    const why = work.length ? work.map((i) => i.id) : (left ?? []);
    // Into the job's bin, not gone for good (v1.18.4, Б4): back with «Отменить» as a line of the job's own.
    await changeLines(orderId, async () => {
      await db.items.delete(lone.id);
      const { autoLabour, labourGuess: guessed, ...kept } = lone;
      // (read again: another group's labour charge may have gone into the bin a moment ago)
      const [bin, ...before] = withRemoved((await db.orders.get(orderId)) ?? order, [kept as OrderItem], nowIso());
      await db.orders.update(orderId, { removedLines: [{ ...bin, own: { autoLabour, labourGuess: guessed }, with: why }, ...before] });
    });
    goneListeners.forEach((f) => f(orderId, lone.id));
    return true;
  }

  // Its price from the price list (v1.66) and the history, while it is the app's.
  if (!lone || !priced(lone) || (!parts.length && !ownWords(lone))) return false;
  const { guess } = await priceOf(order, items, lone);
  if (!guess) {
    // What it was priced for is gone and nothing says the new work's labour (v1.85): no price of the other work left on it — «+ Цена».
    if (!lone.labourGuess || !lone.unitPriceFils) return false;
    await changeLines(orderId, () => db.items.update(lone.id, { unitPriceFils: 0, unitGrossFils: undefined, labourGuess: undefined, pricedAt: undefined }));
    return true;
  }
  if ((guess.fils === lone.unitPriceFils && guess.gross === lone.unitGrossFils && JSON.stringify(guess) === JSON.stringify(lone.labourGuess))) return false;
  await changeLines(orderId, () => db.items.update(lone.id, { unitPriceFils: guess.fils, unitGrossFils: guess.gross, labourGuess: guess, ...(lone.unitPriceFils ? {} : { pricedAt: nowIso() }) }));
  return true;
}

/**
 * The owner's labour prices over the list's (v1.66, «Настройки → Оплата труда»): kept (a work's own price — the three kinds of car;
 * none — the list's), and the app's own labour charges the app still prices (drafts of open jobs nobody typed a price on) priced
 * again by them. A price typed by hand stays.
 */
export async function saveLabourRates(own: LabourRates): Promise<void> {
  const kept: LabourRates = {};
  for (const [id, r] of Object.entries(own)) {
    const row = labourWork(id) && r.every((n) => Number.isFinite(n) && n >= 0) ? ownRow(r) : undefined;
    if (row) kept[id] = row.map(Math.round);
  }
  await saveSettings({ labourRates: Object.keys(kept).length ? kept : undefined });
  const lines = await db.items.filter((i) => !!i.autoLabour && i.approvalState === 'draft' && byHistory(i)).toArray();
  for (const id of new Set(lines.map((i) => i.orderId))) await settleLabour(id);
}

/** What the AI is asked about a job's labour (v1.85): the names neither the list nor the garage's history knows, with the list's own prices beside. */
export interface LabourUnknown {
  itemId: string;
  cls: LabourClass;
  names: string[];
  /** The list's prices for this kind of car (net fils), the owner's and the newest jobs' in them. */
  prices: { id: string; fils: number }[];
}

/** The labour charges of a job whose price waits for the AI's word (services/ai.ts `aiLabourPrice`). */
export async function labourUnknown(orderId: string): Promise<LabourUnknown[]> {
  const [order, all, invoices] = await Promise.all([db.orders.get(orderId), db.items.where('orderId').equals(orderId).toArray(), db.invoices.where('orderId').equals(orderId).toArray()]);
  if (!order || order.stage === 'closed' || order.stage === 'cancelled' || activeInvoice(invoices)) return [];
  const out: LabourUnknown[] = [];
  for (const items of linesByGroup(order, all)) {
    const charges = items.filter(liveCharge);
    const lone = charges.length === 1 ? charges[0] : undefined;
    if (!lone || !priced(lone)) continue;
    const settings = await getSettings();
    const vehicle = await db.vehicles.get(order.vehicleId);
    const cls = labourClassOf(vehicle);
    const { list, unknown, learnt } = await listed(items, lone, cls, settings.labourRates);
    const names = unknown.filter((n) => lone.labourSaid?.[aiKey(n)] === undefined);
    if (!names.length) continue;
    if (list.unknown.length) {
      const ctx = { orderId, vehicleId: order.vehicleId, customerId: order.customerId, make: vehicle?.make, model: vehicle?.model };
      if (labourGuess(list.unknown, await labourHistory(orderId), ctx, 0, false)?.basis === 'same') continue;
    }
    const prices = LABOUR_WORKS.filter((w) => !w.free && !w.hidden).map((w) => ({ id: w.id, fils: rateOf(w, cls, settings.labourRates, learnt) }));
    out.push({ itemId: lone.id, cls, names, prices });
  }
  return out;
}

/** The AI's words kept on the labour charge (net fils a name; −1 — refused by hand, not asked again), and its price put by them. */
export async function keepLabourSaid(itemId: string, said: Record<string, number>): Promise<OrderItem | undefined> {
  const item = await db.items.get(itemId);
  if (!item) return undefined;
  await db.items.update(itemId, { labourSaid: { ...item.labourSaid, ...Object.fromEntries(Object.entries(said).map(([n, f]) => [aiKey(n), f])) } });
  await settleLabour(item.orderId);
  return db.items.get(itemId);
}

/** What the garage charged for this work before, on this kind of car (v1.85): beside the labour charge's price in «+ Цена». */
export async function labourBefore(itemId: string): Promise<LikeJob[]> {
  const item = await db.items.get(itemId);
  const order = item && (await db.orders.get(item.orderId));
  if (!item || !order || !isCharge(item)) return [];
  const all = await db.items.where('orderId').equals(order.id).toArray();
  const items = linesByGroup(order, all).find((g) => g.some((i) => i.id === itemId)) ?? all;
  const own = (await getSettings()).labourRates;
  const parts = partLinesOf(items);
  const words = worksInWords(ownWords(item));
  await labourHistory(order.id);
  return likeJobs({ orderId: order.id, cls: labourClassOf(await db.vehicles.get(order.vehicleId)), lines: parts.length ? [...parts, ...flushesOf(items)] : words }, history?.past ?? [], own);
}

/** The prices the newest jobs say (the price list's screen), by the work and the kind of car. */
export const learntNow = async (): Promise<LearntRates> => learntRates((await getSettings()).labourRates);
