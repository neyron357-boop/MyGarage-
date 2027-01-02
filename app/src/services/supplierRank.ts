import type { Table } from 'dexie';
import { db } from '../db/db';
import { nowIso } from '../domain/dates';
import { byPosition, itemTitle, lineName } from '../domain/items';
import { draftLines, notDraft } from '../domain/lineGroups';
import { partOfLine } from '../domain/papers';
import { partName } from '../domain/partMatch';
import { rateSeen, seenOf } from '../domain/chatStudy';
import { splitForMake } from '../domain/supplierMakes';
import { buys, knowOf, pickTop, rankForJob, withSaidNo, rankSuppliers, relevance, supplierUse, useOf, type BoughtLine, type Ranked, type SupplierKnow, type SupplierUse, type TopCandidate } from '../domain/supplierRank';
import { isBought } from '../domain/priceBook';
import { firstOf } from '../domain/jobCopy';
import { timesOrdered, type Ordered, type ShopOrder } from '../domain/oftenOrdered';
import type { ChatFact, Expense, Lang, Order, OrderItem, Supplier, Vehicle } from '../domain/types';
import { chatIdOf, chatRole, waDigits, type ChatRoles, type WaChat, type Who } from '../domain/whatsapp';
import { AppError } from './errors';
import { noesOf, saidNoFor } from '../domain/saidNo';
import { waAutoOf } from '../domain/waAuto';
import { getSettings } from './settings';
import { keptRead, wholeTable } from './tableCache';
import { loadChatRoles, loadPeople, waStore } from './whatsapp';

/*
 * What the garage bought from whom (v0.38): every line with a supplier (a part bought, a line handed to a contractor),
 * with its job's make — for the suppliers' counts, their order in lists and the suppliers for a job.
 */

const titleOf = (i: Pick<OrderItem, 'titleEn' | 'titleRu' | 'partNumber' | 'brand'>) => [i.titleEn, i.titleRu, i.partNumber, i.brand].filter(Boolean).join(' ');

/**
 * The jobs, their cars and their lines, each table read once (v1.108, the speed audit on the garage's data: the suppliers' sheet of a
 * job asked for them one by one — 300 requests of the 345 it made).
 */
export interface Jobs {
  orders: Order[];
  vehicles: Vehicle[];
  items: OrderItem[];
}
/**
 * How a table is read here: anew (a live query hears a table's changes only by reading it), or — `wholeTable` (services/tableCache.ts),
 * outside one — as it was read since it last changed.
 */
export type ReadTable = <T>(table: Table<T, string>) => Promise<T[]>;
const anew: ReadTable = (table) => table.toArray();
const readJobs = async (read: ReadTable): Promise<Jobs> => {
  const [orders, vehicles, items] = await Promise.all([read(db.orders), read(db.vehicles), read(db.items)]);
  return { orders, vehicles, items };
};

