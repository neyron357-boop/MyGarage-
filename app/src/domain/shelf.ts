import { liveLines } from './flow';
import { itemCostPaid, lineName } from './items';
import { isLabourCharge } from './linePrices';
import { paperOf } from './paperLines';
import { pnKeys, samePn } from './partNumbers';
import { stockCar, stockTaken } from './stock';
import type { Expense, OrderItem, ShelfRole, ShelfUse, StockMove, StockPart } from './types';

/*
 * The standing stock (v1.79, the owner 14/12 with a photo of the garage's shelves: «нету мониторинга остатков масла, то, что у
 * нас на полке должны всегда лежать… автоматически, чтобы остаток вычитывался, если в позиции карточки заказа добавляю и
 * выпускаю инвойс»; his answers: the oil is not a line of its own — «Engine oil change + filter (10k or 5k)»; the app picks the
 * oil and the filter «по машине, я подтверждаю»; the litres — «запоминает по модели»; the least to keep — «считается сам»;
 * only oils and fluids, and filters). Pure, no AI:
 *   - what a product is (`roleOf`, `gradeOf`, `packOf` — its name as printed);
 *   - what a job's line uses off the shelf (`needsOf`): the oil change — the engine oil and its filter (unless the job has them as
 *     lines of their own), «ATF», «COOLANT», «BRAKE FLUID», a filter's line;
 *   - which product and how much (`planJob`): what the line was given by hand or took at its invoice; else what this very car had
 *     last time, else a car of the same model, else (oils) what goes with «10K» / «5K», else the only one; a filter — this car's,
 *     the model's, else one made for this car (its make and model, or the line's number); nothing sure — the manager picks it at
 *     «Готово». Litres — the line's own, else this car's last, else the model's last; else one can, asked;
 *   - what is left (`shelfLeft`): what came (`qty`, the moves) less what the jobs' live lines took — a line refused or cancelled
 *     gives it back by itself, two devices never argue over one number;
 *   - how fast it goes and when it runs low (`shelfPace`): the uses of the last four weeks; low — fewer days left than `LOW_DAYS`,
 *     or under the least set by hand.
 */

export const LITRE_ROLES: readonly ShelfRole[] = ['engineOil', 'gearOil', 'coolant', 'brakeFluid'];
export const FILTER_ROLES: readonly ShelfRole[] = ['oilFilter', 'airFilter', 'cabinFilter', 'fuelFilter'];
export const SHELF_ROLES: readonly ShelfRole[] = [...LITRE_ROLES, ...FILTER_ROLES];
/** Counted in litres (oils, fluids) — else in pieces. */
export const inLitres = (role?: ShelfRole): boolean => !!role && LITRE_ROLES.includes(role);
/** A product of the standing stock (not a one-off part of v1.24). */
export const isShelf = (p: Pick<StockPart, 'role'>): boolean => !!p.role;

/** Litres and pieces kept to a hundredth (4.5 + 0.1 is 4.6, not 4.6000000000000005). */
export const roundQty = (n: number): number => Math.round(n * 100) / 100;

/** A product's role by its name, as printed (filters first: «OIL FILTER» is not an oil). */
const ROLE_WORDS: [ShelfRole, RegExp, RegExp?][] = [
  ['oilFilter', /\boil\s*filter|\bfilter\s*,?\s*oil\b|масл\w*\s*фильтр|фильтр\w*\s*масл/i],
  ['cabinFilter', /\b(ac|a\/c|cabin|pollen|aircon)\s*(air\s*)?filter|салон\w*\s*фильтр|фильтр\w*\s*салон/i],
  ['airFilter', /\bair\s*(filter|cleaner|element)|\bfilter\s*,?\s*air\b|воздушн\w*\s*фильтр/i],
  ['fuelFilter', /\b(fuel|diesel|petrol|gasoline)\s*filter|топлив\w*\s*фильтр/i],
  ['brakeFluid', /\bbrake\s*(fluid|oil)|\bdot\s*-?\s*[345]\b|тормозн\w*\s*жидк/i],
  ['coolant', /\bcoolant|\banti[\s-]?freeze|антифриз|охлаждающ/i],
  ['gearOil', /\batf\b|\bcvt\b|\bdexron|\bmercon|\b(gear|gearbox|transmission|diff\w*|axle|hypoid)\s*(oil|fluid|lube)|\b(70|75|80|85|90)\s*w\s*-?\s*\d{2,3}\b|трансмиссион/i],
  ['engineOil', /\b(engine|motor)\s*oil|\b(0|5|10|15|20|25)\s*w\s*-?\s*\d{2}\b|моторн\w*\s*масл|\bdelo\b|\bhavoline\b|\bpride\b/i],
];

/** What a product is by its name, as printed («HAVOLINE PRO DS 5W-30 4L» — an engine oil); none — not told. */
export function roleOf(name: string): ShelfRole | undefined {
  const t = ` ${name} `;
  for (const [role, words, not] of ROLE_WORDS) if (words.test(t) && !not?.test(t)) return role;
  return undefined;
}

