import { db, purge, rewriteInvoice, uid } from '../db/db';
import { isTold, toldChanged } from '../domain/toldChange';
import { binOf, draftLike, withoutRemoved, withRemoved } from '../domain/bin';
import { nowIso } from '../domain/dates';
import { flowStage, isToSend, jobPhase, nothingToBill, stepToward, type Phase } from '../domain/flow';
import { consentOf, jobStatus, type HoldReason, type JobStatus } from '../domain/jobStatus';
import { discountOutgrows } from '../domain/discount';
import { activeInvoice, amendingInvoice, canAmendInvoice, invoiceLines, paidNet } from '../domain/invoice';
import { isApart, isDraftGroup } from '../domain/lineGroups';
import { followOfLine } from '../domain/followUps';
import { byPosition, canReprice, isAwaitingClient, itemAmounts, unitGrossPrice } from '../domain/items';
import { canBackToWork, canCloseUnpaid, canReopen, checkTransition, LEAVES_FROM, partsReady, reopenStage } from '../domain/stages';
import type { DecisionVia, Order, OrderItem, SendVia, Stage } from '../domain/types';
import { changeLines, DISCOUNT_TABLES, fitDiscount, syncDiscount } from './discount';
import { syncLabourNames } from './labourName';
import { isCharge, labourBack } from './labourLine';
import { AppError } from './errors';
import { assertJobOpen } from './monthLock';
import { agreeDrafts, agreeNewPrice, ensureFollowUps, LOCKED_FIELDS, recordDecisions, removeItem, restoreItem, sendVersion, setDone, updateItem, withdrawItems } from './estimate';
import { followsBack, noteFollowOff } from './followUps';
import { settleGroups } from './groupFlags';
import { createDebt, issueCreditNote, settleIfPaid } from './money';
import { bundleAmountDue, changeStage, loadOrderBundle, loadRowBundles, logEvent, stageContext, tryStage, type OrderBundle } from './orders';
import { assertUnlocked } from './orderLock';

/**
 * The lazy flow: one-tap actions on a job ("agreed", "refused", "drop this line") that also keep its
 * stage in step — the manager never moves a job by hand.
 */

/** Where the job stands now: the one thing to do with it. */
export function phaseOf(b: StepFacts): Phase {
  return jobPhase({ order: b.order, items: b.items, invoices: b.invoices, dueFils: bundleAmountDue(b), consent: consentOf(b.customer) });
}

/**
 * The job's one status (v1.52, domain/jobStatus.ts): what we wait for, from whom, since when — the board, the job's head,
 * the lists, the customer's card all say this.
 */
export function statusOf(b: OrderBundle, now = nowIso()): JobStatus {
  return jobStatus({
    order: b.order,
    items: b.items,
    invoices: b.invoices,
    payments: b.payments,
    versions: b.versions,
    decisions: b.decisions,
    dueFils: bundleAmountDue(b),
    consent: consentOf(b.customer),
    carLeft: b.carLeft,
    now,
  });
}

/** The statuses of a list's jobs, read together (v1.108: a row read its job whole for it — seventeen tables a row). */
export async function loadStatuses(orderIds: string[]): Promise<Map<string, JobStatus>> {
  const orders = (await db.orders.bulkGet(orderIds)).filter((o): o is Order => !!o);
  const now = nowIso();
  return new Map((await loadRowBundles(orders)).flatMap((b) => (b ? [[b.order.id, statusOf(b, now)] as const] : [])));
}
/** What a job's status is read from. */
export const STATUS_TABLES = ['orders', 'customers', 'items', 'versions', 'decisions', 'payments', 'invoices', 'debts'];

/** What the job's step is read from: the job, its lines, invoices, payments and its customer. */
type StepFacts = Pick<OrderBundle, 'order' | 'customer' | 'items' | 'invoices' | 'payments'>;

/**
 * Only what the step is read from (v1.65, the deep pass over adding a line): `syncStage` read the whole job — seventeen tables,
 * `loadOrderBundle` — after every line added, priced, agreed or done, beside the job's screen reading it whole again. The same
 * records in the same order; a job without its customer or its car is not moved, as before.
 */
async function stepFacts(orderId: string): Promise<StepFacts | undefined> {
  const order = await db.orders.get(orderId);
  if (!order) return undefined;
  const [customer, vehicle, items, invoices, payments] = await Promise.all([
    db.customers.get(order.customerId),
    db.vehicles.get(order.vehicleId),
    db.items.where('orderId').equals(orderId).sortBy('createdAt').then((list) => list.sort(byPosition)),
    db.invoices.where('orderId').equals(orderId).sortBy('issuedAt'),
    db.payments.where('orderId').equals(orderId).sortBy('receivedAt'),
  ]);
  if (!customer || !vehicle) return undefined;
  return { order, customer, items, invoices, payments };
}

async function hop(orderId: string, to: Stage): Promise<boolean> {
  try {
    await changeStage(orderId, to);
    return true;
  } catch (e) {
    if (e instanceof AppError) return false;
    throw e;
  }
}

/** Put the job on the stage its lines, answers and parts call for (in several hops if needed). */
export async function syncStage(orderId: string): Promise<void> {
  await settleGroups(orderId);
  for (let n = 0; n < 5; n++) {
    const b = await stepFacts(orderId);
    if (!b) return;
    const want = flowStage(b.order.stage, phaseOf(b), partsReady(b.items));
    if (!want) return;
    if (await hop(orderId, want)) continue;
    const via = stepToward(b.order.stage, want);
    if (!via || !(await hop(orderId, via))) return;
  }
}

