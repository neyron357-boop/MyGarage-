import { db } from '../db/db';
import { onLocalWrites, type LocalWrite } from '../db/syncHooks';
import { buildClientPage, storyInput, type ClientPage, type PageMedia, type StoryAnswer, type VisitInput } from '../domain/clientPage';
import { nowIso } from '../domain/dates';
import { sha256Bytes, toHex } from '../domain/sha256';
import { mechanicsOf } from '../domain/crew';
import { positionName, positionsOf } from '../domain/payroll';
import { undoneAnswers, unsaidIn } from '../domain/wholeQuote';
import type { ClientLink, DamageMark, Employee, EstimateVersion, Inspection, Invoice, ItemDecision, JobNote, Lang, Media, Order, OrderEvent, OrderItem, Payment } from '../domain/types';
import { loadServicePlan } from './regularService';
import { tFor } from '../i18n';
import { askAi } from './ai';
import { coverOf } from './cover';
import { dataWhole, isNobody, settleLinks } from './customers';
import { AppError } from './errors';
import { mileageOfJob } from './mileage';
import { getSettings } from './settings';
import { callJson, SyncError } from './sync/api';
import { syncConfig } from './sync/config';
import { refreshWa, waStore } from './whatsapp';
import { keptVersionPdf } from './documents';

/*
 * The customer's page of their car (v1.46; what it holds — domain/clientPage.ts). One link a car (`clientLinks`); the page is
 * made here from the car's records and left on the garage's server, which gives it to whoever has the link's id
 * (server/src/client.mjs). Made again a few seconds after this device changed anything of the car — the device that changed
 * it sends it (the server keeps the same page once); the garage's AI words each visit once (kept on this device and on the
 * server by what went in).
 */

type Transport = { info(): Promise<{ g?: string; c?: string }>; page(id: string, page: ClientPage, media: string[]): Promise<unknown>; off(id: string, off: boolean): Promise<unknown> };
let transport: Transport | undefined;
/** The server played by a test (and by the browser scenario). */
export function setPagesTransport(t: Transport | undefined) {
  transport = t;
}

const server = (): Transport | undefined => {
  if (transport) return transport;
  const cfg = syncConfig();
  if (!cfg) return undefined;
  return {
    info: () => callJson<{ g?: string; c?: string }>(cfg, '/api/client/info', { timeout: 20_000 }),
    page: (id, page, media) => callJson(cfg, '/api/client/page', { method: 'POST', body: { id, page, media }, timeout: 60_000 }),
    off: (id, off) => callJson(cfg, '/api/client/off', { method: 'POST', body: { id, off }, timeout: 20_000 }),
  };
};

/** Pages can be made: the garage's server is here. */
export const pagesOn = (): boolean => !!transport || !!syncConfig();

/* ---------- The link ---------- */

/**
 * Where the customers' pages are (v1.46.1, the owner: «ссылка слишком длинная… если клиент удалит последние строки ссылки, он
 * может перейти на само приложение мастерской»): a site of their own — the root of `neyron357-boop.github.io` (its repository
 * holds only the page, `npm run site`); the app is not there and nowhere on the page. On this computer while developing — the
 * dev server's `car.html`.
 */
export const PAGES_SITE = 'https://neyron357-boop.github.io/';

const C_KEY = 'mygarage.clientCode';
/** The garage's code (6 letters, from its server, kept here): the first part of every link after «#». */
export async function linkCode(): Promise<string> {
  const kept = typeof localStorage !== 'undefined' ? localStorage.getItem(C_KEY) : null;
  if (kept) return kept;
  const s = server();
  if (!s) throw new AppError('carPage.noServer');
  const { c } = await s.info();
  if (!c) throw new AppError('carPage.noServer');
  try {
    localStorage.setItem(C_KEY, c);
  } catch {
    // asked again next time
  }
  return c;
}

/** Letters that read well and are not confused (no 0 O o, 1 l I) — the server's `CODE_ABC`. */
const ABC = '23456789abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ';
/** A link's id: 10 such letters (~58 bits — not guessed; the server stops an address that keeps guessing). */
export function newLinkId(n = 10): string {
  let out = '';
  while (out.length < n) {
    const b = new Uint8Array(n * 2);
    crypto.getRandomValues(b);
    for (const x of b) if (x < ABC.length * Math.floor(256 / ABC.length) && out.length < n) out += ABC[x % ABC.length];
  }
  return out;
}
/** A link made before v1.46.1 (22 letters): its address was long — a short one is made in its place. */
export const longLink = (id: string) => id.length > 12;

/** The page's address: the pages' site, and after «#» (never sent to a server) the garage's code and the link's id. */
export function pageAddress(code: string, id: string, here = typeof location !== 'undefined' ? location : undefined): string {
  const dev = here && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(here.hostname);
  const base = dev ? new URL('car.html', here.href.split('#')[0]).toString().replace(/\?.*$/, '') : PAGES_SITE;
  return `${base}#${code}${id}`;
}

