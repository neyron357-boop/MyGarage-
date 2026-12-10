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

function hook() {
  if (hooked) return;
  hooked = true;
  Dexie.on('storagemutated', (parts: Record<string, unknown>) => {
    for (const key of Object.keys(parts)) {
      const m = /^idb:\/\/([^/]+)\/([^/]+)\//.exec(key);
      if (m) kept.delete(`${m[1]}/${m[2]}`);
    }
  });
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
