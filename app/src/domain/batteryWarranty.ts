import { shiftDay } from './dates';
import { isLabourCharge } from './linePrices';
import { normalizePlatePart } from './plates';
import { platesInLine } from './uaePlate';
import type { BatteryWarranty, OrderItem, WarrantyField } from './types';

/*
 * A car battery's warranty card (v1.75, the owner: «часто мы закупаемся аккумуляторы для клиентов, и у них есть код гарантии…
 * Один образец мы себе оставляем… прописываем номер автомобиля, но хочется, чтобы хранение, нахождение в системе было продумано,
 * чтобы не терять эти карточки и быстро находить, когда придет время»; his answers: the cards lie on a shelf, the code is not given
 * through the app, batteries only).
 *
 * Which line is a battery, when its warranty ends, what state it is in, which batteries have no card yet, how a card is found by a
 * plate, a code, a name or a phone, and what the app takes of the AI's read of a card's photo. Pure.
 */

/* ---------- Which line is a battery ---------- */

const BATTERY = /\bbatter(y|ies)\b|\bbattary\b|\bbatery\b|аккумулятор|(^|[^а-яё])акб([^а-яё]|$)/i;
/**
 * Not a battery itself: its terminals, cables, bracket, a check or a charge; a key's or a remote's little battery; a booster.
 */
const NOT_BATTERY =
  /\bbatter(y|ies)\s*(terminals?|clamps?|cables?|wires?|leads?|brackets?|holders?|hold\s*downs?|trays?|covers?|box(es)?|sensors?|fuses?|connectors?|check(ing)?|test(ing)?|charg\w*|boost\w*|jump\w*|clean\w*|light|warning)\b|\b(key|remote|fob|smart\s*key|watch)\s*(\w+\s*)?batter|\bcr\s?\d{4}\b|\bjump\s*start|\bbooster\b|клемм|провод|крепл|заряд|провер|прикурив|ключ|брелок|датчик/i;

/** A job's line that is a car battery sold to the customer — a part or a service («BATTERY REPLACEMENT»), not the customer's own. */
export function isBatteryLine(i: Pick<OrderItem, 'kind' | 'titleEn' | 'titleRu' | 'customerSupplied'>): boolean {
  if (i.kind === 'discount' || i.kind === 'fee' || i.customerSupplied) return false;
  const words = ` ${i.titleEn ?? ''} ${i.titleRu ?? ''} `;
  if (!BATTERY.test(words) || NOT_BATTERY.test(words)) return false;
  // «LABOR CHARGE: BATTERY» is the work of fitting it, not the battery
  return !(i.kind === 'labor' && isLabourCharge(i.titleEn || i.titleRu || ''));
}

/** A battery that went to the customer: agreed or done, not refused, not set aside. */
export function isSoldBattery(i: OrderItem): boolean {
  return isBatteryLine(i) && (i.approvalState === 'approved' || i.done) && !i.unconfirmed;
}

/* ---------- Its term ---------- */

/** Usual warranty lengths (months) — the sheet's chips. */
export const WARRANTY_MONTHS = [6, 12, 18, 24, 36] as const;
/** A warranty this close to its end is said «скоро кончится». */
export const SOON_DAYS = 30;

/** A day (YYYY-MM-DD) some whole months later: the same day of the month, the month's last day when it has none (31/01 + 1 → 28/02). */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const total = m - 1 + months;
  const year = y + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** The warranty's last day (YYYY-MM-DD): the day before the same day `months` later. None — its length is not known. */
export function warrantyUntil(w: Pick<BatteryWarranty, 'from' | 'months'>): string | undefined {
  if (!w.months || w.months <= 0) return undefined;
  return shiftDay(addMonths(w.from, w.months), -1);
}

/**
 * Where a warranty stands today:
 * none — no card for this battery (said by hand) · seller — handed to the seller for a warranty case, waiting for its word ·
 * noTerm — its length not known yet · active · soon — ends within `SOON_DAYS` · over — ended.
 */
export type WarrantyState = 'none' | 'seller' | 'noTerm' | 'active' | 'soon' | 'over';

export function warrantyState(w: Pick<BatteryWarranty, 'from' | 'months' | 'none' | 'claims'>, today: string): WarrantyState {
  if (w.none) return 'none';
  if (w.claims?.at(-1)?.result === 'sent') return 'seller';
  const until = warrantyUntil(w);
  if (!until) return 'noTerm';
  if (until < today) return 'over';
  return daysLeft(w, today)! <= SOON_DAYS ? 'soon' : 'active';
}

