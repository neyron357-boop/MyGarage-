import { db } from '../db/db';
import { nowIso } from '../domain/dates';
import { turnPlan, type AskTurns, type StepFace } from '../domain/askTurns';
import type { Order, OrderItem, PartAsk, Vehicle } from '../domain/types';
import { partsRequestText } from './messages';
import { dropOutbox, outboxStatus, queueWa, type OutItem } from './waOutbox';
import { keepOutbox, onWaEvent, waCall, waReady, waStore, type OutboxFace } from './whatsapp';

/*
 * Suppliers asked in turn (v1.10; the rules — domain/askTurns.ts): the steps wait on the garage's server with their time and
 * a gate; any open device reads the suppliers' answers (services/waAsk.ts) and then settles each job's queue — every part
 * priced: the steps not gone are dropped (those suppliers are never asked); else the next ones are changed to ask only for
 * what is still missing, at their time («not available» to all of it — now). Nothing here sends by itself what the
 * manager did not send: his tap «По очереди» made every step; this only drops them or narrows them, and moves them in time.
 */

export const activeTurns = (o: Pick<Order, 'askTurns'>): AskTurns[] => (o.askTurns ?? []).filter((q) => !q.done);

/** What the server says of these steps now (read once, kept in the WhatsApp store). */
async function facesOf(keys: string[]): Promise<Record<string, StepFace | undefined>> {
  if (keys.length && waReady()) await outboxStatus(keys).catch(() => undefined);
  const box = waStore().outbox;
  return Object.fromEntries(keys.map((k) => [k, box[k] as StepFace | undefined]));
}

async function updateStep(key: string, patch: { parts?: OutItem['parts']; after?: number; gate?: OutItem['gate']; hold?: boolean }): Promise<void> {
  const r = await waCall<{ item: OutboxFace }>('outbox-update', { method: 'POST', body: { key, patch } });
  keepOutbox([r.item]);
}

async function dropStep(key: string): Promise<void> {
  await dropOutbox(key).catch(() => undefined);
}

const linesOf = (ids: string[], items: Map<string, OrderItem>) => ids.map((id) => items.get(id)).filter((i): i is OrderItem => !!i);

/** The job's asks and queues written over what is there now (an answer may have been read meanwhile). */
async function writeTurns(orderId: string, x: { dropAsks?: Set<string>; asks?: Map<string, Partial<PartAsk>>; turn: string; patch: Partial<AskTurns> }) {
  await db.transaction('rw', db.orders, async () => {
    const o = await db.orders.get(orderId);
    if (!o) return;
    const asks = (o.asks ?? []).filter((a) => !x.dropAsks?.has(a.id)).map((a) => (x.asks?.has(a.id) ? { ...a, ...x.asks.get(a.id) } : a));
    const askTurns = (o.askTurns ?? []).map((q) => (q.id === x.turn ? { ...q, ...x.patch } : q));
    await db.orders.update(orderId, { asks, askTurns });
  });
}

/** One queue settled now: dropped, narrowed, moved in time — or left. */
async function settleOne(orderId: string, turn: string): Promise<void> {
  const order = await db.orders.get(orderId);
  const q = order?.askTurns?.find((x) => x.id === turn);
  if (!order || !q || q.done) return;
  const faces = await facesOf(q.steps.map((s) => s.key));
  const items = new Map((await db.items.bulkGet(q.parts)).filter((i): i is OrderItem => !!i).map((i) => [i.id, i]));
  const asks = new Map((order.asks ?? []).map((a) => [a.id, a]));
  const plan = turnPlan(q, { items, faces, asks, now: Date.now() });
  if (plan.kind === 'wait') return;
  // v1.10.1: a late price — the steps held until the manager says «Продолжить»
  if (plan.kind === 'pause') {
    for (const key of plan.hold) await updateStep(key, { hold: true }).catch(() => undefined);
    return;
  }
  for (const key of plan.drop) await dropStep(key);
  const dropAsks = new Set(q.steps.filter((s) => plan.drop.includes(s.key)).map((s) => s.ask));
  const changed = new Map<string, Partial<PartAsk>>();
  if (plan.kind === 'move') {
    const vehicle = await db.vehicles.get(order.vehicleId);
    for (const st of plan.steps) {
      const step = q.steps.find((s) => s.key === st.key)!;
      const text = partsRequestText(vehicle as Vehicle, linesOf(st.parts, items));
      try {
        await updateStep(st.key, { parts: [{ text }], after: st.after, gate: st.gate });
      } catch {
        // sent meanwhile, or the server away: as it was
        continue;
      }
      changed.set(step.ask, { items: st.parts, text, at: new Date(st.after || Date.now()).toISOString() });
    }
  }
  await writeTurns(orderId, { dropAsks, asks: changed, turn, patch: plan.kind === 'done' ? { done: { at: nowIso(), why: 'priced' } } : {} });
}

