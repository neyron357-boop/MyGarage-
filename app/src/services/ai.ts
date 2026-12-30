import { db } from '../db/db';
import type { Lang } from '../domain/types';
import { aiKindOf, type AiDetail, type AiName, type AiVin, detailFix, nameFix, onlyTypos, vinFill } from '../domain/ai';
import type { AiAnswer } from '../domain/customerReply';
import type { AiTodoChat } from '../domain/todos';
import { onlyChips } from '../domain/lineDetail';
import { dubaiDate, nowIso } from '../domain/dates';
import { itemTitle, lineName } from '../domain/items';
import { matchPartName } from '../domain/partsVocab';
import type { OrderItem, Vehicle } from '../domain/types';
import { isVin, makeMatches } from '../domain/vin';
import { canonicalMake, canonicalModel } from '../domain/carCatalog';
import { photoSays, type VinSaid } from '../domain/carPhoto';
import { checkCarByVin } from './carPhoto';
import { stemCar, vinStem } from '../domain/vinDecode';
import { callJson, SyncError } from './sync/api';
import { syncConfig } from './sync/config';
import { aiTrust, type TrustKind } from './aiTrust';
import { syncLabourNames } from './labourName';
import { ensureFollowUps, ensureLabourLine } from './estimate';
import { FOLLOW_NEEDS, followScopes, followUnknown, nameOf, type FollowNeed } from '../domain/followUps';
import { liveLines } from '../domain/flow';
import { LABOUR_AI_V, LABOUR_JOIN, labourWords, namedByParts, partNames, partsKey, plainLabour, workSaid } from '../domain/labourName';
import { linesByGroup } from '../domain/lineGroups';
import { keepLabourSaid, labourSaidAs, labourUnknown } from './labourLine';
import { tFor } from '../i18n';

/*
 * The garage's AI on this device (v0.48): questions go to the garage's server (server/src/ai.mjs — Gemini with the key
 * kept on the garage's computer, never here), what of the answer is taken is decided by domain/ai.ts. It works by
 * itself and quietly: no server, no key, no network — nothing happens and nothing is said; what it did is said once
 * (AiNotices: a toast with «Отменить»).
 *
 * v0.49 (the user: «чтобы большую часть задач приложение само делало без ИИ»): the app answers first, the AI last —
 * a part's name by the dictionary (domain/partsVocab.ts) and by lines typed the same before; a VIN — not asked about
 * when the card is full.
 *
 * What it does now: a VIN read into the car's card, a part's name put right, a supplier's receipt read
 * (services/receipts.ts). The search for a part's number, diagram and photos in the catalogues (v0.48–v0.84) is gone
 * (v0.85, the owner: «Убери поиск каталогов полностью, направим ИИ на более нужные и с меньшим расходом. Оставь
 * определения VIN.»): not to come back without his word.
 */

export type AiPath = 'vin' | 'part-name' | 'follow' | 'detail' | 'receipt' | 'labour' | 'labour-price' | 'labour-time' | 'reply' | 'roles' | 'car' | 'request' | 'translate' | 'voice' | 'picture' | 'payment' | 'lines' | 'turn' | 'group' | 'client' | 'story' | 'suppliers' | 'label' | 'answer' | 'complaint' | 'vin-photo' | 'plate' | 'dictate' | 'my-reply' | 'todo' | 'warranty' | 'heard' | 'zam' | 'shelf' | 'group-photos' | 'dtc' | 'diag-summary' | 'line-check' | 'detail-auto' | 'expense-cats' | 'day-video' | 'story-voice';
type Transport = (path: AiPath, body: unknown) => Promise<unknown>;
let transport: Transport | undefined;
/** The server's part played by a test (and by the browser scenario). */
export function setAiTransport(t: Transport | undefined) {
  transport = t;
}

/** A device paired with the garage's server asks it (the server says «ai off» without a key — quietly nothing). */
export const aiOn = (): boolean => !!transport || !!syncConfig();

/** What the AI is working on now — `car:<vehicleId>`, `name:<itemId>`: the app shows it at work. */
const working = new Set<string>();
const workListeners = new Set<() => void>();
let workVersion = 0;
const workChanged = () => {
  workVersion++;
  workListeners.forEach((f) => f());
};
export const aiWorking = (key: string): boolean => working.has(key);
export const aiWorkVersion = (): number => workVersion;
export function subscribeAiWork(fn: () => void): () => void {
  workListeners.add(fn);
  return () => void workListeners.delete(fn);
}

/** One question to the garage's server (the receipts' service asks too). */
export async function askAi<T>(path: AiPath, body: unknown, key: string, timeout = 110_000): Promise<T> {
  working.add(key);
  workChanged();
  try {
    if (transport) return (await transport(path, body)) as T;
    const cfg = syncConfig();
    if (!cfg) throw new Error('no server');
    // v1.86 (the AI audit С8): how long this device waits — the server answers before it or stops the question (never paid for after)
    const r = await callJson<T>(cfg, `/api/ai/${path}?wait=${timeout}`, { method: 'POST', body, timeout });
    heard();
    return r;
  } catch (e) {
    heard(e);
    throw e;
  } finally {
    working.delete(key);
    workChanged();
  }
}

/**
 * How the garage's AI stands (Настройки → Данные → Сервер): on the server, or not; v1.48 (audit У4) — silent since when and why
 * (`why`: «key» — the key not taken, «quota» — Gemini's limit, «down» — no model answered; '' — it answers).
 */
export async function aiStatus(): Promise<{ on: boolean; why?: '' | 'key' | 'quota' | 'down'; whyAt?: string }> {
  const cfg = syncConfig();
  if (!cfg) return { on: false };
  try {
    return await callJson<{ on: boolean; why?: '' | 'key' | 'quota' | 'down'; whyAt?: string }>(cfg, '/api/ai/status', { timeout: 15_000 });
  } catch {
    return { on: false };
  }
}

/*
 * v1.48 (the AI audit У4: «нет сервера, ключа или ответа — приложение молчит; менеджер не знает, что ИИ сегодня выключен»): what a
 * person can put right is said — once a day each: the key not set (once the AI has answered on this device), the key not taken,
 * Gemini's limit reached. The network, a server starting again, a busy model — quiet, as the sync is (v0.42.1); the server's card
 * in «Настройки» says the rest.
 */
export type AiDown = 'off' | 'key' | 'quota';
const downListeners = new Set<(why: AiDown) => void>();
export function onAiDown(fn: (why: AiDown) => void): () => void {
  downListeners.add(fn);
  return () => void downListeners.delete(fn);
}
const OK_KEY = 'mygarage.aiOk';
const SAID_KEY = 'mygarage.aiDownSaid';
/** Where the device keeps nothing (private mode, the tests): remembered while the app is open. */
const keptHere = new Map<string, string>();
const kept = (k: string): string | null => {
  try {
    if (typeof localStorage !== 'undefined') return localStorage.getItem(k);
  } catch {
    // as remembered here
  }
  return keptHere.get(k) ?? null;
};
const keep = (k: string, v: string) => {
  keptHere.set(k, v);
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(k, v);
  } catch {
    // remembered here only
  }
};
/** What the server's answer says of the AI (no error — it answered). */
export function aiDownOf(e: unknown): AiDown | undefined {
  if (!(e instanceof SyncError)) return undefined;
  const m = e.message;
  if (e.status === 503 && /ai off/i.test(m)) return 'off';
  if (!/gemini/i.test(m)) return undefined;
  if (e.status === 401 || e.status === 403 || (e.status === 400 && /api[ _-]?key/i.test(m))) return 'key';
  if (e.status === 429) return 'quota';
  return undefined;
}
function heard(e?: unknown) {
  if (e === undefined) {
    if (kept(OK_KEY) !== '1') keep(OK_KEY, '1');
    return;
  }
  const why = aiDownOf(e);
  if (!why || (why === 'off' && kept(OK_KEY) !== '1')) return;
  const said = `${dubaiDate()}:${why}`;
  if (kept(SAID_KEY) === said) return;
  keep(SAID_KEY, said);
  downListeners.forEach((f) => f(why));
}

