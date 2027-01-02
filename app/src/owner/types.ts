/*
 * What the owner's app is given (v1.109): the garage's money as he reads it — every operation with its own facts, the cash box, who
 * owes whom. Codes and values only: the words are the page's (words.ts), in his language. Made on the garage's computer from the
 * synced records by the app's own domain code (feed.ts), so each figure is the one the manager sees. Money is integer fils.
 */

/** How an operation was paid; `you` — past the garage's cash box, by the owner's own hands; `credit` — no money moved yet. */
export type Way = 'cash' | 'card' | 'transfer' | 'cheque' | 'you' | 'credit';
export const WAYS: readonly Way[] = ['cash', 'card', 'transfer', 'cheque', 'you', 'credit'];

/** What an operation is — the owner's few kinds. */
export type Kind =
  | 'customer' // a customer paid
  | 'other_in' // other money in
  | 'from_you' // the owner gave money to the garage
  | 'expense'
  | 'salary'
  | 'debt_paid' // a debt of the garage paid back
  | 'refund' // money back to a customer
  | 'to_you' // cash handed to the owner
  | 'move' // between the cash box and the bank
  | 'fix' // a correction of the cash
  | 'credit_buy' // bought on credit
  | 'count'; // the cash box counted

export interface FeedJob {
  n: number;
  car?: string;
  plate?: string;
  /** Its customer, and their id. */
  who?: string;
  c?: string;
  /** v1.112: the car's photo at that visit (a media id), and its model's reference photo (`public/cars`) — shown where it has none. */
  pic?: string;
  model?: string;
}

export interface FeedOp {
  /** `${source}:${id}` — the same for the operation's whole life. */
  k: string;
  /** Its day, YYYY-MM-DD (Dubai). */
  d: string;
  /** HH:MM — only when it was recorded on its own day. */
  t?: string;
  /** When it was recorded (ISO). */
  at: string;
  /** Money in, money out, or none moved (bought on credit, the cash counted). */
  dir: 'in' | 'out' | 'none';
  kind: Kind;
  f: number;
  way: Way;
  /** Whom it came from or went to: a customer, a seller, an employee. */
  who?: string;
  /** The customer's id (v1.112). */
  c?: string;
  /** Bought on credit: whom the garage owes, when it is not the shop (`who`) — another one paid for it (v1.111). */
  owe?: string;
  /** What it was for, as the manager wrote it. */
  note?: string;
  /** The category's key (`Feed.cats`). */
  cat?: string;
  job?: FeedJob;
  /** The paper's positions: name, how many, the price of one without VAT. */
  lines?: [string, number, number?][];
  /** Photos of its papers, by their media ids. */
  pics?: string[];
  /** The receiver's signature. */
  sign?: string;
  /** The cash box after it. */
  after?: number;
  /** Bought on credit: what is still owed. */
  left?: number;
  /** An expense paid in parts, each its own way: what they share. */
  split?: string;
  /** Money to an employee: which kind, for which month. */
  pay?: { kind: string; month: string };
  /** v1.168: paid to him straight, and written down by himself (pay.ts): how — and he may take it back. */
  got?: 'cash' | 'transfer' | 'cheque';
  /** A prepayment, before the invoice. */
  pre?: 1;
  /** A customer's debt paid: the jobs it went to, and the invoices from before the app. */
  paid?: { jobs: { n: number; car?: string; f: number }[]; old?: number };
  /** A job's invoice now: what it came to, what is still to pay. */
  inv?: { total: number; due: number };
  /** The cash box counted: what was in it, the difference, its reason. */
  count?: { actual: number; diff: number; why?: string };
  /** Put right by the garage after the owner was told of it (the server says it, from what it told): what he was told, and when it changed. */
  was?: { f?: number; way?: Way; d?: string; /** Of a count: its difference then. */ diff?: number; at: string };
}

