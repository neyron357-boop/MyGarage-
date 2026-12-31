import { liveLines } from './flow';
import { itemCostPaid } from './items';
import type { LineFigures } from './lineFigures';
import { roundFils } from './money';
import { inLitres, lineGrade, litresFor, needsOf, planLine, roundQty, type PlannedUse, type ShelfCar, type ShelfPast } from './shelf';
import type { OrderItem, ShelfRole, StockPart } from './types';

/*
 * What the garage's own work takes (v1.150, the owner chose «Тот же лист, другой порядок»: «своё масло считается в расход строки. Видно, сколько
 * останется на самом деле, ещё до сметы»): the oil of an oil change, its filter — off the shelf at the shelf's price, or «на полке нет, купить»
 * at the price typed in the line's card (`OrderItem.ownCost`), the last one typed for the same oil until then.
 * Only the card counts it: a job's profit takes the oil from the shelf at its invoice (`shelfCost`) or from the receipt it was bought on — the
 * same oil from here as well would be paid for twice.
 */

/** Where it comes from: the shelf — enough of it, or less than it takes; asked (`pick`: on the shelf, which one is not sure); bought already, on a receipt of the job; not kept — to buy; the manager said not off the shelf (`off`). */
export type MaterialState = 'shelf' | 'short' | 'pick' | 'receipt' | 'none' | 'off';

export interface LineMaterial {
  role: ShelfRole;
  state: MaterialState;
  /** The grade the line says («ATF WS», «5W-30»). */
  grade?: string;
  product?: StockPart;
  /** Of the product, on the shelf now. */
  left?: number;
  /** Litres or pieces; none — nobody said how many. */
  qty?: number;
  /** The litres are the card's to type: neither the line's words nor the shelf's choice by hand say them. */
  qtyOpen?: true;
  /** …and they were typed there (not this car's or model's last). */
  qtyTyped?: true;
  /** One litre or piece, without VAT; none — not known. */
  costFils?: number;
  /** The shelf's own price — the product's, changed there; else typed here (`typed`), or the last typed for the same (`last`). */
  costFrom?: 'shelf' | 'typed' | 'last';
  /** The shelf's plan for it, when the shelf has its role (a tap opens it). */
  use?: PlannedUse;
}

/** What the shelf and the job say, read once (services/shelf.ts `shelfKit`). */
export interface MaterialsFrom {
  lines: OrderItem[];
  car: ShelfCar;
  products: StockPart[];
  past: ShelfPast[];
  left: ReadonlyMap<string, number>;
  bought?: ReadonlySet<ShelfRole>;
}

const key = (role: ShelfRole, grade?: string) => `${role}|${grade ?? ''}`;

/** The last price typed for each thing (its role and grade), the newest lines first. */
export function lastOwnCosts(items: Pick<OrderItem, 'titleEn' | 'titleRu' | 'detail' | 'ownCost'>[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const i of items)
    for (const c of i.ownCost ?? []) {
      // (A filter fits its car, not another: only a fluid of a known grade costs the same again.)
      const grade = inLitres(c.role) ? lineGrade(c.role, i) : undefined;
      if (grade && c.costFils && !out.has(key(c.role, grade))) out.set(key(c.role, grade), c.costFils);
    }
  return out;
}

/** The line as the garage's own work: nobody paid for it, whatever its card said before. */
const asOwn = (i: OrderItem): OrderItem => ({ ...i, outsource: undefined, costPriceFils: undefined });

