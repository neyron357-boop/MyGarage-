import { KEEP_FILES, type DiagEvent, type DiagFile, type KeptRec } from './schema';

/*
 * The recordings of this device: their own IndexedDB database `mygarage-diag`, outside the garage's data (not in a backup,
 * not synced; Dexie and its sync hooks never see it). While a recording runs, what was recorded is added in pieces — every
 * few seconds and when the app goes to the background — under `piece:<segment>:<n>` (keys in order: segment by segment);
 * the recording's head is `head`. When it stops, the pieces are made into one file (build.ts) and kept as `file:<started>`
 * with what it means; the pieces go. The last KEEP_FILES files stay (v1.42: a day not sent yet is not lost by starting the
 * next). A file kept by v1.41 (`file`, its JSON) and by v1 (localStorage `mygarage.diag.rec`) are still read.
 * Works in a worker too (build.worker.ts reads the pieces there). Nothing is read or written at the app's start.
 */

const DB = 'mygarage-diag';
const STORE = 'rec';
const LEGACY = 'mygarage.diag.rec';
const PIECES = () => IDBKeyRange.bound('piece:', 'piece:￿');
const FILES = () => IDBKeyRange.bound('file:', 'file:￿');

export type Head = Omit<DiagFile, 'events' | 'counts' | 'insights' | 'dropped' | 'stop'>;

/**
 * A finished recording as written to the device: the ZIP as bytes, not a Blob (a Blob kept in IndexedDB has not always
 * been readable after WebKit restarted the app — bytes are).
 */
type Stored = Omit<KeptRec, 'blob'> & { blob?: Blob | null; bytes?: ArrayBuffer | null };

async function toStored(rec: KeptRec): Promise<Stored> {
  const { blob, ...rest } = rec;
  return { ...rest, bytes: blob ? await blob.arrayBuffer() : null };
}
function fromStored(x: Stored): KeptRec {
  const { bytes, blob, ...rest } = x;
  return { ...rest, blob: bytes ? new Blob([bytes], { type: 'application/zip' }) : (blob ?? null) };
}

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

async function read<T>(fn: (st: IDBObjectStore, done: (v: T) => void) => void, none: T): Promise<T> {
  const db = await open();
  if (!db) return none;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE, 'readonly');
      let out = none;
      fn(tx.objectStore(STORE), (v) => (out = v));
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => resolve(none);
      tx.onabort = () => resolve(none);
    } catch {
      resolve(none);
    }
  });
}

const pad = (n: number, w: number) => String(n).padStart(w, '0');
export const pieceKey = (seg: number, n: number) => `piece:${pad(seg, 3)}:${pad(n, 6)}`;

/** A new recording: a running one's head and pieces go (finished files stay), the new head is written. */
export function beginKept(head: Head): Promise<boolean> {
  try {
    localStorage.removeItem(LEGACY);
  } catch {
    // nothing kept there (or a worker)
  }
  return write((st) => {
    st.delete('head');
    st.delete(PIECES());
    st.put(head, 'head');
  });
}

/** A piece of a running recording. Written again under the same key — the same piece (a tail put back after a restart). */
export function keepPiece(seg: number, n: number, events: DiagEvent[]): Promise<boolean> {
  return write((st) => st.put(events, pieceKey(seg, n)));
}

/** The running recording on the device: its head and its events, in order (null — none). */
export async function readRunning(): Promise<{ head: Head; events: DiagEvent[] } | null> {
  const got = await read<{ head?: Head; pieces: DiagEvent[][] } | null>((st, done) => {
    const out: { head?: Head; pieces: DiagEvent[][] } = { pieces: [] };
    done(out);
    const h = st.get('head');
    h.onsuccess = () => {
      if (h.result) out.head = h.result as Head;
    };
    // Keys are ordered: the pieces come in the order they were recorded, segment after segment.
    const c = st.openCursor(PIECES());
    c.onsuccess = () => {
      const cur = c.result;
      if (!cur) return;
      out.pieces.push(cur.value as DiagEvent[]);
      cur.continue();
    };
  }, null);
  if (!got?.head) return null;
  return { head: got.head, events: got.pieces.flat() };
}

