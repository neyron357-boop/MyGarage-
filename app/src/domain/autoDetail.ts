import { DETAIL_CHIPS, detailInName, detailChips, warrantyIn } from './lineDetail';
import type { OrderItem, PartOffer } from './types';

/*
 * The description a part's line gets by itself (v1.106, the owner's note №106: «автовставка описания в каждой позиции по ИИ»). What the
 * garage writes there by hand (its lines, read 21/12): «GENUINE», «AFTERMARKET», «AFTERMARKET - KYB BRAND», «AFTERMARKET · GERMANY
 * BRAND», «USED · WARRANTY …», «WARRANTY 1 YEAR» — what the part is, whose make, the brand's country, the warranty. The app knows it
 * off the supplier's offer on the line (its kind and brand — the rules of the answer, domain/supplierReply.ts) or the kind words typed
 * in its name (moved out of it, as the chip «Из названия» does); the garage's AI reads the rest off the supplier's own words (the
 * country, the warranty, a brand the rules do not know) — only words the message has. Nothing is made up: a part nobody said anything
 * of keeps an empty description. Pure.
 */

export type PartKind = 'oem' | 'aftermarket' | 'used';

/** The countries a supplier names a part's brand by, as the garage writes them. */
const COUNTRIES: [RegExp, string][] = [
  [/^(german|germany|germn|garman|deutsch)$/i, 'GERMANY'],
  [/^(japan|japanese|jpn|jp)$/i, 'JAPAN'],
  [/^(taiwan|tiwan|taiwn|tw)$/i, 'TAIWAN'],
  [/^(china|chinese|chn)$/i, 'CHINA'],
  [/^(korea|korean|kor)$/i, 'KOREA'],
  [/^(thailand|thai)$/i, 'THAILAND'],
  [/^(usa|american|america|us)$/i, 'USA'],
  [/^(turkey|turkish|turkiye)$/i, 'TURKEY'],
  [/^(india|indian)$/i, 'INDIA'],
  [/^(italy|italian)$/i, 'ITALY'],
  [/^(france|french)$/i, 'FRANCE'],
  [/^(spain|spanish)$/i, 'SPAIN'],
  [/^(uae|emirates)$/i, 'UAE'],
];
/** A country a word names, as the garage writes it; none — not a country. */
export function countryOf(word: string): string | undefined {
  const w = word.trim();
  return COUNTRIES.find(([re]) => re.test(w))?.[1];
}

/** A country named among a supplier's other words: a word of three letters and more («us» is not the USA). */
export function countryIn(note: string | undefined): string | undefined {
  const w = (note ?? '').split(/[^\p{L}]+/u).find((x) => x.length >= 3 && countryOf(x));
  return w ? countryOf(w) : undefined;
}

/** A country as it is read on a screen and in a message: «Korea», «UAE». */
export const countryWord = (c: string) => (c.length <= 3 ? c : c[0] + c.slice(1).toLowerCase());

/** Words that say what kind a part is, not whose: never a brand. */
const KIND_WORDS = /^(org|orig|orginal|original|genuine|gen|oem|oe|company|dup|dupl|dupli|duplicate|copy|aftermarket|afm|commercial|used|new|replacement|compatible|brand|brands|other)$/i;

/** A brand a supplier's offer names, as the description writes it: not a kind word, not a country, not the car's own make. */
export function brandOf(brand: string | undefined, make?: string): string | undefined {
  const b = (brand ?? '').replace(/\s+/g, ' ').trim();
  if (!b || b.length > 24 || !/\p{L}/u.test(b)) return undefined;
  if (KIND_WORDS.test(b) || countryOf(b)) return undefined;
  if (make && b.toLowerCase() === make.trim().toLowerCase()) return undefined;
  return b.toLocaleUpperCase('en');
}