/** What the line takes when the garage does it itself. No shelf read yet (`from` without products) — what its words alone say. */
export function lineMaterials(line: OrderItem, from: MaterialsFrom, last?: ReadonlyMap<string, number>): LineMaterial[] {
  if (line.kind !== 'labor') return [];
  const own = asOwn(line);
  const live = [own, ...liveLines(from.lines).filter((i) => i.id !== line.id)];
  const plan = planLine(own, live, from.car, from.products, from.past, from.bought);
  const needs = needsOf(own, live);
  // (Picked by hand for a role its words no longer say — it goes with the line all the same.)
  const roles = [...needs.map((n) => n.role), ...plan.filter((u) => u.id && !needs.some((n) => n.role === u.role)).map((u) => u.role)];
  return roles.map((role): LineMaterial => {
    const use = plan.find((u) => u.role === role);
    const typed = line.ownCost?.find((c) => c.role === role);
    const grade = inLitres(role) ? lineGrade(role, line) : undefined;
    const product = use?.id ? from.products.find((p) => p.id === use.id) : undefined;
    // The litres: chosen for the shelf by hand (or gone off it), the line's words, typed in its card, this car's or model's last. One can is a guess — asked.
    const chosen = use?.id && (use.out || use.from === 'hand') ? use.qty : undefined;
    const words = needsOf({ ...own, ownCost: undefined }, live).find((n) => n.role === role)?.qty;
    const said = chosen ?? words ?? typed?.qty ?? (inLitres(role) ? litresFor(role, from.car, from.past)?.qty : undefined);
    const open = inLitres(role) && chosen === undefined && words === undefined;
    const left = product ? (from.left.get(product.id) ?? 0) : undefined;
    const lastFils = last?.get(key(role, grade));
    const cost: Pick<LineMaterial, 'costFils' | 'costFrom'> =
      product && (use?.costFils ?? product.costFils)
        ? { costFils: use?.costFils ?? product.costFils, costFrom: 'shelf' }
        : typed?.costFils === 0
          ? {} // emptied by hand: the last one does not come back under the finger
          : typed?.costFils
            ? { costFils: typed.costFils, costFrom: 'typed' }
            : lastFils
              ? { costFils: lastFils, costFrom: 'last' }
              : {};
    const enough = !!use?.out || (!!left && left >= (said ?? 0));
    const state: MaterialState = product ? (enough ? 'shelf' : 'short') : use?.off ? 'off' : from.bought?.has(role) ? 'receipt' : use ? 'pick' : 'none';
    return {
      role,
      state,
      ...(grade ? { grade } : {}),
      ...(product ? { product, left } : {}),
      ...(said ? { qty: roundQty(said) } : {}),
      ...(open ? { qtyOpen: true as const, ...(typed?.qty !== undefined ? { qtyTyped: true as const } : {}) } : {}),
      ...cost,
      ...(use ? { use } : {}),
    };
  });
}

/** What they cost together, with VAT as the shelf's uses are counted (`shelfCost`); `whole` — every one of them has its litres and its price. */
export function materialsCost(list: LineMaterial[], vatRateBp: number): { gross: number; vat: number; net: number; whole: boolean } | undefined {
  const known = list.filter((m) => m.qty && m.costFils);
  if (!known.length) return undefined;
  const gross = known.reduce((s, m) => s + itemCostPaid({ kind: 'part', qty: m.qty!, costPriceFils: m.costFils, vatRateBp }), 0);
  const net = known.reduce((s, m) => s + roundFils(m.costFils! * m.qty!), 0);
  return { gross, vat: gross - net, net, whole: known.length === list.length };
}

/** The line's figures with what its own work takes: the cost, and what stays of the customer's price. */
export function withMaterials(f: LineFigures, cost: ReturnType<typeof materialsCost>): LineFigures {
  if (!cost) return { client: f.client };
  const { whole: _w, ...sum } = cost;
  const left = f.client ? f.client.gross - cost.gross : 0;
  return { client: f.client, cost: sum, ...(f.client ? { profit: { fils: left, pct: f.client.gross > 0 ? Math.round((left / f.client.gross) * 100) : undefined } } : {}) };
}

/** What the card keeps on the line: only what is not the shelf's to say — the litres typed, the price as shown. */
export function ownCostOf(list: LineMaterial[]): OrderItem['ownCost'] {
  const out = list
    .map((m) => ({ role: m.role, ...(m.qtyTyped && m.qty ? { qty: m.qty } : {}), ...(m.costFils && m.costFrom !== 'shelf' ? { costFils: m.costFils } : {}) }))
    .filter((c) => c.qty || c.costFils);
  return out.length ? out : undefined;
}