/** An oil's thickness as printed («5w30», «5W-30», «75W90») — «5W-30»; none — not said. */
export function viscosityOf(text?: string): string | undefined {
  const m = /\b(\d{1,2})\s*w\s*-?\s*(\d{2,3})\b/i.exec(text ?? '');
  return m ? `${Number(m[1])}W-${m[2]}` : undefined;
}

const ROMAN: Record<string, string> = { '2': 'II', '3': 'III', '4': 'IV', '6': 'VI' };
const roman = (n: string) => ROMAN[n] ?? n.toUpperCase();

/**
 * v1.150: the kinds a fluid is told by, not by its thickness — a gearbox takes only its own: ATF WS is not DEXRON, and neither is a gear oil
 * 80W-90. Each as printed on cans and in the garage's words («7LTR ATF WS», «SP4», «D-III», «NS3»), said one way.
 */
const FLUIDS: [RegExp, (m: RegExpExecArray) => string][] = [
  [/\bDOT\s*-?\s*(5\.1|[345])(?!\d)/i, (m) => `DOT ${m[1]}`],
  [/\bSP\s*-?\s*CVT\s*-?\s*1?\b/i, () => 'CVT SP-1'],
  [/\bNS\s*-?\s*([123])\b/i, (m) => `CVT NS-${m[1]}`],
  [/\bHCF\s*-?\s*2\b/i, () => 'CVT HCF-2'],
  [/\bHMMF\b/i, () => 'CVT HMMF'],
  [/\bCVTF?\b\s*(?:FLUID\s*)?(TC|FE|J1|J4)\b/i, (m) => `CVT ${m[1].toUpperCase()}`],
  [/\bDEX(?:RON)?\s*-?\s*(VI|III|II|[236])(?:\s*-?\s*[EGH])?\b/i, (m) => `DEXRON ${roman(m[1])}`],
  [/\bD\s*-\s*(VI|III|II|[236])\b/i, (m) => `DEXRON ${roman(m[1])}`],
  [/\bATF\s*D\s*(VI|III|II|[236])\b/i, (m) => `DEXRON ${roman(m[1])}`],
  [/\bMERCON\s*-?\s*(ULV|LV|SP|V)\b/i, (m) => `MERCON ${m[1].toUpperCase()}`],
  [/\bSP\s*-?\s*(IV|III|II)\s*-?\s*(RR|M1|M)?\b/i, (m) => `ATF SP-${m[1].toUpperCase()}${m[2] ? `-${m[2].toUpperCase()}` : ''}`],
  [/\bSP\s*-?\s*([234])\s*-?\s*(RR|M1|M)?\b/i, (m) => `ATF SP-${roman(m[1])}${m[2] ? `-${m[2].toUpperCase()}` : ''}`],
  [/\bT\s*-?\s*IV\b|\b(?:ATF|TYPE)\s*T\s*-?\s*4\b/i, () => 'ATF T-IV'],
  [/\bMATIC\s*-?\s*(?:FLUID\s*-?\s*)?([A-Z])\b/i, (m) => `ATF MATIC-${m[1].toUpperCase()}`],
  [/\bDW\s*-?\s*1\b/i, () => 'ATF DW-1'],
  [/\bZ\s*-?\s*1\b/i, () => 'ATF Z-1'],
  [/\bLIFE\s*GUARD\s*(?:FLUID\s*)?-?\s*([5689])\b/i, (m) => `LIFEGUARD ${m[1]}`],
  [/\b236[.,](\d{1,2})\b/, (m) => `MB 236.${m[1]}`],
  [/\bJWS\s*-?\s*3309\b/i, () => 'JWS 3309'],
  [/\bATF\s*\+\s*([34])\b(?!\s*L)/i, (m) => `ATF+${m[1]}`],
  [/\bWS\b/i, () => 'ATF WS'],
  [/\bATF\s*(ULV|LV|MV)\b/i, (m) => `ATF ${m[1].toUpperCase()}`],
  [/\b(?:DSG|DCTF?)\b/i, () => 'DCT'],
  [/\bG\s*-?\s*(11|12|13|40|48)(\+{1,2}|EVO)?(?![\d\w])/i, (m) => `G${m[1]}${(m[2] ?? '').toUpperCase()}`],
];

/** An oil's or a fluid's grade: its thickness («5W-30»), else its kind («ATF WS», «DEXRON VI», «DOT 4», «CVT NS-3»); none — not said. */
export function gradeOf(text?: string): string | undefined {
  const v = viscosityOf(text);
  if (v || !text) return v;
  for (const [re, say] of FLUIDS) {
    const m = re.exec(text);
    if (m) return say(m);
  }
  return undefined;
}

