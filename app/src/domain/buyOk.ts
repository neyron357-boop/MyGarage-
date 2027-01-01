import { dubaiTime, formatDateTime } from './dates';
import { isAwaitingClient, itemCostPaid, keptBuyVat } from './items';
import type { Consent } from './jobStatus';
import { formatAed } from './money';
import { sellsNoVat } from './supplierOrder';
import type { DecisionVia, EstimateVersion, ItemDecision, Lang, OrderEvent, OrderItem } from './types';

/*
 * The golden rule of buying (v1.111, the owner's note №128: «я хочу сделать золотое правило, чтобы отсюда сначала отправить
 * владельцу на подтверждение заказа и его оплаты… фиксация подтверждения от клиента тоже: сначала клиент, потом владелец и после —
 * отправка магазину для заказа»): the customer → the owner → the shop. No order goes to a shop from the app before the customer
 * agreed to every part of it and the owner confirmed the purchase and how it is paid. No setting switches it off; said aloud is one
 * button — with its time («с фиксацией времени подтверждения. Бывают разногласия»).
 *
 * Kept in the job's journal (`events` — nothing in it is ever changed or erased), so there is always who, how and when:
 *  - `buy_asked` — the owner was asked (written only when the message really went, or the manager shared it himself);
 *  - `buy_ok` — he confirmed: a screenshot of the chat (`shot`) or said it aloud (`spoken`);
 *  - `buy_ok_off` — that was taken back: a record of its own;
 *  - `buy_client` — the screenshot of the customer's yes (the yes itself is the job's decision records).
 * What the owner confirmed is each part, how many, at what price and how it is paid: dearer, more, or paid another way — he is asked
 * again; cheaper, or from another shop at no higher price — his word holds.
 */

export type BuyPay = 'cash' | 'card' | 'credit';
export const BUY_PAYS: BuyPay[] = ['cash', 'card', 'credit'];
/** How a yes was given: a screenshot of the chat, or aloud. */
export type YesBy = 'shot' | 'spoken';

/** One part of a purchase: how many, the price of one without VAT, from whom. */
export interface BuyOkLine {
  itemId: string;
  qty: number;
  costFils: number;
  supplierId?: string;
  /** The shop's offer it is taken by: opened again, the sheet has the same one (an original, not that shop's copy). */
  offerId?: string;
}

/** What the owner is asked about, and what he confirms. */
export interface BuyDeal {
  lines: BuyOkLine[];
  /** All of it with VAT. */
  sumFils: number;
  pay: BuyPay;
  /** The cash box at that moment. */
  cashFils?: number;
}
export interface BuyAsked extends BuyDeal {
  id: string;
  at: string;
  /** Not through the garage's WhatsApp: the manager shared or copied it himself. */
  via?: 'share';
}
export interface BuyOk extends BuyDeal {
  id: string;
  at: string;
  by: YesBy;
  mediaIds: string[];
}
export interface ClientShot {
  at: string;
  itemIds: string[];
  mediaIds: string[];
}
/** What the job's journal says of its purchases; the confirmations taken back are not in `oks`. */
export interface BuyWords {
  asks: BuyAsked[];
  oks: BuyOk[];
  shots: ClientShot[];
  /** v1.131: his answer in the chat, photographed as it was recorded — shown with his yes; not a yes of its own. */
  answers?: ClientShot[];
}

const strs = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string' && !!v) : []);
const num = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);

function dealOf(p: Record<string, unknown>): BuyDeal | undefined {
  const lines = (Array.isArray(p.lines) ? p.lines : []).flatMap((l: unknown): BuyOkLine[] => {
    const x = (l ?? {}) as Record<string, unknown>;
    const qty = num(x.qty);
    const costFils = num(x.costFils);
    if (typeof x.itemId !== 'string' || !qty || !costFils) return [];
    return [{ itemId: x.itemId, qty, costFils, ...(typeof x.supplierId === 'string' && x.supplierId ? { supplierId: x.supplierId } : {}), ...(typeof x.offerId === 'string' && x.offerId ? { offerId: x.offerId } : {}) }];
  });
  const pay = BUY_PAYS.find((w) => w === p.pay);
  if (!lines.length || !pay) return undefined;
  const cashFils = num(p.cashFils);
  return { lines, sumFils: num(p.sumFils) ?? 0, pay, ...(cashFils !== undefined ? { cashFils } : {}) };
}

