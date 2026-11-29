import type { OrderItem, PartAsk } from './types';

/*
 * Suppliers asked in turn (v1.10, the owner: «сохранение хорошего отношения с поставщиками… много запросов, но у них не
 * беру… чтобы отправка не сразу была, а по очередности… первому поставщику отправил заявку, приложение ждёт где-то 20 минут,
 * если поставщик не отвечает, следующему отправляют… если нет в наличии, то запрос уходит следующему»).
 *
 * The manager picks the suppliers in the order he wants them asked and taps once. The first is asked now; each next one is
 * asked only for what is still missing, and only when the one before it was given its time: it said «not available» to
 * all of that (at once), it said something else — «checking», a question, prices for some (its time again from its last
 * word), it said nothing (its time from its request). Every part priced — the rest are never asked. Nobody bothered at
 * night: a time outside the shops' hours moves to the morning.
 *
 * The steps wait on the garage's server with their time and a gate (server/src/waOutbox.mjs): one of the suppliers before a
 * step wrote — the server holds it, and this decides (`turnPlan`); nobody wrote — it goes at its time with nobody's help.
 *
 * A price late (v1.10.1, the owner: «если после 20 минут очередь перешла к другому поставщику, и тот предыдущий ответил, дал
 * цену — очередь останавливается, пока не обработаю; если нет в наличии — очерёдность продолжается»): a supplier whose turn
 * passed (the one after it already asked) gives a price — the queue stops (`pause`: its steps held on the server) until the
 * manager says «Продолжить» (`AskTurns.go`) or every part has its price; «not available» late changes nothing — and the word
 * of a supplier whose turn passed does not move the current one's time.
 */

/** A queue of a job (`Order.askTurns`). */
export interface AskTurns {
  /** The send's batch (its steps' keys and asks carry it). */
  id: string;
  at: string;
  /** How long a supplier is given, minutes. */
  min: number;
  /** The parts asked about (the lines' ids). */
  parts: string[];
  /** The suppliers in their order: the request kept on the job (`PartAsk.id`), the outbox's key, the number. */
  steps: { supplierId: string; ask: string; key: string; phone: string }[];
  /** The offers the parts had when it began — an answer is a new one. */
  seen: string[];
  /** Over: every part priced, or stopped by the manager. */
  done?: { at: string; why: 'priced' | 'stopped' };
  /** v1.10.1: «Продолжить» after a late price — the late prices said before this are seen. */
  go?: string;
}

/** The shops' hours in Dubai (minutes of the day): nobody is asked before or after. */
export const SHOP_HOURS = { from: 8 * 60 + 30, to: 21 * 60 };
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const DUBAI = 4 * 60 * MIN;
const minuteOf = (ms: number) => Math.floor((((ms + DUBAI) % DAY) + DAY) % DAY / MIN);
const dayStart = (ms: number) => Math.floor((ms + DUBAI) / DAY) * DAY - DUBAI;

/** The shops open now. */
export const shopOpen = (ms: number) => minuteOf(ms) >= SHOP_HOURS.from && minuteOf(ms) < SHOP_HOURS.to;

/** Now, if the shops are open; else when they open next. */
export function openAt(ms: number): number {
  if (shopOpen(ms)) return ms;
  const opens = dayStart(ms) + SHOP_HOURS.from * MIN;
  return minuteOf(ms) < SHOP_HOURS.from ? opens : opens + DAY;
}

/** When the next one may be asked: `min` after `from`; past the shops' hours — `min` after they open again. */
export function turnAt(from: number, min: number): number {
  const t = from + min * MIN;
  return shopOpen(t) ? t : openAt(t) + min * MIN;
}

/** A part needs nothing more: priced by someone since the queue began (an offer with a price), bought, or not wanted. */
export function partSettled(i: OrderItem | undefined, seen: Set<string>): boolean {
  if (!i || i.approvalState === 'declined' || i.customerSupplied) return true;
  if (i.procurementStatus && i.procurementStatus !== 'needed') return true;
  return (i.offers ?? []).some((o) => !seen.has(o.id) && !o.na && (o.costFils ?? 0) > 0);
}

/** What the server's outbox says of a step (services/whatsapp.ts `OutboxFace`). */
export interface StepFace {
  state: 'queued' | 'sending' | 'sent' | 'failed' | 'dropped' | 'none' | 'held';
  at?: number;
  after?: number;
  heard?: number;
  /** v1.10.1: who the server heard (a number's digits, or a chat) — the step held for. */
  heardFrom?: string;
  /** The chat a sent step went to (as WhatsApp named it). */
  chat?: string;
}

/**
 * v1.10.1: a price from a supplier whose turn had passed — said after the one after it was asked (and after «Продолжить»): the
 * queue waits for the manager. None — `undefined`.
 */
export function latePrice(q: AskTurns, x: { faces: Record<string, StepFace | undefined>; asks: Map<string, PartAsk> }): { supplierId: string; at: string } | undefined {
  const go = q.go ? Date.parse(q.go) : 0;
  let found: { supplierId: string; at: string } | undefined;
  for (const [k, step] of q.steps.entries()) {
    const after = q.steps[k + 1];
    const f = after ? x.faces[after.key] : undefined;
    if (!after || f?.state !== 'sent' || !f.at) continue;
    for (const r of x.asks.get(step.ask)?.replies ?? []) {
      const t = Date.parse(r.at);
      if (r.lines > 0 && t >= f.at - 30_000 && t > go && (!found || r.at > found.at)) found = { supplierId: step.supplierId, at: r.at };
    }
  }
  return found;
}

