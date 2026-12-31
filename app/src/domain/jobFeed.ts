import { dubaiDate } from './dates';
import type { HistoryEntry, HistoryWhat } from './jobHistory';
import type { JobNote } from './types';

/*
 * A job's «История» as one feed (v1.108, the owner's note №121 of 22/12: «переделать дизайн истории, исходя из данных сервера, часто
 * что туда попадает»). What gets there at his garage (counted 22/12): a job's journal is 17 rows at the middle and 50 at
 * the busiest tenth — lines added, prices typed, «сделано»; the notes are one at the middle, 15 at the busiest, and three of four of
 * them are not his own words but the AI's out of the customer's chat and the suppliers' answers, photos among them. So: the newest
 * first, a day at a time; what decides something (a quote and its sum, the answer, the invoice, the money, the car's steps) and every
 * note — a row each; the little changes of a day — one row, opened by a tap; photos taken in a row — one row of pictures. And what it
 * is about — a chip. Pure; the entries themselves — domain/jobHistory.ts.
 */

/** What a thing of the feed is about — its chip. */
export type FeedKind = 'notes' | 'client' | 'suppliers' | 'garage' | 'money' | 'lines';
/** The chips in their order. */
export const FEED_KINDS: FeedKind[] = ['notes', 'client', 'suppliers', 'garage', 'money', 'lines'];

const KIND: Record<HistoryWhat, FeedKind> = {
  created: 'garage',
  booked: 'garage',
  arrived: 'garage',
  added: 'lines',
  removed: 'lines',
  withdrawn: 'lines',
  changed: 'lines',
  repriced: 'lines',
  revised: 'lines',
  answerUndone: 'client',
  answerShot: 'client',
  done: 'lines',
  undone: 'lines',
  unconfirmed: 'lines',
  confirmed: 'lines',
  quote: 'client',
  options: 'client',
  optionChosen: 'client',
  groupAdded: 'lines',
  adviceAdded: 'lines',
  draftAdded: 'lines',
  groupChosen: 'lines',
  groupRemoved: 'lines',
  groupsAre: 'lines',
  linesMoved: 'lines',
  linesCopied: 'lines',
  agreed: 'client',
  declined: 'client',
  invoice: 'money',
  invoiceChanged: 'money',
  credit: 'money',
  payment: 'money',
  prepayment: 'money',
  refund: 'money',
  debt: 'money',
  sent: 'client',
  asked: 'suppliers',
  group: 'garage',
  parts: 'suppliers',
  outsource: 'suppliers',
  supplierReturn: 'suppliers',
  discount: 'money',
  step: 'garage',
  back: 'garage',
  reopened: 'garage',
  closedUnpaid: 'money',
  closedOwner: 'money',
  repairDeclined: 'client',
  mechanic: 'garage',
  customer: 'garage',
  field: 'garage',
  copied: 'garage',
  imported: 'garage',
  obd: 'garage',
  archived: 'garage',
  unarchived: 'garage',
  locked: 'garage',
  unlocked: 'garage',
  renumbered: 'garage',
  signed: 'client',
  hold: 'garage',
  buyClient: 'client',
  buyAsked: 'garage',
  ownerShown: 'garage',
  buyOk: 'garage',
  buyOkOff: 'garage',
  shopAsked: 'suppliers',
  shopSaid: 'suppliers',
  claim: 'client',
};

/** What decides something — always a row of its own; the rest are the little changes of the day. */
const KEY: ReadonlySet<HistoryWhat> = new Set<HistoryWhat>([
  'created',
  'booked',
  'arrived',
  'quote',
  'options',
  'optionChosen',
  'agreed',
  'declined',
  'invoice',
  'invoiceChanged',
  'credit',
  'payment',
  'prepayment',
  'refund',
  'debt',
  'sent',
  'asked',
  'supplierReturn',
  'discount',
  'step',
  'reopened',
  'closedUnpaid',
  'closedOwner',
  'repairDeclined',
  'signed',
  'hold',
  'buyClient',
  'answerShot',
  'buyAsked',
  'ownerShown',
  'buyOk',
  'buyOkOff',
  'shopSaid',
  'claim',
]);

export function kindOfEntry(e: Pick<HistoryEntry, 'what' | 'word'>): FeedKind {
  // A report to the customer's own group is about the customer; to the work group, to the wash — the garage's.
  return e.what === 'group' && e.word === 'client' ? 'client' : KIND[e.what];
}
/** A row of its own? (The lines «Готово» agreed by itself go with its invoice — a little thing.) */
export function isKey(e: Pick<HistoryEntry, 'what' | 'word' | 'via' | 'from' | 'to'>): boolean {
  if (e.what === 'agreed' && e.via === 'at_invoice') return false;
  // v1.110 (D5): the time promised to the customer, his booking — from when to when.
  if (e.what === 'field') return (e.word === 'due' || e.word === 'booking') && !!(e.from || e.to);
  return KEY.has(e.what) || (e.what === 'group' && e.word === 'client');
}
export function kindOfNote(n: Pick<JobNote, 'ai' | 'said' | 'rating'>): FeedKind {
  if (n.said) return 'suppliers';
  if (n.rating || n.ai?.from === 'client') return 'client';
  return n.ai ? 'garage' : 'notes';
}

