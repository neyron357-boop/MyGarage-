import { db } from '../db/db';
import { STAMP } from '../db/syncHooks';
import { aiAnswerOf, carsAsked, readCustomerAnswer, whichJob, type AskedJob, type CustomerAnswer, type ReplyLine } from '../domain/customerReply';
import { voiceWords } from '../domain/foreignText';
import { kindOf, type WaMessage } from '../domain/whatsapp';
import { aiCustomerAnswer, aiOn, aiVoiceText } from './ai';
import { aiTrust } from './aiTrust';
import { dubaiTime, nowIso } from '../domain/dates';
import { activeInvoice } from '../domain/invoice';
import { byPosition, isAwaitingClient, itemAmounts, itemTitle } from '../domain/items';
import { isLabourCharge } from '../domain/linePrices';
import { liveOptions, optionGross } from '../domain/quoteOptions';
import type { Customer, EstimateVersion, Lang, Order, OrderItem, QuoteOption } from '../domain/types';
import { shownQuote } from '../domain/wholeQuote';
import { waDigits } from '../domain/whatsapp';
import { recordDecisions } from './estimate';
import { AppError } from './errors';
import { logEvent } from './orders';
import { oneAtATime } from './serial';
import { approveAll, syncStage } from './flow';
import { chooseQuoteOption } from './quoteOptions';
import { takeGroupAnswer } from './lineGroups';
import { agreementUndone } from './waAuto';
import { whichCarText } from './messages';
import { groupLines, groupQuote, groupsAwaiting, groupsOf } from '../domain/lineGroups';
import { chatOfPhone, fetchChatMessages, numberOnWa, waCan } from './whatsapp';

/*
 * The customer's answer in WhatsApp, as a proposal on the job (audit 27/11: «Ответ клиента → «Согласовать?»»). The quote
 * asks for «YES»; what the customer wrote after it is read by the rules (domain/customerReply.ts, no AI) — «ok», «only
 * the pads», «option 2» — and the job shows «Клиент: «ok, go ahead» → Согласовать». Nothing is agreed by itself: the
 * manager's tap does it, the customer's words and their time kept with the decision (the dispute «я не соглашался»).
 *
 * v1.110 (the calm-decisions audit). D3: his words answer only what went to him before he wrote them — the lines of a quote sent
 * after them keep waiting. D2: with several cars of his waiting, the one he named (domain/customerReply.ts `whichJob`); not named —
 * no job offers «Согласовать», each asks «за какую машину?» with the cars to tap, or the customer is asked. D4: his words are kept
 * with a chosen group or option too. Н5: every answer recorded here is taken back with «Отменить».
 */

export interface AnswerProposal {
  orderId: string;
  msgId: string;
  text: string;
  /** When it was written (ms). */
  at: number;
  answer: Exclude<CustomerAnswer, { kind: 'question' } | { kind: 'unknown' }>;
  /** The lines it agrees and refuses (of those waiting for the answer). */
  agree: string[];
  refuse: string[];
  /** The option it chose (its id). */
  optionId?: string;
  /** The group it chose (v1.45.1: every group went to the customer — his «2»). */
  groupId?: string;
  /** v1.49 (AI audit Н6): read by the garage's AI (the rules could not); `voice` — a voice message, its words written down. */
  by?: 'ai';
  voice?: boolean;
  /** v1.110 (D2): his words fit several jobs of his — the cars to choose from (this job's among them); no «Согласовать» then. */
  which?: AnswerChoice[];
  /** «За какую машину?» went to him after these words (ms). */
  askedAt?: number;
}
/** What his words would answer on one of the cars (v1.110). */
export interface AnswerChoice extends AnswerProposal {
  job: AnswerCar;
  /** It waits too, but his words do not say what of it («ok» to two options): its job is opened, nothing is recorded from here. */
  blank?: true;
}
export interface AnswerCar {
  number: number;
  car: string;
  plate: string;
  /** What the customer was told for it, with VAT; 0 — options, none chosen. */
  sumFils: number;
}

/**
 * What the AI made of a message, on this device (v1.49): the job reads the answer every minute while it is open — the AI is asked
 * once a message (the server keeps the answer too).
 */