export type TurnPlan =
  | { kind: 'wait' }
  | { kind: 'done'; why: 'priced'; drop: string[] }
  | { kind: 'pause'; hold: string[] }
  | { kind: 'move'; steps: { key: string; parts: string[]; after: number; gate: { keys: string[]; phones: string[]; since: number } }[]; drop: string[] };

/**
 * What to do with a queue now: everything priced — over (the steps not gone are dropped); else the next steps — for the
 * parts still missing (only those each was to be asked about), at their time. `wait` — nothing to change.
 */
export function turnPlan(q: AskTurns, x: { items: Map<string, OrderItem>; faces: Record<string, StepFace | undefined>; asks: Map<string, PartAsk>; now: number }): TurnPlan {
  if (q.done) return { kind: 'wait' };
  const seen = new Set(q.seen);
  const missing = q.parts.filter((id) => !partSettled(x.items.get(id), seen));
  const state = (key: string) => x.faces[key]?.state ?? 'none';
  const pending = q.steps.filter((s) => state(s.key) === 'queued' || state(s.key) === 'held');
  if (!missing.length) return { kind: 'done', why: 'priced', drop: pending.map((s) => s.key) };
  if (!pending.length) return { kind: 'wait' };
  // a step the server does not know (still on this device, the network away): nothing decided over it
  if (q.steps.some((s) => state(s.key) === 'none' || state(s.key) === 'sending')) return { kind: 'wait' };
  // v1.10.1: a price came late from one whose turn had passed — nobody else asked until the manager decides
  if (latePrice(q, x)) return { kind: 'pause', hold: pending.filter((s) => state(s.key) !== 'held').map((s) => s.key) };
  const at = q.steps.indexOf(pending[0]);
  const last = q.steps[at - 1];
  if (!last) return { kind: 'wait' };
  const lastFace = x.faces[last.key];
  const lastAsk = x.asks.get(last.ask);
  const sentAt = lastFace?.at ?? (lastAsk ? Date.parse(lastAsk.at) : x.now);
  // What the last one said of the parts still missing: «not available» to all of them — the next one now.
  const said = (id: string) => (x.items.get(id)?.offers ?? []).some((o) => !seen.has(o.id) && o.supplierId === last.supplierId);
  const asked = new Set(lastAsk?.items ?? missing);
  const itsOwn = missing.filter((id) => asked.has(id));
  const allNo = lastFace?.state === 'failed' || lastFace?.state === 'dropped' || (itsOwn.length > 0 && itsOwn.every(said)) || !itsOwn.length;
  // Its last word (read, or heard by the server): its time again from then. One whose turn passed — not its time.
  const replies = (lastAsk?.replies ?? []).map((r) => Date.parse(r.at)).filter((t) => t >= sentAt - MIN);
  const itsChat = (who?: string) => !!who && (who === last.phone || who.split('@')[0] === last.phone || (!!lastFace?.chat && who === lastFace.chat));
  const heard = Math.max(0, ...pending.map((s) => (itsChat(x.faces[s.key]?.heardFrom) ? (x.faces[s.key]?.heard ?? 0) : 0)));
  const talk = Math.max(0, ...replies, heard);
  const goAt = allNo ? openAt(x.now) : turnAt(talk > sentAt ? talk : sentAt, q.min);
  const steps: Extract<TurnPlan, { kind: 'move' }>['steps'] = [];
  const drop: string[] = [];
  let prev = goAt;
  let first = true;
  for (const s of pending) {
    const own = new Set(x.asks.get(s.ask)?.items ?? q.parts);
    const parts = missing.filter((id) => own.has(id));
    if (!parts.length) {
      drop.push(s.key);
      continue;
    }
    const when = first ? goAt : turnAt(prev, q.min);
    first = false;
    prev = when;
    const before = q.steps.slice(0, q.steps.indexOf(s));
    steps.push({ key: s.key, parts, after: when <= x.now ? 0 : when, gate: { keys: before.map((b) => b.key), phones: before.map((b) => b.phone), since: x.now } });
  }
  // Nothing to change: the same parts, about the same time, nobody held.
  const same = steps.every((st) => {
    const f = x.faces[st.key];
    const was = x.asks.get(q.steps.find((s) => s.key === st.key)!.ask);
    return f?.state === 'queued' && Math.abs((f.after ?? 0) - st.after) < 90_000 && st.after !== 0 && was && was.items.length === st.parts.length;
  });
  if (same && !drop.length) return { kind: 'wait' };
  return { kind: 'move', steps, drop };
}

/**
 * Where a queue stands, for the job's row: the step asked last, the next one and when, how many parts are still missing;
 * v1.10.1 — stopped for a late price (whose).
 */
export function turnView(q: AskTurns, x: { items: Map<string, OrderItem>; faces: Record<string, StepFace | undefined>; asks: Map<string, PartAsk> }) {
  const seen = new Set(q.seen);
  const missing = q.parts.filter((id) => !partSettled(x.items.get(id), seen)).length;
  const state = (key: string) => x.faces[key]?.state ?? 'none';
  const went = q.steps.filter((s) => state(s.key) === 'sent');
  const next = q.steps.find((s) => state(s.key) === 'queued' || state(s.key) === 'held');
  return {
    asked: went.length,
    of: q.steps.length,
    last: went.at(-1),
    next,
    nextAt: next ? x.faces[next.key]?.after : undefined,
    held: !!next && state(next.key) === 'held',
    missing,
    left: q.steps.filter((s) => state(s.key) === 'queued' || state(s.key) === 'held').length,
    late: next && missing ? latePrice(q, x) : undefined,
  };
}