/** What goes into a gearbox, when its grade is not said: an ATF, a CVT's or a twin-clutch's fluid; none — words of neither. */
function gearKind(text?: string): 'atf' | 'cvt' | 'dct' | 'gear' | undefined {
  const t = `${gradeOf(text) ?? ''} ${text ?? ''}`;
  if (/\bCVTF?\b/i.test(t)) return 'cvt';
  if (/\bDSG\b|\bDCTF?\b/i.test(t)) return 'dct';
  if (/\bATF\b|\bDEXRON|\bMERCON|\bLIFEGUARD|\bMB 236|\bJWS\b/i.test(t)) return 'atf';
  return viscosityOf(text) || /\bGL\s*-?\s*[45]\b/i.test(t) ? 'gear' : undefined;
}
/** A grade of this role only: «OIL CHANGE 5W30 & BRAKE FLUID» says nothing of its brake fluid. */
function gradeFor(role: ShelfRole, text?: string): string | undefined {
  if (role === 'engineOil') return viscosityOf(text);
  const thick = viscosityOf(text);
  const fluid = gradeOf(text?.replace(/\b\d{1,2}\s*w\s*-?\s*\d{2,3}\b/gi, ' '));
  if (role === 'brakeFluid') return fluid?.startsWith('DOT') ? fluid : undefined;
  if (role === 'coolant') return /^G\d/.test(fluid ?? '') ? fluid : undefined;
  if (fluid && !/^(DOT|G\d)/.test(fluid)) return fluid;
  return thick && parseInt(thick, 10) >= 70 ? thick : undefined;
}
const productGrade = (p: Pick<StockPart, 'grade' | 'name' | 'role'>) => gradeFor(p.role!, p.grade) ?? gradeFor(p.role!, p.name);
/** The grade a line says itself for a role: in its name, else in its description («7LTR ATF WS»). */
export const lineGrade = (role: ShelfRole, line: Pick<OrderItem, 'titleEn' | 'titleRu' | 'detail'>): string | undefined => gradeFor(role, wordsOf(line)) ?? gradeFor(role, line.detail);

/**
 * v1.150 (the owner's shelf: for «7LTR ATF WS» it offered — and the invoice took — a gear oil 80W-90, the only one of its role): the products
 * of a role that may go into this line. A grade said by the line — only the products of that very grade: one of another, or of none known, is
 * not it. A gearbox fluid of a kind said without its grade («ATF CHANGE») — only of that kind.
 */
export function fitGrade(role: ShelfRole, line: Pick<OrderItem, 'titleEn' | 'titleRu' | 'detail'>, products: StockPart[]): StockPart[] {
  if (!inLitres(role)) return products;
  const want = lineGrade(role, line);
  if (want) return products.filter((p) => productGrade(p) === want);
  const kind = role === 'gearOil' ? gearKind(`${wordsOf(line)} ${line.detail ?? ''}`) : undefined;
  return kind ? products.filter((p) => gearKind(`${p.grade ?? ''} ${p.name}`) === kind) : products;
}

/** Litres in one can as printed («4L», «5 LTR», «1 LITRE», «4X4 LITRES» — a case of four 4 L cans: 4); none — not said. */
export function packOf(text?: string): number | undefined {
  const m = /(?:^|[^\d.,])(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:l|lt|ltr|ltrs|liter|liters|litre|litres|л|литр\w*)(?![a-zа-я])/i.exec(text ?? '');
  if (!m) return undefined;
  const n = Number(m[1].replace(',', '.'));
  return n > 0 && n <= 1000 ? n : undefined;
}

/** «10K», «5000 KM» — the oil change's interval, as the line says it; none — not said. */
export function intervalOf(text?: string): string | undefined {
  const t = text ?? '';
  const k = /\b(\d{1,2})\s*k\b/i.exec(t);
  if (k) return `${Number(k[1])}k`;
  const km = /\b(\d{1,2})[,.\s]?000\s*(km|kms)\b/i.exec(t);
  return km ? `${Number(km[1])}k` : undefined;
}

/** A line's words, both languages. */
const wordsOf = (i: Pick<OrderItem, 'titleEn' | 'titleRu'>): string => [i.titleEn, i.titleRu].filter(Boolean).join(' / ');

const OIL_CHANGE = /\b(engine|motor)\s*oil|\boil\s*(change|service|replacement|and\s*filter|&\s*filter|\+\s*filter)|\bchange\s*(engine\s*)?oil|\b(oil|lube)\s*job\b|\bservice\s*\d{1,2}\s*k\b|\b\d{1,2}\s*k\s*(km\s*)?service|\bminor\s*service|замен\w*\s*(моторн\w*\s*)?масл|моторн\w*\s*масл/i;
/** Not an oil change: the oil cooler, a seal, a leak, another oil. */
const NOT_OIL = /\boil\s*(cooler|seal|leak\w*|pump|pressure|pan|sensor|cap|level|line|hose|gasket|filter\s*housing)|\b(gear|gearbox|transmission|atf|brake|diff\w*|power\s*steering|steering|shock|compressor|hydraulic)\s*oil|\bleak|сальник|прокладк|поддон|течь|коробк|трансмисс|гур/i;
const NO_FILTER = /\b(without|w\/o|no|excl\w*)\s*(oil\s*)?filter|\boil\s*only\b|без\s*фильтр/i;
const OIL_FILTER = /\boil\s*filter|масл\w*\s*фильтр|фильтр\w*\s*масл/i;
const GEAR = /\batf\b|\bcvt\s*(oil|fluid)|\b(gear|gearbox|transmission|diff\w*|axle|transfer\s*case)\s*(oil|fluid)|масл\w*\s*(в\s*)?коробк|трансмиссионн/i;
const NOT_GEAR = /\b(oil|fluid)\s*cooler|\bfilter\b|\bseal|\bleak|\bpump|\bpan\b|\bgasket|\bsensor|\bsolenoid|фильтр|сальник|прокладк/i;
const COOLANT = /\bcoolant|\banti[\s-]?freeze|\bradiator\s*(flush|water|fluid)|антифриз|охлаждающ\w*\s*жидк/i;
const NOT_COOLANT = /\bcoolant\s*(pipe|hose|tank|bottle|leak\w*|sensor|temp\w*|reservoir|pump|cap)|\bleak|\bhose|\bpipe|патрубок|бачок|датчик/i;
const BRAKE_FLUID = /\bbrake\s*(fluid|oil)\b|\bdot\s*-?\s*[345]\b|тормозн\w*\s*жидк/i;
const AIR_FILTER = /\bair\s*(filter|cleaner|element)\b|воздушн\w*\s*фильтр/i;
const CABIN_FILTER = /\b(ac|a\/c|cabin|pollen|aircon)\s*(air\s*)?filter\b|салонн\w*\s*фильтр|фильтр\w*\s*салона/i;
const FUEL_FILTER = /\b(fuel|diesel|petrol)\s*filter\b|топливн\w*\s*фильтр/i;
const NOT_FILTER = /\bhousing|\bcover|\bcap\b|\bdrier|\bdryer|\bbox\b|корпус|крышк/i;

