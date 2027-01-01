import type { PartAsk } from './types';

/*
 * Who was already asked on a job (v1.09, the owner: «защиту от дублированной отправки одному и тому же поставщику… отправил
 * запрос и ещё раз хотел запрос на других поставщиков отправить, а я забыл, каким поставщикам отправил, чтобы им ещё раз не
 * отправить дублированно»). A job keeps every request it sent (`Order.asks`: to whom, which parts, when, the answers read);
 * what is prepared and still waits in «Проверить и отправить» on this device is asked too — it goes at a tap. A request the
 * server could not send (failed, dropped) was never asked. A supplier is the same whether by its card or by the WhatsApp
 * number its request went to (the same shop kept twice in the base writes to one chat).
 */

/** What the server's outbox says of a request it was handed (services/whatsapp.ts `OutboxFace.state`). */
export type AskOutState = 'queued' | 'sending' | 'sent' | 'failed' | 'dropped' | 'none' | 'held';

export interface AskedBefore {
  supplierId: string;
  /** Its WhatsApp numbers the requests went to (digits). */
  phones: string[];
  /** Every part asked about on this job (the lines' ids). */
  items: string[];
  /** Those of them whose request went (not one still waiting, or to go at its time). */
  went: string[];
  /** The last request's time (a request «later» — when it goes). */
  at: string;
  /** An answer read since. */
  answered: boolean;
  /** Prepared, still waiting in «Проверить и отправить» on this device. */
  waiting?: boolean;
  /** Handed to the server to go at its time («Отправить позже»), not gone yet. */
  later?: boolean;
}

const digits = (s: string | undefined) => (s ?? '').replace(/\D/g, '');

/**
 * Who was asked what on a job: its requests (through the server, a chat's link, by hand in the chat) and those waiting in
 * review (`waiting`); a request the outbox failed or dropped is left out. One entry a supplier, the newest request's time.
 */
export function askedOnJob(asks: PartAsk[], waiting: PartAsk[] = [], states: Record<string, AskOutState | undefined> = {}, now = Date.now()): AskedBefore[] {
  const by = new Map<string, AskedBefore>();
  const add = (a: PartAsk, wait: boolean) => {
    const st = a.key ? states[a.key] : undefined;
    if (st === 'failed' || st === 'dropped') return;
    const was = by.get(a.supplierId);
    const phone = digits(a.phone);
    const later = !wait && (st === 'queued' || st === 'held' || (st !== 'sent' && Date.parse(a.at) > now));
    const e: AskedBefore = was ?? { supplierId: a.supplierId, phones: [], items: [], went: [], at: a.at, answered: false };
    if (phone && !e.phones.includes(phone)) e.phones.push(phone);
    for (const id of a.items) if (!e.items.includes(id)) e.items.push(id);
    if (!wait && !later) e.went = [...new Set([...e.went, ...a.items])];
    if (a.at > e.at) e.at = a.at;
    e.answered ||= (a.replies ?? []).length > 0;
    if (wait) e.waiting = true;
    if (later) e.later = true;
    by.set(a.supplierId, e);
  };
  for (const a of asks) add(a, false);
  for (const a of waiting) add(a, true);
  return [...by.values()].sort((a, b) => b.at.localeCompare(a.at));
}

/** What a supplier was asked on the job — by its card, or by the number its message goes to (the same chat). */
export function askedFor(list: AskedBefore[], supplierId: string, phone?: string): AskedBefore | undefined {
  const d = digits(phone);
  const hits = list.filter((e) => e.supplierId === supplierId || (!!d && e.phones.includes(d)));
  if (hits.length <= 1) return hits[0];
  // Two cards of one shop asked: one entry of all they were asked.
  return hits.reduce((a, b) => ({
    ...a,
    phones: [...new Set([...a.phones, ...b.phones])],
    items: [...new Set([...a.items, ...b.items])],
    went: [...new Set([...a.went, ...b.went])],
    at: a.at > b.at ? a.at : b.at,
    answered: a.answered || b.answered,
    waiting: a.waiting || b.waiting || undefined,
    later: a.later || b.later || undefined,
  }));
}

/** The parts of these not asked of it yet — all of them when it was never asked. */
export function notAskedYet<T extends { id: string }>(before: AskedBefore | undefined, items: T[]): T[] {
  return before ? items.filter((i) => !before.items.includes(i.id)) : items;
}