/** The car can leave now with the money owed (the payment sheet's "On credit"): invoiced, money due, still at the garage, no debt signed yet. */
export function canLeaveOnDebt(b: OrderBundle): boolean {
  return !!activeInvoice(b.invoices) && bundleAmountDue(b) > 0 && LEAVES_FROM.includes(b.order.stage) && !b.debts.some((d) => d.status === 'open');
}

/**
 * The car leaves now, the money comes later: the customer signs the debt here and the job is gone with money
 * due ("debt", red on the board) until it is paid — the payment that clears it closes the job and the debt
 * (services/money.ts). A debt signed earlier is taken as it is.
 */
export async function leaveOnDebt(orderId: string, debt?: { amountFils: number; dueDate: string; signature: Blob }): Promise<LeaveUndo> {
  const b = await loadOrderBundle(orderId);
  if (!b) throw new AppError('err.notFound');
  if (!activeInvoice(b.invoices) || bundleAmountDue(b) <= 0 || !LEAVES_FROM.includes(b.order.stage)) throw new AppError('stageErr.notAllowed');
  const signed = b.debts.some((d) => d.status === 'open');
  if (!signed && !debt) throw new AppError('sign.required');
  const made = !signed && debt ? await createDebt(orderId, debt.amountFils, debt.dueDate, debt.signature) : undefined;
  if (b.order.stage !== 'ready') await changeStage(orderId, 'ready');
  await changeStage(orderId, 'delivered');
  return { orderId, before: b.order, at: (await db.orders.get(orderId))?.stageChangedAt ?? '', writtenOff: [], debtId: made?.id, debtMedia: made?.signatureMediaId };
}

/**
 * What «Отменить» needs after the car went with no money now (v1.18.2, stress audit 30/11 Г1, Г5: «Без оплаты»,
 * «Главному» and «В долг» closed the job — and wrote off a signed debt — with one tap and no way back): the job as it
 * was, the debts written off, the debt signed in the sheet.
 */
export interface LeaveUndo {
  orderId: string;
  before: Order;
  /** The job's `stageChangedAt` right after — «Отменить» only while nothing moved it since. */
  at: string;
  writtenOff: string[];
  debtId?: string;
  debtMedia?: string;
}

/**
 * «Отменить» right after the car went (`closeUnpaid`, `leaveOnDebt`): the job back as it was, the debts written off open
 * again, the debt just signed gone (with its signature — an undo of a moment ago, not a change of a kept record). False —
 * the job moved since: nothing is changed.
 */
export async function undoLeave(u: LeaveUndo): Promise<boolean> {
  const order = await db.orders.get(u.orderId);
  if (!order || order.stageChangedAt !== u.at) return false;
  await db.transaction('rw', db.orders, db.debts, db.events, async () => {
    await db.orders.put({ ...u.before, updatedAt: nowIso() });
    for (const id of u.writtenOff) await db.debts.update(id, { status: 'open' });
    await logEvent(u.orderId, 'reopened', { from: order.stage, to: u.before.stage, undo: true });
  });
  if (u.debtId) await purge(db.debts, [u.debtId]);
  if (u.debtMedia) {
    await purge(db.media, [u.debtMedia]);
    await db.mediaBlobs.delete(u.debtMedia).catch(() => undefined);
  }
  return true;
}

/** v1.138: the car handed over, paid in full — with what it was, for «Отменить» (`undoLeave`). */
export async function handOver(orderId: string): Promise<LeaveUndo> {
  const before = await db.orders.get(orderId);
  if (!before) throw new AppError('err.notFound');
  await changeStage(orderId, 'closed');
  return { orderId, before, at: (await db.orders.get(orderId))?.stageChangedAt ?? '', writtenOff: [] };
}

/** A booked car has come: it is in, and — as at check-in — goes straight on to diagnostics. */
export async function carArrived(orderId: string): Promise<void> {
  // Here now: no more a request (v0.70) — in work, unless put elsewhere by hand.
  const o = await db.orders.get(orderId);
  if (o?.boardTab === 'request') await db.orders.update(orderId, { boardTab: undefined });
  await changeStage(orderId, 'intake');
  await syncStage(orderId);
}

const viaOf = (sent: SendVia): DecisionVia => (sent === 'in_person' ? 'in_person' : sent === 'phone' ? 'phone' : 'messenger');

/**
 * How the customer agreed, when it is known (v1.110, the calm-decisions audit, D4: a group or an option chosen in WhatsApp was
 * recorded as said in person, his words lost). `only` — the lines he saw; the rest stay as they are.
 */
export interface AgreedHow {
  via?: DecisionVia;
  note?: string;
  only?: string[];
}

async function answer(items: OrderItem[], decision: 'approve' | 'decline', how: AgreedHow = {}): Promise<void> {
  const byVersion = new Map<string, OrderItem[]>();
  for (const i of items) if (i.lastVersionId) byVersion.set(i.lastVersionId, [...(byVersion.get(i.lastVersionId) ?? []), i]);
  for (const [versionId, list] of byVersion) {
    const v = await db.versions.get(versionId);
    await recordDecisions(versionId, list.map((i) => ({ itemId: i.id, decision })), how.via ?? (v ? viaOf(v.sentVia) : 'in_person'), how.note);
  }
}

/** The customer's answer on lines that wait for it (the discount of their quote goes with the last of them — `recordDecisions`). */
export async function answerLines(itemIds: string[], decision: 'approve' | 'decline'): Promise<void> {
  const items = (await db.items.bulkGet(itemIds)).filter((i): i is OrderItem => !!i && isAwaitingClient(i));
  if (!items.length) return;
  await answer(items, decision);
  await syncStage(items[0].orderId);
}

/**
 * The customer agreed to these lines — and only these (v1.111, №128: the parts about to be bought): those waiting for his answer by
 * their own quote, those never told — by a version of only them. `via` — how he said it («по скрину» — the chat; aloud — in person).
 * Returns the lines agreed to now; those agreed before are as they were.
 */