/** What a line uses off the shelf: a role, and how much when the line itself says it (a part line's pieces, its litres). */
export interface ShelfNeed {
  role: ShelfRole;
  /** Pieces of a filter, litres of a line in litres; none — the app's (the car's, the model's, one can). */
  qty?: number;
}

/** A line that could use the shelf: a line of work or a part, not the labour charge, not the customer's own part, not taken by «Взять». */
function couldUse(i: OrderItem): boolean {
  if (i.kind !== 'labor' && i.kind !== 'part') return false;
  if (i.customerSupplied || i.fromStock || i.follow) return false;
  const w = wordsOf(i);
  return !!w.trim() && !isLabourCharge(i.titleEn ?? '') && !isLabourCharge(i.titleRu ?? '');
}

/**
 * The litres a line's description says («4LTR 5W30», v1.80: the oil photo's words — domain/groupPhotos.ts): the line's own litres
 * when it is not counted in litres.
 */
function detailLitres(i: Pick<OrderItem, 'detail'>): number | undefined {
  const m = /(?:^|[^\d.,])(\d{1,2}(?:[.,]\d{1,2})?)\s*(?:l|lt|ltr|ltrs|litre|litres|liter|liters)(?![a-z])/i.exec(i.detail ?? '');
  const n = m ? Number(m[1].replace(',', '.')) : 0;
  return n > 0 && n <= 40 ? n : undefined;
}

/** The roles a line's own words say (no other lines looked at). */
function rolesOfLine(i: OrderItem): ShelfNeed[] {
  const w = ` ${wordsOf(i)} `;
  const out: ShelfNeed[] = [];
  const litres = (role: ShelfRole) => (i.unit === 'l' && i.qty > 0 ? i.qty : (detailLitres(i) ?? i.ownCost?.find((c) => c.role === role)?.qty));
  /** A role in litres, with as many as the line says (or its card was told — v1.150). */
  const pour = (role: ShelfRole): ShelfNeed => {
    const qty = litres(role);
    return { role, ...(qty ? { qty } : {}) };
  };
  const pieces = i.kind === 'part' && i.qty > 0 ? i.qty : 1;
  const filter = (re: RegExp) => re.test(w) && !NOT_FILTER.test(w);
  if (filter(OIL_FILTER) && !(i.kind === 'labor' && OIL_CHANGE.test(w.replace(OIL_FILTER, '')))) out.push({ role: 'oilFilter', qty: pieces });
  else if (OIL_CHANGE.test(w) && !NOT_OIL.test(w)) {
    out.push(pour('engineOil'));
    // An oil change takes its filter (the garage's «ENGINE OIL CHANGE + FILTER»), unless it says not; an oil sold alone does not.
    if (i.kind === 'labor' && !NO_FILTER.test(w)) out.push({ role: 'oilFilter', qty: 1 });
  }
  if (GEAR.test(w) && !NOT_GEAR.test(w)) out.push(pour('gearOil'));
  if (COOLANT.test(w) && !NOT_COOLANT.test(w)) out.push(pour('coolant'));
  if (BRAKE_FLUID.test(w)) out.push(pour('brakeFluid'));
  if (filter(CABIN_FILTER)) out.push({ role: 'cabinFilter', qty: pieces });
  else if (filter(AIR_FILTER)) out.push({ role: 'airFilter', qty: pieces });
  if (filter(FUEL_FILTER)) out.push({ role: 'fuelFilter', qty: pieces });
  return out;
}

/** Bought for the job: from a supplier, outside, or with a purchase price of its own. */
const ownBuy = (i: Pick<OrderItem, 'kind' | 'supplierId' | 'outsource' | 'costPriceFils'>): boolean => (i.costPriceFils ?? 0) > 0 || !!i.outsource || (i.kind === 'part' && !!i.supplierId);

