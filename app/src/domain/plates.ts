import type { Emirate, Lang, Plate } from './types';

/** The emirate's name as each emirate's plate prints it, in Arabic and in Latin letters (`PlateText`, the job card's 3D car). */
export const PLATE_NAME: Record<Emirate, { ar: string; lat: string }> = {
  DXB: { ar: 'دبي', lat: 'DUBAI' },
  AUH: { ar: 'أبوظبي', lat: 'A.D' },
  SHJ: { ar: 'الشارقة', lat: 'SHARJAH' },
  AJM: { ar: 'عجمان', lat: 'AJMAN' },
  RAK: { ar: 'رأس الخيمة', lat: 'RAK' },
  UAQ: { ar: 'أم القيوين', lat: 'UAQ' },
  FUJ: { ar: 'الفجيرة', lat: 'U.A.E' },
};

export const EMIRATES: { code: Emirate; en: string; ru: string }[] = [
  { code: 'DXB', en: 'Dubai', ru: 'Дубай' },
  { code: 'SHJ', en: 'Sharjah', ru: 'Шарджа' },
  { code: 'AUH', en: 'Abu Dhabi', ru: 'Абу-Даби' },
  { code: 'AJM', en: 'Ajman', ru: 'Аджман' },
  { code: 'RAK', en: 'Ras Al Khaimah', ru: 'Рас-эль-Хайма' },
  { code: 'UAQ', en: 'Umm Al Quwain', ru: 'Умм-эль-Кайвайн' },
  { code: 'FUJ', en: 'Fujairah', ru: 'Фуджейра' },
];

export function normalizePlatePart(s: string): string {
  return s.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function normalizePlate(p: Plate): Plate {
  return { emirate: p.emirate, code: normalizePlatePart(p.code), number: normalizePlatePart(p.number) };
}

/** Search key stored on the vehicle: code + number, e.g. "A12345". */
export function plateSearchKey(p: Plate): string {
  const n = normalizePlate(p);
  return `${n.code}${n.number}`;
}

export function emirateName(e: Emirate, lang: Lang): string {
  const found = EMIRATES.find((x) => x.code === e);
  return found ? found[lang] : e;
}

/**
 * A car without a plate (v1.22, the owner: «часто машины приходят без номеров»): a new car, an export one, its plates off —
 * checked in all the same; its plate's number is empty, it is never looked up by plate, and the words say «Без номера».
 */
export function hasPlate(p: Plate | undefined): boolean {
  return !!p && !!normalizePlatePart(p.number ?? '');
}

/** "Dubai A 12345" — nothing for a car without a plate (the callers leave the empty out). */
export function formatPlate(p: Plate, lang: Lang = 'en'): string {
  const n = normalizePlate(p);
  if (!n.number) return '';
  return [emirateName(n.emirate, lang), n.code, n.number].filter(Boolean).join(' ');
}

export function isPlateValid(p: Plate): boolean {
  const n = normalizePlate(p);
  return n.number.length >= 1 && n.number.length <= 6 && n.code.length <= 3;
}

/** Does a search query match a plate key? Query may contain spaces/dashes. */
export function plateMatches(key: string, query: string): boolean {
  const q = normalizePlatePart(query);
  return q.length > 0 && key.includes(q);
}

/**
 * What was typed into a plate's «Код» (v1.18.6, stress audit 30/11, А2: the field took three signs and dropped the rest —
 * «45678» became the code «456» and no number): letters (up to three) and the figures after them — those are the number;
 * figures alone — a code of up to two (Abu Dhabi, Sharjah), more of them — the number, no code.
 */
export function splitTypedCode(typed: string): { code: string; number: string } {
  const v = typed.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const letters = /^[A-Z]{1,3}/.exec(v)?.[0];
  if (letters) return { code: letters, number: v.slice(letters.length).replace(/\D/g, '') };
  const figures = v.replace(/\D/g, '');
  return figures.length <= 2 ? { code: figures, number: '' } : { code: '', number: figures };
}
