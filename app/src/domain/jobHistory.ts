import { itemAmounts, lineName } from './items';
import { ownerWayOf } from './ledger';
import { shownQuote } from './wholeQuote';
import type { ByOwner, Debt, EstimateVersion, Invoice, ItemDecision, MessageLog, Order, OrderEvent, OrderItem, Payment, ProcurementStatus, Stage } from './types';

/**
 * The job's history (v1.35, the owner: «заменить заметки в заказах на значения истории — там по времени расписано каждое
 * происшедшее касательно этого заказа: в какое время добавили позиции, изменили, отправили инвойс, добавили цены, изменили
 * цены… но чтобы продолжался функционал заметки как раньше»): what happened on a job, in time, out of what the job keeps —
 * the journal (`events`) and the records that say when they were made (the quotes sent, the customer's answers, the
 * invoices, the payments, the messages, the suppliers asked). Old jobs get theirs too: nothing is written for it. The notes
 * stay the notes; the screen puts both on one line of time (features/job/History.tsx).
 *
 * What a record already says is not said again by its journal line (`version_sent`, `decision`, `invoice`, `credit_note`,
 * `payment`, `debt`, `message`): the record has the figures, and a payment deleted since is gone from the history too.
 * Close repeats read as one: lines added within minutes of each other — one «Добавлено», a line's changes in a row — one
 * from → to (put back as it was — nothing).
 */

/** A line's figure or word changed (`line_changed` in the journal, written by services/estimate.ts `updateItem`). */
export interface LineChange {
  itemId: string;
  /** Its name, as it is after the change. */
  title: string;
  /** The line's total with VAT — what the customer pays for it. */
  price?: [number, number];
  /** The purchase price of one, without VAT (none — not known). */
  cost?: [number | undefined, number | undefined];
  qty?: [number, number];
  name?: [string, string];
  detail?: [string | undefined, string | undefined];
  /** Its supplier (an id of `suppliers`). */
  supplier?: [string | undefined, string | undefined];
  /** Not typed by a person: a supplier's answer (`who`), the garage's history, the stock, the AI. */
  by?: 'reply' | 'history' | 'stock' | 'ai';
  who?: string;
}

const FIELDS = ['price', 'cost', 'qty', 'name', 'detail', 'supplier'] as const;
type Field = (typeof FIELDS)[number];

const nameOf = (i: Pick<OrderItem, 'titleEn' | 'titleRu' | 'kind'>) => lineName(i.titleEn || i.titleRu || '', i.kind);
const same = (a: unknown, b: unknown) => (a ?? '') === (b ?? '');

/**
 * What changed on a line between two states of it — the figures and words a person sees and the history says; nothing (the
 * labour charge's own bookkeeping, a photo, a mark) — undefined.
 */
export function lineChangeOf(before: OrderItem, after: OrderItem): LineChange | undefined {
  const c: LineChange = { itemId: before.id, title: nameOf(after) || nameOf(before) };
  const p0 = itemAmounts(before).gross;
  const p1 = itemAmounts(after).gross;
  if (p0 !== p1) c.price = [p0, p1];
  if (!same(before.costPriceFils || undefined, after.costPriceFils || undefined)) c.cost = [before.costPriceFils || undefined, after.costPriceFils || undefined];
  if (before.qty !== after.qty) c.qty = [before.qty, after.qty];
  if (nameOf(before) !== nameOf(after)) c.name = [nameOf(before), nameOf(after)];
  if (!same(before.detail, after.detail)) c.detail = [before.detail || undefined, after.detail || undefined];
  if (!same(before.supplierId, after.supplierId)) c.supplier = [before.supplierId || undefined, after.supplierId || undefined];
  if (!FIELDS.some((f) => c[f])) return undefined;
  if (after.costBy && !same(JSON.stringify(after.costBy), JSON.stringify(before.costBy ?? ''))) {
    c.by = 'reply';
    if (after.costBy.who) c.who = after.costBy.who;
  } else if (after.costFrom && !same(JSON.stringify(after.costFrom), JSON.stringify(before.costFrom ?? ''))) c.by = 'history';
  else if (after.fromStock && !same(JSON.stringify(after.fromStock), JSON.stringify(before.fromStock ?? ''))) c.by = 'stock';
  else if (after.costAi && !before.costAi) c.by = 'ai';
  return c;
}

