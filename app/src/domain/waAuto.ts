import { formatDate } from './dates';
import { formatAed } from './money';
import { formatPlate } from './plates';
import type { Lang, Plate } from './types';
import { WA_SELF, waSelfOf, type WaSelf } from './waSelf';

/*
 * What the garage's WhatsApp says by itself, and how (v0.79, the user: «автоотчёт в рабочую группу при визите каждого
 * авто — фото и список позиций без цен»; «в группу корпоративного клиента — по одной кнопке, без цен»; «в WhatsApp
 * босса — автоматически: инвойс, оплата, расходы, смета»; «CAR WASH — в группу мойки фото авто с надписью»;
 * «заявки поставщикам — выбрать и отправить»; «всё — с самостоятельными настройками»). Here — the settings, their
 * defaults, and the words of each message; nothing here sends (services/waAuto.ts, services/waAsk.ts).
 */

/** A chat a report goes to: its WhatsApp id (a group's or a person's), and its name as it was picked. */
export interface WaTarget {
  chat: string;
  name: string;
}

export interface WaAuto {
  /** The garage's work group: the car's photo and what is to be done — never a price. */
  work: {
    to?: WaTarget;
    on: boolean;
    lang: Lang;
    /** When it goes by itself: the car in (its photo taken), the customer agreed (the lines to do), the job ready. */
    checkin: boolean;
    agreed: boolean;
    done: boolean;
    complaint: boolean;
    lines: boolean;
    mechanics: boolean;
    /** v1.12: the group's talk read by the AI into the jobs' notes (and the garage's). */
    notes: boolean;
    /** v1.80 (the owner's note #57): the mechanics' photos of the new oil at a car — the oil change on the car's job (services/groupPhotos.ts). */
    photos: boolean;
  };
  /** A company's own group (the group is the customer's: `Customer.waGroup`): a report of the visit, one tap — no prices. */
  client: {
    on: boolean;
    lang: Lang;
    driver: boolean;
    mileage: boolean;
    lines: boolean;
    complaint: boolean;
    /** How many photos of the car go with it (its main one first). */
    photos: number;
    /** It goes by itself when the job is ready too (not only by the button). */
    done: boolean;
  };
  /**
   * v1.14: the chats with the garage's customers (their numbers in the base, a company's own group): what matters in them read
   * by the AI into the job's notes (services/clientNotes.ts).
   */
  chats: {
    notes: boolean;
    /** v1.120: asked where the garage is — its location goes by itself (the garage's server: server/src/placeAsk.mjs). */
    place: boolean;
  };
  /**
   * v1.64: the day's things to do read off the messages by the AI (services/todoWatch.ts) — every chat, the personal ones and the
   * groups too (a muted group — never), each switched off by itself.
   */
  todo: {
    on: boolean;
    personal: boolean;
    groups: boolean;
    /** v1.140: the language the AI writes notes and things to do in — the garage's one, not of the device that happened to read the chat. */
    lang: Lang;
  };
  /** The boss: what happens to the money, as it happens. */
  boss: {
    to?: WaTarget;
    on: boolean;
    lang: Lang;
    estimate: boolean;
    invoice: boolean;
    payment: boolean;
    /** Money in that is not a job's payment: a debt paid, a sale, other income. */
    income: boolean;
    expense: boolean;
    /** The invoice's and the estimate's PDF with it. */
    pdf: boolean;
    /** A receipt's photo with an expense. */
    photo: boolean;
    /** Audit 27/11: the summary of the day in the evening (services/dailySummary.ts). */
    daily: boolean;
  };
  /** The wash: a line of the job named so — the car's photo with a word. */
  wash: {
    to?: WaTarget;
    on: boolean;
    /** What a line's name says for it to be a wash (whole words; «WASHER» is a part, not a wash). */
    words: string[];
    caption: string;
    plate: boolean;
    /** v1.80 (the owner's note #58): the wash's photos and prices read — the wash on the car's job at its price (services/groupPhotos.ts). */
    read: boolean;
    /** v1.80: the customer's price over the wash's own, AED before VAT (the owner: «по умолчанию +10 на всех»). */
    markup: number;
  };
  /** Requests to suppliers and their answers. */
  ask: {
    /** A pause between one supplier and the next, seconds (a person goes from one chat to the next). */
    gapSec: number;
    /** No more suppliers than this in one request. */
    max: number;
    /** Read the suppliers' answers in WhatsApp and put their prices on the job's lines. */
    read: boolean;
    /** What an answer does: variants on the line · and its cost · and the customer's price by the markup. */
    prices: 'offers' | 'cost' | 'price';
    /** A price said without «+VAT» or «incl.»: without VAT (as most sellers here say) or with it. */
    vat: 'net' | 'gross';
    /** Which variant is put on the line by itself: the original, or the cheapest. */
    prefer: 'oem' | 'cheap';
    /** v1.10: asked in turn — how long a supplier is given before the next one is asked, minutes. */
    turnMin: number;
    /** v1.19.9: days a supplier's «нет в наличии» about a part for a make is remembered — it is not picked and stands low (0 — off). */
    noDays: number;
    /** The settings' version (v0.86: an answer's prices are the line's cost by default — set once). */
    v?: number;
  };
  /** v1.122 (the owner, 24/12): which of these go by themselves, and when (domain/waSelf.ts). None picked — each waits for a look. */
  self: WaSelf;
}