/** In the order they were bought (the latest last). */
export async function boughtLines(given?: Jobs, read: ReadTable = anew): Promise<BoughtLine[]> {
  const jobs = given ?? (await readJobs(read));
  // One pass: a part's supplier is indexed, a contractor's (on the line's `outsource`) is not.
  const items = jobs.items.filter((i) => !!(i.supplierId || i.outsource?.supplierId) && !i.customerSupplied);
  const vehicleOf = new Map(jobs.orders.map((o) => [o.id, o.vehicleId]));
  const carOf = new Map(jobs.vehicles.map((v) => [v.id, v]));
  const out: BoughtLine[] = [];
  for (const i of items) {
    // Orders gone with their job (deleted) say nothing any more.
    if (!vehicleOf.has(i.orderId)) continue;
    const car = carOf.get(vehicleOf.get(i.orderId)!);
    const make = car?.make;
    const at = i.orderedAt ?? i.receivedAt ?? i.outsource?.sentAt ?? i.createdAt;
    const who = i.kind === 'part' ? i.supplierId : i.outsource?.supplierId ?? i.supplierId;
    if (who) out.push({ supplierId: who, orderId: i.orderId, at, make, model: car?.model || undefined, fils: i.costPriceFils || undefined, title: titleOf(i), name: lineName(i.titleEn || i.titleRu || '', i.kind) || undefined, ...(i.partNumber ? { pn: i.partNumber } : {}) });
  }
  // v1.05: what the suppliers' paper invoices say was bought (a paper is a purchase of its own, its lines with its car).
  for (const p of await read(db.papers)) {
    if (!p.supplierId || (p.state !== 'done' && p.state !== 'look')) continue;
    const at = p.date ? `${p.date}T08:00:00.000Z` : p.createdAt;
    for (const l of p.lines ?? []) {
      const name = partOfLine(l);
      if (!name) continue;
      out.push({ supplierId: p.supplierId, orderId: `paper:${p.id}`, at, make: l.make ?? p.make, model: l.model ?? (l.make && l.make !== p.make ? undefined : p.model), ...(l.fits?.length ? { models: l.fits.map((x) => x.model) } : {}), fils: l.unitFils, title: [l.name, l.part, l.partNumber, l.brand].filter(Boolean).join(' '), name, paper: true, ...(l.partNumber ? { pn: l.partNumber } : {}) });
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/**
 * Every purchase from a shop (v1.166, №7; domain/oftenOrdered.ts): a job's parts ordered from it, the suppliers' papers, the expenses. One
 * purchase written down twice — the line, its paper and its expense — has one key: the job's (a copied job's — its first one's). A paper or
 * a receipt tied to no job (v0.81: a scanned one is, until he ties it) within `NEAR_DAYS` of a job's part from the same shop is that part's.
 * Of the expenses and the papers — parts and consumables only: a tow, a wash, a machine shop sells no part.
 */
const NEAR_DAYS = 3;
const GOODS = new Set(['parts', 'consumables']);
export async function shopOrders(given?: Jobs, read: ReadTable = anew): Promise<ShopOrder[]> {
  const [jobs, papers, expenses, cats] = await Promise.all([given ?? readJobs(read), read(db.papers), read(db.expenses), read(db.expenseCategories)]);
  const goods = new Set(cats.filter((c) => GOODS.has(c.code ?? '')).map((c) => c.id));
  const orders = new Map(jobs.orders.map((o) => [o.id, o]));
  const jobKey = (id: string) => firstOf(orders.get(id) ?? { id }, orders);
  const out: ShopOrder[] = [];
  for (const i of jobs.items) if (i.supplierId && orders.has(i.orderId) && isBought(i)) out.push({ supplierId: i.supplierId, key: jobKey(i.orderId), at: (i.orderedAt ?? i.receivedAt ?? i.createdAt).slice(0, 10) });
  const spent = new Map(expenses.map((e) => [e.id, e]));
  const days = new Map<string, number[]>();
  for (const o of out) days.set(o.supplierId, [...(days.get(o.supplierId) ?? []), Date.parse(o.at)]);
  const near = (supplierId: string, at: string) => !!days.get(supplierId)?.some((d) => Math.abs(d - Date.parse(at)) <= NEAR_DAYS * 86_400_000);
  const expenseKey = (e: Expense) => (e.orderId ? jobKey(e.orderId) : `exp:${e.splitId ?? e.id}`);
  for (const p of papers) {
    if (!p.supplierId || (p.state !== 'done' && p.state !== 'look') || (p.kind && p.kind !== 'parts')) continue;
    const e = p.expenseId ? spent.get(p.expenseId) : undefined;
    const at = p.date ?? p.createdAt.slice(0, 10);
    if (e?.orderId || !near(p.supplierId, at)) out.push({ supplierId: p.supplierId, key: e ? expenseKey(e) : `paper:${p.id}`, at });
  }
  for (const e of expenses) if (e.supplierId && !e.voidedAt && goods.has(e.categoryId) && (e.orderId || !near(e.supplierId, e.date))) out.push({ supplierId: e.supplierId, key: expenseKey(e), at: e.date });
  return out;
}

/** How long after the first screen what was bought is read ahead, and for how long at a time. */
const AHEAD_AFTER = 12_000;
const AHEAD_SLICE = 6;
/**
 * The names of what was bought, read ahead (v1.108): the first look at a job's suppliers after a launch read thousands of them in one go —
 * the sheet stood still for it. A few milliseconds at a time, between the frames; what they say is kept (`remembered`, `wholeTable`).
 */
export function startReadingAhead(): void {
  const read = async () => {
    let since = performance.now();
    const breath = async () => {
      if (performance.now() - since < AHEAD_SLICE) return;
      await new Promise((r) => setTimeout(r, 30));
      since = performance.now();
    };
    for (const p of await wholeTable(db.papers))
      for (const l of p.lines ?? []) {
        partOfLine(l);
        await breath();
      }
    for (const l of await boughtLines(undefined, wholeTable)) {
      partName(l.name || l.title);
      await breath();
    }
  };
  setTimeout(() => void read().catch(() => undefined), AHEAD_AFTER);
}

/**
 * What each supplier's WhatsApp chat taught (v0.91, services/chatStudy.ts): by its number. The makes on its card come
 * first; a supplier with neither a chat studied nor makes — none.
 */
export function supplierKnow(suppliers: Supplier[], facts: ChatFact[], now = nowIso()): Map<string, SupplierKnow> {
  const byPhone = new Map(facts.filter((f) => f.phone).map((f) => [f.phone, f]));
  const out = new Map<string, SupplierKnow>();
  for (const s of suppliers) {
    const d = waDigits(s.whatsapp) || waDigits(s.phone);
    const k = knowOf(d ? byPhone.get(d) : undefined, now, s.makes);
    if (k) out.set(s.id, k);
  }
  return out;
}

/**
 * The suppliers only in WhatsApp (v0.91, the owner's note #74: «не все поставщики отображаются… при поиске особенно»): a
 * chat given the status «Поставщик» or «Услуги» (by hand, or by the AI) whose number is no one's of the base — listed under
 * the chat's name; asked, it becomes a supplier of the base (`supplierOfChat`). Its id here is `wa:<chat>`.
 */
export async function chatSuppliers(given?: { facts: ChatFact[]; people: Map<string, Who>; roles: ChatRoles }): Promise<{ supplier: Supplier; chat: string; fact?: ChatFact }[]> {
  const [people, roles, all] = given ? [given.people, given.roles, given.facts] : await Promise.all([loadPeople(), loadChatRoles(), db.chatFacts.toArray()]);
  const factOf = new Map(all.map((f) => [f.id, f]));
  // The chats the app has (the list), else those it studied (their name kept).
  const chats = new Map<string, Pick<WaChat, 'id' | 'name' | 'phone' | 'group'>>();
  for (const f of all) if (f.phone) chats.set(f.id, { id: f.id, name: f.name ?? '', phone: f.phone, group: false });
  for (const c of waStore().chats) if (!c.group && !c.self) chats.set(c.id, c);
  const out: { supplier: Supplier; chat: string; fact?: ChatFact }[] = [];
  for (const c of chats.values()) {
    const role = chatRole(c, people, roles);
    if ((role !== 'supplier' && role !== 'service') || people.has(c.phone) || !c.phone) continue;
    const fact = factOf.get(c.id);
    out.push({
      chat: c.id,
      fact,
      supplier: { id: `wa:${c.id}`, name: c.name.trim() || `+${c.phone}`, phone: `+${c.phone}`, makes: fact?.makes, service: role === 'service' || undefined, createdAt: '' },
    });
  }
  return out;
}

/** The garage's main suppliers, in their order (v0.91.6): by their chat and by the supplier of the base. */
export interface TopSuppliers {
  chats: Map<string, number>;
  suppliers: Map<string, number>;
}
export const NO_TOP: TopSuppliers = { chats: new Map(), suppliers: new Map() };

/**
 * The main suppliers (v0.91.6, the owner: «сопоставить самых релевантных, тех с которыми чаще работал, чаще отвечали…
 * закреплять всегда на первые позиции… везде в приложении самыми первыми»): every chat that is a supplier (of the base by its
 * number, given «Поставщик» or «Услуги» by hand or by the AI) and every supplier of the base parts were bought from —
 * weighed by `relevance` (requests answered, with a price, jobs bought, how it answers); pinned by hand — always, taken off by
 * hand — never (`ChatFact.pin`); domain/supplierRank.ts `pickTop`.
 */
export async function loadTop(given?: { facts: ChatFact[]; suppliers: Supplier[]; use: Map<string, SupplierUse>; people: Map<string, Who>; roles: ChatRoles }, read: ReadTable = anew): Promise<TopSuppliers> {
  const { facts, suppliers: sups, use, people, roles } = given ?? (await readTop(read));
  const now = Date.now();
  const byPhone = new Map(sups.flatMap((s) => [waDigits(s.phone), waDigits(s.whatsapp)].filter(Boolean).map((d) => [d, s] as const)));
  const list: TopCandidate[] = [];
  const of = new Map<string, { chat?: string; supplier?: string }>();
  const counted = new Set<string>();
  for (const f of facts) {
    const sup = f.phone ? byPhone.get(f.phone) : undefined;
    const role = chatRole({ id: f.id, phone: f.phone, group: false }, people, roles);
    if (!sup && role !== 'supplier' && role !== 'service' && f.pin !== 'on') continue;
    const seen = seenOf(f.turns, now);
    const rating = rateSeen(seen);
    list.push({ key: f.id, score: relevance(seen, sup ? buys(useOf(use, sup.id)) : 0, rating), pin: f.pin, bad: !!rating && rating.score < -10 });
    of.set(f.id, { chat: f.id, supplier: sup?.id });
    if (sup) counted.add(sup.id);
  }
  for (const s of sups) {
    const jobs = buys(useOf(use, s.id));
    if (counted.has(s.id) || !jobs) continue;
    const key = chatIdOf(s.phone) || `s:${s.id}`;
    list.push({ key, score: relevance(undefined, jobs) });
    of.set(key, { chat: chatIdOf(s.phone) || undefined, supplier: s.id });
  }
  const top: TopSuppliers = { chats: new Map(), suppliers: new Map() };
  pickTop(list).forEach((key, i) => {
    const x = of.get(key);
    if (x?.chat) top.chats.set(x.chat, i);
    if (x?.supplier) top.suppliers.set(x.supplier, i);
  });
  return top;
}

/** What the main suppliers are weighed from, each table read once. */
async function readTop(read: ReadTable) {
  const [facts, suppliers, customers, lines, returns] = await Promise.all([read(db.chatFacts), read(db.suppliers), read(db.customers), boughtLines(undefined, read), read(db.supplierReturns)]);
  const [people, roles] = await Promise.all([loadPeople({ suppliers, customers }), loadChatRoles({ facts, customers })]);
  return { facts, suppliers: suppliers.filter((s) => !s.archivedAt), use: supplierUse(lines, returns), people, roles };
}

/** The tables the main suppliers are read from (`useCalmQuery`). */
export const TOP_TABLES = ['chatFacts', 'suppliers', 'items', 'supplierReturns', 'settings', 'customers', 'employees', 'papers'];

/** The main suppliers of the base in their order, kept until something they are weighed by changes (outside a live query). */
export const topSuppliers = () => keptRead('topSuppliers', [...TOP_TABLES, 'orders', 'vehicles', 'drivers'], async () => (await loadTop(undefined, wholeTable)).suppliers);

/** Every supplier in the base with what was bought from it — the main ones first (v0.91.6), then most used and best rated. */
export async function suppliersRanked(from: ReadTable = anew): Promise<{ list: Supplier[]; use: Map<string, SupplierUse>; know: Map<string, SupplierKnow>; top: TopSuppliers }> {
  const read = await readTop(from);
  const { facts, suppliers: all, use } = read;
  const now = nowIso();
  const know = supplierKnow(all, facts, now);
  const top = await loadTop(read);
  return { list: rankSuppliers(all, use, now, know, top.suppliers), use, know, top };
}

/** The tables the suppliers for a job are read from (`useCalmQuery`). */
export const JOB_SUPPLIER_TABLES = [...TOP_TABLES, 'orders', 'vehicles', 'drivers', 'expenses'];

/**
 * The suppliers for a job (its parts sellers; its contractors when it has work done outside), best fit first. v1.118 (№137): `draft` —
 * for the parts of the manager's draft, and only them (asked from its own tab); not said — the job's, never the draft's.
 */
export async function suppliersForJob(orderId: string, lang: Lang, read: ReadTable = anew, draft = false): Promise<{ parts: Ranked[]; contractors: Ranked[]; off: Supplier[]; partLines: OrderItem[]; vehicle?: Vehicle; notFor: Ranked[]; /** v1.166 (№7): how often each shop is ordered from. */ ordered: Map<string, Ordered> } | null> {
  // (each table once — v1.108)
  const [jobs, suppliers, customers, returns, facts] = await Promise.all([readJobs(read), read(db.suppliers), read(db.customers), read(db.supplierReturns), read(db.chatFacts)]);
  const order = jobs.orders.find((o) => o.id === orderId);
  if (!order) return null;
  const [lines, people, roles] = await Promise.all([boughtLines(jobs, read), loadPeople({ suppliers, customers }), loadChatRoles({ facts, customers })]);
  const vehicle = jobs.vehicles.find((v) => v.id === order.vehicleId);
  const items = jobs.items.filter((i) => i.orderId === orderId);
  const all = suppliers.filter((s) => !s.archivedAt);
  const use = supplierUse(lines, returns);
  const now = nowIso();
  // What the chats taught (v0.91): the base's suppliers by their numbers, and those only in WhatsApp.
  const fromChats = await chatSuppliers({ facts, people, roles });
  const know = supplierKnow(all, facts, now);
  for (const x of fromChats) {
    const k = knowOf(x.fact, now);
    if (k) know.set(x.supplier.id, k);
  }
  const onJob = new Set(items.flatMap((i) => [i.supplierId, i.outsource?.supplierId, ...(i.offers ?? []).map((o) => o.supplierId)]).filter((x): x is string => !!x));
  // In the job's order (v0.59: the list sent and the diagrams' sheets are numbered alike).
  // (Not the manager's draft — v1.108; asked from the draft's own tab — only its parts.)
  const partLines = (draft ? draftLines(order, items) : notDraft(order, items)).filter((i) => i.kind === 'part' && !i.customerSupplied && i.approvalState !== 'declined').sort(byPosition);
  const handed = items.filter((i) => !!i.outsource);
  const named = (i: OrderItem) => ({ name: lineName(itemTitle(i, lang), i.kind), title: titleOf(i), ...(i.partNumber?.trim() ? { pn: i.partNumber.trim() } : {}) });
  // What this job's own lines say is not history of it.
  const history = lines.filter((l) => l.orderId !== orderId);
  const chatOf = new Map(fromChats.map((x) => [x.supplier.id, x.chat]));
  const withChats = [...all, ...fromChats.map((x) => x.supplier)];
  // The main suppliers first (v0.91.6) — those only in WhatsApp by their chat.
  const tops = await loadTop({ facts, suppliers: all, use, people, roles });
  const topOf = new Map(tops.suppliers);
  for (const [id, chat] of chatOf) if (tops.chats.has(chat)) topOf.set(id, tops.chats.get(chat)!);
  const sellers = withChats.filter((s) => !s.service);
  const doers = withChats.filter((s) => !!s.service);
  const marked = (list: Ranked[]) => list.map((r) => (chatOf.has(r.supplier.id) ? { ...r, chat: chatOf.get(r.supplier.id) } : r));
  // v1.19.9: who said «нет в наличии» lately about one of these parts for this car — low, not picked by the sheet
  const no = await recentNoes(vehicle, partLines.map((i) => itemTitle(i, 'en')), now, jobs);
  // v1.98 (note #86): those whose cards say they are not for this car's make — not offered; found by name in the sheet, the reason said
  const sold = splitForMake(marked(withSaidNo(rankForJob(sellers, use, history, { make: vehicle?.make, model: vehicle?.model, parts: partLines.map(named), onJob }, now, know, topOf), no)), vehicle?.make);
  return {
    parts: sold.fit,
    notFor: sold.notFor,
    contractors: handed.length ? splitForMake(marked(rankForJob(doers, use, history, { make: vehicle?.make, model: vehicle?.model, parts: handed.map(named), onJob }, now, know, topOf)), vehicle?.make).fit : [],
    // Taken off the list by the manager (v0.71): folded under it, to bring back.
    off: all.filter((s) => s.mark === 'off').sort((a, b) => a.name.localeCompare(b.name)),
    partLines,
    vehicle,
    ordered: timesOrdered(await shopOrders(jobs, read), Date.parse(now)),
  };
}

/**
 * v1.19.9: the suppliers' «нет» about these parts for this car within the days set (`ask.noDays`): the requests of the jobs made
 * in the last two months (a request is a job's, the job is older than it), this one's own included — its earlier request.
 */
async function recentNoes(vehicle: Vehicle | undefined, parts: string[], now: string, all: Jobs): Promise<Map<string, { part: string; at: string }>> {
  const days = waAutoOf((await getSettings()).waAuto).ask.noDays;
  if (!days || !vehicle?.make || !parts.length) return new Map();
  const since = new Date(Date.parse(now) - (days + 60) * 86_400_000).toISOString();
  const jobs = all.orders.filter((o) => o.createdAt > since && !!o.asks?.length).sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  if (!jobs.length) return new Map();
  const car = new Map(all.vehicles.map((v) => [v.id, v]));
  const byJob = new Map<string, OrderItem[]>(jobs.map((o) => [o.id, []]));
  for (const i of all.items) byJob.get(i.orderId)?.push(i);
  const noes = noesOf(jobs.map((o) => ({ order: o, items: byJob.get(o.id) ?? [], vehicle: car.get(o.vehicleId) })));
  return saidNoFor(noes, { make: vehicle.make, model: vehicle.model, parts }, now, days);
}

/** The manager's mark on a supplier (v0.71: good, silent, off — or none). Returns the one it had (for «Отменить»). */
export async function setSupplierMark(supplierId: string, mark: Supplier['mark']): Promise<Supplier['mark']> {
  const s = await db.suppliers.get(supplierId);
  if (!s) throw new AppError('err.notFound');
  await db.suppliers.update(supplierId, { mark });
  return s.mark;
}