const aiSaid = new Map<string, Promise<CustomerAnswer | undefined>>();
/** A voice message's words, once a message (the server keeps them six hours). */
const heard = new Map<string, Promise<string>>();
function wordsOf(m: WaMessage): Promise<string> {
  if (kindOf(m.type) !== 'voice') return Promise.resolve((m.text ?? '').trim());
  if ((m.file?.sec ?? 0) > 120) return Promise.resolve('');
  let p = heard.get(m.id);
  if (!p) {
    // v1.59.2: a Tajik one — as the AI put it into Russian (voiceWords)
    p = aiVoiceText(m.id, 'ru', 'said').then((v) => voiceWords(v), () => '');
    heard.set(m.id, p);
  }
  return p;
}

const lineOf = (i: OrderItem, lang: 'ru' | 'en'): ReplyLine => {
  const name = itemTitle(i, lang);
  return { id: i.id, name, labour: !!i.autoLabour || isLabourCharge(name) };
};

/** What a job asked the customer and he had seen when he wrote (`t`). */
interface Asked {
  order: Order;
  items: OrderItem[];
  /** The lines waiting for the answer whose quote went before `t`. */
  lines: OrderItem[];
  options: QuoteOption[];
  groups: string[];
  /** It still waits for these words: not answered since, not put away with «×». */
  open: boolean;
  /** The totals he was told, the last one last. */
  sums: number[];
}

/** What the job waits for the customer on: its lines with the time their quote went, its options, its groups. */
async function waitingOn(order: Order) {
  // In the order he read them («the first one»).
  const items = (await db.items.where('orderId').equals(order.id).toArray()).sort(byPosition);
  const pending = items.filter(isAwaitingClient);
  const versions = (await db.versions.bulkGet([...new Set(pending.map((i) => i.lastVersionId).filter((x): x is string => !!x))])).filter((v) => !!v);
  const went = new Map(versions.map((v) => [v.id, Date.parse(v.sentAt)]));
  const options = liveOptions(items, order.quoteOptions).filter((o) => o.sentAt && !o.chosenAt);
  // v1.45.1: every group sent and none chosen since — his «2» is the second of them.
  const groups = groupsAwaiting(order);
  return { items, pending, went, versions, options: options.length > 1 ? options : [], groups };
}

/** The earliest moment something waiting went to him; none — nothing waits. */
function since(order: Order, w: Awaited<ReturnType<typeof waitingOn>>): number {
  return Math.min(...w.pending.map((i) => w.went.get(i.lastVersionId ?? '') ?? Infinity), ...w.options.map((o) => Date.parse(o.sentAt!)), ...(w.groups.length ? [Date.parse(order.groupsSent!.at)] : []));
}

/** The job as his words of the moment `t` found it; none — nothing of it had gone to him, or it was answered before. */
async function askedAt(order: Order, t: number, msgId: string): Promise<Asked | undefined> {
  const w = await waitingOn(order);
  const lines = w.pending.filter((i) => (w.went.get(i.lastVersionId ?? '') ?? Infinity) < t);
  // The options in the numbers he saw: one of them sent again after his words — the numbers are others.
  const options = w.options.every((o) => Date.parse(o.sentAt!) < t) ? w.options : [];
  const groups = w.groups.length && Date.parse(order.groupsSent!.at) < t ? w.groups : [];
  const told = w.versions.filter((v) => Date.parse(v.sentAt) < t).sort((a, b) => a.sentAt.localeCompare(b.sentAt));
  if (lines.length || options.length || groups.length) {
    const sums = [lines.reduce((n, i) => n + itemAmounts(i).gross, 0), ...told.map((v) => shownQuote(v).fixedGross)];
    return { order, items: w.items, lines, options, groups, open: order.answerSeen !== msgId, sums: sums.filter((x) => x > 0) };
  }
  // Answered since he wrote — by these words, or by hand: they may have been about it, so they are not the other car's for sure.
  const answered =
    order.answerSeen === msgId ||
    !!(order.groupsSent?.answered && Date.parse(order.groupsSent.at) < t && Date.parse(order.groupsSent.answered) > t) ||
    !!order.quoteOptions?.some((o) => o.sentAt && o.chosenAt && Date.parse(o.sentAt) < t && Date.parse(o.chosenAt) > t);
  const later = (await db.decisions.where('orderId').equals(order.id).toArray()).filter((d) => Date.parse(d.decidedAt) > t);
  const versions = (await db.versions.bulkGet([...new Set(later.map((d) => d.versionId))])).filter((v) => !!v && Date.parse(v.sentAt) < t);
  if (!answered && !versions.length) return undefined;
  return { order, items: w.items, lines: [], options: [], groups: [], open: false, sums: versions.map((v) => shownQuote(v!).fixedGross) };
}