/** A part number looked up on Yandex (the globe by «Номер» in a part's sheet). */
export const yandexUrl = (number: string): string => `https://yandex.ru/search/?text=${encodeURIComponent(number.trim())}`;

export type CarFill = Partial<Pick<Vehicle, 'make' | 'model' | 'year' | 'engine' | 'type' | 'color'>>;
/**
 * v1.110 (the calm-decisions audit, D1, Н1): what «Отменить» of a card about a job left (services/aiJobUndo.ts): `stayed` — so many
 * lines somebody works on already; `ask` — the job itself: it holds documents, money or somebody's work — deleting it is asked first.
 */
export type UndoLeft = { stayed: number } | { ask: { id: string; number: number } };

/** v1.80: what a group's photo put on a job (services/groupPhotos.ts). */
export interface GroupPhotoNotice {
  orderId: string;
  number: number;
  car: string;
  line: string;
  detail?: string;
  fils?: number;
  /** A wash: its own price (the line's purchase); `fils` — the customer's, with the markup. */
  cost?: number;
  made?: boolean;
  late?: boolean;
  undo?: () => Promise<UndoLeft | void>;
}

export type AiNotice =
  /** `from: 'garage'` (v0.88): said by the garage's own car of the same VIN, not by the AI; `'photo'` (v0.89): seen on its photo by the AI. */
  | { kind: 'car'; vehicleId: string; filled: CarFill; from?: 'garage' | 'photo'; undo: () => Promise<void> }
  | { kind: 'name'; itemId: string; from: string; to: string; undo: () => Promise<void> }
  /** A line's description put right (v1.33). */
  | { kind: 'detail'; itemId: string; from: string; to: string; undo: () => Promise<void> }
  /** A supplier's receipt read and recorded as an expense (v0.50, services/receipts.ts). */
  /**
   * v1.76: the garage's AI said the job's lines need a service after them (an alignment, a disc skimming, the AC's gas) — the lines it
   * added (domain/followUps.ts); «Отменить» takes them off (not again on that job).
   */
  | { kind: 'follow'; orderId: string; lines: { title: string; qty: number; for: string[] }[]; undo: () => Promise<void> }
  /** v1.107: expenses with no category sorted by the AI — into categories there are or ones it made (services/expenseCats.ts). */
  | { kind: 'expenseCats'; moves: { expenseId: string; what: string; amountFils: number; cat: { ru: string; en: string } }[]; made: { ru: string; en: string }[]; undo: () => Promise<void> }
  /** v1.85: the labour of what the garage's price list does not know, said by the AI (`what` — the parts or the work) and put on the labour charge. */
  | { kind: 'labourPrice'; orderId: string; itemId: string; what: string[]; fils: number; undo: () => Promise<void> }
  /** A customer's request in WhatsApp made a job of «Заявки» (v0.90, services/waRequest.ts); `merged` (v1.110) — it went onto the car's open job. */
  | { kind: 'request'; orderId: string; number: number; car: string; /** v1.30: a booking — when the car comes. */ booked?: string; /** v1.78: made of a photo the manager picked (note #54). */ manual?: boolean; merged?: boolean; undo: () => Promise<UndoLeft | void> }
  /** v1.120: a person asked where the garage is — the server sent its location by itself (services/placeAsk.ts); «Отменить» takes it back. */
  | { kind: 'place'; chat: string; name: string; undo?: () => Promise<void> }
  /** v1.78: a talk recorded while lines were added held no words (none, or none to make out) — the note taken off (services/heardNotes.ts). */
  | { kind: 'heard'; orderId: string; number?: number; why: 'none' | 'unclear'; undo: () => Promise<void> }
  /**
   * v1.80 (the owner's notes #57, #58): a group's photo made into a job's line (services/groupPhotos.ts) — `oil`: the work group's new
   * oil at the car (the line and its description; `made` — the job made for it); `wash`: the wash's price on the wash line. `late` —
   * the job's invoice is out: nothing put, said only (no undo).
   */
  | ({ kind: 'oil' } & GroupPhotoNotice)
  | ({ kind: 'wash' } & GroupPhotoNotice)
  /** `by` (v1.48): read by the phone itself or by the AI — only the AI's is counted (services/aiTrust.ts). */
  | { kind: 'expense'; by?: 'phone' | 'ai'; expenseId: string; amountFils: number; vendor?: string; date: string; dateSure: boolean; method?: string; methodSure?: boolean; job?: { number: number; car: string }; supplier?: { name: string; added: boolean }; items: number; close: boolean; undo: () => Promise<void> };

const listeners = new Set<(n: AiNotice) => void>();
/** What the AI did by itself (the app's notices show it, with «Отменить»). */
export function onAiNotice(fn: (n: AiNotice) => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}
/**
 * Said to the screens — and counted (v1.48, audit У1): the AI's work taken; its «Отменить» — undone. Said by the garage's own cars
 * (no AI) or read by the phone itself — not counted.
 */
const notify = (n: AiNotice) => {
  const kind = trustOf(n);
  // v1.80: said only (a group's photo after the job's invoice) — nothing taken, nothing to undo
  if (kind && n.undo) aiTrust(kind, 'taken');
  const undo = n.undo;
  const shown: AiNotice =
    kind && undo
      ? ({
          ...n,
          undo: async () => {
            aiTrust(kind, 'undone');
            return await undo();
          },
        } as AiNotice)
      : n;
  listeners.forEach((f) => f(shown));
};
function trustOf(n: AiNotice): TrustKind | undefined {
  if (n.kind === 'car') return n.from === 'garage' ? undefined : n.from === 'photo' ? 'car' : 'vin';
  if (n.kind === 'expense') return n.by === 'ai' ? 'receipt' : undefined;
  return n.kind;
}
/** Said by another service of the AI's (the receipts'). */
export const notifyAi = notify;

/** One question at a time about one car or one line. */
const asking = new Set<string>();

/**
 * Names looked at before: what was typed → the line that holds the answer (step 2 of `aiFixPartName`). v1.65: it walked every
 * line of the garage with a filter for each line added — a cursor over thousands of records on the phone, the lines' table held
 * while the next line waited to be written. Now one read of the lines, once, and what this device puts right after it.
 */
type Looked = Pick<OrderItem, 'id' | 'aiName' | 'titleEn' | 'titleRu'>;
/**
 * v1.132 (№156): until then an answer with one word said another way was thrown away whole, and the line kept «nothing to put right» —
 * that is no answer for the next line typed so: it is asked about again (the garage's server has the AI's answer kept, no tokens). Of
 * that answer only the mistakes beside a reworded word are taken: a whole one would have been put in then — it was, and «Отменить» took it.
 */
