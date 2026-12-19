import { db } from '../db/db';
import { mechanicsOf } from '../domain/crew';
import { dubaiDate, dubaiTime, formatDate } from '../domain/dates';
import { orderDue } from '../domain/debts';
import { liveLines } from '../domain/flow';
import { activeInvoice } from '../domain/invoice';
import type { JobStatus } from '../domain/jobStatus';
import { isAwaitingClient, itemAmounts, itemTitle } from '../domain/items';
import { formatPlate } from '../domain/plates';
import type { Customer, Order, OrderItem, Supplier } from '../domain/types';
import { waAutoOf } from '../domain/waAuto';
import { chatRole, sideOf, type ChatRoles, type Who, type WaChat } from '../domain/whatsapp';
import { shownQuote } from '../domain/wholeQuote';
import { askAi, aiOn } from './ai';
import { aiTrust } from './aiTrust';
import { clientOfChat } from './clientNotes';
import { statusOf } from './flow';
import { loadOrderBundle, loadOrderBundles, type OrderBundle } from './orders';
import { getSettings } from './settings';
import { ensureChats, loadChatRoles, loadPeople, waStore } from './whatsapp';

/*
 * «Ответ как я» (v1.60, the owner 09/12: «добавить кнопку сформирования авто ответов в ватсапе, но чтобы очень умным был и чтобы
 * копировал мой стиль общения точь в точь»). The button in a chat's field asks the garage's server (server/src/myReply.mjs) for the
 * reply the manager himself would send: his manner (his portrait, his own answers in this chat and in chats like it — the server
 * reads them from WhatsApp Web), and what the garage knows — given here: a customer's jobs (the step, the lines and what was said of
 * them, the prices said, the invoice and what is due), a supplier's requests (what was asked, what they answered, what was bought),
 * the board for the owner and the work group. The server writes no number the facts or the chat do not hold. The reply is shown
 * as his bubbles: only his tap sends them (v0.84.4), «Изменить» puts it in the field.
 */

export interface MyReply {
  /** Separate messages, in order — the way he splits what he says. */
  messages: string[];
}
export interface MyReplies {
  variants: MyReply[];
  lang: string;
  /**
   * v1.80 (the owner's note #60: «генерирует ответы нормально 1 из 10… анализировал все перед генерацией ответа… понимать, что
   * происходит вокруг этого клиента»): what the AI made of the chat before writing — `reply` (something of theirs waits), `follow`
   * (he answered, but there is news since), `none` (he said everything, nothing new: any message would repeat him — `why`, in his
   * language). A server before v1.80 says none of it.
   */
  need?: 'reply' | 'follow' | 'none';
  why?: string;
}

/** What a chat is to the garage, as the AI is told (and which chats are «like» it). */
export type ReplyKind = 'customer' | 'company' | 'supplier' | 'service' | 'boss' | 'work' | 'staff' | 'driver' | 'personal' | 'new';
const KIND_WORDS: Record<ReplyKind, string> = {
  customer: 'a customer of the garage',
  company: "a company customer's group (its people and the garage)",
  supplier: 'a parts supplier',
  service: 'a contractor the garage gives work to (towing, painting, tyres…)',
  boss: 'the owner of the garage (his boss, Emil)',
  work: "the garage's own work group (the mechanics)",
  staff: "one of the garage's own people (a mechanic)",
  driver: "a company customer's driver",
  personal: 'one of his own people — personal, not the garage',
  new: 'a new number, nobody to the garage yet (most likely a new customer)',
};