export type HistoryWhat =
  | 'created'
  | 'booked'
  | 'arrived'
  | 'added'
  | 'removed'
  | 'withdrawn'
  | 'changed'
  | 'repriced'
  | 'revised'
  /** v1.110: a customer's answer taken back («Отменить»). */
  | 'answerUndone'
  | 'answerShot'
  | 'done'
  | 'undone'
  | 'unconfirmed'
  | 'confirmed'
  | 'quote'
  | 'options'
  | 'optionChosen'
  | 'groupAdded'
  | 'adviceAdded'
  | 'draftAdded'
  | 'groupChosen'
  | 'groupRemoved'
  | 'groupsAre'
  | 'linesMoved'
  | 'linesCopied'
  | 'agreed'
  | 'declined'
  | 'invoice'
  | 'invoiceChanged'
  | 'credit'
  | 'payment'
  | 'prepayment'
  | 'refund'
  | 'debt'
  | 'sent'
  | 'asked'
  | 'group'
  | 'parts'
  | 'outsource'
  | 'supplierReturn'
  | 'discount'
  | 'step'
  | 'back'
  | 'reopened'
  | 'closedUnpaid'
  | 'closedOwner'
  | 'repairDeclined'
  | 'mechanic'
  | 'customer'
  | 'field'
  | 'copied'
  | 'imported'
  | 'obd'
  | 'archived'
  | 'unarchived'
  | 'locked'
  | 'unlocked'
  | 'renumbered'
  | 'signed'
  | 'hold'
  // v1.111 (№128): the purchase confirmed — the customer's screenshot, the owner asked, his yes, that taken back
  | 'buyClient'
  | 'buyAsked'
  | 'ownerShown'
  | 'buyOk'
  | 'buyOkOff'
  // v1.113: an old price asked again of a shop; what a shop answered (the price holds, when it comes, how many days to return it)
  | 'shopAsked'
  | 'shopSaid'
  | 'claim';

/** What a message to the customer was about (its template). */
export type SentWhat = 'quote' | 'invoice' | 'options' | 'report' | 'service' | 'reminder' | 'other';

export interface HistoryEntry {
  id: string;
  at: string;
  what: HistoryWhat;
  /** The lines (or suppliers, mechanics) it is about, by name. */
  names?: string[];
  /** A sum it is about, with VAT (fils). */
  fils?: number;
  /** A word that goes with it: a stage, a way of paying, a status of a part, a message's template, a field… */
  word?: string;
  /** v1.168: paid to the owner straight, by his own word — how. */
  ownerWay?: ByOwner['way'];
  /** A number or day that goes with it: an invoice's number, a quote's, the job's copy, a due day… */
  ref?: string;
  /** Before and after (a new price, a number). */
  from?: number | string;
  to?: number | string;
  /** A line's change, merged with the next ones of the same line. */
  change?: LineChange;
  /** Who said it: the customer in person, a channel. */
  via?: string;
  /** v1.111: how many parts it is about. */
  count?: number;
  /** v1.113: within how many days the shop takes it back; 0 — it does not. */
  days?: number;
  /** v1.111: the screenshots kept with it — a tap opens them. */
  mediaIds?: string[];
  /** The customer's own words with his answer (v1.110, the calm-decisions audit, D4) — kept with the decision. */
  said?: string;
}

export interface HistoryInput {
  order: Pick<Order, 'id' | 'createdAt' | 'removedLines' | 'asks' | 'waSent'>;
  items: OrderItem[];
  events: OrderEvent[];
  versions: EstimateVersion[];
  decisions: ItemDecision[];
  invoices: Invoice[];
  payments: Payment[];
  debts: Debt[];
  messages: MessageLog[];
  /** Suppliers and mechanics by id → name (those not known are left out). */
  suppliers?: ReadonlyMap<string, string>;
  people?: ReadonlyMap<string, string>;
  /**
   * v1.52: whether the customer is asked (domain/jobStatus.ts `consentOf`). The lines «Готово» agreed at the invoice are
   * «согласовано устно при выписке» for one who is asked; for one who is not (a company) — nothing: nobody was asked.
   */
  consent?: 'ask' | 'none';
}