const nameOf = (j: Asked, cars: Map<string, AskedJob>): AskedJob => ({ ...cars.get(j.order.vehicleId), id: j.order.id, number: j.order.number, sums: j.sums });

/** The words his message answers to, once a message (the chat read again with its quotes — only when the words do not say which car). */
const quotes = new Map<string, Promise<string | undefined>>();
function quoteOf(chat: string, msgId: string): Promise<string | undefined> {
  let p = quotes.get(msgId);
  if (!p) {
    p = fetchChatMessages(chat, 20).then((all) => {
      const q = all.find((m) => m.id === msgId)?.quote;
      return q?.me ? q.text : undefined;
    });
    quotes.set(msgId, p);
    p.catch(() => quotes.delete(msgId));
  }
  return p.catch(() => undefined);
}

/** Asked about at most this many cars at once: each is a question of its own. */
const AI_CARS = 4;

type Sure = Exclude<CustomerAnswer, { kind: 'question' } | { kind: 'unknown' }>;
const sure = (a: CustomerAnswer | undefined): Sure | undefined => (a && a.kind !== 'question' && a.kind !== 'unknown' ? a : undefined);

/** What the customer's newest message after the quote says, if it says something for sure; else nothing. */
export async function customerAnswerOf(orderId: string): Promise<AnswerProposal | undefined> {
  if (!waCan()) return undefined;
  const order = await db.orders.get(orderId);
  if (!order) return undefined;
  const customer = await db.customers.get(order.customerId);
  const phone = waDigits(customer?.whatsapp || customer?.phone || '');
  if (!phone) return undefined;
  // Since the quote (or the options, the groups) went.
  const from = since(order, await waitingOn(order));
  if (!Number.isFinite(from)) return undefined;
  let chat = chatOfPhone(phone)?.id;
  if (!chat) {
    try {
      const r = await numberOnWa(phone);
      chat = r.ok ? r.chat : undefined;
    } catch {
      chat = undefined;
    }
  }
  if (!chat) return undefined;
  let msgs: WaMessage[];
  try {
    msgs = (await fetchChatMessages(chat, 20, { lite: true })).sort((a, b) => a.t - b.t);
  } catch {
    return undefined;
  }
  // The newest of the customer's own words after the quote — not one already seen (×). v1.49: a voice message too.
  const theirs = msgs.filter((m) => !m.me && m.t > from && ((m.text ?? '').trim() || kindOf(m.type) === 'voice'));
  const last = theirs.at(-1);
  if (!last || last.id === order.answerSeen) return undefined;
  const text = await wordsOf(last);
  if (!text) return undefined;

  // v1.110 (D2): the customer's jobs he could have meant — what had gone to him before he wrote.
  const jobs = (await db.orders.where('customerId').equals(order.customerId).toArray()).filter((o) => o.id === orderId || (o.stage !== 'cancelled' && !o.imported?.history && !o.archivedAt && (o.stage !== 'closed' || Date.parse(o.stageChangedAt ?? o.createdAt) > last.t)));
  const cars = new Map((await db.vehicles.bulkGet([...new Set(jobs.map((o) => o.vehicleId))])).filter((v) => !!v).map((v) => [v.id, { id: '', make: v.make, model: v.model, plate: v.plate } as AskedJob]));
  const seenAt = async (t: number) => (await Promise.all(jobs.map((o) => askedAt(o, t, last.id)))).filter((j): j is Asked => !!j);
  const before = msgs.filter((m) => m.me && m.t < last.t).at(-1);
  const ours = async (list: Asked[]) => {
    const named = list.map((j) => nameOf(j, cars));
    const w = whichJob({ text, before: before?.text }, named);
    if (w.kind === 'one' || list.length < 2) return w;
    const quote = await quoteOf(chat!, last.id);
    return quote ? whichJob({ text, before: before?.text, quote }, named) : w;
  };
  let list = await seenAt(last.t);
  let which = await ours(list);
  let words = text;
  let rest = which.rest;
  let voice = kindOf(last.type) === 'voice';
  // Only the car («camry», «2» to our «which car?»): the answer is his word before it — with nothing of ours between but that question.
  // («👍» alone names nothing: the AI reads it, as before.)
  if (!rest && which.kind !== 'ambiguous' && /[\p{L}\p{N}]/u.test(text)) {
    const asking = !!before && !!carsAsked(before.text, list.map((j) => nameOf(j, cars)));
    const prev = theirs.filter((m) => m !== last && (asking ? m.t < before!.t : !before || m.t > before.t)).at(-1);
    const said = prev && (await wordsOf(prev));
    if (said) {
      // What he had seen when he said it.
      list = await seenAt(prev.t);
      which = await ours(list);
      words = `${said} · ${text}`;
      rest = whichJob({ text: said }, list.map((j) => nameOf(j, cars))).rest;
      voice = voice || kindOf(prev.type) === 'voice';
    }
  }
  const mine = list.find((j) => j.order.id === orderId);
  if (!mine?.open) return undefined;
  const named = which.kind === 'one' ? which.id : undefined;
  if (named && named !== orderId) return undefined;

  const base = { msgId: last.id, text: words.slice(0, 200), at: last.t, ...(voice ? { voice: true } : {}) };
  // The rules on each car's own lines: his words as written, then without the car's name.
  const byRules = (j: Asked): AnswerProposal | undefined => {
    const lines = linesOf(j);
    const n = lines.length ? 0 : j.groups.length || j.options.length;
    const a = readCustomerAnswer(words, lines, n);
    return proposalOf(j, sure(a) ?? (a.kind === 'unknown' ? sure(readCustomerAnswer(rest, lines, n)) : undefined), base);
  };
  // v1.49 (AI audit Н6): the rules could not read it — the garage's AI, once a message; only lines the quote still waits on
  const byAi = async (j: Asked): Promise<AnswerProposal | undefined> => {
    const lines = linesOf(j);
    if (!lines.length || !aiOn()) return undefined;
    const key = `${j.order.id}|${last.id}`;
    let p = aiSaid.get(key);
    if (!p) {
      // its words with the two before it (an answer in two messages); an earlier voice message is not written down for this
      const texts = theirs.slice(-3).map((m) => (m === last ? text : (m.text ?? '').trim())).filter(Boolean);
      p = aiCustomerAnswer(
        lines.map((l) => l.name),
        texts,
      ).then((r) => aiAnswerOf(r, lines));
      aiSaid.set(key, p);
    }
    return proposalOf(j, sure(await p), { ...base, by: 'ai' });
  };
  // One car it can be about (or he said all of them): this job's own lines, as always.
  if (which.kind !== 'ambiguous') return byRules(mine) ?? (await byAi(mine));

  // Several: those his words are an answer to. «Only the pads» fits the one with pads — it is that one; «ok» fits them all.
  const open = list.filter((j) => j.open);
  let fits = open.map((j) => ({ j, p: byRules(j) }));
  if (!fits.some((x) => x.p) && open.length <= AI_CARS) fits = await Promise.all(open.map(async (j) => ({ j, p: await byAi(j) })));
  const read = fits.filter((x): x is { j: Asked; p: AnswerProposal } => !!x.p);
  const own = read.find((x) => x.j === mine);
  if (!own) return undefined;
  // (another car answered since he wrote, or one whose answer his words do not say — «ok» to two options: a plain «ok» may have been about it)
  const plain = own.p.answer.kind === 'all' || own.p.answer.kind === 'none';
  if (read.length === 1 && !(plain && list.length > 1)) return own.p;
  const unread = plain ? fits.filter((x) => !x.p).map((x) => ({ j: x.j, p: { orderId: x.j.order.id, ...base, answer: own.p.answer, agree: [], refuse: [], blank: true as const } })) : [];
  const asked = msgs.filter((m) => m.me && m.t > last.t && carsAsked(m.text, list.map((j) => nameOf(j, cars)))).at(-1);
  return {
    ...own.p,
    ...(asked ? { askedAt: asked.t } : {}),
    which: [...read, ...unread]
      .sort((a, b) => a.j.order.createdAt.localeCompare(b.j.order.createdAt))
      .map(({ j, p }: { j: Asked; p: AnswerProposal & { blank?: true } }) => {
        const c = cars.get(j.order.vehicleId);
        const sumFils = p.optionId ? optionGross(j.items, j.options.find((o) => o.id === p.optionId)!) : p.groupId ? groupQuote(j.order, j.items, p.groupId).reduce((n, i) => n + itemAmounts(i).gross, 0) : (j.sums.at(-1) ?? 0);
        return { ...p, job: { number: j.order.number, car: [c?.make, c?.model].filter(Boolean).join(' '), plate: [c?.plate?.code, c?.plate?.number].filter(Boolean).join(' '), sumFils } };
      }),
  };
}

