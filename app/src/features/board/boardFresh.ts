import { lastChange } from '../../domain/flow';
import { queueOf } from '../../domain/workQueue';
import { phaseOf } from '../../services/flow';
import { db } from '../../db/db';
import { loadOrderBundles, loadRowBundles, startRead, type OrderBundle } from '../../services/orders';

/*
 * What the board does not show but goes by (v1.108, the speed audit on the garage's own data). Its cards are made of a job's lines,
 * quotes and money; its order — «the freshest first» — also of the job's journal, notes and photos, and a tap opens the job at once
 * because it was read whole. All of it was read before the first card was drawn: seven hundred records of journals a start. Now the
 * cards come first, and the jobs are read whole right after them (and a while after a change): each job's last change is kept on this
 * device, so the board comes up in the order it was left in and does not shuffle under the finger.
 */
const KEY = 'mygarage.board.changed';
/** The jobs with no place on the board: closed, cancelled — and the cars gone with money due (they are under «Долги»). */
export const OFF_BOARD = ['closed', 'cancelled', 'delivered'];
/** What a job read whole is made of besides its cards' tables — a change in any of them is looked at again. */
export const WHOLE_TABLES = ['orders', 'items', 'versions', 'decisions', 'inspections', 'damageMarks', 'payments', 'invoices', 'debts', 'events', 'messages', 'incidents', 'claims', 'notes', 'media', 'customers', 'vehicles', 'settings'];

let known: Map<string, string> | undefined;
function changes(): Map<string, string> {
  if (known) return known;
  try {
    known = new Map(JSON.parse(localStorage.getItem(KEY) ?? '[]') as [string, string][]);
  } catch {
    known = new Map();
  }
  return known;
}

/** v1.145: how many cars stand in the queue (its row in the menu of «≡») — only the jobs given a place are read. */
export async function queueCount(): Promise<number> {
  const orders = await db.orders.where('stage').noneOf(OFF_BOARD).filter((o) => o.queue != null && !o.archivedAt).toArray();
  if (!orders.length) return 0;
  const read = (await loadRowBundles(orders)).filter((b): b is OrderBundle => !!b);
  return queueOf(read, (b) => b.order, phaseOf).length;
}

/** When anything last happened on a job of the board, as far as this device has read it. */
export function changedAt(b: OrderBundle): string {
  const own = lastChange(b);
  const whole = changes().get(b.order.id);
  return whole && whole > own ? whole : own;
}

/**
 * The board's jobs read whole (kept to open one at once — services/orders.ts), each one's last change noted. What it gives changes
 * when the board's order may have.
 */
export async function readWhole(): Promise<string> {
  const from = startRead();
  const orders = (await db.orders.where('stage').noneOf(OFF_BOARD).toArray()).filter((o) => !o.archivedAt);
  const read = (await loadOrderBundles(orders, from)).filter((b): b is OrderBundle => !!b);
  known = new Map(read.map((b) => [b.order.id, lastChange(b)]));
  const list = JSON.stringify([...known]);
  try {
    if (localStorage.getItem(KEY) !== list) localStorage.setItem(KEY, list);
  } catch {
    // kept while the app is open
  }
  return list;
}