/**
 * The link of the car's owner now (the newest, on or off). v1.143.5 (the audit Б-06): a link is a person's, not the car's — one made for
 * the owner before is never given to the next.
 */
export async function linkOf(vehicleId: string): Promise<ClientLink | undefined> {
  const car = await db.vehicles.get(vehicleId);
  const all = (await db.clientLinks.where('vehicleId').equals(vehicleId).toArray()).filter((l) => !car || l.customerId === car.customerId);
  return all.sort((a, b) => Number(longLink(a.id)) - Number(longLink(b.id)) || b.createdAt.localeCompare(a.createdAt))[0];
}

/** A link made, its page left on the server at once; what was taken off the page before (`from`) stays off it. */
async function makeLink(vehicleId: string, from?: ClientLink): Promise<ClientLink> {
  const car = await db.vehicles.get(vehicleId);
  if (!car) throw new AppError('err.notFound');
  const link: ClientLink = { id: newLinkId(), vehicleId, customerId: car.customerId, createdAt: nowIso(), ...(from?.lang ? { lang: from.lang } : {}), ...(from?.hidden?.length ? { hidden: from.hidden } : {}), ...(from?.also?.length && from.customerId === car.customerId ? { also: from.also } : {}) };
  await db.clientLinks.add(link);
  await publishPage(link.id, { force: true });
  return link;
}

/**
 * The car's link — made the first time, and its page left on the server at once. v1.143.5 (the audit Б-07): one turned off stays off —
 * the sheet opened on it only says so; on again — by «Включить снова», another address — by «Новая ссылка».
 */
export const ensureLink = (vehicleId: string): Promise<ClientLink> => inTurn(vehicleId, () => theLink(vehicleId));

/** One car's link is asked for by one at a time: two askings at once made two links. */
const turns = new Map<string, Promise<unknown>>();
function inTurn<T>(vehicleId: string, act: () => Promise<T>): Promise<T> {
  const p = (turns.get(vehicleId) ?? Promise.resolve()).then(act, act);
  turns.set(vehicleId, p);
  const end = () => void (turns.get(vehicleId) === p && turns.delete(vehicleId));
  p.then(end, end);
  return p;
}

async function theLink(vehicleId: string): Promise<ClientLink> {
  await dropOldOwnerLinks(vehicleId);
  if (Object.keys(switches.all()).length) await tellSwitches();
  const had = await linkOf(vehicleId);
  // v1.46.1: a long link from before — a short one in its place (the long one, if it was sent, goes on working; never sent — off).
  if (had && longLink(had.id)) {
    if (!had.sentAt && !had.offAt) await setLinksOff([had.id], true);
    return makeLink(vehicleId, had);
  }
  return had ?? makeLink(vehicleId);
}

/** «Новая ссылка»: every link of the car turned off for good, another address made (the one before got to the wrong person). */
export const renewLink = (vehicleId: string): Promise<ClientLink> => inTurn(vehicleId, () => anotherLink(vehicleId));
async function anotherLink(vehicleId: string): Promise<ClientLink> {
  const had = await linkOf(vehicleId);
  // (made already, its page not left for want of a connection: that one)
  if (had && !had.offAt && !longLink(had.id)) {
    await publishPage(had.id, { force: true });
    return had;
  }
  await turnLinksOff(vehicleId);
  // (one turned off with no connection — the server hears it now, not in a minute)
  if (Object.keys(switches.all()).length) await tellSwitches();
  return makeLink(vehicleId, had);
}

/** The links of who owned the car before are turned off (v1.143.5, the audit Б-06): theirs showed the next owner's name, visits and money. */
async function dropOldOwnerLinks(vehicleId?: string): Promise<void> {
  if (!dataWhole()) return;
  const on = await (vehicleId ? db.clientLinks.where('vehicleId').equals(vehicleId).toArray() : db.clientLinks.toArray());
  if (!on.length) return;
  const cars = new Map((await db.vehicles.bulkGet([...new Set(on.map((l) => l.vehicleId))])).flatMap((v) => (v ? [[v.id, v] as const] : [])));
  const others = new Set(on.filter((l) => cars.has(l.vehicleId) && cars.get(l.vehicleId)!.customerId !== l.customerId).map((l) => l.vehicleId));
  const old: string[] = [];
  for (const v of others) old.push(...(await db.transaction('rw', db.vehicles, db.ownerships, db.customers, db.clientLinks, () => settleLinks(v, nowIso()))));
  if (old.length) await setLinksOff(old, true, 'owner');
}

/** A photo or a video taken off the page (or put back); the page follows. */
export async function setPageHidden(linkId: string, mediaId: string, hide: boolean): Promise<void> {
  const l = await db.clientLinks.get(linkId);
  if (!l) throw new AppError('err.notFound');
  const now = new Set(l.hidden ?? []);
  if (hide) now.add(mediaId);
  else now.delete(mediaId);
  await db.clientLinks.update(linkId, { hidden: now.size ? [...now] : undefined });
  await publishPage(linkId);
}