export async function agreeLines(orderId: string, itemIds: string[], via: DecisionVia, note?: string): Promise<string[]> {
  await assertUnlocked(orderId);
  if (activeInvoice(await db.invoices.where('orderId').equals(orderId).toArray())) throw new AppError('err.invoiceExists');
  await settleGroups(orderId);
  const items = (await db.items.bulkGet(itemIds)).filter((i): i is OrderItem => !!i && i.orderId === orderId);
  const waiting = items.filter(isAwaitingClient);
  const byVersion = new Map<string, string[]>();
  for (const i of waiting) if (i.lastVersionId) byVersion.set(i.lastVersionId, [...(byVersion.get(i.lastVersionId) ?? []), i.id]);
  for (const [versionId, ids] of byVersion) await recordDecisions(versionId, ids.map((itemId) => ({ itemId, decision: 'approve' as const })), via, note);
  const drafts = await agreeDrafts(orderId, items.filter(isToSend).map((i) => i.id), via, note);
  await syncStage(orderId);
  return [...[...byVersion.values()].flat(), ...drafts];
}

/**
 * "The customer agrees": every line not agreed yet becomes agreed — those waiting for an answer, and
 * those never sent (told in person, recorded as a version like the quick invoice does).
 */
export async function approveAll(orderId: string, how: AgreedHow = {}): Promise<void> {
  await settleGroups(orderId);
  const items = (await db.items.where('orderId').equals(orderId).toArray()).filter((i) => !how.only || i.kind === 'discount' || how.only.includes(i.id));
  await answer(items.filter(isAwaitingClient), 'approve', how);
  // (Not the unconfirmed ones — v0.88: they stay as they are.)
  if (items.some((i) => isToSend(i) && (!how.only || i.kind !== 'discount'))) {
    // (The version is only the record of what was agreed — nothing goes with it: `in_person` even when he answered in WhatsApp, or the
    // history would say a quote was sent now. How he agreed is said by the decisions.)
    const v = await sendVersion(orderId, { via: 'in_person', only: how.only });
    await recordDecisions(v.id, v.items.map((s) => ({ itemId: s.itemId, decision: 'approve' as const })), how.via ?? 'in_person', how.note);
  }
  await syncStage(orderId);
}

/**
 * "The customer refused": lines that wait are declined, lines never sent are dropped. With nothing
 * left to charge for the job is closed at once — the car just leaves; otherwise what was agreed
 * before is invoiced as usual.
 */
export async function refuseAll(orderId: string): Promise<'closed' | 'open'> {
  await settleGroups(orderId);
  const order = await db.orders.get(orderId);
  const items = await db.items.where('orderId').equals(orderId).toArray();
  if (activeInvoice(await db.invoices.where('orderId').equals(orderId).toArray())) throw new AppError('err.invoiceExists');
  await answer(items.filter(isAwaitingClient), 'decline');
  // The lines never sent go into the job's bin, as a deletion puts them (v0.99, audit С14: they were deleted outright —
  // the customer changed his mind, and «Возобновить» gave an empty job to type again).
  // (Not those of the manager's draft — v1.108: the customer was never asked about them.)
  const drafts: OrderItem[] = [];
  for (const i of items) if (i.approvalState === 'draft' && i.kind !== 'discount' && !(order && isDraftGroup(order, i.group))) {
    const r = await removeItem(i.id);
    if (r) drafts.push(r);
  }
  if (drafts.length && order) await db.orders.update(orderId, { removedLines: withRemoved(order, drafts, nowIso()) });
  // (the discount is of the lines left; of none — kept at nothing, back with the first line that comes back)
  await syncDiscount(orderId);
  const left = await db.items.where('orderId').equals(orderId).toArray();
  if (!nothingToBill(left)) {
    // (an amount off more than the lines agreed before come to goes with those refused)
    if (discountOutgrows(left)) for (const i of left) if (i.approvalState === 'draft' && i.kind === 'discount') await db.items.delete(i.id);
    await syncStage(orderId);
    return 'open';
  }
  await db.transaction('rw', db.orders, db.events, async () => {
    await db.orders.update(orderId, { outcome: 'repair_declined', updatedAt: nowIso() });
    await logEvent(orderId, 'repair_declined', {});
  });
  await changeStage(orderId, 'closed');
  return 'closed';
}

/**
 * The car leaves and the manager takes no money for it — no payment, no debt, nothing in his cash or
 * money book. Either the customer settled with the garage's owner directly (`via: 'owner'` — the manager
 * does not know how; the revenue is still the garage's), or the money will not come at all (warranty,
 * goodwill). What was due is noted on the job (`waived`, with the amount, in the journal too), a signed
 * debt is written off; the invoice, payments and lines stay as they are. Reopening the job brings the
 * amount back.
 */
export async function closeUnpaid(orderId: string, via?: 'owner'): Promise<LeaveUndo> {
  // A month closed (v0.69): what its jobs owe is not written off.
  await assertJobOpen(orderId);
  const b = await loadOrderBundle(orderId);
  if (!b) throw new AppError('err.notFound');
  const due = bundleAmountDue(b);
  if (!canCloseUnpaid(b.order.stage, due)) throw new AppError('stageErr.notAllowed');
  const now = nowIso();
  const waived = via ? { at: now, fils: due, via } : { at: now, fils: due };
  const check = checkTransition(b.order.stage, 'closed', { ...stageContext(b), order: { ...b.order, waived }, amountDueFils: 0 });
  if (!check.ok) throw new AppError(check.reason);
  await db.transaction('rw', db.orders, db.debts, db.events, async () => {
    await db.orders.update(orderId, { waived, updatedAt: now });
    for (const d of b.debts) if (d.status === 'open') await db.debts.update(d.id, { status: 'written_off' });
    await logEvent(orderId, via === 'owner' ? 'closed_owner' : 'closed_unpaid', { fils: due });
  });
  await changeStage(orderId, 'closed');
  const writtenOff = b.debts.filter((d) => d.status === 'open').map((d) => d.id);
  return { orderId, before: b.order, at: (await db.orders.get(orderId))?.stageChangedAt ?? '', writtenOff };
}

