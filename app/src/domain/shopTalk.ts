import { addDays, dubaiAt, dubaiDate, dubaiTime, shiftDay } from './dates';
import type { OrderItem } from './types';

/*
 * What the garage says to a shop besides the price request, and what the shop answers to it (v1.113, the calm-decisions audit,
 * release 2: «Честный заказ магазину»). Three messages that cannot be taken for one another:
 *   - the price request ends «Price and availability, please: …» (services/messages.ts). Until v1.118 «PRICE ONLY — not an order yet.» stood
 *     above it (and under the old price asked again) — taken out: the owner's note №139, «убрать слова price only not order yet». Known as our
 *     own words still — the chats have them;
 *   - an old price asked again — «JOB 512 — is your price still the same?», the parts with that price;
 *   - the order — «ORDER 512 — please send:», each price «+ VAT», the total with VAT. (Until v1.115 it also asked when it comes and how many
 *     days to return it — taken out: the owner's note №131, «убрать вопросы по умолчанию». The questions are still known as our own words —
 *     chats have them; what a shop says of it by itself is still read.)
 * Read on the garage's own chats (23/12/2026, 1,053 messages of shops): how soon — all the time («1 HOUR ORDER», «TOMORROW»); returns —
 * never, nobody asked them; the price of a delivery — never (so none is counted). Nothing is guessed: words that may be either — nothing.
 */

export const orderHead = (number: number | undefined, by: 'pickup' | 'deliver'): string => `ORDER${number ? ` ${number}` : ''} — please ${by === 'deliver' ? 'send' : 'prepare'}:`;
export const stillHead = (number: number | undefined): string => `${number ? `JOB ${number} — is` : 'Is'} your price still the same?`;

export const WHEN_HERE = 'When will it be here?';
export const RETURN_ASK = 'If a part does not fit, how many days to return it?';
/** A used part is tried on the car first: its question is stricter. */
export const RETURN_ASK_USED = 'Used part — how many days to check and return it?';

const dashes = (s: string) => s.replace(/[*_~]/g, '').replace(/[‒-―−]/g, '-').trim();
const HEAD = /^(?:order(?:\s+(\d{1,6}))?\s*-\s*please\s+(send|prepare)|(?:job\s+(\d{1,6})\s*-\s*)?is\s+your\s+price\s+still\s+the\s+same)\s*[:?]?$/i;

/** A line of the garage's own order or question to a shop (sent back with an answer, it is not the shop's word). */
export function isShopWord(line: string): boolean {
  const l = dashes(line);
  return (
    HEAD.test(l) ||
    /^price only\b\s*-?\s*not an order yet\.?$/i.test(l) ||
    /^when will it be here\?$/i.test(l) ||
    /^if a part does not fit, how many days to return it\?$/i.test(l) ||
    /^used part\s*-\s*how many days to check and return it\?$/i.test(l) ||
    /^(?:please keep for us|we will collect|please deliver to the garage)\b/i.test(l)
  );
}
/** The order's total as we write it — ours only in a message that has our own first line: a till's «Total: 450.00 AED» is the shop's. */
export const isShopTotal = (line: string): boolean => /^total(?: with vat)?:\s*[\d,]+\.\d{2}\s*aed(?:,?\s*no vat)?$/i.test(dashes(line));
/** The first line of the garage's order or price question. */
export const isShopHead = (line: string): boolean => HEAD.test(dashes(line)) || /^please keep for us\s*:?$/i.test(dashes(line));

/** The garage's own order or price question, as it stands in the chat. */
export interface ShopWord {
  kind: 'order' | 'still';
  /** The job's number. */
  number: number;
  /** An order the garage collects itself: when it comes is not of it. */
  pickup?: true;
  /** It asked how many days to return it (orders before v1.115): a bare «7 days» answers that. */
  asked?: true;
}
export function shopWord(text: string | undefined): ShopWord | undefined {
  for (const raw of (text ?? '').split('\n')) {
    const m = HEAD.exec(dashes(raw));
    if (!m) continue;
    const number = Number(m[1] ?? m[3]);
    if (!number) return undefined;
    if (!m[2]) return { kind: 'still', number };
    const asked = /\bhow many days to (?:check and )?return it\b/i.test(text ?? '');
    return { kind: 'order', number, ...(m[2].toLowerCase() === 'prepare' ? { pickup: true as const } : {}), ...(asked ? { asked: true as const } : {}) };
  }
  return undefined;
}

