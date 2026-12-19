import { daysBetween, dubaiAt, dubaiDate, dubaiTime, shiftDay } from './dates';
import { printedOwner } from './mulkiya';
import { matchPartName } from './partsVocab';
import { CAR_MAKES } from './partMatch';
import { normalizePlate } from './plates';
import { normalizePhone } from './phone';
import type { Emirate, Plate } from './types';
import { checkDigitOk, makeMatches, vinsInText } from './vin';

/*
 * A customer's request in WhatsApp made a job by itself (v0.90, the owner's note #69: «на такие запросы в ватсапе им должен
 * реагировать и автоматически создавать заявку/карточку заказа» — the screenshot: «I want to change engine mounting»,
 * «Nissan Altima 2015», «Original or duplicate?», «Tell me both prices» and a photo of the car's registration card).
 * Pure: what is a request worth asking the AI about (most messages are not), and what of its answer the app takes.
 *  - asked only when the messages name a car (a make, a model the garage knows, a VIN) and a part or work (the garage's
 *    dictionary of parts, the words of asking: change, repair, price…);
 *  - taken: the make if it is a maker, the year if it can be, the plate only whole (emirate, code, number) — without it no
 *    job is made (the board must know the car); the VIN only with its check digit right and of that make;
 *  - a part asked «original or duplicate» — two lines, ORIGINAL and AFTERMARKET, and two options of the quote (v0.90 #72).
 */

const ASK_WORDS =
  /\b(change|chang|replace|repair|fix|service|servic|check|install|fit|price|prices|cost|how much|quotation|quote|estimate|need|want|original|duplicate|genuine|aftermarket)\b|поменя|замен|ремонт|почин|сколько|цен[аыу]|смет|нужн|оригинал|копи|تغيير|غير|بدل|تبديل|تصليح|اصلاح|إصلاح|صيانة|فحص|كم سعر|سعر|قطعة|قطع|غيار|ابغى|أبغى|ابي|أبي|محتاج|اصلي|أصلي|تجاري/i;

/** Arabic names of the makes and models the garage sees (audit 27/11), as the chats write them. */
const CARS_AR = /تويوتا|نيسان|لكزس|هوندا|ميتسوبيشي|متسوبيشي|هيونداي|هونداي|كيا|مرسيدس|بي ام|شفروليه|شيفروليه|فورد|جيب|مازدا|سوزوكي|لاندكروزر|لاند كروزر|باترول|كامري|برادو|يارس|كورولا|هايلكس|اكورد|سيفيك|التيما|صني|رنج روفر/;

/**
 * v1.55: a plate written in the words — an emirate, then its code and number («DXB Q 12345», «Sharjah 3 45678», «Дубай K 54321»):
 * the boss often names the car by its plate alone.
 */
const PLATE_IN_TEXT =
  /(^|[^\p{L}])(dxb|dubai|auh|abu ?dhabi|shj|sharjah|ajm|ajman|rak|ras ?al ?khaimah|uaq|umm ?al ?quwain|fuj|fujairah|дубай|дубаи|шарджа|абу-?даби|аджман|دبي|الشارقة|ابوظبي|أبوظبي|عجمان)[\s:.-]*([\p{L}]{1,2}[\s.-]*|\d{1,2}[\s.-]+)?\d{2,5}(?!\d)/iu;

/** The words of a chat that name a car: a maker, a model the garage has had, a VIN or (v1.55) a plate. */
export function namesCar(text: string, models: Set<string>): boolean {
  if (vinsInText(text.toUpperCase()).length || CARS_AR.test(text) || PLATE_IN_TEXT.test(text)) return true;
  const words = text.toLowerCase().split(/[^a-z0-9а-яё-]+/i).filter(Boolean);
  return words.some((w) => CAR_MAKES.has(w) || (w.length >= 3 && models.has(w)));
}