/** The job's state, in words the AI says in the chat's language. */
const STATE: Record<JobStatus['kind'], string> = {
  coming: 'booked — the car has not come yet',
  inspect: 'the car is here, being checked (diagnosis), nothing priced yet',
  needPrice: 'the car is here, the parts and work are being priced',
  waitPrice: 'the car is here, waiting for the suppliers’ prices',
  tellPrice: 'priced, the customer has not been told the price yet',
  waitAnswer: 'the estimate was sent — waiting for the customer’s answer',
  work: 'the work is in progress',
  waitPay: 'the work is done and invoiced, the car is ready — waiting for the payment',
  pickUp: 'paid, the car is ready to be picked up',
  ready: 'the car is ready to be picked up',
  refused: 'the customer refused the work — the car is to be taken back',
  owes: 'the car was handed over, money is still due',
  closed: 'closed',
  cancelled: 'cancelled',
};
const HOLD: Record<string, string> = {
  client: 'stands — waiting for the customer',
  part: 'stands — waiting for a part to come',
  outside: 'stands — at another workshop',
  other: 'stands',
};

const aed = (fils: number) => `${(fils / 100).toFixed(2)} AED`;
const when = (iso: string) => `${formatDate(dubaiDate(iso))} ${dubaiTime(iso)}`;
const carOf = (b: Pick<OrderBundle, 'vehicle'>) => [[b.vehicle?.make, b.vehicle?.model, b.vehicle?.year].filter(Boolean).join(' '), b.vehicle?.plate ? formatPlate(b.vehicle.plate) : ''].filter(Boolean).join(', ');
const open = (o: Order) => !['closed', 'cancelled'].includes(o.stage) && !o.archivedAt;
const newest = (a: Order, b: Order) => (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt);

const day = (x: string) => formatDate(/^\d{4}-\d{2}-\d{2}$/.test(x) ? x : dubaiDate(x));

/**
 * v1.80 (note #60): where a line stands now, with when — a part ordered (expected when), come, the customer's own; done when. No
 * supplier, no purchase price.
 */
function lineNow(i: OrderItem): string {
  const bits: string[] = [];
  if (i.kind === 'part') {
    if (i.customerSupplied) bits.push('the customer’s own part');
    else if (i.procurementStatus === 'received' && i.receivedAt) bits.push(`the part came ${when(i.receivedAt)}`);
    else if (i.procurementStatus === 'ordered' || i.procurementStatus === 'in_transit') bits.push(`the part is ordered${i.orderedAt ? ` ${when(i.orderedAt)}` : ''}${i.expectedAt ? `, expected ${day(i.expectedAt)}` : ''}`);
  }
  if (i.done && i.doneAt) bits.push(`done ${when(i.doneAt)}`);
  return bits.join(', ');
}

/** A line as the customer knows it: its state, and its price once it was said (a quote, or agreed); v1.80 — where it stands, when. */
function lineFact(i: OrderItem): string {
  const told = !!i.done || isAwaitingClient(i) || i.approvalState === 'approved';
  const state = i.done ? 'done' : isAwaitingClient(i) ? 'waiting for the customer’s answer' : i.approvalState === 'approved' ? 'agreed' : i.approvalState === 'declined' ? 'refused' : 'not told to the customer yet';
  const gross = itemAmounts(i).gross;
  const now = lineNow(i);
  return `${itemTitle(i, 'en')}${i.qty > 1 ? ` × ${i.qty}` : ''} — ${state}${told && gross > 0 ? `, ${aed(gross)} with VAT` : ''}${now && !(i.done && now.startsWith('done')) ? ` (${now})` : i.done && i.doneAt ? ` (${when(i.doneAt)})` : ''}`;
}

/** How far back the garage's own words about a job are given (its notes, what was sent to the customer). */
const RECENT_MS = 3 * 86400_000;

/**
 * v1.98 (the owner's note #94 — the boss forwarded a car's registration card, the app made its job from it, and the AI, not knowing,
 * wrote of another car): the job the app made from this chat's messages, said so — the car these messages are about.
 */
export const madeHere = (o: Order, chat?: string) => (chat && o.fromChat?.chat === chat ? ` — made by the app from this chat's messages ${when(o.createdAt)}` : '');