/** The chip's words of a kind of part (domain/lineDetail.ts). */
const KIND_CHIP: Record<PartKind, string> = { oem: 'genuine', aftermarket: 'copy', used: 'used' };
const chipEn = (group: 'kind' | 'warranty', key: string) => DETAIL_CHIPS[group].find((c) => c.key === key)?.en;

/** A warranty in months, as the description says it: the chip's words for 1, 3, 6, 12; any other — as long as it is. */
function warrantyWords(months: number): string | undefined {
  if (!Number.isInteger(months) || months <= 0 || months > 60) return undefined;
  const chip = { 1: 'w1', 3: 'w3', 6: 'w6', 12: 'w12' }[months];
  if (chip) return chipEn('warranty', chip);
  return months % 12 === 0 ? `Warranty ${months / 12} years` : `Warranty ${months} months`;
}

/** What is known of a part, put in the garage's words: «AFTERMARKET · WARRANTY 6 MONTHS · KYB · JAPAN»; nothing known — none. */
export function detailWords(x: { kind?: PartKind; brand?: string; country?: string; months?: number }): string | undefined {
  const parts = [
    x.kind ? chipEn('kind', KIND_CHIP[x.kind]) : undefined,
    x.months ? warrantyWords(x.months) : undefined,
    x.brand,
    x.country ? (x.brand ? x.country : `${x.country} BRAND`) : undefined,
  ].filter((p): p is string => !!p);
  return parts.length ? parts.join(' · ').toLocaleUpperCase('en') : undefined;
}

/** The supplier's offer that is on the line: its supplier and its cost (the one the line was priced by first). */
export function lineOffer(i: Pick<OrderItem, 'offers' | 'supplierId' | 'costPriceFils' | 'costBy'>): PartOffer | undefined {
  const all = (i.offers ?? []).filter((o) => !o.na);
  const by = i.costBy && all.find((o) => o.id === i.costBy!.offer && o.costFils === i.costPriceFils);
  if (by) return by;
  if (!i.supplierId || !i.costPriceFils) return undefined;
  return all.find((o) => o.supplierId === i.supplierId && o.costFils === i.costPriceFils);
}

/** A line the app may give a description now: a part sold (not the customer's own), not refused or cancelled. */
export function describable(i: Pick<OrderItem, 'kind' | 'customerSupplied' | 'approvalState'>): boolean {
  return i.kind === 'part' && !i.customerSupplied && i.approvalState !== 'declined' && i.approvalState !== 'cancelled';
}

/** The description is the app's still (none, or the one it put and nobody changed): it may put one, or follow the offer. */
export function detailIsApps(i: Pick<OrderItem, 'detail' | 'autoDetail'>): boolean {
  const d = (i.detail ?? '').trim();
  if (i.autoDetail) return d.toLocaleUpperCase('en') === i.autoDetail.text.toLocaleUpperCase('en');
  return !d;
}

export interface AutoDetail {
  text: string;
  from: 'offer' | 'name';
  offer?: string;
  /** The name without the words moved into the description (`from: 'name'`, a draft only). */
  name?: string;
}

/**
 * What the app puts in a line's description by its own rules: the offer on the line (its kind when the supplier said it, its brand) —
 * else the kind and warranty words of its name (a draft: they move out of the name). `said` — what the garage's AI read off the
 * supplier's words for this offer (`ai` — checked by `aiDetailSaid`), laid over the rules'.
 */
