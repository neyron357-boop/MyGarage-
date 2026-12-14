import Dexie, { type Table } from 'dexie';

/*
 * A whole table read once and kept until it changes (v1.65, the deep pass over adding a line). «Цены из истории» read every
 * price the garage was ever told and every supplier — thousands of records at the garage, each one copied out of the database
 * on the phone's main thread — after every part added or renamed on a job. Dexie says what changed (`storagemutated`: this
 * page's writes, the sync's, another tab's): such a table is read again the next time it is asked for.
 *
 * Only for reads outside a live query: a live query hears a table's changes only by reading it. The arrays are shared — never
 * change one in place.
 */

const kept = new Map<string, Promise<unknown[]>>();
let hooked = false;

/** v1.79: reads kept until one of their tables changes (`keptRead`), by the tables they read. */
const keptBy = new Map<string, { tables: Set<string>; read: Promise<unknown> }>();

function hook() {
  if (hooked) return;
  hooked = true;
  Dexie.on('storagemutated', (parts: Record<string, unknown>) => {
    const changed = new Set<string>();
    for (const key of Object.keys(parts)) {
      const m = /^idb:\/\/([^/]+)\/([^/]+)\//.exec(key);
      if (m) (kept.delete(`${m[1]}/${m[2]}`), changed.add(m[2]));
    }
    for (const [k, v] of keptBy) if ([...changed].some((t) => v.tables.has(t))) keptBy.delete(k);
  });
}

/**
 * v1.79: what `read` gave, kept until one of `tables` changes (the standing stock's history: every line that ever used the shelf,
 * read once — not on every look at a job). Only outside a live query, as `wholeTable`.
 */
export function keptRead<T>(key: string, tables: string[], read: () => Promise<T>): Promise<T> {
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

/** Every record of `table` — read now, or as read since it last changed. */
export function wholeTable<T>(table: Table<T, string>): Promise<T[]> {
  hook();
  const key = `${table.db.name}/${table.name}`;
  let read = kept.get(key) as Promise<T[]> | undefined;
  if (!read) {
    read = table.toArray();
    kept.set(key, read);
    read.catch(() => {
      if (kept.get(key) === read) kept.delete(key);
    });
  }
  return read;
}