/**
 * A new price for a line the customer has seen: per unit, with VAT — as the job shows it (kept to the
 * fils, "VAT in the price"). Waiting for the answer: the quote that went out no longer holds, so the line
 * is taken back — a draft at the new price, to send again. Agreed: the customer was told in person, and
 * the price goes in as a version of its own (`agreeNewPrice`). The journal keeps the old and the new
 * price. Returns what the line is now; null — the same price, nothing changed.
 */
export async function repriceLine(itemId: string, unitGrossFils: number, how: 'in_person' | 'send' = 'in_person'): Promise<'draft' | 'agreed' | null> {
  const item = await db.items.get(itemId);
  if (!item) throw new AppError('err.notFound');
  await assertUnlocked(item.orderId);
  if (!canReprice(item)) throw new AppError('err.itemSent');
  if (!(unitGrossFils > 0)) throw new AppError('err.amountRequired');
  const [items, invoices] = await Promise.all([db.items.where('orderId').equals(item.orderId).toArray(), db.invoices.where('orderId').equals(item.orderId).toArray()]);
  if (activeInvoice(invoices)) throw new AppError('err.invoiceExists');
  const price = unitGrossPrice(item, unitGrossFils);
  const from = itemAmounts(item).gross;
  const to = itemAmounts({ ...item, ...price }).gross;
  if (to === from) return null;
  // An agreed line whose new price goes to the customer (v1.18.5, stress audit В3: the new price was written «agreed in person»
  // with no question): a draft again at the new price, sent with the next quote.
  const waiting = item.approvalState === 'pending' || how === 'send';
  // A discount given as an amount stays as it is: the lines must still be worth more than it.
  const next = items.map((i): OrderItem => (i.id === itemId ? { ...i, ...price, approvalState: waiting ? 'draft' : i.approvalState } : i));
  if (discountOutgrows(next)) throw new AppError('err.discountTooBig');
  if (waiting) {
    if (item.approvalState === 'pending') await withdrawItems([itemId]);
    else await reviseLine(itemId);
    await updateItem(itemId, price, { log: false });
  } else {
    await agreeNewPrice(item, price);
  }
  await logEvent(item.orderId, 'price_changed', { itemId, title: item.titleRu || item.titleEn, from, to });
  await syncDiscount(item.orderId);
  await syncStage(item.orderId);
  return waiting ? 'draft' : 'agreed';
}

/**
 * A line's quantity put right (v0.70: «LEFT & RIGHT» × 1 — the name asks for two, domain/sides.ts): a draft simply; one
 * waiting for the answer — taken back to a draft with it; an agreed one — agreed again in person at the new sum (as a new
 * price is, `agreeNewPrice`). Not after the invoice.
 */
export async function setLineQty(itemId: string, qty: number): Promise<void> {
  const item = await db.items.get(itemId);
  if (!item) throw new AppError('err.notFound');
  await assertUnlocked(item.orderId);
  if (!(qty > 0)) throw new AppError('err.amountRequired');
  if (qty === item.qty) return;
  if (activeInvoice(await db.invoices.where('orderId').equals(item.orderId).toArray())) throw new AppError('err.invoiceExists');
  if (qty < item.qty && discountOutgrows((await db.items.where('orderId').equals(item.orderId).toArray()).map((i) => (i.id === itemId ? { ...i, qty } : i)))) throw new AppError('err.discountTooBig');
  if (item.approvalState === 'draft') await updateItem(itemId, { qty }, { log: false });
  else if (item.approvalState === 'pending') {
    await withdrawItems([itemId]);
    await updateItem(itemId, { qty }, { log: false });
  } else if (item.approvalState === 'approved') await agreeNewPrice(item, { qty });
  else throw new AppError('err.itemSent');
  await logEvent(item.orderId, 'updated', { fields: ['qty'], itemId, from: item.qty, to: qty });
  await syncDiscount(item.orderId);
  await syncStage(item.orderId);
}

/** Its price is for all its name asks for (v0.70): the line is not asked about again (until its name asks for more). */
export async function noteLineQty(itemId: string, count: number): Promise<void> {
  if (!(await db.items.get(itemId))) throw new AppError('err.notFound');
  await db.items.update(itemId, { qtyNoted: count });
}

/** An agreed line that will not be done after all (the customer changed their mind, no part): off the job. */
export async function dropLine(itemId: string): Promise<void> {
  const item = await db.items.get(itemId);
  if (!item) throw new AppError('err.notFound');
  if (item.approvalState !== 'approved') throw new AppError('err.itemSent');
  if (activeInvoice(await db.invoices.where('orderId').equals(item.orderId).toArray())) throw new AppError('err.invoiceExists');
  await db.transaction('rw', DISCOUNT_TABLES(), async () => {
    await db.items.update(itemId, { approvalState: 'cancelled', done: false, doneAt: undefined });
    await fitDiscount(item.orderId, { changed: [itemId] });
    await logEvent(item.orderId, 'items_removed', { count: 1, titles: item.titleRu || item.titleEn });
  });
  await syncDiscount(item.orderId);
  await syncStage(item.orderId);
}

