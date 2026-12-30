import { db } from '../db/db';
import { jobsToNote, worthNoting } from '../domain/clientNotes';
import { dubaiTime } from '../domain/dates';
import { voiceWords } from '../domain/foreignText';
import { formatPlate } from '../domain/plates';
import type { Customer, JobNote, Order, Vehicle } from '../domain/types';
import { waAutoOf } from '../domain/waAuto';
import { kindOf, type WaMessage, type Who } from '../domain/whatsapp';
import { aiClientNotes, aiOn, hearVoices } from './ai';
import { customerOfGroup } from './chatJobs';
import { keepNotesThrough, notesThroughOf } from './chatStudy';
import { claimWork, LEASE_MS, releaseClaim } from './claim';
import { addNote } from './notes';
import { getSettings } from './settings';
import { ensureChats, fetchChatMessages, loadPeople, onWaEvent, waFileBlob, waReady, waStore } from './whatsapp';
import { lineOf, quiet } from './workNotes';
import { appMessage } from '../domain/workTalk';
import { cleanNote, idleNote } from '../domain/noteWorth';

/*
 * A customer's chat in the job's notes (v1.14, the owner: «есть функция, которая запоминает из рабочего чата, если речь идёт про
 * какой-то автомобиль, и в заказе этого автомобиля прописывает в заметках… такую функцию надо проделать и с клиентами тоже:
 * если я переписываюсь с клиентом — запоминал важные вещи и прописывал в заметках этого заказа»).
 *
 * As the work group's (services/workNotes.ts): when a customer's chat has been quiet a few minutes (a talk had), one open device
 * (the server's `claimOnce`) takes its new messages — voice messages written down, photos given to the AI small, a few
 * messages before for the context — with that customer's jobs (open, or closed in the last three days). The AI keeps only
 * what matters for a job (what the customer reports, asks, agrees to or refuses, promises; prices and times said) and says
 * whose job it is; the note (and its photos) goes into that job's notes, marked as the AI's and the chat's (`JobNote.ai`
 * `from: 'client'`). A talk it cannot tie to one job is put nowhere. Where it read up to — the chat's record
 * (`ChatFact.notesThrough`), so every device goes on from there.
 *
 * Tokens: the AI is not asked when the customer has no job to note, nor when the new messages say nothing (thanks, «ok», a
 * sticker, the garage's own estimate or reminder — `worthNoting`); voice messages and photos only up to a few.
 *
 * The owner's word extends the exception to «the chats are never copied» (v0.78, v1.12): the customers' chats too — only what
 * the AI wrote of them and their photos, into the garage's own notes; off — «WhatsApp сам → Переписка с клиентами».
 */

/**
 * How long a customer's chat is to be quiet before its talk is read (a customer writes in bursts, and answers come). v1.28 (the
 * owner, 02/12: «ИИ обрабатывает ответы… клиентов очень долго… нужна моментальность»): 45 s — until v1.28 five minutes, the
 * note came some 5½ minutes after the customer's last word. A talk that goes on is read again from where it was read.
 */
export const CLIENT_QUIET_MS = 45_000;
/** Read at once, however busy the talk, past this many new messages. */
const MANY = 30;
/** The first time a chat is read: the last day only. */
const FIRST_MS = 24 * 3600_000;
/** v1.86 (the AI audit Н6): tries of one talk, every device's together. */
const NOTE_TRIES = 3;
/** Chats looked through now and then: those that spoke in the last two days, at most this many. */
const SWEEP_DAYS = 2;
const SWEEP_MAX = 25;

/** The garage's people by their numbers — read once a minute at most (a sweep looks at many chats). */
let people: { at: number; of: typeof db; map: Promise<Map<string, Who>> } | undefined;
function peopleNow(): Promise<Map<string, Who>> {
  if (!people || people.of !== db || Date.now() - people.at > 60_000) people = { at: Date.now(), of: db, map: loadPeople() };
  return people.map;
}

/** A chat's number: from the chat list, else from its id («971501234567@c.us»). */
function phoneOf(chatId: string): string {
  return waStore().chats.find((c) => c.id === chatId)?.phone || (/^(\d{8,})@c\.us$/.exec(chatId)?.[1] ?? '');
}

/**
 * The customer a chat is: their number in the base (a person's chat), or a company's own group (`Customer.waGroup`). Not the
 * garage's own chats (the work group, the boss, the wash), not one marked «Не относится к гаражу».
 */
