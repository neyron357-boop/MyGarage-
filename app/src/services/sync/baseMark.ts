import { db } from '../../db/db';
import { moved, windowMark, type SyncConfig } from './config';
import type { MainDevice } from './engine';
import type { Account } from './identity';

/*
 * Whose base it is, written beside the base itself (a tiny database of its own). The mark in localStorage (config.ts `staleWindow`) is
 * asked with every write, but another window hears of a change there a moment late; what IndexedDB says is the same for every window at
 * once. `now` is put before the old base is cleared: rows read, then `now` found still one's own — the rows were one's own too.
 *
 * And this is the word that counts: an app killed soon after it wrote keeps what it put in IndexedDB, while its localStorage may come
 * back as it was seconds, or minutes, ago. So whose the base is (`home`) stands here with the mark, in one write; the start of the app
 * puts localStorage right by it (sync/account.ts `settleMove`).
 */

/** The garage and the person the base of this mark belongs to; `to: null` — nobody's: signed out. */
export interface Home {
  base: string;
  to: { config: SyncConfig; account?: Account; epoch?: number; main?: MainDevice | null; suspended?: boolean } | null;
  /** The base was this device's own work, sent to its new garage — not taken from there. */
  sent?: true;
}
export interface BaseWords {
  /** The mark of the base as it is, or is being made. */
  now?: string;
  /** …cleared for it: another than `now` — the clearing is not finished. */
  done?: string;
  home?: Home;
}
const STORE = 'mark';

function open(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(`${db.name}-base`, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}
async function inStore<T>(how: IDBTransactionMode, work: (s: IDBObjectStore) => () => T): Promise<T> {
  const idb = await open();
  try {
    return await new Promise<T>((ok, no) => {
      // (on the disk before it is said to be written)
      const tx = idb.transaction(STORE, how, { durability: 'strict' });
      const got = work(tx.objectStore(STORE));
      tx.oncomplete = () => ok(got());
      tx.onabort = tx.onerror = () => no(tx.error);
    });
  } finally {
    idb.close();
  }
}
export const readBase = (): Promise<BaseWords> =>
  inStore('readonly', (s) => {
    const [now, done, home] = (['now', 'done', 'home'] as const).map((k) => s.get(k));
    return () => ({ now: now.result as string | undefined, done: done.result as string | undefined, home: home.result as Home | undefined });
  });
/** All of it in one write. */
export const writeBase = (w: BaseWords): Promise<void> =>
  inStore('readwrite', (s) => {
    for (const [k, v] of Object.entries(w)) s.put(v, k);
    return () => undefined;
  });

/** What was just read here is still this window's garage's: asked before it is sent. */
export async function stillMine(): Promise<void> {
  const { now } = await readBase();
  if (now !== undefined && now !== windowMark()) throw moved();
}