/** A line done (or not after all): a part fitted counts as there, so the job waiting for its parts goes on. */
export async function lineDone(itemId: string, done: boolean): Promise<void> {
  await setDone(itemId, done);
  const item = await db.items.get(itemId);
  if (item) await syncStage(item.orderId);
}

/**
 * Lines waiting for the customer's answer taken back: drafts again (to change them and tell again), or —
 * with `cancel` — off the job (kept in the history as cancelled). The discount and the stage follow what
 * is left: with the rest agreed, the work goes on.
 */
export async function takeBack(itemIds: string[], opts: { cancel?: boolean } = {}): Promise<void> {
  const first = itemIds.length ? await db.items.get(itemIds[0]) : undefined;
  if (!first || !(await withdrawItems(itemIds, opts))) return;
  await syncDiscount(first.orderId);
  await syncLabourNames(first.orderId);
  await syncStage(first.orderId);
}

/**
 * Several lines off the job at once (picked on the job screen): drafts are deleted and returned for
 * "Undo"; lines the customer was told are withdrawn (still waiting for the answer) or dropped
 * (agreed) — recorded as cancelled, the quotes sent stay as they were. `added` — «Отменить» of a line just put: the app's labour
 * charge that gave way to it (the line is the work itself) is back.
 */
export async function removeLines(itemIds: string[], { added }: { added?: boolean } = {}): Promise<OrderItem[]> {
  const items = (await db.items.bulkGet(itemIds)).filter((i): i is OrderItem => !!i && i.kind !== 'discount');
  if (!items.length) return [];
  const orderId = items[0].orderId;
  if (activeInvoice(await db.invoices.where('orderId').equals(orderId).toArray())) throw new AppError('err.invoiceExists');
  const removed: OrderItem[] = [];
  for (const i of items.filter((x) => x.approvalState === 'draft')) {
    const r = await removeItem(i.id);
    if (r) removed.push(r);
  }
  // (v1.111: a company's part is bought as a draft — deleted, its order to a shop not gone yet goes too; the others — services/buyOk.ts)
  const parts = removed.filter((i) => i.kind === 'part').map((i) => i.id);
  if (parts.length) void import('./buyOk').then((m) => m.stopOrdersOf(orderId, parts));
  // Into the job's bin, as they were (v0.68): to bring back or to see their prices later. Its labour charge taken off by
  // hand (v0.90, #70) — the app does not add one again to this job.
  // (v1.108: of the job's own work — one typed into the draft or the recommendations and dropped there says nothing of the job's.)
  const order = await db.orders.get(orderId);
  const work = order ? items.filter((i) => !isApart(order, i.group)) : items;
  const labourOff = work.some(isCharge);
  if (removed.length || labourOff) {
    if (order) await db.orders.update(orderId, { ...(removed.length ? { removedLines: withRemoved(order, removed, nowIso()) } : {}), ...(labourOff ? { labourOff: true as const } : {}) });
  }
  // v1.76: a service the parts bring (an alignment, a skimming, the AC's gas) taken off by hand — not added again to this job.
  await noteFollowOff(orderId, work);
  const waiting = items.filter((x) => x.approvalState === 'pending').map((x) => x.id);
  if (waiting.length) await withdrawItems(waiting, { cancel: true });
  for (const i of items.filter((x) => x.approvalState === 'approved')) await dropLine(i.id);
  await syncDiscount(orderId);
  if (added) await labourBack(orderId, itemIds);
  await syncLabourNames(orderId, itemIds);
  await syncStage(orderId);
  return removed;
}

/**
 * Lines marked not confirmed yet — or confirmed (v0.88, the owner: «сделать так, чтобы можно было отмечать позиции как
 * неподтверждённые и они чтобы не попадали в смету или инвойс пока»): drafts only. While unconfirmed a line stays on the
 * job (its price, its supplier's answers, its photo) and is out of «Отправить», «Согласовано», «Готово» and every total;
 * confirmed — a draft as any other, it goes with the next quote, the app's labour charge that went with it back (`labourBack`; not by the
 * choice of an option — its sum is the one told). Not after the invoice (as any line's change).
 */
export async function setUnconfirmed(itemIds: string[], on: boolean, { option }: { option?: boolean } = {}): Promise<void> {
  // (Not a line of a group aside (v1.45): it is out of the totals by its group — chosen with it.)
  const items = (await db.items.bulkGet(itemIds)).filter((i): i is OrderItem => !!i && i.approvalState === 'draft' && i.kind !== 'discount' && i.unconfirmed !== 'group' && !!i.unconfirmed !== on);
  if (!items.length) return;
  const orderId = items[0].orderId;
  if (activeInvoice(await db.invoices.where('orderId').equals(orderId).toArray())) throw new AppError('err.invoiceExists');
  await changeLines(orderId, async () => {
    for (const i of items) await db.items.update(i.id, { unconfirmed: on ? true : undefined });
    await logEvent(orderId, on ? 'lines_unconfirmed' : 'lines_confirmed', { n: items.length });
  });
  await syncDiscount(orderId);
  if (!on && !option) {
    await labourBack(orderId, itemIds);
    await followsBack(orderId, itemIds);
  }
  await syncLabourNames(orderId, itemIds);
  await syncStage(orderId);
}

