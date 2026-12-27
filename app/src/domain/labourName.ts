import { liveLines } from './flow';
import { byPosition, lineName } from './items';
import type { OrderItem } from './types';

/*
 * The labour charge named by the job's parts (v0.80, the owner: «чтобы Labor Charge, оплата труда, сформировалась
 * автоматически — название этого Labor Charge исходя из деталей, которые находятся в позициях»): a line of plain labour
 * words — «LABOR CHARGE», «LABOUR CHARGES», «ОПЛАТА ТРУДА» — says what it is for: «LABOR CHARGE: GEAR FILTER,
 * TRANSMISSION COOLER». It follows the parts while it is a draft (a part added, renamed, taken off); a name typed by hand
 * (`OrderItem.ownName`) stays as typed. Without AI: the parts' own names, in their order.
 */

/** Between the labour words and the parts. */
export const LABOUR_JOIN = ': ';

/** Plain labour words, nothing of what the work is (only these get the parts after them). */
const PLAIN = /^(?:(?:LABOU?R|LABOUER|LABOUT)(?: CHARGES?| COSTS?| FEES?)?|WORKMANSHIP|MAN ?HOURS?|ОПЛАТА ТРУДА|ТРУД|РАБОТА|РАБОТЫ)$/;

/** A name's labour words — what is before the parts. */
export const labourWords = (title: string): string => lineName(title.split(':')[0].trim());

/** A name of plain labour words, with or without the parts after them. */
export const plainLabour = (title: string): boolean => PLAIN.test(labourWords(title));

/** The labour words a typed charge begins with («LABOUR CHARGE FOR», «ОПЛАТА ТРУДА:»). */
const HEAD = /^(?:(?:LABOU?R|LABOUER|LABOUT)(?: (?:CHARGES?|COSTS?|FEES?))?|WORKMANSHIP|MAN ?HOURS?|ОПЛАТА ТРУДА|ТРУД|РАБОТА|РАБОТЫ)(?![A-ZА-ЯЁ0-9])\s*(?:FOR(?![A-Z])|ЗА(?![А-ЯЁ]))?\s*[:\-–—]*\s*/;

/**
 * What a labour charge typed by hand is for, in the manager's own words (v1.129, note №150): «LABOUR CHARGE FOR WIPER MOTOR», «WIPER
 * MOTOR» — «WIPER MOTOR». Plain labour words — nothing.
 */
export const workSaid = (text: string): string => lineName(text.trim()).replace(HEAD, '').trim();

/** What is left of «BEARING (ORIGINAL)» without its kind. */
const EMPTY_BRACKETS = /\s*\([\s,/·-]*\)/g;
/** Which kind of a part a name says (v0.90: an original and its copy side by side are one part to the labour charge). */
const KIND_WORDS = /\s*(?<![A-ZА-ЯЁ])(ORIGINAL|GENUINE|OEM|DUPLICATE|AFTERMARKET|COPY|ОРИГИНАЛ|КОПИЯ|ДУБЛИКАТ)(?![A-ZА-ЯЁ])/g;

/** A part's name without its kind («WHEEL BEARING (ORIGINAL)» — «WHEEL BEARING»). */
export const bareName = (name: string): string => name.replace(KIND_WORDS, '').replace(EMPTY_BRACKETS, '').trim();

