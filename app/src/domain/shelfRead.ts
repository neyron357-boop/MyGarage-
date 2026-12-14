import { lineName } from './items';
import { pnKey, pnKeys, samePn } from './partNumbers';
import { gradeOf, inLitres, packOf, roleOf, roundQty, SHELF_ROLES } from './shelf';
import type { PaperItem, PaperLine, ShelfRole, StockPart } from './types';

/*
 * What a photo of a shelf (or of the boxes that came) holds, and which product of the standing stock each thing is (v1.78, the
 * owner: «придумай, как облегчить, автоматизировать вот эту инвентаризацию, чтобы вначале весь остаток внести в приложение» —
 * «фото полки + ИИ»; «приход — из скана инвойса или чека, фото коробок при приёмке, руками»). The garage's AI reads the photo
 * (server/src/ai.mjs `shelf`); what of it the app takes — here: only oils, fluids and filters (the owner: «масла и жидкости,
 * фильтры»), a count that is a count, a name in capitals; the same product found again by its number, else by its maker, grade,
 * can and words — another can size or grade is another product. A supplier's paper and a receipt's lines are read the same way.
 * Pure.
 */

/** The server's answer: each kind of thing on the shelf. */
export interface AiShelf {
  isShelf?: boolean;
  items?: {
    name?: string;
    brand?: string;
    role?: string;
    grade?: string;
    litres?: number;
    partNumber?: string;
    count?: number;
    openLitres?: number;
    sure?: number;
  }[];
}

/** One kind of thing seen (on a shelf, on a paper): what it is and how many. */
export interface ShelfSeen {
  name: string;
  brand?: string;
  role: ShelfRole;
  grade?: string;
  /** Litres in one can (oils, fluids). */
  packL?: number;
  partNumber?: string;
  /** Cans or boxes (oils, fluids), pieces (filters). */
  count: number;
  /** Litres in an open can beside the full ones. */
  openL?: number;
  /** The AI not sure of it (below `SEEN_SURE`): shown, its count asked. */
  unsure?: true;
  /** One can's or piece's cost without VAT, when a paper says it. */
  costFils?: number;
}

/** Below this the AI is not sure enough of a thing: it is listed, but its count is the manager's to say. */
export const SEEN_SURE = 0.6;
/** More than this of one thing on one shelf is not a count the AI read (a wall of the same box): asked. */
const MAX_COUNT = 300;

const clean = (s?: string) => (s ?? '').replace(/\s+/g, ' ').trim();
const isRole = (r?: string): r is ShelfRole => !!r && (SHELF_ROLES as readonly string[]).includes(r);

/** What the app takes of the AI's answer: the oils, fluids and filters, each named, counted, its can and grade when said. */
export function shelfRead(a?: AiShelf | null): ShelfSeen[] {
  if (!a || a.isShelf === false || !Array.isArray(a.items)) return [];
  const out: ShelfSeen[] = [];
  for (const it of a.items) {
    const name = lineName(clean(it.name));
    if (!name) continue;
    const role = isRole(it.role) ? it.role : roleOf(`${name} ${clean(it.brand)}`);
    if (!role) continue;
    const count = Math.round(Number(it.count));
    const sure = Number(it.sure);
    const brand = clean(it.brand) ? lineName(clean(it.brand)) : undefined;
    const grade = inLitres(role) ? gradeOf(it.grade) ?? gradeOf(name) : undefined;
    const litres = Number(it.litres);
    const packL = inLitres(role) ? (litres > 0 && litres <= 1000 ? roundQty(litres) : packOf(name)) : undefined;
    const number = pnKeys(it.partNumber).length && !/^\d{12,13}$/.test(pnKey(it.partNumber ?? '')) ? clean(it.partNumber) : undefined;
    const open = Number(it.openLitres);
    const unsure = !(sure >= SEEN_SURE) || !(count >= 0) || count > MAX_COUNT;
    out.push({
      name,
      role,
      count: count >= 0 && count <= MAX_COUNT ? count : 0,
      ...(brand ? { brand } : {}),
      ...(grade ? { grade } : {}),
      ...(packL ? { packL } : {}),
      ...(number ? { partNumber: number } : {}),
      ...(inLitres(role) && open > 0 && (!packL || open < packL) ? { openL: roundQty(open) } : {}),
      ...(unsure ? { unsure: true as const } : {}),
    });
  }
  return mergeSeen(out);
}

/** The same thing seen twice (two photos of one shelf, two rows of one paper): one, the counts added. */
export function mergeSeen(list: ShelfSeen[]): ShelfSeen[] {
  const out: ShelfSeen[] = [];
  for (const s of list) {
    const twin = out.find((o) => sameThing(o, s) >= 2);
    if (!twin) {
      out.push({ ...s });
      continue;
    }
    twin.count += s.count;
    if (s.openL) twin.openL = roundQty((twin.openL ?? 0) + s.openL);
    if (!s.unsure) delete twin.unsure;
    for (const k of ['brand', 'grade', 'packL', 'partNumber', 'costFils'] as const) if (twin[k] === undefined && s[k] !== undefined) Object.assign(twin, { [k]: s[k] });
  }
  return out;
}