/** Read out of the journal, oldest first. */
export function buyWords(events: Pick<OrderEvent, 'id' | 'at' | 'type' | 'payload'>[]): BuyWords {
  const asks: BuyAsked[] = [];
  const oks: BuyOk[] = [];
  const shots: ClientShot[] = [];
  const answers: ClientShot[] = [];
  const off = new Set<string>();
  for (const e of [...events].sort((a, b) => a.at.localeCompare(b.at))) {
    if (!e.type.startsWith('buy_') && e.type !== 'answer_shot') continue;
    const p = (e.payload ?? {}) as Record<string, unknown>;
    if (e.type === 'answer_shot') {
      answers.push({ at: e.at, itemIds: strs(p.itemIds), mediaIds: strs(p.mediaIds) });
      continue;
    }
    const id = typeof p.id === 'string' && p.id ? p.id : e.id;
    if (e.type === 'buy_ok_off') off.add(id);
    else if (e.type === 'buy_client') shots.push({ at: e.at, itemIds: strs(p.itemIds), mediaIds: strs(p.mediaIds) });
    else if (e.type === 'buy_asked' || e.type === 'buy_ok') {
      const deal = dealOf(p);
      if (!deal) continue;
      if (e.type === 'buy_asked') asks.push({ ...deal, id, at: e.at, ...(p.via === 'share' ? { via: 'share' as const } : {}) });
      else oks.push({ ...deal, id, at: e.at, by: p.by === 'shot' ? 'shot' : 'spoken', mediaIds: strs(p.mediaIds) });
    }
  }
  return { asks, oks: oks.filter((o) => !off.has(o.id)), shots, ...(answers.length ? { answers } : {}) };
}

/* ---------- The owner ---------- */

/** His word about this part holds for it as it is ordered now: the same part, no more of it, no dearer, paid the same way. */
const holds = (w: BuyDeal, l: BuyOkLine, pay: BuyPay): boolean => w.pay === pay && l.costFils > 0 && w.lines.some((x) => x.itemId === l.itemId && l.qty <= x.qty && l.costFils <= x.costFils);
const newest = <T extends { at: string }>(list: T[]): T | undefined => list.reduce<T | undefined>((a, b) => (!a || b.at >= a.at ? b : a), undefined);
const about = (w: BuyDeal, lines: BuyOkLine[]): boolean => w.lines.some((x) => lines.some((l) => l.itemId === x.itemId));

/** The newest confirmation that covers a part. */
export function okFor(oks: BuyOk[], line: BuyOkLine, pay: BuyPay): BuyOk | undefined {
  return newest(oks.filter((o) => holds(o, line, pay)));
}

/** What is not as the owner was told: a price went up, more of a part, another way to pay, a part he was not told of. */
export type BuyChanged = 'price' | 'qty' | 'pay' | 'parts';

export interface OwnerStep {
  state: 'none' | 'asked' | 'ok' | 'changed';
  /** When he was asked, or confirmed. */
  at?: string;
  by?: YesBy;
  mediaIds: string[];
  /** The confirmations that cover the parts. */
  okIds: string[];
  /** The parts his word does not cover (all of them are, once `ok`). */
  open: string[];
  changed?: BuyChanged;
}

/** Where the owner's step stands for these parts, ordered so. */
export function ownerStep(lines: BuyOkLine[], pay: BuyPay, words: BuyWords): OwnerStep {
  const none: OwnerStep = { state: 'none', mediaIds: [], okIds: [], open: lines.map((l) => l.itemId) };
  if (!lines.length) return none;
  const by = lines.map((l) => okFor(words.oks, l, pay));
  const left = lines.filter((_, k) => !by[k]);
  if (!left.length) {
    const oks = [...new Set(by as BuyOk[])];
    const last = newest(oks)!;
    return { state: 'ok', at: last.at, by: last.by, mediaIds: [...new Set(oks.flatMap((o) => o.mediaIds))], okIds: oks.map((o) => o.id), open: [] };
  }
  const open = left.map((l) => l.itemId);
  // His last word about any of the parts left: an older question does not answer for what he said since.
  const said = newest(words.oks.filter((o) => about(o, left)));
  const ask = newest(words.asks.filter((a) => left.every((l) => holds(a, l, pay))));
  if (ask && (!said || ask.at >= said.at)) return { ...none, state: 'asked', at: ask.at, open };
  const last = newest<BuyDeal & { at: string }>([...words.oks, ...words.asks].filter((w) => about(w, left)));
  // Never told of these — while the others chosen he has confirmed: parts were added since.
  if (!last) return left.length < lines.length ? { ...none, state: 'changed', at: newest(by.filter((o): o is BuyOk => !!o))!.at, open, changed: 'parts' } : { ...none, open };
  const was = (l: BuyOkLine) => last.lines.find((x) => x.itemId === l.itemId);
  const changed: BuyChanged = left.some((l) => was(l) && l.costFils > was(l)!.costFils) ? 'price' : left.some((l) => was(l) && l.qty > was(l)!.qty) ? 'qty' : left.some((l) => !was(l)) ? 'parts' : 'pay';
  return { ...none, state: 'changed', at: last.at, open, changed };
}

