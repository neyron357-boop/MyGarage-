import Dexie from 'dexie';
import { db, whereAnyOf } from '../db/db';
import { nowIso } from '../domain/dates';
import { itemTitle } from '../domain/items';
import { stockNewsOf } from '../domain/stock';
import type { Lang, Order, Vehicle } from '../domain/types';
import i18n, { tFor } from '../i18n';
import { tellNews } from './news';
import { carLine } from './newsWatch';
import { stockLefts } from './stock';

/*
 * «📦 На складе есть · №412 · Camry» (v1.24, the owner: «да, добавь» — told on the phone when a job needs a part the garage's own
 * stock has, not to order it): looked for by any open device a while after the jobs' lines or the shelf change (domain/stock.ts
 * `stockNewsOf` — sure fits, new ones), told as news (services/news.ts: the server says it to the other devices, the same key
 * once). The job open on this device's screen says it already: there it is not shown again.
 */

/** A while after the last change: the name is typed whole, the AI's word on it has come. */
export const STOCK_NEWS_WAIT = 12_000;

const lang = (): Lang => (i18n.language === 'en' ? 'en' : 'ru');

/** Look now: each job a sure part of the shelf fits — told. How many were told. */
export async function stockNews(now = nowIso()): Promise<number> {
  const stock = (await db.stock.toArray()).filter((p) => !p.goneAt);
  if (!stock.length) return 0;
  const lefts = await stockLefts(stock);
  if (![...lefts.values()].some((n) => n > 0)) return 0;
  const open = (await db.orders.where('stage').noneOf(['closed', 'cancelled']).toArray()).filter((o) => !o.notifyOff && !o.archivedAt);
  if (!open.length) return 0;
  const [items, vehicles] = await Promise.all([whereAnyOf(db.items, 'orderId', open.map((o) => o.id)), db.vehicles.bulkGet(open.map((o) => o.vehicleId))]);
  const byV = new Map((vehicles.filter(Boolean) as Vehicle[]).map((v) => [v.id, v]));
  const byId = new Map<string, Order>(open.map((o) => [o.id, o]));
  const jobs = open.map((o) => {
    const v = byV.get(o.vehicleId);
    return { orderId: o.id, car: { ...(v?.make ? { make: v.make } : {}), ...(v?.model ? { model: v.model } : {}) }, items: items.filter((i) => i.orderId === o.id) };
  });
  const l = lang();
  const t = tFor(l);
  let told = 0;
  for (const n of stockNewsOf(jobs, stock, lefts, now)) {
    const o = byId.get(n.orderId)!;
    const names = n.parts.map((p) => itemTitle(jobs.find((j) => j.orderId === n.orderId)!.items.find((i) => i.id === p.itemId)!, l));
    const body = t('notify.news.stockBody', { parts: names.slice(0, 3).join(' · ') + (names.length > 3 ? ` +${names.length - 3}` : '') });
    const onScreen = typeof location !== 'undefined' && location.hash.startsWith(`#/orders/${n.orderId}`);
    if (await tellNews('stock', { key: n.key, title: t('notify.news.stock', { no: o.number, car: carLine(byV.get(o.vehicleId)) }), body, url: `#/orders/${n.orderId}` }, { here: !onScreen })) told++;
  }
  return told;
}

let started = false;
let timer: ReturnType<typeof setTimeout> | undefined;
const later = (ms = STOCK_NEWS_WAIT) => {
  clearTimeout(timer);
  timer = setTimeout(() => void stockNews().catch(() => undefined), ms);
};

/** Once, with the app: a look a while after the jobs' lines or the shelf change (here or from another device), and soon after the start. */
export function startStockNews() {
  if (started || typeof window === 'undefined') return;
  started = true;
  Dexie.on('storagemutated', (parts: Record<string, unknown>) => {
    if (Object.keys(parts).some((k) => /^idb:\/\/[^/]+\/(stock|items)\//.test(k))) later();
  });
  later(20_000);
}