export const WASH_WORDS = ['CAR WASH', 'WASH', 'WASHING', 'МОЙКА'];

/**
 * v0.86 (the owner: «если поставщик дал цены… в этом заказе заполнять цены закупок»): an answer's prices are the line's
 * cost by default — settings kept before that said only variants: once put to the cost.
 */
// v1.134 (the owner: «готовая смета во всех заказах с запросом цен»): and the customer's price by the markup — settings kept before: once.
export const ASK_V = 3;

export const WA_AUTO: WaAuto = {
  work: { on: true, lang: 'en', checkin: false, agreed: true, done: false, complaint: true, lines: true, mechanics: true, notes: true, photos: true },
  client: { on: true, lang: 'en', driver: true, mileage: true, lines: true, complaint: false, photos: 1, done: false },
  chats: { notes: true, place: true },
  todo: { on: true, personal: true, groups: true, lang: 'ru' },
  boss: { on: true, lang: 'en', estimate: true, invoice: true, payment: true, income: true, expense: true, pdf: true, photo: true, daily: true },
  wash: { on: true, words: WASH_WORDS, caption: 'CAR WASH', plate: false, read: true, markup: 10 },
  ask: { gapSec: 8, max: 15, read: true, prices: 'price', vat: 'net', prefer: 'oem', turnMin: 20, noDays: 7, v: ASK_V },
  self: WA_SELF,
};

type Deep<T> = { [K in keyof T]?: T[K] extends object ? (T[K] extends unknown[] ? T[K] : Partial<T[K]>) : T[K] };

/** The settings as kept (a part, or none) with the defaults under them. */
export function waAutoOf(kept?: Deep<WaAuto> | null): WaAuto {
  const k = kept ?? {};
  const out = {
    work: { ...WA_AUTO.work, ...k.work },
    client: { ...WA_AUTO.client, ...k.client },
    chats: { ...WA_AUTO.chats, ...k.chats },
    todo: { ...WA_AUTO.todo, ...k.todo },
    boss: { ...WA_AUTO.boss, ...k.boss },
    wash: { ...WA_AUTO.wash, ...k.wash },
    ask: { ...WA_AUTO.ask, ...k.ask },
    self: waSelfOf(k.self as Partial<WaSelf> | undefined),
  } as WaAuto;
  if (out.todo.lang !== 'en') out.todo.lang = 'ru';
  out.wash.words = (out.wash.words ?? []).map((w) => w.trim()).filter(Boolean);
  if (!out.wash.words.length) out.wash.words = WASH_WORDS;
  out.wash.markup = Number.isFinite(Number(out.wash.markup)) ? Math.min(500, Math.max(0, Math.round(Number(out.wash.markup)))) : WA_AUTO.wash.markup;
  out.client.photos = Math.min(4, Math.max(0, Math.round(out.client.photos)));
  out.ask.gapSec = Math.min(60, Math.max(3, Math.round(out.ask.gapSec)));
  out.ask.max = Math.min(30, Math.max(1, Math.round(out.ask.max)));
  out.ask.noDays = Math.min(30, Math.max(0, Math.round(Number(out.ask.noDays) || 0)));
  // (v1.134: «Варианты» picked since v0.86 — the manager's own choice — stays)
  if ((k.ask?.v ?? 0) < 2 && out.ask.prices === 'offers') out.ask.prices = 'cost';
  if ((k.ask?.v ?? 0) < ASK_V && out.ask.prices === 'cost') out.ask.prices = 'price';
  out.ask.v = ASK_V;
  return out;
}

