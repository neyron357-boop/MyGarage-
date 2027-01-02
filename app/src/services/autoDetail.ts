import { db } from '../db/db';
import { onLocalWrites } from '../db/syncHooks';
import { aiDetailSaid, autoDetailOf, describable, detailIsApps, lineOffer, wordsWorthAsking, type PartKind } from '../domain/autoDetail';
import { nowIso } from '../domain/dates';
import { activeInvoice } from '../domain/invoice';
import { itemTitle } from '../domain/items';
import { isTold } from '../domain/toldChange';
import type { OrderItem } from '../domain/types';
import { aiOn, askAi } from './ai';
import { aiTrust } from './aiTrust';
import { syncLabourNames } from './labourName';

/*
 * A part's description by itself (v1.106, the owner's note №106: «автовставка описания в каждой позиции по ИИ»): what the part is, its
 * brand, the brand's country, its warranty — put in a line's empty description (or the one the app put, while nobody changed it) off the
 * supplier's offer on the line or the kind words of its name (domain/autoDetail.ts). The garage's AI reads the supplier's own words only
 * when they name a country or a warranty the rules do not keep — once an offer (its answer remembered on this device, a year on the
 * server). A description typed or picked by hand is never touched; an invoice out — the job's lines are not.
 *
 * Done after this device's own changes of a job's lines (a line added, its name, its supplier's offer, its cost — a supplier's answer read
 * here too), a moment later; another device's lines — by that device.
 */

type Said = { kind?: PartKind; brand?: string; country?: string; months?: number };
const KEPT = 'mygarage.detailAuto';
const MAX_KEPT = 400;
/** What the AI said of an offer's words (none — it said nothing to keep): asked once an offer. */
let said: Map<string, Said | null> | undefined;
function saidMap(): Map<string, Said | null> {
  if (said) return said;
  try {
    said = new Map(Object.entries(JSON.parse(globalThis.localStorage?.getItem(KEPT) ?? '{}') as Record<string, Said | null>));
  } catch {
    said = new Map();
  }
  return said;
}
function keepSaid(offer: string, s: Said | null) {
  const m = saidMap();
  m.delete(offer);
  m.set(offer, s);
  while (m.size > MAX_KEPT) m.delete(m.keys().next().value!);
  try {
    globalThis.localStorage?.setItem(KEPT, JSON.stringify(Object.fromEntries(m)));
  } catch {
    // (full or private — remembered while the app is open)
  }
}
/** For tests: forget what the AI said. */
export function forgetDetailSaid() {
  said = new Map();
}

/** One job's lines at a time (two passes of one job never write over each other). */
const running = new Map<string, Promise<number>>();

/** The job's part lines given their description where the app knows it. How many lines changed. */
export function settleDetails(orderId: string): Promise<number> {
  const before = running.get(orderId) ?? Promise.resolve(0);
  const next = before.then(() => settle(orderId)).catch(() => 0);
  running.set(orderId, next);
  void next.finally(() => running.get(orderId) === next && running.delete(orderId));
  return next;
}

async function settle(orderId: string): Promise<number> {
  const order = await db.orders.get(orderId);
  if (!order || order.stage === 'closed' || order.stage === 'cancelled') return 0;
  if (activeInvoice(await db.invoices.where('orderId').equals(orderId).toArray())) return 0;
  const car = await db.vehicles.get(order.vehicleId);
  const make = car?.make?.trim() || undefined;
  const items = await db.items.where('orderId').equals(orderId).toArray();
  const replyText = (msg?: string) => (msg ? order.asks?.flatMap((a) => a.replies ?? []).find((r) => r.id === msg)?.text : undefined);
  let changed = 0;
  let renamed = false;
  for (const i of items) {
    if (!describable(i) || !detailIsApps(i)) continue;
    const offer = lineOffer(i);
    let words = offer ? saidMap().get(offer.id) ?? undefined : undefined;
    // The supplier's words — the AI once an offer, when they name what the rules do not keep (a country, a warranty).
    const text = replyText(offer?.msg);
    if (offer && text && !saidMap().has(offer.id) && wordsWorthAsking(text) && aiOn()) {
      try {
        const r = await askAi<Record<string, unknown>>('detail-auto', { name: itemTitle(i, 'en'), text: text.slice(0, 400), make: make ?? '', model: car?.model ?? '' }, `detailAuto:${i.id}`, 45_000);
        words = aiDetailSaid(r, text, make);
        keepSaid(offer.id, words ?? null);
      } catch {
        // the AI away — the rules' words now, asked again with the next change
      }
    }
    const a = autoDetailOf(i, make, words);
    if (!a) continue;
    // changed meanwhile by a person — theirs
    const now = await db.items.get(i.id);
    if (!now || !detailIsApps(now)) continue;
    // v1.166 (№8): words the customer was told do not change by themselves (none told — they may be said)
    if (isTold(now) && (now.detail ?? '').trim()) continue;
    if (a.text === (now.detail ?? '').trim().toLocaleUpperCase('en') && now.autoDetail?.text === a.text && !a.name) continue;
    const at = nowIso();
    const byAi = !!words && a.from === 'offer' && a.text !== (autoDetailOf(i, make)?.text ?? '');
    const patch: Partial<OrderItem> = {
      detail: a.text,
      autoDetail: { text: a.text, from: a.from, ...(byAi ? { by: 'ai' as const } : {}), ...(a.offer ? { offer: a.offer } : {}), at },
      // (the typo-fixer of descriptions — services/ai.ts `aiFixDetail` — leaves the app's own words alone)
      aiDetail: { from: a.text, to: a.text, at },
    };
    if (a.name && now.approvalState === 'draft') {
      if (now.titleEn) patch.titleEn = a.name;
      else patch.titleRu = a.name;
      renamed = true;
    }
    await db.items.update(i.id, patch);
    if (byAi) aiTrust('detail', 'taken');
    changed++;
  }
  if (renamed) await syncLabourNames(orderId);
  return changed;
}

/** What of a line, changed here, may change its description. */
const MOVES: (keyof OrderItem)[] = ['offers', 'costPriceFils', 'supplierId', 'costBy', 'titleEn', 'titleRu', 'kind', 'approvalState', 'customerSupplied'];

const waiting = new Map<string, ReturnType<typeof setTimeout>>();
let started = false;
/** Once, at the app's start: a job's descriptions follow this device's changes of its lines, a moment later. */
export function startAutoDetails() {
  if (started || typeof window === 'undefined') return;
  started = true;
  onLocalWrites((writes) => {
    for (const w of writes) {
      if (w.table !== 'items') continue;
      const obj = w.obj as Partial<OrderItem>;
      const was = w.was as Partial<OrderItem> | undefined;
      if (obj.kind !== 'part' || !obj.orderId) continue;
      if (w.kind === 'update' && was && !MOVES.some((k) => JSON.stringify(obj[k]) !== JSON.stringify(was[k]))) continue;
      const id = obj.orderId;
      clearTimeout(waiting.get(id));
      waiting.set(
        id,
        setTimeout(() => {
          waiting.delete(id);
          void settleDetails(id);
        }, 1200),
      );
    }
  });
}
