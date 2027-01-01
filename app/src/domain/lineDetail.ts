/*
 * A line's description (v1.19.4, the owner: «добавить описание для каждой детали и позиции: б/у — срок гарантии; копия, не
 * оригинал… сейчас пишу это прямо в названии — это неграмотно; в инвойсах грамотно разместить, общий дизайн не менять»).
 * `OrderItem.detail` — a few words under the line's name, in English as the documents are: what the part is (genuine, a copy, used)
 * and its warranty, and anything typed. Picked by chips (one of each group), typed freely, or taken out of the name where it was
 * written («BRAKE PADS USED 3 MONTHS WARRANTY» → «BRAKE PADS» + «Used · Warranty 3 months»). Pure.
 */

export type DetailGroup = 'kind' | 'warranty';

/** The chips: what the part is, and its warranty — one of each. */
export const DETAIL_CHIPS: Record<DetailGroup, { key: string; en: string }[]> = {
  kind: [
    { key: 'genuine', en: 'Genuine' },
    // v1.24.2, the owner: «убрать упоминание не оригинал» — «Aftermarket» says it (v1.19.4–v1.24.1: «Aftermarket (not original)»)
    { key: 'copy', en: 'Aftermarket' },
    { key: 'used', en: 'Used' },
  ],
  warranty: [
    { key: 'w1', en: 'Warranty 1 month' },
    { key: 'w3', en: 'Warranty 3 months' },
    { key: 'w6', en: 'Warranty 6 months' },
    { key: 'w12', en: 'Warranty 1 year' },
    { key: 'w0', en: 'No warranty' },
  ],
};

const SEP = ' · ';
/**
 * A description in capitals (v1.33, the owner: «описания позиций должны быть всегда заглавными») — as the lines' names are
 * (`lineName`): kept so, and shown, sent and printed so — also those typed before (a version or an invoice keeps its record; it is
 * shown in capitals).
 */
export function detailCaps(detail: string | undefined): string | undefined {
  const d = (detail ?? '').trim();
  return d ? d.toLocaleUpperCase('en') : undefined;
}
/** The copy chip's words of v1.19.4–v1.24.1, still on lines made then. */
const OLD_COPY = /aftermarket\s*\(\s*not\s+original\s*\)/gi;
/**
 * A line's description as it is shown, sent and put on a new quote or invoice now: the old copy chip's words — «Aftermarket»
 * (v1.24.2); the rest as typed; all in capitals (v1.33). What was sent or issued before keeps its own words (the versions and
 * invoices do not change) — shown in capitals (`detailCaps`).
 */
