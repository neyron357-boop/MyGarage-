import { db } from '../db/db';
import { dubaiTime } from '../domain/dates';
import { voiceWords } from '../domain/foreignText';
import { formatPlate } from '../domain/plates';
import type { JobNote, Order, OrderItem, Vehicle, Customer } from '../domain/types';
import { liveLines } from '../domain/flow';
import { byPosition, itemTitle } from '../domain/items';
import { waAutoOf } from '../domain/waAuto';
import { kindOf, type WaMessage } from '../domain/whatsapp';
import { groupWorthNoting, appMessage } from '../domain/workTalk';
import { aiGroupNotes, aiOn, hearVoices } from './ai';
import { keepNotesThrough, notesThroughOf } from './chatStudy';
import { claimWork, LEASE_MS, releaseClaim } from './claim';
import { oilPhotosOf } from './groupPhotos';
import { addNote, GARAGE_NOTES } from './notes';
import { getSettings } from './settings';
import { fetchChatMessages, onWaEvent, waFileBlob, waReady } from './whatsapp';
import { cleanNote, idleNote } from '../domain/noteWorth';

/*
 * The work group's talk in the jobs' notes (v1.12, the owner: «в WhatsApp есть рабочая группа, там всякое обсуждается… ИИ
 * мониторил и понимал контекст всего разговора… к какому заказу относится — прописать в заметках этого заказа всё, что там
 * творится… чтобы я не искал в WhatsApp… голосовые и фотографии… если связано с гаражом — в заметках самого гаража»).
 *
 * When the group has been quiet a few minutes (a subject talked through), one open device (the server's `claimOnce` — two do
 * not write the same twice) takes its new messages: voice messages written down by the garage's AI, the photos given to it
 * small (the server fetches them), a few messages before for the context, the jobs now (number, car, plate, customer, the
 * complaint). The AI says each subject's job — or the garage, or nothing worth keeping — its note and its photos; the note
 * and the photos go into that job's notes (the garage's own for the garage), marked as the AI's and the group's
 * (`JobNote.ai`). A subject it cannot tie to one job is not put on any. Where it read up to is kept with the group's
 * record (`ChatFact.notesThrough`), so every device goes on from there.
 *
 * An exception the owner made to «the chats are never copied» (v0.78): only the work group picked in «WhatsApp сам», only what
 * the AI wrote of it and its photos, into the garage's own notes; off — «Заметки из группы (ИИ)».
 */

/** How long the group is to be quiet before its talk is read. */
export const QUIET_MS = 3 * 60_000;
/** Read at once, however busy the talk, past this many new messages. */
const MANY = 30;
/** The first time: the last day only. */
const FIRST_MS = 24 * 3600_000;
/** v1.86 (the AI audit Н6): tries of one talk, every device's together. */
const NOTE_TRIES = 3;

/** The work group to read, when the setting is on. */
async function workGroup(): Promise<{ chat: string; lang: 'ru' | 'en' } | undefined> {
  const s = waAutoOf((await getSettings()).waAuto);
  if (!s.work.notes || !s.work.to?.chat) return undefined;
  return { chat: s.work.to.chat, lang: s.todo.lang };
}

/** A car still at the garage: not handed over, closed or cancelled. */
const atGarage = (o: Order) => !['delivered', 'closed', 'cancelled'].includes(o.stage);

/**
 * The jobs the talk may be about: the cars at the garage, and those handed over or closed in the last three days — the newest
 * first. v1.49 (AI audit Н9, Н10): with their lines, numbered (`ids` — which line each number is), so the AI can say what is new
 * and what is finished. v1.50 (the owner: «глубокая оптимизация расходов токенов… без урезания качества»): a car handed over
 * long ago (a debt — half the board's jobs) is not talked about in the work group and is not sent; the lines — only of the cars
 * at the garage (a car gone gets no «found / done»: `MechanicRow` is not shown there).
 */