const TYPOS_APART_SINCE = '2026-12-28T16:00:00.000Z';
const answered = (i: Looked): boolean => !!i.aiName && (i.aiName.at >= TYPOS_APART_SINCE || (!!i.aiName.to && i.aiName.to !== i.aiName.from) || (!!i.titleRu && !!i.titleEn && i.titleEn !== i.titleRu));
let looked: { db: string; names: Promise<Map<string, Looked>> } | undefined;
function lookedAt(): Promise<Map<string, Looked>> {
  if (looked?.db === db.name) return looked.names;
  const names = db.items.toArray().then((all) => {
    const m = new Map<string, Looked>();
    for (const i of all) if (i.kind !== 'discount' && i.aiName?.from && (!m.has(i.aiName.from) || (answered(i) && !answered(m.get(i.aiName.from)!)))) m.set(i.aiName.from, { id: i.id, aiName: i.aiName, titleEn: i.titleEn, titleRu: i.titleRu });
    return m;
  });
  const here = { db: db.name, names };
  looked = here;
  names.catch(() => {
    if (looked === here) looked = undefined;
  });
  return names;
}
/** A name this device put right (or kept as typed): the next line typed so takes it without reading every line. */
function lookedNow(i: Looked): void {
  const from = i.aiName?.from;
  if (!from || looked?.db !== db.name) return;
  void looked.names.then((m) => void m.set(from, i)).catch(() => undefined);
}
async function once<T>(key: string, fn: () => Promise<T>): Promise<T | undefined> {
  if (asking.has(key)) return undefined;
  asking.add(key);
  try {
    return await fn();
  } catch {
    // The AI is a help: offline, no key, a busy model — the card and the line stay as typed.
    return undefined;
  } finally {
    asking.delete(key);
  }
}

/**
 * The car's VIN read once a VIN: what is empty in its card — make, model, year, engine, body — filled with what agrees
 * with the VIN (domain/ai.ts `vinFill`). Asked when a VIN is put in the card (typed, read off a photo, kept on the
 * «Проверка VIN» sheet); not asked at all when the card has everything already (v0.49). The server answers from the
 * official decoder alone when it can, Gemini only for the rest.
 */
export function aiReadVin(vehicleId: string): Promise<CarFill | undefined> {
  return once(`car:${vehicleId}`, async () => {
    const v = await db.vehicles.get(vehicleId);
    const vin = v?.vin?.toUpperCase();
    if (!v || !vin || !isVin(vin) || v.vinAi?.vin === vin) return undefined;
    // The garage's own cars of this VIN's maker and model code first (v0.88): what a person wrote on them — with or without
    // the AI, and over it.
    const known = await garageCarOf(vin, vehicleId);
    // The card's make and model are the photo's guess (v0.89): the VIN's model is wanted to hold it against — asked even
    // when the card is full, unless the garage's own cars of this VIN say it.
    const verify = photoSays(v) && !known?.model;
    if (whole({ ...v, ...emptyOf(v, known) }) && !verify) {
      if (!known || whole(v)) {
        const said = saidOf(known);
        await db.vehicles.update(vehicleId, { vinAi: { vin, at: nowIso(), filled: [], ...said } });
        await checkCarByVin(vehicleId, vin, said);
        return {};
      }
    }
    let ai: AiVin | undefined;
    if (aiOn() && (!whole({ ...v, ...emptyOf(v, known) }) || verify)) {
      try {
        ai = await askAi<AiVin>('vin', { vin }, `car:${vehicleId}`);
      } catch {
        // offline, no key: the garage's own word stands, the AI is asked the next time
      }
    }
    if (!ai && !known) {
      // Its maker alone (its first characters) is enough to tell the photo's make was another.
      await checkCarByVin(vehicleId, vin, {});
      return undefined;
    }
    // Read again: something may have been typed in the card while the AI was asked.
    const now = await db.vehicles.get(vehicleId);
    if (!now || now.vin?.toUpperCase() !== vin) return undefined;
    const own = emptyOf(now, known);
    const fromAi = ai ? vinFill({ ...now, ...own }, vin, ai) : {};
    const fill: CarFill = { ...own, ...fromAi };
    const keys = Object.keys(fill) as (keyof CarFill)[];
    // The VIN never says a colour (v1.38: the colour is the photo's alone).
    const byAi = (Object.keys(fromAi) as (keyof CarFill)[]).filter((k): k is Exclude<keyof CarFill, 'color'> => k !== 'color');
    const before: CarFill = Object.fromEntries(keys.map((k) => [k, now[k]]));
    // Marked read once the AI answered (or had nothing to add): the garage's own word alone leaves it to be asked later.
    const done = !!ai || whole({ ...now, ...fill });
    // What the VIN says the car is (v0.89): the garage's own cars first, the AI when it is sure and its maker is the VIN's.
    const said = saidOf(known, ai, vin);
    await db.vehicles.update(vehicleId, { ...fill, ...(done ? { vinAi: { vin, at: nowIso(), filled: byAi, ...said } } : {}) });
    await checkCarByVin(vehicleId, vin, said);
    if (keys.length)
      notify({
        kind: 'car',
        vehicleId,
        filled: fill,
        // The garage's own car said it all (no AI's word in it).
        ...(byAi.length ? {} : { from: 'garage' as const }),
        // Only what is still as the AI wrote it goes back (a field changed since stays).
        undo: async () => {
          const cur = await db.vehicles.get(vehicleId);
          if (!cur) return;
          const back: Partial<Vehicle> = {};
          for (const k of keys) if (cur[k] === fill[k]) (back as Record<string, unknown>)[k] = before[k];
          await db.vehicles.update(vehicleId, back);
        },
      });
    return fill;
  });
}

/** Asked about a VIN put in the card — not waited for (the garage's own cars answer without the AI too, v0.88). */
export function aiReadVinLater(vehicleId: string) {
  void aiReadVin(vehicleId);
}

/** What the VIN says the car is (v0.89): the garage's own cars of it, else the AI when sure of it and its maker is the VIN's. */
function saidOf(known: ReturnType<typeof stemCar>, ai?: AiVin, vin = ''): VinSaid {
  if (known) return { make: known.make, model: known.model };
  if (!ai?.make?.trim() || (ai.confidence ?? 0) < 0.6 || makeMatches(vin, ai.make) === false) return {};
  return { make: canonicalMake(ai.make.trim()), ...(ai.model?.trim() ? { model: canonicalModel(ai.make.trim(), ai.model.trim()) } : {}) };
}

/** The card has all a VIN can fill. */
const whole = (c: Partial<CarFill>): boolean => !!(c.make?.trim() && c.model?.trim() && c.year && c.engine?.trim() && c.type);

/** What the garage itself knows of this VIN (v0.88, domain/vinDecode.ts `stemCar`): its other cars of the same stem. */
async function garageCarOf(vin: string, selfId: string): Promise<ReturnType<typeof stemCar>> {
  const stem = vinStem(vin);
  if (!stem) return undefined;
  return stemCar(vin, await db.vehicles.where('vin').startsWith(stem).toArray(), selfId);
}

/** The garage's word, into what is empty — not over a make typed as another (the car is not that one, or the make is wrong). */
function emptyOf(car: Partial<CarFill>, known: ReturnType<typeof stemCar>): CarFill {
  if (!known) return {};
  const make = car.make?.trim();
  if (make && make.toLowerCase().replace(/[^a-z0-9]/g, '') !== known.make.toLowerCase().replace(/[^a-z0-9]/g, '')) return {};
  const out: CarFill = {};
  if (!make) out.make = known.make;
  if (!car.model?.trim()) out.model = known.model;
  if (known.engine && !car.engine?.trim()) out.engine = known.engine;
  if (known.type && !car.type) out.type = known.type as CarFill['type'];
  return out;
}

async function carOf(item: OrderItem): Promise<Vehicle | undefined> {
  const order = await db.orders.get(item.orderId);
  return order ? db.vehicles.get(order.vehicleId) : undefined;
}

/**
 * A part's name as typed, looked at once: typing mistakes put right, and its English name for the documents when it
 * was typed in Russian (domain/ai.ts `nameFix`). The dictionary first (domain/partsVocab.ts), then a line typed the
 * same before, the AI last (v0.49). Only a draft line (a quote sent keeps its words).
 */
