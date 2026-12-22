import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { onTables } from '../db/onTables';
import { same } from '../domain/keepSame';
import { useScreen } from './stack';

/*
 * What every row of a list asks of the database — answered to all of them at once (v1.108, the speed audit on the garage's own data).
 *
 * A job's status in a customer's visits, a car's photo in the search, whether its owner owes — each row read its own: a status read
 * its job whole (seventeen tables), so a company's page with hundreds of visits asked the database thousands of times, the search did it
 * again at every letter, and the next screen stood fifteen seconds behind that queue. Here the rows drawn together are asked for
 * together: one reading for them all, kept — a list come back to shows them at once — and read again, calmly, when its tables change:
 * the rows of the screen in front only, the others when their screen is back in front.
 */
export interface Batched<V> {
  get(key: string): V | undefined;
  /** A row there from now on: told when its answer changes. `front` — whether its screen is the one in front. */
  watch(key: string, told: () => void, front: () => boolean): () => void;
  /** Its screen is back in front: read again if something changed meanwhile. */
  wake(key: string): void;
}

type Row = { told: () => void; front: () => boolean };

/** `read` gives an answer for each key it has one for; `tables` — what it reads; at most one reading in `calmMs` when they change. */
export function batched<V>(tables: string[], read: (keys: string[]) => Promise<Map<string, V>>, calmMs = 500): Batched<V> {
  const rows = new Map<string, Set<Row>>();
  const kept = new Map<string, V>();
  /** Asked for and not answered yet, or changed since. */
  const stale = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let at = 0;
  let running = false;
  let listening = false;

  const inFront = (key: string) => [...(rows.get(key) ?? [])].some((r) => r.front());
  // (a row that has just come does not wait for the calm reading of the others: the sooner one wins)
  const soon = (ms: number) => {
    if (running || (timer && at <= Date.now() + ms)) return;
    clearTimeout(timer);
    at = Date.now() + ms;
    timer = setTimeout(() => void run(), ms);
  };
  const run = async () => {
    timer = undefined;
    // (a row behind another screen waits for `wake`)
    const keys = [...stale].filter((k) => rows.has(k) && (!kept.has(k) || inFront(k)));
    if (!keys.length) return;
    keys.forEach((k) => stale.delete(k));
    running = true;
    let again = 0;
    try {
      const got = await read(keys);
      for (const k of keys) {
        // (gone while it was read: what changed meanwhile was not said of it — read anew when it is asked for again)
        if (!rows.has(k)) {
          kept.delete(k);
          continue;
        }
        const v = got.get(k);
        if (v === undefined ? !kept.delete(k) : kept.has(k) && same(kept.get(k), v)) continue;
        if (v !== undefined) kept.set(k, v);
        rows.get(k)?.forEach((r) => r.told());
      }
    } catch {
      // the database went away for a moment (an iPhone back from the background): asked again in a while
      keys.forEach((k) => stale.add(k));
      again = Math.max(calmMs, 1000);
    } finally {
      running = false;
    }
    if ([...stale].some((k) => rows.has(k) && !kept.has(k))) soon(again);
    else if ([...stale].some((k) => inFront(k))) soon(calmMs);
  };
  const changed = () => {
    // Nobody shows it now: read anew when it is asked for again.
    for (const k of [...kept.keys()]) if (!rows.has(k)) kept.delete(k);
    for (const k of rows.keys()) stale.add(k);
    if (stale.size) soon(calmMs);
  };

  return {
    get: (key) => kept.get(key),
    watch(key, told, front) {
      if (!listening) {
        listening = true;
        onTables(tables, changed);
      }
      const row: Row = { told, front };
      let set = rows.get(key);
      if (!set) rows.set(key, (set = new Set()));
      set.add(row);
      if (!kept.has(key)) (stale.add(key), soon(0));
      return () => {
        set.delete(row);
        if (!set.size && rows.get(key) === set) rows.delete(key);
      };
    },
    wake(key) {
      if (stale.has(key)) soon(0);
    },
  };
}

const ALWAYS_FRONT = { front: () => true, wakes: () => 0, watch: () => () => {} };

/** A row's own answer out of `store` (undefined until it is read, or when there is none). */
export function useBatched<V>(store: Batched<V>, key: string | undefined): V | undefined {
  const screen = useScreen() ?? ALWAYS_FRONT;
  const wakes = useSyncExternalStore(screen.watch, screen.wakes);
  const watch = useCallback((told: () => void) => (key === undefined ? () => {} : store.watch(key, told, screen.front)), [store, key, screen]);
  const value = useSyncExternalStore(watch, () => (key === undefined ? undefined : store.get(key)));
  useEffect(() => {
    if (key !== undefined) store.wake(key);
  }, [store, key, wakes]);
  return value;
}