let settling: Promise<void> | undefined;
let again = false;
/** Every running queue (or one job's) settled — after the answers were read. Never two at once on a device. */
export function settleTurns(orderId?: string): Promise<void> {
  if (settling) {
    again = true;
    return settling;
  }
  settling = (async () => {
    if (!waReady() || !waStore().status?.turns) return;
    const orders = orderId ? [await db.orders.get(orderId)].filter((o): o is Order => !!o) : (await db.orders.where('stage').noneOf(['closed', 'cancelled']).toArray()).filter((o) => activeTurns(o).length);
    for (const o of orders) for (const q of activeTurns(o)) await settleOne(o.id, q.id).catch(() => undefined);
  })().finally(() => {
    settling = undefined;
    if (again) {
      again = false;
      void settleTurns();
    }
  });
  return settling;
}

/**
 * «Продолжить» after a late price (v1.10.1): the late prices seen — the queue goes on by its rules (the current one's time,
 * what is still missing).
 */
export async function turnGo(orderId: string, turn: string): Promise<void> {
  await writeTurns(orderId, { turn, patch: { go: nowIso() } });
  await settleTurns(orderId);
}

/** «Следующему сейчас»: the next one asked at once (for what is still missing). */
export async function turnNext(orderId: string, turn: string): Promise<void> {
  const order = await db.orders.get(orderId);
  const q = order?.askTurns?.find((x) => x.id === turn);
  if (!order || !q) return;
  const faces = await facesOf(q.steps.map((s) => s.key));
  const next = q.steps.find((s) => faces[s.key]?.state === 'queued' || faces[s.key]?.state === 'held');
  if (!next) return;
  const k = q.steps.indexOf(next);
  const before = q.steps.slice(0, k);
  await updateStep(next.key, { after: 0, gate: { keys: before.map((b) => b.key), phones: before.map((b) => b.phone), since: Date.now() } });
  await writeTurns(orderId, { asks: new Map([[next.ask, { at: nowIso() }]]), turn, patch: {} });
  // the ones after it — their time from now
  await settleTurns(orderId);
}

/**
 * «Стоп»: the steps not gone yet dropped (those suppliers are not asked) — with what undoes it (the same steps put back,
 * at the same times).
 */
export async function stopTurns(orderId: string, turn: string): Promise<() => Promise<void>> {
  const order = await db.orders.get(orderId);
  const q = order?.askTurns?.find((x) => x.id === turn);
  if (!order || !q) return async () => undefined;
  const faces = await facesOf(q.steps.map((s) => s.key));
  const pending = q.steps.filter((s) => faces[s.key]?.state === 'queued' || faces[s.key]?.state === 'held');
  const asks = new Map((order.asks ?? []).map((a) => [a.id, a]));
  const kept: OutItem[] = pending.map((s, k) => {
    const a = asks.get(s.ask);
    const before = q.steps.slice(0, q.steps.indexOf(s));
    return { key: s.key, phone: s.phone, parts: [{ text: a?.text ?? '' }], title: `#${order.number}`, gap: 8, ...(faces[s.key]?.after ? { after: faces[s.key]!.after } : {}), gate: { keys: before.map((b) => b.key), phones: before.map((b) => b.phone), since: Date.now() + k } };
  });
  const keptAsks = pending.map((s) => asks.get(s.ask)).filter((a): a is PartAsk => !!a);
  for (const s of pending) await dropStep(s.key);
  await writeTurns(orderId, { dropAsks: new Set(pending.map((s) => s.ask)), turn, patch: { done: { at: nowIso(), why: 'stopped' } } });
  return async () => {
    await queueWa(kept.filter((x) => x.parts[0].text), { confirmed: true });
    await db.transaction('rw', db.orders, async () => {
      const o = await db.orders.get(orderId);
      if (!o) return;
      const have = new Set((o.asks ?? []).map((a) => a.id));
      await db.orders.update(orderId, { asks: [...(o.asks ?? []), ...keptAsks.filter((a) => !have.has(a.id))], askTurns: (o.askTurns ?? []).map((x) => (x.id === turn ? { ...x, done: undefined } : x)) });
    });
  };
}

let started = false;
/** Once, at the app's start: a held step settled at once; every running queue now and then. */
export function startAskTurns() {
  if (started || typeof window === 'undefined') return;
  started = true;
  onWaEvent((ev) => {
    if (ev.t === 'outbox' && ev.item?.state === 'held' && ev.item.key.startsWith('ask:')) {
      // the answer first (it may say «not available»), then the queue
      void import('./waAsk').then(({ readReplies }) => readReplies()).then(() => settleTurns(ev.item.key.split(':')[1])).catch(() => undefined);
    }
    if (ev.t === 'state' && ev.state.phase === 'ready') setTimeout(() => void settleTurns().catch(() => undefined), 8000);
  });
  setInterval(() => document.visibilityState === 'visible' && void settleTurns().catch(() => undefined), 3 * 60_000);
}
