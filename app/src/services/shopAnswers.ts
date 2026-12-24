import { db } from '../db/db';
import { dubaiDate, nowIso, shiftDay } from '../domain/dates';
import { itemTitle } from '../domain/items';
import { offerSource } from '../domain/offerSource';
import { isRelative, isShopHead, shopWord, stillSaid, termsSaid, type ShopTerms, type ShopWord } from '../domain/shopTalk';
import { garageSigner } from '../domain/signature';
import { orderKind, sellsNoVat, stillText } from '../domain/supplierOrder';
import { namesLine, strayWords, vinIn } from '../domain/supplierThread';
import type { Order, OrderItem, PartAsk, PartOffer, Supplier } from '../domain/types';
import { kindOf, msgKey, type WaMessage } from '../domain/whatsapp';
import { AppError } from './errors';
import { getSettings } from './settings';
import { orderNumber } from './supplierOrder';
import { queueWa, type OutItem } from './waOutbox';
import { forgetAsks, waAsks } from './waConfirm';
import { heldMarks, holdMarks } from './waSentMarks';

/*
 * What a shop answers to our order and to «is your price still the same?» (v1.113, the calm-decisions audit, release 2: A6, A22, Н9):
 * the days of return and when it comes go on the ordered lines by themselves — those fields are never filled by hand (23/12: two terms
 * of return on 196 jobs, no return ever recorded), and shops were never asked; «yes» to an old price makes it a price of today. The words
 * and their rules — domain/shopTalk.ts; the chat is read by services/waAsk.ts (`readChat`), message by message — nothing of it is kept but
 * what it said. No AI: what is not plain is not put, the manager reads the chat.
 */

/** How long after our words an answer is looked for. */
const ANSWER_MS = 3 * 24 * 3600_000;

/** A part our message listed, as it listed it: its price and kind there (domain/supplierOrder.ts `partLine`). */
export interface AskedPart {
  item: OrderItem;
  fils?: number;
  kind?: PartOffer['kind'];
}
/** Our order or price question in the chat, and what has been said to it so far. */
export interface Asked {
  word: ShopWord;
  at: number;
  msg: string;
  text: string;
  order: Order;
  parts: AskedPart[];
  /** He has written since. */
  heard?: boolean;
  /** …and we have, about something else or nothing. */
  ours?: boolean;
  /** …about something else, the order still waiting: a time said now may be of that («what time you close?» — «10 pm»). */
  aside?: boolean;
  /** He has given a number, or answered about one of its parts («thermostat not available»): a bare «same» after it is not of the old price. */
  partly?: boolean;
  /** «The price is the same» — the message; `off` — taken back, when. */
  same?: { id: string; at: string };
  off?: string;
}

const KIND: Record<string, PartOffer['kind']> = { original: 'oem', copy: 'aftermarket', used: 'used' };
/** What we write after a part's name: «(original KYB) × 2 — 180.00 AED + VAT each». */
const TAIL = /^(?:\s*\((original|copy|used)?[^()]*\))?(?:\s*×\s*\d+)?(?:\s*—\s*(?:([\d,]+\.\d{2})\s*AED)?.*)?$/i;

/** How well a line of the job is the one our words listed — of two with the same name (an original and a copy). */
function fit(i: OrderItem, p: Omit<AskedPart, 'item'>, supplierId: string, kind: ShopWord['kind']): number {
  const his = (i.offers ?? []).some((o) => o.supplierId === supplierId && !o.na && o.costFils === p.fils && (!p.kind || o.kind === p.kind));
  return (
    (p.fils && his ? 2 : 0) +
    (p.fils && i.costPriceFils === p.fils ? 1 : 0) +
    (p.kind && orderKind(i) === p.kind ? 1 : 0) +
    (kind === 'order' && i.supplierId === supplierId ? 1 : 0) +
    (kind === 'order' && (i.procurementStatus === 'ordered' || i.procurementStatus === 'in_transit') ? 1 : 0)
  );
}