/** "Undo" for removeLines: the drafts come back (out of the bin). */
export async function restoreLines(items: OrderItem[]): Promise<void> {
  if (!items.length) return;
  for (const i of items) await restoreItem(i);
  const order = await db.orders.get(items[0].orderId);
  // v1.76: a service taken off with them — wanted again («Отменить» puts the job back as it was); the parts back bring theirs.
  const back = new Set(items.map((i) => followOfLine(i)).filter(Boolean));
  const followOff = order?.followOff?.filter((id) => !back.has(id));
  if (order && (order.removedLines || followOff?.length !== order.followOff?.length))
    await db.orders.update(order.id, { ...(order.removedLines ? { removedLines: withoutRemoved(order, items.map((i) => i.id)) } : {}), ...(followOff?.length !== order.followOff?.length ? { followOff: followOff?.length ? followOff : undefined } : {}) });
  await syncDiscount(items[0].orderId);
  await labourBack(items[0].orderId, items.map((i) => i.id));
  await followsBack(items[0].orderId, items.map((i) => i.id));
  await syncLabourNames(items[0].orderId);
  // v1.129: «Отменить» of a labour charge taken off — wanted on this job again.
  if (order?.labourOff && items.some((i) => isCharge(i) && !isApart(order, i.group))) await db.orders.update(order.id, { labourOff: undefined });
  await syncStage(items[0].orderId);
}

/**
 * Lines back from the job's bin (v0.68), drafts again: a deleted one as itself (its photos, its number, its price), a
 * cancelled or refused one as a new line like it (it stays in the history, out of the bin); a job closed (refused) is
 * reopened first (v0.70). Not after the invoice —
 * as lines are not removed then. Returns how many came back.
 */
export async function restoreFromBin(orderId: string, ids: string[]): Promise<number> {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  if (activeInvoice(await db.invoices.where('orderId').equals(orderId).toArray())) throw new AppError('err.invoiceExists');
  const wanted = new Set(ids);
  const back = binOf(order, await db.items.where('orderId').equals(orderId).toArray()).filter((l) => wanted.has(l.id));
  if (!back.length) return 0;
  // A job closed or cancelled — refused, say (v0.70, «восстановить отменённые»): back on the board first, the lines on it.
  if (order.stage === 'closed' || order.stage === 'cancelled') await reopenJob(orderId, { stays: false });
  const job = (await db.orders.get(orderId)) ?? order;
  const now = nowIso();
  await changeLines(orderId, async () => {
    for (const l of back)
      if (l.how === 'deleted') await db.items.put({ ...l.item, approvalState: 'draft' });
      else {
        const id = uid();
        await db.items.add(draftLike(l.item, id, now));
        await db.items.update(l.id, { restoredAt: now });
        // (v1.154.1: the discount told of it is of it still)
        for (const d of await db.items.where('orderId').equals(orderId).toArray()) if (d.discountOf?.includes(l.id)) await db.items.update(d.id, { discountOf: d.discountOf.map((x) => (x === l.id ? id : x)) });
      }
    const deleted = back.filter((l) => l.how === 'deleted').map((l) => l.id);
    // v1.76: a service the parts bring, brought back by hand — wanted on this job after all.
    const wanted = new Set(back.map((l) => followOfLine(l.item)).filter(Boolean));
    const followOff = job.followOff?.filter((id) => !wanted.has(id));
    const offChanged = (followOff?.length ?? 0) !== (job.followOff?.length ?? 0);
    if (deleted.length || offChanged) await db.orders.update(orderId, { ...(deleted.length ? { removedLines: withoutRemoved(job, deleted) } : {}), ...(offChanged ? { followOff: followOff?.length ? followOff : undefined } : {}) });
  });
  // v1.129 (№150): its labour charge brought back — wanted on this job after all.
  if (job.labourOff && back.some((l) => isCharge(l.item) && !isApart(job, l.item.group))) await db.orders.update(orderId, { labourOff: undefined });
  await syncDiscount(orderId);
  await labourBack(orderId, ids);
  await followsBack(orderId, ids);
  await syncLabourNames(orderId);
  await ensureFollowUps(orderId, back.map((l) => l.item));
  await syncStage(orderId);
  return back.length;
}

/**
 * A closed (or cancelled) job back on the board: the car came back, or "Hand over" was tapped by
 * mistake. Its documents and money stay as they are; it goes back to "ready" when invoiced, else to
 * the workshop, and its lines move it on from there. The journal keeps the reopening.
 * History carried over from Eaglecart goes on as a job of the app: from now on it counts (what it owes,
 * its invoice), and the parts of its done lines are taken as fitted.
 * v1.104.1 (замечание №104): a car gone with money owed (`canBackToWork`) comes back the same way — in the workshop again, out of
 * «Долги» while it is here; the debt it signed stays and lets it go again («Выдать в долг»). Returns what «Отменить» needs
 * (`undoLeave`: the job as it was, only while nothing moved it since).
 */
export async function reopenJob(orderId: string, { stays = true }: { stays?: boolean } = {}): Promise<LeaveUndo> {
  await assertJobOpen(orderId);
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  if (!canReopen(order) && !canBackToWork(order)) throw new AppError('stageErr.notAllowed');
  const invoiced = !!activeInvoice(await db.invoices.where('orderId').equals(orderId).toArray());
  const to = reopenStage(order, invoiced);
  const carLeft = !!order.copyOf && !!(await loadOrderBundle(orderId))?.carLeft;
  const now = nowIso();
  const history = !!order.imported?.history;
  await db.transaction('rw', db.orders, db.items, db.events, async () => {
    if (history) {
      const items = await db.items.where('orderId').equals(orderId).toArray();
      for (const i of items) if (i.kind === 'part' && i.done && (i.procurementStatus ?? 'needed') === 'needed') await db.items.update(i.id, { procurementStatus: 'installed' });
    }
    await db.orders.update(orderId, {
      ...(history && order.imported ? { imported: { ...order.imported, history: false } } : {}),
      stage: to,
      stageChangedAt: now,
      updatedAt: now,
      outcome: 'in_progress',
      archivedAt: undefined,
      // Back on the board by its step (v0.70), not in the tab it was put in before it closed.
      // (A copy: here, though its original's car was handed over — v1.139; a refusal or a deleted line taken back says nothing of the car.)
      boardTab: carLeft && to !== 'booked' && (stays || order.boardTab === 'here') ? 'here' : undefined,
      // Closed without payment by mistake: what it owes counts again.
      waived: undefined,
      closedAt: undefined,
      deliveredAt: undefined,
      cancelReason: undefined,
    });
    await logEvent(orderId, 'reopened', { from: order.stage, to });
  });
  await syncStage(orderId);
  return { orderId, before: order, at: (await db.orders.get(orderId))?.stageChangedAt ?? '', writtenOff: [] };
}