/** Whether a running recording is on the device (its head), without reading its pieces. */
export async function hasRunning(): Promise<boolean> {
  return read<boolean>((st, done) => {
    const r = st.count('head');
    r.onsuccess = () => done(r.result > 0);
  }, false);
}

/** The finished recording is kept; the running one's head and pieces go; only the newest KEEP_FILES stay. */
export async function finishKept(rec: KeptRec): Promise<boolean> {
  const stored = await toStored(rec);
  const keys = await read<string[]>((st, done) => {
    const r = st.getAllKeys(FILES());
    r.onsuccess = () => done((r.result as IDBValidKey[]).map(String));
  }, []);
  const mine = `file:${rec.id}`;
  const old = keys.filter((k) => k !== mine).sort().reverse().slice(KEEP_FILES - 1);
  return write((st) => {
    st.put(stored, mine);
    st.delete('head');
    st.delete(PIECES());
    // A file of v1.41 counts as the oldest.
    st.delete('file');
    for (const k of old) st.delete(k);
  });
}

/** The running recording's head and pieces go (a recording that could not be made into a file). */
export function forgetRunning(): Promise<boolean> {
  return write((st) => {
    st.delete('head');
    st.delete(PIECES());
  });
}

/** The finished recordings on the device, the newest first (a v1.41 file and a v1 recording too). */
export async function listKept(): Promise<KeptRec[]> {
  const got = await read<{ files: KeptRec[]; legacy?: DiagFile }>(
    (st, done) => {
      const out: { files: KeptRec[]; legacy?: DiagFile } = { files: [] };
      done(out);
      const c = st.openCursor(FILES());
      c.onsuccess = () => {
        const cur = c.result;
        if (!cur) return;
        out.files.push(fromStored(cur.value as Stored));
        cur.continue();
      };
      const l = st.get('file');
      l.onsuccess = () => {
        const f = l.result as DiagFile | undefined;
        if (f && f.format === 'mygarage-diag' && Array.isArray(f.events)) out.legacy = f;
      };
    },
    { files: [] },
  );
  const out = got.files.slice().sort((a, b) => (a.id < b.id ? 1 : -1));
  let legacy = got.legacy;
  if (!legacy) {
    try {
      const raw = localStorage.getItem(LEGACY);
      const f = raw ? (JSON.parse(raw) as DiagFile) : null;
      if (f && f.format === 'mygarage-diag' && Array.isArray(f.events)) legacy = f;
    } catch {
      // nothing kept there
    }
  }
  if (legacy) out.push(fromLegacy(legacy));
  return out;
}

/** A file kept as JSON by an earlier version, as a kept recording (its ZIP is made when it is saved). */
export function fromLegacy(f: DiagFile): KeptRec {
  const last = f.events[f.events.length - 1]?.t ?? 0;
  return {
    id: f.env?.startedAt ?? 'legacy',
    build: f.build,
    env: f.env,
    limits: f.limits,
    state: f.state,
    stop: f.stop,
    counts: f.counts ?? {},
    insights: f.insights,
    n: f.events.length,
    ms: last,
    segs: 1,
    dropped: f.dropped ?? 0,
    blob: null,
    size: 0,
    rawSize: 0,
    file: f,
  };
}

/** One finished recording goes (by its id; a v1.41 or v1 one — its own key). */
export async function forgetKept(rec: KeptRec): Promise<void> {
  if (rec.file) {
    try {
      localStorage.removeItem(LEGACY);
    } catch {
      // nothing kept there
    }
    await write((st) => st.delete('file'));
    return;
  }
  await write((st) => st.delete(`file:${rec.id}`));
}

/** «Отменить» of a deletion: the same recording back. */
export async function putKept(rec: KeptRec): Promise<void> {
  if (rec.file) await write((st) => st.put(rec.file, 'file'));
  else {
    const stored = await toStored(rec);
    await write((st) => st.put(stored, `file:${rec.id}`));
  }
}
