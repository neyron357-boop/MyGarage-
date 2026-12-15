import type { Lang } from './types';

/** Round half away from zero (so -2.5 -> -3, 2.5 -> 3). */
export function roundFils(x: number): number {
  const r = Math.sign(x) * Math.round(Math.abs(x));
  return r === 0 ? 0 : r;
}

/**
 * The customer's price from a purchase cost at the garage's markup (`Settings.defaultMarkupBp`, 30 % by default): both
 * without VAT — the cost is typed without it, the VAT goes on the price as the line counts it. One place for it (v0.81:
 * the line's sheet, «+ Цена», a supplier's answer).
 */
export function withMarkup(costFils: number, markupBp: number): number {
  return roundFils((costFils * (10000 + markupBp)) / 10000);
}

/**
 * Parse a user-entered amount in AED to fils. Returns null if invalid.
 *
 * v1.18.3 (stress audit 30/11, Д3): «1,250» was 1,25 AED, «12.500» — 12,50, «12.345» was rounded and «1,250.00» emptied the
 * field. Now, as people write money: spaces are nothing («12 500,50»); both a comma and a point — the last one is the
 * decimal one («1,250.00», «1.250,50»); one of them over and over — thousands («1,250,000»); once, with exactly three figures
 * after it and one to three before (not «0») — thousands («1,250» · «12.500»); else the decimal one («450,50» · «1234.5»).
 * More than two figures after the decimal one is not an amount (null — the field says so), never rounded.
 */
export function parseAed(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  if (typeof input === 'number') return Number.isFinite(input) ? roundFils(input * 100) : null;
  let s = input.replace(/[\s  ]|AED|د\.إ/gi, '').replace(/[−–]/g, '-');
  if (s === '' || !/^-?[\d.,]+$/.test(s)) return null;
  const neg = s.startsWith('-');
  if (neg) s = s.slice(1);
  const commas = s.split(',').length - 1;
  const points = s.split('.').length - 1;
  let whole: string;
  let part = '';
  const groups = (x: string) => /^\d{1,3}(,\d{3})*$/.test(x.replace(/\./g, ','));
  if (commas && points) {
    const dec = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
    const at = s.lastIndexOf(dec);
    whole = s.slice(0, at);
    part = s.slice(at + 1);
    if (whole.includes(dec) || !groups(whole)) return null;
    whole = whole.replace(/[.,]/g, '');
  } else if (commas + points > 1) {
    if (!groups(s)) return null;
    whole = s.replace(/[.,]/g, '');
  } else if (commas + points === 1) {
    const [a, b] = s.split(/[.,]/);
    if (b.length === 3 && /^[1-9]\d{0,2}$/.test(a)) whole = a + b;
    else [whole, part] = [a, b];
  } else whole = s;
  if (!/^\d*$/.test(whole) || !/^\d{0,2}$/.test(part) || whole + part === '') return null;
  const fils = Number(whole || '0') * 100 + Number(part.padEnd(2, '0') || '0');
  if (!Number.isFinite(fils)) return null;
  return neg ? (fils === 0 ? 0 : -fils) : fils;
}

export function filsToAed(fils: number): number {
  return fils / 100;
}

// The UAE's way in both languages (design/calm, the owner's choice 01/12/2026: «1,240.00», not «1 240,00»): a comma
// between thousands, a point before the fils — the figure reads the same on the screen, the invoice and the receipt.
const formatters: Record<string, Intl.NumberFormat> = {};
function nf(_lang: Lang): Intl.NumberFormat {
  const key = 'aed';
  if (!formatters[key]) {
    formatters[key] = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  return formatters[key];
}

let defaultLang: Lang = 'ru';

/** Language used when a caller does not pass one (follows the UI language). */
export function setDefaultMoneyLang(lang: Lang) {
  defaultLang = lang;
}

/** A sum said in words, not in a column: «1,250», «98.50» — no «.00» (v1.82, «Зам»). */
export const shortAed = (fils: number): string => formatAed(fils, 'en', false).replace(/\.00$/, '');

/** "1,234.50 AED" — in both languages. */
export function formatAed(fils: number, lang: Lang = defaultLang, withCurrency = true): string {
  const s = nf(lang).format(fils / 100).replace(/ /g, ' ');
  return withCurrency ? `${s} AED` : s;
}
