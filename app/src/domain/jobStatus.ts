import { quoteOut } from './autopilot';
import { isToSend, liveLines, unpriced } from './flow';
import { activeInvoice, paidNet } from './invoice';
import { isAwaitingClient } from './items';
import type { Customer, EstimateVersion, Invoice, ItemDecision, Order, OrderItem, Payment } from './types';

/*
 * «Чей ход» (v1.52, the status audit of 05/12 — https://claude.ai/artifact/2ApDGtwo4Zsh9acDs7zSVc; the owner: «статусы
 * перемещены, 80 % из них непонятные, не являются фактом»; his answers: «чего ждём и от кого», «факты + причина руками»,
 * «один порог — 1 день», «заявка и запись — одно: машины ещё нет», «компании — без согласия»). A job says one thing wherever
 * it is shown — the board, its own head, a list, a customer's card, the PC: what we wait for, from whom, since when. Read off
 * the job's facts only; by hand only «Стоит» with its reason (`Order.hold`), which leaves by itself once the facts move on.
 * The stage stays the app's own trace — its words are shown nowhere. Pure.
 */

/** Whose move it is: the manager's, the customer's, a supplier's, the mechanics'. */
export type Turn = 'me' | 'client' | 'supplier' | 'mech';

export type StatusKind =
  /** Not here yet, nothing else to wait for: the car is to come (a booking — its time). */
  | 'coming'
  /** Here, no lines yet: the mechanics look at it. */
  | 'inspect'
  /** Lines without a price, nobody asked about them. */
  | 'needPrice'
  /** Lines without a price asked of suppliers, no price came. */
  | 'waitPrice'
  /** Priced lines the customer has not been told of (a customer who is asked). */
  | 'tellPrice'
  /** A quote went: lines wait for the customer's answer. */
  | 'waitAnswer'
  /** Lines being done (agreed — or a customer who is not asked), no invoice. */
  | 'work'
  /** Invoiced, the car here, money due. */
  | 'waitPay'
  /** Paid, the car here: to be picked up. */
  | 'pickUp'
  /** Invoiced with nothing to pay (and nothing paid), the car here: to be picked up. */
  | 'ready'
  /** The customer refused everything: the car goes back. */
  | 'refused'
  /** Gone with money due — off the board, the customer's line. */
  | 'owes'
  | 'closed'
  | 'cancelled';

/** Where the car is: not here yet (a booking, a request), here, gone. */
export type Where = 'away' | 'here' | 'gone';

/** Why a job stands, said by hand (the owner's three, and «другое»). */
export type HoldReason = 'client' | 'part' | 'outside' | 'other';
export const HOLD_REASONS: HoldReason[] = ['client', 'part', 'outside', 'other'];

/** «Стоит» as kept on the job: the reason, when it was said, what the facts said then (it holds while they say the same). */
export interface Hold {
  reason: HoldReason;
  at: string;
  /** The status the facts gave when it was set — once they give another, the hold is over by itself. */
  on: StatusKind;
  /** Till a day (YYYY-MM-DD): not late before it. */
  until?: string;
}

/** The board's tabs by whose move it is, and «Машины нет». */
export type TurnTab = Turn | 'away';
export const TURN_TABS: TurnTab[] = ['me', 'client', 'supplier', 'mech', 'away'];

export const TURN_OF: Record<StatusKind, Turn | undefined> = {
  coming: 'client',
  inspect: 'mech',
  needPrice: 'me',
  waitPrice: 'supplier',
  tellPrice: 'me',
  waitAnswer: 'client',
  work: 'mech',
  waitPay: 'client',
  pickUp: 'client',
  ready: 'client',
  refused: 'client',
  owes: 'client',
  closed: undefined,
  cancelled: undefined,
};

/** The tab a reason puts a standing job in (another reason — where its facts put it). */
const HOLD_TAB: Record<HoldReason, Turn | undefined> = { client: 'client', part: 'supplier', outside: 'mech', other: undefined };

/** One threshold (the owner, 05/12: «один порог — 1 день»): waiting longer than a day since this wait began. */
export const LATE_MS = 24 * 3600_000;
/**
 * v1.139 (the audit of 30/12, №40: two cars of three were red, and red said nothing): after a day red is only what is the garage's own to
 * end now — a quote ready and not told. The rest keeps its days in grey; a day that was named and passed is red as before.
 */
const RED_AFTER_DAY: ReadonlySet<StatusKind> = new Set<StatusKind>(['tellPrice']);

/**
 * Whether a customer is asked before the work (v1.52, the owner: «компании — без согласия, частные — устно, смета в
 * WhatsApp»): a company — not, unless set; a person — asked, unless set.
 */
export type Consent = 'ask' | 'none';
export function consentOf(c: Pick<Customer, 'type' | 'consent'> | undefined): Consent {
  return c?.consent ?? (c?.type === 'company' ? 'none' : 'ask');
}

