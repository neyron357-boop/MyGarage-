import { countToken } from './sides';
import { PART_WORDS, partWordsOf } from './partWords';
import type { OrderItem, PartAsk } from './types';
import { itemTitle } from './items';

/*
 * v1.137 (the audit of 30/12, №23): a line renamed after its shop was asked — another side, volume, set or number — keeps the price of
 * the part that was asked about. The request keeps the names it was sent with (`PartAsk.names`); while the line still stands at that
 * shop's price and its name says another thing — «Спрашивали: … · Спросить снова». Words that change nothing of the part (GENUINE,
 * a typo, the order of words) say nothing.
 */

const SIDE: Record<string, string[]> = {
  FRONT: ['FRONT'], REAR: ['REAR'], LEFT: ['LEFT'], RIGHT: ['RIGHT'], L: ['LEFT'], R: ['RIGHT'], LHS: ['LEFT'], RHS: ['RIGHT'], BOTH: ['LEFT', 'RIGHT'],
  UPPER: ['UPPER'], UP: ['UPPER'], LOWER: ['LOWER'], LOW: ['LOWER'], INNER: ['INNER'], OUTER: ['OUTER'],
  SET: ['SET'], KIT: ['SET'], PAIR: ['PAIR'], ASSEMBLY: ['ASSEMBLY'], ASSY: ['ASSEMBLY'],
};

/** Words that are of no part: how good it is, joining words. */
const NOISE = new Set('GENUINE ORIGINAL ORG OEM ORIGNAL COPY AFTERMARKET REPLACEMENT NEW USED HAND SECOND BRAND QUALITY GOOD THE FOR OF AND WITH TO A PC PCS PIECE PIECES NOS NO QTY EACH ONE'.split(' '));
/** One thing said in two ways (words after `partWord`). */
const SAME: Record<string, string> = { DISK: 'DISC', TIRE: 'TYRE', ABSORBER: 'SHOCK', ASSEMBLY: 'ASSY', HEADLAMP: 'HEADLIGHT' };

/** What a name says: the words that name the part, and what a price of it depends on — the side, a set, every number («5W30», «4L»). */
function askedWords(title: string): { words: string[]; marks: Set<string>; count?: number } {
  const { name, count } = countToken(title);
  // «4 L» and «4L» are one volume.
  const all = partWordsOf(name.replace(/(\d)\s+(LTR|LITER|LITRE|LITERS|LITRES|L|ML|MM|CM|AH|V|W)\b/gi, '$1$2').replace(/(\d)(?:LTR|LITERS?|LITRES?)\b/gi, '$1L'));
  const words: string[] = [];
  const marks = new Set<string>();
  for (const w of all) {
    if (SIDE[w]) SIDE[w].forEach((x) => marks.add(x));
    else if (!NOISE.has(w)) words.push(SAME[w] ?? w);
  }
  return { words: words.filter((w, i) => words.indexOf(w) === i), marks, count: count && count > 1 ? count : undefined };
}

/** «HEAD LIGHT» beside «HEADLIGHT», «5W 30» beside «5W30», «55 R17» beside «55R17»: the pair the other name has as one word. */
function joined(words: string[], other: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const pair = i + 1 < words.length ? words[i] + words[i + 1] : '';
    if (pair && other.includes(pair)) {
      out.push(pair);
      i++;
    } else out.push(words[i]);
  }
  return out;
}

/** One word typed two ways («BREAK» — «BRAKE», «STABILISER» — «STABILIZER»): a letter or two apart, never a number, never two parts' own words. */
function typo(a: string, b: string): boolean {
  if (/\d/.test(a + b) || Math.min(a.length, b.length) < 5 || (PART_WORDS.has(a) && PART_WORDS.has(b))) return false;
  if ([...a].sort().join('') === [...b].sort().join('')) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const rest = (x: string, y: string) => x.slice(i + 1) === y.slice(i + 1) || x.slice(i + 1) === y.slice(i) || x.slice(i) === y.slice(i + 1);
  return rest(a, b);
}

const cyrillic = (s: string) => /[Ѐ-ӿ]/.test(s);

/** The name says another part now. `qty` — the line's quantity: a count written in the name that is only it says nothing. */
export function nameMoved(asked: string, now: string, qty?: number): boolean {
  // (said in the other language: not known to be another)
  if (cyrillic(asked) !== cyrillic(now)) return false;
  const a = askedWords(asked);
  const b = askedWords(now);
  const count = (n?: number) => (n === qty ? undefined : n);
  if (count(a.count) !== count(b.count)) return true;
  if (a.marks.size !== b.marks.size || [...a.marks].some((w) => !b.marks.has(w))) return true;
  const x = joined(a.words, b.words);
  const y = joined(b.words, a.words);
  const goneA = x.filter((w) => !y.some((v) => v === w || typo(v, w)));
  const goneB = y.filter((w) => !x.some((v) => v === w || typo(v, w)));
  // A word in place of another — another part («WATER PUMP» — «FUEL PUMP»); a word more or less — only one a price depends on.
  if (goneA.length && goneB.length) return true;
  return [...goneA, ...goneB].some((w) => /\d/.test(w) || PART_WORDS.has(w));
}

/** The shop whose price stands on a line that has since become another part: whom to ask again. */
export function askedOtherwise(i: Pick<OrderItem, 'id' | 'kind' | 'titleEn' | 'titleRu' | 'supplierId' | 'costPriceFils' | 'offers' | 'procurementStatus' | 'approvalState' | 'customerSupplied' | 'done' | 'qty' | 'aiName'>, asks: PartAsk[] = []): { supplierId: string; was: string } | undefined {
  if (i.kind !== 'part' || i.customerSupplied || i.done || !i.supplierId || i.costPriceFils === undefined) return undefined;
  if (i.approvalState === 'declined' || i.approvalState === 'cancelled' || (i.procurementStatus && i.procurementStatus !== 'needed')) return undefined;
  if (!i.offers?.some((o) => o.supplierId === i.supplierId && !!o.msg && o.costFils === i.costPriceFils)) return undefined;
  // (his last request of it: one asked by hand in the chat keeps no names — nothing is known to have moved since)
  const last = asks.filter((a) => a.supplierId === i.supplierId && a.items.includes(i.id)).sort((a, b) => b.at.localeCompare(a.at))[0];
  const was = last?.names?.[i.id];
  const now = itemTitle(i, 'en');
  // (the AI put the name right — the same part)
  if (i.aiName?.to === now && i.aiName.from === was) return undefined;
  return was && nameMoved(was, now, i.qty) ? { supplierId: i.supplierId, was } : undefined;
}