/** The customer's words out of a decision's note («WhatsApp 12:40: «ok, go ahead»» — services/customerReply.ts); no such words — none. */
export const saidOf = (note?: string): string | undefined => /^WhatsApp \d{1,2}:\d{2}: «([\s\S]*)»(?: \(voice\))?$/.exec(note ?? '')?.[1]?.trim() || undefined;

/** Entries this close in time read as one (minutes). */
const RUN_MIN = 10;

const RECORD_SAYS = new Set(['version_sent', 'decision', 'invoice', 'invoice_changed', 'credit_note', 'payment', 'debt', 'message', 'intake_saved', 'b_resolved', 'return_terms']);
/** The steps the history says: the car came, ready, handed over, closed, cancelled (the rest follow the quote and the answers). */
const SAID_STEPS: Partial<Record<Stage, string>> = { ready: 'ready', delivered: 'delivered', closed: 'closed', cancelled: 'cancelled' };
const ORDER_FIELDS: Record<string, string> = { complaint: 'complaint', promisedReadyAt: 'due', bookedFor: 'booking', day: 'day', docLanguage: 'lang' };

const minutes = (a: string, b: string) => Math.abs(Date.parse(b) - Date.parse(a)) / 60_000;
const str = (x: unknown): string | undefined => (typeof x === 'string' && x.trim() ? x : undefined);
const ids = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string' && !!v) : []);
const num = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) ? x : undefined);
/** A pair from the journal (synced through JSON: undefined comes back as null). */
const pair = <T>(x: unknown): [T | undefined, T | undefined] | undefined =>
  Array.isArray(x) && x.length === 2 ? [(x[0] ?? undefined) as T | undefined, (x[1] ?? undefined) as T | undefined] : undefined;

export function sentWhatOf(template: string): SentWhat {
  if (template === 'estimate' || template === 'supplement' || template === 'A' || template === 'B') return 'quote';
  if (template === 'carReady' || template === 'documents' || template === 'paymentReminder' || template === 'invoice') return 'invoice';
  if (template === 'options' || template === 'quoteOptions') return 'options';
  if (template === 'report' || template === 'evidence') return 'report';
  if (template === 'serviceNotice' || template === 'service') return 'service';
  if (/remind|followUp|declined|booked|mulkiya|pickUp/i.test(template)) return 'reminder';
  return 'other';
}