/** The page's language. */
export async function setPageLang(linkId: string, lang: Lang): Promise<void> {
  await db.clientLinks.update(linkId, { lang });
  await publishPage(linkId);
}

/**
 * Links turned off (their pages say only that) — or on again. True when the garage's server has said so: until then the page is still
 * open there (v1.143.5, the audit Б-07 — «отключена» was said without its answer), and the server is told again every minute and at the
 * next launch.
 */
export async function setLinksOff(ids: string[], off: boolean, by?: 'owner'): Promise<boolean> {
  const at = off ? nowIso() : undefined;
  await db.transaction('rw', db.clientLinks, async () => {
    for (const id of ids) await db.clientLinks.update(id, { offAt: at, offBy: by });
  });
  for (const id of ids) switches.set(id, off);
  await tellSwitches();
  const waiting = switches.all();
  const told = ids.every((id) => !(id in waiting));
  if (!told) soon(60_000);
  else if (!off)
    for (const id of ids) {
      // (on already: a page that did not go now goes with the round)
      if (await publishPage(id, { force: true }).catch(() => undefined)) pending.drop(id);
      else soon(60_000);
    }
  return told;
}

/** «Отключить ссылку»: every link of the car that is on (a long one of before v1.46.1 too). Which ones, and whether the server knows. */
export async function turnLinksOff(vehicleId: string): Promise<{ ids: string[]; told: boolean }> {
  const ids = (await db.clientLinks.where('vehicleId').equals(vehicleId).toArray()).filter((l) => !l.offAt).map((l) => l.id);
  return { ids, told: ids.length ? await setLinksOff(ids, true) : true };
}

/**
 * On again: those just turned off («Отменить»), or the one of the sheet («Включить снова»). Not when the car has another link since, nor
 * one of who owned it before.
 */
export async function turnLinksOn(vehicleId: string, ids: string[]): Promise<boolean> {
  const [now, car] = await Promise.all([linkOf(vehicleId), db.vehicles.get(vehicleId)]);
  if (!now || !ids.includes(now.id)) return true;
  const theirs = (await db.clientLinks.bulkGet(ids)).filter((l): l is ClientLink => !!l && l.customerId === car?.customerId);
  return setLinksOff(theirs.map((l) => l.id), false);
}

/** The server has not answered yet that this link is off (or on again). */
export const switchWaiting = (linkId: string): boolean => linkId in switches.all();

/** The links turned off or on that the server has not answered about yet: told again (the last word of each), one telling after another. */
let telling: Promise<void> = Promise.resolve();
const tellSwitches = (): Promise<void> => (telling = telling.then(tellNow, tellNow));
async function tellNow(): Promise<void> {
  const s = server();
  if (!s) return;
  // (the last one asked for — first: somebody waits for it)
  for (const [id, want] of Object.entries(switches.all()).reverse()) {
    // (as its record says now: turned on here, then the car sold — off)
    const link = await db.clientLinks.get(id);
    const off = link ? !!link.offAt : want;
    try {
      await s.off(id, off);
      sent.delete(id);
      // (its page as it is now — with the round)
      if (!off) pending.add(id);
    } catch (e) {
      // No connection, or a server that is silent: the rest would wait as long, each of them — with the next round.
      if (e instanceof SyncError && e.status === 0) return;
      continue;
    }
    // (turned the other way while the server was asked: that is told next)
    const now = await db.clientLinks.get(id);
    if ((now ? !!now.offAt : off) === off) switches.drop(id);
  }
}

/** The message with the link went to the customer. */
export async function markLinkSent(linkId: string): Promise<void> {
  await db.clientLinks.update(linkId, { sentAt: nowIso() });
}

/* ---------- The page made ---------- */

/** The visits' words by the garage's AI, kept here by what went in (the same visit — not asked again). */
const STORY_KEY = 'mygarage.story.v1';
type StoryKept = Record<string, { a: StoryAnswer | null; at: number }>;
function stories(): StoryKept {
  try {
    return JSON.parse(localStorage.getItem(STORY_KEY) ?? '{}') as StoryKept;
  } catch {
    return {};
  }
}
function keepStory(hash: string, a: StoryAnswer | null) {
  const all = stories();
  all[hash] = { a, at: Date.now() };
  const keys = Object.keys(all).sort((x, y) => all[y].at - all[x].at);
  for (const k of keys.slice(300)) delete all[k];
  try {
    localStorage.setItem(STORY_KEY, JSON.stringify(all));
  } catch {
    // asked again later
  }
}
const hashOf = (x: unknown) => toHex(sha256Bytes(new TextEncoder().encode(JSON.stringify(x)))).slice(0, 32);
let aiAway = 0;