/* ---------- The wash ---------- */

const words = (s: string) => s.toLocaleUpperCase('en').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Is this line a wash — its name says one of the words as whole words («WINDSHIELD WASHER» is not). */
export function isWash(name: string, list: string[] = WASH_WORDS): boolean {
  const n = ` ${words(name)} `;
  return list.some((w) => {
    const x = words(w);
    return !!x && n.includes(` ${x} `);
  });
}

/* ---------- The words of the reports ---------- */

export interface CarFace {
  make?: string;
  model?: string;
  year?: number | string;
  plate?: Plate;
}
const carLine = (c: CarFace, lang: Lang) => {
  const name = [c.make, c.model, c.year].filter(Boolean).join(' ').trim();
  const plate = c.plate ? formatPlate(c.plate, lang) : '';
  return [name ? `*${name.replace(/\*/g, '')}*` : '', plate].filter(Boolean).join(' · ');
};

const W = {
  en: { job: 'Job', arrived: 'Car in', agreed: 'Agreed — to do', added: 'Added', ready: 'Ready', complaint: 'Complaint', todo: 'To do', mechanics: 'Mechanics', date: 'Date', driver: 'Driver', mileage: 'Mileage', work: 'Work', km: 'km', customer: 'Customer', estimate: 'Estimate', invoice: 'Invoice', changed: 'changed', payment: 'Payment received', income: 'Money in', expense: 'Expense', total: 'Total', due: 'Still due', paid: 'Paid in full', debt: 'Debt payment', method: { cash: 'Cash', card: 'Card', transfer: 'Transfer', cheque: 'Cheque', outside: 'To the owner', credit: 'On credit', voucher: 'From our balance at the shop' }, vatIncl: 'incl. VAT', for: 'For', receipt: 'Receipt', jobNo: 'JOB NO', changedExp: 'changed', gone: { expense: 'cancelled', payment: 'cancelled', income: 'cancelled' }, changedPay: 'changed', owed: (who: string, sum: string) => `Paid by ${who} with own money. To be returned: ${sum}` },
  ru: { job: 'Заказ', arrived: 'Машина принята', agreed: 'Согласовано — к работе', added: 'Добавлено', ready: 'Готово', complaint: 'Жалоба', todo: 'Сделать', mechanics: 'Механики', date: 'Дата', driver: 'Водитель', mileage: 'Пробег', work: 'Работы', km: 'км', customer: 'Клиент', estimate: 'Смета', invoice: 'Инвойс', changed: 'изменён', payment: 'Оплата получена', income: 'Приход', expense: 'Расход', total: 'Итого', due: 'Осталось оплатить', paid: 'Оплачено полностью', debt: 'Оплата долга', method: { cash: 'Наличные', card: 'Карта', transfer: 'Перевод', cheque: 'Чек', outside: 'Владельцу', credit: 'В кредит', voucher: 'С ваучера магазина' }, vatIncl: 'с VAT', for: 'За', receipt: 'Чек', jobNo: '№ заказа', changedExp: 'изменён', gone: { expense: 'отменён', payment: 'отменена', income: 'отменён' }, changedPay: 'изменена', owed: (who: string, sum: string) => `Свои деньги дал: ${who}. Вернуть: ${sum}` },
} as const;

export type WorkTrigger = 'checkin' | 'agreed' | 'added' | 'done' | 'manual';

export interface LineFace {
  title: string;
  qty?: number;
}
const listOf = (lines: LineFace[]) => lines.map((l, i) => `${i + 1}. ${l.title}${l.qty && l.qty > 1 ? ` × ${l.qty}` : ''}`);

/** To the work group: the car, the job's number, what it came with, what to do, who does it — never a price. */
export function workText(
  x: { car: CarFace; number: number; complaint?: string; lines: LineFace[]; mechanics: string[]; trigger: WorkTrigger },
  lang: Lang,
  opts: Pick<WaAuto['work'], 'complaint' | 'lines' | 'mechanics'>,
): string {
  const w = W[lang];
  const head = { checkin: w.arrived, agreed: w.agreed, added: w.added, done: w.ready, manual: '' }[x.trigger];
  const out = [carLine(x.car, lang), [`${w.job} #${x.number}`, head].filter(Boolean).join(' · ')];
  if (opts.complaint && x.complaint?.trim()) out.push(`${w.complaint}: ${x.complaint.trim()}`);
  if (opts.lines && x.lines.length) out.push('', `${x.trigger === 'added' ? w.added : w.todo}:`, ...listOf(x.lines));
  if (opts.mechanics && x.mechanics.length) out.push('', `${w.mechanics}: ${x.mechanics.join(', ')}`);
  return out.filter((l, i) => l || i > 0).join('\n').trim();
}

