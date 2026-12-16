import { db } from '../db/db';
import { aiAnswerOf, readCustomerAnswer, type CustomerAnswer, type ReplyLine } from '../domain/customerReply';
import { voiceWords } from '../domain/foreignText';
import { kindOf, type WaMessage } from '../domain/whatsapp';
import { aiCustomerAnswer, aiOn, aiVoiceText } from './ai';
import { aiTrust } from './aiTrust';
import { dubaiTime } from '../domain/dates';
import { isAwaitingClient, itemTitle } from '../domain/items';
import { isLabourCharge } from '../domain/linePrices';
import { liveOptions } from '../domain/quoteOptions';
import type { OrderItem } from '../domain/types';
import { waDigits } from '../domain/whatsapp';
import { recordDecisions } from './estimate';
import { approveAll, syncStage } from './flow';
import { chooseQuoteOption } from './quoteOptions';
import { takeGroupAnswer } from './lineGroups';
import { groupLines, groupsAwaiting, groupsOf } from '../domain/lineGroups';
import { chatOfPhone, fetchChatMessages, numberOnWa, waCan } from './whatsapp';

/*
 * The customer's answer in WhatsApp, as a proposal on the job (audit 27/11: «Ответ клиента → «Согласовать?»»). The quote
 * asks for «YES»; what the customer wrote after it is read by the rules (domain/customerReply.ts, no AI) — «ok», «only
 * the pads», «option 2» — and the job shows «Клиент: «ok, go ahead» → Согласовать». Nothing is agreed by itself: the
 * manager's tap does it, the customer's words and their time kept with the decision (the dispute «я не соглашался»).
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

/** What the customer's newest message after the quote says, if it says something for sure; else nothing. */
export async function customerAnswerOf(orderId: string): Promise<AnswerProposal | undefined> {
  if (!waCan()) return undefined;
  const order = await db.orders.get(orderId);
  if (!order) return undefined;
  const [customer, items] = await Promise.all([db.customers.get(order.customerId), db.items.where('orderId').equals(orderId).toArray()]);
  const phone = waDigits(customer?.whatsapp || customer?.phone || '');
  if (!phone) return undefined;
  const pending = items.filter(isAwaitingClient);
  const sentOptions = liveOptions(items, order.quoteOptions).filter((o) => o.sentAt && !o.chosenAt);
  // v1.45.1: every group sent and none chosen since — his «2» is the second of them.
  const sentGroups = groupsAwaiting(order);
  if (!pending.length && sentOptions.length < 2 && sentGroups.length < 2) return undefined;
  // Since the quote (or the options, the groups) went.
  const versions = await db.versions.bulkGet([...new Set(pending.map((i) => i.lastVersionId).filter((x): x is string => !!x))]);
  const since = Math.min(...[...versions.map((v) => (v ? Date.parse(v.sentAt) : Infinity)), ...sentOptions.map((o) => Date.parse(o.sentAt!)), ...(sentGroups.length ? [Date.parse(order.groupsSent!.at)] : [])]);
  if (!Number.isFinite(since)) return undefined;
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
  let msgs;
  try {
    msgs = await fetchChatMessages(chat, 20, { lite: true });
  } catch {
    return undefined;
  }
  // The newest of the customer's own words after the quote — not one already seen (×). v1.49: a voice message too.
  const theirs = msgs.filter((m) => !m.me && m.t > since && ((m.text ?? '').trim() || kindOf(m.type) === 'voice')).sort((a, b) => a.t - b.t);
  const last = theirs.at(-1);
  if (!last || last.id === order.answerSeen) return undefined;
  const voice = kindOf(last.type) === 'voice';
  const text = await wordsOf(last);
  if (!text) return undefined;
  const lang = order.docLanguage ?? 'en';
  const lines = pending.map((i) => lineOf(i, lang));
  let answer = readCustomerAnswer(text, lines, pending.length ? 0 : sentGroups.length || sentOptions.length);
  let by: 'ai' | undefined;
  // v1.49 (AI audit Н6): the rules could not read it — the garage's AI, once a message; only lines the quote still waits on
  if ((answer.kind === 'question' || answer.kind === 'unknown') && pending.length && aiOn()) {
    let p = aiSaid.get(last.id);
    if (!p) {
      // its words with the two before it (an answer in two messages); an earlier voice message is not written down for this
      const texts = theirs.slice(-3).map((m) => (m === last ? text : (m.text ?? '').trim())).filter(Boolean);
      p = aiCustomerAnswer(
        lines.map((l) => l.name),
        texts,
      ).then((r) => aiAnswerOf(r, lines));
      aiSaid.set(last.id, p);
    }
    const ai = await p;
    if (ai) {
      answer = ai;
      by = 'ai';
    }
  }
  if (answer.kind === 'question' || answer.kind === 'unknown') return undefined;
  const ids = pending.map((i) => i.id);
  const base = { orderId, msgId: last.id, text: text.slice(0, 200), at: last.t, ...(by ? { by } : {}), ...(voice ? { voice: true } : {}) };
  if (answer.kind === 'all') return { ...base, answer, agree: ids, refuse: [] };
  if (answer.kind === 'none') return { ...base, answer, agree: [], refuse: ids };
  if (answer.kind === 'some') return { ...base, answer, agree: answer.agree, refuse: answer.refuse };
  if (sentGroups.length) {
    const g = sentGroups[answer.option - 1];
    return g && groupsOf(order).some((x) => x.id === g) ? { ...base, answer, agree: groupLines(order, items, g).map((i) => i.id), refuse: [], groupId: g } : undefined;
  }
  const option = sentOptions[answer.option - 1];
  return option ? { ...base, answer, agree: option.itemIds, refuse: [], optionId: option.id } : undefined;
}

/** The manager's tap on the proposal: the decision recorded with the customer's words and their time. */
export async function acceptCustomerAnswer(p: AnswerProposal): Promise<void> {
  // the words kept with the decision; a voice message's as written down, said so
  const note = `WhatsApp ${dubaiTime(new Date(p.at).toISOString())}: «${p.text.slice(0, 160)}»${p.voice ? ' (voice)' : ''}`;
  if (p.by === 'ai') aiTrust('answer', 'taken');
  if (p.groupId) {
    await takeGroupAnswer(p.orderId, p.groupId);
  } else if (p.optionId) {
    await chooseQuoteOption(p.orderId, p.optionId);
    await approveAll(p.orderId);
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
  await db.orders.update(p.orderId, { answerSeen: p.msgId });
}

/** «×» — not this message (it is not shown again; a newer one is read). */
export async function dismissCustomerAnswer(orderId: string, msgId: string, by?: 'ai'): Promise<void> {
  await db.orders.update(orderId, { answerSeen: msgId });
  // v1.48 (audit У1): the AI's reading turned down
  if (by === 'ai') aiTrust('answer', 'undone');
}