/**
 * The number the page's WhatsApp and call go to (v1.63, the owner: «WhatsApp номер и прямой звонок, мой номер, тот же номер, который
 * у меня в WhatsApp»): the garage's WhatsApp itself (the account the server is linked to) — kept here once known, so a page made while
 * WhatsApp is away says the same; never known — the number of the settings.
 */
const WA_ME_KEY = 'mygarage.waMe';
async function garageWaPhone(): Promise<string | undefined> {
  let me = waStore().status?.me?.phone;
  if (!me) me = (await refreshWa().catch(() => undefined))?.status?.me?.phone;
  const digits = (me ?? '').replace(/\D/g, '');
  try {
    if (digits.length >= 8) localStorage.setItem(WA_ME_KEY, digits);
    const kept = localStorage.getItem(WA_ME_KEY);
    return kept ? `+${kept}` : undefined;
  } catch {
    return digits.length >= 8 ? `+${digits}` : undefined;
  }
}

/** The garage's logo small (a page carries it in itself): 160 px, a PNG — made once a logo. */
let logoKept: { from: string; to?: string } | undefined;
async function smallLogo(dataUrl: string | undefined): Promise<string | undefined> {
  if (!dataUrl || typeof document === 'undefined') return undefined;
  if (logoKept?.from === dataUrl) return logoKept.to;
  const to = await new Promise<string | undefined>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 160 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      const out = c.toDataURL('image/png');
      resolve(out.length < 120_000 ? out : undefined);
    };
    img.onerror = () => resolve(undefined);
    img.src = dataUrl;
  });
  logoKept = { from: dataUrl, to };
  return to;
}

