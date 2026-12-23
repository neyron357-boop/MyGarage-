import type { FeedHead, FeedOp, Kind, Way } from './types';

/*
 * The owner's words (v1.109): one word for one thing, the same on the screen and in a notification — chosen once. English is his
 * language (v1.90.1: «всё на английском»); Russian is there when he asks for it. Plain words only: nothing of the manager's
 * («adjustment», «reconciled», «allocated»), nothing about what is missing. Its own dictionary, not the app's i18n: the page is light
 * and the garage's server says notifications with the same file (server/src/gen/owner.mjs).
 */

export type OwnerLang = 'en' | 'ru';

const EN = {
  kind: {
    customer: 'Customer payment',
    prepaid: 'Prepayment',
    oldDebt: 'Customer’s debt paid',
    other_in: 'Other income',
    from_you: 'Money from you',
    expense: 'Expense',
    salary: 'Salary',
    debt_paid: 'Debt paid back',
    refund: 'Refund to customer',
    to_you: 'Cash handed to you',
    moveIn: 'Cash from the bank',
    moveOut: 'Cash put in the bank',
    fix: 'Cash correction',
    credit_buy: 'Bought on credit',
    count: 'Cash counted',
  },
  pay: { salary: 'Salary', advance: 'Advance', bonus: 'Bonus', deduction: 'Deduction' } as Record<string, string>,
  payFor: '{kind} for {month}',
  way: { cash: 'Cash', card: 'Card', transfer: 'Bank transfer', cheque: 'Cheque', youIn: 'Paid to you', youOut: 'Paid by you', credit: 'On credit' },
  /** The same in a sum of several: «313.75 cash + 1,004.85 card». */
  by: { cash: 'cash', card: 'card', transfer: 'bank transfer', cheque: 'cheque', you: 'by you', youIn: 'to you', credit: 'on credit' },
  count: { even: 'Matched', short: '{sum} short', over: '{sum} over' },
  notPaid: 'Not paid yet',
  owedTo: 'owed to {who}',
  stillToPay: '{sum} still to pay',
  /** Written down after yesterday's evening, for days before today. */
  dayAlso: 'For earlier days: {what}',
  forDay: 'On {day}',
  corrected: 'Corrected',
  was: 'was {what}',
  cancelled: 'Cancelled',
  many: '{n} operations',
  in: 'Came in',
  out: 'Went out',
  cashNow: 'Cash in the garage',
  today: 'Today',
  yesterday: 'Yesterday',
  more: 'and\u00a0{n}\u00a0more',
  refunds: 'Refunds to customers',
  other: 'Other',
  helloTitle: '🔔 Notifications are on',
  helloBody: 'You will see every operation here.',
};
type Dict = typeof EN;

const RU: Dict = {
  kind: {
    customer: 'Оплата клиента',
    prepaid: 'Предоплата',
    oldDebt: 'Клиент вернул долг',
    other_in: 'Прочий приход',
    from_you: 'Деньги от вас',
    expense: 'Расход',
    salary: 'Зарплата',
    debt_paid: 'Погашен долг',
    refund: 'Возврат клиенту',
    to_you: 'Передано вам',
    moveIn: 'Наличные из банка',
    moveOut: 'Наличные отданы в банк',
    fix: 'Поправка наличных',
    credit_buy: 'Куплено в долг',
    count: 'Наличные пересчитаны',
  },
  pay: { salary: 'Зарплата', advance: 'Аванс', bonus: 'Премия', deduction: 'Удержание' },
  payFor: '{kind} за {month}',
  way: { cash: 'Наличные', card: 'Карта', transfer: 'Перевод', cheque: 'Банковский чек', youIn: 'Заплатили вам', youOut: 'Заплатили вы', credit: 'В долг' },
  by: { cash: 'наличными', card: 'картой', transfer: 'переводом', cheque: 'банковским чеком', you: 'вами', youIn: 'вам', credit: 'в долг' },
  count: { even: 'Сошлось', short: 'Не хватило {sum}', over: 'Лишних {sum}' },
  notPaid: 'Ещё не оплачено',
  owedTo: 'гараж должен: {who}',
  stillToPay: 'осталось доплатить {sum}',
  dayAlso: 'За прошлые дни: {what}',
  forDay: '{day}',
  corrected: 'Исправлено',
  was: 'раньше: {what}',
  cancelled: 'Отменено',
  many: 'Операций: {n}',
  in: 'Пришло',
  out: 'Ушло',
  cashNow: 'Наличные в гараже',
  today: 'Сегодня',
  yesterday: 'Вчера',
  more: 'и\u00a0ещё\u00a0{n}',
  refunds: 'Возвраты клиентам',
  other: 'Прочее',
  helloTitle: '🔔 Уведомления включены',
  helloBody: 'Здесь будет каждая операция.',
};
const DICT: Record<OwnerLang, Dict> = { en: EN, ru: RU };

export const wordsOf = (lang: OwnerLang): Dict => DICT[lang] ?? EN;
export const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(v[k] ?? ''));

