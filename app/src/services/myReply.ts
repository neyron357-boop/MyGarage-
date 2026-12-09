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

/** A line as the customer knows it: its state, and its price once it was said (a quote, or agreed). */
function lineFact(i: OrderItem): string {
  const told = !!i.done || isAwaitingClient(i) || i.approvalState === 'approved';
  const state = i.done ? 'done' : isAwaitingClient(i) ? 'waiting for the customer’s answer' : i.approvalState === 'approved' ? 'agreed' : i.approvalState === 'declined' ? 'refused' : 'not told to the customer yet';
  const gross = itemAmounts(i).gross;
  return `${itemTitle(i, 'en')}${i.qty > 1 ? ` × ${i.qty}` : ''} — ${state}${told && gross > 0 ? `, ${aed(gross)} with VAT` : ''}`;
}

/** One job, as the customer may hear of it — no purchase price, no supplier. */
export function jobFacts(b: OrderBundle, staff: Map<string, string>, past = false): string[] {
  const o = b.order;
  const s = statusOf(b);
  const out = [`Job №${o.number}: ${carOf(b)}${b.vehicle?.vin ? `, VIN ${b.vehicle.vin}` : ''}${past ? ` — closed ${formatDate(dubaiDate(o.closedAt ?? o.updatedAt ?? o.createdAt))}` : ''}`];
  out.push(`State: ${STATE[s.kind] ?? s.kind}${s.hold ? ` (${HOLD[s.hold.reason] ?? 'stands'})` : ''}`);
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
  return out;
}

async function staffNames(): Promise<Map<string, string>> {
  return new Map((await db.employees.toArray()).map((e) => [e.id, e.name]));
}

/** A customer's cars now: the open jobs (the newest three), else the last one. */
async function customerFacts(c: Customer): Promise<string[]> {
  const orders = (await db.orders.where('customerId').equals(c.id).toArray()).sort(newest);
  const live = orders.filter(open).slice(0, 3);
  const staff = await staffNames();
  const out = [`The customer: ${[c.type === 'company' ? c.companyName : '', c.name].filter(Boolean).join(' — ') || 'no name'}${c.type === 'company' ? ' (a company)' : ''}`];
  for (const o of live.length ? live : orders.slice(0, 1)) {
    const b = await loadOrderBundle(o.id);
    if (b) out.push(...jobFacts(b, staff, !live.length));
  }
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

/** The board, for the owner and the work group: the open jobs, the newest first (25 at most). */
async function boardFacts(): Promise<string[]> {
  const orders = (await db.orders.filter(open).toArray()).sort(newest).slice(0, 25);
  const bundles = await loadOrderBundles(orders);
  const staff = await staffNames();
  return bundles
    .filter((b): b is OrderBundle => !!b)
    .map((b) => {
      const s = statusOf(b);
      const mech = mechanicsOf(b.order).map((id) => staff.get(id)).filter(Boolean);
      const who = b.customer?.type === 'company' ? b.customer.companyName || b.customer.name : b.customer?.name;
      return `Job №${b.order.number}: ${carOf(b)}${who ? ` — ${who}` : ''} — ${STATE[s.kind] ?? s.kind}${s.hold ? ` (${HOLD[s.hold.reason] ?? 'stands'})` : ''}${mech.length ? ` — mechanic ${mech.join(', ')}` : ''}`;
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

/** The question to the server: the chat, its kind and name, the facts, the chats like it (the newest 24). */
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
  if (kind === 'customer' || kind === 'company' || kind === 'driver') {
    const c = await clientOfChat(chatId);
    if (c) facts.push(...(await customerFacts(c)));
  } else if (kind === 'supplier' || kind === 'service') {
    facts.push(...(await supplierFacts(who?.kind === 'supplier' ? await db.suppliers.get(who.id) : undefined, phone)));
  } else if (kind === 'boss' || kind === 'work' || kind === 'staff') {
    facts.push(...(await boardFacts()));
  }
  const family = FAMILY[kind];
  const like = chats
    .filter((c) => c.id !== chatId && !c.self && family.includes(replyKindOf(c, people, roles, own)))
    .sort((a, b) => b.t - a.t)
    .slice(0, 24)
    .map((c) => c.id);
  const name = who?.name?.trim() || chat?.name?.trim() || '';
  return { chat: chatId, kind: KIND_WORDS[kind], who: name, facts, like, family: kind };
}

/**
 * The reply he would send in a chat now: 2–3 variants, each 1–3 messages; `avoid` — the variants shown already («Ещё»). Not
 * answered (no server, no AI, nothing to answer) — undefined.
 */
export async function writeMyReply(chatId: string, avoid: string[][] = []): Promise<MyReplies | undefined> {
  if (!aiOn()) return undefined;
  // Anything failing — the base, the network, the AI: no reply (the card says so), never a card left writing.
  try {
    const q = await replyQuestion(chatId);
    if (!q) return undefined;
    const r = await askAi<MyReplies>('my-reply', { chat: q.chat, kind: q.kind, who: q.who, facts: q.facts, like: q.like, avoid }, `mine:${chatId}`, 70_000);
    const variants = (r?.variants ?? []).map((v) => ({ messages: (v.messages ?? []).map((m) => String(m).trim()).filter(Boolean) })).filter((v) => v.messages.length);
    return variants.length ? { variants, lang: r.lang ?? '' } : undefined;
  } catch {
    return undefined;
  }
}

/** How it went (services/aiTrust.ts): sent as it was — taken; changed in the field first — edited; closed — undone. */
export function replyOutcome(how: 'sent' | 'edited' | 'closed'): void {
  aiTrust('mine', how === 'sent' ? 'taken' : how === 'edited' ? 'edited' : 'undone');
}