/* ---------- What the shop answers to an order ---------- */

export interface ShopTerms {
  /** Back within so many days; 0 — no returns. */
  returnDays?: number;
  /** When it comes (ISO). */
  at?: string;
}

/*
 * Read by a grammar, not by looking for words (two reviews and 760 real answers, 23/12: «good evening», «sent 10 minutes ago», «send money
 * today», «no return charges», «saturday 11 am» all said something else with the same words): an answer counts only when every word of it is
 * understood. One strange word — nothing is put, the manager reads the chat.
 */
const words = (s: string): string[] => s.split(/\s+/).filter(Boolean);
const only = (s: string, set: ReadonlySet<string>): boolean => words(s).every((w) => set.has(w));
const list = (s: string): ReadonlySet<string> => new Set(s.split(' '));

/** Said to somebody, or «yes». */
const POLITE = 'ok okay okk oke yes yeah sure noted bro brother boss sir dear my friend habibi inshallah insha allah ya thanks thank';
const FILL = list(POLITE);
const COMING = 'come comes coming reach reaches reaching arrive arrives arriving send sending deliver delivers delivery delivering order ready driver';
/** …and what may stand around a time: who brings it, about, by. */
const AROUND = list(`${POLITE} ${COMING} maybe may be myb mybe around about approx approximately by at in after within only just we i he it they will is the there here garage part parts all both man boy max maximum latest sharp from now of on this`);
const COMES = list(COMING);

const NUM = '(\\d{1,2}(?:[.,]5)?|one|two|three|half|an?)';
const SPAN = new RegExp(`(?<![\\d.,/:])\\b${NUM}(?:\\s*(?:-|to|or)\\s*${NUM})?\\s*(h|hrs?|hours?|mins?|mnts?|minuts?|minutes?|minits?)\\b(?:\\s*(?:and\\s*)?(\\d{1,2})\\s*(?:mins?|minutes?)\\b)?`);
const DAY = /\b(today|tonight|tom+or+ow|tmrw|tmr)\b/;
const PART_OF_DAY = /\b(morning|afternoon|evening|night)\b/;
const CLOCK = /(?<![\d.,/:])\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\b(?![:.,/]?\d)/;
const COUNT: Record<string, number> = { one: 1, a: 1, an: 1, two: 2, three: 3, half: 0.5 };
const count = (s: string): number => COUNT[s] ?? Number(s.replace(',', '.'));

/** When the parts come, as a clause of the message says it at `from`; `null` — not understood. */
function whenIn(clause: string, from: string, asking: boolean): string | null {
  // («after tomorrow» — the day after it, said so here)
  if (/\bafter\s+(?:tom+or+ow|tmrw|tmr)\b/.test(clause)) return null;
  const t = clause.replace(/\bto\s+(?:you|u|your garage|the garage|garage)\b/g, ' ').replace(/\bhalf an?\b/g, 'half');
  const span = SPAN.exec(t);
  if (span) {
    if (!only(t.replace(span[0], ' ').replace(DAY, (d) => (/^tod/.test(d) ? ' ' : d)), AROUND)) return null;
    const hours = span[3].startsWith('h');
    const n = count(span[2] ?? span[1]);
    const min = (hours ? n * 60 : n) + Number(span[4] ?? 0);
    return min > 0 && min <= (hours ? 48 * 60 : 240) ? addDays(from, min / 1440) : null;
  }
  // («tomorrow morning ok?», «you come at 5?» — asked, not promised)
  if (asking) return null;
  let rest = t;
  const day = DAY.exec(rest)?.[1];
  if (day) rest = rest.replace(day, ' ');
  const part = PART_OF_DAY.exec(rest)?.[1] ?? (day === 'tonight' ? 'night' : undefined);
  rest = rest.replace(PART_OF_DAY, ' ');
  const c = CLOCK.exec(rest);
  // (a bare number is an hour only right after a day, or «at»: «2 today» may be two pieces)
  const hour = c && (c[2] || c[3] || new RegExp(`\\b(?:at|by|around|today|tonight|tom+or+ow|tmrw|tmr|morning|afternoon|evening|night)\\s+${c[1]}\\b`).test(t)) ? c : null;
  if (hour) rest = rest.replace(hour[0], ' ');
  if (!only(rest, AROUND)) return null;
  const on = shiftDay(dubaiDate(from), day && !/^to(?:d|n)/.test(day) ? 1 : 0);
  if (hour) {
    let h = Number(hour[1]);
    const min = Number(hour[2] ?? 0);
    if (h > 23 || min > 59 || (hour[3] && (h > 12 || !h))) return null;
    if (hour[3] === 'pm') h = h === 12 ? 12 : h + 12;
    else if (hour[3] === 'am') h = h === 12 ? 0 : h;
    else if (h < 12 && part && part !== 'morning') h += 12;
    // («at 5» — five in the evening; «at 9» — in the morning)
    else if (!part && h >= 1 && h <= 7) h += 12;
    const at = dubaiAt(on, h, min);
    // (an hour that has passed — not guessed)
    return at > from ? at : null;
  }
  // A day with no hour: the day itself; «evening delivery»; not a greeting («evening boss»).
  if (!day && !(part && words(t).some((w) => COMES.has(w)))) return null;
  const at = dubaiAt(on, part === 'morning' ? 10 : part === 'afternoon' ? 15 : part ? 18 : day && !/^to(?:d|n)/.test(day) ? 12 : 18);
  return at > from ? at : dubaiTime(from) < '21:00' && part !== 'morning' ? dubaiAt(dubaiDate(from), 21) : null;
}

