import { db } from '../db/db';
import type { Task, TaskKind } from '../domain/today';
import type { Customer, Lang } from '../domain/types';
import { waDigits } from '../domain/whatsapp';
import { carName, customerOf, vehicleOf, type Day } from './day';
import { logMessage, simpleMessage, type SimpleTemplate } from './messages';
import { markServiceTold } from './regularService';
import { customerMessage, markBookingReminded, markDeclinedOffered, markFollowedUp, markMulkiyaReminded, markStatementSent } from './today';
import { forgetAsks, waAsks } from './waConfirm';
import { queueWa, type OutItem } from './waOutbox';
import { snooze } from '../ui/todaySnooze';

/*
 * The morning's customer messages in one go (audit 27/11: «клиентам пишется по одному через SendDialog»): «Сегодня» →
 * «Написать всем · N» — every customer's thing of the day (how is the car, time for a service, declined last time,
 * tomorrow's booking) as its ready message, all of them in «Проверить и отправить» together: seen, words put right, one
 * taken off — nothing goes by itself (v0.84.4). What really went leaves «Сегодня» and is in the customer's messages
 * (`keepSentToday` in `sendAsked`); what was taken off stays.
 */

/** What a customer's message is about — kept on its item, never sent to the server. */
export interface TodaySend {
  kind: TaskKind;
  orderId?: string;
  vehicleId: string;
  customerId: string;
  template: string;
  lang: Lang;
  /** The Mulkiya's expiry it is about. */
  expires?: string;
  /** v1.16: the cars a service message is about (a company's, several). */
  vehicleIds?: string[];
  /** v1.124: what was said — the booking's time, each car's services: moved, or come due after it went, it is not told. */
  bookedFor?: string;
  said?: Record<string, string[]>;
  /** v1.82: a debt's reminder — the day's things it is about, put off till the morning once it went (the debt itself stays). */
  later?: string[];
}

export interface TodayMessage {
  task: Task;
  phone: string;
  text: string;
  template: string;
  lang: Lang;
  /** Whom it is to, as the review shows it. */
  title: string;
  /** The booking's time in it. */
  bookedFor?: string;
}

/** A customer's message of the day, its words ready (how is the car, a service due, what was declined, tomorrow's booking). */
export function customerWords(day: Day, task: Task): { customer: Customer; text: string; template: SimpleTemplate; lang: Lang } | undefined {
  const customer = customerOf(day, task);
  const vehicle = vehicleOf(day, task);
  const was = day.past.past.find((p) => p.order.id === task.orderId);
  const order = day.byOrder.get(task.orderId ?? '')?.order ?? was?.order;
  if (!customer || !vehicle || !order) return undefined;
  const lang = customer.docLanguage;
  const msg = customerMessage(task, lang, day.settings.googleMapsUrl, was?.items ?? [], day.byOrder.get(task.orderId ?? '')?.order.bookedFor);
  return { customer, text: simpleMessage(msg.tpl, { customer, vehicle, order: order as never, garageName: day.settings.name ?? '' }, lang, msg.vars), template: msg.tpl, lang };
}
/** …to their WhatsApp number (none — nothing). */
export function todayMessageOf(day: Day, task: Task): TodayMessage | undefined {
  const ready = customerWords(day, task);
  const phone = ready?.customer.whatsapp || ready?.customer.phone;
  if (!ready || !phone) return undefined;
  const bookedFor = task.kind === 'bookedTomorrow' ? day.byOrder.get(task.orderId ?? '')?.order.bookedFor : undefined;
  return { task, phone, text: ready.text, template: ready.template, lang: ready.lang, ...(bookedFor ? { bookedFor } : {}), title: [ready.customer.name || ready.customer.companyName, carName(vehicleOf(day, task))].filter(Boolean).join(' · ') };
}

