import { db } from '../db/db';
import { addDays, nowIso } from '../domain/dates';
import { notifyOf, type NewsKind } from '../domain/notify';
import type { NewsRow } from '../domain/types';
import { getSettings } from './settings';
import { callJson } from './sync/api';
import { syncConfig } from './sync/config';

/*
 * News (v0.97, the owner: «99 % этих уведомлений практически не замечаю… однотипные, скучные и не несут пользы»): what
 * happened and needs the manager now — the customer answered the quote, a supplier gave prices, a payment came, a request
 * came in WhatsApp — said at once with what happened in it («✅ Ahmed согласен · Camry Q 12345», «“ok go ahead” · 1 250
 * AED»). The device that saw it tells the garage's server (server/src/push.mjs `news`), which says it to the other
 * devices — the same key once, however many devices saw it; outside the hours it waits for the morning. On this device,
 * when its screen is on, it is shown inside the app instead (`onNewsHere`).
 *
 * v1.82 (the owner: «объединить с ним и оповещения… пропущенные»): each piece is kept (`db.news`) until it is looked at — its job
 * opened, or «Понятно» — so «Зам» says what was missed. A customer's own words are never kept (`kept` instead of the body).
 */

export interface NewsItem {
  /** What it is about, once (the message's id): `answer:<msg>`, `prices:<msg>`, `payment:<msg>`, `request:<job>`. */
  key: string;
  title: string;
  body?: string;
  /** The app's own place (`#/orders/…`). */
  url?: string;
  /** v1.82: what is kept of the body until it is seen (the body quotes a customer — their words are not); none — the body. */
  kept?: string;
  /** v1.136: the matter it is of (a job's prices): one notification on the phone, the next news of it in place of the one before. */
  tag?: string;
  /** v1.82: what it is, when the kind says less (a request already priced, a booking made of a chat). */
  about?: 'quote' | 'booking';
}

/** A piece of news not looked at is let go after this many days (the job itself says where it stands). */
const KEEP_DAYS = 3;
const JOB_URL = /^#\/orders\/([^/?]+)/;

/** Kept until seen (two devices that saw the same thing write the same record once). */
/** What a mechanic said of a part (v1.133, gone in v1.166): a garage's server not updated yet may still write one. */
const GONE_KIND: string = 'parts';

async function keepNews(kind: NewsKind, item: NewsItem, seen: boolean): Promise<void> {
  if (await db.news.get(item.key)) return;
  const now = nowIso();
  const orderId = JOB_URL.exec(item.url ?? '')?.[1];
  const body = item.kept ?? item.body;
  await db.news.put({ id: item.key, kind: item.about ?? kind, title: item.title, ...(body ? { body } : {}), ...(orderId ? { orderId } : {}), at: now, ...(seen ? { seenAt: now } : {}) });
}

/** What has not been looked at yet, the newest first. */
export async function unseenNews(now = nowIso()): Promise<NewsRow[]> {
  const since = addDays(now, -KEEP_DAYS);
  return (await db.news.where('at').above(since).toArray()).filter((n) => !n.seenAt && n.kind !== GONE_KIND).sort((a, b) => b.at.localeCompare(a.at));
}

/** Looked at; returns those that were not yet — for «Отменить». */
export async function seeNews(ids: string[]): Promise<string[]> {
  const fresh = (await db.news.bulkGet(ids)).filter((n): n is NewsRow => !!n && !n.seenAt);
  const now = nowIso();
  for (const n of fresh) await db.news.update(n.id, { seenAt: now });
  return fresh.map((n) => n.id);
}
export async function unseeNews(ids: string[]): Promise<void> {
  for (const id of ids) await db.news.update(id, { seenAt: undefined });
}
/** A job opened: the news about it is known now. */
export async function seeNewsOf(orderId: string): Promise<void> {
  await seeNews((await db.news.where('orderId').equals(orderId).toArray()).map((n) => n.id));
}
/** Once a start: the old news let go. */
export async function tidyNews(now = nowIso()): Promise<void> {
  const old = await db.news.where('at').below(addDays(now, -KEEP_DAYS)).primaryKeys();
  if (old.length) await db.news.bulkDelete(old as string[]);
}

type Transport = (item: NewsItem & { except: boolean }) => Promise<void>;
let transport: Transport | undefined;
/** The server played by a test (and by the browser scenario). */
export function setNewsTransport(t: Transport | undefined) {
  transport = t;
  told.clear();
  try {
    localStorage.removeItem(TOLD_KEY);
  } catch {
    // no storage
  }
}

const here = new Set<(item: NewsItem) => void>();
/** News seen by this device while its screen is on — shown in the app (it is not pushed back to it). */
export function onNewsHere(fn: (item: NewsItem) => void): () => void {
  here.add(fn);
  return () => void here.delete(fn);
}

/**
 * Told already from this device (the same message looked at again). v1.72.1 (the owner's note №55: «такие всплывающие
 * оповещения… я их уже посмотрел, после перезагрузки приложения снова приходят»): kept on the device for two weeks — a
 * reading after the app is opened again (a supplier's answers are read at every start) says nothing twice.
 */
const TOLD_KEY = 'mygarage.news.told';
const TOLD_DAYS = 14;
const told = new Map<string, number>();
let toldRead = false;
function toldHere(): Map<string, number> {
  if (toldRead) return told;
  toldRead = true;
  try {
    const since = Date.now() - TOLD_DAYS * 86_400_000;
    for (const [k, t] of Object.entries(JSON.parse(localStorage.getItem(TOLD_KEY) ?? '{}') as Record<string, number>)) if (t > since && !told.has(k)) told.set(k, t);
  } catch {
    // no storage (tests): this run only
  }
  return told;
}
function keepTold(key: string) {
  const memo = toldHere();
  memo.set(key, Date.now());
  const since = Date.now() - TOLD_DAYS * 86_400_000;
  for (const [k, t] of memo) if (t < since) memo.delete(k);
  try {
    localStorage.setItem(TOLD_KEY, JSON.stringify(Object.fromEntries([...memo].slice(-600))));
  } catch {
    // no storage
  }
}

/**
 * One piece of news: said if the manager wants this kind said; true — shown here or gone to the server. `here: false` — not shown
 * on this device's screen even when it is on (v1.24: the job it is about is open there — it says it already); not pushed to it either.
 */
export async function tellNews(kind: NewsKind, item: NewsItem, { here: show = true }: { here?: boolean } = {}): Promise<boolean> {
  if (toldHere().has(item.key)) return false;
  const s = notifyOf((await getSettings()).notify);
  if (!s.on || !s.news[kind]) return false;
  keepTold(item.key);
  const visible = typeof document !== 'undefined' && document.visibilityState === 'visible';
  // (`here: false` — its job is on this screen: seen as it comes)
  await keepNews(kind, item, visible && !show).catch(() => undefined);
  if (visible && show) here.forEach((f) => f(item));
  const body = { key: item.key, title: item.title, ...(item.body ? { body: item.body } : {}), url: item.url ?? '#/', ...(item.tag ? { tag: item.tag } : {}), except: visible };
  try {
    if (transport) await transport(body);
    else {
      const cfg = syncConfig();
      if (!cfg) return visible;
      await callJson(cfg, '/api/push/news', { method: 'POST', body, timeout: 20_000 });
    }
    return true;
  } catch {
    // No server now (or one before v0.97): said here only.
    return visible;
  }
}
