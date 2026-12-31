import { db, uid } from '../db/db';
import { mechanicsOf } from '../domain/crew';
import { stopsOfLine, type LineStop } from '../domain/parts/line';
import type { EvidenceKind, PartEvent, PartState, PartStatus } from '../domain/parts/types';
import type { PartHint, PartStats } from '../domain/parts/history';
import { isAside } from '../domain/flow';
import { nameCount } from '../domain/sides';
import type { Employee, MediaOwner, Order, OrderItem, Vehicle } from '../domain/types';
import { waDigits } from '../domain/whatsapp';
import { AppError } from './errors';
import { addItem, updateItem } from './estimate';
import { reviseLine, takeBack } from './flow';
import { addMedia } from './media';
import { callJson, SyncError } from './sync/api';
import { syncConfig } from './sync/config';
import { syncRecords } from './sync/engine';
import { queueWa } from './waOutbox';
import { waReady } from './whatsapp';

/*
 * The parts' confirmations (v1.133, mechanic parts confirmation): the mechanic says which part it is before it is bought. The garage's
 * server keeps what was said (server/src/parts.mjs: a journal nobody changes); here — its copy (`partChecks`, by sync) and the questions
 * and commands to it. A command carries its number: sent again after a lost answer, it is done once. No server of this version — nothing
 * of it is shown and no order is held.
 */

export interface PartLink {
  id: string;
  to: string;
  at: string;
  by: string;
  until: string;
  off: boolean;
  opened?: string;
}
export interface PartJob {
  id: string;
  orderId: string;
  links: PartLink[];
  log: PartEvent[];
}
interface PartSetup {
  id: 'setup';
  orderId: '';
  since: string;
  v: number;
}
/** A record of `partChecks`: a part's story, a job's links (`job:<id>`), since when it is kept (`setup`). */
export type PartCheckRow = (PartState | PartJob | PartSetup) & { id: string; orderId: string; _t?: number };

export const partsSince = async (): Promise<string | undefined> => ((await db.partChecks.get('setup')) as PartSetup | undefined)?.since;

export interface JobParts {
  since: string;
  by: Map<string, PartState>;
  job?: PartJob;
}
/** A job's parts as the mechanics and the manager left them; none — the garage's server does not keep them yet. */
export async function jobParts(orderId: string): Promise<JobParts | undefined> {
  const since = await partsSince();
  if (!since) return undefined;
  const rows = await db.partChecks.where('orderId').equals(orderId).toArray();
  const by = new Map<string, PartState>();
  let job: PartJob | undefined;
  for (const r of rows) {
    if (r.id.startsWith('job:')) job = r as PartJob;
    else if (r.id !== 'setup') by.set(r.id, r as PartState);
  }
  return { since, by, job };
}

/* ---------- The server ---------- */

type Transport = (body: Record<string, unknown>) => Promise<unknown>;
let transport: Transport | undefined;
/** The server played by a test (and by the browser scenario). */
export function setPartsTransport(t: Transport | undefined) {
  transport = t;
}

const SAID = new Set(['stale', 'reason', 'cause', 'source', 'employee', 'clarify', 'off', 'gone', 'empty', 'pin_wrong', 'pin_wait', 'pin_blocked', 'pin_short', 'pin_weak', 'number', 'order', 'name', 'installed', 'no_job', 'answer', 'confirmed', 'not_received', 'not_checked', 'no_dispute']);

/** A question or a command; a lost answer — asked again with the same number, three times at most. */
export async function partsCall<T>(body: { do: string } & Record<string, unknown>, { ask = false, timeout = 25_000 }: { ask?: boolean; timeout?: number } = {}): Promise<T> {
  const cfg = syncConfig();
  if (!transport && !cfg) throw new AppError('pc.err.offline');
  const full = ask ? body : { ...body, op: uid() };
  for (let turn = 0; ; turn++) {
    try {
      return (await (transport ? transport(full) : callJson(cfg!, '/api/parts', { method: 'POST', body: full, timeout }))) as T;
    } catch (e) {
      if (!(e instanceof SyncError)) throw e;
      const lost = e.status === 0 || e.status >= 502;
      if (lost && turn < 2) {
        await new Promise((r) => setTimeout(r, 700 * (turn + 1)));
        continue;
      }
      if (lost) throw new AppError('pc.err.offline');
      if (e.status === 404 && /^not found$/i.test(e.message)) {
        // The garage's server went back to a version without them: nothing of it is shown and no order held, on any device. A server that
        // has them does not take this deletion and writes its record again.
        await db.partChecks.delete('setup');
        throw new AppError('pc.err.old');
      }
      if (SAID.has(e.message)) throw new AppError(`pc.err.${e.message}`);
      throw e;
    }
  }
}

