import { isLabourCharge } from './linePrices';
import { normalizePlate, plateSearchKey } from './plates';
import { intervalOf, lineRoles, viscosityOf } from './shelf';
import { isWash } from './waAuto';
import { kindOf, type WaMessage } from './whatsapp';
import type { Emirate, OrderItem, Plate, Vehicle } from './types';

/*
 * The photos of the garage's groups made into the jobs' lines (v1.80, the owner's notes 15/12):
 *  - #57, the work group: «механики отправляют перед заливкой масла фото масло и фильтр, на фото видно какое это масло… создал заказ
 *    с готовыми позициями и в описании позиции тип масла: OIL CHANGE & FILTER (10K) и в описании 4LTR 5W30… фильтр и масло одна
 *    позиция… если заказ этого авто существует — добавить в уже существующем заказе»;
 *  - #58, the wash's group: «мойка отправляет фото авто с ценой, в заказе этого авто если есть автоматически добавить позицию CARWASH
 *    с такой ценой».
 * Read on the garage's own groups (15/12): the can(s) and the filter set on the car's front with the plate in sight, no caption, ~20
 * in 30 days, a few of them transmission fluid; the wash — the plate's photo, then «فل وش» and the price in a message of its own (a
 * minute or an hour later), «35 plus teist», a correction («why all 35?» — «30»), the garage's «Price ?» quoting the photo.
 *
 * Pure rules: which messages make a photo's words (`oilPieces`, `washPieces`), what the AI's answer is taken as (a plate — only one
 * read whole, `plateOfRead`; sure enough — `OIL_SURE`, `WASH_SURE`), which car (`carsForPlate`), the line's name and description
 * (`oilTitle` — the garage's own most usual name for that change, `oilDetail` — «4LTR 5W30»), the wash's price (`washPrice`), the
 * job's line it is (`oilLineOf`, `washLineOf`). Writing — services/groupPhotos.ts.
 */

export type PhotoKind = 'oil' | 'wash';

/** A plate as the AI read it off the photo (each part "" when not sure). */
export interface ReadPlate {
  emirate: string;
  code: string;
  number: string;
}

/** The AI's answer about a work group's photo (server/src/ai.mjs `groupPhotos`). */
export interface OilRead {
  key: string;
  oil: 'engine' | 'gear' | 'none';
  plate: ReadPlate;
  make: string;
  model: string;
  grade: string;
  litres: number;
  cans: number;
  base: '' | 'full' | 'semi' | 'mineral';
  filter: boolean;
  brand: string;
  sure: number;
}

/** The AI's answer about a wash's photo. */
export interface WashRead {
  key: string;
  car: boolean;
  plate: ReadPlate;
  wash: string;
  price: number;
  tax: '' | 'plus';
  sure: number;
}

/** An oil photo is taken from this sure (the plate, the kind, the grade). */
export const OIL_SURE = 0.7;
/** A wash's price is taken from this sure. */
export const WASH_SURE = 0.6;
/** A job made for a car the garage has never seen: only this sure of its plate. */
export const NEW_CAR_SURE = 0.85;
/** The words said with an oil photo: its author's, this long after it. */
export const OIL_WORDS_MS = 3 * 60_000;

const EMIRATES: Emirate[] = ['DXB', 'AUH', 'SHJ', 'AJM', 'RAK', 'UAQ', 'FUJ'];

/** A plate the AI read whole — an emirate it knows and the digits (a UAE plate has up to five); else none: never a guess. */
export function plateOfRead(p: Partial<ReadPlate> | undefined): Plate | undefined {
  const emirate = EMIRATES.find((e) => e === String(p?.emirate ?? '').trim().toUpperCase());
  const number = String(p?.number ?? '').replace(/\D/g, '');
  if (!emirate || !/^\d{1,5}$/.test(number)) return undefined;
  const code = String(p?.code ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 2);
  return normalizePlate({ emirate, code, number });
}

/**
 * The garage's car of a plate read off a photo: the same plate; else — one car only — the same emirate and number where one side has no
 * code (a car typed in without its code, or a code the photo does not show). Two cars — none: never a guess.
 */