/** The job's parts by name, in the lines' order, each once (the language asked, else the other). */
export function partNames(items: OrderItem[], lang: 'en' | 'ru'): string[] {
  const out: string[] = [];
  const parts = liveLines(items)
    .filter((i) => i.kind === 'part')
    .sort(byPosition);
  for (const p of parts) {
    const name = bareName(lineName(((lang === 'ru' ? p.titleRu || p.titleEn : p.titleEn || p.titleRu) ?? '').trim()));
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

/**
 * The version of the AI's question its words were said by (v1.87, note #66: the work in a few words, not the parts listed — the
 * server's `P.labour`, answered with `v`). Words of an older one stand until the draft is asked again.
 */
export const LABOUR_AI_V = 2;

/** The parts a labour charge's AI words were said for (v0.86): the same parts — the same words. */
export const partsKey = (items: OrderItem[]): string => partNames(items, 'en').join('|');

/** A key written before v1.114 has the empty brackets in it («RIGHT WHEEL BEARING ()»): the same parts. */
const bareKey = (key: string): string => [...new Set(key.split('|').map((n) => n.replace(EMPTY_BRACKETS, '').trim()).filter(Boolean))].join('|');

/**
 * The words the AI said for these parts (v0.86): «LABOR CHARGE: REPLACE FRONT BRAKE PADS & DISCS» — while the parts are
 * the ones it said them for; else none (the parts' own names until it says them anew).
 */
export const aiLabourTitle = (i: Pick<OrderItem, 'labourAi'>, title: string, key: string): string | undefined =>
  i.labourAi?.text && bareKey(i.labourAi.parts) === key ? `${labourWords(title)}${LABOUR_JOIN}${i.labourAi.text}` : undefined;

/** The labour charge's name with these parts: its words, then the parts («LABOR CHARGE: GEAR FILTER, OIL SEAL»). */
export const labourName = (title: string, parts: string[]): string => (parts.length ? `${labourWords(title)}${LABOUR_JOIN}${parts.join(', ')}` : labourWords(title));

/** Named by the parts: work done here, of plain labour words, a draft, not named by hand. */
export const namedByParts = (i: OrderItem): boolean => i.kind === 'labor' && !i.outsource && i.approvalState === 'draft' && !i.ownName && plainLabour(i.titleEn || i.titleRu || '');

/** What changes: each labour charge named by the parts whose name is not what the parts say now. */
export function labourRenames(items: OrderItem[]): { id: string; patch: Pick<OrderItem, 'titleEn' | 'titleRu'> }[] {
  const out: { id: string; patch: Pick<OrderItem, 'titleEn' | 'titleRu'> }[] = [];
  const key = partsKey(items);
  for (const i of items) {
    if (!namedByParts(i)) continue;
    const patch: Pick<OrderItem, 'titleEn' | 'titleRu'> = {};
    if (i.titleEn && plainLabour(i.titleEn)) {
      // The AI's words for these very parts (v0.86), else the parts' own names.
      const next = aiLabourTitle(i, i.titleEn, key) ?? labourName(i.titleEn, partNames(items, 'en'));
      if (next !== i.titleEn) patch.titleEn = next;
    }
    if (i.titleRu && plainLabour(i.titleRu)) {
      const next = labourName(i.titleRu, partNames(items, 'ru'));
      if (next !== i.titleRu) patch.titleRu = next;
    }
    if (patch.titleEn !== undefined || patch.titleRu !== undefined) out.push({ id: i.id, patch });
  }
  return out;
}

/**
 * A labour charge's name changed by a person: kept as typed (`ownName`) — unless it is plain labour words again, or just
 * what the parts would make of it.
 */
export function typedOwnName(i: OrderItem, next: Pick<OrderItem, 'titleEn' | 'titleRu'>, items: OrderItem[]): true | undefined {
  if (i.kind !== 'labor') return undefined;
  const en = next.titleEn ?? i.titleEn ?? '';
  const ru = next.titleRu ?? i.titleRu ?? '';
  // Not plain labour words — never named by the parts anyway; plain words alone, or the parts' own name — by the parts.
  const asParts = (t: string, lang: 'en' | 'ru') =>
    !t || !plainLabour(t) || t === labourWords(t) || t === labourName(t, partNames(items, lang)) || (lang === 'en' && t === aiLabourTitle(i, t, partsKey(items)));
  return asParts(en, 'en') && asParts(ru, 'ru') ? undefined : true;
}

/*
 * Work that carries the labour of the job's parts (v1.18.4, stress audit 30/11, Б4): its name is about one of them —
 * «FRONT BRAKE PADS REPLACEMENT» for «FRONT BRAKE PADS», «OIL CHANGE» for «ENGINE OIL». A wash, a diagnosis or work on
 * something else does not: the app's labour charge stays.
 */
const WORK_WORDS = new Set(['REPLACE', 'REPLACEMENT', 'CHANGE', 'CHANGING', 'REPAIR', 'SERVICE', 'CHECK', 'CHECKING', 'LABOUR', 'LABOR', 'CHARGE', 'CHARGES', 'FIX', 'FIXING', 'INSTALL', 'INSTALLATION', 'REMOVE', 'FITTING', 'FRONT', 'REAR', 'LEFT', 'RIGHT', 'SIDE', 'AND', 'WITH', 'FOR', 'NEW', 'OLD', 'ЗАМЕНА', 'РЕМОНТ', 'ПРОВЕРКА', 'УСТАНОВКА', 'ПЕРЕДНИЙ', 'ПЕРЕДНИЕ', 'ЗАДНИЙ', 'ЗАДНИЕ', 'ЛЕВЫЙ', 'ПРАВЫЙ']);
const meaning = (name: string) =>
  name
    .toUpperCase()
    .split(/[^A-ZА-ЯЁ0-9]+/)
    .filter((w) => w.length >= 3 && !WORK_WORDS.has(w))
    .map((w) => w.slice(0, 5));
export function workOfParts(work: string, parts: string[]): boolean {
  const said = new Set(meaning(work));
  if (!said.size) return false;
  return parts.some((p) => meaning(p).some((w) => said.has(w)));
}