export async function clientOfChat(chatId: string): Promise<Customer | undefined> {
  const s = waAutoOf((await getSettings()).waAuto);
  if ([s.work.to?.chat, s.boss.to?.chat, s.wash.to?.chat].includes(chatId)) return undefined;
  if ((await db.chatFacts.get(chatId))?.noRole) return undefined;
  if (chatId.endsWith('@g.us')) return customerOfGroup(chatId);
  // a chat by its hidden id («…@lid»): its number is in the chat list (read once, if it was not)
  if (!chatId.endsWith('@c.us') && !waStore().chats.some((c) => c.id === chatId)) await ensureChats().catch(() => undefined);
  const phone = phoneOf(chatId);
  const who = phone ? (await peopleNow()).get(phone) : undefined;
  return who?.kind === 'customer' ? db.customers.get(who.id) : undefined;
}

/** The jobs as the AI sees them: number, car, plate, the complaint. */
async function jobLines(orders: Order[]): Promise<{ order: Order; line: { n: string; car: string; plate: string; who: string; what: string } }[]> {
  const cars = await db.vehicles.bulkGet(orders.map((o) => o.vehicleId));
  const car = new Map(cars.filter((v): v is Vehicle => !!v).map((v) => [v.id, v]));
  return orders.map((o) => {
    const v = car.get(o.vehicleId);
    return {
      order: o,
      line: { n: String(o.number), car: [v?.make, v?.model, v?.year].filter(Boolean).join(' '), plate: v?.plate ? formatPlate(v.plate) : '', who: '', what: (o.complaint ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) },
    };
  });
}

const running = new Map<string, Promise<number>>();
/**
 * A customer's chat's new talk read into the job's notes: how many notes were written. Not while the chat still talks
 * (`CLIENT_QUIET_MS`, unless `now`), not twice at once.
 */
export function readClientChat(chatId: string, opts: { now?: boolean } = {}): Promise<number> {
  const was = running.get(chatId);
  if (was) return was;
  const p = readNow(chatId, opts).finally(() => running.delete(chatId));
  running.set(chatId, p);
  return p;
}

async function readNow(chatId: string, opts: { now?: boolean }): Promise<number> {
  const s = waAutoOf((await getSettings()).waAuto);
  if (!s.chats.notes || !waReady() || !aiOn()) return 0;
  const customer = await clientOfChat(chatId);
  if (!customer) return 0;
  // no job to note it on — the AI is not asked (and the talk waits: a job made later takes the day before it)
  const orders = jobsToNote(await db.orders.where('customerId').equals(customer.id).toArray());
  if (!orders.length) return 0;
  const through = (await notesThroughOf(chatId)) ?? Date.now() - FIRST_MS;
  // a job made from this chat's request (v0.90) holds what was said before it already
  const madeHere = Math.max(0, ...orders.filter((o) => o.fromChat?.chat === chatId).map((o) => Date.parse(o.createdAt) || 0));
  const from = Math.max(through, madeHere);
  const all = (await fetchChatMessages(chatId, 80).catch(() => [] as WaMessage[])).filter((m) => !quiet(m) && !m.pending && !m.failed).sort((a, b) => a.t - b.t);
  const fresh = all.filter((m) => m.t > from);
  if (!fresh.length) return 0;
  const last = fresh.at(-1)!;
  if (!opts.now && Date.now() - last.t < CLIENT_QUIET_MS && fresh.length < MANY) return 0;
  // nothing said (thanks, «ok», the garage's own estimate): no question — read up to here
  // (v1.140: the app's own messages do not make it ask, and their photos are not looked at; they stay in the talk — the answer is to them)
  const said = fresh.filter((m) => !appMessage(m));
  if (!worthNoting(said)) {
    await keepNotesThrough(chatId, last.t);
    return 0;
  }
  // one device reads it (the same first message — the same claim on every device); v1.86 (the AI audit Н6): its AI silent — let go for
  // any device's next look, three tries; tried enough — that talk is let go
  const claim = `clientnote:${chatId}:${fresh[0].id}`;
  const took = await claimWork(claim, { max: NOTE_TRIES, lease: LEASE_MS });
  if (took === 'spent') await keepNotesThrough(chatId, last.t);
  if (took !== 'mine') return 0;
  const name = ((customer.type === 'company' && customer.companyName) || customer.name || '').trim();
  // voice messages written down (three minutes at most; v1.86 — three at a time, their words only)
  const voice = new Map<string, string>();
  const heard = await hearVoices(said.filter((m) => kindOf(m.type) === 'voice' && (m.file?.sec ?? 0) <= 180).map((m) => m.id));
  // v1.59.2: a customer's Tajik — as the AI put it into Russian (voiceWords)
  for (const [id, v] of heard) if (v.text) voice.set(id, voiceWords(v).replace(/\s+/g, ' ').trim());
  const short = new Map(fresh.map((m, k) => [m.id, `m${k + 1}`]));
  const byShort = new Map(fresh.map((m, k) => [`m${k + 1}`, m]));
  const lines = fresh.map((m) => lineOf(m, short.get(m.id), voice, name || undefined));
  const earlier = all.filter((m) => m.t <= from).slice(-6).map((m) => lineOf(m, undefined, voice, name || undefined));
  const photos = said.filter((m) => kindOf(m.type) === 'photo').slice(-8).map((m) => ({ id: m.id, label: short.get(m.id)! }));
  const jobs = await jobLines(orders);
  const topics = await aiClientNotes({ jobs: jobs.map((j) => j.line), lines, earlier, lang: s.todo.lang, photos, who: name });
  // the AI did not answer: read again later, from the same place — by any device
  if (!topics) {
    await releaseClaim(claim);
    return 0;
  }
  let written = 0;
  const span = `${dubaiTime(new Date(fresh[0].t).toISOString())}–${dubaiTime(new Date(last.t).toISOString())}`;
  for (const t of topics) {
    const orderId = jobs.find((j) => j.line.n === t.job)?.order.id;
    if (!orderId) continue;
    const covered = t.messages.map((id) => byShort.get(id)).filter((m): m is WaMessage => !!m);
    const ai: NonNullable<JobNote['ai']> = { from: 'client', span, msgs: covered.map((m) => m.id).slice(0, 60) };
    // (nothing said by it — «sent 3 photos» — its photos alone)
    const text = cleanNote(t.note) || t.note.trim();
    const note = idleNote(text) ? undefined : await addNote(orderId, { text, ai });
    if (note) written++;
    for (const id of t.photos) {
      const m = byShort.get(id);
      if (!m || kindOf(m.type) !== 'photo') continue;
      const file = await waFileBlob(m).catch(() => undefined);
      if (!file) continue;
      await addNote(orderId, { photo: file, text: m.text?.trim() || undefined, replyTo: note?.id, ai: { from: 'client', span, msgs: [m.id] } });
      written++;
    }
  }
  await keepNotesThrough(chatId, last.t);
  return written;
}

