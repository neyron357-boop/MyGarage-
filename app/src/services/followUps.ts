import { db } from '../db/db';
import { wholeTable } from './tableCache';
import { withoutRemoved, withRemoved } from '../domain/bin';
import { nowIso } from '../domain/dates';
import {
  followFils,
  followHistPrice,
  followOfLine,
  followScopes,
  followSteps,
  followTitle,
  followWants,
  untouched,
  type FollowId,
  type FollowSettings,
  type FollowStep,
  type FollowWant,
} from '../domain/followUps';
import { activeInvoice } from '../domain/invoice';
import type { HistJob } from '../domain/linePrices';
import type { Invoice, Order, OrderItem } from '../domain/types';
import { netFromGross } from '../domain/vat';
import { changeLines } from './discount';
import { getSettings, saveSettings } from './settings';

/*
 * The services a job's parts bring by themselves (v1.76, domain/followUps.ts — the owner: «позиции, которые связаны с рулевым
 * управлением… alignment… часто его забываю… приложение из позиции сразу определяло… и сразу добавляло»; «колодки… диск скимминг… на
 * каждый диск»). Added where a line is added by hand (`ensureFollowUps` in services/estimate.ts — with the labour charge); the app's own
 * line follows its parts whenever the lines change (`settleFollowUps` — from `syncLabourNames`): more pads — more discs, the parts gone
 * — it goes into the job's bin. Taken off by hand — not again on that job (`noteFollowOff`, from `removeLines`).
 */

/** The job may get the app's services: open, no invoice, not a document carried over. */
const open = (order: Order | undefined, invoices: Invoice[]): order is Order => !!order && !order.imported && order.stage !== 'closed' && order.stage !== 'cancelled' && !activeInvoice(invoices);

/** What each of the job's scopes wants done (the owner's switches and the job's «taken off» read). */
export async function followStepsOf(orderId: string, read?: { order?: Order; items: OrderItem[] }): Promise<{ order: Order; items: OrderItem[]; steps: FollowStep[] } | undefined> {
  const [order, items, invoices] = await Promise.all([
    read ? read.order : db.orders.get(orderId),
    read ? read.items : db.items.where('orderId').equals(orderId).toArray(),
    db.invoices.where('orderId').equals(orderId).toArray(),
  ]);
  if (!open(order, invoices)) return undefined;
  const own = (await getSettings()).followUps;
  const steps = followScopes(order, items).flatMap((s) => followSteps(s, followWants(s, { own, off: order.followOff })));
  return { order, items, steps };
}

/**
 * The app's own services as the parts are now: the count of discs, the lines that brought it; gone into the job's bin when nothing
 * brings it (it comes back with the parts — `ensureFollowUps`; from the bin by hand). Never adds. True — it changed the lines.
 */
export async function settleFollowUps(orderId: string, read?: { order?: Order; items: OrderItem[] }, left?: string[]): Promise<boolean> {
  // (nothing of the app's own on the job — nothing to settle: no settings read, nothing more)
  if (read && !read.items.some((i) => i.follow)) return false;
  const now = await followStepsOf(orderId, read);
  if (!now) return false;
  const fixes = now.steps.filter((s): s is Exclude<FollowStep, { do: 'add' }> => s.do !== 'add');
  if (!fixes.length) return false;
  const gone = fixes.filter((s): s is Extract<FollowStep, { do: 'off' }> => s.do === 'off').map((s) => s.item);
  await changeLines(orderId, async () => {
    for (const s of fixes)
      if (s.do === 'qty') {
        const item = now.items.find((i) => i.id === s.id);
        if (item?.follow) await db.items.update(s.id, { qty: s.want.qty, follow: { ...item.follow, qty: s.want.qty, for: s.want.causes } });
      } else await db.items.delete(s.id);
    if (gone.length) {
      const order = (await db.orders.get(orderId)) ?? now.order;
      const ids = new Set(gone.map((i) => i.id));
      await db.orders.update(orderId, { removedLines: withRemoved(order, gone, nowIso()).map((r) => (left?.length && ids.has(r.item.id) ? { ...r, with: left } : r)) });
    }
  });
  return true;
}

/**
 * The app's own services that went with these lines, back with them (v1.154.1: «В архив», «В группу» and «Отменить» — the pads back, their
 * skimming not): the same lines, counted by the parts after (`settleFollowUps`).
 */
export async function followsBack(orderId: string, ids: string[]): Promise<void> {
  const now = await followStepsOf(orderId);
  const here = new Set(now?.items.map((i) => i.id));
  const back = (now?.order.removedLines ?? []).filter((r) => r.item.follow && r.with?.some((id) => ids.includes(id)) && !here.has(r.item.id));
  if (!now || !back.length) return;
  await changeLines(orderId, async () => {
    await db.items.bulkPut(back.map((r) => r.item));
    await db.orders.update(orderId, { removedLines: withoutRemoved((await db.orders.get(orderId)) ?? now.order, back.map((r) => r.item.id)) });
  });
}