/** Worth asking the AI: a car is named and something is asked of it (a part, a repair, a price). */
export function looksLikeRequest(texts: string[], models: Set<string>): boolean {
  const all = texts.join('\n');
  if (!namesCar(all, models)) return false;
  return ASK_WORDS.test(all) || texts.some((t) => matchPartName(t).known);
}

/**
 * v0.98 (the manager: «чат от владельца гаража… отправляет техпаспорта клиентов, пересылает сообщения клиентов с жалобами, что
 * нужно делать, и список запчастей»): the boss's chat (and the garage's own) is where requests come by — a burst there is
 * worth the AI's look with a picture, something passed on, or words that look like a request (its voice notes written down);
 * a customer's own chat — only its words that look like one.
 */
export function worthAsking(texts: string[], models: Set<string>, burst: { work: boolean; forwarded: boolean; picture: boolean }): boolean {
  if (burst.work && (burst.forwarded || burst.picture)) return true;
  // v1.55: the boss names a car — a request, however it is said («Patrol — кондиционер не холодит» has no word of asking).
  if (burst.work && namesCar(texts.join('\n'), models)) return true;
  return looksLikeRequest(texts, models);
}

/**
 * v1.03 (the owner: «ИИ быстро и моментально… обрабатывало быстро» — the messages are looked at 20 s after the last one, not a
 * minute, so a conversation may come in two pieces): a piece that goes on with a request just made of the messages before it
 * («also the brakes», a voice note) — no car of its own, work asked. It is looked at with those messages, so the AI knows the
 * car and its job takes the new lines.
 */
export function goesOn(texts: string[], models: Set<string>): boolean {
  const all = texts.join('\n');
  if (!all.trim() || namesCar(all, models)) return false;
  // (v1.30: «tomorrow at 10» after the request — the day the car comes, said in a piece of its own)
  return ASK_WORDS.test(all) || texts.some(namesPart) || saysWhen(texts);
}

/**
 * v1.55 (the owner: «каждый день часто босс… отправляет мульку и тексты с запросами… часто я пропускаю это, забываю прописать»):
 * the boss's chat since the last look, cut where it was quiet longer than `gap` — each piece a request of its own, oldest first
 * (before, only the last half hour was looked at: the morning's requests were lost when the app opened in the evening).
 */
export function runsOf<T extends { t: number }>(msgs: T[], gap: number): T[][] {
  const out: T[][] = [];
  for (const m of [...msgs].sort((a, b) => a.t - b.t)) {
    const cur = out.at(-1);
    if (cur && m.t - cur[cur.length - 1].t <= gap) cur.push(m);
    else out.push([m]);
  }
  return out;
}

/*
 * v1.30 (the owner's note #34, 02/12: «где вкладка букинг, автоматическое добавление из ватсапа чата босса также, чтение
 * моментальным должно быть»): a request that says when the car comes is a booking — the job goes to «Запись» on that day and
 * time, not to «Заявки». The AI says the day (it knows the day the last message was sent); the app takes it only when the
 * words themselves speak of a day or a time, only from that day on and up to two months ahead.
 */
const WHEN_EN =
  /\b(today|tonight|tomorrow|tomorow|tmrw|tmr|morning|evening|afternoon|noon|monday|tuesday|wednesday|thursday|friday|saturday|sunday|appointment|booking|book)\b|\b\d{1,2}(:\d{2})?\s?(am|pm)\b|\b\d{1,2}:\d{2}\b|\bat \d{1,2}\b|\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b|\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/i; // (a date — with a slash, or dots and its year: «2.5» is an engine)
// (\b does not see Cyrillic letters: a word's start is «not a letter before it»)
const WHEN_RU = /(^|[^а-яё])(сегодня|завтра|послезавтра|утр|вечер|понедельник|вторник|среду|среда|четверг|пятниц|суббот|воскресень|запис)|(^|\s)в \d{1,2}(?!\d)/i;
const WHEN_AR = /اليوم|بكرة|بكره|باكر|غدا|الصبح|الصباح|المساء|مساء|العصر|الظهر|الساعة|الأحد|الاحد|الاثنين|الإثنين|الثلاثاء|الأربعاء|الاربعاء|الخميس|الجمعة|السبت|موعد|حجز|[٠-٩]{1,2}:[٠-٩]{2}/;