/** What the page of the car is made of, read from the records. */
export async function pageInput(link: ClientLink): Promise<Parameters<typeof buildClientPage>[0] | undefined> {
  const vehicle = await db.vehicles.get(link.vehicleId);
  if (!vehicle) return undefined;
  const customer = await db.customers.get(vehicle.customerId);
  const settings = await getSettings();
  const lang: Lang = link.lang ?? customer?.docLanguage ?? 'en';
  // v1.143.5 (the audit Б-06): the visits of the person the link was made for — another owner's complaints, quotes and payments are theirs.
  // (theirs too — the visits from before they were written down, while still nobody's: `settleLinks`)
  const before = new Set((await db.customers.bulkGet(link.also ?? [])).flatMap((c) => (c && isNobody(c) ? [c.id] : [])));
  const orders = (await db.orders.where('vehicleId').equals(vehicle.id).toArray()).filter((o) => o.customerId === link.customerId || before.has(o.customerId));
  const ids = orders.map((o) => o.id);
  const [items, notes, acts] = await Promise.all([
    ids.length ? db.items.where('orderId').anyOf(ids).toArray() : Promise.resolve([] as OrderItem[]),
    ids.length ? db.notes.where('orderId').anyOf(ids).toArray() : Promise.resolve([] as JobNote[]),
    ids.length ? db.inspections.where('orderId').anyOf(ids).toArray() : Promise.resolve([] as Inspection[]),
  ]);
  const intake = acts.filter((a) => a.kind === 'intake');
  const marks: DamageMark[] = intake.length ? await db.damageMarks.where('inspectionId').anyOf(intake.map((a) => a.id)).toArray() : [];
  const actMedia: Media[] = acts.length ? await db.media.where('ownerId').anyOf(acts.map((a) => a.id)).toArray() : [];
  const carMedia = await db.media.where('ownerId').equals(vehicle.id).toArray();
  // v1.46.2: what happened on each visit, the quotes sent and the owner's answers; who works on the car.
  const [journal, versions, decisions, staff, saved, payments, invoices] = await Promise.all([
    ids.length ? db.events.where('orderId').anyOf(ids).toArray() : Promise.resolve([] as OrderEvent[]),
    ids.length ? db.versions.where('orderId').anyOf(ids).toArray() : Promise.resolve([] as EstimateVersion[]),
    ids.length ? db.decisions.where('orderId').anyOf(ids).toArray() : Promise.resolve([] as ItemDecision[]),
    db.employees.toArray(),
    db.positions.toArray(),
    // v1.63: the quotes' money — what was paid, the invoice in force.
    ids.length ? db.payments.where('orderId').anyOf(ids).toArray() : Promise.resolve([] as Payment[]),
    ids.length ? db.invoices.where('orderId').anyOf(ids).toArray() : Promise.resolve([] as Invoice[]),
  ]);
  // v1.63: each quote's kept PDF (the file the customer downloads).
  const versionPdfs = versions.length ? await db.media.where('ownerId').anyOf(versions.map((v) => v.id)).filter((m) => m.kind === 'pdf' && m.slot === 'document_pdf').toArray() : [];
  const pdfs = new Map(versionPdfs.map((m) => [m.ownerId, m.id]));
  const positions = positionsOf(saved);
  const teamOf = (o: Order) =>
    mechanicsOf(o)
      .map((id) => staff.find((e) => e.id === id))
      .filter((e): e is Employee => !!e)
      .map((e) => ({ name: e.name.trim().split(/\s+/)[0], ...(positionName(e.role, positions, lang) ? { role: positionName(e.role, positions, lang) } : {}) }))
      .filter((x) => x.name);
  const wanted = new Set<string>([
    ...items.flatMap((i) => i.mediaIds ?? []),
    ...notes.map((n) => n.mediaId).filter((x): x is string => !!x),
    ...marks.flatMap((m) => [m.mediaId, ...(m.more ?? [])]).filter((x): x is string => !!x),
  ]);
  const cover = await coverOf(vehicle.id);
  if (cover) wanted.add(cover);
  const listed = (await db.media.bulkGet([...wanted])).filter((m): m is Media => !!m);
  const media = new Map<string, Media>([...listed, ...actMedia, ...carMedia].map((m) => [m.id, m]));
  // An answer taken back (v1.110): nothing is agreed to on the page — whatever became of its line since (v1.154.1).
  const notSaid = undoneAnswers(decisions, items, journal);
  // (a quote with answers is withdrawn only so: written for a chosen group or option, and taken back)
  const undone = new Set(versions.filter((v) => v.status === 'withdrawn' && decisions.some((d) => d.versionId === v.id)).map((v) => v.id));
  // (v1.118: a yes said in the app and taken back on some of its lines — those are not the customer's, nor is its PDF, which shows them)
  const jobs = new Map(orders.map((o) => [o.id, o]));
  const unsaid = new Map(versions.map((v) => [v.id, unsaidIn(v, jobs.get(v.orderId), items, journal)]));
  for (const [id, gone] of unsaid) if (gone.size) pdfs.delete(id);
  const answers = decisions.filter((d) => !notSaid.has(d.id) && !undone.has(d.versionId) && !unsaid.get(d.versionId)?.has(d.itemId));
  const told = versions.filter((v) => !undone.has(v.id));
  // …nor did the work start on it: the steps between the answer and its taking back
  const takenBack = journal.filter((e) => e.type === 'answer_undone' && e.payload?.since);
  const happened = journal.filter((e) => e.type !== 'stage' || !takenBack.some((x) => x.orderId === e.orderId && e.at >= String(x.payload!.since) && e.at <= x.at));
  const visits: VisitInput[] = orders.map((order) => {
    const its = acts.filter((a) => a.orderId === order.id);
    const inIds = new Set(its.filter((a) => a.kind === 'intake').map((a) => a.id));
    return {
      order,
      items: items.filter((i) => i.orderId === order.id),
      notes: notes.filter((n) => n.orderId === order.id),
      marks: marks.filter((m) => inIds.has(m.inspectionId)),
      actPhotos: actMedia.filter((m) => inIds.has(m.ownerId) && m.kind === 'photo'),
      km: mileageOfJob(order, its),
      events: happened.filter((e) => e.orderId === order.id),
      versions: told.filter((x) => x.orderId === order.id),
      decisions: answers.filter((x) => x.orderId === order.id),
      team: teamOf(order),
      money: {
        items: items.filter((i) => i.orderId === order.id),
        versions: told.filter((x) => x.orderId === order.id),
        decisions: answers.filter((x) => x.orderId === order.id),
        payments: payments.filter((x) => x.orderId === order.id),
        invoices: invoices.filter((x) => x.orderId === order.id),
        pdfs,
      },
    };
  });
  const kept = stories();
  const words = new Map<string, StoryAnswer | undefined>();
  for (const v of visits) {
    const s = storyInput(v, lang);
    if (s) words.set(v.order.id, kept[hashOf([lang, s])]?.a ?? undefined);
  }
  const t = tFor(lang);
  // The car's regular services coming (the garage's history of it; roughly — never «due» said as a fact).
  const next = await loadServicePlan({ vehicleId: vehicle.id })
    .then((cars) =>
      (cars[0]?.plan ?? [])
        // (v1.169: a check-up is the garage's own invitation, not a service of the car)
        .filter((d) => d.daysLeft <= 200 && d.key !== 'check')
        .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
        .slice(0, 4)
        .map((d) => ({ name: t(`service.kind.${d.key}`), at: d.dueAt, state: d.state, lastAt: d.lastAt })),
    )
    .catch(() => []);
  return {
    lang,
    made: nowIso(),
    garage: { name: settings.name, phone: (await garageWaPhone()) ?? settings.phone, address: settings.address, nameAr: settings.nameAr, maps: settings.googleMapsUrl || undefined, logo: await smallLogo(settings.logoDataUrl) },
    next,
    customer,
    vehicle,
    // (v1.107: the car's main photo is each visit's — the page shows the one it always had, the latest.)
    carPhotos: carMedia.filter((m) => m.kind === 'photo' && (m.slot !== 'cover' || m.id === cover)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    cover,
    visits,
    media,
    hidden: new Set(link.hidden ?? []),
    stories: words,
    t: (k) => t(k),
  };
}

/** The page of the car as it is now (for the manager's look at it, and to leave on the server). */
export async function makePage(linkId: string): Promise<{ page: ClientPage; media: string[] } | undefined> {
  const link = await db.clientLinks.get(linkId);
  if (!link) return undefined;
  const input = await pageInput(link);
  return input ? buildClientPage(input) : undefined;
}

/** The page as it is, and every photo and video it could show — those hidden too (the manager's sheet). */
export async function pageForSheet(linkId: string): Promise<{ page: ClientPage; all: PageMedia[]; full: ClientPage } | undefined> {
  const link = await db.clientLinks.get(linkId);
  if (!link) return undefined;
  const input = await pageInput(link);
  if (!input) return undefined;
  // v1.63: `full` — the page with nothing hidden (the sheet lists every photo and every agreed quote, a tap hides one).
  const full = buildClientPage({ ...input, hidden: new Set() }).page;
  return { page: buildClientPage(input).page, all: full.media, full };
}

/**
 * The visits the garage's AI has not worded yet, asked (a few at a time — the rest at the next round). True when a new word came.
 * The AI away (no key, no server) — not asked for half an hour.
 */
async function wordVisits(link: ClientLink, max = 3): Promise<boolean> {
  if (Date.now() < aiAway) return false;
  const input = await pageInput(link);
  if (!input) return false;
  const kept = stories();
  let asked = 0;
  let came = false;
  for (const v of [...input.visits].sort((a, b) => (b.order.arrivedAt ?? b.order.createdAt).localeCompare(a.order.arrivedAt ?? a.order.createdAt))) {
    if (asked >= max || v.order.stage === 'cancelled') continue;
    const s = storyInput(v, input.lang);
    if (!s) continue;
    const h = hashOf([input.lang, s]);
    if (h in kept) continue;
    asked++;
    try {
      const a = await askAi<StoryAnswer>('story', { lang: input.lang, visit: s }, `story:${v.order.id}`, 60_000);
      keepStory(h, a && typeof a.summary === 'string' ? { summary: a.summary, lines: a.lines ?? [], media: a.media ?? [] } : null);
      came = true;
    } catch (e) {
      // No key, no server, the AI busy: quietly later.
      if (e instanceof SyncError && (e.status === 503 || e.status === 404)) aiAway = Date.now() + 30 * 60_000;
      return came;
    }
  }
  return came;
}

/** What each link's page was last left as from this device: not sent again unchanged (kept across launches). */
const SENT_KEY = 'mygarage.pagesSent';
const sent = {
  all(): Record<string, string> {
    try {
      return JSON.parse(localStorage.getItem(SENT_KEY) ?? '{}') as Record<string, string>;
    } catch {
      return {};
    }
  },
  get(id: string): string | undefined {
    return this.all()[id];
  },
  set(id: string, h: string) {
    const a = this.all();
    a[id] = h;
    try {
      localStorage.setItem(SENT_KEY, JSON.stringify(a));
    } catch {
      // sent again next time
    }
  },
  delete(id: string) {
    const a = this.all();
    delete a[id];
    try {
      localStorage.setItem(SENT_KEY, JSON.stringify(a));
    } catch {
      // nothing kept
    }
  },
  clear() {
    try {
      localStorage.removeItem(SENT_KEY);
    } catch {
      // nothing kept
    }
  },
};

/** The page made and left on the server (when it changed). The words of the AI that come after it — the page again. */
export async function publishPage(linkId: string, { force = false }: { force?: boolean } = {}): Promise<boolean> {
  const s = server();
  const link = await db.clientLinks.get(linkId);
  if (!s || !link || link.offAt) return false;
  // (the car is another's now: nothing of theirs on the page of the owner before — the link is turned off by the round)
  if ((await db.vehicles.get(link.vehicleId))?.customerId !== link.customerId) return false;
  let made = await makePage(linkId);
  if (!made) return false;
  // v1.63: an agreed quote with no PDF kept yet — drawn and kept (one at a time, the app free between), then the page again.
  const noFile = made.page.visits.flatMap((v) => v.quotes ?? []).filter((q) => !q.file);
  if (noFile.length) {
    // (none for a yes taken back in part — `keptVersionPdf`: nothing new, the page is as made)
    let drawn = false;
    for (const q of noFile) {
      await breath();
      if (await keptVersionPdf(q.id).catch(() => undefined)) drawn = true;
    }
    if (drawn) made = (await makePage(linkId)) ?? made;
  }
  const { made: _at, ...same } = made.page;
  const h = hashOf([same, made.media]);
  if (!force && sent.get(linkId) === h) return false;
  // Turned off while the page was being made — not left; while it was on its way — the server is told «off» again (one of before
  // v1.143.5 takes a page for «on»).
  if ((await db.clientLinks.get(linkId))?.offAt) return false;
  await s.page(linkId, made.page, made.media);
  if ((await db.clientLinks.get(linkId))?.offAt) {
    switches.set(linkId, true);
    await tellSwitches();
    if (switchWaiting(linkId)) soon(60_000);
    return false;
  }
  sent.set(linkId, h);
  // The AI's words of the visits, then the page with them.
  void wordVisits(link).then((came) => came && publishPage(linkId));
  return true;
}

/* ---------- The pages follow the data ---------- */

let timer: ReturnType<typeof setTimeout> | undefined;
const dirty = new Set<string>();
let all = false;

/** What a page shows of the garage's settings. */
const PAGE_SETTINGS = ['name', 'nameAr', 'phone', 'address', 'logoDataUrl', 'googleMapsUrl'];

/** The cars the writes touch (a line, a note, a point, a photo — through their job). */
async function carsOf(writes: LocalWrite[]): Promise<Set<string> | 'all'> {
  const cars = new Set<string>();
  const orders = new Set<string>();
  const items = new Set<string>();
  const notes = new Set<string>();
  const acts = new Set<string>();
  for (const w of writes) {
    const o = w.obj;
    switch (w.table) {
      case 'settings': {
        // Only what a page shows of the garage (its name, number, logo, address…) — not every setting saved (v1.46.3).
        const was = w.was ?? {};
        if (PAGE_SETTINGS.some((k) => JSON.stringify(o[k]) !== JSON.stringify(was[k]))) return 'all';
        break;
      }
      case 'customers':
        // A customer's name: the pages of their cars only.
        for (const v of await db.vehicles.where('customerId').equals(w.key).toArray()) cars.add(v.id);
        break;
      case 'vehicles':
        cars.add(w.key);
        break;
      case 'clientLinks':
      case 'orders':
        if (typeof o.vehicleId === 'string') cars.add(o.vehicleId);
        break;
      case 'items':
      case 'notes':
        if (typeof o.orderId === 'string') orders.add(o.orderId);
        break;
      case 'inspections':
        if (typeof o.orderId === 'string') orders.add(o.orderId);
        break;
      case 'damageMarks':
        if (typeof o.inspectionId === 'string') acts.add(o.inspectionId);
        break;
      case 'media':
        if (o.ownerType === 'vehicle' && typeof o.ownerId === 'string') cars.add(o.ownerId);
        else if (o.ownerType === 'item' && typeof o.ownerId === 'string') items.add(o.ownerId);
        else if (o.ownerType === 'note' && typeof o.ownerId === 'string') notes.add(o.ownerId);
        else if (o.ownerType === 'inspection' && typeof o.ownerId === 'string') acts.add(o.ownerId);
        break;
    }
  }
  // v1.65: only what there is to look up — four reads after every write of a line, three of them of nothing
  if (items.size) for (const i of await db.items.bulkGet([...items])) if (i) orders.add(i.orderId);
  if (notes.size) for (const n of await db.notes.bulkGet([...notes])) if (n) orders.add(n.orderId);
  if (acts.size) for (const a of await db.inspections.bulkGet([...acts])) if (a) orders.add(a.orderId);
  if (orders.size) for (const o of await db.orders.bulkGet([...orders])) if (o) cars.add(o.vehicleId);
  return cars;
}

/**
 * What a page carries, by version: a new one — the pages this device left are made again once, one at a time (v1.46.4: the
 * warranty on the work taken off the page — the pages left before still had it, and the assistant read it from them; v1.52 — «ждём
 * запчасти» only when the manager said a part is on its way; v1.52.1 — no parts ordered / received, nothing «Готово» wrote; v1.63 —
 * the agreed quotes and the recommendations, the garage's WhatsApp number; v1.154.1 — a quote agreed in part: its discount as the job's).
 */
const PAGE_V = 6;
const PAGE_V_KEY = 'mygarage.pagesV';
let again = false;
const pagesV = () => {
  try {
    return Number(localStorage.getItem(PAGE_V_KEY) ?? 1);
  } catch {
    return PAGE_V;
  }
};

const soon = (ms: number) => {
  if (!timer && typeof window !== 'undefined') timer = setTimeout(() => void round(), ms);
};

async function round() {
  timer = undefined;
  const cars = new Set(dirty);
  const every = all;
  const anew = again;
  dirty.clear();
  all = false;
  again = false;
  // The links first: turned off (by hand, or the car changed hands) and the server not told yet.
  if (every || cars.size || Object.keys(switches.all()).length) {
    if (every) await dropOldOwnerLinks();
    else for (const id of cars) await dropOldOwnerLinks(id);
    await tellSwitches();
    if (Object.keys(switches.all()).length) soon(60_000);
  }
  const waiting = pending.all();
  const left = anew ? sent.all() : {};
  const links = (await db.clientLinks.toArray()).filter((l) => !l.offAt && (every || cars.has(l.vehicleId) || waiting.has(l.id) || !!left[l.id]));
  for (const l of links) {
    // One page at a time, the app free between them (v1.46.3: never a chain of pages built in one go while a person works).
    await breath();
    // Not left (no network, the server restarting): kept, tried again a minute later — and at the next launch.
    if (await publishPage(l.id).then(() => true, () => false)) pending.drop(l.id);
    else {
      pending.add(l.id);
      dirty.add(l.vehicleId);
      soon(60_000);
    }
  }
  if (anew)
    try {
      localStorage.setItem(PAGE_V_KEY, String(PAGE_V));
    } catch {
      // made again at the next launch
    }
}

/** A moment the app is idle (or a second at most). */
const breath = () =>
  new Promise<void>((resolve) => {
    const idle = (globalThis as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (idle) idle(() => resolve(), { timeout: 1000 });
    else setTimeout(resolve, 50);
  });

/** The pages not left yet (made without the network): tried again later, at the next launch too. */
const PENDING_KEY = 'mygarage.pagesPending';
const pending = {
  all(): Set<string> {
    try {
      return new Set(JSON.parse(localStorage.getItem(PENDING_KEY) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  },
  save(s: Set<string>) {
    try {
      if (s.size) localStorage.setItem(PENDING_KEY, JSON.stringify([...s]));
      else localStorage.removeItem(PENDING_KEY);
    } catch {
      // tried at the next change
    }
  },
  add(id: string) {
    const s = this.all();
    s.add(id);
    this.save(s);
  },
  drop(id: string) {
    const s = this.all();
    if (s.delete(id)) this.save(s);
  },
};

/** The links turned off (true) or on (false) here that the server has not been told of yet: told again until it answers. */
const SWITCH_KEY = 'mygarage.pagesOff';
const switches = {
  all(): Record<string, boolean> {
    try {
      return JSON.parse(localStorage.getItem(SWITCH_KEY) ?? '{}') as Record<string, boolean>;
    } catch {
      return {};
    }
  },
  save(a: Record<string, boolean>) {
    try {
      if (Object.keys(a).length) localStorage.setItem(SWITCH_KEY, JSON.stringify(a));
      else localStorage.removeItem(SWITCH_KEY);
    } catch {
      // the server sees it in the link's own record
    }
  },
  set(id: string, off: boolean) {
    const a = this.all();
    delete a[id];
    this.save({ ...a, [id]: off });
  },
  drop(id: string) {
    const a = this.all();
    delete a[id];
    this.save(a);
  },
};

/**
 * Once on this device: the links turned off before v1.143.5 are said to the server again — it might not have answered then, and a page
 * left by another device turned them on.
 */
async function tellOldOnes(): Promise<void> {
  const KEY = 'mygarage.pagesOffTold';
  try {
    if (localStorage.getItem(KEY)) return;
    for (const l of await db.clientLinks.toArray()) if (l.offAt) switches.set(l.id, true);
    localStorage.setItem(KEY, '1');
    if (Object.keys(switches.all()).length) soon(0);
  } catch {
    // the next launch
  }
}

let started = false;
/** Once, at the app's start: a car's page follows what this device changes of it (a few seconds later). */
export function startClientPages() {
  if (started || typeof window === 'undefined') return;
  started = true;
  onLocalWrites((writes) => {
    // v1.143.5: a link turned off with its car's owner (services/customers.ts) — the server is told now, not in six seconds.
    const off = writes.filter((w) => w.table === 'clientLinks' && w.kind === 'update' && !!w.obj.offAt && !w.was?.offAt && switches.all()[w.key] !== true);
    // …and one on again with it (a wrong customer put right).
    const on = writes.filter((w) => w.table === 'clientLinks' && w.kind === 'update' && !w.obj.offAt && !!w.was?.offAt && switches.all()[w.key] !== false);
    if (off.length || on.length) {
      for (const w of off) switches.set(w.key, true);
      for (const w of on) switches.set(w.key, false);
      void tellSwitches().then(() => soon(6000));
    }
    void carsOf(writes)
      .then((c) => {
        if (c === 'all') all = true;
        else for (const x of c) dirty.add(x);
        if (!all && !dirty.size) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => void round(), 6000);
      })
      .catch(() => undefined);
  });
  // A page never left (made without the network): tried again a while after the start — only those (v1.46.3: not every link's
  // page built again at every launch; another device's change is left by that device).
  setTimeout(() => {
    if (pagesV() < PAGE_V) again = true;
    if (again || pending.all().size || Object.keys(switches.all()).length) soon(0);
    // The links given out before v1.143.5 to who owned the car then.
    const settle = () => {
      // (a base that is still coming from the server says nothing about whose a car is)
      if (!dataWhole()) return void setTimeout(settle, 60_000);
      void tellOldOnes();
      void dropOldOwnerLinks().catch(() => undefined);
    };
    settle();
  }, 30_000);
}

/** For tests: forget what was sent. */
export function forgetPagesSent() {
  sent.clear();
  aiAway = 0;
}