/** A position that is about the oil or the filter, not the thing itself: its seal, cooler, hose, housing. */
const PART_OF =
  /\b(seal|gasket|hose|pipe|cooler|pump|pan|sump|sensor|switch|cap|tank|reservoir|washer|plug|bolt|line|housing|cover|filter|strainer|belt|solenoid|valve|thermostat|flange|dipstick|gauge|mount)s?\b|сальник|прокладк|патруб|шланг|трубк|радиатор|насос|поддон|датчик|бачок|крышк|корпус|пробк|фильтр|ремень|ремня|клапан|соленоид|термостат|фланец|щуп/i;
const FILTER_PART = /\b(housing|cover|cap|drier|dryer|box|hose|pipe|duct)s?\b|корпус|крышк|патруб|шланг/i;
const NOT_ITSELF: Record<ShelfRole, RegExp> = { engineOil: PART_OF, gearOil: PART_OF, coolant: PART_OF, brakeFluid: PART_OF, oilFilter: new RegExp(`${FILTER_PART.source}|\\b(gear|gearbox|transmission|atf|cvt)\\b|коробк`, 'i'), airFilter: FILTER_PART, cabinFilter: FILTER_PART, fuelFilter: FILTER_PART };

/** The roles the job's receipts bought (v1.140, №27): by their positions' names; what of a receipt went onto the shelf itself (`onShelf`: the expense — the roles) — not. */
export function boughtRoles(expenses: Pick<Expense, 'id' | 'splitId' | 'lines' | 'note' | 'receiptMediaId' | 'voidedAt'>[], onShelf: ReadonlyMap<string, ReadonlySet<ShelfRole>>): Set<ShelfRole> {
  const out = new Set<ShelfRole>();
  for (const e of expenses) {
    if (e.voidedAt) continue;
    // (Paid in parts — one receipt: put on the shelf from any of them.)
    const paper = expenses.filter((x) => (x.splitId ?? x.id) === (e.splitId ?? e.id));
    for (const l of paperOf(e).lines) {
      const role = roleOf(l.name);
      if (role && !NOT_ITSELF[role].test(l.name) && !paper.some((x) => onShelf.get(x.id)?.has(role))) out.add(role);
    }
  }
  return out;
}

/**
 * What a line took off the shelf cost, with VAT (v1.140): the product's price then, else today's (`costs`), else the one typed in the line's card
 * for a product without a price (v1.150); one with a purchase price of its
 * own — in it already; one the app took by itself, though a receipt of the job bought it (`bought`: recorded after «Готово») — in that receipt.
 */
export function shelfCost(i: OrderItem, costs?: ReadonlyMap<string, number>, bought?: ReadonlySet<ShelfRole>): number {
  if (!i.shelf?.length || !holdsShelf(i) || (i.costPriceFils ?? 0) > 0) return 0;
  return i.shelf.reduce((s, u) => s + (u.id && u.out && (u.by === 'hand' || !bought?.has(u.role)) ? itemCostPaid({ kind: 'part', qty: u.qty, costPriceFils: u.costFils ?? costs?.get(u.id) ?? i.ownCost?.find((c) => c.role === u.role)?.costFils ?? 0, vatRateBp: i.vatRateBp }) : 0), 0);
}

/** What a line is to the shelf by its own words (v1.80, domain/groupPhotos.ts: the job's oil change, its gear oil). */
export function lineRoles(i: OrderItem): ShelfRole[] {
  return rolesOfLine(i).map((n) => n.role);
}

/**
 * What a job's line uses off the shelf. A role another line of the job carries as a line of its own («OIL FILTER» beside «OIL
 * CHANGE») is that line's, not taken twice — the customer's own oil and one off «Взять» too (v1.140). What was bought for the job — from a
 * supplier, with a purchase price of its own, on a receipt (`bought`) — is not off the shelf.
 */
export function needsOf(i: OrderItem, lines: OrderItem[], bought?: ReadonlySet<ShelfRole>): ShelfNeed[] {
  if (!couldUse(i)) return [];
  if (ownBuy(i)) return rolesOfLine(i).filter((n) => !!keptUse(i, n.role));
  // (v1.140: what a receipt on the job bought is not taken off the shelf as well — unless picked by hand)
  const own = rolesOfLine(i).filter((n) => !bought?.has(n.role) || !!keptUse(i, n.role));
  if (!own.length || i.kind !== 'labor') return own;
  // A service's role that a part line of the job is about: the part line's.
  const others = new Set(
    lines
      .filter((o) => o.id !== i.id && o.kind === 'part' && !o.follow)
      .flatMap(rolesOfLine)
      .map((n) => n.role),
  );
  return own.filter((n) => !others.has(n.role));
}

/** One use the garage's lines made of the shelf — the history the app learns from (each line's uses that went out). */
export interface ShelfPast {
  role: ShelfRole;
  id: string;
  qty: number;
  /** When it went (the invoice's moment). */
  at: string;
  vehicleId?: string;
  make?: string;
  model?: string;
  /** The line's words («ENGINE OIL CHANGE + FILTER (10K)»). */
  words: string;
}

/** The car a job is for. */
export interface ShelfCar {
  vehicleId?: string;
  make?: string;
  model?: string;
}