/**
 * The parts our words listed, in their order: a line is the part whose name it begins with, whole («ENGINE OIL FILTER» is not «ENGINE
 * OIL»). Two lines of the job with one name — the one whose price, kind and shop fit; it cannot be told — not taken.
 */
function listed(text: string, items: OrderItem[], supplierId: string, kind: ShopWord['kind']): AskedPart[] {
  const title = (i: OrderItem) => itemTitle(i, 'en').trim();
  const free = items.filter((i) => i.kind === 'part' && !!title(i)).sort((x, y) => title(y).length - title(x).length || x.id.localeCompare(y.id));
  const rows = text.split('\n').flatMap((l) => {
    const row = /^\s*\d{1,2}\.\s+(.*)$/.exec(l)?.[1]?.trim();
    const name = row && free.map(title).find((t) => row.toUpperCase().startsWith(t.toUpperCase()) && TAIL.test(row.slice(t.length)));
    if (!row || !name) return [];
    const m = TAIL.exec(row.slice(name.length))!;
    return [{ name: name.toUpperCase(), ...(m[2] ? { fils: Math.round(Number(m[2].replace(/,/g, '')) * 100) } : {}), ...(m[1] ? { kind: KIND[m[1].toLowerCase()] } : {}) }];
  });
  const out: AskedPart[] = [];
  for (const { name, ...p } of rows) {
    const same = free.filter((i) => title(i).toUpperCase() === name).map((i) => ({ i, n: fit(i, p, supplierId, kind) })).sort((x, y) => y.n - x.n);
    const top = same.filter((x) => x.n === same[0].n);
    // (as many rows of that name as lines that fit alike: whichever goes with which, all of them are asked about)
    if (!top.length || (top.length > 1 && rows.filter((r) => r.name === name).length < same.length)) continue;
    free.splice(free.indexOf(top[0].i), 1);
    out.push({ item: top[0].i, ...p });
  }
  return out;
}

const titles = (a: Asked): string[] => a.parts.map((p) => itemTitle(p.item, 'en'));
const names = (text: string, a: Asked): boolean => titles(a).some((n) => namesLine(text, n)) && !strayWords(text, titles(a)).length;
/** The message is about something this order or question does not have: another car, another part. */
export const aboutOther = (text: string, a: Asked): boolean => !!vinIn(text) || strayWords(text, titles(a)).length > 0;
/** Our words after the order that are about something else: another request, a car's VIN, a part the order does not have. */
const elsewhere = (text: string, open: Asked[]): boolean => /\bprice (?:only|and availability)\b|\bwe bought it from you before\b|\bvin\b|^\s*1\.\s/im.test(text) || open.every((a) => aboutOther(text, a));
/** Our words that ask for nothing new: «hello?», «ok bro», «?». */
const NUDGE = /^(?:[^\p{L}\p{N}]|\b(?:hello|hi|hey|ok(?:ay)?|yes|bro|brother|boss|sir|dear|habibi|please|pls|plz|thanks?|thank|you|good|morning|afternoon|evening|reply|answer|waiting|there)\b)+$/iu;
/** A bare small number: to «how many days», not a price. */
const fewDays = (text: string): boolean => /^\D{0,12}\d{1,2}\D{0,12}$/.test(text) && Number(/\d+/.exec(text)![0]) <= 60 && !/aed|dh|\+|vat|tax|ori?g|dup|afm|after|copy|used/i.test(text);
/** Our words that ask of the order itself: when it comes, how many days. */
const aboutOrder = (text: string): boolean => /\b(?:when|driver|reach\w*|coming|arriv\w*|deliver\w*|how long|how many days)\b/i.test(text) && !/\b(?:clos\w*|open\w*|pay\w*|bill|invoice|money|warranty|cancel\w*|how much|price)\b/i.test(text);
/** Our words that ask of another kind («pump copy how much?»): not of the price asked about. */
const KINDS = /\b(?:cop(?:y|ies)|dup\w*|after\s*market|used|orig\w*|org\w*|genuine|japan\w*|taiwan|korean?|china)\b/i;
/** «ok send», «keep for me» — after his «same» our words only take the part: his «sorry, not available» is still to the question. */
const TAKES = /\b(?:send|take|need|keep|prepare|bring|order)\b(?!.*\b(?:photo|pic\w*|location|invoice|bill|account|number)\b)/i;
const FILE = new Set(['voice', 'audio', 'photo', 'file']);