/** Lines taken off a job by hand: a service of these rules among them — not added again to that job. */
export async function noteFollowOff(orderId: string, removed: Pick<OrderItem, 'follow' | 'titleEn' | 'titleRu' | 'kind'>[]): Promise<void> {
  const ids = [...new Set(removed.map(followOfLine).filter((x): x is FollowId => !!x))];
  if (!ids.length) return;
  const order = await db.orders.get(orderId);
  if (!order) return;
  const off = [...new Set([...(order.followOff ?? []), ...ids])];
  if (off.length !== (order.followOff ?? []).length) await db.orders.update(orderId, { followOff: off });
}

/** A service's line as it comes: the garage's own name, the owner's price (or the history's — the nearest car's), its mark. */
export async function followLine(order: Order, want: FollowWant): Promise<Partial<OrderItem> & Pick<OrderItem, 'kind' | 'block' | 'qty'>> {
  const settings = await getSettings();
  const history = (await wholeTable(db.items)).filter((i) => i.orderId !== order.id);
  const titleEn = followTitle(want.id, history);
  const fixed = followFils(want.id, settings.followUps);
  const rate = settings.vatRateBp;
  let price: Partial<OrderItem> = {};
  if (fixed !== undefined) price = settings.pricesIncludeVat && rate > 0 ? { unitGrossFils: fixed, unitPriceFils: netFromGross(fixed, rate) } : { unitPriceFils: fixed };
  else {
    const [orders, vehicles] = await Promise.all([wholeTable(db.orders), wholeTable(db.vehicles)]);
    const cars = new Map(vehicles.map((v) => [v.id, v]));
    const jobs = new Map<string, HistJob>(orders.map((o) => [o.id, { vehicleId: o.vehicleId, customerId: o.customerId, make: cars.get(o.vehicleId)?.make, model: cars.get(o.vehicleId)?.model, type: cars.get(o.vehicleId)?.type }]));
    const car = cars.get(order.vehicleId);
    const p = followHistPrice(want.id, history, jobs, { lang: 'en', orderId: order.id, vehicleId: order.vehicleId, customerId: order.customerId, make: car?.make, model: car?.model, type: car?.type });
    if (p)
      price = {
        unitPriceFils: p.fils,
        unitGrossFils: p.gross,
        ...(p.rate !== undefined ? { vatRateBp: p.rate } : {}),
        histPrice: { fils: p.fils, from: p.from, at: p.at, ...(p.car ? { car: p.car } : {}), orderId: p.orderId },
      };
  }
  const fils = price.unitPriceFils ?? 0;
  return {
    kind: 'labor',
    block: 'A',
    qty: want.qty,
    titleEn,
    ...price,
    follow: { id: want.id, for: want.causes, qty: want.qty, fils, ...(want.ai ? { ai: true as const } : {}) },
    ...(want.group ? { group: want.group } : {}),
  };
}

/**
 * The owner's word on each service («Настройки → Оплата труда»): off, or his price. The app's own lines nobody touched on the open jobs
 * follow it — off: they go (into the job's bin); a new price: theirs.
 */
export async function saveFollowUps(next: FollowSettings): Promise<void> {
  const kept: FollowSettings = {};
  for (const [id, v] of Object.entries(next) as [FollowId, { off?: true; fils?: number }][]) {
    const f = v?.fils !== undefined && Number.isFinite(v.fils) && v.fils >= 0 ? Math.round(v.fils) : undefined;
    if (v?.off || f !== undefined) kept[id] = { ...(v.off ? { off: true as const } : {}), ...(f !== undefined ? { fils: f } : {}) };
  }
  await saveSettings({ followUps: Object.keys(kept).length ? kept : undefined });
  const settings = await getSettings();
  const lines = await db.items.filter((i) => !!i.follow && untouched(i)).toArray();
  for (const orderId of new Set(lines.map((i) => i.orderId))) {
    if (!(await followStepsOf(orderId))) continue;
    for (const i of lines.filter((x) => x.orderId === orderId && x.follow)) {
      const fixed = followFils(i.follow!.id, kept);
      if (fixed === undefined) continue;
      const rate = i.vatRateBp ?? settings.vatRateBp;
      const price = settings.pricesIncludeVat && rate > 0 ? { unitGrossFils: fixed, unitPriceFils: netFromGross(fixed, rate) } : { unitPriceFils: fixed, unitGrossFils: undefined };
      if (price.unitPriceFils === i.unitPriceFils && price.unitGrossFils === i.unitGrossFils) continue;
      await changeLines(orderId, () => db.items.update(i.id, { ...price, histPrice: undefined, ...(i.unitPriceFils ? {} : { pricedAt: nowIso() }), follow: { ...i.follow!, fils: price.unitPriceFils } }));
    }
    await settleFollowUps(orderId);
  }
}