/** The words speak of a day or a time («tomorrow 10am», «в пятницу», «بكرة الساعة ٤»). */
export function saysWhen(texts: string[]): boolean {
  return texts.some((t) => WHEN_EN.test(t) || WHEN_RU.test(t) || WHEN_AR.test(t));
}

/**
 * The moment of the booking (ISO): the AI's day — from the day the last message was sent, at most 60 days on — and its time
 * («HH:MM», 24 h); no time said — 09:00 (today: the next full hour). A moment more than an hour before the message is no
 * booking (it tells of the past).
 */
export function bookingOf(when: AiRequest['when'], sent: Date): string | undefined {
  const day = String(when?.date ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || shiftDay(day, 0) !== day) return undefined;
  const ahead = daysBetween(dubaiDate(sent), day);
  if (!(ahead >= 0 && ahead <= 60)) return undefined;
  const m = /^(\d{1,2})[:.](\d{2})$/.exec(String(when?.time ?? '').trim());
  let at: string;
  if (m && Number(m[1]) < 24 && Number(m[2]) < 60) at = dubaiAt(day, Number(m[1]), Number(m[2]));
  else if (ahead > 0) at = dubaiAt(day, 9);
  else at = dubaiAt(day, Math.min(23, Number(dubaiTime(sent.toISOString()).slice(0, 2)) + 1));
  return new Date(at).getTime() < sent.getTime() - 3600_000 ? undefined : at;
}

/**
 * A part the garage's dictionary knows, anywhere in a short message («and the engine mount», «brake pads too») — as it is
 * written (a word put right by the dictionary is no part: «thanks» is not a TANK), a word of three letters at least.
 */
function namesPart(text: string): boolean {
  const whole = matchPartName(text);
  if (whole.known && !whole.changed) return true;
  const words = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  if (!words.length || words.length > 30) return false;
  for (let n = Math.min(4, words.length); n >= 1; n--)
    for (let i = 0; i + n <= words.length; i++) {
      const piece = words.slice(i, i + n).join(' ');
      if (!/\p{L}{3,}/u.test(piece)) continue;
      const m = matchPartName(piece);
      if (m.known && !m.changed) return true;
    }
  return false;
}

/**
 * v1.55: one car the messages ask about — the boss sends several cards and requests in a row; each its own job. `cards` — the
 * numbers of the attached pictures that are its registration card (front first); `complaint` — what is wrong or asked, in
 * English, as the job card says it; `phone` — the owner's number if written.
 */
export interface AiCar {
  make?: string;
  model?: string;
  year?: number;
  plate?: { emirate?: string; code?: string; number?: string };
  vin?: string;
  cards?: number[];
  /** v1.78: the pictures (1-based) of its VIN plate or sticker (not its card). */
  vins?: number[];
  owner?: string;
  /** v1.98 (the owner's note #93): where the owner's name is from — said in the messages, or printed on its registration card. */
  ownerBy?: 'said' | 'card' | '';
  phone?: string;
  items?: { name: string; kind: 'part' | 'work'; both?: boolean }[];
  complaint?: string;
  when?: { date?: string; time?: string };
}

/** What the AI said of the messages (server/src/ai.mjs `request`). */
export interface AiRequest {
  isRequest: boolean;
  /** v1.55: each car asked about (the server since v1.55; the fields below — the first car, as before). */
  cars?: AiCar[];
  /** v0.98: what the picture with them is — the car's registration card goes onto the car. */
  picture?: string;
  car?: { make?: string; model?: string; year?: number; plate?: { emirate?: string; code?: string; number?: string }; vin?: string };
  items?: { name: string; kind: 'part' | 'work'; both?: boolean }[];
  owner?: string;
  /** v1.30: when the car is booked to come — the day «YYYY-MM-DD» and the time «HH:MM» ("" — not said). */
  when?: { date?: string; time?: string };
  confidence: number;
}