/* ---------- The customer ---------- */

export type ClientHow = 'shot' | 'whatsapp' | 'phone' | 'spoken' | 'link' | 'limit' | 'invoice';
const HOW: Record<DecisionVia, ClientHow> = { messenger: 'whatsapp', phone: 'phone', in_person: 'spoken', link: 'link', limit: 'limit', b_preapproved: 'limit' };

export interface ClientStep {
  /** free — not asked (a company); asked — a quote is with him; none — nobody asked him yet. */
  state: 'free' | 'ok' | 'asked' | 'none';
  /** When he agreed (the last of these parts), or when the quote went. */
  at?: string;
  how?: ClientHow;
  mediaIds: string[];
  /** The parts he has not agreed to. */
  left: string[];
  /** Those he agreed to here, aloud or by a screenshot: what the row's × takes back (his answer to a quote — on the line itself). */
  here: string[];
  /** v1.159: none of these parts was ever in a quote that went to him. */
  unsent?: true;
}

/** Where the customer's step stands for these parts: agreed is what the job's own records say, not a mark of its own. */
export function clientStep(i: { items: OrderItem[]; consent: Consent; decisions: ItemDecision[]; versions: Pick<EstimateVersion, 'id' | 'sentAt'>[]; words: Pick<BuyWords, 'shots' | 'answers'> }): ClientStep {
  if (i.consent === 'none') return { state: 'free', mediaIds: [], left: [], here: [] };
  const left = i.items.filter((x) => x.approvalState !== 'approved');
  if (left.length || !i.items.length) {
    const sent = left.length > 0 && left.every(isAwaitingClient) ? newest(i.versions.filter((v) => left.some((x) => x.lastVersionId === v.id)).map((v) => ({ at: v.sentAt }))) : undefined;
    const unsent = left.length > 0 && !i.versions.some((v) => left.some((x) => x.lastVersionId === v.id));
    return { state: sent ? 'asked' : 'none', ...(sent ? { at: sent.at } : {}), mediaIds: [], left: left.map((x) => x.id), here: [], ...(unsent ? { unsent: true as const } : {}) };
  }
  // Each part's last word; the screenshot is kept right after the yes it shows.
  const last = i.items.flatMap((x) => newest(i.decisions.filter((d) => d.itemId === x.id && d.decision !== 'decline').map((d) => ({ at: d.decidedAt, d }))) ?? []);
  const after = (list: ClientShot[]) => i.items.flatMap((x) => newest(list.filter((s) => s.itemIds.includes(x.id) && s.at >= (last.find((l) => l.d.itemId === x.id)?.at ?? ''))) ?? []);
  const shots = after(i.words.shots);
  const word = newest(last);
  const shot = newest(shots);
  const how: ClientHow | undefined = word && (shot && shot.itemIds.includes(word.d.itemId) ? 'shot' : word.d.atInvoice ? 'invoice' : HOW[word.d.via]);
  const here = last.filter(({ at, d }) => !d.atInvoice && (d.via === 'in_person' || shots.some((s) => s.itemIds.includes(d.itemId) && s.at >= at))).map(({ d }) => d.itemId);
  return { state: 'ok', ...(word ? { at: word.at } : {}), ...(how ? { how } : {}), mediaIds: [...new Set([...shots, ...after(i.words.answers ?? [])].flatMap((s) => s.mediaIds))], left: [], here };
}

/* ---------- What is next ---------- */

/** Where the mechanic's word stands: `ask` — he is to be asked, `wait` — asked (or the rest is the manager's own check: a number, the VIN). */
export type MechanicStep = 'ok' | 'ask' | 'wait';

/** His part of the picked ones: `stops` — what holds each before its order (domain/parts/line.ts), `asked` — he was asked about it as it is now. */
export function mechanicStep(parts: { stops: readonly string[]; asked: boolean }[]): MechanicStep {
  const held = parts.filter((p) => p.stops.length);
  if (!held.length) return 'ok';
  const his = (p: (typeof held)[number]) => p.stops.some((s) => !/^(oem|vin)/.test(s)) && (!p.asked || p.stops.some((s) => s === 'rejected' || s === 'correction' || s === 'drift'));
  return held.some(his) ? 'ask' : 'wait';
}

