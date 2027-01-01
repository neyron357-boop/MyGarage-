import { db } from '../db/db';
import { nowIso } from '../domain/dates';
import { garageSigner } from '../domain/signature';
import { hasSaid, partSettled, stepFace, turnPlan, type AskTurns, type StepFace } from '../domain/askTurns';
import { lineName } from '../domain/items';
import { narrowRequest } from '../domain/requestEdit';
import type { Order, OrderItem, PartAsk, Vehicle } from '../domain/types';
import { kindOf } from '../domain/whatsapp';
import { aiTurn } from './ai';
import { partPhotos, partsRequestText, PHOTOS_LINE } from './messages';
import { getSettings } from './settings';
import { dropOutbox, outboxStatus, queueWa, type OutItem } from './waOutbox';
import { chatOfPhone, fetchChatMessages, keepOutbox, numberOnWa, onWaEvent, waCall, waReady, waStore, type OutboxFace } from './whatsapp';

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
  return Object.fromEntries(keys.map((k) => [k, stepFace(box[k] as StepFace | undefined)]));
}

async function updateStep(key: string, patch: { parts?: OutItem['parts']; after?: number; gate?: OutItem['gate'] | null; hold?: boolean }): Promise<void> {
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

/**
 * v1.10.2 — what a supplier of the queue wrote since its request, read by the AI when the rules left its parts open: the
 * steps that went whose supplier the server heard (a held step names it) or whose answer was read since the AI's last
 * reading. Its chat since the request goes to the AI (the garage's lines too — «G:», «S:»); the answer is kept on its
 * request (`PartAsk.heard`), once for its last message.
 */
async function understand(order: Order, q: AskTurns, faces: Record<string, StepFace | undefined>, items: Map<string, OrderItem>, asks: Map<string, PartAsk>): Promise<Map<string, Partial<PartAsk>>> {
  const out = new Map<string, Partial<PartAsk>>();
  const seen = new Set(q.seen);
  const has = hasSaid(q, asks);
  const heardFrom = q.steps.map((s) => faces[s.key]).filter((f) => f?.state === 'held' && f.heardFrom).map((f) => f!.heardFrom!);
  let car: string | undefined;
  for (const s of q.steps) {
    const f = faces[s.key];
    const ask = asks.get(s.ask);
    if (f?.state !== 'sent' || !ask) continue;
    // what it was asked that is still open, and it said nothing of by the rules
    const open = ask.items.filter((id) => !partSettled(items.get(id), seen, has) && !(items.get(id)?.offers ?? []).some((o) => !seen.has(o.id) && o.supplierId === s.supplierId));
    if (!open.length) continue;
    const named = heardFrom.some((w) => w === s.phone || w.split('@')[0] === s.phone || (!!f.chat && w === f.chat));
    const lastReply = (ask.replies ?? []).at(-1);
    const newer = !!lastReply && lastReply.id !== ask.heard?.through && (!ask.heard || lastReply.at > ask.heard.at);
    if (!named && !newer) continue;
    const chat = f.chat ?? chatOfPhone(s.phone)?.id ?? (await numberOnWa(s.phone).catch(() => ({ ok: false, chat: '' }))).chat;
    if (!chat) continue;
    const since = Date.parse(ask.at) - 60_000;
    const msgs = (await fetchChatMessages(chat, 40).catch(() => [])).filter((m) => m.t >= since).sort((a, b) => a.t - b.t);
    const last = msgs.filter((m) => !m.me).at(-1);
    if (!last || last.id === ask.heard?.through) continue;
    if (car === undefined) {
      const v = await db.vehicles.get(order.vehicleId);
      car = [v?.make, v?.model, v?.year].filter(Boolean).join(' ');
    }
    const talk = msgs.slice(-12).map((m) => `${m.me ? 'G' : 'S'}: ${(m.text || `[${kindOf(m.type)}]`).replace(/\s+/g, ' ').trim().slice(0, 300)}`);
    const states = await aiTurn(car, ask.items.map((id) => lineName((items.get(id)?.titleEn || items.get(id)?.titleRu || '').trim())), talk);
    if (!states) continue;
    out.set(ask.id, { heard: { through: last.id, at: new Date(last.t).toISOString(), parts: Object.fromEntries(ask.items.map((id, k) => [id, states[k]])) } });
  }
  return out;
}

/** One queue settled now: dropped, narrowed, moved in time — or left. */
async function settleOne(orderId: string, turn: string): Promise<void> {
  const order = await db.orders.get(orderId);
  const q = order?.askTurns?.find((x) => x.id === turn);
  if (!order || !q || q.done) return;
  const faces = await facesOf(q.steps.map((s) => s.key));
  const items = new Map((await db.items.bulkGet(q.parts)).filter((i): i is OrderItem => !!i).map((i) => [i.id, i]));
  const asks = new Map((order.asks ?? []).map((a) => [a.id, a]));
  // v1.10.2: what the suppliers wrote that the rules did not settle — read by the AI first, kept on their requests
  const heard = await understand(order, q, faces, items, asks);
  if (heard.size) {
    for (const [id, patch] of heard) asks.set(id, { ...asks.get(id)!, ...patch });
    await writeTurns(orderId, { asks: heard, turn, patch: {} });
  }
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
    const from = garageSigner(await getSettings());
    for (const st of plan.steps) {
      const step = q.steps.find((s) => s.key === st.key)!;
      // v1.113: the parts' photos go on with a narrowed step, of the parts it still asks
      const was = asks.get(step.ask);
      // v1.157: the manager's own words go on, the lines of the parts priced since taken out of them
      const own = was?.edited ? narrowRequest(was.text, was.items, new Set(st.parts)) : undefined;
      const left = own ? was!.items.filter((id) => st.parts.includes(id)) : st.parts;
      const parts = linesOf(left, items);
      const pics = was?.text.includes(PHOTOS_LINE) ? partPhotos(parts) : [];
      const text = own ?? partsRequestText(vehicle as Vehicle, parts, { photos: pics.length > 0, from });
      try {
        // going now — no gate: nothing to wait for (v1.10.3: the server asked WhatsApp first, seconds more)
        await updateStep(st.key, { parts: [{ text }, ...pics.map((media) => ({ media }))], after: st.after, gate: st.after ? st.gate : null });
      } catch {
        // sent meanwhile, or the server away: as it was
        continue;
      }
      changed.set(step.ask, { items: left, text, ...(was?.edited && !own ? { edited: undefined } : {}), at: new Date(st.after || Date.now()).toISOString() });
    }
  }
  await writeTurns(orderId, { dropAsks, asks: changed, turn, patch: plan.kind === 'done' ? { done: { at: nowIso(), why: 'priced' } } : {} });
}