export function aiFixPartName(itemId: string, { quiet = false }: { quiet?: boolean } = {}): Promise<boolean | undefined> {
  return once(`name:${itemId}`, async () => {
    const item = await db.items.get(itemId);
    const typed = item?.titleRu || item?.titleEn || '';
    // Every line (v0.86, the owner: «автоисправление названий позиций и деталей»): a part, work, a service — not a discount,
    // not the labour charge named by the parts.
    if (!item || item.kind === 'discount' || namedByParts(item) || item.approvalState !== 'draft' || !typed || item.aiName?.from === typed || item.aiName?.to === typed) return false;
    const russian = !!item.titleRu;
    // v1.129 (№150): a labour charge described by hand — only what the work is goes to the AI; its labour words stay before it (without
    // them it would be a service).
    const said = item.kind === 'labor' && plainLabour(typed) && typed.includes(':') ? workSaid(typed) : '';
    if (said) {
      // (the dictionary first, as for any line)
      const m = matchPartName(said);
      let own: { title?: string; english?: string } = { ...(m.changed && m.fixed !== said ? { title: m.fixed } : {}), ...(russian && !item.titleEn && m.english ? { english: m.english } : {}) };
      if (!m.known) {
        if (!aiOn()) return false;
        const car = await carOf(item);
        own = nameFix(said, await askAi<AiName>('part-name', { name: said, make: car?.make ?? '', model: car?.model ?? '', year: car?.year ?? '' }, `name:${itemId}`), !!item.titleEn);
      }
      return putName(itemId, typed, russian, {
        ...(own.title ? { title: `${labourWords(typed)}${LABOUR_JOIN}${own.title}` } : {}),
        ...(own.english ? { english: `LABOUR CHARGES${LABOUR_JOIN}${own.english}` } : {}),
      }, undefined, quiet);
    }
    const was = lineName(typed.trim());
    let fix: { title?: string; english?: string } | undefined;
    // v0.91.7: a kind the app only guessed (one «Добавить» for every kind) — the AI is asked whatever the dictionary knows.
    let kind: 'part' | 'labor' | undefined;
    // 1. The dictionary: every word known — put right and named in English without asking anyone.
    const m = matchPartName(typed);
    if (m.known && !item.autoKind) {
      fix = {};
      if (m.changed && m.fixed !== was) fix.title = m.fixed;
      if (russian && !item.titleEn && m.english) fix.english = m.english;
    }
    // 2. A line typed exactly the same before, already looked at: its answer again.
    let asTyped = false;
    if (!fix) {
      const seen = (await lookedAt()).get(typed);
      const memo = seen && seen.id !== itemId ? seen : undefined;
      asTyped = !!memo && !answered(memo);
      if (memo?.aiName && !asTyped) {
        fix = {};
        if (memo.aiName.to && memo.aiName.to !== was) fix.title = memo.aiName.to;
        if (russian && !item.titleEn && memo.titleEn && memo.titleEn !== memo.titleRu) fix.english = memo.titleEn;
      }
    }
    // 3. The AI. v1.19 (the owner: «автоисправление текста в названиях деталей не всегда работает»): the AI away or failing —
    // the dictionary's own spelling still goes (it was skipped for a kind only guessed), and the line is looked at again later
    // (`sweepNames`), not left as typed for ever.
    const own = m.known && m.changed && m.fixed !== was ? { title: m.fixed, ...(russian && !item.titleEn && m.english ? { english: m.english } : {}) } : undefined;
    if (!fix) {
      if (!aiOn()) {
        if (!own) return false;
        fix = own;
      } else {
        const car = await carOf(item);
        try {
          const r = await askAi<AiName>('part-name', { name: typed, make: car?.make ?? '', model: car?.model ?? '', year: car?.year ?? '' }, `name:${itemId}`);
          fix = nameFix(typed, r, !!item.titleEn);
          kind = aiKindOf(r);
          // the AI kept it as typed while the dictionary knows better
          if (asTyped) fix = fix.title && !onlyTypos(typed, r.fixed ?? '') ? { title: fix.title } : {};
          else if (!fix.title && own) fix = { ...own, ...fix, title: own.title };
        } catch (e) {
          if (!own || asTyped) throw e;
          fix = own;
        }
      }
    }
    return putName(itemId, typed, russian, fix, kind, quiet);
  });
}

/** A line's name put right (the dictionary's or the AI's word), while it is still a draft called as it was asked about. */
async function putName(itemId: string, typed: string, russian: boolean, fix: { title?: string; english?: string }, kind: 'part' | 'labor' | undefined, quiet: boolean): Promise<boolean> {
  const now = await db.items.get(itemId);
  if (!now || now.approvalState !== 'draft' || (now.titleRu || now.titleEn) !== typed) return false;
  const patch: Partial<OrderItem> = { aiName: { from: typed, to: fix.title ?? typed, at: nowIso() } };
  // The kind put right (a guess of the app; not changed since): a part or work; the guess's mark goes either way.
  if (now.autoKind) {
    patch.autoKind = undefined;
    if (kind && kind !== now.kind) patch.kind = kind;
  }
  if (fix.title) patch[russian ? 'titleRu' : 'titleEn'] = fix.title;
  if (fix.english) patch.titleEn = fix.english;
  const labourSaid = labourSaidAs(now, { ...now, ...patch });
  if (labourSaid) patch.labourSaid = labourSaid;
  await db.items.update(itemId, patch);
  lookedNow({ id: itemId, aiName: patch.aiName, titleEn: patch.titleEn ?? now.titleEn, titleRu: patch.titleRu ?? now.titleRu });
  // The part's name put right — the labour charge says it so (v0.80). A part that is work after all (v0.91.7) — the
  // labour line follows the parts (it comes with the first part, a line of its own without any goes).
  if (patch.kind === 'part') await ensureLabourLine(now.orderId);
  // v1.76: its name put right — the services it brings (a typo «TIE RAD END» now known as a tie rod's end)
  else if (fix.title || fix.english) await ensureFollowUps(now.orderId);
  if (fix.title || fix.english || patch.kind) await syncLabourNames(now.orderId);
  if ((fix.title || fix.english) && !quiet) {
    const before = { titleRu: now.titleRu, titleEn: now.titleEn };
    // Said as the line now shows it: in the job's documents' language (an English name, once there is one).
    const lang = (await db.orders.get(now.orderId))?.docLanguage ?? 'en';
    notify({
      kind: 'name',
      itemId,
      from: itemTitle(now, lang),
      to: itemTitle({ ...now, ...patch }, lang),
      undo: async () => {
        const cur = await db.items.get(itemId);
        if (!cur || cur.approvalState !== 'draft') return;
        // The name as typed comes back — and is not asked about again.
        const aiName = { from: typed, to: typed, at: nowIso() };
        // (v1.129: a described labour charge keeps what the AI said it costs — its words as typed have it too)
        const said = labourSaidAs(cur, { ...cur, ...before });
        await db.items.update(itemId, { titleRu: before.titleRu, titleEn: before.titleEn, aiName, ...(said ? { labourSaid: said } : {}) });
        lookedNow({ id: itemId, aiName, titleEn: before.titleEn, titleRu: before.titleRu });
        await syncLabourNames(cur.orderId);
      },
    });
  }
  return !!(fix.title || fix.english);
}

/**
 * A line's description as typed, looked at once (v1.33, the owner: «добавь также автоисправления с помощью ИИ в описаниях деталей»):
 * typing mistakes put right; typed in Russian for documents in English — said in English (domain/ai.ts `detailFix`), in capitals.
 * The app first: the chips' words alone are not asked about, the same words asked about before (another line) take that answer; the
 * AI last. Any line but a discount (the description is not a sent line's locked field); a card with «Отменить» — the words as typed
 * come back and are not asked about again.
 */