/** One job, as the customer may hear of it — no purchase price, no supplier. `chat` — the chat asked about (v1.98: «made from it»). */
export function jobFacts(b: OrderBundle, staff: Map<string, string>, past = false, chat?: string): string[] {
  const o = b.order;
  const s = statusOf(b);
  const out = [`Job №${o.number}: ${carOf(b)}${b.vehicle?.vin ? `, VIN ${b.vehicle.vin}` : ''}${past ? ` — closed ${formatDate(dubaiDate(o.closedAt ?? o.updatedAt ?? o.createdAt))}` : ''}${madeHere(o, chat)}`];
  out.push(`State: ${STATE[s.kind] ?? s.kind}${s.hold ? ` (${HOLD[s.hold.reason] ?? 'stands'})` : ''}${s.since && !past ? ` — since ${when(s.since)}` : ''}`);
  if (o.complaint?.trim()) out.push(`The customer's complaint: ${o.complaint.trim().replace(/\s+/g, ' ').slice(0, 200)}`);
  const lines = liveLines(b.items).filter((i) => i.kind !== 'discount');
  if (lines.length) out.push(`Its lines: ${lines.slice(0, 14).map(lineFact).join('; ')}`);
  const sent = [...b.versions].filter((v) => v.status !== 'withdrawn').sort((a, c) => c.sentAt.localeCompare(a.sentAt))[0];
  if (sent) out.push(`Estimate sent ${when(sent.sentAt)}: total ${aed(shownQuote(sent).fixedGross)} with VAT`);
  const inv = activeInvoice(b.invoices);
  if (inv) {
    const paid = b.payments.reduce((n, p) => n + (p.amountFils ?? 0), 0);
    const due = orderDue(o, b.items, b.invoices, b.payments);
    out.push(`Invoice ${inv.number}: ${aed(inv.totalFils)} with VAT${paid ? `; paid ${aed(paid)}` : ''}; ${due > 0 ? `still to pay ${aed(due)}` : 'paid in full'}`);
  } else {
    const paid = b.payments.reduce((n, p) => n + (p.amountFils ?? 0), 0);
    if (paid) out.push(`Paid in advance: ${aed(paid)}`);
  }
  const mech = mechanicsOf(o).map((id) => staff.get(id)).filter(Boolean);
  if (mech.length) out.push(`Mechanic: ${mech.join(', ')}`);
  if (o.promisedReadyAt) out.push(`Promised ready: ${when(o.promisedReadyAt)}`);
  if (o.bookedFor) out.push(`Booked to come: ${when(o.bookedFor)}`);
  if (past) return out;
  // v1.80 (note #60): what the app sent them lately, and what the garage said of the car inside (the work group, the manager's notes) —
  // to understand where things stand; the AI is told never to say or quote the inside.
  const since = Date.now() - RECENT_MS;
  const told = b.messages.filter((m) => Date.parse(m.createdAt) > since).slice(-4);
  if (told.length) out.push(`Sent to the customer by the app: ${told.map((m) => `${when(m.createdAt)} ${m.template}`).join('; ')}`);
  const inside = b.notes.filter((n) => n.kind === 'text' && n.text?.trim() && !n.said && !n.rating && Date.parse(n.createdAt) > since).slice(-6);
  if (inside.length) out.push(`Inside the garage (never tell or quote): ${inside.map((n) => `${when(n.createdAt)} ${n.ai?.from === 'work' ? 'the work group' : n.ai?.from === 'client' ? 'from this chat' : 'his note'}: ${n.text!.replace(/\s+/g, ' ').trim().slice(0, 220)}`).join(' | ')}`);
  return out;
}

async function staffNames(): Promise<Map<string, string>> {
  return new Map((await db.employees.toArray()).map((e) => [e.id, e.name]));
}

/** A customer's cars now: the open jobs (the newest three), else the last one. */
async function customerFacts(c: Customer, chat?: string): Promise<string[]> {
  const orders = (await db.orders.where('customerId').equals(c.id).toArray()).sort(newest);
  const live = orders.filter(open).slice(0, 3);
  const staff = await staffNames();
  const out = [`The customer: ${[c.type === 'company' ? c.companyName : '', c.name].filter(Boolean).join(' — ') || 'no name'}${c.type === 'company' ? ' (a company)' : ''}`];
  for (const o of live.length ? live : orders.slice(0, 1)) {
    const b = await loadOrderBundle(o.id);
    if (b) out.push(...jobFacts(b, staff, !live.length, chat));
  }
  return out;
}

