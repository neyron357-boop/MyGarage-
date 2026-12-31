import { db, uid, whereAnyOf } from '../db/db';
import { canonicalMake, canonicalModel } from '../domain/carCatalog';
import { nowIso } from '../domain/dates';
import { lineName } from '../domain/items';
import { cleanPn } from '../domain/partNumbers';
import {
  gradeOf,
  inLitres,
  isShelf,
  packOf,
  planJob,
  roundQty,
  shelfLeft,
  shelfPace,
  usesAtInvoice,
  usesOf,
  type PlannedUse,
  type ShelfPace,
  type ShelfPast,
} from '../domain/shelf';
import type { MaterialsFrom } from '../domain/lineMaterials';
import { productOf, seenAmount, type ShelfSeen } from '../domain/shelfRead';
import type { OrderItem, ShelfRole, ShelfUse, StockMove, StockPart } from '../domain/types';
import { AppError } from './errors';
import { boughtForJob } from './jobReceipts';
import { keptRead, wholeTable } from './tableCache';

/*
 * The standing stock at work (v1.79, domain/shelf.ts): the only writer of a line's `shelf` and of `stockMoves`, and of the products
 * of the standing stock (`StockPart.role`). A job's line plans its oil and filter by itself (nothing written — read when looked at);
 * the manager's choice is kept on the line (`setLineShelf`, with «Отменить»); at «Готово» the invoice takes them off the shelf
 * (`outShelf`, from `quickInvoice` only — a document carried over from before the app takes nothing). The shelf is counted
 * (`countShelf`), filled (`restockShelf`) — each a move of its own, with «Отменить».
 */

/** The products of the standing stock (not gone). */
export async function shelfProducts(): Promise<StockPart[]> {
  return (await wholeTable(db.stock)).filter((p) => isShelf(p) && !p.goneAt);
}

const byId = <T extends { id: string }>(list: T[]) => [...new Map(list.map((x) => [x.id, x])).values()];

/** The lines that ever used these products (each once — a line of two uses is found twice by the index). */
async function usingLines(ids: string[]): Promise<OrderItem[]> {
  return ids.length ? byId(await whereAnyOf(db.items, 'shelfIds', ids)) : [];
}

/**
 * The history the app learns from: every use that went off the shelf, with its car and the line's words. Kept until a line, a
 * job, a car or the shelf changes.
 */
export function shelfPast(): Promise<ShelfPast[]> {
  return keptRead(`${db.name}/shelfPast`, ['items', 'orders', 'vehicles', 'stock'], async () => {
    const products = await shelfProducts();
    const lines = await usingLines(products.map((p) => p.id));
    if (!lines.length) return [];
    const orders = new Map((await db.orders.bulkGet([...new Set(lines.map((i) => i.orderId))])).filter((o) => !!o).map((o) => [o!.id, o!]));
    const vehicles = new Map((await db.vehicles.bulkGet([...new Set([...orders.values()].map((o) => o.vehicleId))])).filter((v) => !!v).map((v) => [v!.id, v!]));
    const out: ShelfPast[] = [];
    for (const i of lines) {
      if (i.approvalState === 'declined' || i.approvalState === 'cancelled') continue;
      const o = orders.get(i.orderId);
      const v = o ? vehicles.get(o.vehicleId) : undefined;
      for (const u of i.shelf ?? [])
        if (u.id && u.out)
          out.push({
            role: u.role,
            id: u.id,
            qty: u.qty,
            at: u.out,
            ...(v ? { vehicleId: v.id } : {}),
            ...(v?.make ? { make: v.make } : {}),
            ...(v?.model ? { model: v.model } : {}),
            // (its description too: the oil's grade stands there — v1.150)
            words: [i.titleEn, i.titleRu, i.detail].filter(Boolean).join(' / '),
          });
    }
    return out;
  });
}

/** Each product's litres or pieces left now. */
export async function shelfLefts(products: StockPart[]): Promise<Map<string, number>> {
  const [lines, moves] = await Promise.all([usingLines(products.map((p) => p.id)), wholeTable(db.stockMoves)]);
  return new Map(products.map((p) => [p.id, shelfLeft(p, lines, moves)]));
}

/** What a job's lines use off the shelf: the plan, the products it names, what is left of each. */
export interface JobShelf {
  plan: PlannedUse[];
  products: Map<string, StockPart>;
  /** All the products of each role (to pick another), the most left first. */
  byRole: Map<ShelfRole, StockPart[]>;
  left: Map<string, number>;
}