/** Our own words to this shop among its chat's messages (`parseReply` `mine`: its answers may have them pasted in). */
export const ourShopWords = (msgs: Pick<WaMessage, 'me' | 'text'>[]): string[] => msgs.flatMap((m) => (m.me && m.text && m.text.split('\n').some(isShopHead) ? [m.text] : []));

export interface ShopAnswers {
  /** Said to «is your price still the same?»: the question — read against its own list (its numbers, its parts), not the first request's. */
  still: Map<string, Asked>;
  /** Said to an order — when it comes, the days of return, a bare number: no part's price. */
  told: Set<string>;
}

/**
 * A shop's chat read for its answers to our orders and price questions, in its order. A message is the answer to what it quotes, else to
 * the last of our words he had not answered yet; two of them waiting and nothing says which — to neither (nothing is guessed). The same
 * messages give the same result on every device and every reading.
 */
export async function readShopAnswers(msgs: WaMessage[], supplierId: string, orders: Order[]): Promise<ShopAnswers> {
  const out: ShopAnswers = { still: new Map(), told: new Set() };
  const byNumber = new Map(orders.map((o) => [o.number, o]));
  /** What is waiting for his word: more than one, when he said nothing between them. */
  let open: Asked[] = [];
  const all: Asked[] = [];
  /** Ordered twice (the first fell through): what was said to the older order is not the newer one's. */
  const ordered = new Map<string, number>();
  const terms: { to: Asked; id: string; t: number; said: ShopTerms }[] = [];
  for (const m of [...msgs].sort((x, y) => x.t - y.t)) {
    const text = (m.text ?? '').trim();
    if (m.me) {
      const word = shopWord(text);
      if (word) {
        const order = byNumber.get(word.number);
        const parts = order ? listed(text, await db.items.where('orderId').equals(order.id).toArray(), supplierId, word.kind) : [];
        const now: Asked | undefined = order && parts.length ? { word, at: m.t, msg: m.id, text, order, parts } : undefined;
        if (now) all.push(now);
        // (one of a job closed since — whose the answer is cannot be told)
        open = !now ? [] : [...open.filter((a) => !a.heard), now];
        if (now && word.kind === 'order') for (const p of parts) ordered.set(p.item.id, m.t);
      } else if (open.length) {
        // An old price is asked about until we write of anything else («Logo price?», a photo) — the next number may be of that.
        if (text && elsewhere(text, open)) open = [];
        else open = open.filter((a) => a.word.kind === 'order' || (!!text && !KINDS.test(text) && (NUDGE.test(text) || names(text, a) || (!!a.same && TAKES.test(text)))));
        for (const a of open) {
          a.ours = true;
          if (!NUDGE.test(text) && !aboutOrder(text)) a.aside = true;
        }
      }
      continue;
    }
    const quoted = m.quote?.id ? all.find((a) => msgKey(a.msg) === msgKey(m.quote!.id!)) : undefined;
    const named = open.length > 1 && text ? open.filter((a) => names(text, a)) : open;
    const to = m.quote?.id ? quoted : named.length === 1 ? named[0] : undefined;
    const first = !!to && !to.heard && !to.ours;
    if (!m.quote?.id || quoted) for (const a of quoted ? [quoted] : open) a.heard = true;
    // Two of our words waiting and not said which: put on neither — but «14», «1 hour» after an order is no price either.
    if (!to && !m.quote?.id && text && open.some((a) => a.word.kind === 'order' && m.t - a.at <= ANSWER_MS)) {
      const said = termsSaid(text, new Date(m.t).toISOString());
      if (fewDays(text) || said.at || said.returnDays !== undefined) out.told.add(m.id);
    }
    if (!to || m.t - to.at > ANSWER_MS) continue;
    // Said aloud, a photo of his list: read by its own words later (services/waAsk.ts), against this very list.
    if (!text) {
      if (to.word.kind === 'still' && FILE.has(kindOf(m.type))) out.still.set(m.id, to);
      continue;
    }
    // A part this list does not have, another car: another talk.
    if (aboutOther(text, to)) continue;
    if (to.word.kind === 'still') {
      out.still.set(m.id, to);
      const word = stillSaid(text);
      const said = to.partly && (word === 'same' || word === 'yes') ? undefined : word;
      if (word !== 'same' && (/\d{2,}/.test(text) || (to.parts.length > 1 && (/\d/.test(text) || names(text, to))))) to.partly = true;
      if (said === 'same' || (said === 'yes' && (first || !!quoted))) Object.assign(to, { same: { id: m.id, at: new Date(m.t).toISOString() }, off: undefined });
      else if (said === 'no') Object.assign(to, { same: undefined, off: new Date(m.t).toISOString() });
      continue;
    }
    const said = termsSaid(text, new Date(m.t).toISOString(), to.word.pickup, !!to.word.pickup && !!to.word.asked && (first || !!quoted));
    if (said.returnDays !== undefined || said.at) {
      out.told.add(m.id);
      if (!to.aside || quoted) terms.push({ to, id: m.id, t: m.t, said });
      // («14», «10 days» — to «how many days», not a price)
    } else if (fewDays(text) && (!to.aside || quoted)) out.told.add(m.id);
  }
  for (const a of all) if (a.word.kind === 'still' && (a.same || a.off)) await keepStill(a, supplierId);
  for (const { to, id, t, said } of terms) {
    const ids = to.parts.filter((p) => ordered.get(p.item.id) === to.at).map((p) => p.item.id);
    if (ids.length) await keepTerms(to, supplierId, ids, said, { id, at: new Date(t).toISOString() });
  }
  return out;
}

