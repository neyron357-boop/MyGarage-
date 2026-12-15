import Dexie from 'dexie';

/*
 * Which tables changed, told by Dexie itself (`storagemutated` — the page's own writes and the sync's), by table name only.
 * (v0.91.7 in ui/calmQuery.ts; v1.82 — here: the services read the day again by it too, services/day.ts, services/zam.ts.)
 */
type Listener = (tables: Set<string>) => void;
const listeners = new Set<Listener>();
let hooked = false;

function hook() {
  if (hooked) return;
  hooked = true;
  Dexie.on('storagemutated', (parts: Record<string, unknown>) => {
    const tables = new Set<string>();
    for (const key of Object.keys(parts)) {
      const m = /^idb:\/\/[^/]+\/([^/]+)\//.exec(key);
      if (m) tables.add(m[1]);
    }
    if (tables.size) listeners.forEach((f) => f(tables));
  });
}

/** Told when any of these tables changed (outside React too). Returns the way to stop. */
export function onTables(tables: string[], f: () => void): () => void {
  hook();
  const want = new Set(tables);
  const l: Listener = (changed) => {
    for (const t of changed) if (want.has(t)) return f();
  };
  listeners.add(l);
  return () => listeners.delete(l);
}