const RET = /\b(?:return|returns|returnable|exchange|exchangeable)\b/;
const DAYS = /(?<![\d.,/])\b(\d{1,2}|one|two|three|a)(?:\s*(?:-|to)\s*\d{1,2})?\s*(?:working\s*)?(days?|weeks?|months?)\b/;
const RET_AROUND = list(`${POLITE} within with in for of to is are the a an it this item items part parts time policy period max maximum up upto can you u possible accept accepted allow allowed only and or before check checking test testing return returns exchange`);
const REFUSE = /\b(?:no|not|non|cannot|cant|dont|without)\b/;
const REFUSE_AROUND = list(`${POLITE} sorry any no not non cannot cant dont do we be is are it this item items part parts the and or possible accept accepted allow allowed take back return returns returnable exchange exchangeable`);

/** What a clause says of returns; `null` — nothing understood. */
function returnsIn(t: string, bare: boolean): number | null {
  const d = DAYS.exec(t);
  const days = () => {
    const k = count(d![1]) * (/^w/.test(d![2]) ? 7 : /^m/.test(d![2]) ? 30 : 1);
    return k > 0 && k <= 60 ? k : null;
  };
  if (d && (RET.test(t) || bare)) return only(t.replace(d[0], ' '), RET_AROUND) ? days() : null;
  // «no return», «return not possible» — of these parts, whole («no return for glass», «no return charges» — not it)
  if (!d && RET.test(t) && REFUSE.test(t) && only(t, REFUSE_AROUND)) return 0;
  return null;
}

/**
 * The shop's answer to our order: the days of return, when it comes. `pickup` — we collect: when it comes is not of it; `bare` — «7 days»
 * with no word of return is the answer to our question of it (an order that asked).
 */
