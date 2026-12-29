import Dexie from 'dexie';
import { db } from '../../db/db';
import { markRemote, STAMP } from '../../db/syncHooks';
import { onLossElsewhere, setSyncState, syncConfig, syncState } from './config';

/*
 * The database gone, the pairing still here (v1.133.1, 29/12/2026, the owner's new computer: «где данные ?»). A browser may drop a
 * site's IndexedDB and keep its localStorage: the app then had an empty database and a cursor that said «everything was taken» —
 * nothing came from the server again; at the next start the starter settings and lists were put in as on a new device, and sent:
 * the garage's own settings were overwritten on every device. So a paired device never starts from nothing by itself: its data is
 * the server's, taken again from the start.
 */

/** A paired device with more changes taken than this has many jobs: fewer than `FEW` — its database was lost. */
const MANY_CHANGES = 5000;
const FEW = 10;

/**
 * Everything is to be taken again from the server, this device's own records too (the server gives a device only the others'
 * otherwise). `empty` — nothing was left here: what was waiting to go (photos' records, jobs' numbers) is gone with it.
 */
export function markLost(empty = true): void {
  // Never «replacing»: an empty database must not become the garage's data.
  setSyncState({ refill: true, lostAt: Date.now(), looked: 1, cursor: 0, holes: 1, initialDone: true, replacing: false, ...(empty ? { held: [], unsure: [] } : {}) });
}

/**
 * The starter settings and lists put in after a loss and not sent yet: taken out, quietly — else they would go up before the
 * garage's own come (what goes up wins). The server has the real ones.
 */
export async function dropStarter(above: number): Promise<void> {
  const tables = [db.settings, db.jobTemplates, db.relatedRules, db.expenseCategories, db.incomeCategories, db.employees];
  await db.transaction('rw', tables, async () => {
    markRemote(Dexie.currentTransaction);
    for (const t of tables) await t.where(STAMP).above(above).delete();
  });
}

/** At the start, before the starter data: true — this device is paired and its data is not here (all of it comes from the server). */
export async function baseLost(): Promise<boolean> {
  if (!syncConfig()) return false;
  const st = syncState();
  // (closed half way through: it goes on from where it was)
  if (st.refill) return true;
  // Every device has the settings from its first start, before it can be paired.
  if (!(await db.settings.get('main'))) {
    // (opening it may have said so already: `populate`)
    if (!syncState().refill) markLost();
    return true;
  }
  if (st.looked) return false;
  if (st.cursor > MANY_CHANGES && (await db.orders.count()) < FEW) {
    await dropStarter(st.pushedT);
    markLost(false);
    return true;
  }
  setSyncState({ looked: 1 });
  return false;
}

/**
 * The connection cut while the database was being opened (a browser dropping it does that): Dexie stays closed for good and every read
 * fails. It is opened again in place — made from nothing, it says so (`populate`).
 */
async function openAgain(): Promise<void> {
  if (db.isOpen() || closedHere) return;
  try {
    db.close({ disableAutoOpen: false });
    await db.open();
  } catch {
    // tried again with the next round
  }
}

/** The base deleted on purpose («Удалить всё», a backup put back): another window opening it meanwhile takes it for no loss. */
let closedHere = false;
const MEANT_KEY = 'mygarage.db.meant';
const MEANT_MS = 60_000;
export async function onPurpose<T>(work: () => Promise<T>): Promise<T> {
  // (this window opens anew after it: its own base stays closed till then)
  closedHere = true;
  globalThis.localStorage?.setItem(MEANT_KEY, String(Date.now()));
  try {
    return await work();
  } finally {
    globalThis.localStorage?.removeItem(MEANT_KEY);
  }
}
const meant = () => Date.now() - Number(globalThis.localStorage?.getItem(MEANT_KEY) ?? 0) < MEANT_MS;

/**
 * The database made from nothing under a running app: marked at once, then `onLost` — the page opens again, so that nothing goes on
 * working on empty tables (the study of the chats did, for two hours).
 */
export function watchBaseLost(onLost: () => void): void {
  db.on('populate', () => {
    if (!syncConfig() || meant()) return;
    markLost();
    onLost();
  });
  onLossElsewhere(onLost);
}

/** How often a running app looks whether its database is still open (no read: only what Dexie knows). */
const LOOK_MS = 4000;
export function keepBaseOpen(): void {
  setInterval(() => {
    if (document.visibilityState === 'visible' && !db.isOpen() && !meant()) void openAgain();
  }, LOOK_MS);
}
