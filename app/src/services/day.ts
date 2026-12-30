import { db } from '../db/db';
import { wholeTable } from './tableCache';
import { onTables } from '../db/onTables';
import { nowIso } from '../domain/dates';
import type { Customer, NewsRow, OrderItem, Reminder, Settings, Supplier, Todo, Vehicle } from '../domain/types';
import { unseenNews } from './news';
import { loadRowBundles, type OrderBundle } from './orders';
import { openReminders } from './reminders';
import { getSettings } from './settings';
import { loadPast } from './today';
import { openTodos } from './todos';

/*
 * The day as it is now (v1.82) — what «Зам» (services/zam.ts), the whole list («Все дела») and the phone's plan of notifications
 * (services/notify.ts) all read: the jobs on the board, the jobs that left, the reminders, the things to do, the news not seen.
 * Read once for them all: kept until something of it changes.
 */

export interface Day {
  at: string;
  bundles: OrderBundle[];
  byOrder: Map<string, OrderBundle>;
  past: Awaited<ReturnType<typeof loadPast>>;
  reminders: Reminder[];
  todos: Todo[];
  news: NewsRow[];
  suppliers: Map<string, Supplier>;
  /** v1.124: the garage's own (its name in a customer's message) — with no job on the board too. */
  settings: Settings;
}

/** The tables «Сегодня» is made of. */
export const DAY_TABLES = ['orders', 'items', 'versions', 'payments', 'invoices', 'debts', 'incidents', 'customers', 'vehicles', 'suppliers', 'reminders', 'todos', 'news', 'settings', 'historyInvoices', 'incomes'];

async function read(now: string): Promise<Day> {
  const orders = await db.orders.where('stage').noneOf(['closed', 'cancelled']).toArray();
  const [rows, past, reminders, todos, news, suppliers, settings] = await Promise.all([loadRowBundles(orders), loadPast(now), openReminders(), openTodos(), unseenNews(now), wholeTable(db.suppliers), getSettings()]);
  const bundles = rows.filter((b): b is OrderBundle => !!b);
  return { at: now, bundles, byOrder: new Map(bundles.map((b) => [b.order.id, b])), past, reminders, todos, news, suppliers: new Map(suppliers.map((s) => [s.id, s])), settings };
}

/** Read again after this long even with nothing written (a service comes due, a month turns). */
const FRESH_MS = 10 * 60_000;
let seq = 0;
let watching = false;
let kept: { seq: number; of: typeof db; t: number; day: Promise<Day> } | undefined;

/** The day now — the same reading for everyone who asks until something of it is written (`now` given — read for that moment). */
export function loadDay(now?: string): Promise<Day> {
  if (now) return read(now);
  if (!watching) {
    watching = true;
    onTables(DAY_TABLES, () => seq++);
  }
  if (kept && kept.seq === seq && kept.of === db && Date.now() - kept.t < FRESH_MS) return kept.day;
  const day = read(nowIso());
  const mine = { seq, of: db, t: Date.now(), day };
  kept = mine;
  // (not read — asked again the next time)
  day.catch(() => kept === mine && (kept = undefined));
  return day;
}

/* ---------- What a thing of the day is about ---------- */

type About = { orderId?: string; vehicleId?: string; customerId?: string };
export const vehicleOf = (day: Day, x: About): Vehicle | undefined => day.byOrder.get(x.orderId ?? '')?.vehicle ?? day.past.vehicles.get(x.vehicleId ?? '');
export const customerOf = (day: Day, x: About): Customer | undefined => day.byOrder.get(x.orderId ?? '')?.customer ?? day.past.customers.get(x.customerId ?? '') ?? day.bundles.find((b) => b.customer.id === x.customerId)?.customer;
export const itemOf = (day: Day, x: { orderId?: string; itemId?: string }): OrderItem | undefined => day.byOrder.get(x.orderId ?? '')?.items.find((i) => i.id === x.itemId);
export const carName = (v?: Pick<Vehicle, 'make' | 'model'>): string => [v?.make, v?.model].filter(Boolean).join(' ');
/** A company by its own name, a person by theirs. */
export const whoName = (c?: Pick<Customer, 'type' | 'name' | 'companyName'>): string => ((c?.type === 'company' && c.companyName) || c?.name || '').trim();