export function tidyDetail(detail: string | undefined): string | undefined {
  return detailCaps((detail ?? '').replace(OLD_COPY, 'Aftermarket'));
}
const split = (detail: string | undefined) =>
  (detail ?? '')
    .split(/\s*·\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
const chipOf = (part: string) => {
  for (const g of Object.keys(DETAIL_CHIPS) as DetailGroup[]) {
    const c = DETAIL_CHIPS[g].find((x) => x.en.toLowerCase() === (tidyDetail(part) ?? '').toLowerCase());
    if (c) return { group: g, key: c.key };
  }
  return undefined;
};

/** Which chip of each group the description has now. */
export function detailChips(detail: string | undefined): Partial<Record<DetailGroup, string>> {
  const out: Partial<Record<DetailGroup, string>> = {};
  for (const p of split(detail)) {
    const c = chipOf(p);
    if (c) out[c.group] = c.key;
  }
  return out;
}

/** The description with a group's chip set (or taken off — `key` null): the kind first, the warranty next, the words typed after. */
export function withChip(detail: string | undefined, group: DetailGroup, key: string | null): string {
  const parts = split(detail);
  const chips = detailChips(detail);
  const rest = parts.filter((p) => !chipOf(p));
  const now = { ...chips, [group]: key ?? undefined };
  const chip = (g: DetailGroup) => DETAIL_CHIPS[g].find((c) => c.key === now[g])?.en;
  return [chip('kind'), chip('warranty'), ...rest].filter(Boolean).join(SEP).toLocaleUpperCase('en');
}

/** v1.33: the description is the chips' words alone («USED · WARRANTY 3 MONTHS») — nothing for the AI to put right. */
export function onlyChips(detail: string | undefined): boolean {
  const parts = split(detail);
  return parts.length > 0 && parts.every((p) => !!chipOf(p));
}

/** A description as kept: spaces tidied, in capitals, at most 160 characters; empty — none. */
export function cleanDetail(detail: string | undefined): string | undefined {
  const d = (tidyDetail(detail) ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
  return d || undefined;
}

/* Whole words in any script (the regex word boundary knows Latin letters only): bounded by letters and digits of every alphabet. */
const WORDS_KIND: [RegExp, string][] = [
  [/(?<![\p{L}\p{N}])(?:USED|2ND\s*HAND|SECOND\s*HAND|Б\s*\/\s*У|Б\.У\.?)(?![\p{L}\p{N}])/iu, 'used'],
  [/(?<![\p{L}\p{N}])(?:COPY|AFTER\s*-?\s*MARKET|DUPLICATE|DUPL?|NON\s*-?\s*ORIGINAL|NOT\s+ORIGINAL|REPLICA|КОПИЯ|НЕ\s+ОРИГИНАЛ)(?![\p{L}\p{N}])/iu, 'copy'],
  [/(?<![\p{L}\p{N}])(?:GENUINE|ORIGINAL|ORG|OEM|ОРИГИНАЛ)(?![\p{L}\p{N}])/iu, 'genuine'],
];
/** «3 MONTHS WARRANTY», «WARRANTY 3 MONTHS», «WITH 1 YEAR WARRANTY», «ГАРАНТИЯ 3 МЕС», «NO WARRANTY» — whole words in any script. */
const WARRANTY =
  /(?<![\p{L}\p{N}])(?:(?:WITH\s+)?(\d{1,2})\s*(MONTHS?|MON|MTHS?|M|МЕС\p{L}*|DAYS?|ДН\p{L}*|ДЕН\p{L}*|YEARS?|YRS?|ГОД\p{L}*|ЛЕТ)\s*(?:OF\s+)?(?:WARRANTY|WARANTY|GUARANTEE|ГАРАНТИ\p{L}*)|(?:WARRANTY|WARANTY|GUARANTEE|ГАРАНТИ\p{L}*)\s*:?\s*(\d{1,2})\s*(MONTHS?|MON|MTHS?|M|МЕС\p{L}*|DAYS?|ДН\p{L}*|ДЕН\p{L}*|YEARS?|YRS?|ГОД\p{L}*|ЛЕТ)|NO\s+(?:WARRANTY|GUARANTEE)|БЕЗ\s+ГАРАНТИИ)(?![\p{L}\p{N}])/iu;
/** A warranty said in words as the chip it is: 1, 3, 6 months, a year (12 months) — another length as typed. */
function warrantyWords(n: number, unit: string): string {
  const u = unit.toUpperCase();
  if (/^(Y|ГОД|ЛЕТ)/.test(u)) return n === 1 ? 'Warranty 1 year' : `Warranty ${n} years`;
  if (/^(D|ДН)/.test(u)) return `Warranty ${n} ${n === 1 ? 'day' : 'days'}`;
  if (n === 12) return 'Warranty 1 year';
  return `Warranty ${n} ${n === 1 ? 'month' : 'months'}`;
}

/** A warranty said in words (v1.160): the very words, and its length in months — none when there is none or it is in days. */
export function warrantyIn(text: string | undefined): { said: string; months?: number } | undefined {
  const w = WARRANTY.exec(text ?? '');
  if (!w) return undefined;
  const n = Number(w[1] ?? w[3]);
  const u = (w[2] ?? w[4] ?? 'M').toUpperCase();
  if (!n || /^(D|ДН|ДЕН)/.test(u)) return { said: w[0] };
  return { said: w[0], months: /^(Y|ГОД|ЛЕТ)/.test(u) ? n * 12 : n };
}

/**
 * What the name says that belongs in the description: «BRAKE PADS USED 3 MONTHS WARRANTY» → `{ name: 'BRAKE PADS', detail: 'Used ·
 * Warranty 3 months' }`. Only what is sure (a whole word, a warranty with its length); nothing found — none. A name of nothing but
 * these words is left as it is.
 */
export function detailInName(name: string): { name: string; detail: string } | undefined {
  let rest = ` ${name} `;
  const found: string[] = [];
  for (const [re, key] of WORDS_KIND) {
    const m = re.exec(rest);
    if (!m) continue;
    rest = rest.replace(m[0], ' ');
    if (!found.some((f) => DETAIL_CHIPS.kind.some((c) => c.en === f))) found.push(DETAIL_CHIPS.kind.find((c) => c.key === key)!.en);
    break;
  }
  const w = WARRANTY.exec(rest);
  if (w) {
    rest = rest.replace(w[0], ' ');
    const n = Number(w[1] ?? w[3]);
    found.push(n ? warrantyWords(n, w[2] ?? w[4] ?? 'M') : 'No warranty');
  }
  if (!found.length) return undefined;
  const clean = rest
    .replace(/\(\s*\)|\[\s*\]/g, ' ')
    .replace(/\s*[-–—,/+&]\s*$/g, '')
    .replace(/^\s*[-–—,/+&]\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.replace(/[^\p{L}\p{N}]/gu, '').length < 2) return undefined;
  return { name: clean, detail: found.join(SEP).toLocaleUpperCase('en') };
}