/**
 * The job's lines in a new order (moved by hand): `ids` — the lines as they now stand. The listed lines take
 * the places they had among all the job's lines (refused, cancelled and discount lines keep theirs), and
 * every line gets its place, so a line added later goes to the end. The quote and the invoice list them so.
 * Not once the invoice is out (`amendInvoice` first): it lists them as they were.
 */
export async function reorderLines(orderId: string, ids: string[]): Promise<void> {
  await assertUnlocked(orderId);
  await db.transaction('rw', db.items, db.invoices, async () => {
    if (activeInvoice(await db.invoices.where('orderId').equals(orderId).toArray())) throw new AppError('err.invoiceExists');
    const all = (await db.items.where('orderId').equals(orderId).toArray()).sort(byPosition);
    const listed = new Set(ids);
    const queue = ids.filter((id) => all.some((i) => i.id === id));
    const next = all.map((i) => (listed.has(i.id) ? queue.shift()! : i.id));
    for (let k = 0; k < next.length; k++) if (all.find((i) => i.id === next[k])?.position !== k) await db.items.update(next[k], { position: k });
  });
}

/**
 * An agreed line to change whole (its name, how many, the price): it goes back to a draft and is agreed
 * again like a new line — the answers given before stay in the history. Not once the invoice is out.
 */
export async function reviseLine(itemId: string): Promise<void> {
  const item = await db.items.get(itemId);
  if (!item) throw new AppError('err.notFound');
  if (item.approvalState !== 'approved' || item.kind === 'discount') throw new AppError('err.itemSent');
  if (activeInvoice(await db.invoices.where('orderId').equals(item.orderId).toArray())) throw new AppError('err.invoiceExists');
  await db.transaction('rw', DISCOUNT_TABLES(), async () => {
    await db.items.update(itemId, { approvalState: 'draft', done: false, doneAt: undefined });
    await fitDiscount(item.orderId, { changed: [itemId] });
    await logEvent(item.orderId, 'item_revised', { itemId, title: item.titleRu || item.titleEn });
  });
  await syncStage(item.orderId);
}

/**
 * A line's card saved (v1.166, the owner's note №8: «я просто открыл карточку чтобы посмотреть каталог, позиция переместилась как
 * новое»). A draft — as any change. One the customer was told of leaves its quote here and nowhere before — and only if what he was
 * told is another thing now (domain/toldChange.ts): 'again' — a draft, to be told again; 'kept' — what is ours is written, the line
 * waits or is agreed as it was.
 */
export async function saveLine(itemId: string, patch: Partial<OrderItem>): Promise<'draft' | 'kept' | 'again'> {
  const item = await db.items.get(itemId);
  if (!item) throw new AppError('err.notFound');
  if (!isTold(item)) {
    await updateItem(itemId, patch);
    return 'draft';
  }
  const order = await db.orders.get(item.orderId);
  if (!toldChanged(item, { ...item, ...patch }, order?.docLanguage ?? 'en')) {
    await updateItem(itemId, Object.fromEntries(Object.entries(patch).filter(([k]) => !LOCKED_FIELDS.includes(k as keyof OrderItem))));
    return 'kept';
  }
  await assertUnlocked(item.orderId);
  if (activeInvoice(await db.invoices.where('orderId').equals(item.orderId).toArray())) throw new AppError('err.invoiceExists');
  // (the app's own labour charge: from here its price is the one its card showed and he saved — a draft of the app's would be counted
  // again by the parts of today, or go with them)
  if (item.labourGuess || item.autoLabour) await updateItem(itemId, { labourGuess: undefined, autoLabour: undefined }, { log: false });
  if (item.approvalState === 'pending') await takeBack([itemId]);
  else await reviseLine(itemId);
  await updateItem(itemId, patch);
  return 'again';
}

/**
 * The invoice out changed itself (v1.107, the owner 22/12: «добавить возможность изменить выпущенный инвойс без отмены и
 * перевыпуска»): it is opened — the job is back at work, its lines are changed, added, moved; «Готово» writes them into the same
 * invoice, with its number and day (services/money.ts `issueInvoice`), what it said before kept in it. No credit note. While the job
 * is open (`canAmendInvoice`): a car gone on credit stays handed over. The answer takes it back while nothing was changed.
 */