const digits = (p?: string) => (p ?? '').replace(/\D/g, '');

/**
 * v1.80 (note #60 — a company's driver asked «Today finish Mercedes» and the AI knew nothing of the car): a driver's cars — the jobs he
 * brought (the open ones, else the last), and the other cars of the company at the garage now.
 */
async function driverFacts(phone: string, who?: Who, chat?: string): Promise<string[]> {
  const drivers = await db.drivers.toArray();
  const d = (who?.kind === 'driver' && drivers.find((x) => x.id === who.id)) || (phone ? drivers.find((x) => digits(x.phone) === phone) : undefined);
  if (!d && !phone) return [];
  const all = await db.orders.toArray();
  const his = all.filter((o) => o.driver && ((d && o.driver.id === d.id) || (!!phone && digits(o.driver.phone) === phone))).sort(newest);
  if (!his.length) return [];
  const live = his.filter(open).slice(0, 3);
  const staff = await staffNames();
  const firms = await db.customers.bulkGet([...new Set(his.map((o) => o.customerId).filter(Boolean))]);
  const firm = firms.filter((c): c is Customer => !!c).map((c) => (c.type === 'company' && c.companyName) || c.name).filter(Boolean);
  const out = [`The driver: ${d?.name || his[0].driver!.name || 'no name'}${firm.length ? ` — brings the cars of ${firm.join(', ')}` : ''}`];
  for (const o of live.length ? live : his.slice(0, 1)) {
    const b = await loadOrderBundle(o.id);
    if (b) out.push(...jobFacts(b, staff, !live.length, chat));
  }
  // the company's other cars at the garage now — one line each
  const mine = new Set(his.map((o) => o.id));
  const firmIds = new Set(his.map((o) => o.customerId));
  const others = all.filter((o) => open(o) && firmIds.has(o.customerId) && !mine.has(o.id)).sort(newest).slice(0, 5);
  for (const b of (await loadOrderBundles(others)).filter((x): x is OrderBundle => !!x)) out.push(`Another car of the company: Job №${b.order.number}: ${carOf(b)} — ${STATE[statusOf(b).kind] ?? statusOf(b).kind}`);
  return out;
}

/** What was asked of a supplier on the open jobs (three weeks), what they answered, what was bought from them. */
async function supplierFacts(s: Supplier | undefined, phone: string): Promise<string[]> {
  const out = s ? [`The supplier: ${s.name}`] : [];
  const since = new Date(Date.now() - 21 * 86400_000).toISOString();
  const orders = (await db.orders.filter((o) => open(o) && (o.asks ?? []).some((a) => (a.phone === phone || (!!s && a.supplierId === s.id)) && a.at >= since)).toArray()).sort(newest).slice(0, 5);
  for (const o of orders) {
    const b = await loadOrderBundle(o.id);
    if (!b) continue;
    const byId = new Map(b.items.map((i) => [i.id, i]));
    const asks = (o.asks ?? []).filter((a) => (a.phone === phone || (!!s && a.supplierId === s.id)) && a.at >= since);
    const parts = [...new Set(asks.flatMap((a) => a.items))].map((id) => byId.get(id)).filter((i): i is OrderItem => !!i);
    const said = parts.map((i) => {
      const theirs = (i.offers ?? []).filter((x) => !!s && x.supplierId === s.id);
      const bought = !!s && i.supplierId === s.id && ['ordered', 'in_transit', 'received'].includes(i.procurementStatus ?? '');
      const words = theirs.length ? theirs.map((x) => (x.na ? 'not available' : `${x.costFils !== undefined ? aed(x.costFils) : ''} ${x.kind === 'oem' ? 'original' : x.kind}${x.brand ? ` ${x.brand}` : ''}`.trim())).join(' / ') : 'no answer yet';
      return `${itemTitle(i, 'en')}${i.qty > 1 ? ` × ${i.qty}` : ''} — ${words}${bought ? ' — ordered from them' : ''}`;
    });
    out.push(`Job №${o.number} ${carOf(b)}${b.vehicle?.vin ? ` VIN ${b.vehicle.vin}` : ''}: asked them ${when(asks.at(-1)!.at)}: ${said.join('; ') || asks.at(-1)!.text.replace(/\s+/g, ' ').slice(0, 200)}`);
  }
  return out;
}