const later = (at: string, was?: string) => !was || Date.parse(at) > Date.parse(was);

/** The terms on the lines ordered from him — what the manager set by hand stays; once a message. The days — from the day of that order. */
async function keepTerms(to: Asked, supplierId: string, ids: string[], terms: ShopTerms, m: { id: string; at: string }): Promise<void> {
  const who = (await db.suppliers.get(supplierId))?.name;
  await db.transaction('rw', db.items, db.events, async () => {
    const put: string[] = [];
    let days: number | undefined;
    let when: string | undefined;
    for (const i of await db.items.bulkGet(ids)) {
      if (!i || i.supplierId !== supplierId || i.done || (i.procurementStatus !== 'ordered' && i.procurementStatus !== 'in_transit')) continue;
      const told = i.shopSaid ?? {};
      const patch: Partial<OrderItem> = {};
      const byHand = !!told.back?.hand || ((!!i.returnBy || !!i.noReturn) && !told.back);
      if (terms.returnDays !== undefined && !byHand && later(m.at, told.back?.at)) {
        patch.returnBy = terms.returnDays ? shiftDay(dubaiDate(new Date(to.at)), terms.returnDays) : undefined;
        patch.noReturn = terms.returnDays ? undefined : true;
        patch.shopSaid = { ...told, by: supplierId, back: { at: m.at, msg: m.id, who } };
        days = terms.returnDays;
      }
      if (terms.at && later(m.at, told.when?.at)) {
        patch.expectedAt = terms.at;
        patch.shopSaid = { ...told, ...patch.shopSaid, by: supplierId, when: { at: m.at, msg: m.id, who } };
        when = terms.at;
      }
      if (!patch.shopSaid) continue;
      await db.items.update(i.id, patch);
      put.push(i.id);
    }
    if (put.length) await said(to.order.id, m, { supplierId, who, itemIds: put, ...(days !== undefined ? { returnDays: days } : {}), ...(when ? { when } : {}) });
  });
}