export function aiFixDetail(itemId: string, { quiet = false }: { quiet?: boolean } = {}): Promise<boolean | undefined> {
  return once(`detail:${itemId}`, async () => {
    const item = await db.items.get(itemId);
    const typed = item?.detail?.trim() ?? '';
    if (!item || item.kind === 'discount' || !typed || onlyChips(typed) || item.aiDetail?.from === typed || item.aiDetail?.to === typed) return false;
    const order = await db.orders.get(item.orderId);
    const english = (order?.docLanguage ?? 'en') === 'en';
    let to: string | undefined;
    const memo = await db.items.filter((i) => i.id !== itemId && i.aiDetail?.from === typed).first();
    if (memo?.aiDetail) to = memo.aiDetail.to && memo.aiDetail.to !== typed ? memo.aiDetail.to : undefined;
    else {
      if (!aiOn()) return false;
      const car = order ? await db.vehicles.get(order.vehicleId) : undefined;
      const r = await askAi<AiDetail>('detail', { detail: typed, part: itemTitle(item, 'en'), make: car?.make ?? '', model: car?.model ?? '', year: car?.year ?? '' }, `detail:${itemId}`);
      to = detailFix(typed, r, english);
    }
    // Changed while the AI looked — what was typed since is the person's.
    const now = await db.items.get(itemId);
    if (!now || (now.detail ?? '').trim() !== typed) return false;
    await db.items.update(itemId, { ...(to ? { detail: to } : {}), aiDetail: { from: typed, to: to ?? typed, at: nowIso() } });
    if (to && !quiet)
      notify({
        kind: 'detail',
        itemId,
        from: typed,
        to,
        undo: async () => {
          const cur = await db.items.get(itemId);
          if (!cur || (cur.detail ?? '') !== to) return;
          await db.items.update(itemId, { detail: typed, aiDetail: { from: typed, to: typed, at: nowIso() } });
        },
      });
    return !!to;
  });
}

/**
 * A part line saved: its name looked at — not waited for (v0.53: nothing else is looked up by itself; v0.85: and
 * nothing else at all — the search for its number is gone).
 */
export function aiAfterPart(itemId: string) {
  aiAfterLine(itemId);
}

/**
 * A line saved (v0.86): its name looked at, then the job's labour charge said by its parts — one after the other, not
 * waited for.
 */
export function aiAfterLine(itemId: string) {
  void (async () => {
    // v1.19.5: a look that failed (the AI away) is remembered here — `sweepNames` asks again for it, and for nothing else
    if ((await aiFixPartName(itemId)) === undefined) namePending(itemId, true);
    else namePending(itemId, false);
    const item = await db.items.get(itemId);
    // v1.129 (№150: «быстро сформировался описания работ по ИИ»): the labour charge's words and price do not wait for the rest —
    // they come of the parts' names alone.
    await Promise.all([
      // v1.33: its description too; v1.76: a line the rules do not know — the services it needs after it (an alignment, a skimming…)
      aiFixDetail(itemId).then(() => (item ? aiFollowUps(item.orderId) : undefined)),
      item && aiLabourName(item.orderId),
      // v1.85: the labour of what the garage's price list does not know
      item && aiLabourPrice(item.orderId),
    ]);
  })();
}

/** How sure the AI must be of a work's labour to put it. */
const LABOUR_SURE = 0.5;

/**
 * The labour of the parts and works the garage's price list does not know (v1.85, the owner: «чтобы приложение и ИИ сами вставляли умные
 * цены»): by the list's own measure — its prices for this kind of car go with the question. The list itself is never overruled: on the
 * garage's own jobs the AI, shown the list and the like jobs, made it worse more often than better (15 changed: 6 better, 9 worse).
 * Asked once a name (kept on the labour charge, a year on the server); a card with «Отменить» — the price as it was, not asked again.
 */
export function aiLabourPrice(orderId: string): Promise<boolean | undefined> {
  return once(`labourPrice:${orderId}`, async () => {
    if (!aiOn()) return false;
    const t = tFor('en');
    let put = false;
    // (again for the parts added while it was asked — each name once, `labourSaid`)
    for (let pass = 0; pass < 3; pass++) {
      const asked = await labourUnknown(orderId);
      if (!asked.length) break;
      for (const q of asked) {
        const before = await db.items.get(q.itemId);
        if (!before) continue;
        const r = await askAi<{ lines?: { name?: string; aed?: number; sure?: number }[] }>(
          'labour-price',
          { names: q.names, cls: q.cls, prices: q.prices.filter((p) => p.fils > 0).map((p) => ({ name: t(`labourList.work.${p.id}`), aed: Math.round(p.fils / 100) })) },
          `labour-price:${orderId}`,
        );
        const said: Record<string, number> = {};
        for (const l of r?.lines ?? []) {
          const name = q.names.find((n) => n.toLocaleUpperCase('en') === String(l.name ?? '').toLocaleUpperCase('en'));
          const aed = Number(l.aed);
          if (name && Number.isFinite(aed) && aed >= 0 && Number(l.sure) >= LABOUR_SURE) said[name] = Math.round(aed * 100);
        }
        // (not sure of one — its labour by the garage's history, as before; not asked about it again on this job)
        for (const n of q.names) said[n] ??= -1;
        const now = await keepLabourSaid(q.itemId, said);
        if (!now?.labourGuess?.ai || now.unitPriceFils !== now.labourGuess.fils) continue;
        put = true;
        notify({
          kind: 'labourPrice',
          orderId,
          itemId: q.itemId,
          what: q.names.filter((n) => said[n] > 0),
          fils: now.unitPriceFils,
          undo: async () => {
            await keepLabourSaid(q.itemId, Object.fromEntries(q.names.map((n) => [n, -1])));
          },
        });
      }
    }
    return put;
  });
}

/**
 * The job's lines whose words the app's rules do not know (a typo the dictionary missed, a rare part, another language): the garage's AI
 * says which services each needs after it (v1.76, domain/followUps.ts — the owner: «можешь включить искусственный интеллект мастерской,
 * чтобы это понимал, и чтобы автоматически выставлял»). Asked once a name (the answer kept on the line — `followAi`, and a year on the
 * server); its word added as the rules' would be — a card with «Отменить».
 */
export function aiFollowUps(orderId: string): Promise<boolean | undefined> {
  return once(`follow:${orderId}`, async () => {
    if (!aiOn()) return false;
    const [order, items] = await Promise.all([db.orders.get(orderId), db.items.where('orderId').equals(orderId).toArray()]);
    if (!order) return false;
    const unknown = [...new Map(followScopes(order, items).flatMap((sc) => followUnknown(sc.lines)).map((i) => [i.id, i])).values()];
    if (!unknown.length) return false;
    const names = [...new Set(unknown.map(nameOf))].slice(0, 12);
    const r = await askAi<{ lines?: { name?: string; needs?: string[] }[] }>('follow', { names }, `follow:${orderId}`);
    const said = new Map((r?.lines ?? []).map((l) => [String(l.name ?? '').trim().toLocaleUpperCase('en'), (l.needs ?? []).filter((x): x is FollowNeed => (FOLLOW_NEEDS as string[]).includes(x))]));
    // Kept on each line for its name as asked — renamed since, not kept (asked again with the new name).
    for (const i of unknown) {
      const name = nameOf(i);
      if (!names.includes(name)) continue;
      const now = await db.items.get(i.id);
      if (now && nameOf(now) === name) await db.items.update(i.id, { followAi: { name, needs: said.get(name) ?? [] } });
    }
    const added = (await ensureFollowUps(orderId)).filter((i) => i.follow?.ai);
    if (!added.length) return false;
    notify({
      kind: 'follow',
      orderId,
      lines: added.map((i) => ({ title: itemTitle(i, 'en'), qty: i.qty, for: i.follow?.for ?? [] })),
      undo: async () => {
        const { removeLines } = await import('./flow');
        const still = (await db.items.bulkGet(added.map((i) => i.id))).filter((i): i is OrderItem => !!i && i.approvalState === 'draft');
        if (still.length) await removeLines(still.map((i) => i.id));
      },
    });
    return true;
  });
}