/**
 * The board, for the owner and the work group: the open jobs, the newest first (25 at most); v1.98 (note #94) — the jobs the app made
 * from this chat first, said so: the cars this chat is about.
 */
async function boardFacts(chat?: string): Promise<string[]> {
  const here = (o: Order) => !!chat && o.fromChat?.chat === chat;
  const orders = (await db.orders.filter(open).toArray()).sort((a, b) => Number(here(b)) - Number(here(a)) || newest(a, b)).slice(0, 25);
  const bundles = await loadOrderBundles(orders);
  const staff = await staffNames();
  return bundles
    .filter((b): b is OrderBundle => !!b)
    .map((b) => {
      const s = statusOf(b);
      const mech = mechanicsOf(b.order).map((id) => staff.get(id)).filter(Boolean);
      const who = b.customer?.type === 'company' ? b.customer.companyName || b.customer.name : b.customer?.name;
      return `Job №${b.order.number}: ${carOf(b)}${who ? ` — ${who}` : ''} — ${STATE[s.kind] ?? s.kind}${s.hold ? ` (${HOLD[s.hold.reason] ?? 'stands'})` : ''}${mech.length ? ` — mechanic ${mech.join(', ')}` : ''}${madeHere(b.order, chat)}`;
    });
}

/** What a chat is to the garage (the AI's words, and which chats are like it). */
export function replyKindOf(chat: Pick<WaChat, 'id' | 'phone' | 'group' | 'self' | 'unread' | 'archived' | 'muted' | 'name' | 't' | 'pinned'>, people: Map<string, Who>, roles: ChatRoles, own: { boss?: string; work?: string; wash?: string }): ReplyKind {
  if (chat.id === own.boss) return 'boss';
  if (chat.id === own.work || chat.id === own.wash) return 'work';
  const role = chatRole(chat, people, roles);
  if (role === 'customer') return 'customer';
  if (role === 'supplier') return 'supplier';
  if (role === 'service') return 'service';
  if (role === 'employee') return 'staff';
  if (role === 'driver') return 'driver';
  if (role === 'work') return chat.group && roles.groups.has(chat.id) ? 'company' : 'work';
  return sideOf(chat as WaChat, people, roles) === 'garage' ? 'new' : 'personal';
}

/** How many chats like this one the server reads for his manner (v1.98, note #94: 16 — 24 before, read slower, no better). */
export const LIKE_CHATS = 16;

/** Which kinds answer alike: his manner with customers, with suppliers, with his own people. */
const FAMILY: Record<ReplyKind, ReplyKind[]> = {
  customer: ['customer', 'company', 'new'],
  company: ['company', 'customer'],
  new: ['customer', 'new', 'company'],
  supplier: ['supplier', 'service'],
  service: ['service', 'supplier'],
  boss: ['boss', 'work', 'staff'],
  work: ['work', 'boss', 'staff'],
  staff: ['staff', 'work', 'driver'],
  driver: ['driver', 'customer', 'staff'],
  personal: ['personal'],
};