/** What was just written on this device is on the server before it is asked about it (a line added a second ago). */
const first = async () => {
  if (!transport) await Promise.race([syncRecords(), new Promise<void>((done) => setTimeout(done, 12_000))]).catch(() => undefined);
};

/* ---------- Asked of the mechanic ---------- */

export const MECHANIC_PAGE = 'https://neyron357-boop.github.io/mechanic/';
export interface MadeLink {
  id: string;
  key: string;
  code: string;
  until: string;
  to: { id: string; name: string };
}
export function mechanicUrl(l: Pick<MadeLink, 'code' | 'key'>): string {
  const here = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  return `${here ? `${location.origin}/mechanic.html` : MECHANIC_PAGE}#${l.code}${l.key}`;
}

/** The job's own mechanics first, then the others at work. */
export function mechanicsFor(order: Order, staff: Employee[]): Employee[] {
  const on = mechanicsOf(order);
  const all = staff.filter((e) => e.active !== false && (on.includes(e.id) || /mechanic|electric|painter|body|tech/i.test(e.role)));
  return [...all.filter((e) => on.includes(e.id)), ...all.filter((e) => !on.includes(e.id))];
}

export function askText(b: { order: Order; vehicle: Pick<Vehicle, 'make' | 'model' | 'year'> }, plate: string, url: string): string {
  const car = [b.vehicle.make, b.vehicle.model, b.vehicle.year].filter(Boolean).join(' ');
  return [
    '*PARTS CONFIRMATION REQUIRED*',
    '',
    `Vehicle: ${car}`,
    ...(plate ? [`Plate: ${plate}`] : []),
    `Job Card: #${b.order.number}`,
    '',
    'Please review and confirm the required parts before purchasing.',
    '',
    url,
  ].join('\n');
}

/** One link for all these parts, for one mechanic. Nothing is sent by it: the message is made of it next. */
export async function askMechanic(orderId: string, employeeId: string, parts: string[], hours = 72): Promise<{ link: MadeLink; asked: number }> {
  await first();
  return partsCall({ do: 'ask', order: orderId, employee: employeeId, parts, hours });
}
/** The message goes to «Проверить и отправить»; `none` — no garage WhatsApp: the chat is opened by hand. */
export async function sendToMechanic(orderId: string, e: Pick<Employee, 'name' | 'phone'>, link: MadeLink, text: string, number: number): Promise<'review' | 'none'> {
  const phone = waDigits(e.phone ?? '');
  // (not linked, or no number: the message is shown to be sent by hand — a queue nobody empties would look like «sent»)
  if (!phone || !waReady()) return 'none';
  const [r] = await queueWa([{ key: `mechparts:${orderId}:${link.id}`, phone, title: `#${number} · ${e.name}`, parts: [{ text }] }]);
  return !r || r.state === 'none' ? 'none' : 'review';
}

/* ---------- The manager's part of it ---------- */

export interface PartDone {
  part: string;
  ver: number;
  status: PartStatus;
}
export const partDo = (body: { do: string } & Record<string, unknown>) => first().then(() => partsCall<{ parts: PartDone[] }>(body));
export const linkOff = (orderId: string, link?: string) => partsCall<{ off: number }>({ do: 'linkOff', order: orderId, ...(link ? { link } : {}) });
export const pinReset = (employeeId: string) => partsCall<{ ok: true }>({ do: 'pinReset', employee: employeeId });
export const ownLink = (employeeId: string) => partsCall<{ link: MadeLink }>({ do: 'myLink', employee: employeeId });
export const partAccess = () => partsCall<{ pins: Record<string, { at: string; blocked: boolean; wait: boolean }>; links: PartLink[] }>({ do: 'access' }, { ask: true });
export const partHints = (part: string) => partsCall<{ hints: PartHint[] }>({ do: 'hints', part }, { ask: true, timeout: 8000 });
export const partStory = (part: string) => partsCall<{ text: string; causes: { cause: string; events: string[] }[] }>({ do: 'story', part }, { ask: true, timeout: 70_000 });
export const askAiOfParts = (order: string) => first().then(() => partsCall<{ n: number }>({ do: 'ai', order }, { ask: true, timeout: 70_000 }));
export const partStats = (from: string, to: string, pin?: string, fresh?: boolean) => partsCall<{ need?: 'pin' | 'newpin'; stats?: PartStats; numbers?: Record<string, number> }>({ do: 'stats', from, to, ...(pin ? { pin, ...(fresh ? { newpin: true } : {}) } : {}) }, { ask: true });