export interface FeedDebtJob {
  n?: number;
  car?: string;
  plate?: string;
  /** The day the debt began. */
  d: string;
  f: number;
}

export interface FeedDebtRow {
  /** A customer on account — its month (YYYY-MM); none — by the day. */
  m?: string;
  due?: string;
  f: number;
  jobs: FeedDebtJob[];
}

export interface FeedDebtor {
  id: string;
  who: string;
  f: number;
  /** Days past the furthest term. */
  late?: number;
  rows: FeedDebtRow[];
}

export interface FeedCreditor {
  id: string;
  who?: string;
  f: number;
  /** What was bought and is still owed, the oldest first: the operation's key. */
  items: { k: string; d: string; f: number; left: number; what?: string; /** The shop, when it is not he. */ shop?: string }[];
}

/** An invoice's line as it stands on the paper. */
export interface InvoiceRow {
  n: string;
  /** How many; one is not said. */
  q?: number;
  /** Its sum with VAT, its own discount taken off. */
  f: number;
  /** Work, not a part. */
  w?: 1;
  /** Its description («AFTERMARKET», a warranty). */
  x?: string;
  /** The job's part it is in, where it has several. */
  s?: string;
}

/**
 * An invoice given to a customer (v1.112, «добавь туда же доступ к выпущенным инвойсам»): what it says and how it stands. Its phones,
 * TRN and VIN are not here — they are on the paper itself, asked for when it is opened (`invoicePaper`).
 */
export interface FeedInvoice {
  id: string;
  /** Its number («INV-2026-447»), and the job's. */
  n: string;
  j: number;
  /** The day it was issued (Dubai), and the moment. */
  d: string;
  at: string;
  who?: string;
  /** The customer's id — the same as a debtor's. */
  c?: string;
  car?: string;
  plate?: string;
  pic?: string;
  model?: string;
  f: number;
  vat: number;
  paid: number;
  due: number;
  /** Paid in full · in part · not yet · closed without payment (or nothing was charged) · cancelled by a credit note, no other in its place. */
  st: 'paid' | 'part' | 'open' | 'free' | 'off';
  /** The day its debt is due. */
  by?: string;
  /** The day it was paid in full. */
  on?: string;
  /** The whole of it paid to the owner himself. */
  you?: 1;
  /** The car is still in the garage: what is left to pay is no debt yet. */
  here?: 1;
  lines: InvoiceRow[];
  /** The discount on the whole of it, with VAT (positive). */
  off?: number;
}
/** A month's invoices in short: how many, what they came to, what is still to pay; cancelled ones are in none of it. */
export interface FeedInvoiceMonth {
  m: string;
  n: number;
  f: number;
  due: number;
  /** As `FeedMonth.h`. */
  h: string;
}

export interface FeedMonth {
  m: string;
  n: number;
  in: number;
  out: number;
  /** The month's operations said in one short word: changed — asked for again. */
  h: string;
}

export interface FeedHead {
  v: 1;
  garage: string;
  owner: string;
  /** The garage's today (Dubai). */
  today: string;
  cash: { f: number; count?: { d: string; t?: string; actual: number; diff: number; why?: string; later: number } };
  /** Newest first. */
  months: FeedMonth[];
  cats: Record<string, { en: string; ru: string }>;
  /** v1.112: the invoices' months, newest first; none — a garage's server from before. */
  inv?: FeedInvoiceMonth[];
  /** v1.168: what this garage's server takes of him: `got` — «a customer paid me»; none — a server from before. */
  can?: { got?: 1 };
  debts: { toUs: { f: number; list: FeedDebtor[] }; weOwe: { f: number; list: FeedCreditor[] } };
}

/** The whole of it, as the server keeps it. */
export interface Feed {
  head: FeedHead;
  /** By month, each the oldest first. */
  ops: Record<string, FeedOp[]>;
  /** The invoices by the month they were issued in, each the oldest first. */
  inv: Record<string, FeedInvoice[]>;
}