let settling: Promise<void> | undefined;
let waiting: Promise<void> | undefined;
/**
 * Every running queue (or one job's) settled — after the answers were read. Never two at once on a device: asked while one
 * runs, it waits for the next run of all of them (v1.10.2: the caller's job was not in the run under way — «Следующему»
 * moved nothing until the next answer).
 */
export function settleTurns(orderId?: string): Promise<void> {
  if (waiting) return waiting;
  if (settling) {
    waiting = settling.catch(() => undefined).then(() => {
      waiting = undefined;
      return settleTurns();
    });
    return waiting;
  }
  settling = (async () => {
    if (!waReady() || !waStore().status?.turns) return;
    const orders = orderId ? [await db.orders.get(orderId)].filter((o): o is Order => !!o) : (await db.orders.where('stage').noneOf(['closed', 'cancelled']).toArray()).filter((o) => activeTurns(o).length);
    for (const o of orders) for (const q of activeTurns(o)) await settleOne(o.id, q.id).catch(() => undefined);
  })().finally(() => {
    settling = undefined;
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
  // v1.10.3: the manager's word — at once, nothing to wait for or ask WhatsApp about
  void before;
  await updateStep(next.key, { after: 0, gate: null });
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
  const items = new Map((await db.items.bulkGet(q.parts)).filter((i): i is OrderItem => !!i).map((i) => [i.id, i]));
  for (const [k, s] of pending.entries()) {
    const a = asks.get(s.ask);
    // (v1.113: the text says the photos are attached — they go on with it)
    if (a?.text.includes(PHOTOS_LINE)) kept[k].parts.push(...partPhotos(linesOf(a.items, items)).map((media) => ({ media })));
  }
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