/** All that says what a job's lines take: the shelf, its history, what the job's receipts bought — read once, planned from as the lines change (v1.150: a line's card plans as it is typed). */
export interface ShelfKit extends MaterialsFrom {
  left: Map<string, number>;
}

export async function shelfKit(orderId: string): Promise<ShelfKit | undefined> {
  const products = await shelfProducts();
  const order = await db.orders.get(orderId);
  if (!order || order.stage === 'cancelled') return undefined;
  const [items, vehicle, past, left, bought] = await Promise.all([
    db.items.where('orderId').equals(orderId).toArray(),
    db.vehicles.get(order.vehicleId),
    shelfPast(),
    shelfLefts(products),
    boughtForJob(order),
  ]);
  return {
    lines: items.sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
    car: { vehicleId: order.vehicleId, ...(vehicle?.make ? { make: vehicle.make } : {}), ...(vehicle?.model ? { model: vehicle.model } : {}) },
    products,
    past,
    left,
    bought,
  };
}

/** A plan with the products to show and to pick from. */
export function shelfWith(plan: PlannedUse[], { products, left }: Pick<ShelfKit, 'products' | 'left'>): JobShelf {
  const byRole = new Map<ShelfRole, StockPart[]>();
  for (const p of products) byRole.set(p.role!, [...(byRole.get(p.role!) ?? []), p]);
  for (const list of byRole.values()) list.sort((a, b) => (left.get(b.id) ?? 0) - (left.get(a.id) ?? 0) || a.name.localeCompare(b.name));
  return { plan, products: new Map(products.map((p) => [p.id, p])), byRole, left };
}

/** A job's plan of the shelf (nothing when the garage keeps no standing stock, or its lines use none). */
export async function shelfForJob(orderId: string): Promise<JobShelf | undefined> {
  if (!(await shelfProducts()).length) return undefined;
  const kit = await shelfKit(orderId);
  const plan = kit ? planJob(kit.lines, kit.car, kit.products, kit.past, kit.bought) : [];
  return kit && plan.length ? shelfWith(plan, kit) : undefined;
}

const idsOf = (uses: ShelfUse[]) => [...new Set(uses.flatMap((u) => (u.id ? [u.id] : [])))];

/** A line's uses written (and its index). */
async function putUses(itemId: string, uses: ShelfUse[] | undefined): Promise<void> {
  await db.items.update(itemId, uses?.length ? { shelf: uses, shelfIds: idsOf(uses) } : { shelf: undefined, shelfIds: undefined });
}

/** Its cost, kept with the use as it goes (v1.140). */
const costNow = (p: StockPart | undefined) => (p?.costFils ? { costFils: p.costFils } : {});

/** The manager's choice for a role of a line: a product and how much, «не с полки» (`'off'`), or back to the app's own (`null`). */
export type ShelfChoice = { id: string; qty: number } | 'off' | null;

/** A role of a line set by hand; what the line had — for «Отменить» (`putLineShelf`). Taken already (its invoice went) — stays taken, the new product instead. */
export async function setLineShelf(itemId: string, role: ShelfRole, choice: ShelfChoice): Promise<ShelfUse[] | undefined> {
  const item = await db.items.get(itemId);
  if (!item) throw new AppError('err.notFound');
  const before = item.shelf;
  const was = item.shelf?.find((u) => u.role === role);
  const rest = (item.shelf ?? []).filter((u) => u.role !== role);
  if (choice && choice !== 'off' && !(choice.qty > 0)) throw new AppError('shelf.noQty');
  const next: ShelfUse[] =
    choice === null
      ? rest
      : [...rest, choice === 'off' ? { role, qty: 0, by: 'hand' } : { role, id: choice.id, qty: roundQty(choice.qty), by: 'hand', ...(was?.out ? { out: was.out, ...(was.id === choice.id ? (was.costFils !== undefined ? { costFils: was.costFils } : {}) : costNow(await db.stock.get(choice.id))) } : {}) }];
  await putUses(itemId, next);
  return before;
}

/** «Отменить» after `setLineShelf`: the line's uses as they were. */
export async function putLineShelf(itemId: string, uses: ShelfUse[] | undefined): Promise<void> {
  if (!(await db.items.get(itemId))) return;
  await putUses(itemId, uses);
}

/**
 * The invoice went out at «Готово» (services/money.ts `quickInvoice` with `shelf`): each line's planned use with a product is off
 * the shelf now (`at` — the invoice's moment); a role nothing was picked for takes nothing. Once: a use taken stays as it was.
 */
