import Dexie from 'dexie';
import { db } from '../db/db';
import { nowIso } from '../domain/dates';
import { buyerName } from '../domain/invoice';
import { MAX_KM } from '../domain/odometer';
import { compareDiags, DEFAULT_SCANNER, diagTime, diagTitle, earlierOf, isHistory, mileageKm, mileageOf, ofVisit, planLink, scannerOf, planAgain } from '../domain/scanDiag';
import { diagInput } from '../domain/diagSummary';
import { knownSummary } from './diagSummary';
import { knownExplains } from './dtcAi';
import type { Order, ScanDiag, ScanLink, ScannerPrefs, ScannerState, Vehicle } from '../domain/types';
import { tFor } from '../i18n';
import i18n from '../i18n';
import { claimOnce } from './claim';
import { setJobMileage } from './mileage';
import { tellNews } from './news';
import { createOrder } from './orders';
import { oneAtATime } from './serial';
import { getSettings, saveSettings } from './settings';

/*
 * The LAUNCH scanner's diagnostics in the garage (v1.102). They come by sync (the server writes `scanDiags`); here — the garage's word
 * on them (`scanLinks`): a fresh one is matched by its VIN to its car (one card only) and to the car's one open job (several — a person
 * picks); a VIN in no card is a draft offered to make one (no customer is ever made up); history imported later only finds its car —
 * never a job, a new job or a notification. A link set by hand is never changed by the app.
 */

const OPEN = (o: Order) => !['closed', 'cancelled'].includes(o.stage) && !o.archivedAt;

export async function getScannerPrefs(): Promise<Required<ScannerPrefs>> {
  return scannerOf((await getSettings()).scanner);
}

export async function saveScannerPrefs(patch: ScannerPrefs): Promise<void> {
  const now = (await getSettings()).scanner ?? {};
  await saveSettings({ scanner: { ...now, ...patch } });
}

export interface DiagRow {
  d: ScanDiag;
  link?: ScanLink;
  car?: Vehicle;
  job?: Order;
  /** Whose car it is (v1.135): the job's customer, else the car's; nobody named — nothing. */
  who?: string;
  plate: string;
}

export async function loadDiags(): Promise<DiagRow[]> {
  const [diags, links] = await Promise.all([db.scanDiags.toArray(), db.scanLinks.toArray()]);
  const byId = new Map(links.map((l) => [l.id, l]));
  const carIds = [...new Set(links.map((l) => l.vehicleId).filter(Boolean) as string[])];
  const jobIds = [...new Set(links.map((l) => l.orderId).filter(Boolean) as string[])];
  const [cars, jobs] = await Promise.all([db.vehicles.bulkGet(carIds), db.orders.bulkGet(jobIds)]);
  const car = new Map((cars.filter(Boolean) as Vehicle[]).map((v) => [v.id, v]));
  const job = new Map((jobs.filter(Boolean) as Order[]).map((o) => [o.id, o]));
  const owners = [...new Set([...job.values(), ...car.values()].map((x) => x.customerId).filter(Boolean) as string[])];
  const whose = new Map((await db.customers.bulkGet(owners)).flatMap((c) => (c ? [[c.id, buyerName(c).trim()] as const] : [])));
  return diags
    .map((d) => {
      const link = byId.get(d.id);
      const c = link?.vehicleId ? car.get(link.vehicleId) : undefined;
      const o = link?.orderId ? job.get(link.orderId) : undefined;
      return { d, link, car: c, job: o, who: whose.get(o?.customerId ?? c?.customerId ?? '') || undefined, plate: c ? [c.plate?.code, c.plate?.number].filter(Boolean).join(' ') : '' };
    })
    .sort((a, b) => diagTime(b.d) - diagTime(a.d) || b.d.vid - a.d.vid);
}