export type FeedItem =
  | { k: 'entry'; id: string; at: string; e: HistoryEntry }
  /** `shots` — the photos sent with it (the AI keeps a chat's photos as answers to the note it wrote of them). */
  | { k: 'note'; id: string; at: string; n: JobNote; shots?: JobNote[] }
  /** Photos and videos taken one after another: the oldest first (as they were taken). */
  | { k: 'shots'; id: string; at: string; notes: JobNote[] }
  /** The little changes: the newest first; `fold` — in one row, opened by a tap. */
  | { k: 'small'; id: string; at: string; list: HistoryEntry[]; fold: boolean };

export interface FeedDay {
  day: string;
  items: FeedItem[];
}

/** Photos this close in time are one row of pictures. */
const SHOTS_MIN = 10;
/** So few little changes are shown as they are — a fold would take the same room. */
const FEW = 2;

const minutes = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 60_000;
/** Whose photo: the manager's own, or out of a chat the AI read. */
const source = (n: JobNote) => n.ai?.from ?? 'own';
/** A photo or a video to look at (a round video stands by itself, with its title). */
const isPicture = (n: JobNote) => (n.kind === 'photo' || n.kind === 'video') && !!n.mediaId && !n.round;
/** With nothing said to it: it can stand in a row with the ones taken beside it. */
const isShot = (n: JobNote) => isPicture(n) && !n.text?.trim() && !n.replyTo;

/** The feed: days from the newest, in each the newest first; the day's little changes last. `only` — one chip's things. */
export function jobFeed(notes: JobNote[], history: HistoryEntry[], only?: FeedKind): FeedDay[] {
  const things: { at: string; n?: JobNote; e?: HistoryEntry }[] = [];
  // The photos sent with a note stand under it, not as rows of their own.
  const byId = new Map(notes.map((n) => [n.id, n]));
  const under = new Map<string, JobNote[]>();
  for (const n of notes) {
    const to = n.replyTo ? byId.get(n.replyTo) : undefined;
    if (to && n.ai && isPicture(n) && source(to) === source(n)) under.set(to.id, [...(under.get(to.id) ?? []), n]);
    else if (!only || kindOfNote(n) === only) things.push({ at: n.createdAt, n });
  }
  for (const e of history) if (!only || kindOfEntry(e) === only) things.push({ at: e.at, e });
  // (one moment: what happened first, the note about it after — so the note is above)
  things.sort((a, b) => b.at.localeCompare(a.at) || Number(!!b.n) - Number(!!a.n));
  const days: FeedDay[] = [];
  const small = new Map<string, HistoryEntry[]>();
  for (const { at, n, e } of things) {
    const day = dubaiDate(at);
    let d = days[days.length - 1];
    if (d?.day !== day) days.push((d = { day, items: [] }));
    const last = d.items[d.items.length - 1];
    if (e && isKey(e)) d.items.push({ k: 'entry', id: e.id, at, e });
    else if (e && only) {
      // One chip's: its little changes where they were, none folded.
      if (last?.k === 'small') last.list.push(e);
      else d.items.push({ k: 'small', id: e.id, at, list: [e], fold: false });
    } else if (e) small.set(day, [...(small.get(day) ?? []), e]);
    else if (n && isShot(n)) {
      if (last?.k === 'shots' && source(last.notes[0]) === source(n) && minutes(last.notes[0].createdAt, n.createdAt) <= SHOTS_MIN) last.notes.unshift(n);
      else d.items.push({ k: 'shots', id: n.id, at, notes: [n] });
    } else if (n) {
      const shots = under.get(n.id)?.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      d.items.push({ k: 'note', id: n.id, at, n, ...(shots ? { shots } : {}) });
    }
  }
  for (const d of days) {
    const list = small.get(d.day);
    if (list) d.items.push({ k: 'small', id: `small-${d.day}`, at: list[0].at, list, fold: list.length > FEW });
  }
  return days;
}

/** How many things each chip has. */
export function feedCounts(notes: JobNote[], history: HistoryEntry[]): Map<FeedKind, number> {
  const out = new Map<FeedKind, number>();
  const add = (k: FeedKind) => out.set(k, (out.get(k) ?? 0) + 1);
  notes.forEach((n) => add(kindOfNote(n)));
  history.forEach((e) => add(kindOfEntry(e)));
  return out;
}

/** What a day's little changes come to: lines added, changed, done — and the rest. */
export function smallSums(list: HistoryEntry[]): { added: number; changed: number; done: number; other: number } {
  const out = { added: 0, changed: 0, done: 0, other: 0 };
  for (const e of list) {
    if (e.what === 'added') out.added += Math.max(1, e.names?.length ?? 1);
    else if (e.what === 'changed' || e.what === 'repriced') out.changed += 1;
    else if (e.what === 'done') out.done += Math.max(1, e.names?.length ?? 1);
    else out.other += 1;
  }
  return out;
}