/**
 * What a number said to the question is worth: «20 more», «+10» — not a price; one under half of what was asked about — not believed
 * (the old price stays, the manager reads the chat).
 */
export const notThePrice = (text: string, fils: number, asked?: number): boolean => !!asked && (fils * 2 < asked || (isRelative(text) && fils * 2 > asked * 3));

/** His offers on a part that are the price our question named: that sum, that kind, said before he answered. */
export const askedOffers = (i: Pick<OrderItem, 'offers'>, p: Pick<AskedPart, 'fils' | 'kind'>, supplierId: string, asks: PartAsk[] | undefined, before: string): PartOffer[] =>
  (i.offers ?? []).filter((o) => o.supplierId === supplierId && !o.na && !!o.costFils && o.costFils === p.fils && (!p.kind || o.kind === p.kind) && !later(offerSource(o, asks)?.at ?? '1970-01-01T00:00:00.000Z', before));

/** «The same» to an old price: exactly that price is of today; taken back since («increased») — of its own day again. */
async function keepStill(a: Asked, supplierId: string): Promise<void> {
  const who = (await db.suppliers.get(supplierId))?.name;
  const m = a.same;
  const from = new Date(a.at).toISOString();
  // (a later question he said «the same» to stands: only what was said to this one is taken back)
  const mine = (at?: string) => !!at && at > from && at <= (a.off ?? '');
  await db.transaction('rw', db.items, db.events, db.orders, async () => {
    const asks = (await db.orders.get(a.order.id))?.asks;
    const put: string[] = [];
    for (const p of a.parts) {
      const i = await db.items.get(p.item.id);
      if (!i || !p.fils) continue;
      const patch: Partial<OrderItem> = {};
      // («yes same», then «finished»: it is not there any more)
      if (m && i.offers?.some((o) => o.supplierId === supplierId && o.na && (!p.kind || o.kind === p.kind) && later(offerSource(o, asks)?.at ?? m.at, m.at))) continue;
      const his = new Set(askedOffers(i, p, supplierId, asks, m?.at ?? from).map((o) => o.id));
      const line = i.supplierId === supplierId && i.costPriceFils === p.fils ? i.shopSaid?.price : undefined;
      if (m) {
        if (i.offers?.some((o) => his.has(o.id) && later(m.at, o.still))) patch.offers = i.offers.map((o) => (his.has(o.id) && later(m.at, o.still) ? { ...o, still: m.at } : o));
        // (a price out of the garage's own history: it stands on the line, not among his offers)
        else if (!his.size && i.supplierId === supplierId && i.costPriceFils === p.fils && later(m.at, line?.at)) patch.shopSaid = { ...i.shopSaid, by: supplierId, price: { at: m.at, fils: p.fils } };
      } else {
        if (i.offers?.some((o) => his.has(o.id) && mine(o.still))) patch.offers = i.offers.map(({ still, ...o }) => (his.has(o.id) && mine(still) ? o : { ...o, ...(still ? { still } : {}) }));
        if (mine(line?.at)) patch.shopSaid = { ...i.shopSaid, price: undefined };
      }
      if (!patch.offers && !patch.shopSaid) continue;
      await db.items.update(i.id, patch);
      put.push(i.id);
    }
    if (m && put.length) await said(a.order.id, m, { supplierId, who, itemIds: put, still: true });
  });
}

/** In the job's journal, once a message (two devices read the same chat). */
async function said(orderId: string, m: { id: string; at: string }, payload: Record<string, unknown>): Promise<void> {
  const id = `shop:${m.id.slice(-40)}`;
  if (await db.events.get(id)) return;
  await db.events.add({ id, orderId, at: m.at, type: 'shop_said', payload });
}