/**
 * v1.106 (the owner's note №107: «очередь на каждый заказ — первым закончит эту машину, вторым эту»): the queue to the work group —
 * each car in its place, its job's number; never a price.
 */
export function queueText(cars: { car: CarFace; number: number }[], lang: Lang): string {
  const head = lang === 'ru' ? 'Очередь работ' : 'Work queue';
  const job = W[lang].job;
  return [`*${head}*`, ...cars.map((x, i) => `${i + 1}. ${carLine(x.car, lang)} · ${job} #${x.number}`)].join('\n');
}

/** To a company's group: the car, the day, who brought it, its mileage, what was done — no prices. */
export function clientText(
  x: { car: CarFace; day: string; number?: number; driver?: string; mileageKm?: number; complaint?: string; lines: LineFace[] },
  lang: Lang,
  opts: Pick<WaAuto['client'], 'driver' | 'mileage' | 'lines' | 'complaint'>,
): string {
  const w = W[lang];
  // v1.19 (the owner: «в подписи под фото авто добавить JOB NO»): the job's number under the car, in bold — what the
  // company's people quote back
  const out = [carLine(x.car, lang), ...(x.number ? [`*${w.jobNo}: ${x.number}*`] : []), `${w.date}: ${formatDate(x.day)}`];
  if (opts.driver && x.driver?.trim()) out.push(`${w.driver}: ${x.driver.trim()}`);
  if (opts.mileage && x.mileageKm) out.push(`${w.mileage}: ${x.mileageKm.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-US')} ${w.km}`);
  if (opts.complaint && x.complaint?.trim()) out.push(`${w.complaint}: ${x.complaint.trim()}`);
  if (opts.lines && x.lines.length) out.push('', `${w.work}:`, ...x.lines.map((l) => `• ${l.title}${l.qty && l.qty > 1 ? ` × ${l.qty}` : ''}`));
  return out.join('\n');
}

/** The wash: the word asked for (and the plate, if asked). */
export function washText(x: { car: CarFace }, lang: Lang, opts: Pick<WaAuto['wash'], 'caption' | 'plate'>): string {
  const plate = opts.plate && x.car.plate ? formatPlate(x.car.plate, lang) : '';
  return [opts.caption.trim() || 'CAR WASH', plate].filter(Boolean).join('\n');
}

/* ---------- To the boss ---------- */

/**
 * v1.122: told before and since put right (`changed` — the sum told then) or taken off (`gone`); `day` — not today's (typed in after the
 * fact: it read as today's money).
 */
export interface MoneySince {
  changed?: { was?: number };
  gone?: boolean;
  day?: string;
}

export type BossEvent =
  | { kind: 'estimate'; number: number; car: CarFace; customer: string; lines: { title: string; gross: number }[]; total: number; version: number }
  /** `was` (v1.107): changed in place — its total before. */
  | { kind: 'invoice'; number: string; car: CarFace; customer: string; total: number; jobNumber: number; was?: number }
  | ({ kind: 'payment'; amount: number; method: string; car?: CarFace; customer: string; jobNumber?: number; due?: number } & MoneySince)
  | ({ kind: 'income'; amount: number; method: string; what: string; customer?: string; debt: boolean } & MoneySince)
  | ({ kind: 'expense'; amount: number; method: string; /** The paper did not say the way (v1.138): said as a question. */ wayAsk?: true; category: string; vendor?: string; note?: string; car?: CarFace; jobNumber?: number; parts?: { method: string; amount: number; /** Its way not said by the paper. */ ask?: true }[]; customer?: string; lines?: { name: string; qty?: number }[]; /** v1.110: a person (v1.111: or another supplier, for the shop) paid it with his own money — what is still to be returned to him. */ owed?: { name: string; fils: number } } & MoneySince);

const EMOJI: Record<BossEvent['kind'], string> = { estimate: '📋', invoice: '🧾', payment: '💵', income: '💵', expense: '💸' };