/** Where a planned use's product came from: by hand, taken at the invoice, this car, the model, the oil change's own, made for the car, the only one; none — the manager picks it. */
export type ShelfFrom = 'hand' | 'out' | 'car' | 'model' | 'usual' | 'fit' | 'only' | 'none';
/** Where its litres came from: the line, by hand, taken, this car, the model; `pack` — one can, asked. */
export type LitresFrom = 'line' | 'hand' | 'out' | 'car' | 'model' | 'pack';

export interface PlannedUse {
  lineId: string;
  role: ShelfRole;
  /** The product; none — not picked (`from: 'none'`) or not off the shelf by hand (`off`). */
  id?: string;
  qty: number;
  from: ShelfFrom;
  litres?: LitresFrom;
  /** The manager said: not off the shelf. */
  off?: true;
  /** Off the shelf already (the invoice went), at this cost of one. */
  out?: string;
  costFils?: number;
  /** Who said the kept use (`hand` — the manager). */
  by?: 'app' | 'hand';
}

const same = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
const sameModel = (p: Pick<ShelfPast, 'make' | 'model'>, car: ShelfCar) => same(p.make, car.make) && same(p.model, car.model);
const newest = (a: { at: string }, b: { at: string }) => b.at.localeCompare(a.at);

/** The product most of these uses were, the newest when as many. */
function mostOf(list: ShelfPast[]): string | undefined {
  const n = new Map<string, { k: number; at: string }>();
  for (const p of list) {
    const was = n.get(p.id);
    n.set(p.id, { k: (was?.k ?? 0) + 1, at: was && was.at > p.at ? was.at : p.at });
  }
  return [...n.entries()].sort((a, b) => b[1].k - a[1].k || b[1].at.localeCompare(a[1].at))[0]?.[0];
}

/** A filter made for this car: its make and model (as picked or as its name says), or the line's own number. */
function madeFor(p: StockPart, car: ShelfCar, line: OrderItem): boolean {
  if (pnKeys(p.partNumber).length && pnKeys(line.partNumber).length) return samePn(p.partNumber, line.partNumber);
  const c = stockCar(p);
  return !!c.make && !!c.model && same(c.make, car.make) && same(c.model, car.model);
}

/** The product for a role of a line: by the car's and the model's history, else as said in the header. */
export function pickProduct(
  role: ShelfRole,
  line: OrderItem,
  car: ShelfCar,
  products: StockPart[],
  past: ShelfPast[],
): { id?: string; from: ShelfFrom } {
  // The line names the grade («ENGINE OIL 5W-30»), or its description does (v1.80: «4LTR 5W30» off the oil's photo): only those — none of
  // that grade, none at all (v1.150).
  const list = fitGrade(role, line, products.filter((p) => p.role === role && !p.goneAt));
  if (!list.length) return { from: 'none' };
  const byId = new Map(list.map((p) => [p.id, p]));
  // (A use whose own line said another grade teaches nothing: it was the wrong oil — v1.150.)
  const right = (p: ShelfPast) => {
    const said = inLitres(role) ? gradeFor(role, p.words) : undefined;
    return !said || productGrade(byId.get(p.id)!) === said;
  };
  const mine = past.filter((p) => p.role === role && byId.has(p.id) && right(p)).sort(newest);
  const car1 = car.vehicleId ? mine.find((p) => p.vehicleId === car.vehicleId) : undefined;
  if (car1) return { id: car1.id, from: 'car' };
  const model1 = car.make && car.model ? mine.find((p) => sameModel(p, car)) : undefined;
  if (model1) return { id: model1.id, from: 'model' };
  if (!inLitres(role)) {
    const made = list.filter((p) => madeFor(p, car, line));
    if (made.length === 1) return { id: made[0].id, from: 'fit' };
    return { from: 'none' };
  }
  // A gearbox fluid whose grade nobody said: only what this car or its model had — the garage's usual one may be for another box (v1.150).
  if (role === 'gearOil' && !lineGrade(role, line)) return { from: 'none' };
  // An oil: what went with the same interval («10K»), else the garage's usual for this role.
  const every = intervalOf(wordsOf(line));
  const byEvery = every ? mostOf(mine.filter((p) => intervalOf(p.words) === every)) : undefined;
  if (byEvery) return { id: byEvery, from: 'usual' };
  if (role !== 'engineOil' || !every) {
    const usual = mostOf(mine);
    if (usual) return { id: usual, from: 'usual' };
  }
  if (list.length === 1) return { id: list[0].id, from: 'only' };
  return { from: 'none' };
}

/** The litres of a role for this car: this car's last, else the model's last. */
export function litresFor(role: ShelfRole, car: ShelfCar, past: ShelfPast[]): { qty: number; from: 'car' | 'model' } | undefined {
  const mine = past.filter((p) => p.role === role && p.qty > 0).sort(newest);
  const c = car.vehicleId ? mine.find((p) => p.vehicleId === car.vehicleId) : undefined;
  if (c) return { qty: c.qty, from: 'car' };
  const m = car.make && car.model ? mine.find((p) => sameModel(p, car)) : undefined;
  return m ? { qty: m.qty, from: 'model' } : undefined;
}