export function carsForPlate(plate: Plate, cars: Pick<Vehicle, 'id' | 'plate' | 'archivedAt'>[]): string | undefined {
  const live = cars.filter((v) => !v.archivedAt && v.plate?.number);
  const key = plateSearchKey(plate);
  const exact = live.filter((v) => v.plate.emirate === plate.emirate && plateSearchKey(normalizePlate(v.plate)) === key);
  if (exact.length) return exact.length === 1 ? exact[0].id : undefined;
  const near = live.filter((v) => {
    const n = normalizePlate(v.plate);
    return n.emirate === plate.emirate && n.number === plate.number && (!n.code || !plate.code);
  });
  return near.length === 1 ? near[0].id : undefined;
}

/** «5W-30» → «5W30» (as the garage writes it); a transmission fluid's kind as printed («ATF DW-1», «CVT FLUID NS-3»). */
export function gradeWords(r: Pick<OilRead, 'oil' | 'grade'>): string {
  const g = viscosityOf(r.grade);
  if (g) return g.replace('-', '');
  if (r.oil !== 'gear') return '';
  return r.grade
    .toUpperCase()
    .replace(/[^A-Z0-9 .\-+/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 24);
}

const litresWords = (n: number) => `${Math.round(n * 10) / 10}LTR`;

/** The line's description off the photo (the owner: «в описании: 4LTR 5W30»): the litres when read, the grade. */
export function oilDetail(r: Pick<OilRead, 'oil' | 'grade' | 'litres'>): string {
  return [r.litres > 0 && r.litres <= 40 ? litresWords(r.litres) : '', gradeWords(r)].filter(Boolean).join(' ');
}

/**
 * The oil change's interval: a fully synthetic oil — 10K, a mineral one — 5K; not printed — by the grade (0W, 5W — 10K; 10W and
 * thicker — 5K); nothing read — 10K, the garage's usual (72 of 84 of its oil changes).
 */
export function oilInterval(r: Pick<OilRead, 'base' | 'grade'>): 10 | 5 {
  if (r.base === 'full') return 10;
  if (r.base === 'mineral') return 5;
  const g = /^(\d{1,2})W/.exec(viscosityOf(r.grade) ?? '');
  if (g) return Number(g[1]) <= 5 ? 10 : 5;
  return 10;
}

/** A line as the history gives it to name a new one. */
export type NameLine = Pick<OrderItem, 'kind' | 'titleEn' | 'titleRu' | 'unit' | 'qty' | 'detail' | 'approvalState'>;

/** The most usual of the names, the first met when as many. */
function usual(names: string[]): string | undefined {
  const n = new Map<string, number>();
  for (const x of names) n.set(x, (n.get(x) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/**
 * The line's name — the garage's own most usual one for it (the owner: «OIL CHANGE & FILTER (10K)… фильтр и масло одна позиция
 * названия вместе»; the garage writes «CHANGE OIL & FILTER (10K KILOMETERS)»): an engine oil — an oil change with its filter of the same
 * interval; a transmission fluid — a gear oil change named without its litres. The history has none — the owner's words.
 */
export function oilTitle(r: Pick<OilRead, 'oil' | 'base' | 'grade'>, history: NameLine[]): string {
  const live = history.filter((i) => i.kind === 'labor' && i.approvalState !== 'cancelled' && (i.titleEn ?? '').trim());
  const named = (i: NameLine) => (i.titleEn ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
  const roles = (i: NameLine) => lineRoles({ ...i, id: '', orderId: '', block: 'A', unitPriceFils: 0, vatRateBp: 0, done: false } as OrderItem);
  if (r.oil === 'gear') {
    const names = live.filter((i) => roles(i).includes('gearOil') && !/\d/.test(named(i))).map(named);
    return usual(names) ?? 'GEAR OIL CHANGE';
  }
  const every = oilInterval(r);
  const names = live
    .filter((i) => {
      const t = named(i);
      const rs = roles(i);
      return rs.includes('engineOil') && rs.includes('oilFilter') && /FILTER/.test(t) && intervalOf(t) === `${every}k`;
    })
    .map(named);
  return usual(names) ?? `OIL CHANGE & FILTER (${every}K)`;
}

/** A job's line that is not off it: not declined, cancelled or put aside. */
const liveLine = (i: Pick<OrderItem, 'approvalState' | 'unconfirmed'>) => i.approvalState !== 'declined' && i.approvalState !== 'cancelled' && !i.unconfirmed;

const charge = (i: OrderItem) => isLabourCharge(i.titleEn ?? '') || isLabourCharge(i.titleRu ?? '');
const saysOil = (oil: 'engine' | 'gear') => (i: OrderItem) => liveLine(i) && (i.kind === 'labor' || i.kind === 'part') && lineRoles(i).includes(oil === 'gear' ? 'gearOil' : 'engineOil');

/** The job's own line for this oil: its oil change (a line of work first, then a part), or its gear oil — not the labour charge. */
export function oilLineOf(lines: OrderItem[], oil: 'engine' | 'gear'): OrderItem | undefined {
  const ones = lines.filter((i) => saysOil(oil)(i) && !charge(i));
  return ones.find((i) => i.kind === 'labor') ?? ones[0];
}

/**
 * The job's labour charge says this oil already («LABOUR CHARGE FOR OIL CHANGE AND FILTER», «LABOR CHARGE: REPLACE GEAR OIL…» — read on the
 * garage's jobs, 15/12): no line of its own is added beside it, and its words are the manager's — nothing written on it.
 */
export function oilCharged(lines: OrderItem[], oil: 'engine' | 'gear'): boolean {
  return lines.some((i) => saysOil(oil)(i) && charge(i));
}

/** A new line (or a job) off the photo: something of the oil read, or the photo very sure (read on the garage's photos — 0.7 and nothing read is a guess). */
export const OIL_NEW_SURE = 0.85;
export function oilWorthLine(r: Pick<OilRead, 'oil' | 'grade' | 'litres' | 'sure'>): boolean {
  return !!oilDetail(r) || r.sure >= OIL_NEW_SURE;
}

/** The wash's words for the description («FULL WASH», «BODY WASH»); a plain «WASH» says nothing more than the line's name. */
export function washDetail(r: Pick<WashRead, 'wash'>): string {
  const w = r.wash
    .toUpperCase()
    .replace(/[^A-Z0-9 &,+/-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
  return /^(CAR )?WASH(ING)?$/.test(w) ? '' : w;
}

/** The customer's price of a wash over the wash's own, AED before VAT (`waAuto.wash.markup` — «WhatsApp сам → Мойка»). */
export const WASH_MARKUP_AED = 10;

/**
 * v1.80 (the owner, 15/12: «цена за мойку нужно, чтобы вставилось с наценкой +5, 10 дирхамов… по умолчанию +10 на всех»): what the
 * wash said is what the garage pays it — the line's purchase (`costFils`), as the garage typed it on its own wash lines (35 → 45, 30 → 40,
 * 15/12); the customer's price — that and the markup, before VAT (VAT on top, as on every line: 45 → 47.25). «Plus tax» changes neither.
 */
export function washPrice(r: Pick<WashRead, 'price'>, markupAed: number = WASH_MARKUP_AED): { costFils: number; unitPriceFils: number } {
  const costFils = Math.round(r.price * 100);
  return { costFils, unitPriceFils: costFils + Math.round(Math.max(0, markupAed) * 100) };
}

/**
 * A wash line put by the first v1.80 build (15/12, before the owner's markup): its price was the wash's own and so was its purchase. Still
 * as the app put it (a draft, both prices the wash's) — the customer's price with the markup now; anything changed by hand — none.
 */
export function oldWashFix(i: OrderItem, markupAed: number): Partial<OrderItem> | undefined {
  const m = i.fromPhoto;
  if (m?.kind !== 'wash' || m.cost !== undefined || !m.fils || !(markupAed > 0)) return undefined;
  if (i.approvalState !== 'draft' || !liveLine(i) || i.unitPriceFils !== m.fils || i.costPriceFils !== m.fils) return undefined;
  const { costFils, unitPriceFils } = washPrice({ price: m.fils / 100 }, markupAed);
  return { unitPriceFils, unitGrossFils: undefined, fromPhoto: { ...m, fils: unitPriceFils, cost: costFils } };
}

/** The job's wash line (its name says the wash, the settings' words). */
export function washLineOf(lines: OrderItem[], words?: string[]): OrderItem | undefined {
  return lines.find((i) => liveLine(i) && i.kind !== 'discount' && isWash(`${i.titleEn ?? ''} ${i.titleRu ?? ''}`, words));
}

/** What is not talk: WhatsApp's own notes, a deleted message. */
const quiet = (m: WaMessage) => ['notification', 'e2e_notification', 'gp2', 'revoked', 'call_log', 'protocol'].includes(m.type);
const isPhoto = (m: WaMessage) => kindOf(m.type) === 'photo';
const words = (m: WaMessage) => (m.text ?? '').replace(/\s+/g, ' ').trim();

/** A photo and the words said about it. */
export interface PhotoPiece {
  msg: WaMessage;
  words: string[];
  /** The time of its last message. */
  last: number;
  /** A price is said in it by them (a wash: a number in the wash's words). */
  priced?: boolean;
}

/**
 * The work group's photos and their words: each photo of the mechanics' (not the garage's own — its reports go there with the car's
 * photo), its caption and what its author wrote right after it (`OIL_WORDS_MS`, until the next photo), and the replies to it.
 */
export function oilPieces(msgs: WaMessage[]): PhotoPiece[] {
  const list = msgs.filter((m) => !quiet(m)).sort((a, b) => a.t - b.t);
  const out: PhotoPiece[] = [];
  list.forEach((m, k) => {
    if (!isPhoto(m) || m.me) return;
    const said: string[] = words(m) ? [words(m)] : [];
    let last = m.t;
    for (const n of list.slice(k + 1)) {
      if (isPhoto(n) || n.t - m.t > OIL_WORDS_MS) break;
      if (kindOf(n.type) === 'text' && n.from?.id === m.from?.id && words(n)) ((said.push(words(n)), (last = n.t)));
    }
    for (const n of list) if (n.quote?.id === m.id && kindOf(n.type) === 'text' && words(n) && !said.includes(words(n))) ((said.push(words(n)), (last = Math.max(last, n.t))));
    out.push({ msg: m, words: said.slice(0, 12), last });
  });
  return out;
}

/**
 * The wash's group: each photo of the wash's (the garage's own reports — not), and the group's words from it until the wash's next photo
 * — «W:» the wash, «G:» the garage — and every reply to it, wherever it is. `priced` — a number in the wash's words.
 */
export function washPieces(msgs: WaMessage[]): PhotoPiece[] {
  const list = msgs.filter((m) => !quiet(m)).sort((a, b) => a.t - b.t);
  const side = (m: WaMessage) => (m.me ? 'G' : 'W');
  const out: PhotoPiece[] = [];
  list.forEach((m, k) => {
    if (!isPhoto(m) || m.me) return;
    const said: string[] = words(m) ? [`W: ${words(m)}`] : [];
    let last = m.t;
    let priced = /\d/.test(words(m));
    const add = (n: WaMessage, reply: boolean) => {
      const w = words(n);
      if (!w || kindOf(n.type) !== 'text') return;
      const line = `${side(n)}: ${w}${reply ? ' (a reply to this photo)' : ''}`;
      if (said.includes(line)) return;
      said.push(line);
      last = Math.max(last, n.t);
      if (!n.me && /\d/.test(w)) priced = true;
    };
    for (const n of list.slice(k + 1)) {
      if (isPhoto(n) && !n.me) break;
      if (n.quote?.id && n.quote.id !== m.id) continue;
      add(n, false);
    }
    for (const n of list) if (n.quote?.id === m.id && n.t > m.t) add(n, true);
    out.push({ msg: m, words: said.slice(-12), last, priced });
  });
  return out;
}

/** A short mark of a piece's words — the same photo said about anew (a price corrected) is asked again. */
export function wordsMark(w: string[]): string {
  let h = 5381;
  for (const c of w.join('\n')) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36);
}