export async function outShelf(orderId: string, at: string): Promise<number> {
  const js = await shelfForJob(orderId);
  if (!js) return 0;
  const lines = new Set(js.plan.map((u) => u.lineId));
  let n = 0;
  await db.transaction('rw', db.items, async () => {
    for (const lineId of lines) {
      // (Taken before — an invoice opened for changes, issued again: at the price it went at then.)
      const taken = (role: ShelfRole) => js.plan.some((p) => p.lineId === lineId && p.role === role && !!p.out);
      const uses = usesAtInvoice(js.plan, lineId, at).map((u) => (u.id && !taken(u.role) ? { ...u, ...costNow(js.products.get(u.id)) } : u));
      if (!uses.length) continue;
      n += uses.filter((u) => u.out === at).length;
      await putUses(lineId, uses);
    }
  });
  return n;
}

/* ---------- products, counts and arrivals ---------- */

export interface ShelfInput {
  name: string;
  role: ShelfRole;
  brand?: string;
  grade?: string;
  packL?: number;
  partNumber?: string;
  make?: string;
  model?: string;
  /** One litre's (oils) or piece's cost, without VAT. */
  costFils?: number;
  minQty?: number;
  place?: string;
  supplierId?: string;
}

const tidy = (s?: string) => s?.trim() || undefined;

function shelfFields(input: ShelfInput): Omit<StockPart, 'id' | 'createdAt' | 'qty'> {
  const name = lineName(input.name.trim().replace(/\s+/g, ' '));
  if (!name) throw new AppError('stock.noName');
  const litres = inLitres(input.role);
  const make = tidy(input.make) ? canonicalMake(input.make!.trim()) : undefined;
  const grade = litres ? gradeOf(input.grade) ?? gradeOf(name) : undefined;
  const packL = litres ? (input.packL && input.packL > 0 ? roundQty(input.packL) : packOf(name)) : undefined;
  return {
    name,
    role: input.role,
    ...(tidy(input.brand) ? { brand: lineName(input.brand!.trim()) } : {}),
    ...(grade ? { grade } : {}),
    ...(packL ? { packL } : {}),
    ...(cleanPn(input.partNumber) ? { partNumber: cleanPn(input.partNumber) } : {}),
    ...(make ? { make } : {}),
    ...(make && tidy(input.model) ? { model: canonicalModel(make, input.model!.trim()) } : {}),
    ...(input.costFils !== undefined && input.costFils >= 0 ? { costFils: input.costFils } : {}),
    ...(input.minQty !== undefined && input.minQty >= 0 ? { minQty: roundQty(input.minQty) } : {}),
    ...(tidy(input.place) ? { place: tidy(input.place) } : {}),
    ...(input.supplierId ? { supplierId: input.supplierId } : {}),
  };
}

/** A product of the standing stock — none on the shelf yet (a count or an arrival says how many). */
export async function addShelfProduct(input: ShelfInput): Promise<StockPart> {
  const p: StockPart = { id: uid(), qty: 0, ...shelfFields(input), createdAt: nowIso() };
  await db.stock.add(p);
  return p;
}

/** A product changed (not its amount — a count or an arrival); what it was — for «Отменить» (`putShelfProduct`). */
export async function updateShelfProduct(id: string, input: ShelfInput): Promise<StockPart> {
  const before = await db.stock.get(id);
  if (!before || !isShelf(before)) throw new AppError('err.notFound');
  await db.stock.put({ id, createdAt: before.createdAt, qty: before.qty, ...(before.goneAt ? { goneAt: before.goneAt } : {}), ...shelfFields(input), updatedAt: nowIso() });
  return before;
}

export async function putShelfProduct(p: StockPart): Promise<void> {
  await db.stock.put({ ...p, updatedAt: nowIso() });
}

/** What a product's amount is now and what changed it — for a count against it. */
async function leftOf(id: string): Promise<{ part: StockPart; left: number }> {
  const part = await db.stock.get(id);
  if (!part || !isShelf(part)) throw new AppError('err.notFound');
  const [lines, moves] = await Promise.all([usingLines([id]), db.stockMoves.where('stockId').equals(id).toArray()]);
  return { part, left: shelfLeft(part, lines, moves) };
}

