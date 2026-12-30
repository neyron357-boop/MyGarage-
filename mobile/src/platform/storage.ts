/** How the syncing stands (app/src/services/sync/config.ts): the server's last change taken, the last own one sent. */
export const SYNC_STATE = 'mygarage.sync.state';

/*
 * localStorage of the iPhone (expo-sqlite): each `setItem` is a transaction of its own in a file of its own. The app writes the same key
 * again and again in one go — the clock of the sync (app/src/db/syncHooks.ts `nextStamp`) once a record of a `bulkAdd`.
 *
 * So the first write of a key goes at once, as ever, and the next ones of the same turn wait for its end: a microtask, only the last of them
 * is written. That is before any task of the database's queue — the clock is in the file before the records it stamped are committed.
 *
 * `ready(key)` — may this key be in the file already? Not yet: it waits (read from here meanwhile) and is tried with the next write.
 */
type Kept = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'clear' | 'key' | 'length'>;

export function calmStorage(inner: Kept, ready: (key: string) => boolean = () => true): Kept {
  const waiting = new Map<string, string>();
  const written = new Set<string>();
  const flush = () => {
    for (const [k, v] of waiting) {
      if (!ready(k)) continue;
      inner.setItem(k, v);
      waiting.delete(k);
    }
  };
  return {
    getItem: (k) => waiting.get(String(k)) ?? inner.getItem(k),
    setItem(k, v) {
      const key = String(k);
      if (written.has(key)) return void waiting.set(key, String(v));
      if (ready(key)) {
        inner.setItem(key, String(v));
        waiting.delete(key);
      } else waiting.set(key, String(v));
      if (!written.size)
        queueMicrotask(() => {
          written.clear();
          try {
            flush();
          } catch {
            // The disk is full, say: they wait on, are read from here and are tried again with the next write.
          }
        });
      written.add(key);
    },
    removeItem(k) {
      waiting.delete(String(k));
      inner.removeItem(k);
    },
    clear() {
      waiting.clear();
      inner.clear();
    },
    key(i) {
      flush();
      return inner.key(i);
    },
    get length() {
      flush();
      return inner.length;
    },
  };
}