type DoneTask = Pick<Task, 'kind' | 'orderId' | 'vehicleId' | 'expires' | 'customerId' | 'vehicleIds'> & Pick<TodaySend, 'bookedFor' | 'said'>;
/**
 * Sent, or not needed: the customer's thing leaves «Сегодня». (Its mark on the job, the car is heard — services/waAuto.ts `remindsHeard`: one
 * the app was about to send itself is off the queue, from whichever device.)
 */
export function markCustomerDone(task: DoneTask): Promise<void> {
  // v1.16: the cars' regular services due now — told, not said again until done again
  if (task.kind === 'service') return markServiceTold(task.customerId || undefined, task.vehicleIds ?? (task.vehicleId ? [task.vehicleId] : undefined), task.said);
  if (task.kind === 'mulkiya') return markMulkiyaReminded(task.vehicleId, task.expires);
  // v1.58: Monday's statement of a company — not again this week
  if (task.kind === 'statement') return markStatementSent(task.customerId);
  if (!task.orderId) return Promise.resolve();
  if (task.kind === 'declined') return markDeclinedOffered(task.orderId);
  if (task.kind === 'bookedTomorrow') return markBookingReminded(task.orderId, task.bookedFor);
  return markFollowedUp(task.orderId);
}

const saidOf = (dues: NonNullable<Task['dues']>): Record<string, string[]> => {
  const out: Record<string, string[]> = {};
  for (const d of dues) (out[d.vehicleId] ??= []).push(d.key);
  return out;
};
/** The messages as items for «Проверить и отправить» — one a day for each thing (the key: the thing and the day). */
export function todayItems(list: TodayMessage[], day: string): OutItem[] {
  return list
    .filter((m) => waDigits(m.phone) && m.text.trim())
    .map((m) => ({
      // (v1.124: a booking — with its time: moved after it was said, the new time is another message, not «sent already»)
      key: `today:${m.task.key}:${day}${m.bookedFor ? `:${m.bookedFor.slice(0, 16).replace(/[^0-9T]/g, '')}` : ''}`,
      phone: waDigits(m.phone),
      title: m.title,
      parts: [{ text: m.text }],
      today: { kind: m.task.kind, orderId: m.task.orderId, vehicleId: m.task.vehicleId, customerId: m.task.customerId, template: m.template, lang: m.lang, ...(m.task.expires ? { expires: m.task.expires } : {}), ...(m.task.vehicleIds ? { vehicleIds: m.task.vehicleIds } : {}), ...(m.bookedFor ? { bookedFor: m.bookedFor } : {}), ...(m.task.kind === 'service' && m.task.dues ? { said: saidOf(m.task.dues) } : {}) },
    }));
}

/** All of them to «Проверить и отправить» (it opens by itself). */
export async function writeAllToday(list: TodayMessage[], day: string): Promise<number> {
  const items = todayItems(list, day);
  await queueWa(items);
  return items.length;
}

/** What really went: the thing leaves «Сегодня», the message is in the customer's messages (its words as sent). */
export async function keepSentToday(items: OutItem[]): Promise<void> {
  for (const it of items) {
    if (!it.today) continue;
    if (it.today.later?.length) snooze(it.today.later, 'tomorrow');
    const { today } = it;
    await markCustomerDone(today);
    const text = it.parts.map((p) => p.text ?? p.caption ?? '').filter(Boolean).join('\n');
    if (it.self) {
      // (v1.124: gone by itself — a card of the same made by hand is not to be sent after it; told by another device already — once)
      forgetAsks(waAsks().filter(({ item: { today: x } }) => x?.kind === today.kind && x.customerId === today.customerId && x.orderId === today.orderId && x.vehicleId === today.vehicleId).map((a) => a.id));
      const lately = new Date(Date.now() - 3 * 86_400_000).toISOString();
      if ((await db.messages.where('customerId').equals(today.customerId).toArray()).some((m) => m.template === today.template && m.orderId === today.orderId && m.createdAt > lately && m.text === text)) continue;
    }
    await logMessage({ orderId: it.today.orderId, customerId: it.today.customerId, channel: 'whatsapp', template: it.today.template, language: it.today.lang, text });
  }
}
