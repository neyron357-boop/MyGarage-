import Dexie, { type Table } from 'dexie';
import { EVERY, forgetFirst } from '../db/onTables';
import { deepFreeze } from '../domain/remembered';

/*
 * A whole table read once and kept until it changes (v1.65, the deep pass over adding a line). «Цены из истории» read every
 * price the garage was ever told and every supplier — thousands of records at the garage, each one copied out of the database
 * on the phone's main thread — after every part added or renamed on a job. Dexie says what changed (db/onTables.ts: this
 * page's writes, the sync's, another tab's): such a table is read again the next time it is asked for.
 *
 * For reads outside a live query: a live query hears a table's changes only by reading it — asked for inside one, the table is read
 * there, never given as kept (v1.108: «whose number is this» of the chats took the kept customers, and a new one was not heard). The
 * arrays and the records are shared — never change one in place (while the app is developed and tested they are frozen, so a mistake
 * is heard at once).
 */
const FROZEN = !!import.meta.env?.DEV;

/** Inside a live query's reading (Dexie marks its zone so). */
export const inLiveQuery = () => !!(Dexie.Promise as unknown as { PSD?: { subscr?: unknown } }).PSD?.subscr;

const kept = new Map<string, Promise<unknown[]>>();
let hooked = false;

/** v1.79: reads kept until one of their tables changes (`keptRead`), by the tables they read. */
const keptBy = new Map<string, { tables: Set<string>; read: Promise<unknown> }>();

function hook() {
  if (hooked) return;
  hooked = true;
  forgetFirst((changed) => {
    if (changed.has(EVERY)) return (kept.clear(), keptBy.clear());
    for (const k of kept.keys()) if (changed.has(k.slice(k.indexOf('/') + 1))) kept.delete(k);
    for (const [k, v] of keptBy) if ([...changed].some((t) => v.tables.has(t))) keptBy.delete(k);
  });
}

/**
 * v1.79: what `read` gave, kept until one of `tables` changes (the standing stock's history: every line that ever used the shelf,
 * read once — not on every look at a job). Inside a live query — read there, as `wholeTable`.
 */
export function keptRead<T>(key: string, tables: string[], read: () => Promise<T>): Promise<T> {
  if (inLiveQuery()) return read();
  hook();
  const was = keptBy.get(key);
  if (was) return was.read as Promise<T>;
  const p = read();
  keptBy.set(key, { tables: new Set(tables), read: p });
  p.catch(() => {
    if (keptBy.get(key)?.read === p) keptBy.delete(key);
  });
  return p;
}

/**
 * Every record of `table` — read now, or as read since it last changed. Inside a transaction — always its own reading: what it has
 * written and not yet kept is seen there, and by no one else. Inside a live query — its own reading too, or it would never hear of a change.
 */
export function wholeTable<T>(table: Table<T, string>): Promise<T[]> {
  if (Dexie.currentTransaction || inLiveQuery()) return table.toArray();
  hook();
  const key = `${table.db.name}/${table.name}`;
  let read = kept.get(key) as Promise<T[]> | undefined;
  if (!read) {
    read = FROZEN ? table.toArray().then(deepFreeze) : table.toArray();
    kept.set(key, read);
    read.catch(() => {
      if (kept.get(key) === read) kept.delete(key);
    });
  }
  return read;
}