/** The boss's message with the ways as the expense has them now (v1.139): «Cash?» → «Cash» once picked, back with «Отменить» — in its first line, the rest untouched. */
export function wayPicked(text: string, e: BossEvent, lang: Lang): string {
  if (e.kind !== 'expense') return text;
  const names = W[lang].method as Record<string, string>;
  const [head, ...rest] = text.split('\n');
  let line = head;
  for (const p of e.parts?.length ? e.parts : [{ method: e.method, ask: e.wayAsk }]) {
    const word = names[p.method] ?? p.method;
    const at = line.lastIndexOf(word);
    if (at < 0) continue;
    const after = line.slice(at + word.length).replace(/^\?/, '');
    line = line.slice(0, at + word.length) + (p.ask ? '?' : '') + after;
  }
  return [line, ...rest].join('\n');
}

/** A line to the boss for what just happened — amounts with VAT, as the garage's money book has them. */
export function bossText(e: BossEvent, lang: Lang): string {
  const w = W[lang];
  const money = (f: number) => formatAed(f, lang);
  const way = (m: string) => (w.method as Record<string, string>)[m] ?? m;
  // «changed: 480.00 AED → 520.00 AED», «cancelled: 480.00 AED», or the sum alone; the day after the way it was paid
  const sum = (x: MoneySince & { amount: number }, changed: string, gone: string) => (x.gone ? `${gone}: ` : x.changed ? `${changed}: ${x.changed.was !== undefined && x.changed.was !== x.amount ? `${money(x.changed.was)} → ` : ''}` : '') + money(x.amount);
  const on = (x: MoneySince) => (x.day ? ` · ${formatDate(x.day)}` : '');
  const job = (n?: number, car?: CarFace) => [n ? `${w.job} #${n}` : '', car ? carLine(car, lang) : ''].filter(Boolean).join(' · ');
  switch (e.kind) {
    case 'estimate':
      return [
        `${EMOJI.estimate} *${w.estimate}${e.version > 1 ? ` v${e.version}` : ''}* · ${money(e.total)}`,
        job(e.number, e.car),
        `${w.customer}: ${e.customer}`,
        '',
        ...e.lines.map((l, i) => `${i + 1}. ${l.title} — ${money(l.gross)}`),
        '',
        `${w.total}: ${money(e.total)} (${w.vatIncl})`,
      ].join('\n');
    case 'invoice':
      return [e.was === undefined ? `${EMOJI.invoice} *${w.invoice} ${e.number}* · ${money(e.total)}` : `${EMOJI.invoice} *${w.invoice} ${e.number}* · ${w.changed}: ${e.was === e.total ? '' : `${money(e.was)} → `}${money(e.total)}`, job(e.jobNumber, e.car), `${w.customer}: ${e.customer}`].join('\n');
    case 'payment':
      return [`${EMOJI.payment} *${w.payment}* · ${sum(e, w.changedPay, w.gone.payment)} · ${way(e.method)}${on(e)}`, job(e.jobNumber, e.car), `${w.customer}: ${e.customer}`, e.due === undefined || e.gone ? '' : e.due > 0 ? `${w.due}: ${money(e.due)}` : w.paid].filter(Boolean).join('\n');
    case 'income':
      return [`${EMOJI.income} *${e.debt ? w.debt : w.income}* · ${sum(e, e.debt ? w.changedPay : w.changedExp, e.debt ? w.gone.payment : w.gone.income)} · ${way(e.method)}${on(e)}`, e.customer ? `${w.customer}: ${e.customer}` : '', e.debt ? '' : e.what].filter(Boolean).join('\n');
    case 'expense':
      return [
        `${EMOJI.expense} *${w.expense}* · ${sum(e, w.changedExp, w.gone.expense)} · ${e.parts?.length ? e.parts.map((p) => `${way(p.method)}${p.ask ? '?' : ''} ${money(p.amount)}`).join(' + ') : way(e.method) + (e.wayAsk ? '?' : '')}${on(e)}`,
        [e.category, e.vendor].filter(Boolean).join(' · '),
        e.owed ? w.owed(e.owed.name, money(e.owed.fils)) : '',
        e.note?.trim() ? e.note.trim() : '',
        e.jobNumber || e.car ? `${w.for}: ${job(e.jobNumber, e.car)}` : '',
        e.customer ? `${w.customer}: ${e.customer}` : '',
        // The paper's positions (v0.81, sent by hand once its job is picked): one a line.
        ...(e.lines?.length ? ['', ...e.lines.map((l, i) => `${i + 1}. ${l.name}${l.qty && l.qty !== 1 ? ` × ${l.qty}` : ''}`)] : []),
      ]
        .filter(Boolean)
        .join('\n');
  }
}