/* ---------- «Переспросить» ---------- */

/** A price question on its way: kept on the job once it went (`shop_asked`), never sent to the server. */
export interface StillNote {
  orderId: string;
  supplierId: string;
  itemIds: string[];
}

/** One part asked about: the offer whose price it is, as the sheet «Заказать» has it. */
export interface StillPick {
  itemId: string;
  costFils: number;
  offer?: PartOffer;
}

/**
 * His old prices asked again (v1.113, A22): one short message with the parts and those prices, through «Проверить и отправить», to the
 * number he answered from. Not an order — it says so.
 */
export async function askStill(orderId: string, supplierId: string, picks: StillPick[]): Promise<boolean> {
  const [order, supplier, settings] = await Promise.all([db.orders.get(orderId), db.suppliers.get(supplierId), getSettings()]);
  if (!order || !supplier) throw new AppError('err.notFound');
  const vehicle = await db.vehicles.get(order.vehicleId);
  const items = (await db.items.bulkGet(picks.map((p) => p.itemId))).filter((i): i is OrderItem => !!i && i.kind === 'part');
  if (!items.length) throw new AppError('wa.err.noParts');
  const pick = (i: OrderItem) => picks.find((p) => p.itemId === i.id)!;
  const phone = await orderNumber(order, supplier, new Set(picks.map((p) => p.offer?.msg).filter((x): x is string => !!x)));
  if (!phone) throw new AppError('wa.err.noSupplierNumber');
  const text = stillText(
    { title: [vehicle?.make, vehicle?.model, vehicle?.year].filter(Boolean).join(' '), vin: vehicle?.vin, number: order.number },
    items.map((i) => ({ name: itemTitle(i, 'en'), qty: i.qty, kind: orderKind(i, pick(i).offer), brand: pick(i).offer?.brand, costFils: pick(i).costFils, noVat: sellsNoVat(i, supplierId) })),
    garageSigner(settings),
  );
  const item: OutItem = { key: `still:${orderId}:${supplierId}:${nowIso().replace(/\D/g, '').slice(0, 14)}`, phone, title: `#${order.number} · ${supplier.name}`, parts: [{ text }], still: { orderId, supplierId, itemIds: items.map((i) => i.id) } };
  // One question a part at a time: the one prepared before and not sent yet — this one takes its place.
  forgetAsks(waAsks().filter((a) => a.item.still?.orderId === orderId && a.item.still.supplierId === supplierId && a.item.still.itemIds.some((id) => item.still!.itemIds.includes(id))).map((a) => a.id));
  const [r] = await queueWa([item]);
  if (!r || r.state === 'none') return false;
  if (r.state !== 'confirm') await holdMarks([item], [r]);
  return true;
}

/** The parts whose old price is being asked of a shop — prepared, or handed over and not gone yet: not asked a second time. */
export function stillsOnWay(orderId: string): Set<string> {
  const of = (n?: StillNote) => (n?.orderId === orderId ? n.itemIds.map((id) => `${n.supplierId}:${id}`) : []);
  return new Set([...waAsks().flatMap((a) => of(a.item.still)), ...heldMarks().flatMap((m) => (m.failed ? [] : of(m.item.still)))]);
}

/** The price questions among what really went: in the job's journal — the sheet says when he was asked. */
export async function keepSentStills(items: OutItem[]): Promise<void> {
  for (const it of items) {
    if (!it.still) continue;
    const { orderId, supplierId, itemIds } = it.still;
    const who = ((await db.suppliers.get(supplierId)) as Supplier | undefined)?.name;
    await db.events.add({ id: `still:${it.key.slice(-60)}`, orderId, at: nowIso(), type: 'shop_asked', payload: { supplierId, who, itemIds } }).catch(() => undefined);
  }
}
