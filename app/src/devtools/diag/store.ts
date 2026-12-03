import type { DiagEvent, DiagFile } from './schema';

/*
 * The one recording of this device (v2): its own IndexedDB database `mygarage-diag`, outside the garage's data (not in a
 * backup, not synced; Dexie and its sync hooks never see it). While a recording runs, what was recorded is added in
 * pieces — every CHECKPOINT_MS and when the app goes to the background — so an app the iPhone closes mid-recording
 * leaves what it had («прервана»); at «Стоп» the whole file replaces the pieces. A v1 recording (localStorage
 * `mygarage.diag.rec`, before v1.41) is still read. Nothing is read or written at the app's start.
 */

const DB = 'mygarage-diag';
const STORE = 'rec';
const LEGACY = 'mygarage.diag.rec';

export type Head = Omit<DiagFile, 'events' | 'counts' | 'insights' | 'dropped' | 'stop'>;

let opening: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  if (opening) return opening;
  opening = new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          opening = null;
        };
        resolve(db);
      };
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  const p = opening;
  void p.then((db) => {
    if (!db && opening === p) opening = null;
  });
  return p;
}

/** One write transaction; true — it reached the disk. */
async function write(fn: (st: IDBObjectStore) => void): Promise<boolean> {
  const db = await open();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readwrite');
      fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

/** A new recording: the old one goes, the new one's head is written. */
export function beginKept(head: Head): Promise<boolean> {
  try {
    localStorage.removeItem(LEGACY);
  } catch {
    // nothing kept there
  }
  return write((st) => {
    st.clear();
    st.put(head, 'head');
  });
}

/** A piece of a running recording (events `from`…). */
export function keepPiece(n: number, events: DiagEvent[]): Promise<boolean> {
  return write((st) => st.put(events, `piece:${String(n).padStart(5, '0')}`));
}

/** The finished file replaces the pieces. */
export function keepFile(f: DiagFile): Promise<boolean> {
  return write((st) => {
    st.clear();
    st.put(f, 'file');
  });
}

export async function forgetKept(): Promise<void> {
  try {
    localStorage.removeItem(LEGACY);
  } catch {
    // nothing kept there
  }
  await write((st) => st.clear());
}

/** What the device has: a finished file, or a head with its pieces (a recording the app never stopped). */
export async function readKept(): Promise<{ file: DiagFile } | { head: Head; events: DiagEvent[] } | null> {
  const db = await open();
  if (db) {
    const got = await new Promise<{ file?: DiagFile; head?: Head; pieces: DiagEvent[][] } | null>((resolve) => {
      try {
        const tx = db.transaction(STORE, 'readonly');
        const st = tx.objectStore(STORE);
        const out: { file?: DiagFile; head?: Head; pieces: DiagEvent[][] } = { pieces: [] };
        const req = st.openCursor();
        req.onsuccess = () => {
          const c = req.result;
          if (!c) return;
          const k = String(c.key);
          if (k === 'file') out.file = c.value as DiagFile;
          else if (k === 'head') out.head = c.value as Head;
          else if (k.startsWith('piece:')) out.pieces.push(c.value as DiagEvent[]);
          c.continue();
        };
        tx.oncomplete = () => resolve(out);
        tx.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (got?.file && got.file.format === 'mygarage-diag' && Array.isArray(got.file.events)) return { file: got.file };
    // Keys are ordered: the pieces come in the order they were recorded.
    if (got?.head) return { head: got.head, events: got.pieces.flat() };
  }
  try {
    const raw = localStorage.getItem(LEGACY);
    if (!raw) return null;
    const f = JSON.parse(raw) as DiagFile;
    return f && f.format === 'mygarage-diag' && Array.isArray(f.events) ? { file: f } : null;
  } catch {
    return null;
  }
}