export async function editInvoice(orderId: string): Promise<() => Promise<boolean>> {
  await assertJobOpen(orderId);
  const b = await loadOrderBundle(orderId);
  if (!b) throw new AppError('err.notFound');
  const inv = activeInvoice(b.invoices);
  if (!inv) throw new AppError('err.notFound');
  if (!canAmendInvoice(b.order.stage, b.invoices)) throw new AppError('stageErr.notAllowed');
  await rewriteInvoice(inv.id, { amending: { at: nowIso(), stage: b.order.stage } });
  // (v1.154.1: he answered on the lines beside it meanwhile — a discount told of them too is of them now)
  await syncDiscount(orderId);
  if (b.order.stage === 'quality_check' || b.order.stage === 'ready') await changeStage(orderId, 'in_progress', 'Invoice changed');
  await syncStage(orderId);
  const said = (x: OrderBundle) => JSON.stringify([invoiceLines(x.items, 'en'), x.items.filter(isToSend).map((i) => i.id)]);
  const before = said((await loadOrderBundle(orderId)) ?? b);
  return async () => {
    const now = await loadOrderBundle(orderId);
    const open = now && amendingInvoice(now.invoices);
    if (!now || !open || said(now) !== before) return false;
    // The discount as the invoice has it.
    await db.transaction('rw', db.items, async () => {
      for (const i of now.items) if (i.kind === 'discount' && !b.items.some((x) => x.id === i.id)) await db.items.delete(i.id);
      for (const i of b.items) if (i.kind === 'discount') await db.items.put(i);
    });
    await rewriteInvoice(open.id, { amending: undefined });
    if (open.amending!.stage === 'quality_check' || open.amending!.stage === 'ready') await tryStage(orderId, 'ready');
    await settleIfPaid(orderId);
    return true;
  };
}

/**
 * Lines to change once the invoice is out, the accountant's way: the invoice is cancelled by a credit note and the job is back at work — its lines can be changed,
 * added, moved, and "Done" issues the new invoice. Payments made count towards it. While the job is open
 * (`canAmendInvoice`): a car gone on credit stays handed over (v0.34) — its debt is what the new invoice leaves.
 */
export async function amendInvoice(orderId: string, reason = 'Invoice corrected'): Promise<void> {
  await assertJobOpen(orderId);
  const b = await loadOrderBundle(orderId);
  if (!b) throw new AppError('err.notFound');
  const inv = activeInvoice(b.invoices);
  if (!inv) throw new AppError('err.notFound');
  if (!canAmendInvoice(b.order.stage, b.invoices)) throw new AppError('stageErr.notAllowed');
  await issueCreditNote(inv.id, reason);
  await syncDiscount(orderId);
  if (b.order.stage === 'quality_check' || b.order.stage === 'ready') await changeStage(orderId, 'in_progress', reason);
  await syncStage(orderId);
}

/**
 * The invoice cancelled by a credit note and the job off the board (v1.139, the audit of 30/12, №26) — asked first: a credit note is not
 * undone, «Отменить» after it only brings the job back to the board. Not once money was taken on it.
 */
export async function cancelInvoiceAndArchive(orderId: string): Promise<void> {
  const b = await loadOrderBundle(orderId);
  if (!b) throw new AppError('err.notFound');
  if (paidNet(b.payments) !== 0) throw new AppError('stageErr.notAllowed');
  await assertUnlocked(orderId);
  await amendInvoice(orderId, 'Invoice cancelled');
  await archiveJob(orderId, true);
}

/**
 * Off the board and back (a swipe on the board): only a mark — the job keeps its stage, documents and
 * money, a debt still shows under Money. Reopening a closed job brings it back on the board too.
 */
export async function archiveJob(orderId: string, archived: boolean): Promise<void> {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  if (!!order.archivedAt === archived) return;
  await db.transaction('rw', db.orders, db.events, async () => {
    await db.orders.update(orderId, { archivedAt: archived ? nowIso() : undefined });
    await logEvent(orderId, archived ? 'archived' : 'unarchived', {});
  });
}

/**
 * «Машины нет» by hand (v1.52 — before, v0.70: a tab of the board): the car is not here — only asked about, or gone to come
 * back. null — it is here. 'work' and 'wait' of before v1.52 are read as nothing (domain/jobStatus.ts); setting one is not
 * offered any more. Only where the car is — the job's step, documents and money are not touched. 'here' (v1.139) — a copy whose original
 * was handed over, while the car in fact stayed.
 */
export async function setBoardStatus(orderIds: string[], status: 'request' | 'here' | null): Promise<number> {
  // null (v1.19): by its step again — the tab put by hand taken off
  const to = status ?? undefined;
  let n = 0;
  await db.transaction('rw', db.orders, db.events, async () => {
    for (const id of orderIds) {
      const order = await db.orders.get(id);
      if (!order || order.boardTab === to) continue;
      await db.orders.update(id, { boardTab: to, updatedAt: nowIso() });
      await logEvent(id, 'updated', { fields: ['boardTab'], to: status ?? 'step' });
      n++;
    }
  });
  return n;
}

/**
 * «Стоит» with its reason (v1.52, the owner: «факты + причина руками»): said over what the job's facts say now — it holds
 * while they say the same, then is over by itself; null — taken off. Returns the hold it had before (for «Отменить»).
 */
export async function setHold(orderId: string, reason: HoldReason | null, until?: string): Promise<Order['hold']> {
  const b = await loadOrderBundle(orderId);
  if (!b) throw new AppError('err.notFound');
  const before = b.order.hold;
  const now = nowIso();
  const st = statusOf({ ...b, order: { ...b.order, hold: undefined } }, now);
  const hold = reason ? { reason, at: now, on: st.kind, ...(until ? { until } : {}) } : undefined;
  await db.transaction('rw', db.orders, db.events, async () => {
    await db.orders.update(orderId, { hold, updatedAt: now });
    await logEvent(orderId, 'hold', { reason: reason ?? null, until: until ?? null });
  });
  return before;
}

/** «Отменить» of `setHold`: the hold put back as it was. */
export async function restoreHold(orderId: string, hold: Order['hold']): Promise<void> {
  await db.orders.update(orderId, { hold, updatedAt: nowIso() });
}

/** Parts of the job that are not bought yet. */
export function partsToFind(items: OrderItem[]): OrderItem[] {
  return items.filter((i) => i.kind === 'part' && !i.customerSupplied && ['draft', 'pending', 'approved'].includes(i.approvalState) && (i.procurementStatus ?? 'needed') === 'needed');
}