/** The lines whose look failed on this device (v1.19.5), with when — a week at most. */
const PENDING = 'mygarage.namePending';
/** Where the device keeps nothing (private mode, the tests): asked again only while the app is open. */
let pendingHere: Record<string, number> = {};
function pendingNames(): Record<string, number> {
  let raw: Record<string, number> = pendingHere;
  try {
    if (typeof localStorage !== 'undefined') raw = JSON.parse(localStorage.getItem(PENDING) || '{}') as Record<string, number>;
  } catch {
    // as kept here
  }
  const week = Date.now() - 7 * 86_400_000;
  return Object.fromEntries(Object.entries(raw).filter(([, at]) => typeof at === 'number' && at > week));
}
function namePending(itemId: string, on: boolean) {
  const now = pendingNames();
  if (on) now[itemId] = Date.now();
  else if (!(itemId in now)) return;
  else delete now[itemId];
  pendingHere = now;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(PENDING, JSON.stringify(now));
  } catch {
    // kept here only
  }
}

/**
 * v1.19: a line added by hand whose name the AI could not look at then (no network, the server restarting, a busy model) — a
 * failed look marked nothing and nothing asked again, so the line kept its typo for ever. v1.19.5: only those lines, remembered on
 * this device when their look failed (`namePending`) — not every line never looked at (a document carried over keeps its paper's
 * words): looked at again, a few at a time, when the app starts, comes back, and every 10 minutes; still a draft in the same words.
 */
export async function sweepNames(max = 8): Promise<number> {
  const ids = Object.keys(pendingNames());
  if (!ids.length) return 0;
  let n = 0;
  for (const id of ids.slice(0, max)) {
    const i = await db.items.get(id);
    const typed = i?.titleRu || i?.titleEn || '';
    if (!i || i.approvalState !== 'draft' || !typed.trim() || i.aiName?.from === typed || i.aiName?.to === typed) {
      namePending(id, false);
      continue;
    }
    const r = await aiFixPartName(id);
    if (r !== undefined) {
      namePending(id, false);
      n++;
    }
  }
  return n;
}

let sweeping = false;
/** Started once at the app's start (main.tsx): the lines' names the AI did not look at, and (v1.56.9) the cars' colours. */
export function startNameSweep() {
  if (sweeping || typeof window === 'undefined') return;
  sweeping = true;
  const go = () => {
    void sweepNames().catch(() => undefined);
    // v1.56.9: the cars' colours off their main photos — a few a day (services/carPhoto.ts `sweepColors`).
    void import('./carPhoto').then((m) => m.sweepColors()).catch(() => 0);
  };
  setTimeout(go, 20_000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && setTimeout(go, 4000));
  window.addEventListener('online', () => setTimeout(go, 4000));
  setInterval(() => document.visibilityState === 'visible' && go(), 10 * 60_000);
}

/**
 * The labour charge said by the AI (v0.86, the owner: «использовать ИИ для описания труда исходя из деталей и позиций»):
 * «LABOR CHARGE: REPLACE FRONT BRAKE PADS & DISCS» for the job's parts and its other work — kept on the server for the same parts
 * (no tokens the second time). Only a draft named by the parts (not typed by hand, not told to the customer); the parts changed
 * meanwhile — not put (the rules name it by the parts until it is said anew).
 * v1.87 (the owner's note #66: «вставляет тупо все позиции и детали… исходя из позиций описать работу коротко — ENGINE GASKET KIT
 * значит снять мотор и заменить прокладки»): the work in a few words (the server's question, `LABOUR_AI_V`), and each group's labour
 * charge by its own group's parts — one question a group (until then one for the job, its words put on every group's charge: a
 * group's charge kept another group's words, so the rules listed its parts).
 */
export function aiLabourName(orderId: string): Promise<boolean | undefined> {
  return once(`labour:${orderId}`, async () => {
    if (!aiOn()) return false;
    const groupsNow = async () => {
      const [order, items] = await Promise.all([db.orders.get(orderId), db.items.where('orderId').equals(orderId).toArray()]);
      return order ? linesByGroup(order, items) : [items];
    };
    let put = false;
    // v1.129 (№150): parts added while it was asked (three in a row) — asked again for them all; until then such an answer was dropped and
    // the charge stayed a bare list of its parts. The same parts — once.
    const asked = new Set<string>();
    for (let pass = 0; pass < 3; pass++) {
      const before = asked.size;
      for (const lines of await groupsNow()) {
        const charges = lines.filter(namedByParts);
        const parts = partNames(lines, 'en');
        if (!charges.length || !parts.length) continue;
        const key = partsKey(lines);
        if (charges.every((c) => c.labourAi?.parts === key && c.labourAi.v === LABOUR_AI_V)) continue;
        const ask = `${charges[0].id}|${key}`;
        if (asked.has(ask)) continue;
        asked.add(ask);
        // (not a service the parts brought by themselves — v1.76: an alignment is its own line, not the labour's words)
        const work = liveLines(lines)
          .filter((i) => i.kind !== 'part' && i.kind !== 'discount' && !namedByParts(i) && !i.follow)
          .map((i) => lineName((i.titleEn || i.titleRu || '').trim()))
          .filter(Boolean);
        const r = await askAi<{ text: string; v?: number }>('labour', { parts, work }, `labour:${orderId}`);
        const text = lineName(String(r?.text ?? '').trim()).slice(0, 80);
        if (!text) continue;
        // The same group's lines now: its parts as they were asked about.
        const now = (await groupsNow()).find((g) => g.some((i) => charges.some((c) => c.id === i.id)));
        if (!now || partsKey(now) !== key) continue;
        // (the server's version: a server not restarted since says it the old way — asked again once it is)
        const v = typeof r?.v === 'number' ? r.v : undefined;
        // (the same words again — nothing written, nothing counted)
        const fresh = now.filter(namedByParts).filter((c) => c.labourAi?.parts !== key || c.labourAi.text !== text || c.labourAi.v !== v);
        for (const c of fresh) await db.items.update(c.id, { labourAi: { parts: key, text, ...(v ? { v } : {}) } });
        if (fresh.length) put = true;
      }
      if (asked.size === before) break;
    }
    if (!put) return false;
    await syncLabourNames(orderId);
    aiTrust('labour', 'taken');
    return true;
  });
}

/** What the AI read in a supplier's answer (v0.86): the request it answers, each line's prices. */
export interface AiReply {
  ask: string;
  lines: { n: number; offers: { price: number; kind: '' | 'oem' | 'aftermarket' | 'used'; brand: string; na: boolean }[] }[];
  vat: '' | 'incl' | 'excl';
}

/** A supplier's answer the rules found no price in, read by the AI (light model; none — undefined). */
/**
 * Audit 27/11: a chat message in the manager's language — asked by a tap, kept nowhere (the chat's words never are).
 */
export async function aiTranslate(text: string, to: 'ru' | 'en'): Promise<{ text: string; from: string } | undefined> {
  if (!aiOn() || !text.trim()) return undefined;
  try {
    return await askAi<{ text: string; from: string }>('translate', { text, to }, `translate:${text.slice(0, 40)}`, 30_000);
  } catch {
    return undefined;
  }
}

/**
 * Audit 27/11: a voice message written down — the server takes its sound from WhatsApp on the garage's PC itself (the
 * phone sends only the message's id); kept nowhere.
 */
