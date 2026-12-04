import { db } from '../db/db';
import { dubaiDate, dubaiTime, formatDate } from '../domain/dates';
import { isAwaitingClient, itemTitle } from '../domain/items';
import { liveLines } from '../domain/flow';
import { formatPlate } from '../domain/plates';
import type { Order } from '../domain/types';
import { kindOf, type WaMessage } from '../domain/whatsapp';
import { aiDraftReply, aiVoiceText } from './ai';
import { aiTrust } from './aiTrust';
import { clientOfChat } from './clientNotes';
import { phaseOf } from './flow';
import { loadOrderBundle } from './orders';
import { fetchChatMessages } from './whatsapp';
import { quiet } from './workNotes';

/*
 * «Черновик ответа» (v1.49, AI audit Н11): a customer waits for the garage's answer — the garage's AI drafts one into the chat's
 * field, from what the garage knows of their car now (the job's step, its lines and what is done, the time promised, the booking —
 * never money: a draft that names an amount is dropped) and the chat's last words; in the customer's language. The manager reads
 * it, changes it and sends it himself — nothing goes by itself.
 */

/** A job's step, in words the AI turns into the customer's language. */
const STEP: Record<string, string> = {
  booked: 'booked, the car has not come yet',
  look: 'the car is being checked (diagnosis)',
  price: 'the price is being prepared',
  wait: "waiting for the customer's answer to the estimate",
  work: 'the work is in progress',
  pay: 'the work is done, the car is ready to collect after payment',
  out: 'the car has been handed over',
  debt: 'the car has been handed over',
};

/** What the garage knows of the customer's cars now — the open jobs (the newest two), else the last one: no money. */
async function factsOf(customerId: string): Promise<string[]> {
  const orders = (await db.orders.where('customerId').equals(customerId).toArray()).sort((a, b) => (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt));
  const open = orders.filter((o) => !['closed', 'cancelled'].includes(o.stage) && !o.archivedAt).slice(0, 2);
  const facts: string[] = [`Today: ${dubaiDate()} (Dubai), now ${dubaiTime(new Date().toISOString())}`];
  for (const o of open.length ? open : orders.slice(0, 1)) facts.push(...(await jobFacts(o, !open.length)));
  return facts;
}

async function jobFacts(o: Order, past: boolean): Promise<string[]> {
  const b = await loadOrderBundle(o.id);
  if (!b) return [];
  const car = [b.vehicle?.make, b.vehicle?.model, b.vehicle?.year].filter(Boolean).join(' ');
  const plate = b.vehicle?.plate ? formatPlate(b.vehicle.plate) : '';
  const lines = liveLines(b.items).filter((i) => i.kind !== 'discount');
  const state = (i: (typeof lines)[number]) => (i.done ? 'done' : isAwaitingClient(i) ? 'waiting for the customer’s answer' : i.approvalState === 'approved' ? (i.procurementStatus === 'ordered' || i.procurementStatus === 'in_transit' ? 'agreed, the part is ordered' : 'agreed') : 'being priced');
  const out = [`Job №${o.number}: ${[car, plate].filter(Boolean).join(', ')}${past ? ` — closed ${formatDate(dubaiDate(o.closedAt ?? o.updatedAt ?? o.createdAt))}` : ''}`, `Step: ${STEP[phaseOf(b)] ?? phaseOf(b)}`];
  if (o.complaint?.trim()) out.push(`The customer's complaint: ${o.complaint.trim().slice(0, 160)}`);
  if (lines.length) out.push(`Its lines: ${lines.slice(0, 12).map((i) => `${itemTitle(i, 'en')} (${state(i)})`).join('; ')}`);
  if (o.promisedReadyAt) out.push(`Promised ready: ${formatDate(dubaiDate(o.promisedReadyAt))} ${dubaiTime(o.promisedReadyAt)}`);
  if (o.bookedFor) out.push(`Booked to come: ${formatDate(dubaiDate(o.bookedFor))} ${dubaiTime(o.bookedFor)}`);
  return out;
}

/** A message as the draft's talk: «C: …» the customer, «G: …» the garage (a voice message — its words, the newest one only). */
async function talkOf(msgs: WaMessage[]): Promise<string[]> {
  const lastVoice = [...msgs].reverse().find((m) => !m.me && kindOf(m.type) === 'voice');
  const voice = lastVoice && (lastVoice.file?.sec ?? 0) <= 120 ? ((await aiVoiceText(lastVoice.id).catch(() => undefined))?.text ?? '') : '';
  return msgs.map((m) => {
    const kind = kindOf(m.type);
    const words = kind === 'voice' ? (m === lastVoice && voice ? `(voice) ${voice}` : '(voice)') : kind === 'text' ? (m.text ?? '') : `[${kind}]${m.text ? ` ${m.text}` : ''}`;
    return `${m.me ? 'G' : 'C'}: ${words.replace(/\s+/g, ' ').trim().slice(0, 300)}`;
  });
}

/** A reply drafted for the customer whose chat it is: the words — or nothing (not a customer, the AI away, an amount in it). */
export async function draftReply(chatId: string): Promise<string | undefined> {
  const customer = await clientOfChat(chatId);
  if (!customer) return undefined;
  const msgs = (await fetchChatMessages(chatId, 30, { lite: true }).catch(() => [] as WaMessage[])).filter((m) => !quiet(m) && !m.pending && !m.failed).sort((a, b) => a.t - b.t).slice(-10);
  if (!msgs.some((m) => !m.me)) return undefined;
  const [facts, talk] = await Promise.all([factsOf(customer.id), talkOf(msgs)]);
  const name = ((customer.type === 'company' && customer.companyName) || customer.name || '').trim();
  const text = await aiDraftReply(facts, talk, name, `draft:${chatId}`);
  if (text) aiTrust('draft', 'taken');
  return text;
}

/** The draft sent as it was, changed before it went, or cleared: counted (services/aiTrust.ts). */
export function draftOutcome(draft: string, sent: string | undefined): void {
  if (sent === undefined) aiTrust('draft', 'undone');
  else if (sent.trim() !== draft.trim()) aiTrust('draft', 'edited');
}