const linesOf = (j: Asked): ReplyLine[] => j.lines.map((i) => lineOf(i, j.order.docLanguage ?? 'en'));

/** His answer on the job's own lines, option or group; none — it says nothing of them («ok» to two options chooses none). */
function proposalOf(j: Asked, answer: Sure | undefined, said: Pick<AnswerProposal, 'msgId' | 'text' | 'at' | 'by' | 'voice'>): AnswerProposal | undefined {
  if (!answer) return undefined;
  const base = { orderId: j.order.id, ...said };
  const ids = j.lines.map((i) => i.id);
  if (answer.kind === 'option') {
    const group = j.groups[answer.option - 1];
    // (a line added to the group or the job after it went to him is not of it — v1.110, D3)
    if (j.groups.length) {
      const at = Date.parse(j.order.groupsSent!.at);
      return group && groupsOf(j.order).some((x) => x.id === group) ? { ...base, answer, agree: groupLines(j.order, j.items, group).filter((i) => Date.parse(i.createdAt) <= at).map((i) => i.id), refuse: [], groupId: group } : undefined;
    }
    const option = j.options[answer.option - 1];
    return option ? { ...base, answer, agree: option.itemIds.filter((id) => Date.parse(j.items.find((i) => i.id === id)?.createdAt ?? '') <= Date.parse(option.sentAt!)), refuse: [], optionId: option.id } : undefined;
  }
  if (!ids.length) return undefined;
  if (answer.kind === 'all') return { ...base, answer, agree: ids, refuse: [] };
  if (answer.kind === 'none') return { ...base, answer, agree: [], refuse: ids };
  // (the AI's reading is kept by message: a line answered since is not in it)
  const has = (id: string) => ids.includes(id);
  return { ...base, answer, agree: answer.agree.filter(has), refuse: answer.refuse.filter(has) };
}