export type BuyStep = 'parts' | 'supplier' | 'price' | 'mechanic' | 'client' | 'ask' | 'confirm' | 'go';

/**
 * v1.159 (№33 «Как в банке»: «Главная кнопка сама делает следующий шаг», «Механик — первый и на экране, и на деле»): the one step the big
 * button does now. What is bought, from whom, for how much; the mechanic asked first — he may be asked before anybody's yes, and while he
 * thinks the customer's and the owner's go on; the golden rule as it was — the customer, the owner, then the shop — and nothing is ordered
 * while the mechanic's word is missing. `later` — the manager goes on with the yeses and asks the mechanic after them.
 */
export function buyStep(i: { picked: number; noShop: number; noPrice: number; mechanic: MechanicStep; later?: boolean; client: ClientStep['state']; owner: OwnerStep['state']; /** The question to the owner is on its way. */ asking?: boolean }): BuyStep {
  if (!i.picked) return 'parts';
  if (i.noShop) return 'supplier';
  if (i.noPrice) return 'price';
  if (i.mechanic === 'ask' && !i.later) return 'mechanic';
  if (i.client !== 'ok' && i.client !== 'free') return 'client';
  if (i.owner !== 'ok') return i.owner === 'asked' || i.asking ? 'confirm' : 'ask';
  return i.mechanic === 'ok' ? 'go' : 'mechanic';
}

/* ---------- The money ---------- */

/**
 * What these parts cost: without VAT, the VAT, together — each as the job counts a purchase (`itemCostPaid`). v1.113: a part sold to the
 * customer without VAT is still bought with it; «без VAT» of the line's own supplier is not another shop's (`supplierId`).
 */
export function buySum(list: { item: OrderItem; costFils?: number; supplierId?: string }[]): { net: number; vat: number; sum: number } {
  let net = 0;
  let sum = 0;
  for (const { item: i, costFils, supplierId } of list) {
    if (!costFils) continue;
    const line = { kind: 'part' as const, costPriceFils: costFils, qty: i.qty, vatRateBp: i.vatRateBp || 500 };
    net += itemCostPaid({ ...line, purchaseVatFils: 0 });
    sum += itemCostPaid({ ...line, purchaseVatFils: i.purchaseVatFils === 0 && !sellsNoVat(i, supplierId) ? undefined : keptBuyVat(i, costFils, i.qty) });
  }
  return { net, vat: sum - net, sum };
}

/** The cash box against the purchase (below zero is an empty one): how much is short. */
export function cashShort(sumFils: number, cashFils: number): number {
  return Math.max(0, sumFils - Math.max(0, cashFils));
}

/* ---------- What is not ordered yet ---------- */

export interface OpenBuy extends BuyDeal {
  /** Asked and not answered, or confirmed — and not ordered yet. */
  state: 'asked' | 'ok';
  at: string;
  id: string;
  /** Of the record itself (`state` may be `ok` by an earlier word). */
  by?: YesBy;
}

/**
 * The last purchase the owner was asked about or confirmed, as long as something of it is still to be ordered (`still` — the parts to
 * buy): the sheet opens on it again as it was, and the job says it waits. What is ordered leaves it by itself.
 */
export function openBuy(words: BuyWords, still: ReadonlySet<string>): OpenBuy | undefined {
  const last = newest([...words.asks, ...words.oks].filter((w) => w.lines.some((l) => still.has(l.itemId))));
  if (!last) return undefined;
  const lines = last.lines.filter((l) => still.has(l.itemId));
  const step = ownerStep(lines, last.pay, words);
  if (step.state !== 'ok' && step.state !== 'asked') return undefined;
  return { id: last.id, lines, sumFils: last.sumFils, pay: last.pay, ...(last.cashFils !== undefined ? { cashFils: last.cashFils } : {}), state: step.state, at: step.at!, ...(step.by ? { by: step.by } : {}) };
}

/* ---------- The words to the owner ---------- */

export interface OwnerAskWords {
  /** «Toyota Camry 2019». */
  car: string;
  plate?: string;
  number: number;
  shops: { name: string; lines: { name: string; qty: number; costFils: number; kind?: string; brand?: string }[] }[];
  net: number;
  vat: number;
  sum: number;
  client: Pick<ClientStep, 'state' | 'at' | 'how'>;
  company?: boolean;
  pay: BuyPay;
  /** The cash box now; not known — not said. */
  cashFils?: number;
}