export function autoDetailOf(
  i: Pick<OrderItem, 'kind' | 'customerSupplied' | 'approvalState' | 'offers' | 'supplierId' | 'costPriceFils' | 'costBy' | 'titleEn' | 'titleRu'>,
  make?: string,
  said?: { kind?: PartKind; brand?: string; country?: string; months?: number },
): AutoDetail | undefined {
  if (!describable(i)) return undefined;
  const offer = lineOffer(i);
  if (offer) {
    const kind = !offer.unsure ? offer.kind : said?.kind;
    let brand = brandOf(offer.brand, make);
    let country = offer.brand ? countryOf(offer.brand) : undefined;
    if (said?.brand && !brand) brand = brandOf(said.brand, make);
    if (!country) country = said?.country ?? countryIn(offer.note);
    // the car's own make's part is the original: its name is not a brand to say
    if (kind === 'oem' && brand && make && brand.toLowerCase() === make.toLowerCase()) brand = undefined;
    const text = detailWords({ kind, brand, country, months: said?.months ?? warrantyIn(offer.note)?.months });
    if (text) return { text, from: 'offer', offer: offer.id };
  }
  // the name's words — only a draft's name changes
  if (i.approvalState !== 'draft') return undefined;
  const name = i.titleEn || i.titleRu || '';
  const moved = detailInName(name);
  if (!moved) return undefined;
  return { text: moved.detail, from: 'name', name: moved.name };
}

/**
 * The kind a line's name says against the kind its description says (v1.106, the check of the lines): «BRAKE PADS ORIGINAL» with
 * «AFTERMARKET» under it — the customer reads two things. None — they agree, or one of them says no kind.
 */
export function kindClash(i: Pick<OrderItem, 'titleEn' | 'titleRu' | 'detail'>): { name: string; detail: string } | undefined {
  const inName = detailInName(i.titleEn || i.titleRu || '');
  const a = inName ? detailChips(inName.detail).kind : undefined;
  const b = detailChips(i.detail).kind;
  if (!a || !b || a === b) return undefined;
  const word = (k: string) => (chipEn('kind', k) ?? k).toLocaleUpperCase('en');
  return { name: word(a), detail: word(b) };
}

/** Letters and digits only, lower case — a word looked for in a message. */
const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const KIND_SAID: Record<string, PartKind> = { genuine: 'oem', original: 'oem', oem: 'oem', aftermarket: 'aftermarket', copy: 'aftermarket', used: 'used' };

/** Worth asking the AI of a supplier's words for a part: they name a country or a warranty — what the rules do not keep. */
export function wordsWorthAsking(text: string): boolean {
  const words = flat(text).split(' ');
  return words.some((w) => !!countryOf(w)) || /\b(warrant\w*|waranty|guarant\w*|grnt)\b/i.test(text);
}

/**
 * What the garage's AI said a supplier's message says of a part, kept only as far as the message says it (v1.106): the brand — a word
 * of the message; the country — one of the countries, named in the message; the warranty — its number in the message, by a warranty's
 * word; the kind — one of three. Anything else — dropped.
 */
export function aiDetailSaid(
  a: { kind?: unknown; brand?: unknown; country?: unknown; warranty?: unknown; sure?: unknown } | null | undefined,
  text: string,
  make?: string,
): { kind?: PartKind; brand?: string; country?: string; months?: number } | undefined {
  if (!a || typeof a !== 'object' || !(Number(a.sure) >= 0.6)) return undefined;
  const msg = ` ${flat(text)} `;
  const out: { kind?: PartKind; brand?: string; country?: string; months?: number } = {};
  const kind = KIND_SAID[String(a.kind ?? '').toLowerCase()];
  if (kind) out.kind = kind;
  const brand = brandOf(String(a.brand ?? ''), make);
  if (brand && msg.includes(` ${flat(brand)} `)) out.brand = brand;
  const c = countryOf(String(a.country ?? ''));
  if (c && msg.split(' ').some((w) => countryOf(w) === c)) out.country = c;
  const m = Number(a.warranty);
  if (Number.isInteger(m) && m > 0 && m <= 60 && /warrant|waranty|guarant|grnt/i.test(text)) {
    const n = m % 12 === 0 && m >= 12 ? [String(m), String(m / 12)] : [String(m)];
    const years = m % 12 === 0 && /\b(year|yr)s?\b/i.test(text);
    if (n.some((x) => msg.includes(` ${x} `)) || (m === 12 && /\b(one|1)\s*(year|yr)\b/i.test(text)) || years) out.months = m;
  }
  return Object.keys(out).length ? out : undefined;
}