/** The job the app makes of it. */
export interface RequestPlan {
  make: string;
  model: string;
  year?: number;
  plate?: Plate;
  vin?: string;
  lines: { titleEn: string; kind: 'part' | 'labor'; side?: 'original' | 'copy' }[];
  /** Two options of the quote: the originals, the copies (the other lines in both). */
  options: boolean;
  owner: string;
  /** v1.98 (note #93): the name is the one printed on its registration card (not said in the messages). */
  ownerFromCard?: boolean;
  /** v0.98: the picture is the car's registration card (Mulkiya). */
  registration: boolean;
  /** v1.30: a booking — the moment the car comes (`bookingOf`); its job is in «Запись». */
  bookedFor?: string;
  /** v1.55: the attached pictures (1-based) that are this car's registration card, front first. */
  cards: number[];
  /** v1.55: the complaint in English, a point a line ("" — the AI said none). */
  complaint: string;
  /** v1.55: the owner's phone, E.164 ("" — not written). */
  phone: string;
  /** v1.78: the attached pictures (1-based) of its VIN plate or sticker — kept as the car's VIN photo. */
  vinPics: number[];
}

const EMIRATES: Emirate[] = ['DXB', 'AUH', 'SHJ', 'AJM', 'RAK', 'UAQ', 'FUJ'];
const EMIRATE_WORDS: [RegExp, Emirate][] = [
  [/dub|dxb|дуб/i, 'DXB'],
  [/abu|auh|абу/i, 'AUH'],
  [/shar|shj|шар/i, 'SHJ'],
  [/ajm|адж/i, 'AJM'],
  [/ras|rak|рас/i, 'RAK'],
  [/umm|uaq|умм/i, 'UAQ'],
  [/fuj|фуд/i, 'FUJ'],
];

/** A plate only whole: an emirate, a code, a number of 1–5 digits. */
export function plateOf(p: { emirate?: string; code?: string; number?: string } | undefined): Plate | undefined {
  if (!p) return undefined;
  const raw = String(p.emirate ?? '').trim();
  const emirate = (EMIRATES as string[]).includes(raw.toUpperCase()) ? (raw.toUpperCase() as Emirate) : EMIRATE_WORDS.find(([re]) => re.test(raw))?.[1];
  const plate = normalizePlate({ emirate: emirate ?? 'DXB', code: String(p.code ?? ''), number: String(p.number ?? '') });
  if (!emirate || !plate.code || !/^\d{1,5}$/.test(plate.number) || plate.code.length > 3) return undefined;
  return plate;
}

const caps = (s: string) => s.replace(/\s+/g, ' ').trim().toUpperCase();
const PLAIN_SIDE = /\b(ORIGINAL|GENUINE|OEM|DUPLICATE|AFTERMARKET|COPY)\b/g;

/** The AI's complaint as the job card takes it: a point a line, no bullets, at most 600 characters. */
export function complaintOf(text: string | undefined): string {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•·]|\d+[.)])\s*/, '').trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, 600);
}

/**
 * What of the AI's answer is taken: a job for each car it names (none — not a request, or not sure enough). `now` — when the
 * last message was sent; `texts` — the words the AI was given: its day of a booking is taken only when they speak of one
 * (v1.30), and a booking needs no lines («Camry comes tomorrow at 10»); v1.55 — nor a complaint said without its parts.
 */
export function requestPlans(ai: AiRequest, now = new Date(), texts?: string[], opts: { manual?: boolean } = {}): RequestPlan[] {
  // v1.78 (the owner's note #54): the manager picked the photo himself — a request whatever the AI thinks of the words; a car known
  // by its plate, its VIN or its registration card is a job even with nothing said of its work («сразу из такого состояния создать
  // заказ со всеми данными»).
  if (!ai || (!opts.manual && (!ai.isRequest || !(ai.confidence >= 0.6)))) return [];
  const many = Array.isArray(ai.cars) && ai.cars.length > 0;
  const cars: AiCar[] = many ? ai.cars!.slice(0, 6) : [{ ...(ai.car ?? {}), items: ai.items, owner: ai.owner, when: ai.when }];
  return cars.map((c) => planOf(c, now, texts, many ? undefined : ai.picture === 'registration', opts.manual)).filter((p): p is RequestPlan => !!p);
}

