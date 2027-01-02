import type Dexie from 'dexie';

/*
 * What syncing with the garage's server (v0.40, services/sync) needs from the database itself: every record written on
 * this device is stamped with when (`_t`, a clock that only goes up), so the changes since the last push are found by
 * an index; a deletion leaves a tombstone (`syncTombs`); a photo's files wait to be sent (`mediaBlobs.up = 0`).
 * Changes that come from the server are written in a transaction marked as such: no stamp, no tombstone, and the
 * guards of signed records stand aside (the record was already signed — elsewhere).
 */

/** The field each synced record carries: when it last changed on this device (0 — as it came from the server). */
export const STAMP = '_t';
/** Tables that stay on this device. */
export const LOCAL_TABLES = new Set(['mediaBlobs', 'syncTombs']);

const CLOCK_KEY = 'mygarage.sync.clock';
let last = 0;
function readClock(): number {
  try {
    return Number(globalThis.localStorage?.getItem(CLOCK_KEY)) || 0;
  } catch {
    return 0;
  }
}
/** A stamp later than any given before on this device (the clock may go back: the stamps do not). */
export function nextStamp(): number {
  if (!last) last = readClock();
  last = Math.max(Date.now(), last + 1);
  try {
    globalThis.localStorage?.setItem(CLOCK_KEY, String(last));
  } catch {
    // kept in memory for this visit
  }
  return last;
}

type Marked = { __mgRemote?: boolean; parent?: Marked | null };
/** The transaction writes what came from the server. */
export function markRemote(trans: unknown) {
  if (trans) (trans as Marked).__mgRemote = true;
}
export function isRemote(trans: unknown): boolean {
  for (let t = trans as Marked | null | undefined; t; t = t.parent) if (t.__mgRemote) return true;
  return false;
}

type Listener = () => void;
let onChange: Listener | null = null;
/** Told of every change made here (to push it soon). */
export function onLocalChange(fn: Listener | null) {
  onChange = fn;
}

/**
 * What was written here, a transaction at a time, once it is kept (v0.79: what WhatsApp is to say by itself — an
 * invoice, a payment, an expense, a line «CAR WASH» — services/waAuto.ts). Never what came from the server: another
 * device said it already. `obj` — the record as it is now (an update: the old one with the changed fields).
 */
export interface LocalWrite {
  table: string;
  key: string;
  obj: Record<string, unknown>;
  kind: 'create' | 'update';
  /** An update: the record before it. */
  was?: Record<string, unknown>;
}
/** What was taken off here, a transaction at a time (v1.122: a message about it waiting to go is stopped). `was` — the record. */
export interface LocalDelete {
  table: string;
  key: string;
  was: Record<string, unknown>;
}
type DeletesListener = (gone: LocalDelete[]) => void;
const deletesListeners = new Set<DeletesListener>();
export function onLocalDeletes(fn: DeletesListener): () => void {
  deletesListeners.add(fn);
  return () => void deletesListeners.delete(fn);
}
type WritesListener = (writes: LocalWrite[]) => void;
const writesListeners = new Set<WritesListener>();
export function onLocalWrites(fn: WritesListener): () => void {
  writesListeners.add(fn);
  return () => void writesListeners.delete(fn);
}
/**
 * Writes made while this runs are nobody's news (v0.79): the demo, a backup put back, an import of Eaglecart or of old
 * invoices — thousands of records that were not done now. WhatsApp says nothing of them.
 */
let muted = 0;
/** Writes inside `muteLocalWrites` (a demo, a copy brought back, an import): not news, not the change log's own lines. */
export const isMuted = () => muted > 0;
export async function muteLocalWrites<T>(fn: () => Promise<T>): Promise<T> {
  muted++;
  try {
    return await fn();
  } finally {
    muted--;
  }
}
/**
 * Writes that are real but not news (v1.122): the rows of a Money Tracker sheet put into the book one by one — nobody is told of each.
 * The change log and the rest hear them as ever.
 */
let quiet = 0;
export const isQuiet = () => quiet > 0;
export async function quietNews<T>(fn: () => Promise<T>): Promise<T> {
  quiet++;
  try {
    return await fn();
  } finally {
    quiet--;
  }
}
type Collecting = { __mgWrites?: LocalWrite[]; __mgGone?: LocalDelete[]; parent?: Collecting | null; on?: (ev: string, fn: () => void) => void };
function collect(trans: unknown, w: LocalWrite) {
  if (!writesListeners.size || !trans || muted) return;
  let root = trans as Collecting;
  while (root.parent) root = root.parent;
  if (!root.__mgWrites) {
    root.__mgWrites = [];
    const list = root.__mgWrites;
    root.on?.('complete', () => {
      for (const fn of writesListeners) {
        try {
          fn(list);
        } catch {
          // a listener's own trouble is not the transaction's
        }
      }
    });
  }
  root.__mgWrites.push(w);
}

function collectGone(trans: unknown, d: LocalDelete) {
  if (!deletesListeners.size || !trans || muted) return;
  let root = trans as Collecting;
  while (root.parent) root = root.parent;
  if (!root.__mgGone) {
    root.__mgGone = [];
    const list = root.__mgGone;
    root.on?.('complete', () => {
      for (const fn of deletesListeners) {
        try {
          fn(list);
        } catch {
          // a listener's own trouble is not the transaction's
        }
      }
    });
  }
  root.__mgGone.push(d);
}

/** Asked before anything is written (services/sync/config.ts): throws in a window whose base has become another garage's. */
let guard: (() => void) | undefined;
export function setWriteGuard(fn: () => void) {
  guard = fn;
}

export function installSyncHooks(db: Dexie) {
  for (const table of db.tables) {
    if (LOCAL_TABLES.has(table.name)) continue;
    const name = table.name;
    table.hook('creating', function (key, obj, trans) {
      guard?.();
      if (isRemote(trans)) return;
      (obj as Record<string, unknown>)[STAMP] = nextStamp();
      onChange?.();
      const rec = obj as Record<string, unknown>;
      collect(trans, { table: name, key: String(key ?? rec.id ?? ''), obj: rec, kind: 'create' });
    });
    table.hook('updating', function (mods, key, obj, trans) {
      guard?.();
      if (isRemote(trans)) return;
      const keys = Object.keys(mods as object);
      if (keys.length === 1 && keys[0] === STAMP) return;
      onChange?.();
      const was = obj as Record<string, unknown>;
      // (A field set to undefined is taken off; a dotted key path is not used by this app's updates.)
      collect(trans, { table: name, key: String(key), obj: { ...was, ...(mods as Record<string, unknown>) }, was, kind: 'update' });
      return { [STAMP]: nextStamp() };
    });
    table.hook('deleting', function (key, obj, trans) {
      guard?.();
      if (isRemote(trans)) return;
      if (obj) collectGone(trans, { table: name, key: String(key), was: obj as Record<string, unknown> });
      trans.on('complete', () => {
        void db
          .table('syncTombs')
          .add({ t: name, k: String(key) })
          .then(() => onChange?.())
          .catch(() => undefined);
      });
    });
  }
  // A photo's files wait to be sent to the server — unless they came from it.
  db.table('mediaBlobs').hook('creating', function (_key, obj, trans) {
    guard?.();
    const o = obj as { up?: number };
    if (o.up === undefined) o.up = isRemote(trans) ? 1 : 0;
    if (!o.up) onChange?.();
  });
}