const W = {
  en: {
    title: 'Parts to buy — please confirm',
    kind: { oem: 'original', aftermarket: 'copy', used: 'used' } as Record<string, string>,
    each: 'each',
    total: 'Total',
    client: 'Customer agreed',
    company: 'Company — no separate consent',
    free: 'Customer — no separate consent',
    how: { shot: 'WhatsApp', whatsapp: 'WhatsApp', phone: 'by phone', spoken: 'in person', link: 'by link', limit: 'within the limit', invoice: 'at the invoice' } as Record<ClientHow, string>,
    cash: (till?: string) => `Payment: cash${till ? ` (in the till ${till})` : ''}`,
    card: 'Payment: card',
    credit: 'Payment: on credit',
    short: (till: string, short: string) => `Cash in the till ${till} — not enough, short ${short}.`,
    cardOnly: 'Card payment only.',
    please: 'Please confirm the order and the payment.',
  },
  ru: {
    title: 'Закупка деталей — подтвердите, пожалуйста',
    kind: { oem: 'оригинал', aftermarket: 'копия', used: 'б/у' } as Record<string, string>,
    each: 'за шт.',
    total: 'Итого',
    client: 'Клиент согласен',
    company: 'Компания — отдельного согласия не нужно',
    free: 'Клиент — отдельного согласия не нужно',
    how: { shot: 'WhatsApp', whatsapp: 'WhatsApp', phone: 'по телефону', spoken: 'устно', link: 'по ссылке', limit: 'в пределах лимита', invoice: 'при выписке' } as Record<ClientHow, string>,
    cash: (till?: string) => `Оплата: наличными${till ? ` (в кассе ${till})` : ''}`,
    card: 'Оплата: картой',
    credit: 'Оплата: в долг',
    short: (till: string, short: string) => `В кассе ${till} — не хватает ${short}.`,
    cardOnly: 'Оплата только картой.',
    please: 'Подтвердите, пожалуйста, заказ и оплату.',
  },
};

/**
 * The message to the owner, in his language: the car, the parts by shop at the shops' prices, the total with VAT, that the customer
 * agreed and when, how it is paid — and by itself, when the cash box has not enough («автоматически упомянуть владельцу, если наличных
 * не хватает на кассе… сказать, что возможна только оплата картой»). Purchase prices only: never the customer's price or the profit.
 */
export function ownerAskText(i: OwnerAskWords, lang: Lang): string {
  const w = W[lang] ?? W.en;
  const aed = (f: number) => formatAed(f, lang);
  const out = [`*${w.title}*`, [i.car.trim(), i.plate, `№${i.number}`].filter(Boolean).join(' · ')];
  let k = 0;
  for (const s of i.shops) {
    out.push('', `*${s.name}*`);
    for (const l of s.lines) {
      const what = [l.kind ? w.kind[l.kind] ?? l.kind : '', l.brand ?? ''].filter(Boolean).join(' ');
      const all = Math.round(l.costFils * l.qty);
      out.push(`${++k}. ${l.name}${what ? ` (${what})` : ''}${l.qty !== 1 ? ` × ${l.qty} — ${aed(l.costFils)} ${w.each} = ${aed(all)}` : ` — ${aed(l.costFils)}`}`);
    }
  }
  out.push('', i.vat ? `${w.total}: ${formatAed(i.net, lang, false)} + VAT ${formatAed(i.vat, lang, false)} = *${aed(i.sum)}*` : `${w.total}: *${aed(i.sum)}*`);
  if (i.client.state === 'free') out.push(i.company ? w.company : w.free);
  else out.push([w.client, i.client.at ? formatDateTime(i.client.at) : '', i.client.how ? w.how[i.client.how] : ''].filter(Boolean).join(' · '));
  const till = i.cashFils === undefined ? undefined : aed(Math.max(0, i.cashFils));
  const short = i.cashFils === undefined ? 0 : cashShort(i.sum, i.cashFils);
  if (short > 0 && till) out.push([w.short(till, aed(short)), i.pay === 'credit' ? '' : w.cardOnly].filter(Boolean).join(' '));
  if (i.pay === 'credit') out.push(w.credit);
  else if (!short) out.push(i.pay === 'card' ? w.card : w.cash(till));
  out.push('', w.please);
  return out.join('\n');
}

/** «14:05» of today, «22/12 14:05» of another day — as short as a row takes it. */
export function whenShort(iso: string, today: string): string {
  const full = formatDateTime(iso);
  return full.startsWith(formatDateTime(today).slice(0, 10)) ? dubaiTime(iso) : `${full.slice(0, 5)} ${dubaiTime(iso)}`;
}