/**
 * The chats that spoke lately looked through (a talk had while no app was open): each customer's chat with something new
 * since it was read, one after another.
 */
export async function sweepClientChats(): Promise<number> {
  const s = waAutoOf((await getSettings()).waAuto);
  if (!s.chats.notes || !waReady() || !aiOn()) return 0;
  // the chat list, read once if no screen read it yet
  await ensureChats().catch(() => undefined);
  const since = Date.now() - SWEEP_DAYS * 24 * 3600_000;
  const chats = waStore()
    .chats.filter((c) => !c.self && c.t > since)
    .sort((a, b) => b.t - a.t)
    .slice(0, SWEEP_MAX * 4);
  let written = 0;
  let looked = 0;
  for (const c of chats) {
    if (looked >= SWEEP_MAX) break;
    if (c.t <= ((await notesThroughOf(c.id)) ?? 0)) continue;
    if (!(await clientOfChat(c.id))) continue;
    looked++;
    written += await readClientChat(c.id).catch(() => 0);
  }
  return written;
}

let started = false;
const later = new Map<string, ReturnType<typeof setTimeout>>();
let sweepSoon: ReturnType<typeof setTimeout> | undefined;
/** Once, at the app's start: a chat read when it has been quiet a while after a message; the recent ones when WhatsApp is ready and now and then. */
export function startClientNotes() {
  if (started || typeof window === 'undefined') return;
  started = true;
  onWaEvent((ev) => {
    if (ev.t === 'msg' && !ev.msg.chat.endsWith('@broadcast')) {
      const chat = ev.msg.chat;
      clearTimeout(later.get(chat));
      // a chat's own timer (at most a hundred waiting): the talk read once it has been quiet
      if (later.size > 100) for (const [k, t] of later) (clearTimeout(t), later.delete(k));
      later.set(
        chat,
        setTimeout(() => {
          later.delete(chat);
          void readClientChat(chat).catch(() => 0);
        }, CLIENT_QUIET_MS + 5_000),
      );
    }
    if (ev.t === 'state' && ev.state.phase === 'ready') {
      clearTimeout(sweepSoon);
      sweepSoon = setTimeout(() => void sweepClientChats().catch(() => 0), 45_000);
    }
  });
  setInterval(() => document.visibilityState === 'visible' && void sweepClientChats().catch(() => 0), 10 * 60_000);
  // v1.28: back on the screen (an iPhone runs nothing in the background) — the talk had meanwhile, once in two minutes at most.
  let backAt = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !waReady() || Date.now() - backAt < 2 * 60_000) return;
    backAt = Date.now();
    clearTimeout(sweepSoon);
    sweepSoon = setTimeout(() => void sweepClientChats().catch(() => 0), 5_000);
  });
}