/** The stocktaking: what is on the shelf now (litres or pieces) — the difference to what the app said, as a move; `place` — where. */
export async function countShelf(stockId: string, counted: number, { place }: { place?: string } = {}): Promise<StockMove> {
  if (!(counted >= 0)) throw new AppError('shelf.noQty');
  const { part, left } = await leftOf(stockId);
  const at = nowIso();
  const move: StockMove = { id: uid(), stockId, qty: roundQty(counted - left), why: 'count', counted: roundQty(counted), at, createdAt: at };
  await db.transaction('rw', db.stockMoves, db.stock, async () => {
    await db.stockMoves.add(move);
    if (tidy(place) && part.place !== tidy(place)) await db.stock.update(stockId, { place: tidy(place), updatedAt: at });
  });
  return move;
}

/** An arrival: litres or pieces onto the shelf; `key` — what it came off (the same line twice is one arrival: the first is given back). */
export async function restockShelf(
  stockId: string,
  qty: number,
  { key, expenseId, costFils }: { key?: string; expenseId?: string; costFils?: number } = {},
): Promise<StockMove> {
  if (!(qty > 0)) throw new AppError('shelf.noQty');
  if (key) {
    const was = await db.stockMoves.where('key').equals(key).first();
    if (was) return was;
  }
  const part = await db.stock.get(stockId);
  if (!part || !isShelf(part)) throw new AppError('err.notFound');
  const at = nowIso();
  const move: StockMove = {
    id: uid(),
    stockId,
    qty: roundQty(qty),
    why: 'in',
    ...(key ? { key } : {}),
    ...(expenseId ? { expenseId } : {}),
    ...(costFils !== undefined && costFils >= 0 ? { costFils } : {}),
    at,
    createdAt: at,
  };
  await db.transaction('rw', db.stockMoves, db.stock, async () => {
    await db.stockMoves.add(move);
    // the newest cost is the product's
    if (costFils !== undefined && costFils >= 0 && part.costFils !== costFils) await db.stock.update(stockId, { costFils, updatedAt: at });
  });
  return move;
}

/** «Отменить» after a count or an arrival: its moves gone (a product made by it — gone too, `made`). */
export async function undoShelfMoves(ids: string[], made: string[] = []): Promise<void> {
  await db.transaction('rw', db.stockMoves, db.stock, async () => {
    await db.stockMoves.bulkDelete(ids);
    for (const id of made) await db.stock.update(id, { goneAt: nowIso(), updatedAt: nowIso() });
  });
}

/** The product a seen thing is, or a new one made of it (`made`). */
async function productFor(seen: ShelfSeen, products: StockPart[], place?: string): Promise<{ part: StockPart; made: boolean }> {
  const found = productOf(seen, products);
  if (found) return { part: found, made: false };
  const part = await addShelfProduct({
    name: seen.name,
    role: seen.role,
    brand: seen.brand,
    grade: seen.grade,
    packL: seen.packL,
    partNumber: seen.partNumber,
    place,
    ...(seen.costFils !== undefined ? { costFils: inLitres(seen.role) && seen.packL ? Math.round(seen.costFils / seen.packL) : seen.costFils } : {}),
  });
  products.push(part);
  return { part, made: true };
}

/** What a stocktaking or an arrival wrote — for «Отменить». */
export interface ShelfDone {
  moves: string[];
  made: string[];
}

/**
 * One shelf of the stocktaking: each thing counted on it — its product (found, or made of what was read), its amount added to
 * what the same stocktaking counted of it on the shelves before (`before` — the session's own: a product on two shelves is
 * counted once, whole), the count written. Returns what was written and the session's amounts after it.
 */
export async function countShelfRow(
  rows: { seen: ShelfSeen; id?: string; packL?: number }[],
  before: Record<string, number>,
  place?: string,
): Promise<ShelfDone & { counted: Record<string, number> }> {
  const products = await shelfProducts();
  const counted = { ...before };
  const done: ShelfDone = { moves: [], made: [] };
  for (const r of rows) {
    const { part, made } = r.id ? { part: products.find((p) => p.id === r.id)!, made: false } : await productFor(r.seen, products, place);
    if (!part) continue;
    if (made) done.made.push(part.id);
    const amount = seenAmount(r.seen, r.packL ?? part.packL ?? r.seen.packL);
    counted[part.id] = roundQty((counted[part.id] ?? 0) + amount);
    const m = await countShelf(part.id, counted[part.id], { place });
    done.moves.push(m.id);
  }
  return { ...done, counted };
}