export interface StatusFacts {
  order: Pick<Order, 'stage' | 'outcome' | 'arrivedAt' | 'createdAt' | 'stageChangedAt' | 'bookedFor' | 'boardTab' | 'hold' | 'deliveredAt' | 'closedAt' | 'asks' | 'waived'> & Partial<Pick<Order, 'quoteOptions' | 'lineGroups' | 'groupOn' | 'groupsSent' | 'groupsAre'>>;
  items: OrderItem[];
  invoices: Invoice[];
  payments: Payment[];
  versions: Pick<EstimateVersion, 'id' | 'sentAt'>[];
  decisions: Pick<ItemDecision, 'itemId' | 'decision' | 'decidedAt'>[];
  /** Money still due (the invoice or the agreed lines, less what was paid). */
  dueFils: number;
  /** Whether this customer is asked before the work (`consentOf`). */
  consent: Consent;
  /** v1.139: a copy whose original was handed over — the car left with it (domain/jobCopy.ts `leftWithOriginal`). */
  carLeft?: boolean;
  now: string;
}

export interface JobStatus {
  kind: StatusKind;
  turn?: Turn;
  where: Where;
  /** How many lines it is about (a price to set, to tell), or suppliers who answered (`waitPrice`). */
  count?: number;
  /** `waitPrice`: suppliers asked. */
  of?: number;
  /** When this wait began (a booking — the time the car is due). */
  since: string;
  /** Waiting more than a day since `since` (a booking — its time passed; a hold with a day — the day passed). */
  late: boolean;
  /** «Стоит» said by hand, while the facts say what they said then. */
  hold?: Hold;
  /** Its tab on the board; none — not on the board (gone, closed). */
  tab?: TurnTab;
  /** v1.139: not here because its original's car was handed over (nobody said it by hand). */
  left?: boolean;
  /** A closed job: how it closed (v1.54, С7) — paid, let go without payment, paid to the owner; none — nothing was to be paid. */
  how?: ClosedHow;
}

export type ClosedHow = 'paid' | 'unpaid' | 'owner';

const billable = (i: OrderItem) => i.kind !== 'discount';
const earliest = (xs: (string | undefined)[]) => xs.filter((x): x is string => !!x).sort()[0];
const latest = (xs: (string | undefined)[]) => xs.filter((x): x is string => !!x).sort().at(-1);

/** Gone with its original — unless said by hand that the car stayed. */
const leftSo = (f: StatusFacts) => !!f.carLeft && f.order.stage !== 'booked' && f.order.boardTab !== 'here';

/** What the job's facts say, before any hold. */
function factStatus(f: StatusFacts): Omit<JobStatus, 'late' | 'hold' | 'tab' | 'turn'> {
  const { order: o, items } = f;
  const where: Where =
    o.stage === 'delivered' || o.stage === 'closed' || o.stage === 'cancelled' ? 'gone' : o.stage === 'booked' || o.boardTab === 'request' || leftSo(f) ? 'away' : 'here';
  const arrived = o.arrivedAt ?? o.createdAt;
  if (o.stage === 'cancelled') return { kind: 'cancelled', where, since: o.stageChangedAt };
  if (o.stage === 'closed') return { kind: 'closed', where, since: o.closedAt ?? o.stageChangedAt, how: closedHow(f) };
  if (o.stage === 'delivered') return f.dueFils > 0 ? { kind: 'owes', where, since: o.deliveredAt ?? o.stageChangedAt } : { kind: 'closed', where, since: o.deliveredAt ?? o.stageChangedAt };
  const inv = activeInvoice(f.invoices);
  if (inv) {
    if (f.dueFils > 0) return { kind: 'waitPay', where, since: inv.issuedAt };
    const paid = paidNet(f.payments) > 0;
    return { kind: paid ? 'pickUp' : 'ready', where, since: paid ? (latest(f.payments.map((p) => p.receivedAt)) ?? inv.issuedAt) : inv.issuedAt };
  }
  const live = liveLines(items).filter(billable);
  const declined = items.filter((i) => i.approvalState === 'declined' && billable(i));
  if (o.outcome === 'repair_declined' || (!live.length && declined.length))
    return { kind: 'refused', where, since: latest(f.decisions.filter((d) => d.decision === 'decline').map((d) => d.decidedAt)) ?? o.stageChangedAt };
  // The lines that go with the next quote, without a price: asked of suppliers — their move, unless a price came back.
  const noPrice = live.filter((i) => isToSend(i) && unpriced(i));
  if (noPrice.length) {
    const asks = (o.asks ?? []).filter((a) => a.items.some((id) => noPrice.some((i) => i.id === id)));
    const allAsked = noPrice.every((i) => asks.some((a) => a.items.includes(i.id)));
    const offered = noPrice.some((i) => i.offers?.some((x) => !x.na && (x.costFils ?? 0) > 0));
    if (allAsked && !offered)
      return { kind: 'waitPrice', where, count: new Set(asks.filter((a) => a.replies?.length).map((a) => a.supplierId)).size, of: new Set(asks.map((a) => a.supplierId)).size, since: earliest(asks.map((a) => a.at)) ?? arrived };
    return { kind: 'needPrice', where, count: noPrice.length, since: earliest(noPrice.map((i) => i.createdAt)) ?? arrived };
  }
  const toTell = live.filter(isToSend);
  if (toTell.length && f.consent === 'ask') return { kind: 'tellPrice', where, count: toTell.length, since: latest(toTell.map((i) => i.pricedAt ?? i.createdAt)) ?? arrived };
  const waiting = live.filter(isAwaitingClient);
  if (waiting.length) {
    const sent = earliest(f.versions.filter((v) => waiting.some((i) => i.lastVersionId === v.id)).map((v) => v.sentAt));
    return { kind: 'waitAnswer', where, count: waiting.length, since: sent ?? arrived };
  }
  const doing = live.filter((i) => i.approvalState === 'approved' || isToSend(i));
  // (v1.126, №146: agreed before the car came — it is the car we wait for, nothing is in work)
  if (doing.length && o.stage !== 'booked') {
    // In work since it was agreed (the last «yes» of a line in work), or — a customer not asked — since its first line.
    const yes = latest(f.decisions.filter((d) => d.decision === 'approve' && doing.some((i) => i.id === d.itemId)).map((d) => d.decidedAt));
    return { kind: 'work', where, since: yes ?? earliest(doing.map((i) => i.createdAt)) ?? arrived };
  }
  // Nothing here yet: a car not come — its booking; one here — the mechanics look.
  if (where === 'away' && !leftSo(f)) return { kind: 'coming', where, since: o.bookedFor ?? o.createdAt };
  return { kind: 'inspect', where, since: arrived };
}

