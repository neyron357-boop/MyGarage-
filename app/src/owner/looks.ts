import type { FeedHead, FeedOp } from './types';
import { purposeOf, sideOf } from './sums';

/*
 * How a thing looks in the owner's app (v1.112, «куча текстов… какой-то документ»): each kind of spending has its own sign and its own
 * colour everywhere — in the list, in the month's bar, on the operation. The garage's categories are its own words (the AI makes new
 * ones too): the sign is found by what the words say, in either language; nothing says it — a plain tag.
 */

// (never green, orange or red: those say how a thing stands — came in, to be paid, late)
export type Hue = 'blue' | 'teal' | 'navy' | 'slate' | 'sand' | 'sky' | 'rose' | 'grey' | 'green';
export type Look = { sign: SignName; hue: Hue };
export type SignName =
  | 'part' | 'oil' | 'building' | 'person' | 'bolt' | 'pump' | 'wrench' | 'handshake' | 'truck' | 'cup' | 'shield' | 'bank' | 'paper' | 'megaphone' | 'phone' | 'drop' | 'alert' | 'tag'
  | 'back' | 'refund' | 'in' | 'you' | 'swap' | 'pencil' | 'count' | 'credit';

// (the first that is said, so the narrow ones stand before the wide)
const BY_WORDS: [RegExp, SignName, Hue][] = [
  [/salar|\bwage|зарплат|аванс|bonus|преми/i, 'person', 'navy'],
  [/fuel|petrol|diesel|топлив|бензин|солярк/i, 'pump', 'sand'],
  [/\brent\b|аренд/i, 'building', 'teal'],
  [/\boil|lubric|consumab|масл|расходник/i, 'oil', 'sand'],
  // («Шины», «Автошины» — not «Мойка машин»; no lookbehind: Safari before 16.4 does not read it)
  [/\bpart|запчаст|детал|\bt[yi]re|(?:^|[^а]|[^м]а)шин/i, 'part', 'blue'],
  [/tool|equip|инструмент|оборудован/i, 'wrench', 'slate'],
  [/subcontract|outsourc|подрядч|на стороне/i, 'handshake', 'teal'],
  [/recovery|towing|transport|delivery|taxi|эвакуат|доставк|транспорт|такси/i, 'truck', 'sky'],
  [/utilit|electric|water|dewa|sewa|коммунал|электр|вода|свет/i, 'bolt', 'sky'],
  [/internet|phone|mobile|telecom|etisalat|\bdu\b|интернет|телефон|связь/i, 'phone', 'slate'],
  [/food|lunch|coffee|\bteas?\b|meal|еда|обед|кофе|чай|питан/i, 'cup', 'rose'],
  [/wash|clean|мойк|уборк/i, 'drop', 'sky'],
  [/insur|страхов/i, 'shield', 'navy'],
  [/visa|licen|govern|\brta\b|\bfine|\btax|passing|registr|виз|лиценз|штраф|налог|госус|пошлин|регистрац/i, 'paper', 'slate'],
  [/bank|fee|commission|банк|комисси/i, 'bank', 'slate'],
  [/\bmarketing|advert|реклам|маркетинг/i, 'megaphone', 'rose'],
  [/incident|damage|инцидент|ущерб/i, 'alert', 'rose'],
  [/office|station|print|офис|канцел/i, 'paper', 'slate'],
];
/** The sign and the colour of what money was spent on (`purposeOf`). */
export function lookOfPurpose(key: string, cats: FeedHead['cats']): Look {
  if (key === 'debt_paid') return { sign: 'back', hue: 'slate' };
  if (key === 'refund') return { sign: 'refund', hue: 'rose' };
  const c = cats[key];
  const words = c ? `${c.en} ${c.ru}` : '';
  for (const [re, sign, hue] of BY_WORDS) if (re.test(words)) return { sign, hue };
  return { sign: 'tag', hue: 'grey' };
}

/** An operation's. */
export function lookOf(o: FeedOp, cats: FeedHead['cats']): Look {
  if (o.count) return { sign: 'count', hue: 'grey' };
  if (o.kind === 'from_you' || o.kind === 'to_you') return { sign: 'you', hue: 'grey' };
  if (o.kind === 'move') return { sign: 'swap', hue: 'grey' };
  if (o.kind === 'fix') return { sign: 'pencil', hue: 'grey' };
  if (sideOf(o) === 'in') return { sign: 'in', hue: 'green' };
  if (o.kind === 'salary') return { sign: 'person', hue: 'navy' };
  return lookOfPurpose(purposeOf(o), cats);
}

/** A company, by its name (its initials stand in a square, a person's in a circle). */
const COMPANY = /\b(llc|l\.l\.c|fze|fzco|fz|est|co|company|trading|garage|auto|parts|spare|transport|laundry|group|services?|rent a car|motors?|center|centre|shop|store|lubricants?|radiators?)\b/i;
export const isCompany = (name: string) => COMPANY.test(name);
/** «Desert Line Transport LLC» → «DL»; letters and digits only. */
export function initials(name: string): string {
  const words = name.replace(/\b(llc|l\.l\.c|fze|fzco)\b\.?/gi, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase();
}