/* ---------------- Money and days ---------------- */

/** «1,240.00» — the same in both languages. */
export function sum(fils: number): string {
  const a = Math.abs(Math.round(fils));
  // (below zero is said so: the records may give a cash of less than nothing until it is counted)
  return `${Math.round(fils) < 0 ? '−' : ''}${String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${String(a % 100).padStart(2, '0')}`;
}
/** «+1,240.00», «−650.00»; no money moved — no sign. */
export const signed = (o: Pick<FeedOp, 'dir' | 'f'>) => `${o.f === 0 ? '' : o.dir === 'in' ? '+' : o.dir === 'out' ? '−' : ''}${sum(o.f)}`;

const LOCALE: Record<OwnerLang, string> = { en: 'en-GB', ru: 'ru-RU' };
const fmts = new Map<string, Intl.DateTimeFormat>();
const fmt = (lang: OwnerLang, key: string, o: Intl.DateTimeFormatOptions) => {
  const k = `${lang} ${key}`;
  let f = fmts.get(k);
  if (!f) fmts.set(k, (f = new Intl.DateTimeFormat(LOCALE[lang], { ...o, timeZone: 'UTC' })));
  return f;
};
const noon = (d: string) => new Date(`${d}T12:00:00Z`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** «22 December», another year — with it. */
export const dayText = (d: string, lang: OwnerLang, today: string) =>
  fmt(lang, d.slice(0, 4) === today.slice(0, 4) ? 'dm' : 'dmy', { day: 'numeric', month: 'long', ...(d.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) }).format(noon(d)).replace(/\s*г\.$/, '');
/** «Tue, 22 December» — a day's heading; today and yesterday by their names. */
export function dayHead(d: string, lang: OwnerLang, today: string): string {
  const w = wordsOf(lang);
  const diff = Math.round((noon(today).getTime() - noon(d).getTime()) / 86_400_000);
  if (diff === 0) return w.today;
  if (diff === 1) return w.yesterday;
  return cap(`${fmt(lang, 'wd', { weekday: 'long' }).format(noon(d))}, ${dayText(d, lang, today)}`);
}
/** «December 2026». */
export const monthText = (m: string, lang: OwnerLang) => cap(`${fmt(lang, 'mon', { month: 'long' }).format(noon(`${m}-15`))} ${m.slice(0, 4)}`);
/** «December» of this year, «December 2025» of another. */
export const monthShort = (m: string, lang: OwnerLang, today: string) => cap(m.slice(0, 4) === today.slice(0, 4) ? fmt(lang, 'mon', { month: 'long' }).format(noon(`${m}-15`)) : monthText(m, lang));

/* ---------------- The garage's capitals ---------------- */

/** Short words the garage's lines are made of — a word of three letters not here is a mark or an abbreviation (AC, ABS, KYB, NGK). */
const SHORT = new Set('oil air fan cap rod arm hub rim tie top new old car key bar pad pin nut kit set for and the of to in on at by or no per all box gas jet jaw cut fix fit wax rag mat van bus tyre tire end rear left side seal both low high mid out off up down work item hand hose pump belt bulb lamp door lock wash tea gum tap bag ink pen'.split(' '));

/**
 * The garage writes its lines in capitals («FRONT BRAKE PADS × 2») — right for a paper, loud in a list read every day. Shown as words:
 * «Front brake pads × 2»; what is a mark, a size or an abbreviation stays («AC compressor», «Oil 5W-30», «KYB»). Words with small
 * letters in them were typed as they should be.
 */
export function calm(raw: string): string {
  // (a kind taken out of a name left its brackets: «RIGHT WHEEL BEARING ()», on invoices given before v1.114)
  const text = raw.replace(/\s*\(\s*\)/g, '');
  // (typed with small letters: as it was typed, only begun with a capital)
  if (!text || /\p{Ll}/u.test(text)) return text.replace(/^\s*\p{Ll}/u, (c) => c.toUpperCase());
  const out = text.replace(/[\p{L}\p{N}][\p{L}\p{N}’'-]*/gu, (w) => {
    if (/\d/.test(w)) return w;
    const low = w.toLowerCase();
    if (w.length <= 3 && !SHORT.has(low)) return w;
    if (w.includes('-') && w.split('-').some((p) => p.length <= 2)) return w;
    return low;
  });
  return out.replace(/\p{L}/u, (c) => c.toUpperCase());
}

const MARK = /^(l\.?l\.?[cp]?\.?|fz|fze|fzc|fzco|fz-llc|uae|u\.a\.e\.?|co|gmc|bmw|ac|cctv)$/i;
const SMALL = new Set(['and', 'of', 'for', 'the']);
/** A name typed in capitals, as names are written: «AL BARAKA TRADING LLC» → «Al Baraka Trading LLC», «MR. OMAR» → «Mr. Omar». */
export function calmName(text: string): string {
  const loud = !/\p{Ll}/u.test(text);
  return text
    .trim()
    .split(/(\s+)/)
    .map((w, i) => {
      const bare = w.replace(/[.,]+$/, '');
      if (!loud && !/^(MR|MRS|MS|MISS|DR)$/.test(bare)) return i ? w : w.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
      if (/\d/.test(w) || !/\p{L}/u.test(w)) return w;
      if (/^co$/i.test(bare)) return `Co${w.slice(2)}`;
      // An abbreviation: no vowel in it, or known as one.
      if (MARK.test(bare) || (/^[A-Z]{2,4}$/.test(bare) && !/[AEIOUY]/.test(bare) && !/^(MR|MRS|MS|DR|ST)$/.test(bare))) return w;
      const low = w.toLowerCase();
      if (i && SMALL.has(low)) return low;
      return low.replace(/(^|[-(&/.])(\p{L})/gu, (_, a: string, c: string) => a + c.toUpperCase());
    })
    .join('');
}

/* ---------------- One operation in words ---------------- */

type Cats = FeedHead['cats'];
export const catName = (o: Pick<FeedOp, 'cat'>, cats: Cats, lang: OwnerLang) => (o.cat ? cats[o.cat]?.[lang] : undefined);

/** What kind of money it is. */
export function kindWord(o: Pick<FeedOp, 'kind' | 'dir' | 'pre' | 'paid' | 'pay' | 'd'>, lang: OwnerLang): string {
  const w = wordsOf(lang);
  if (o.kind === 'customer') return o.pre ? w.kind.prepaid : o.paid ? w.kind.oldDebt : w.kind.customer;
  if (o.kind === 'move') return o.dir === 'in' ? w.kind.moveIn : w.kind.moveOut;
  if (o.kind === 'salary' && o.pay) {
    const kind = w.pay[o.pay.kind] ?? w.kind.salary;
    return o.pay.month && o.pay.month !== o.d.slice(0, 7) ? fill(w.payFor, { kind, month: lang === 'ru' ? monthShort(o.pay.month, lang, o.d).toLowerCase() : monthShort(o.pay.month, lang, o.d) }) : kind;
  }
  return w.kind[o.kind as Exclude<Kind, 'move'>];
}

/** How it was paid. */
export function wayWord(o: Pick<FeedOp, 'way' | 'dir'>, lang: OwnerLang): string {
  const w = wordsOf(lang).way;
  return o.way === 'you' ? (o.dir === 'in' ? w.youIn : w.youOut) : w[o.way as Exclude<Way, 'you'>];
}

const things = (o: Pick<FeedOp, 'lines'>, lang: OwnerLang): string | undefined => {
  if (!o.lines?.length) return undefined;
  const [name, qty] = o.lines[0];
  return `${calm(name)}${qty !== 1 ? `\u00a0×\u00a0${qty}` : ''}${o.lines.length > 1 ? ` ${fill(wordsOf(lang).more, { n: o.lines.length - 1 })}` : ''}`;
};

/** The paper's number alone («#98352») is not what was bought. */
export const isNumber = (s: string) => /^#?[\w/-]*\d[\w/-]*$/.test(s) && !/\s/.test(s);

/** The first words of an operation: who paid, what was bought, who was paid. */
export function titleOf(o: FeedOp, cats: Cats, lang: OwnerLang): string {
  switch (o.kind) {
    case 'customer':
      return o.who || o.job?.who || o.job?.car || (o.note && !isNumber(o.note) ? calm(o.note) : undefined) || kindWord(o, lang);
    case 'refund':
      return o.who || o.job?.who || o.job?.car || kindWord(o, lang);
    case 'expense':
    case 'credit_buy':
      return things(o, lang) || (o.note && !isNumber(o.note) ? calm(o.note) : undefined) || catName(o, cats, lang) || o.who || kindWord(o, lang);
    case 'salary':
      return o.who || kindWord(o, lang);
    case 'debt_paid':
      return o.who || kindWord(o, lang);
    case 'other_in':
      return (o.note && !isNumber(o.note) ? calm(o.note) : undefined) || catName(o, cats, lang) || kindWord(o, lang);
    default:
      return kindWord(o, lang);
  }
}

/** «№412 · Toyota Camry» — the car alone when there is no job. */
export const jobText = (o: Pick<FeedOp, 'job'>, plate = false) => (o.job ? [o.job.n ? `№${o.job.n}` : '', o.job.car, plate ? o.job.plate : ''].filter(Boolean).join(' · ') : '');

/** «Card · was Cash», «Карта · раньше: наличные» — the way it was paid before, within a sentence. */
export const wayWas = (o: Pick<FeedOp, 'way' | 'dir'>, lang: OwnerLang): string => (lang === 'ru' ? wayWord(o, lang).toLowerCase() : wayWord(o, lang));

/** The cash box counted: «Matches», «Short 5.00». */
export function countWord(c: { diff: number }, lang: OwnerLang): string {
  const w = wordsOf(lang).count;
  return c.diff === 0 ? w.even : fill(c.diff < 0 ? w.short : w.over, { sum: sum(Math.abs(c.diff)) });
}