/** A role's use as the line keeps it (by hand, or taken at its invoice). */
const keptUse = (i: OrderItem, role: ShelfRole): ShelfUse | undefined => i.shelf?.find((u) => u.role === role);

/**
 * What each line of a job uses off the shelf — `lines` the job's lines (the ones that count are planned), the products of the
 * standing stock, the history of uses. A role no product of the shelf is for — nothing (the garage does not keep it).
 */
export function planJob(lines: OrderItem[], car: ShelfCar, products: StockPart[], past: ShelfPast[], bought?: ReadonlySet<ShelfRole>): PlannedUse[] {
  const live = liveLines(lines);
  return live.flatMap((i) => planLine(i, live, car, products, past, bought));
}

/** One line of the job's plan (`live` — the lines that count). */
export function planLine(i: OrderItem, live: OrderItem[], car: ShelfCar, products: StockPart[], past: ShelfPast[], bought?: ReadonlySet<ShelfRole>): PlannedUse[] {
  const shelf = products.filter((p) => p.role && !p.goneAt);
  const roles = new Set(shelf.map((p) => p.role!));
  const out: PlannedUse[] = [];
  const needs = needsOf(i, live, bought);
  // A use by hand or taken stays, even if the line's words no longer say it (the manager's word).
  const kept = (i.shelf ?? []).filter((u) => !needs.some((n) => n.role === u.role));
  for (const u of kept) out.push(planKept(i, u));
  for (const n of needs) {
    const k = keptUse(i, n.role);
    if (k) {
      out.push(planKept(i, k));
      continue;
    }
    if (!roles.has(n.role)) continue;
    // The line says its grade, and all the shelf has of the role is of others — it is not kept here, as a role with nothing (v1.150).
    const ofRole = shelf.filter((p) => p.role === n.role);
    if (inLitres(n.role) && lineGrade(n.role, i) && !fitGrade(n.role, i, ofRole).length && ofRole.every(productGrade)) continue;
    const pick = pickProduct(n.role, i, car, shelf, past);
    const product = pick.id ? shelf.find((p) => p.id === pick.id) : undefined;
    let qty = n.qty;
    let litres: LitresFrom | undefined;
    if (inLitres(n.role)) {
      if (qty) litres = 'line';
      else {
        const l = litresFor(n.role, car, past);
        if (l) ((qty = l.qty), (litres = l.from));
        else ((qty = product?.packL ?? 4), (litres = 'pack'));
      }
    }
    out.push({ lineId: i.id, role: n.role, ...(pick.id ? { id: pick.id } : {}), qty: roundQty(qty ?? 1), from: pick.from, ...(litres ? { litres } : {}) });
  }
  return out;
}

function planKept(i: OrderItem, u: ShelfUse): PlannedUse {
  return {
    lineId: i.id,
    role: u.role,
    ...(u.id ? { id: u.id } : { off: true as const }),
    qty: u.qty,
    from: u.out ? 'out' : 'hand',
    ...(inLitres(u.role) ? { litres: u.out ? ('out' as const) : ('hand' as const) } : {}),
    ...(u.out ? { out: u.out } : {}),
    ...(u.out && u.costFils !== undefined ? { costFils: u.costFils } : {}),
    by: u.by,
  };
}

/** The uses to keep on a line when its invoice goes out at `at`: each planned one with a product, off the shelf now. */
export function usesAtInvoice(plan: PlannedUse[], lineId: string, at: string): ShelfUse[] {
  return plan
    .filter((u) => u.lineId === lineId && (u.id || u.off))
    .map((u) => ({
      role: u.role,
      ...(u.id ? { id: u.id } : {}),
      qty: u.qty,
      by: u.by ?? (u.from === 'hand' || u.off ? ('hand' as const) : ('app' as const)),
      ...(u.id ? { out: u.out ?? at } : {}),
      ...(u.id && u.costFils !== undefined ? { costFils: u.costFils } : {}),
    }));
}

/** A line that still holds what it took off the shelf: not refused, not cancelled (deleted — it is gone with its uses). */
export function holdsShelf(i: Pick<OrderItem, 'approvalState'>): boolean {
  return i.approvalState !== 'declined' && i.approvalState !== 'cancelled';
}

/** Litres or pieces of a product the jobs' live lines took off the shelf (their invoices went). */
export function shelfUsed(part: Pick<StockPart, 'id'>, lines: Pick<OrderItem, 'shelf' | 'approvalState'>[]): number {
  let n = 0;
  for (const i of lines) {
    if (!holdsShelf(i)) continue;
    for (const u of i.shelf ?? []) if (u.id === part.id && u.out) n += u.qty;
  }
  return roundQty(n);
}

/** What came onto the shelf: the product's first amount and its moves (arrivals, counts). */
export function shelfCame(part: Pick<StockPart, 'id' | 'qty'>, moves: Pick<StockMove, 'stockId' | 'qty'>[]): number {
  return roundQty(moves.reduce((n, m) => n + (m.stockId === part.id ? m.qty : 0), part.qty));
}

/**
 * What is left of a product: what came less what the jobs took (by the lines' uses — and a one-off taken by «Взять», as v1.24).
 * Never below nothing — a shelf counted short says so at its next count.
 */