/** Things that came (a supplier's paper, a receipt, a photo of the boxes): each onto its product's shelf, made when new. */
export async function restockSeen(rows: { seen: ShelfSeen; id?: string; packL?: number; key?: string }[], { expenseId }: { expenseId?: string } = {}): Promise<ShelfDone> {
  const products = await shelfProducts();
  const done: ShelfDone = { moves: [], made: [] };
  for (const r of rows) {
    const { part, made } = r.id ? { part: products.find((p) => p.id === r.id)!, made: false } : await productFor(r.seen, products);
    if (!part) continue;
    const packL = r.packL ?? part.packL ?? r.seen.packL;
    if (inLitres(part.role) && !part.packL && packL) await db.stock.update(part.id, { packL, updatedAt: nowIso() });
    const qty = seenAmount(r.seen, packL ?? 4);
    if (!(qty > 0)) continue;
    if (made) done.made.push(part.id);
    const cost = r.seen.costFils !== undefined ? (inLitres(part.role) && packL ? Math.round(r.seen.costFils / packL) : r.seen.costFils) : undefined;
    const m = await restockShelf(part.id, qty, { ...(r.key ? { key: r.key } : {}), ...(expenseId ? { expenseId } : {}), ...(cost !== undefined ? { costFils: cost } : {}) });
    done.moves.push(m.id);
  }
  return done;
}

/** Which of these keys are on the shelf already (a paper's line put once). */
export async function keysOnShelf(keys: string[]): Promise<Set<string>> {
  if (!keys.length) return new Set();
  return new Set((await db.stockMoves.where('key').anyOf(keys).toArray()).map((m) => m.key!));
}

/* ---------- the shelf as the screen shows it ---------- */

export interface ShelfRow {
  part: StockPart;
  left: number;
  pace: ShelfPace;
  /** The last count (the stocktaking). */
  counted?: { at: string; qty: number };
  /** The last arrival. */
  arrived?: { at: string; qty: number };
}

/** The standing stock: each product with what is left, how fast it goes, whether it runs low — the low first, then by role and name. */
export async function loadShelf(now = nowIso()): Promise<ShelfRow[]> {
  const products = (await db.stock.toArray()).filter((p) => isShelf(p) && !p.goneAt);
  if (!products.length) return [];
  const [lines, moves] = await Promise.all([usingLines(products.map((p) => p.id)), db.stockMoves.toArray()]);
  const uses = usesOf(lines);
  const rows = products.map((part): ShelfRow => {
    const left = shelfLeft(part, lines, moves);
    const mine = moves.filter((m) => m.stockId === part.id).sort((a, b) => b.at.localeCompare(a.at));
    const c = mine.find((m) => m.why === 'count');
    const a = mine.find((m) => m.why === 'in');
    return {
      part,
      left,
      pace: shelfPace(part, left, uses.get(part.id) ?? [], now),
      ...(c ? { counted: { at: c.at, qty: c.counted ?? 0 } } : {}),
      ...(a ? { arrived: { at: a.at, qty: a.qty } } : {}),
    };
  });
  const order = (r: ShelfRow) => (r.pace.low ? 0 : 1);
  const ROLE_ORDER = ['engineOil', 'gearOil', 'coolant', 'brakeFluid', 'oilFilter', 'airFilter', 'cabinFilter', 'fuelFilter'];
  return rows.sort((a, b) => order(a) - order(b) || ROLE_ORDER.indexOf(a.part.role!) - ROLE_ORDER.indexOf(b.part.role!) || a.part.name.localeCompare(b.part.name));
}

/** One product's history for its sheet: the counts, the arrivals and the jobs that took it, newest first (up to 30). */
export async function shelfHistory(stockId: string): Promise<{ at: string; qty: number; why: 'count' | 'in' | 'job'; counted?: number; orderId?: string; number?: number; line?: string }[]> {
  const [moves, lines] = await Promise.all([db.stockMoves.where('stockId').equals(stockId).toArray(), usingLines([stockId])]);
  const orders = new Map((await db.orders.bulkGet([...new Set(lines.map((i) => i.orderId))])).filter((o) => !!o).map((o) => [o!.id, o!]));
  const out = [
    ...moves.map((m) => ({ at: m.at, qty: m.qty, why: m.why, ...(m.counted !== undefined ? { counted: m.counted } : {}) })),
    ...lines.flatMap((i) =>
      i.approvalState === 'declined' || i.approvalState === 'cancelled'
        ? []
        : (i.shelf ?? [])
            .filter((u) => u.id === stockId && u.out)
            .map((u) => ({ at: u.out!, qty: -u.qty, why: 'job' as const, orderId: i.orderId, number: orders.get(i.orderId)?.number, line: i.titleEn ?? i.titleRu })),
    ),
  ];
  return out.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30);
}