/** Whole days to its last day (0 — today is the last); none — its length not known. */
export function daysLeft(w: Pick<BatteryWarranty, 'from' | 'months'>, today: string): number | undefined {
  const until = warrantyUntil(w);
  if (!until) return undefined;
  return Math.round((Date.parse(`${until}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
}

/** Still covering the battery: active, ending soon, its length not said, or with the seller now. */
export const stillCovers = (s: WarrantyState): boolean => s === 'active' || s === 'soon' || s === 'noTerm' || s === 'seller';

/* ---------- Which batteries have no card ---------- */

/** A battery sold this long ago with no card is not asked about any more (its warranty would be over by now). */
export const MISSING_DAYS = 365;

export interface SoldBattery {
  item: OrderItem;
  /** Its job's day (YYYY-MM-DD). */
  day: string;
}

/**
 * The batteries sold with no card kept and not said to have none: the newest first; only those of the last `MISSING_DAYS`.
 */
export function missingCards(sold: SoldBattery[], warranties: Pick<BatteryWarranty, 'itemId' | 'goneAt'>[], today: string): SoldBattery[] {
  const has = new Set(warranties.filter((w) => !w.goneAt && w.itemId).map((w) => w.itemId!));
  const since = shiftDay(today, -MISSING_DAYS);
  return sold.filter((s) => !has.has(s.item.id) && s.day >= since).sort((a, b) => b.day.localeCompare(a.day));
}

/* ---------- Finding a card ---------- */

/** What is searched beside a warranty's own words: its car and its customer as they are now. */
export interface WarrantyWho {
  /** The car's plate key («Q12345», as `plateSearchKey`). */
  plateKey?: string;
  car?: string;
  name?: string;
  company?: string;
  phones?: string[];
  supplier?: string;
}

const flat = (s?: string) => normalizePlatePart(s ?? '');
const digits = (s?: string) => (s ?? '').replace(/\D/g, '');

/**
 * Does a card answer the search: every word of it found in the plate (as typed, «Q 12345» or «12345»), the code or the serial (as
 * printed, without spaces and dashes), the battery, the car, the customer, a phone (its last digits) or the seller.
 */
export function warrantyMatches(w: Pick<BatteryWarranty, 'code' | 'serial' | 'brand' | 'size' | 'plate'>, who: WarrantyWho, query: string): boolean {
  const q = query.trim();
  if (!q) return true;
  const keys = [flat(who.plateKey), flat(w.plate), flat(w.code), flat(w.serial)].filter(Boolean);
  // the whole query as one plate or code — «Q 12345», «AB-1234-55»
  const all = flat(q);
  if (all.length >= 3 && keys.some((k) => k.includes(all))) return true;
  const text = [w.brand, w.size, who.car, who.name, who.company, who.supplier].filter(Boolean).join(' ').toLowerCase();
  const phones = (who.phones ?? []).map(digits);
  return q
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => {
      const k = flat(word);
      if (k && keys.some((x) => x.includes(k))) return true;
      // a phone as said here — «050…» is «+97150…»
      const d = digits(word).replace(/^0+/, '');
      if (d.length >= 4 && digits(word).length === word.replace(/[\s+()-]/g, '').length && phones.some((p) => p.includes(d))) return true;
      return text.includes(word);
    });
}

/** The plate written on a card as its search key («Q 12345 DXB» → «Q12345»), and its number alone; none — no plate in it. */
export function plateOfCard(text?: string): { key: string; number: string } | undefined {
  if (!text?.trim()) return undefined;
  const best = platesInLine(text).sort((a, b) => b.score - a.score)[0];
  if (!best) return undefined;
  return { key: `${best.code}${best.number}`, number: best.number };
}

/* ---------- The card's photo, read by the garage's AI ---------- */

/** The server's answer (server/src/ai.mjs `warranty`). */
export interface AiWarrantyCard {
  isCard?: boolean;
  code?: string;
  serial?: string;
  brand?: string;
  size?: string;
  months?: number;
  /** The day printed or written on it, as written («14/12/2026»). */
  date?: string;
  /** The car's plate written on it. */
  plate?: string;
  confidence?: number;
}

/** What the app takes of it. */
export type WarrantyRead = Partial<Pick<BatteryWarranty, 'code' | 'serial' | 'brand' | 'size' | 'months' | 'from' | 'plate'>>;

/** Below this the AI is not sure enough of what it read: nothing is taken. */
export const CARD_SURE = 0.5;

const words = (s?: string) => (s ?? '').replace(/\s+/g, ' ').trim();

/** A code or a serial as printed: letters, digits, «-» and «/»; 4–30 signs with a digit among them. */
export function cardCode(s?: string): string | undefined {
  const t = words(s)
    .replace(/^(warranty\s*(code|no\.?|number|#)?|code|serial\s*(no\.?|number)?|s\/?n|no\.?)[\s.:#-]+/i, '')
    .toUpperCase();
  const k = t.replace(/[\s-/]/g, '');
  if (k.length < 4 || k.length > 30 || !/\d/.test(k) || !/^[A-Z0-9]+$/.test(k)) return undefined;
  return t.replace(/\s+/g, ' ');
}

/** A day written on a card — «14/12/2026», «14-12-26», «2026-12-14» — as YYYY-MM-DD; not after `today`, not over five years before. */
export function cardDay(s: string | undefined, today: string): string | undefined {
  const t = words(s);
  let y: number, m: number, d: number;
  let hit = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(t);
  if (hit) [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else {
    hit = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(t);
    if (!hit) return undefined;
    // the UAE writes the day first
    [d, m, y] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
    if (y < 100) y += 2000;
  }
  if (m < 1 || m > 12 || d < 1 || d > new Date(Date.UTC(y, m, 0)).getUTCDate()) return undefined;
  const day = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (day > today || day < shiftDay(today, -5 * 366)) return undefined;
  return day;
}

/** What the app takes of the AI's read (nothing: not a card, not sure, nothing readable). */
export function cardRead(a: AiWarrantyCard | null | undefined, today: string): WarrantyRead | undefined {
  if (!a || a.isCard === false || !(Number(a.confidence) >= CARD_SURE)) return undefined;
  const out: WarrantyRead = {};
  const code = cardCode(a.code);
  if (code) out.code = code;
  const serial = cardCode(a.serial);
  if (serial && serial !== code) out.serial = serial;
  const brand = words(a.brand).toUpperCase();
  if (brand && brand.length <= 30 && /[A-Z]/.test(brand)) out.brand = brand;
  const size = words(a.size).toUpperCase();
  if (size && size.length <= 20) out.size = size;
  const months = Math.round(Number(a.months));
  if (months >= 1 && months <= 60) out.months = months;
  const from = cardDay(a.date, today);
  if (from) out.from = from;
  const plate = plateOfCard(a.plate);
  if (plate) out.plate = words(a.plate).toUpperCase();
  return Object.keys(out).length ? out : undefined;
}

/**
 * The read put into a card's empty fields only — what the manager typed stays (`from` — only on a card with no job: the job's day
 * is the day the battery was fitted). `plate` — only on a card with no car.
 */
export function cardFill(
  cur: Pick<BatteryWarranty, WarrantyField | 'orderId' | 'vehicleId'>,
  read: WarrantyRead,
): { patch: Partial<Pick<BatteryWarranty, WarrantyField>>; filled: WarrantyField[] } {
  const patch: Partial<Pick<BatteryWarranty, WarrantyField>> = {};
  const filled: WarrantyField[] = [];
  const put = <K extends WarrantyField>(k: K, v: BatteryWarranty[K] | undefined) => {
    if (v === undefined || v === '') return;
    (patch as Record<string, unknown>)[k] = v;
    filled.push(k);
  };
  if (!cur.code && read.code) put('code', read.code);
  if (!cur.serial && read.serial) put('serial', read.serial);
  if (!cur.brand && read.brand) put('brand', read.brand);
  if (!cur.size && read.size) put('size', read.size);
  if (!cur.months && read.months) put('months', read.months);
  if (!cur.orderId && read.from && read.from !== cur.from) put('from', read.from);
  if (!cur.vehicleId && !cur.plate && read.plate) put('plate', read.plate);
  return { patch, filled };
}

/* ---------- Order ---------- */

const RANK: Record<WarrantyState, number> = { seller: 0, soon: 1, noTerm: 2, active: 3, over: 4, none: 5 };

/** A list of cards: with the seller first, then ending soonest, then the rest newest first, the ended last. */
export function byUrgency<T extends Pick<BatteryWarranty, 'from' | 'months' | 'none' | 'claims' | 'createdAt'>>(list: T[], today: string): T[] {
  return [...list].sort((a, b) => {
    const sa = warrantyState(a, today);
    const sb = warrantyState(b, today);
    if (sa !== sb) return RANK[sa] - RANK[sb];
    if (sa === 'soon') return (warrantyUntil(a) ?? '').localeCompare(warrantyUntil(b) ?? '');
    return b.from.localeCompare(a.from) || b.createdAt.localeCompare(a.createdAt);
  });
}

/** v1.156: how many cards wait for the garage — a battery with the seller, a warranty ending within `SOON_DAYS` (the number in the menu). */
export const warrantiesWaiting = (list: Pick<BatteryWarranty, 'from' | 'months' | 'none' | 'claims'>[], today: string): number =>
  list.filter((w) => ['seller', 'soon'].includes(warrantyState(w, today))).length;

/** The card's battery in a few words: «VARTA · DIN75»; none — nothing read or typed. */
export const batteryWords = (w: Pick<BatteryWarranty, 'brand' | 'size'>): string => [w.brand, w.size].filter(Boolean).join(' · ');