/** The first car's job — as before v1.55 (one car a request). */
export function requestPlan(ai: AiRequest, now = new Date(), texts?: string[]): RequestPlan | undefined {
  return requestPlans(ai, now, texts)[0];
}

/**
 * The car's owner (v1.98, the owner's note #93: «пропускает часто имя клиента, хотя в мулкии всё есть»): the name said in the
 * messages as it is; else the one printed on its registration card — only with the card among the pictures, tidied
 * (domain/mulkiya.ts `printedOwner`); none — "".
 */
function ownerOf(c: AiCar, card: boolean): { owner: string; ownerFromCard?: boolean } {
  const said = String(c.owner ?? '').trim().slice(0, 60);
  if (c.ownerBy !== 'card') return { owner: said };
  const printed = card ? printedOwner(said) : undefined;
  return printed ? { owner: printed, ownerFromCard: true } : { owner: '' };
}

/** The picture numbers the AI named: whole, 1–8, each once, at most two. */
const picsOf = (list: unknown): number[] => [...new Set((Array.isArray(list) ? list : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 8))].slice(0, 2);

function planOf(c: AiCar, now: Date, texts: string[] | undefined, legacyCard: boolean | undefined, manual = false): RequestPlan | undefined {
  const items = (Array.isArray(c?.items) ? c.items : []).filter((i) => i && typeof i.name === 'string' && caps(i.name));
  const bookedFor = texts && saysWhen(texts) ? bookingOf(c.when, now) : undefined;
  const complaint = complaintOf(c.complaint);
  const cards = picsOf(c?.cards);
  const vinPics = picsOf(c?.vins).filter((n) => !cards.includes(n));
  // (v1.78: picked by hand — the car itself is enough: its plate, its VIN, its registration card)
  const carKnown = !!plateOf(c?.plate) || !!String(c?.vin ?? '').trim() || cards.length > 0;
  if (!items.length && !bookedFor && !complaint && !(manual && carKnown)) return undefined;
  const make = String(c.make ?? '').trim();
  const model = String(c.model ?? '').trim();
  const known = CAR_MAKES.has(make.toLowerCase().split(/\s+/)[0] ?? '');
  const y = Number(c.year);
  const year = Number.isInteger(y) && y >= 1980 && y <= now.getFullYear() + 1 ? y : undefined;
  const v = String(c.vin ?? '').toUpperCase().replace(/\s/g, '');
  const vin = checkDigitOk(v) && makeMatches(v, make) !== false ? v : undefined;
  const lines: RequestPlan['lines'] = [];
  let options = false;
  for (const i of items.slice(0, 12)) {
    const kind = i.kind === 'work' ? 'labor' : 'part';
    const name = caps(i.name);
    if (kind === 'part' && i.both) {
      const base = name.replace(PLAIN_SIDE, ' ').replace(/\s+/g, ' ').trim();
      lines.push({ titleEn: `${base} ORIGINAL`, kind, side: 'original' }, { titleEn: `${base} AFTERMARKET`, kind, side: 'copy' });
      options = true;
    } else lines.push({ titleEn: name, kind });
  }
  return {
    make: known ? make : '',
    model: known ? model : '',
    year,
    plate: plateOf(c.plate),
    vin,
    lines,
    options,
    ...ownerOf(c, legacyCard ?? cards.length > 0),
    registration: legacyCard ?? cards.length > 0,
    ...(bookedFor ? { bookedFor } : {}),
    cards,
    complaint,
    phone: normalizePhone(String(c.phone ?? '')) ?? '',
    vinPics,
  };
}