export function shelfLeft(
  part: Pick<StockPart, 'id' | 'qty' | 'goneAt'>,
  lines: Pick<OrderItem, 'shelf' | 'approvalState' | 'fromStock' | 'procurementStatus'>[],
  moves: Pick<StockMove, 'stockId' | 'qty'>[],
): number {
  if (part.goneAt) return 0;
  return Math.max(0, roundQty(shelfCame(part, moves) - shelfUsed(part, lines) - stockTaken(part, lines)));
}

/** Fewer days left than this — «заканчивается» (the owner: «хватит на 5 дней — пора заказать»). */
export const LOW_DAYS = 7;
/** How far back the pace is measured. */
export const PACE_DAYS = 28;
const DAY = 86_400_000;

export interface ShelfPace {
  /** Litres or pieces a day (the last four weeks, or since the product came when later — not under a week). */
  perDay: number;
  /** Days the shelf lasts at that pace; none — it is not used. */
  days?: number;
  /** The least to keep: set by hand, else a week of use. */
  least?: number;
  byHand: boolean;
  low: boolean;
}

/**
 * How fast a product goes and whether it runs low: its uses that went out within `PACE_DAYS` (and since it came onto the shelf —
 * a product a week old is not measured over a month).
 */
export function shelfPace(
  part: Pick<StockPart, 'id' | 'createdAt' | 'minQty' | 'role'>,
  left: number,
  uses: { qty: number; at: string }[],
  now: string,
): ShelfPace {
  const t = Date.parse(now);
  const since = Math.max(t - PACE_DAYS * DAY, Math.min(Date.parse(part.createdAt), t - 7 * DAY));
  const went = uses.filter((u) => Date.parse(u.at) >= since && Date.parse(u.at) <= t).reduce((n, u) => n + u.qty, 0);
  const span = Math.max(7, (t - since) / DAY);
  const perDay = went / span;
  const days = perDay > 0 ? left / perDay : undefined;
  const byHand = part.minQty !== undefined;
  // a week of use — litres to a tenth up, pieces whole up
  const least = byHand ? part.minQty : perDay > 0 ? (inLitres(part.role) ? roundQty(Math.ceil(perDay * LOW_DAYS * 10) / 10) : Math.ceil(perDay * LOW_DAYS)) : undefined;
  const low = left <= 0 || (least !== undefined && left <= least);
  return { perDay, ...(days !== undefined ? { days } : {}), ...(least !== undefined ? { least } : {}), byHand, low };
}

/** Each product's uses that went out, with their moments (for the pace). */
export function usesOf(lines: Pick<OrderItem, 'shelf' | 'approvalState'>[]): Map<string, { qty: number; at: string }[]> {
  const out = new Map<string, { qty: number; at: string }[]>();
  for (const i of lines) {
    if (!holdsShelf(i)) continue;
    for (const u of i.shelf ?? []) if (u.id && u.out) out.set(u.id, [...(out.get(u.id) ?? []), { qty: u.qty, at: u.out }]);
  }
  return out;
}

/** Whole cans and the litres of the open one («3 канистры + 2.5 л»): `cans` whole, `rest` litres. */
export function cansOf(litres: number, packL?: number): { cans: number; rest: number } | undefined {
  if (!packL || packL <= 0) return undefined;
  const cans = Math.floor((litres + 1e-6) / packL);
  return { cans, rest: roundQty(litres - cans * packL) };
}

/** A product's name as the shelf shows it: its brand before it when the name does not say it. */
export function shelfName(p: Pick<StockPart, 'name' | 'brand'>): string {
  const name = lineName(p.name.trim());
  if (!p.brand || name.toUpperCase().includes(p.brand.toUpperCase())) return name;
  return `${lineName(p.brand)} ${name}`;
}

/** A product in a few words for a job's line («HAVOLINE 5W-30», «WIX WL7200»). */
export function shelfShort(p: Pick<StockPart, 'name' | 'brand' | 'grade' | 'role' | 'partNumber' | 'packL'>): string {
  const name = lineName(p.name.trim());
  if (inLitres(p.role)) {
    const grade = p.grade ?? gradeOf(name);
    const brand = p.brand ? lineName(p.brand) : undefined;
    // (A fluid's kind stands in its name already — «TOYOTA ATF WS».)
    if (!brand && !viscosityOf(name) && gradeOf(name)) return name.replace(/\b\d+(?:[.,]\d+)?\s*(L|LT|LTR|LTRS|LITRES?|LITERS?)\b/i, '').replace(/\s+/g, ' ').trim() || name;
    return [brand ?? name.replace(/\b\d{1,2}\s*W\s*-?\s*\d{2,3}\b/i, '').replace(/\b\d+(?:[.,]\d+)?\s*(L|LT|LTR|LTRS|LITRES?|LITERS?)\b/i, '').trim(), grade].filter(Boolean).join(' ') || name;
  }
  return [p.brand ? lineName(p.brand) : undefined, p.partNumber].filter(Boolean).join(' ') || name;
}

/** Litres or pieces as a number to show: «4.5», «12». */
export const qtyText = (n: number): string => String(roundQty(n));
