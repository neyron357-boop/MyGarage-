import { lineName } from './items';
import type { OrderItem } from './types';

/*
 * How many a part's name asks for (v0.70, the user: «иногда я забываю добавлять количество — деталь на обе стороны
 * закупаю, а в инвойсе идёт одна сторона и цена за одну сторону. Это критический момент, с которым я теряю деньги.
 * Нужно, чтобы приложение из названия уже поняло, что идут обе стороны, и предупреждало. Без ИИ»). Read off the name
 * by its words only: both sides («LEFT & RIGHT», «LH/RH», «BOTH SIDES», «PAIR», «FRONT & REAR», «ЛЕВЫЙ И ПРАВЫЙ»,
 * «ОБЕ СТОРОНЫ», «ПАРА») — two; a count said («X4», «4 PCS», «SET OF 4», «ALL FOUR», «4 ШТ») — that many. A side alone
 * («LH», «FRONT LEFT»), a set («BRAKE PADS SET») say nothing. A part whose quantity is less, its price not said to be
 * for all of them (`OrderItem.qtyNoted`), is one to look at before the customer sees it. Pure.
 */

const AND = String.raw`\s*(?:&|AND|\+|\/|,|И)\s*`;
/** Two sides (or two ends) named together. */
const BOTH: RegExp[] = [
  new RegExp(String.raw`\bLEFT${AND}RIGHT\b`),
  new RegExp(String.raw`\bRIGHT${AND}LEFT\b`),
  new RegExp(String.raw`\bL\.?H\.?${AND}R\.?H\.?(?![A-Z])`),
  new RegExp(String.raw`\bR\.?H\.?${AND}L\.?H\.?(?![A-Z])`),
  /\bL\s*(?:&|\+|\/)\s*R\b/,
  /\bR\s*(?:&|\+|\/)\s*L\b/,
  /\bBOTH(?:\s+SIDES?)?\b/,
  /\bPAIR\b/,
  new RegExp(String.raw`\bFRONT${AND}REAR\b`),
  new RegExp(String.raw`\bREAR${AND}FRONT\b`),
  new RegExp(String.raw`\bDRIVER${AND}PASSENGER\b`),
  /ЛЕВ[А-ЯЁ]*\s*(?:И|&|\+|\/|,)\s*ПРАВ/,
  /ПРАВ[А-ЯЁ]*\s*(?:И|&|\+|\/|,)\s*ЛЕВ/,
  /ОБЕ\s+СТОРОН/,
  /(?:^|[^А-ЯЁ])(?:ПАРА|КОМПЛЕКТ\s+ИЗ\s+2)(?![А-ЯЁ])/,
  /ПЕРЕДН[А-ЯЁ]*\s*(?:И|&|\+|\/|,)\s*ЗАДН/,
];
/**
 * A count said in the name. «X5» glued to its figure is a count only at the end of the name or in brackets («PADS X4»,
 * «(X2)»); before more words, or after a make, it is a model (v1.18.4, stress audit 30/11, Б1: «BMW X5 HEADLIGHT» was 5
 * headlights, «GEELY X7 FILTER» 7). With a space («× 2», «X 4») it is a count anywhere.
 */
const COUNT: RegExp[] = [
  /(?:^|[\s(])[X×]\s+(\d{1,2})(?![\d.,])/,
  /(?:^|[\s(])[X×](\d{1,2})\s*(?:\)|$)/,
  /\b(\d{1,2})\s*(?:PCS|PC|PIECES|NOS|UNITS)\b/,
  /\bSET\s+OF\s+(\d{1,2})\b/,
  /(?:^|[^\d])(\d{1,2})\s*ШТ/,
];
// «FOUR» alone is not a count («FOUR WHEEL DRIVE», v1.18.4, Б1): only with what there are four of.
const FOUR = /\bALL\s+(?:4|FOUR)\b|\b(?:4|FOUR)\s*(?:WHEELS|TYRES|TIRES|SIDES|DOORS|PCS)\b|ВСЕ\s+4|ЧЕТЫРЕ\s+(?:КОЛЕС|ШИН|ДВЕР)/;
/** Car makes whose models are «X» and a figure: the word after them is the model, not a count. */
const X_MAKES = /\b(?:BMW|GEELY|CHERY|JETOUR|BAIC|HAVAL|EXEED|GAC|TESLA|MODEL)\s+[X×]\s*\d/;

/** How many of it the name asks for — none when it says nothing (or one). */
export function nameCount(title: string): number | undefined {
  const s = lineName(title.trim());
  if (!s) return undefined;
  let n = 0;
  if (BOTH.some((re) => re.test(s))) n = 2;
  if (FOUR.test(s)) n = Math.max(n, 4);
  const counted = X_MAKES.test(s) ? s.replace(X_MAKES, ' ') : s;
  for (const re of COUNT) {
    const m = re.exec(counted);
    if (m) n = Math.max(n, Number(m[1]));
  }
  return n >= 2 && n <= 24 ? n : undefined;
}

/**
 * A part whose name asks for more than its quantity: how many its name says. None — it is as many as it says, its price
 * was said to be for all of them, it is the customer's own, or not a part.
 */
export function qtyShort(item: Pick<OrderItem, 'kind' | 'qty' | 'titleEn' | 'titleRu' | 'customerSupplied' | 'qtyNoted'>): number | undefined {
  if (item.kind !== 'part' || item.customerSupplied) return undefined;
  const n = nameCount(item.titleEn || item.titleRu || '');
  if (!n || item.qty >= n || (item.qtyNoted ?? 0) >= n) return undefined;
  return n;
}
