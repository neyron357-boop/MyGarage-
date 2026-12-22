import Dexie from 'dexie';

/*
 * Which tables changed, told by Dexie itself (`storagemutated` — the page's own writes and the sync's), by table name only.
 * (v0.91.7 in ui/calmQuery.ts; v1.82 — here: the services read the day again by it too, services/day.ts, services/zam.ts.)
 */
type Listener = (tables: Set<string>) => void;
/** Any table may have changed: a page back out of the browser's own keeping (`bfcache`) heard nothing meanwhile. */
export const EVERY = '*';
const listeners = new Set<Listener>();
let forget: Listener | undefined;
let hooked = false;

function hook() {
  if (hooked) return;
  hooked = true;
  Dexie.on('storagemutated', (parts: Record<string, unknown>) => {
    const tables = new Set<string>();
    if ('all' in parts) tables.add(EVERY);
    for (const key of Object.keys(parts)) {
      const m = /^idb:\/\/[^/]+\/([^/]+)\//.exec(key);
      if (m) tables.add(m[1]);
    }
    if (!tables.size) return;
    forget?.(tables);
    listeners.forEach((f) => f(tables));
  });
}

/**
 * Told before everyone else (v1.108, services/tableCache.ts): a table kept in memory is dropped before a screen that hears of the change
 * asks for it again — else the screen was given the old one, and nothing told it so.
 */
export function forgetFirst(f: Listener) {
  hook();
  forget = f;
}

/** Told when any of these tables changed (outside React too). Returns the way to stop. */
export function onTables(tables: string[], f: () => void): () => void {
  hook();
  const want = new Set(tables);
  const l: Listener = (changed) => {
    if (changed.has(EVERY)) return f();
    for (const t of changed) if (want.has(t)) return f();
  };
  listeners.add(l);
  return () => listeners.delete(l);
}