/** The question to the server: the chat, its kind and name, the facts, the chats like it (the newest 16 — v1.98, 24 before). */
export async function replyQuestion(chatId: string): Promise<{ chat: string; kind: string; who: string; facts: string[]; like: string[]; family: ReplyKind } | undefined> {
  if (!waStore().chats.some((c) => c.id === chatId)) await ensureChats().catch(() => undefined);
  const chats = waStore().chats;
  const chat = chats.find((c) => c.id === chatId);
  const [people, roles, settings] = await Promise.all([loadPeople(), loadChatRoles(), getSettings()]);
  const auto = waAutoOf(settings.waAuto);
  const own = { boss: auto.boss.to?.chat, work: auto.work.to?.chat, wash: auto.wash.to?.chat };
  const phone = chat?.phone || (/^(\d{8,})@c\.us$/.exec(chatId)?.[1] ?? '');
  const base = chat ?? ({ id: chatId, phone, group: chatId.endsWith('@g.us'), self: false, unread: 0, archived: false, muted: false, name: '', t: 0, pinned: false } as WaChat);
  const kind = replyKindOf(base, people, roles, own);
  const who = people.get(phone);
  const facts: string[] = [];
  if (kind === 'driver') facts.push(...(await driverFacts(phone, who, chatId)));
  else if (kind === 'customer' || kind === 'company') {
    const c = await clientOfChat(chatId);
    if (c) facts.push(...(await customerFacts(c, chatId)));
    // (a number the base does not know as a customer, but a driver's)
    else facts.push(...(await driverFacts(phone, undefined, chatId)));
  } else if (kind === 'new' && phone) {
    // v1.80: a new number may be a company's driver already on a job
    facts.push(...(await driverFacts(phone, undefined, chatId)));
  } else if (kind === 'supplier' || kind === 'service') {
    facts.push(...(await supplierFacts(who?.kind === 'supplier' ? await db.suppliers.get(who.id) : undefined, phone)));
  } else if (kind === 'boss' || kind === 'work' || kind === 'staff') {
    facts.push(...(await boardFacts(chatId)));
  }
  const family = FAMILY[kind];
  const like = chats
    .filter((c) => c.id !== chatId && !c.self && family.includes(replyKindOf(c, people, roles, own)))
    .sort((a, b) => b.t - a.t)
    .slice(0, LIKE_CHATS)
    .map((c) => c.id);
  const name = who?.name?.trim() || chat?.name?.trim() || '';
  return { chat: chatId, kind: KIND_WORDS[kind], who: name, facts, like, family: kind };
}

/**
 * The reply he would send in a chat now: 2–3 variants, each 1–3 messages; `avoid` — the variants shown already («Ещё»). Not
 * answered (no server, no AI, nothing to answer) — undefined.
 */
export async function writeMyReply(chatId: string, avoid: string[][] = [], { force = false, ui = 'ru' }: { force?: boolean; ui?: 'ru' | 'en' } = {}): Promise<MyReplies | undefined> {
  if (!aiOn()) return undefined;
  // Anything failing — the base, the network, the AI: no reply (the card says so), never a card left writing.
  try {
    const q = await replyQuestion(chatId);
    if (!q) return undefined;
    const r = await askAi<MyReplies>('my-reply', { chat: q.chat, kind: q.kind, who: q.who, facts: q.facts, like: q.like, avoid, force, ui }, `mine:${chatId}`, 90_000);
    const variants = (r?.variants ?? []).map((v) => ({ messages: (v.messages ?? []).map((m) => String(m).trim()).filter(Boolean) })).filter((v) => v.messages.length);
    if (variants.length) return { variants, lang: r.lang ?? '', ...(r.need ? { need: r.need } : {}) };
    // v1.80: nothing to send now — said why (he may still ask for one: `force`)
    return r?.need === 'none' && !force ? { variants: [], lang: r.lang ?? '', need: 'none', why: String(r.why ?? '').trim() } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * How it went (services/aiTrust.ts): sent as it was — taken; changed in the field first — edited; closed — undone; v1.86 (the AI audit
 * К2): «Ответ сейчас не нужен» closed — agreed, taken (asked for one anyway — undone).
 */
export function replyOutcome(how: 'sent' | 'edited' | 'closed' | 'agreed'): void {
  aiTrust('mine', how === 'sent' || how === 'agreed' ? 'taken' : how === 'edited' ? 'edited' : 'undone');
}