const flat = (s?: string) => (s ?? '').toUpperCase().replace(/[^A-Z0-9А-ЯЁ]+/g, ' ').trim();
/** A thing's own words: its name without its grade, can, brand and the words every oil says. */
const COMMON = new Set(['ENGINE', 'MOTOR', 'OIL', 'FULLY', 'FULL', 'SYNTHETIC', 'SYN', 'SEMI', 'MINERAL', 'TECHNOLOGY', 'L', 'LT', 'LTR', 'LTRS', 'LITRE', 'LITER', 'LITRES', 'LITERS', 'X', 'THE', 'FOR', 'NEW', 'PCS', 'PC']);
function ownWords(name: string, ...brands: (string | undefined)[]): string[] {
  const b = new Set(brands.flatMap((x) => flat(x).split(' ')).filter(Boolean));
  return flat(name)
    .replace(/\b\d{1,2} ?W ?\d{2,3}\b/g, ' ')
    .replace(/\b\d+(?: \d+)? ?(L|LT|LTR|LTRS|LITRE|LITER|LITRES|LITERS)\b/g, ' ')
    .split(' ')
    .filter((w) => w.length > 1 && !COMMON.has(w) && !b.has(w));
}

/**
 * How sure a seen thing is a product (0 — not it, 2 — it, 3 — the same number): a number on both — the number says it; else a
 * role, maker, grade or can that differ say it is not; then its own words (most of them shared), or, when neither has words of
 * its own, its maker, grade and can.
 */
export function sameThing(
  a: Pick<ShelfSeen, 'name' | 'brand' | 'role' | 'grade' | 'packL' | 'partNumber'>,
  b: Pick<ShelfSeen, 'name' | 'brand' | 'role' | 'grade' | 'packL' | 'partNumber'> | Pick<StockPart, 'name' | 'brand' | 'role' | 'grade' | 'packL' | 'partNumber'>,
): 0 | 2 | 3 {
  if (pnKeys(a.partNumber).length && pnKeys(b.partNumber).length) return samePn(a.partNumber, b.partNumber) ? 3 : 0;
  if (a.role && b.role && a.role !== b.role) return 0;
  if (a.brand && b.brand && flat(a.brand) !== flat(b.brand)) return 0;
  const ga = a.grade ?? gradeOf(a.name);
  const gb = b.grade ?? gradeOf(b.name);
  if (ga && gb && ga !== gb) return 0;
  const pa = a.packL ?? packOf(a.name);
  const pb = b.packL ?? packOf(b.name);
  if (pa && pb && pa !== pb) return 0;
  // either one's maker is not a word of its own (a paper's «SAMPLELUBE ULTRA 5W-30» — the product «ULTRA 5W-30» by SAMPLELUBE)
  const wa = ownWords(a.name, a.brand, b.brand);
  const wb = ownWords(b.name, b.brand, a.brand);
  if (!wa.length && !wb.length) return a.brand && b.brand && (ga || !inLitres(a.role)) ? 2 : 0;
  if (!wa.length || !wb.length) return 0;
  // «PRO DS» and «PRODS» — one name, spaced two ways
  if (wa.join('') === wb.join('')) return 2;
  const sb = new Set(wb);
  const shared = wa.filter((w) => sb.has(w)).length;
  return shared / Math.max(wa.length, wb.length) >= 0.6 ? 2 : 0;
}

/** The product a seen thing is (the surest; the one with a number first), none — a new one. */
export function productOf(seen: ShelfSeen, products: StockPart[]): StockPart | undefined {
  let best: StockPart | undefined;
  let score = 0;
  for (const p of products) {
    if (!p.role || p.goneAt) continue;
    const s = sameThing(seen, p);
    if (s > score) ((best = p), (score = s));
  }
  return best;
}

/** The amount a seen thing comes to on the shelf: litres (full cans × can + the open one), pieces. */
export function seenAmount(s: Pick<ShelfSeen, 'role' | 'count' | 'packL' | 'openL'>, packL = s.packL): number {
  if (!inLitres(s.role)) return Math.max(0, Math.round(s.count));
  return roundQty(Math.max(0, s.count) * (packL ?? 0) + (s.openL ?? 0));
}

/** A supplier's paper's lines that are oils, fluids or filters (`n` — the line's place on the paper). */
export function paperSeen(lines: PaperItem[] | undefined): (ShelfSeen & { n: number })[] {
  const out: (ShelfSeen & { n: number })[] = [];
  (lines ?? []).forEach((l, n) => {
    if (l.service) return;
    const role = roleOf(`${l.name} ${l.part ?? ''}`);
    if (!role) return;
    const name = lineName(l.name);
    const packL = inLitres(role) ? packOf(l.name) : undefined;
    const grade = inLitres(role) ? gradeOf(l.name) : undefined;
    const count = l.qty > 0 ? l.qty : 1;
    const cost = l.unitFils ?? (l.totalFils && count ? Math.round(l.totalFils / count) : undefined);
    out.push({
      n,
      name,
      role,
      count,
      ...(l.brand ? { brand: lineName(l.brand) } : {}),
      ...(grade ? { grade } : {}),
      ...(packL ? { packL } : {}),
      ...(l.partNumber ? { partNumber: l.partNumber } : {}),
      ...(cost ? { costFils: cost } : {}),
    });
  });
  return out;
}

/** A receipt's lines (an expense's: names, counts, the price when kept) that are oils, fluids or filters. */
export function receiptSeen(lines: PaperLine[] | undefined): (ShelfSeen & { n: number })[] {
  const out: (ShelfSeen & { n: number })[] = [];
  (lines ?? []).forEach((l, n) => {
    const role = roleOf(l.name);
    if (!role) return;
    const name = lineName(l.name);
    const packL = inLitres(role) ? packOf(l.name) : undefined;
    const grade = inLitres(role) ? gradeOf(l.name) : undefined;
    // its price as printed (v1.77 keeps it): the can's or the piece's cost, without VAT
    out.push({ n, name, role, count: l.qty > 0 ? l.qty : 1, ...(grade ? { grade } : {}), ...(packL ? { packL } : {}), ...(l.unitFils ? { costFils: l.unitFils } : {}) });
  });
  return out;
}