/** Which jobs' `answerSeen` a tap changed, and what each was before. */
export type AnswerSeen = { orderId: string; was?: string }[];

/**
 * What «Отменить» of a recorded answer needs (v1.110, Н5): the job, its lines and its quotes as they were and as the answer left them —
 * whatever recording it changed on the way (the discount, the labour charge, a line agreed in the group before) goes back, and only that.
 */
export interface AnswerUndo {
  msgId: string;
  by?: 'ai';
  seen: AnswerSeen;
  /** `at` — when it was recorded. */
  jobs: { orderId: string; at: string; was: JobShot; now: JobShot }[];
}
interface JobShot {
  order: Order;
  items: OrderItem[];
  versions: EstimateVersion[];
}

async function shot(orderId: string): Promise<JobShot> {
  const [order, items, versions] = await Promise.all([db.orders.get(orderId), db.items.where('orderId').equals(orderId).toArray(), db.versions.where('orderId').equals(orderId).toArray()]);
  if (!order) throw new AppError('err.notFound');
  return { order, items, versions };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Not of the answer: the step is put back apart, the message seen — `unseeAnswer`, the rest is the record's own. */
const NOT_ITS = new Set<string>([STAMP, 'updatedAt', 'answerSeen', 'stage', 'stageChangedAt']);
/** The fields the answer changed that are still as it left them, as they were before it. */
function backTo<T extends object>(was: T, left: T, now: T): Partial<T> {
  const out: Partial<T> = {};
  for (const k of new Set([...Object.keys(was), ...Object.keys(left)]) as Set<keyof T & string>) if (!NOT_ITS.has(k) && !same(was[k], left[k]) && same(now[k], left[k])) out[k] = was[k];
  return out;
}

async function markSeen(orderIds: string[], msgId: string): Promise<AnswerSeen> {
  const out: AnswerSeen = [];
  for (const o of await db.orders.bulkGet([...new Set(orderIds)])) {
    if (!o || o.answerSeen === msgId) continue;
    out.push({ orderId: o.id, ...(o.answerSeen ? { was: o.answerSeen } : {}) });
    await db.orders.update(o.id, { answerSeen: msgId });
  }
  return out;
}

/** The message is asked about again — where it is still the one put away. */
export async function unseeAnswer(msgId: string, seen: AnswerSeen): Promise<void> {
  for (const s of seen) if ((await db.orders.get(s.orderId))?.answerSeen === msgId) await db.orders.update(s.orderId, { answerSeen: s.was });
}

/**
 * The manager's tap on the proposal: the decision recorded with the customer's words and their time. `picked` — the cars tapped of
 * those his words fit (v1.110, D2): each job its own answer, and the message is asked about on none of them any more. Returns what
 * «Отменить» needs (`undoCustomerAnswer`).
 */
export function acceptCustomerAnswer(p: AnswerProposal, picked: AnswerProposal[] = [p]): Promise<AnswerUndo> {
  return oneAtATime('customer-answer', async () => {
    // The row is read once a minute: a quote sent again since, a line answered on another device — none of it is recorded on old words.
    const ready = await Promise.all(picked.map(stillAsked));
    if (ready.some((x) => !x)) throw new AppError('err.answerOld');
    if (p.by === 'ai') aiTrust('answer', 'taken');
    const jobs: AnswerUndo['jobs'] = [];
    for (const x of ready) jobs.push(await record(x!));
    return { msgId: p.msgId, ...(p.by ? { by: p.by } : {}), jobs, seen: await markSeen([p, ...picked, ...(p.which ?? [])].map((x) => x.orderId), p.msgId) };
  });
}

/** The proposal on what still waits and had gone to him before he wrote; none — nothing of it does. */
async function stillAsked(p: AnswerProposal): Promise<AnswerProposal | undefined> {
  const order = await db.orders.get(p.orderId);
  if (!order) return undefined;
  const w = await waitingOn(order);
  if (p.groupId) return w.groups.includes(p.groupId) && Date.parse(order.groupsSent!.at) < p.at ? p : undefined;
  if (p.optionId) return w.options.some((o) => o.id === p.optionId && Date.parse(o.sentAt!) < p.at) ? p : undefined;
  const has = new Set(w.pending.filter((i) => (w.went.get(i.lastVersionId ?? '') ?? Infinity) < p.at).map((i) => i.id));
  const x = { ...p, agree: p.agree.filter((id) => has.has(id)), refuse: p.refuse.filter((id) => has.has(id)) };
  return x.agree.length || x.refuse.length ? x : undefined;
}

async function record(p: AnswerProposal): Promise<AnswerUndo['jobs'][number]> {
  // the words kept with the decision; a voice message's as written down, said so
  const note = `WhatsApp ${dubaiTime(new Date(p.at).toISOString())}: «${p.text.slice(0, 160)}»${p.voice ? ' (voice)' : ''}`;
  const at = nowIso();
  const was = await shot(p.orderId);
  // v1.110 (D4): a chosen group's or option's lines did go to him in WhatsApp — agreed there, in his words.
  const how = { via: 'messenger' as const, note, only: p.agree };
  if (p.groupId) {
    await takeGroupAnswer(p.orderId, p.groupId, how);
  } else if (p.optionId) {
    await chooseQuoteOption(p.orderId, p.optionId);
    await approveAll(p.orderId, how);
  } else {
    const items = (await db.items.bulkGet([...p.agree, ...p.refuse])).filter((i): i is OrderItem => !!i && isAwaitingClient(i));
    const byVersion = new Map<string, OrderItem[]>();
    for (const i of items) if (i.lastVersionId) byVersion.set(i.lastVersionId, [...(byVersion.get(i.lastVersionId) ?? []), i]);
    for (const [versionId, list] of byVersion)
      await recordDecisions(
        versionId,
        list.map((i) => ({ itemId: i.id, decision: p.agree.includes(i.id) ? ('approve' as const) : ('decline' as const) })),
        'messenger',
        note,
      );
    await syncStage(p.orderId);
  }
  return { orderId: p.orderId, at, was, now: await shot(p.orderId) };
}

/**
 * «Отменить» of a recorded answer (v1.110, Н5): the job waits for him again as before the tap — each field the answer changed and
 * nobody has changed since goes back (lines, discount, groups, options, the quotes' state). The answer given stays in the history,
 * and so does its taking back. An invoice out meanwhile — nothing: the lines are the invoice's.
 */
export function undoCustomerAnswer(u: AnswerUndo): Promise<void> {
  return oneAtATime('customer-answer', async () => {
    for (const j of u.jobs) if (activeInvoice(await db.invoices.where('orderId').equals(j.orderId).toArray())) throw new AppError('err.invoiceExists');
    if (u.by === 'ai') aiTrust('answer', 'undone');
    for (const j of u.jobs) {
      await db.transaction('rw', db.orders, db.items, db.versions, db.events, async () => {
        const order = await db.orders.get(j.orderId);
        if (!order) return;
        const items = new Map((await db.items.where('orderId').equals(j.orderId).toArray()).map((i) => [i.id, i]));
        const left = new Map(j.now.items.map((i) => [i.id, i]));
        const had = new Set(j.was.items.map((i) => i.id));
        for (const i of j.was.items) {
          const l = left.get(i.id);
          const now = items.get(i.id);
          // A line the answer itself took off the job is back; one taken off since stays off.
          if (!l) {
            if (!now) await db.items.add(i);
            continue;
          }
          if (!now) continue;
          const back = backTo(i, l, now);
          // (agreed by this answer and marked done since: not agreed — not done)
          if ('approvalState' in back && i.approvalState !== 'approved' && now.done) Object.assign(back, { done: i.done, doneAt: i.doneAt });
          if (Object.keys(back).length) await db.items.update(i.id, back);
        }
        // A line the answer brought (a labour charge of the group chosen) goes, while it is as it came.
        for (const l of j.now.items) if (!had.has(l.id) && items.has(l.id) && !Object.keys(l).some((k) => k !== STAMP && !same(l[k as keyof OrderItem], items.get(l.id)![k as keyof OrderItem]))) await db.items.delete(l.id);
        const were = new Map(j.was.versions.map((v) => [v.id, v]));
        for (const v of j.now.versions) {
          const old = were.get(v.id);
          // The version written for the answer (a chosen group's lines) no longer says anything; the quotes sent wait again.
          if (!old) await db.versions.update(v.id, { status: 'withdrawn' });
          else if (old.status !== v.status) await db.versions.update(v.id, { status: old.status, answeredAt: old.answeredAt });
        }
        const back = backTo(j.was.order, j.now.order, order);
        // The step it moved to, while nothing moved it since.
        const step = order.stage === j.now.order.stage && order.stage !== j.was.order.stage ? { stage: j.was.order.stage, stageChangedAt: j.was.order.stageChangedAt } : {};
        await db.orders.update(j.orderId, { ...back, ...step, updatedAt: nowIso() });
        await logEvent(j.orderId, 'answer_undone', { since: j.at });
      });
      await syncStage(j.orderId);
      await agreementUndone(j.orderId);
    }
    await unseeAnswer(u.msgId, u.seen);
  });
}

/** «×» — not this message (it is not shown again; a newer one is read). Returns what `unseeAnswer` puts back. */
export async function dismissCustomerAnswer(orderIds: string | string[], msgId: string, by?: 'ai'): Promise<AnswerSeen> {
  // v1.48 (audit У1): the AI's reading turned down
  if (by === 'ai') aiTrust('answer', 'undone');
  return markSeen([orderIds].flat(), msgId);
}

/**
 * «Спросить клиента» (v1.110, D2): the message «which car?» with the cars numbered, in the customer's language — for the usual send
 * sheet; nothing goes by itself. His «2» to it is read (`carsAsked`).
 */
export async function whichCarRequest(p: AnswerProposal): Promise<{ customer: Customer; text: string; template: string; lang: Lang; orderId: string } | undefined> {
  const order = await db.orders.get(p.orderId);
  const customer = order && (await db.customers.get(order.customerId));
  if (!order || !customer || !p.which?.length) return undefined;
  const lang = order.docLanguage ?? 'en';
  return { customer, text: whichCarText(customer.name, p.voice ? '' : p.text, p.which.map((w) => w.job), lang), template: 'whichCar', lang, orderId: order.id };
}