/** A voice message (or a video's speech, v1.58.2) as the garage's AI heard it. */
export interface HeardVoice {
  /** Word for word. */
  text: string;
  /** The same made easy to read — sentences, paragraphs, no "um" (v1.58.2). */
  clean?: string;
  /** `clean` in English ('' when it is English). */
  english: string;
  /** v1.59.2: all of it in the manager's language ('' when it already is; a server before v1.59.2 — absent). */
  translated?: string;
  from: string;
  /** What it means, in the manager's language, 1–4 short lines without repeats (v1.58.3; '' — nothing said or one short sentence). */
  brief?: string;
}

/**
 * v1.86 (the AI audit Т1): what a reader needs of a voice message — `full`: the six texts (a tap on «Текст»); `said`: its words and,
 * for a Tajik one, their Russian (the to-dos, the jobs' notes, a customer's answer — `voiceWords`); `english`: its words and their
 * English (a request, a supplier's prices). A server before v1.86 answers the six whatever is asked.
 */
export type VoiceNeed = 'full' | 'said' | 'english';

export async function aiVoiceText(id: string, to: Lang = 'ru', need: VoiceNeed = 'full'): Promise<HeardVoice | undefined> {
  if (!aiOn() || !id) return undefined;
  try {
    return await askAi<HeardVoice>('voice', { id, to, ...(need === 'full' ? {} : { need }) }, `voice:${id}`, 150_000);
  } catch {
    return undefined;
  }
}

/**
 * v1.86 (the AI audit С9, Т1): the voice messages of a talk written down for the app's own readers — three at a time (until v1.86
 * one after another: up to 36 before one question of the to-dos), only what they need. Those not heard — not in the answer.
 */
export async function hearVoices(ids: string[], need: VoiceNeed = 'said', to: Lang = 'ru'): Promise<Map<string, HeardVoice>> {
  const out = new Map<string, HeardVoice>();
  let next = 0;
  const lane = async () => {
    while (next < ids.length) {
      const id = ids[next++];
      const v = await aiVoiceText(id, to, need);
      if (v) out.set(id, v);
    }
  };
  await Promise.all(Array.from({ length: Math.min(VOICE_LANES, ids.length) }, lane));
  return out;
}
const VOICE_LANES = 3;

/**
 * v1.58.2 (the owner: «вместо голосового — его текст… переписанный качественно… грамотно»): the manager's recording as a well-written
 * message — it goes into the chat's field; only his «Отправить» sends it.
 */
export async function aiDictate(voice: Blob): Promise<{ message: string; text: string } | undefined> {
  if (!aiOn()) return undefined;
  try {
    const r = await askAi<{ message: string; text: string }>('dictate', { audio: await audioBody(voice) }, 'dictate', 90_000);
    return r?.message?.trim() ? r : undefined;
  } catch {
    return undefined;
  }
}

/** v1.78: the talk recorded while a job's lines were added, as the garage's AI heard it (server/src/ai.mjs `heard`). */
export interface HeardTalk {
  /** «words» — something can be made out; «unclear» — voices, no word to make out; «none» — no speech. */
  speech: 'words' | 'unclear' | 'none';
  text: string;
  brief: string;
  translated: string;
  from: string;
}

/**
 * v1.78 (the owner's note #55): a job's talk recorded while its lines were added (a voice note, v1.62) written down — by the media's
 * id: the server reads the file it holds (a long recording would not pass as a request's body). 'later' — the file is not on the
 * server yet (the device that recorded it has not sent it); 'long' — longer than the AI takes at once; nothing — the AI did not answer.
 */
export async function aiHeard(mediaId: string, to: Lang = 'ru'): Promise<HeardTalk | 'later' | 'long' | undefined> {
  if (!aiOn() || !mediaId) return undefined;
  try {
    const r = await askAi<Partial<HeardTalk> & { long?: boolean }>('heard', { id: mediaId, to }, `heard:${mediaId}`, 240_000);
    if (r?.long) return 'long';
    if (r?.speech !== 'words' && r?.speech !== 'unclear' && r?.speech !== 'none') return undefined;
    return { speech: r.speech, text: String(r.text ?? '').trim(), brief: String(r.brief ?? '').trim(), translated: String(r.translated ?? '').trim(), from: String(r.from ?? '') };
  } catch (e) {
    return (e as { status?: number })?.status === 404 ? 'later' : undefined;
  }
}

/**
 * Audit 27/11: a supplier's prices in a picture or a PDF from the chat (a price list, a screenshot of their system, a
 * quotation) — written down by the garage's AI as lines, read then by the app's own rules (`parseReply`). Not kept.
 * v1.13: '' — the AI looked and it has no price (not to be asked again); undefined — not asked, or no answer (later).
 */
export async function aiPictureText(id: string): Promise<string | undefined> {
  if (!aiOn() || !id) return undefined;
  try {
    return (await askAi<{ text: string }>('picture', { id }, `picture:${id}`, 60_000)).text?.trim() ?? '';
  } catch {
    return undefined;
  }
}

/** What a customer's payment proof says (audit 27/11): only what is printed on it; the app checks it against what is due. */
export interface AiPaymentShot {
  isPayment: boolean;
  amount: number;
  currency: string;
  date?: string;
  reference?: string;
  bank?: string;
  /** «card» — a card slip; else a transfer. */
  way?: string;
  confidence: number;
}
export async function aiPaymentShot(id: string): Promise<AiPaymentShot | undefined> {
  if (!aiOn() || !id) return undefined;
  try {
    return await askAi<AiPaymentShot>('payment', { id }, `payment:${id}`, 60_000);
  } catch {
    return undefined;
  }
}

/** A line said aloud (audit 27/11): the name in English, the number, the kind, the sale price in AED only when said. */
export interface SaidLine {
  name: string;
  qty: number;
  kind: 'part' | 'labor' | 'service';
  price: number;
}
/**
 * The job's lines dictated in «Добавить позицию» (audit 27/11: «механик диктует — я быстро заполняю список»): the
 * recording to the garage's AI once, the lines it heard back. The app names and prices them by its own rules after
 * (services: the sheet's `add`). Not kept anywhere. No server, no key — nothing (undefined).
 */
export async function aiVoiceLines(voice: Blob): Promise<{ text: string; lines: SaidLine[] } | undefined> {
  if (!aiOn()) return undefined;
  const heard = await askAi<{ text: string; lines: SaidLine[] }>('lines', { audio: await audioBody(voice) }, 'lines', 90_000);
  // v1.48 (audit У1): each line heard goes onto the job (QuickAdd `sayLines`) — counted
  if (heard?.lines?.length) aiTrust('lines', 'taken', heard.lines.length);
  return heard;
}