/** Photos of a part's story: kept as they are, apart from the line's own (those go to the customer). */
export async function addPartPhotos(orderId: string, files: File[]): Promise<string[]> {
  const out: string[] = [];
  for (const file of files) out.push((await addMedia({ ownerType: 'partCheck' as MediaOwner, ownerId: orderId, slot: 'evidence', file, locked: true })).id);
  return out;
}
export async function addProof(p: Pick<PartState, 'id' | 'orderId'>, files: File[], kind: EvidenceKind, more: { of?: string; note?: string; q?: string; v?: string } = {}): Promise<string[]> {
  const media = await addPartPhotos(p.orderId, files);
  await partDo({ do: 'proof', part: p.id, media, kind, ...more });
  return media;
}

/** How many he confirmed, as he confirmed: «LEFT AND RIGHT» × 1 is not made two by its name (that would be another part to confirm). */
const exactly = (p: PartState): Pick<OrderItem, 'qty' | 'qtyNoted'> => {
  const n = nameCount(p.spec.name);
  return { qty: p.spec.qty, ...(n && p.spec.qty < n ? { qtyNoted: n } : {}) };
};

/**
 * What the mechanic said it is, taken over to the job's line: its name and how many — the number that was another part's goes. A line the
 * customer agreed to becomes a draft again (his «yes» was to another part). The answer takes it back.
 */
export async function takeWords(p: PartState): Promise<() => Promise<void>> {
  const item = await db.items.get(p.id);
  if (!item) throw new AppError('err.notFound');
  const was = { titleEn: item.titleEn, titleRu: item.titleRu, qty: item.qty, partNumber: item.partNumber, qtyNoted: item.qtyNoted };
  const agreed = item.approvalState === 'approved';
  // (the discount his yes agreed to goes back to a draft with its last line — `reviseLine` — and is agreed again with it)
  const offs = agreed ? (await db.items.where('orderId').equals(item.orderId).toArray()).filter((i) => i.kind === 'discount' && i.approvalState === 'approved') : [];
  // Waiting for the customer's answer — out of the quote that is with him, as everywhere (the answer does not put it back there).
  if (item.approvalState === 'pending') await takeBack([item.id]);
  else if (item.approvalState !== 'draft') await reviseLine(item.id);
  await updateItem(item.id, { titleEn: p.spec.name, titleRu: '', ...exactly(p), ...(p.spec.pn ? {} : { partNumber: undefined }) });
  return async () => {
    await updateItem(item.id, was);
    if (agreed) await db.items.update(item.id, { approvalState: item.approvalState, done: item.done, doneAt: item.doneAt });
    for (const d of offs) if ((await db.items.get(d.id))?.approvalState === 'draft') await db.items.update(d.id, { approvalState: d.approvalState, lastVersionId: d.lastVersionId, done: d.done, doneAt: d.doneAt });
  };
}

/** A part the mechanic asked for himself, put on the job under its own story. */
export async function takePart(p: PartState): Promise<OrderItem> {
  const had = await db.items.get(p.id);
  if (had) return had;
  return addItem(p.orderId, { kind: 'part', block: 'A', titleEn: p.spec.name, titleRu: '', ...exactly(p) }, { id: p.id });
}

/* ---------- The gate ---------- */

/** What stands between these lines and an order to a shop, by what this device knows. */
export async function partStops(order: Order, vehicle: Vehicle | undefined, items: OrderItem[]): Promise<Map<string, LineStop[]>> {
  const out = new Map<string, LineStop[]>();
  const since = await partsSince();
  if (!since) return out;
  const rows = await db.partChecks.bulkGet(items.map((i) => i.id));
  items.forEach((i, n) => {
    const stops = stopsOfLine(rows[n] as PartState | undefined, i, order, vehicle, since);
    if (stops.length) out.set(i.id, stops);
  });
  return out;
}
/** Every part confirmed by its mechanic and checked, or ordered without with a reason — else no order (services/buyOk.ts `buyGate`). */
export async function needMechanic(order: Order, vehicle: Vehicle | undefined, items: OrderItem[], names: (items: OrderItem[]) => string): Promise<void> {
  const stops = await partStops(order, vehicle, items);
  if (!stops.size) return;
  // Before an order is held: is there still a server that keeps the confirmations (it may have been put back to the version before).
  if (await partsCall({ do: 'state' }, { ask: true, timeout: 6000 }).then(() => false, (e) => e instanceof AppError && e.code === 'pc.err.old')) return;
  throw new AppError('buyOk.err.mechanic', { names: names(items.filter((i) => stops.has(i.id))) });
}

/** The job's parts the mechanic is asked about: those on the job, not the recommendations, the draft or the archive. */
export const askable = (order: Order, items: OrderItem[]): OrderItem[] =>
  items.filter((i) => i.kind === 'part' && !i.customerSupplied && !i.unconfirmed && !['declined', 'cancelled'].includes(i.approvalState) && !isAside(i) && (!i.procurementStatus || i.procurementStatus === 'needed') && !!order.id);