/** One session with its car's other sessions (newest first). */
export async function loadDiag(id: string): Promise<{ row: DiagRow; others: ScanDiag[]; carJobs: Order[] } | null> {
  const d = await db.scanDiags.get(id);
  if (!d) return null;
  const link = await db.scanLinks.get(id);
  const car = link?.vehicleId ? await db.vehicles.get(link.vehicleId) : undefined;
  const job = link?.orderId ? await db.orders.get(link.orderId) : undefined;
  const others = d.vin ? (await db.scanDiags.where('vin').equals(d.vin).toArray()).filter((x) => x.id !== id).sort((a, b) => diagTime(b) - diagTime(a)) : [];
  const carJobs = car ? (await db.orders.where('vehicleId').equals(car.id).toArray()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : [];
  return { row: { d, link, car, job, plate: car ? [car.plate?.code, car.plate?.number].filter(Boolean).join(' ') : '' }, others, carJobs };
}

/** Links every new session (no link yet) by its VIN. Returns how many were linked. Safe on every device (same decision, one key). */
export async function settleScanDiags(now = nowIso()): Promise<number> {
  const news: [ScanDiag, ScanLink][] = [];
  const n = await oneAtATime(LINKS, () => settleNew(now, news));
  // (Told after: the server may be slow to answer, the links do not wait for it.)
  for (const [d, link] of news) await tellScan(d, link).catch(() => undefined);
  return n;
}

/** What writes the links — one after another: what the session wrote to its job stands on its link, and each reads it. */
const LINKS = 'scan-links';

async function settleNew(now: string, news: [ScanDiag, ScanLink][]): Promise<number> {
  const prefs = await getScannerPrefs();
  const [diags, links] = await Promise.all([db.scanDiags.toArray(), db.scanLinks.toArray()]);
  const have = new Set(links.map((l) => l.id));
  const fresh = diags.filter((d) => !have.has(d.id));
  // v1.140 (№36): «Новая машина» of before — its car may be in the base by now
  const unknown = new Set(links.filter((l) => l.newCar && l.by === 'auto').map((l) => l.id));
  const again = diags.filter((d) => unknown.has(d.id));
  if (!fresh.length && !again.length) {
    await settleMileages(links, diags, prefs);
    return 0;
  }
  const vins = [...new Set([...fresh, ...again].map((d) => d.vin).filter(Boolean) as string[])];
  const cars = vins.length ? (await db.vehicles.where('vin').anyOf(vins).toArray()).filter((v) => !v.archivedAt) : [];
  const open = cars.length ? (await db.orders.where('vehicleId').anyOf(cars.map((c) => c.id)).toArray()).filter(OPEN) : [];
  let n = 0;
  for (const d of fresh) {
    const plan = planLink(d, cars, open, prefs);
    let link: ScanLink | undefined;
    if (plan.kind === 'job') link = { id: d.id, vehicleId: plan.vehicleId, orderId: plan.orderId, by: 'auto', at: now };
    else if (plan.kind === 'choose') link = { id: d.id, vehicleId: plan.vehicleId, choose: true, by: 'auto', at: now };
    else if (plan.kind === 'car') {
      link = { id: d.id, vehicleId: plan.vehicleId, by: 'auto', at: now };
      // a new job by itself: only when asked for, only a fresh scan, once for all devices
      const car = cars.find((c) => c.id === plan.vehicleId);
      if (prefs.autoJob && !isHistory(d) && car?.customerId && (await claimOnce(`scan-job:${d.id}`))) {
        const o = await createOrder({ customerId: car.customerId, vehicleId: car.id, complaint: '', arrivedNow: true });
        link = { ...link, orderId: o.id };
      }
    } else if (plan.kind === 'newCar') link = { id: d.id, newCar: true, by: 'auto', at: now };
    // (Linked meanwhile — by hand on another device: that one stands.)
    if (!link || (await db.scanLinks.get(d.id))) continue;
    await db.scanLinks.put(link);
    links.push(link);
    n++;
    if (prefs.notify && !isHistory(d)) news.push([d, link]);
  }
  // (Silent, and no job made: it was told of when it came. A link put by hand meanwhile stands.)
  for (const d of again) {
    const plan = planAgain(d, cars, open, prefs);
    if (plan.kind === 'none' || plan.kind === 'newCar') continue;
    const was = await db.scanLinks.get(d.id);
    if (!was?.newCar || was.by !== 'auto') continue;
    const { newCar: _new, ...rest } = was;
    const link: ScanLink = { ...rest, vehicleId: plan.vehicleId, ...(plan.kind === 'job' ? { orderId: plan.orderId } : plan.kind === 'choose' ? { choose: true } : {}), at: now };
    await db.scanLinks.put(link);
    links.splice(links.findIndex((l) => l.id === d.id), 1, link);
    n++;
  }
  await settleMileages(links, diags, prefs);
  return n;
}

/** Every session on a job gives it its mileage (v1.115, №133) — linked by the app, by hand or with its parts; each once, oldest first. */
async function settleMileages(links: ScanLink[], diags: ScanDiag[], prefs: Required<ScannerPrefs>) {
  if (!prefs.autoMileage) return;
  const by = new Map(diags.map((d) => [d.id, d]));
  const waiting = links.filter((l) => l.orderId && l.mileageTaken === undefined && !l.mileageKept && by.has(l.id));
  // (One that cannot be written does not hold the others.)
  for (const l of waiting.sort((a, b) => diagTime(by.get(a.id)!) - diagTime(by.get(b.id)!))) await takeMileage(by.get(l.id)!, l, prefs.unit).catch((e) => console.warn(e));
}

/** The session's mileage in km — only a trusted one, in a known unit, that a car can have. */
function kmOf(d: ScanDiag, unit: ScannerPrefs['unit']): number | undefined {
  const km = mileageKm(mileageOf(d.vehicle?.mileage, unit ?? 'unknown'));
  return km !== undefined && km <= MAX_KM ? km : undefined;
}

/**
 * The scanner's mileage to the job it was scanned at (`ofVisit`). The job's own (typed, off the odometer's photo) stays; one another scan of
 * this visit wrote gives way to a higher one. Nothing is asked: what was not written is seen on the session.
 */
async function takeMileage(d: ScanDiag, link: ScanLink, unit: ScannerPrefs['unit']) {
  const km = kmOf(d, unit);
  if (km === undefined || !link.orderId) return;
  const o = await db.orders.get(link.orderId);
  if (!o || o.stage === 'cancelled' || !ofVisit(d, o)) return;
  // (The same figure there already — another device wrote it, or another scan: this session stands behind it too.)
  if (o.mileageKm !== undefined && o.mileageKm !== km) {
    const byScan = (await db.scanLinks.where('orderId').equals(o.id).toArray()).some((l) => l.id !== link.id && l.mileageTaken === o.mileageKm);
    if (!byScan || km < o.mileageKm) return void (await db.scanLinks.update(link.id, { mileageKept: true }));
  }
  if (o.mileageKm !== km) await setJobMileage(o.id, km);
  await db.scanLinks.update(link.id, { mileageTaken: km });
}

/** What the job's other sessions say of its mileage — the highest: what stays when this one leaves. */
async function mileageOfOthers(o: Order, id: string, prefs: Required<ScannerPrefs>): Promise<{ id: string; km: number } | undefined> {
  const links = (await db.scanLinks.where('orderId').equals(o.id).toArray()).filter((l) => l.id !== id && (prefs.autoMileage || l.mileageTaken !== undefined));
  let best: { id: string; km: number } | undefined;
  for (const d of await db.scanDiags.bulkGet(links.map((l) => l.id))) {
    const km = d && ofVisit(d, o) ? kmOf(d, prefs.unit) : undefined;
    if (d && km !== undefined && (!best || km > best.km)) best = { id: d.id, km };
  }
  return best;
}

/**
 * The session's link set, or let go (`undefined`): the mileage it wrote goes with it (v1.115) — off the job it leaves, while it is still
 * the one written (what the job's other sessions say stays), onto the job it comes to. Its own visit keeps it: an old scan put on today's
 * job for its parts was made at the earlier visit, and that one's mileage is that.
 */
export function setScanLink(id: string, link: ScanLink | undefined): Promise<void> {
  return oneAtATime(LINKS, async () => {
    const [was, d, prefs] = await Promise.all([db.scanLinks.get(id), db.scanDiags.get(id), getScannerPrefs()]);
    const same = !!was?.orderId && was.orderId === link?.orderId;
    // The same job picked again: what the session wrote there is still its own.
    const next: ScanLink | undefined =
      link && same
        ? { ...link, ...(was.mileageTaken !== undefined && { mileageTaken: was.mileageTaken }), ...(was.mileageWas !== undefined && { mileageWas: was.mileageWas }), ...(was.mileageKept && { mileageKept: true as const }) }
        : link;
    if (was?.orderId && !same && was.mileageTaken !== undefined) {
      const [from, to] = await Promise.all([db.orders.get(was.orderId), next?.orderId ? db.orders.get(next.orderId) : undefined]);
      const stays = !!d && !!from && !!to && ofVisit(d, from) && !ofVisit(d, to);
      if (from && !stays && from.mileageKm === was.mileageTaken) {
        const left = await mileageOfOthers(from, id, prefs);
        await setJobMileage(from.id, left?.km ?? was.mileageWas);
        if (left) await db.scanLinks.update(left.id, { mileageTaken: left.km, mileageKept: undefined });
      }
    }
    if (!next) return db.scanLinks.delete(id);
    await db.scanLinks.put(next);
    if (!next.orderId || !d) return;
    if (next.mileageTaken === undefined) return settleMileages([next], [d], prefs);
    // Back on its job by «Отменить» — with what it had written there, unless the job has been given another meanwhile.
    const o = same ? undefined : await db.orders.get(next.orderId);
    if (o && o.mileageKm !== next.mileageTaken && o.mileageKm === ((await mileageOfOthers(o, id, prefs))?.km ?? next.mileageWas)) await setJobMileage(o.id, next.mileageTaken);
  });
}

async function tellScan(d: ScanDiag, link: ScanLink) {
  const t = tFor(i18n.language === 'en' ? 'en' : 'ru');
  const job = link.orderId ? await db.orders.get(link.orderId) : undefined;
  await tellNews('scan', {
    key: `scan:${d.id}:${d.hash.slice(0, 8)}`,
    title: t('scan.news', { car: diagTitle(d), n: d.dtcs.length }),
    body: job ? t('scan.newsJob', { no: job.number }) : undefined,
    url: `#/diagnostics?open=${d.id}`,
  });
}

/** A person's choice: this job (or only this car). With the link it had, for «Отменить». */
export async function linkDiag(id: string, to: { vehicleId?: string; orderId?: string }): Promise<ScanLink | undefined> {
  const was = await db.scanLinks.get(id);
  let vehicleId = to.vehicleId;
  if (to.orderId && !vehicleId) vehicleId = (await db.orders.get(to.orderId))?.vehicleId;
  await setScanLink(id, { id, vehicleId, orderId: to.orderId, by: 'hand', at: nowIso() });
  return was;
}

export async function undoLink(id: string, was: ScanLink | undefined): Promise<void> {
  await setScanLink(id, was);
}

/** The scanner's mileage written to the job by hand (km, as the person confirmed) — only where writing it by itself is switched off. */
export async function takeMileageByHand(id: string, km: number): Promise<void> {
  const link = await db.scanLinks.get(id);
  if (!link?.orderId) return;
  const was = (await db.orders.get(link.orderId))?.mileageKm;
  if (was === km) return void (await db.scanLinks.update(id, { mileageTaken: km }));
  await setJobMileage(link.orderId, km);
  await db.scanLinks.update(id, { mileageTaken: km, mileageWas: was });
}

let started = false;
let timer: ReturnType<typeof setTimeout> | undefined;
/** Once, with the app: new sessions linked a moment after they arrive by sync (and soon after the start). */
export function startScanDiags() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const later = (ms = 1500) => {
    clearTimeout(timer);
    timer = setTimeout(() => void settleScanDiags().catch(() => undefined), ms);
  };
  Dexie.on('storagemutated', (parts: Record<string, unknown>) => {
    if (Object.keys(parts).some((k) => /^idb:\/\/[^/]+\/(scanDiags|scanLinks|vehicles)\//.test(k))) later();
  });
  later(8000);
}

export { DEFAULT_SCANNER };

/**
 * The diagnostic as a PDF (its real data only; v1.105 — in the report's language, with the comparison picked on the screen and the AI's
 * words this device already has: its summary and its explanations of the codes — the PDF never asks the AI).
 */
export async function scanDiagPdf(id: string, opts: { lang?: 'en' | 'ru'; beforeId?: string } = {}): Promise<{ blob: Blob; filename: string } | undefined> {
  const d = await db.scanDiags.get(id);
  if (!d) return undefined;
  const [settings, prefs] = await Promise.all([getSettings(), getScannerPrefs()]);
  const lang = opts.lang ?? prefs.lang;
  const others = d.vin ? (await db.scanDiags.where('vin').equals(d.vin).toArray()).filter((x) => x.id !== id) : [];
  const earlier = earlierOf(d, others);
  const before = earlier.find((o) => o.id === opts.beforeId) ?? earlier[0];
  const cmp = before ? compareDiags(before, d, earlier) : undefined;
  // the summary of this very comparison if the AI was asked about it, else of the nearest one (said so on the paper)
  const picked = before && before.id !== earlier[0]?.id ? diagInput(d, others, prefs.unit, before) : undefined;
  const nearest = diagInput(d, others, prefs.unit);
  const own = picked ? knownSummary(picked, lang) : undefined;
  const summary = own ?? knownSummary(nearest, lang);
  const { renderScanDiag } = await import('../pdf/scanDiag');
  return {
    blob: await renderScanDiag(d, settings, prefs.unit, { lang, before, cmp, summary, input: own ? picked : nearest, aiBefore: own ? before : earlier[0], explains: knownExplains(d, lang) }),
    filename: `Diagnostic ${d.vin ?? d.vid} ${(d.startedRaw ?? '').slice(0, 10)}.pdf`,
  };
}

/** The scanner heard last (the newest heartbeat or batch). */
export async function loadScanner(): Promise<ScannerState | undefined> {
  const all = await db.scanners.toArray();
  return all.sort((a, b) => (b.lastSeenAt ?? '').localeCompare(a.lastSeenAt ?? ''))[0];
}

/** The sessions linked to a job, newest first (their ids). */
export async function jobDiags(orderId: string): Promise<string[]> {
  if (!orderId) return [];
  const links = await db.scanLinks.where('orderId').equals(orderId).toArray();
  const diags = (await db.scanDiags.bulkGet(links.map((l) => l.id))).filter(Boolean) as ScanDiag[];
  return diags.sort((a, b) => diagTime(b) - diagTime(a)).map((d) => d.id);
}