/** The job's history, oldest first. */
export function buildHistory(input: HistoryInput): HistoryEntry[] {
  const { order, items, versions, decisions, invoices, payments, debts, messages } = input;
  const names = new Map<string, string>();
  for (const r of order.removedLines ?? []) names.set(r.item.id, nameOf(r.item));
  for (const i of items) names.set(i.id, nameOf(i));
  const lineOf = (id: unknown, title?: unknown) => (str(title) ? lineName(str(title)!) : typeof id === 'string' ? names.get(id) : undefined);
  const out: HistoryEntry[] = [];
  const put = (e: HistoryEntry) => out.push(e);

  // v1.52.1 (the status audit, С4): «Получено» / «Установлено» the app set by itself — with «Сделано» or «Готово», in the same
  // moment (69 of 86 «Получено» in the garage's base) — is not said: nobody received anything then.
  const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= 5000;
  const doneAt = input.events.filter((e) => e.type === 'done' || e.type === 'invoice');
  const byItself = (e: OrderEvent, p: Record<string, unknown>) =>
    (p.status === 'received' || p.status === 'installed') && doneAt.some((d) => near(d.at, e.at) && (d.type === 'invoice' || (d.payload as Record<string, unknown> | undefined)?.itemId === p.itemId));

  // The journal.
  let created = false;
  for (const e of input.events) {
    if (RECORD_SAYS.has(e.type)) continue;
    const p = (e.payload ?? {}) as Record<string, unknown>;
    const base = { id: e.id, at: e.at };
    const one = (what: HistoryWhat, extra: Partial<HistoryEntry> = {}) => put({ ...base, what, ...extra });
    const line = lineOf(p.itemId, p.title);
    switch (e.type) {
      case 'created': {
        created = true;
        const copy = str(p.copyOf);
        one(p.stage === 'booked' ? 'booked' : 'created', copy ? { word: 'copy' } : p.warrantyOf ? { word: 'warranty' } : {});
        break;
      }
      case 'item_added':
        if (line) one('added', { names: [line], ...(num(p.fils) ? { fils: num(p.fils) } : {}) });
        break;
      case 'items_removed':
      case 'items_withdrawn': {
        const list = String(p.titles ?? '')
          .split(', ')
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s) => lineName(s));
        one(e.type === 'items_removed' ? 'removed' : 'withdrawn', list.length ? { names: list } : { fils: num(p.count) });
        break;
      }
      case 'line_changed': {
        const c = lineChangeFrom(p);
        if (c) one('changed', { change: c, names: [c.title] });
        break;
      }
      case 'price_changed':
        if (line) one('repriced', { names: [line], from: num(p.from), to: num(p.to) });
        break;
      case 'item_revised':
        if (line) one('revised', { names: [line] });
        break;
      case 'answer_undone':
        one('answerUndone');
        break;
      case 'done':
      case 'undone':
        if (line) one(e.type, { names: [line] });
        break;
      case 'lines_unconfirmed':
      case 'lines_confirmed':
        one(e.type === 'lines_unconfirmed' ? 'unconfirmed' : 'confirmed', { fils: num(p.n) });
        break;
      case 'quote_options_sent':
        one('options', { fils: num(p.options) });
        break;
      // v1.45.1: every group to the customer at once — as the options went
      case 'line_groups_sent':
        one('options', { fils: num(p.n) });
        break;
      case 'quote_option_chosen':
        one('optionChosen');
        break;
      // v1.45 (#40): the job's groups of lines
      case 'line_group_added':
        one('groupAdded', { ref: String(num(p.n) ?? '') });
        break;
      // v1.63: the job's recommendations made
      case 'advice_added':
        one('adviceAdded');
        break;
      // v1.108: the manager's draft made
      case 'draft_added':
        one('draftAdded');
        break;
      case 'line_group_chosen':
        one('groupChosen', { word: str(p.name) });
        break;
      // v1.56: the groups are the job's parts (additions) or alternatives
      case 'line_groups_are':
        one('groupsAre', { word: str(p.are) });
        break;
      case 'line_group_removed':
        one('groupRemoved', { word: str(p.name) });
        break;
      case 'lines_moved':
      case 'lines_copied':
        one(e.type === 'lines_moved' ? 'linesMoved' : 'linesCopied', { fils: num(p.n), word: str(p.name) });
        break;
      case 'procurement':
        if (byItself(e, p)) break;
        if (line) one('parts', { names: [line], word: p.back ? 'back' : p.status === 'stock' ? 'stock' : (str(p.status) as ProcurementStatus | undefined) });
        break;
      case 'outsource':
        if (line && p.state !== 'none') one('outsource', { names: [line], word: str(p.state) });
        break;
      case 'supplier_return':
        if (line) one('supplierReturn', { names: [line] });
        break;
      case 'discount': {
        const pct = num(p.pct);
        one('discount', pct ? { word: `${pct / 100} %` } : { fils: num(p.amount) });
        break;
      }
      case 'stage': {
        const from = str(p.from) as Stage | undefined;
        const to = str(p.to) as Stage | undefined;
        if (!to) break;
        if (p.backward) one('back', { word: to });
        else if (from === 'booked') one('arrived');
        else if (SAID_STEPS[to]) one('step', { word: SAID_STEPS[to] });
        break;
      }
      case 'reopened': {
        // v1.104.1 (замечание №104): a car gone with money owed back in work — and that taken back by «Отменить».
        const from = str(p.from);
        const to = str(p.to);
        const word = !p.undo && from === 'delivered' ? 'work' : p.undo && to === 'delivered' && from !== 'closed' && from !== 'cancelled' ? 'gone' : undefined;
        one('reopened', word ? { word } : {});
        break;
      }
      // «Стоит» said or taken off by hand (v1.52).
      case 'hold':
        one('hold', { word: str(p.reason) ?? 'off' });
        break;
      // v1.111 (№128): the customer → the owner → the shop (domain/buyOk.ts)
      // v1.153 (№20): the job shown to the owner to check — with the profit he saw
      case 'owner_shown':
        one('ownerShown', { fils: num(p.profitFils), via: str(p.via) });
        break;
      case 'buy_asked':
      case 'buy_ok': {
        const n = Array.isArray(p.lines) ? p.lines.length : undefined;
        const shots = ids(p.mediaIds);
        one(e.type === 'buy_ok' ? 'buyOk' : 'buyAsked', { ...(n ? { count: n } : {}), fils: num(p.sumFils), word: str(p.pay), via: str(e.type === 'buy_ok' ? p.by : p.via), ...(shots.length ? { mediaIds: shots } : {}) });
        break;
      }
      case 'buy_ok_off':
        one('buyOkOff');
        break;
      // v1.131 (№153): the customer's answer in the chat, photographed by itself
      case 'answer_shot':
        one('answerShot', { names: ids(p.itemIds).flatMap((id) => names.get(id) ?? []), mediaIds: ids(p.mediaIds) });
        break;
      case 'buy_client':
        one('buyClient', { names: ids(p.itemIds).flatMap((id) => names.get(id) ?? []), mediaIds: ids(p.mediaIds) });
        break;
      case 'shop_asked':
        one('shopAsked', { names: ids(p.itemIds).flatMap((id) => names.get(id) ?? []), word: str(p.who) });
        break;
      case 'shop_said':
        one('shopSaid', { names: ids(p.itemIds).flatMap((id) => names.get(id) ?? []), word: str(p.who), ...(p.still ? { via: 'still' } : {}), ...(num(p.returnDays) !== undefined ? { days: num(p.returnDays) } : {}), ...(str(p.when) ? { to: str(p.when) } : {}) });
        break;
      case 'closed_unpaid':
      case 'closed_owner':
        one(e.type === 'closed_owner' ? 'closedOwner' : 'closedUnpaid', { fils: num(p.fils) });
        break;
      case 'repair_declined':
        one('repairDeclined');
        break;
      case 'mechanic': {
        const ids = Array.isArray(p.employeeIds) ? (p.employeeIds as unknown[]).filter((x): x is string => typeof x === 'string') : [];
        one('mechanic', { names: ids.map((id) => input.people?.get(id)).filter((x): x is string => !!x) });
        break;
      }
      case 'customer_changed':
        one('customer');
        break;
      case 'updated': {
        const fields = Array.isArray(p.fields) ? (p.fields as unknown[]).map(String) : [];
        // The quantity put right (services/flow.ts setLineQty): a line's change.
        if (fields.includes('qty') && typeof p.itemId === 'string') {
          const from = num(p.from);
          const to = num(p.to);
          if (line && from !== undefined && to !== undefined) one('changed', { names: [line], change: { itemId: p.itemId, title: line, qty: [from, to] } });
          break;
        }
        // The promised time, the booking: from when to when (v1.110, D5; older entries say only that it changed).
        const moved = (p.moved ?? {}) as Record<string, unknown>;
        for (const f of fields) {
          if (!ORDER_FIELDS[f]) continue;
          const m = Array.isArray(moved[f]) ? (moved[f] as unknown[]) : [];
          one('field', { id: `${e.id}:${f}`, word: ORDER_FIELDS[f], ...(f === 'day' && str(p.day) ? { ref: str(p.day) } : {}), ...(str(m[0]) ? { from: str(m[0]) } : {}), ...(str(m[1]) ? { to: str(m[1]) } : {}) });
        }
        break;
      }
      case 'copied':
        one('copied', { ref: p.number !== undefined ? String(p.number) : undefined });
        break;
      case 'doc_imported':
        one('imported', { ref: str(p.number) });
        break;
      case 'obd_imported':
        one('obd', { ref: str(p.codes) });
        break;
      case 'archived':
      case 'unarchived':
      case 'locked':
      case 'unlocked':
        one(e.type);
        break;
      case 'renumbered':
        one('renumbered', { from: num(p.from), to: num(p.to) });
        break;
      case 'intake_signed':
      case 'handover_signed':
        one('signed', { word: e.type === 'intake_signed' ? 'intake' : 'handover' });
        break;
      case 'claim':
      case 'incident':
      case 'warranty_order':
        one('claim', { word: e.type });
        break;
      default:
        break;
    }
  }
  // A job made before the journal said so (carried over, very old): its start is its record's.
  if (!created && order.createdAt) put({ id: `${order.id}:created`, at: order.createdAt, what: 'created' });

  // The quotes sent (a price agreed in person is the answer's, a new price agreed — the journal's `price_changed`).
  for (const v of versions) {
    if (v.kind === 'price_change' || v.sentVia === 'in_person' || v.sentVia === 'limit' || v.sentVia === 'b_preapproved') continue;
    put({ id: v.id, at: v.sentAt, what: 'quote', ref: String(v.number), fils: shownQuote(v).fixedGross, via: v.sentVia });
  }
  // The yes a screenshot shows is the screenshot's own row (v1.111): kept a moment after his answer was written — not said twice.
  const shown = input.events.filter((e) => e.type === 'buy_client').map((e) => ({ at: e.at, ids: new Set(ids(e.payload?.itemIds)) }));
  const onShot = (d: ItemDecision) => d.decision === 'approve' && d.via === 'messenger' && shown.some((s) => s.ids.has(d.itemId) && s.at >= d.decidedAt && minutes(s.at, d.decidedAt) <= 1);
  // The customer's answers: one entry for the lines answered so at once.
  const answers = new Map<string, HistoryEntry>();
  // Its lines named in the job's order.
  const place = new Map(items.map((i, k) => [i.id, k]));
  const rank = (id: string) => place.get(id) ?? items.length;
  for (const d of [...decisions].sort((a, b) => a.decidedAt.slice(0, 16).localeCompare(b.decidedAt.slice(0, 16)) || rank(a.itemId) - rank(b.itemId) || a.decidedAt.localeCompare(b.decidedAt))) {
    if (d.decision !== 'approve' && d.decision !== 'decline') continue;
    // Agreed by «Готово» at the invoice (v1.52): a company's — nobody was asked; a person's — verbally, at the invoice.
    if (d.atInvoice && input.consent === 'none') continue;
    if (onShot(d)) continue;
    const via = d.atInvoice ? 'at_invoice' : d.via;
    const key = `${d.versionId}|${d.decision}|${via}|${d.decidedAt.slice(0, 16)}`;
    const name = names.get(d.itemId);
    const was = answers.get(key);
    if (was) {
      if (name && !was.names!.includes(name)) was.names!.push(name);
      continue;
    }
    const e: HistoryEntry = { id: d.id, at: d.decidedAt, what: d.decision === 'approve' ? 'agreed' : 'declined', names: name ? [name] : [], via, ...(saidOf(d.note) ? { said: saidOf(d.note) } : {}) };
    answers.set(key, e);
    put(e);
  }
  for (const inv of invoices) {
    // Changed in place (v1.107): its issue says what it was issued with, each change — the total before and after.
    const first = inv.edits?.[0]?.was;
    put({ id: inv.id, at: first?.issuedAt ?? inv.issuedAt, what: inv.type === 'credit_note' ? 'credit' : 'invoice', ref: inv.number, fils: first?.totalFils ?? inv.totalFils });
    (inv.edits ?? []).forEach((e, k, all) => put({ id: `${inv.id}:e${k + 1}`, at: e.at, what: 'invoiceChanged', ref: inv.number, from: e.was.totalFils, to: all[k + 1]?.was.totalFils ?? inv.totalFils }));
  }
  for (const p of payments) put({ id: p.id, at: p.receivedAt, what: p.kind, fils: p.amountFils, word: p.method, ...ownerWayOf(p) });
  for (const d of debts) put({ id: d.id, at: d.signedAt, what: 'debt', fils: d.amountFils, ref: d.dueDate });
  // What went to the customer. A quote's message is its quote's entry (sent with it).
  const quoteTimes = out.filter((e) => e.what === 'quote' || e.what === 'options').map((e) => e.at);
  for (const m of messages) {
    const what = sentWhatOf(m.template);
    if ((what === 'quote' || what === 'options') && quoteTimes.some((at) => minutes(at, m.createdAt) <= RUN_MIN)) continue;
    put({ id: m.id, at: m.createdAt, what: 'sent', word: what, via: m.channel });
  }
  // The suppliers asked for prices; the groups told.
  for (const a of order.asks ?? []) {
    if (a.via === 'chat') continue;
    const who = input.suppliers?.get(a.supplierId);
    put({ id: a.id, at: a.at, what: 'asked', names: who ? [who] : [], fils: a.items.length });
  }
  for (const w of order.waSent ?? []) put({ id: `${order.id}:wa:${w.key}`, at: w.at, what: 'group', word: w.kind });

  // A record carried over without its time has no place in time: left out.
  return merged(out.filter((e) => typeof e.at === 'string' && !!e.at).sort((a, b) => a.at.localeCompare(b.at)));
}