/** How a closed job closed (v1.54, the status audit, С7): paid to the owner, let go without payment, paid; nothing to pay — none. */
function closedHow(f: StatusFacts): ClosedHow | undefined {
  if (f.order.waived) return f.order.waived.via === 'owner' ? 'owner' : 'unpaid';
  return paidNet(f.payments) > 0 ? 'paid' : undefined;
}

const hoursOf = (since: string, now: string) => Date.parse(now) - Date.parse(since);

/** The job's one status: its facts, and «Стоит» over them while they say what they said when it was set. */
export function jobStatus(f: StatusFacts): JobStatus {
  const s = factStatus(f);
  const turn = TURN_OF[s.kind];
  const onBoard = s.kind !== 'owes' && s.kind !== 'closed' && s.kind !== 'cancelled';
  const hold = onBoard && f.order.hold && f.order.hold.on === s.kind ? f.order.hold : undefined;
  const today = f.now.slice(0, 10);
  const late = hold
    ? !!hold.until && hold.until < today
    : s.kind === 'coming'
      ? !!f.order.bookedFor && f.order.bookedFor < f.now
      : (f.order.stage === 'booked' && !!f.order.bookedFor && f.order.bookedFor < f.now) ||
        // (options or groups with the customer: told — it is their answer we wait for)
        (onBoard && !leftSo(f) && RED_AFTER_DAY.has(s.kind) && !quoteOut(f.order, f.items) && hoursOf(s.since, f.now) >= LATE_MS);
  // (a copy whose car left, its invoice not paid: the customer owes it — under «Клиент», not among the cars gone)
  const tab: TurnTab | undefined = !onBoard ? undefined : s.where === 'away' && !(s.kind === 'waitPay' && leftSo(f)) ? 'away' : ((hold && HOLD_TAB[hold.reason]) ?? turn);
  return { ...s, turn, late, hold, tab, ...(s.where === 'away' && leftSo(f) ? { left: true } : {}) };
}

/** What the jobs of one list wait for: a fact, or the reason said by hand — and how many of them. */
export interface WaitPart {
  kind: StatusKind;
  hold?: HoldReason;
  n: number;
}

/**
 * v1.145 (the board's lists in the title, №10): what waits in a list, the most of it first — «сказать цену 4 · нужна цена 3». A job is counted
 * once, by what its card says (its hold over its facts). Cars not come yet say nothing by themselves: the list's own name says it.
 */
export function waitingIn(jobs: Pick<JobStatus, 'kind' | 'hold'>[]): WaitPart[] {
  const by = new Map<string, WaitPart>();
  for (const { kind, hold } of jobs) {
    const key = hold ? `hold:${hold.reason}` : kind;
    const had = by.get(key);
    if (had) had.n += 1;
    else by.set(key, { kind, ...(hold ? { hold: hold.reason } : {}), n: 1 });
  }
  const parts = [...by.values()].sort((a, b) => b.n - a.n);
  return parts.length === 1 && parts[0].kind === 'coming' && !parts[0].hold ? [] : parts;
}

/** Every line priced, the customer not told: a quote ready to go (v1.139, №6) — not one that is said to stand. */
export const quoteReady = (s: JobStatus): boolean => s.kind === 'tellPrice' && !s.hold;

/** Those ready first, each part in the order it came (the same list when there is nothing to move). */
export function readyFirst<T>(list: T[], ready: (x: T) => boolean): T[] {
  const first = list.filter(ready);
  return first.length && first.length < list.length ? [...first, ...list.filter((x) => !ready(x))] : list;
}

/** The moment a status is counted from, a hold's own when there is one. */
export const statusSince = (s: JobStatus): string => s.hold?.at ?? s.since;