export function termsSaid(text: string, from: string, pickup = false, bare = pickup): ShopTerms {
  const out: ShopTerms = {};
  const said = text
    .split('\n')
    .filter((l) => !isShopWord(l) && !isShopTotal(l) && !/^\s*\d{1,2}\.\s.*\bAED\b/i.test(l) && !/^thank you!?$/i.test(l.trim()))
    .join('\n')
    .toLowerCase()
    .replace(/['’]/g, '')
    // («maybe after 10, 15 minutes» — in a quarter of an hour)
    .replace(/(\d{1,2})\s*,\s*(?=\d{1,2}\s*(?:m|h))/g, '$1-');
  for (const s of said.match(/(?:[^\n.;!?؟]|\.(?=\d))+[\n.;!?؟]*/g) ?? []) {
    const asking = /[?؟]/.test(s) && !/\bok(?:ay)?\s*[?؟]/.test(s);
    for (const raw of s.split(/,(?!\d)/)) {
      const t = raw.replace(/[^\p{L}\p{N}\s:.,/-]+|[.,:/-](?!\d)/gu, ' ').replace(/\s+/g, ' ').trim();
      if (!t || only(t, FILL)) continue;
      const back = /[?؟]/.test(s) ? null : returnsIn(t, bare);
      if (back !== null) {
        out.returnDays = back;
        continue;
      }
      const at = whenIn(t, from, /[?؟]/.test(s) && (asking || !SPAN.test(t)));
      if (at !== null) {
        if (!pickup) out.at = at;
        continue;
      }
      // («the driver is coming» — nothing about when) One thing not understood — nothing of the message is.
      if (!only(t, AROUND)) return {};
    }
  }
  return out;
}

/**
 * Said to «is your price still the same?»: «same» — in so many words; «yes» — only right after the question is it about the price
 * (services/shopAnswers.ts); «no» — the price moved, or he is not sure: what he said before no longer holds. Anything else — nothing.
 */
export function stillSaid(text: string): 'same' | 'yes' | 'no' | undefined {
  const t = text.toLowerCase().replace(/[^\p{L}\p{N}\s?؟]+/gu, ' ').replace(/\s+/g, ' ').trim();
  // («no problem», «no change» — not about the price moving)
  if (/^(?:ok(?:ay)? )?(?:no (?:problem|need|driver|change|increase)|not yet)\b/.test(t)) return undefined;
  if (/\b(?:no+|nope|not|increas\w*|chang\w*|new price|expensive|sold|finish\w*|gone)\b/.test(t) || (/\d/.test(text) && isRelative(text))) return 'no';
  if (!t || /[?؟\d]/.test(t)) return undefined;
  const all = /^(?:(?:yes+|yeah|yup|ok(?:ay)?|okk?|sure|same|correct|right|available|avl|price|is|it|still|the|this|all|sorry|bro|brother|boss|sir|habibi|dear|thanks|haa?n?|ji)\s*)+$/;
  if (!all.test(t)) return undefined;
  return /\bsame\b/.test(t) ? 'same' : /\b(?:yes+|yeah|yup|sure|correct|right|haa?n?)\b/.test(t) ? 'yes' : undefined;
}

/** A number that is not the price but how much it moved: «20 more», «+10», «extra 15». */
export const isRelative = (text: string): boolean => /\b(?:more|less|extra|plus|add|up|down|higher|lower|increas\w*|decreas\w*|discount)\b|(?:^|\s)[+-]\s?\d/i.test(text);

/** What a shop said of when its parts come, while that is still ahead — by shop and time, the soonest first (a row on the job). */
export function comingOf<T extends Pick<OrderItem, 'procurementStatus' | 'expectedAt' | 'shopSaid' | 'done'>>(items: T[], now: string): { who: string; at: string; items: T[] }[] {
  const out = new Map<string, { who: string; at: string; items: T[] }>();
  for (const i of items) {
    const w = i.shopSaid?.when;
    if (!w?.who || !i.expectedAt || i.expectedAt <= now || i.done || (i.procurementStatus !== 'ordered' && i.procurementStatus !== 'in_transit')) continue;
    const key = `${w.who} ${i.expectedAt}`;
    out.set(key, { who: w.who, at: i.expectedAt, items: [...(out.get(key)?.items ?? []), i] });
  }
  return [...out.values()].sort((a, b) => a.at.localeCompare(b.at));
}

/* ---------- How old a price is ---------- */

/** A shop's price older than this is asked again before the order (v1.113: 57 of the 81 parts still to buy stood on one). */
export const PRICE_OLD_DAYS = 3;
/** …for a line of so much (its parts together, without VAT): a trifle's price does not move. */
export const PRICE_OLD_FROM = 100_00;

/** Whole days since the price was said, when it is old enough to ask again. */
export function priceOldDays(saidAt: string | undefined, lineFils: number, now: string): number | undefined {
  if (!saidAt || lineFils < PRICE_OLD_FROM) return undefined;
  const d = Math.floor((Date.parse(now) - Date.parse(saidAt)) / 86_400_000);
  return d >= PRICE_OLD_DAYS ? d : undefined;
}