async function jobsNow(): Promise<{ order: Order; ids: string[]; line: { n: string; car: string; plate: string; who: string; what: string; items: string[] } }[]> {
  const since = new Date(Date.now() - 3 * 24 * 3600_000).toISOString();
  const orders = (await db.orders.toArray()).filter((o) => atGarage(o) || (o.stage !== 'cancelled' && (o.closedAt ?? o.updatedAt ?? '') > since)).sort((a, b) => (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt)).slice(0, 60);
  const [cars, people, items] = await Promise.all([
    db.vehicles.bulkGet(orders.map((o) => o.vehicleId)),
    db.customers.bulkGet(orders.map((o) => o.customerId).filter((x): x is string => !!x)),
    db.items.where('orderId').anyOf(orders.map((o) => o.id)).toArray(),
  ]);
  const car = new Map(cars.filter((v): v is Vehicle => !!v).map((v) => [v.id, v]));
  const who = new Map(people.filter((c): c is Customer => !!c).map((c) => [c.id, c]));
  const linesOf = new Map<string, OrderItem[]>();
  for (const i of liveLines(items).filter((i) => i.kind !== 'discount').sort(byPosition)) linesOf.set(i.orderId, [...(linesOf.get(i.orderId) ?? []), i]);
  return orders.map((o) => {
    const v = car.get(o.vehicleId);
    const c = o.customerId ? who.get(o.customerId) : undefined;
    const lines = atGarage(o) ? (linesOf.get(o.id) ?? []).slice(0, 25) : [];
    return {
      order: o,
      ids: lines.map((i) => i.id),
      line: {
        n: String(o.number),
        car: [v?.make, v?.model, v?.year].filter(Boolean).join(' '),
        plate: v?.plate ? formatPlate(v.plate) : '',
        who: ((c?.type === 'company' && c.companyName) || c?.name || '').trim(),
        what: (o.complaint ?? '').replace(/\s+/g, ' ').trim().slice(0, 120),
        items: lines.map((i) => itemTitle(i, 'en')),
      },
    };
  });
}

/**
 * A message as a line for the AI: its short id, its time, who, its words (a voice message's as written down, a photo's caption).
 * `them` (v1.14, a customer's chat) — the other side's name when a message does not carry one.
 */
export function lineOf(m: WaMessage, id: string | undefined, voice: Map<string, string>, them?: string): string {
  const kind = kindOf(m.type);
  const who = m.me ? 'Garage' : m.from?.name || them || m.from?.phone || 'Someone';
  const words = (m.text ?? '').replace(/\s+/g, ' ').trim();
  const body =
    kind === 'voice' ? `(voice) ${voice.get(m.id) ?? '…'}` : kind === 'photo' ? `[photo]${words ? ` ${words}` : ''}` : kind === 'video' ? `[video]${words ? ` ${words}` : ''}` : kind === 'text' ? words : `[${kind}]${words ? ` ${words}` : ''}`;
  return `${id ? `[${id}] ` : ''}${dubaiTime(new Date(m.t).toISOString())} ${who}: ${body}`;
}

/** What is not talk: a message WhatsApp itself put there, one deleted. */
export const quiet = (m: WaMessage) => ['notification', 'e2e_notification', 'gp2', 'revoked', 'call_log', 'protocol'].includes(m.type);

let running: Promise<number> | undefined;
/**
 * The work group's new talk read and put into the notes: how many notes were written. Not when the group is still talking
 * (`QUIET_MS`, unless `now`), not on two devices at once.
 */
export function readWorkGroup(opts: { now?: boolean } = {}): Promise<number> {
  running ??= readNow(opts).finally(() => (running = undefined));
  return running;
}