/** A recording as the questions take it: its bytes in base64 (the AI hears it once, on the garage's server). */
export async function audioBody(voice: Blob): Promise<{ type: string; data: string }> {
  const bytes = new Uint8Array(await voice.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { type: voice.type || 'audio/webm', data: btoa(s) };
}

/** The customer's complaint as the AI wrote it (v1.55): English for the job card, and what was said. */
export interface AiComplaint {
  english: string;
  text: string;
  from: string;
}

/**
 * v1.55 (the owner: «там, где жалоба клиента, нужно добавить голосовой ввод, чтобы я на русском всё это сказал, а там всё прописано
 * было на английском, чётко»): the complaint said aloud — or typed in Russian — written for the job card in clear English, every
 * point on its own line (server: `P.complaint`). Nothing written by itself: the sheet puts it in its field, the manager saves.
 * `car` — the car's make and model, so its parts are named right. No server, no key — undefined.
 */
export async function aiComplaint(said: Blob | string, car = ''): Promise<AiComplaint | undefined> {
  if (!aiOn()) return undefined;
  const body = typeof said === 'string' ? { text: said.trim(), car } : { audio: await audioBody(said), car };
  if ('text' in body && !body.text) return undefined;
  const r = await askAi<AiComplaint>('complaint', body, 'complaint', 60_000);
  return r?.english?.trim() ? { english: r.english.trim(), text: r.text ?? '', from: r.from ?? '' } : undefined;
}

export async function aiReadReply(text: string, quote: string, asks: { id: string; car: string; lines: string[] }[], extra: { context?: string[]; focus?: number[] } = {}): Promise<AiReply | undefined> {
  if (!aiOn() || !asks.length) return undefined;
  try {
    // v1.04: the chat's talk before it («G:» the garage, «S:» the supplier) and the lines it was about — a server before
    // v1.04 reads without them.
    return await askAi<AiReply>('reply', { text, quote, asks, ...(extra.context?.length ? { context: extra.context } : {}), ...(extra.focus?.length ? { focus: extra.focus } : {}) }, `reply:${asks[0].id}:${text.slice(0, 40)}`, 40_000);
  } catch {
    return undefined;
  }
}

/**
 * v1.12: the work group's new talk — each subject's job (its number), the garage's, or nothing; its note; its photos and messages
 * (the short ids the lines carry). `photos` — the photo messages the server fetches and shows the AI, small (each with its short
 * id). Not answered — `undefined` (read again later).
 */
/** v1.49 (AI audit Н9, Н10): a subject of the work group — with what the mechanics found the car needs and the lines (by number) they finished. */
export interface GroupTopic {
  job: string;
  note: string;
  photos: string[];
  messages: string[];
  found?: { name: string; kind: 'part' | 'work' }[];
  done?: number[];
}
export async function aiGroupNotes(q: { jobs: { n: string; car: string; plate: string; who: string; what: string; items?: string[] }[]; lines: string[]; earlier: string[]; lang: 'ru' | 'en'; photos: { id: string; label: string }[] }): Promise<GroupTopic[] | undefined> {
  if (!aiOn() || !q.lines.length) return undefined;
  try {
    return (await askAi<{ topics: GroupTopic[] }>('group', q, `group:${q.lines.at(-1)?.slice(0, 30)}`, 120_000)).topics ?? [];
  } catch {
    return undefined;
  }
}

/**
 * v1.14: a customer's chat — the same, with the customer's own jobs and name (`who`): what matters in the talk, each subject's
 * job of theirs (never «garage»). Not answered — `undefined` (read again later); a server before v1.14 — the same (404).
 */
/**
 * v1.80 (the owner's notes #57, #58): the photos of the work group (new oil at a car) or of the wash's group (a washed car and its
 * price) — each under its key with the words said about it; the server takes the photos from WhatsApp itself. Not answered —
 * `undefined` (asked again later).
 */
export async function aiGroupPhotos(kind: 'oil' | 'wash', pieces: { key: string; photo: string; words: string[] }[]): Promise<unknown[] | undefined> {
  if (!aiOn() || !pieces.length) return undefined;
  try {
    return (await askAi<{ photos: unknown[] }>('group-photos', { kind, pieces }, `group-photos:${kind}:${pieces[0].photo.slice(-12)}`, 90_000)).photos ?? [];
  } catch {
    return undefined;
  }
}

export async function aiClientNotes(q: { jobs: { n: string; car: string; plate: string; who: string; what: string }[]; lines: string[]; earlier: string[]; lang: 'ru' | 'en'; photos: { id: string; label: string }[]; who: string }): Promise<{ job: string; note: string; photos: string[]; messages: string[] }[] | undefined> {
  if (!aiOn() || !q.lines.length || !q.jobs.length) return undefined;
  try {
    return (await askAi<{ topics: { job: string; note: string; photos: string[]; messages: string[] }[] }>('client', q, `client:${q.lines.at(-1)?.slice(0, 30)}`, 120_000)).topics ?? [];
  } catch {
    return undefined;
  }
}

/** v1.64: a chat as the AI is asked about the day's things to do in it (services/todoWatch.ts). */
export interface TodoChatAsk {
  name: string;
  kind: 'person' | 'group' | 'self';
  /** Who it is to the garage, when known («customer», «supplier», «mechanic», «the boss», «the garage's work group»). */
  role: string;
  lines: string[];
  earlier: string[];
  /** Its things on the list (t1… in this order): the open ones, then (v1.74) those done or taken off lately — said so. */
  open: { text: string; day: string; time: string; state?: 'done' | 'gone' }[];
}
/**
 * v1.64 (the owner: «умный to do list дня из сообщений ватсапа… любое сообщение, которое говорит делать что-то»): what the manager
 * has to do because of a few chats' new messages — the answers in the order the chats were given. Not answered (no server, no key, a
 * server before v1.64) — `undefined`: the chats are read again later, from where they were.
 */
export async function aiTodos(chats: TodoChatAsk[], lang: Lang): Promise<AiTodoChat[] | undefined> {
  if (!aiOn() || !chats.some((c) => c.lines.length)) return undefined;
  try {
    const r = await askAi<{ chats: AiTodoChat[] }>('todo', { chats, lang }, `todo:${chats.map((c) => c.lines.at(-1)?.slice(0, 20)).join('|')}`, 120_000);
    return Array.isArray(r?.chats) ? r.chats : undefined;
  } catch {
    return undefined;
  }
}

/** v1.10.2: what a supplier's words say of each part of a request (the queue of suppliers asked in turn). */
export type TurnState = 'has' | 'no' | 'checking' | 'question' | 'none';
/**
 * Where a supplier's words since a request leave each of its parts (v1.10.2, the owner: «искусственный интеллект должен всё
 * это анализировать и по очерёдности идти дальше»): `talk` — «G: …» the garage, «S: …» the supplier, oldest first. Not
 * answered (no server, no key, a server before v1.10.2) — `undefined`: the queue goes by the rules alone.
 */
export async function aiTurn(car: string, parts: string[], talk: string[]): Promise<TurnState[] | undefined> {
  if (!aiOn() || !parts.length || !talk.some((t) => t.startsWith('S:'))) return undefined;
  try {
    const r = await askAi<{ parts: { n: number; state: TurnState }[] }>('turn', { car, parts, talk }, `turn:${talk.at(-1)?.slice(0, 40)}`, 40_000);
    return parts.map((_, k) => r.parts?.find((p) => p.n === k + 1)?.state ?? 'none');
  } catch {
    return undefined;
  }
}

/**
 * Who these chats are to the garage, as the AI says by their names and words (v0.86); v0.91 — a supplier's makes too
 * (`makes` — a server from before v0.91 does not say them). `known` — what the garage knows the chat to be already.
 */
export interface AiChatRole {
  id: string;
  role: 'customer' | 'supplier' | 'other';
  makes?: string[];
  confidence: number;
}
/** `undefined` — not answered (no server, no key, no network): the chats are asked another time (v1.03). */
export async function aiChatRoles(chats: { id: string; name: string; texts: string[]; known?: 'customer' | 'supplier' }[]): Promise<AiChatRole[] | undefined> {
  if (!aiOn() || !chats.length) return undefined;
  try {
    return (await askAi<{ chats: AiChatRole[] }>('roles', { chats }, 'roles', 40_000)).chats ?? [];
  } catch {
    return undefined;
  }
}

/**
 * v1.49 (AI audit Н6): a customer's answer to the estimate the rules could not read — the quote's lines as they were said and the
 * customer's words since (a voice message written down). Not answered — `undefined`: nothing proposed (domain/customerReply.ts
 * `aiAnswerOf` decides what of it is taken).
 */
export async function aiCustomerAnswer(lines: string[], texts: string[]): Promise<AiAnswer | undefined> {
  if (!aiOn() || !lines.length || !texts.length) return undefined;
  try {
    return await askAi<AiAnswer>('answer', { lines, texts }, `answer:${texts.at(-1)?.slice(0, 30)}`, 40_000);
  } catch {
    return undefined;
  }
}