/** A line's change out of its journal line. */
function lineChangeFrom(p: Record<string, unknown>): LineChange | undefined {
  if (typeof p.itemId !== 'string') return undefined;
  const c: LineChange = { itemId: p.itemId, title: lineName(str(p.title) ?? '') };
  for (const f of FIELDS) {
    const v = pair<never>(p[f]);
    if (v && !same(v[0], v[1])) (c as unknown as Record<Field, unknown>)[f] = v;
  }
  if (p.by === 'reply' || p.by === 'history' || p.by === 'stock' || p.by === 'ai') c.by = p.by;
  if (str(p.who)) c.who = str(p.who);
  return FIELDS.some((f) => c[f]) ? c : undefined;
}

/** Lines done and their parts' steps come in a burst (one «Готово» marks each line: received, done, the next one…). */
const BURST: ReadonlySet<HistoryWhat> = new Set(['done', 'parts']);

/**
 * Close repeats as one, at the first one's time: added lines, the suppliers asked at once, one line's changes in a row; lines done
 * and a part's same step — across each other too (a burst).
 */
function merged(list: HistoryEntry[]): HistoryEntry[] {
  const out: HistoryEntry[] = [];
  const join = (into: HistoryEntry, e: HistoryEntry) => {
    into.names = [...(into.names ?? []), ...(e.names ?? []).filter((n) => !into.names?.includes(n))];
  };
  for (const e of list) {
    const last = out[out.length - 1];
    const near = !!last && minutes(last.at, e.at) <= RUN_MIN;
    if (near && last.what === e.what && (e.what === 'added' || e.what === 'asked' || e.what === 'removed')) {
      join(last, e);
      if (e.what === 'added') last.fils = undefined;
      else if (e.what === 'asked') last.fils = Math.max(last.fils ?? 0, e.fils ?? 0);
      continue;
    }
    // The promised time moved twice in a row (a tap, another tap, «Отменить»): from the first to the last; back as it was — not said.
    if (near && last.what === 'field' && e.what === 'field' && last.word === e.word && (last.from || last.to) && (e.from || e.to)) {
      last.to = e.to;
      if (last.from === last.to) out.pop();
      continue;
    }
    if (BURST.has(e.what)) {
      let into: HistoryEntry | undefined;
      for (let k = out.length - 1; k >= 0 && BURST.has(out[k].what) && minutes(out[k].at, e.at) <= RUN_MIN; k--) {
        if (out[k].what === e.what && out[k].word === e.word) {
          into = out[k];
          break;
        }
      }
      if (into) {
        join(into, e);
        continue;
      }
    }
    if (near && last.what === 'changed' && e.what === 'changed' && last.change && e.change && last.change.itemId === e.change.itemId) {
      last.change = joined(last.change, e.change);
      last.names = [last.change.title];
      if (!FIELDS.some((f) => last.change![f])) out.pop();
      continue;
    }
    out.push({ ...e, ...(e.names ? { names: [...e.names] } : {}) });
  }
  return out;
}

/** Two changes of one line in a row: from the first's «from» to the second's «to»; put back as it was — not said. */
function joined(a: LineChange, b: LineChange): LineChange {
  const c: LineChange = { itemId: a.itemId, title: b.title || a.title };
  for (const f of FIELDS) {
    const x = a[f] as [unknown, unknown] | undefined;
    const y = b[f] as [unknown, unknown] | undefined;
    const v: [unknown, unknown] | undefined = x && y ? [x[0], y[1]] : (x ?? y);
    if (v && !same(v[0], v[1])) (c as unknown as Record<Field, unknown>)[f] = v;
  }
  const by = b.by ?? a.by;
  if (by) c.by = by;
  const who = b.by ? b.who : a.who;
  if (who) c.who = who;
  return c;
}