async function readNow(opts: { now?: boolean }): Promise<number> {
  const g = await workGroup();
  if (!g || !waReady() || !aiOn()) return 0;
  const through = (await notesThroughOf(g.chat)) ?? Date.now() - FIRST_MS;
  const all = (await fetchChatMessages(g.chat, 80).catch(() => [] as WaMessage[])).filter((m) => !quiet(m)).sort((a, b) => a.t - b.t);
  const fresh = all.filter((m) => m.t > through);
  if (!fresh.length) return 0;
  const last = fresh.at(-1)!;
  if (!opts.now && Date.now() - last.t < QUIET_MS && fresh.length < MANY) return 0;
  // v1.19.9: nothing said but «ok», a sticker or the app's own reports — read up to here, no question to the AI
  // (v1.140: the app's own messages do not make it ask, and their photos are not looked at; they stay in the talk — the answer is to them)
  const said = fresh.filter((m) => !appMessage(m));
  if (!groupWorthNoting(said)) {
    await keepNotesThrough(g.chat, last.t);
    return 0;
  }
  // one device reads it (the same first message — the same claim on every device); v1.86 (the AI audit Н6): its AI silent — let go for
  // any device's next look, three tries; tried enough — that talk is let go
  const claim = `worknote:${g.chat}:${fresh[0].id}`;
  const took = await claimWork(claim, { max: NOTE_TRIES, lease: LEASE_MS });
  if (took === 'spent') await keepNotesThrough(g.chat, last.t);
  if (took !== 'mine') return 0;
  // voice messages written down (three minutes at most; v1.86 — three at a time, their words only)
  const voice = new Map<string, string>();
  const heard = await hearVoices(said.filter((m) => kindOf(m.type) === 'voice' && (m.file?.sec ?? 0) <= 180).map((m) => m.id));
  // v1.59.2: a mechanic's Tajik — as the AI put it into Russian (voiceWords)
  for (const [id, v] of heard) if (v.text) voice.set(id, voiceWords(v).replace(/\s+/g, ' ').trim());
  const short = new Map(fresh.map((m, k) => [m.id, `m${k + 1}`]));
  const byShort = new Map(fresh.map((m, k) => [`m${k + 1}`, m]));
  const lines = fresh.map((m) => lineOf(m, short.get(m.id), voice));
  const earlier = all.filter((m) => m.t <= through).slice(-6).map((m) => lineOf(m, undefined, voice));
  // v1.86 (the AI audit Т7): a photo read as an oil change already (services/groupPhotos.ts) — in the talk as «[photo]», its picture
  // not paid for a second time
  const oil = await oilPhotosOf(said.filter((m) => kindOf(m.type) === 'photo').map((m) => m.id));
  const photos = said
    .filter((m) => kindOf(m.type) === 'photo' && !oil.has(m.id))
    .slice(-8)
    .map((m) => ({ id: m.id, label: short.get(m.id)! }));
  const jobs = await jobsNow();
  const topics = await aiGroupNotes({ jobs: jobs.map((j) => j.line), lines, earlier, lang: g.lang, photos });
  // the AI did not answer: read again later, from the same place — by any device
  if (!topics) {
    await releaseClaim(claim);
    return 0;
  }
  let written = 0;
  const span = `${dubaiTime(new Date(fresh[0].t).toISOString())}–${dubaiTime(new Date(last.t).toISOString())}`;
  for (const t of topics) {
    const job = t.job === 'garage' ? undefined : jobs.find((j) => j.line.n === t.job);
    const orderId = t.job === 'garage' ? GARAGE_NOTES : job?.order.id;
    if (orderId === undefined) continue;
    const covered = t.messages.map((id) => byShort.get(id)).filter((m): m is WaMessage => !!m);
    // v1.49 (AI audit Н9, Н10): what they found the car needs, and the lines (by number) they finished — proposals on the job
    const found = job ? (t.found ?? []).filter((f) => f.name?.trim()).slice(0, 6) : [];
    const done = job ? [...new Set((t.done ?? []).map((n) => job.ids[n - 1]).filter((id): id is string => !!id))] : [];
    const ai: NonNullable<JobNote['ai']> = { from: 'work', span, msgs: covered.map((m) => m.id).slice(0, 60), ...(found.length ? { found } : {}), ...(done.length ? { done } : {}) };
    // (nothing said by it — «sent 3 photos» — its photos alone)
    const text = cleanNote(t.note) || t.note.trim();
    const note = idleNote(text) && !found.length && !done.length ? undefined : await addNote(orderId, { text, ai });
    if (note) written++;
    for (const id of t.photos) {
      const m = byShort.get(id);
      if (!m || kindOf(m.type) !== 'photo') continue;
      const file = await waFileBlob(m).catch(() => undefined);
      if (!file) continue;
      await addNote(orderId, { photo: file, text: m.text?.trim() || undefined, replyTo: note?.id, ai: { from: 'work', span, msgs: [m.id] } });
      written++;
    }
  }
  await keepNotesThrough(g.chat, last.t);
  return written;
}

let started = false;
let soon: ReturnType<typeof setTimeout> | undefined;
/** Once, at the app's start: the group read when it has been quiet a while after a message; when WhatsApp is ready; now and then. */
export function startWorkNotes() {
  if (started || typeof window === 'undefined') return;
  started = true;
  const later = (ms: number) => {
    clearTimeout(soon);
    soon = setTimeout(() => void readWorkGroup().catch(() => 0), ms);
  };
  onWaEvent((ev) => {
    if (ev.t === 'msg') {
      void workGroup().then((g) => g && ev.msg.chat === g.chat && later(QUIET_MS + 15_000));
    }
    if (ev.t === 'state' && ev.state.phase === 'ready') later(30_000);
  });
  setInterval(() => document.visibilityState === 'visible' && void readWorkGroup().catch(() => 0), 10 * 60_000);
}
