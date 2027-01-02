import Dexie, { type Table } from 'dexie';
import { db } from '../../db/db';
import { LOCAL_TABLES, markRemote, nextStamp, onLocalChange, STAMP } from '../../db/syncHooks';
import { nowIso } from '../../domain/dates';
import type { Media, MediaBlob } from '../../domain/types';
import { garageNamed } from '../../product';
import { inLanes } from '../lanes';
import { cardOf } from '../photoSize';
import { SERVER } from '../../server';
import { filesAgain, heardEpoch, recordsAgain } from './again';
import { addressAllowed, callJson, getFile, parseAddress, putFile, SyncError } from './api';
import { stillMine } from './baseMark';
import { accountNow, isMechanic, sends, type Account } from './identity';
import { jobsSure, topUpNumbers } from './numbers';
import { readRelay, RELAY } from './relay';
import { dropStarter, markLost } from './lost';
import { NEAR, nearNow, onNearLost, serverBase, serverFetch, setNear } from './route';
import { baseMoved, installId, offloadOn, onConfigElsewhere, resetSyncState, setSyncConfig, setSyncState, staleWindow, syncConfig, syncState, type SyncConfig } from './config';

/*
 * Syncing with the garage's server (v0.40): the app keeps working on its own data; in the background it sends what
 * changed here (records stamped since the last push, deletions, new photos' files) and takes what changed on the other
 * devices. The last write wins (on the server, by arrival); a record changed here and not yet sent is not overwritten
 * by the server's (it goes up next and wins); a job's numbers (`counters`) only go up.
 *
 * Photos and PDFs, once the server has them, leave the phone (`offloadOn`): their small previews (and a card's photo)
 * stay, the original is fetched from the server when it is opened (`remoteMedia`). Signatures and small files stay.
 *
 * The main device (v0.41.1, the user's rule: «the iPhone's data is the main source; at the first sync what is on the
 * phone shows on the other devices, and nothing of theirs comes into it»): a phone with data, connecting, makes its
 * data the garage's — sent whole, then everything it does not have is deleted on the server and so on every other
 * device (`makeMain`, `/api/sync/replace`). Nothing is synced until the device's choice is made (`finishPairing`);
 * two sets of data are never mixed at a first connection: one replaces the other. After that, both ways.
 */

type Row = Record<string, unknown>;
export interface Change {
  t: string;
  k: string;
  d: Row | null;
  r?: number;
  /** A copy (v0.41.2): taken from the server and never changed here — kept there only if the server has nothing for it. */
  c?: 1;
}

/** A change that waits for its job to come back to the garage (sync/again.ts). */
export interface Apart {
  t: string;
  k: string;
  c?: 1;
}

/** A file this size and up leaves the phone once the server has it (a signature, a logo stay). */
const OFFLOAD_MIN = 48 * 1024;

export const synced = (): Table[] => db.tables.filter((t) => !LOCAL_TABLES.has(t.name));
const tableOf = (name: string): Table | undefined => (LOCAL_TABLES.has(name) ? undefined : db.tables.find((t) => t.name === name));
export const keyOf = (table: Table, row: Row) => String(row[table.schema.primKey.keyPath as string]);
export function strip(row: Row): Row {
  const { [STAMP]: _stamp, ...rest } = row;
  return rest;
}

/* ---------- Records ---------- */

/** Photos whose own files are not on the server yet (sent first, then the photo's record — `held`). */
async function filesWaiting(ids: string[]): Promise<Set<string>> {
  const rows = await db.mediaBlobs.bulkGet(ids);
  // A photo goes once its preview and card are there (`ready`, v0.41.3): its original follows.
  return new Set(ids.filter((_, i) => rows[i] && rows[i]!.up !== 1 && rows[i]!.ready !== 1));
}

/** Sent in parts. Given back: what has to wait for its job (`no_job`, mechanic.mjs) — kept here, sent again when more has come. */
async function sendChanges(cfg: SyncConfig, changes: Change[]): Promise<Apart[]> {
  const apart: Apart[] = [];
  let batch: Change[] = [];
  let size = 0;
  const flush = async () => {
    while (batch.length) {
      await stillMine();
      try {
        await callJson(cfg, '/api/sync/push', { method: 'POST', body: { changes: batch }, timeout: 90_000 });
        batch = [];
      } catch (e) {
        const waits = e instanceof SyncError && e.body.code === 'no_job' ? new Set((e.body.waits ?? []).map((w) => `${w.t} ${w.k}`)) : undefined;
        if (waits?.size) {
          const left = batch.filter((c) => !waits.has(`${c.t} ${c.k}`));
          if (left.length === batch.length) throw e;
          apart.push(...batch.filter((c) => !left.includes(c)).map(({ t, k, c }) => ({ t, k, ...(c ? { c } : {}) })));
          batch = left;
          continue;
        }
        // Not a mechanic's to change: this one is put back as the server has it, the rest goes on.
        const at = refusedOne(e) ? batch.findIndex((c) => c.t === (e as SyncError).body.t && c.k === (e as SyncError).body.k) : -1;
        if (at < 0) throw e;
        await putBack(batch[at], (e as SyncError).body.d);
        batch.splice(at, 1);
      }
    }
    size = 0;
  };
  for (const c of changes) {
    const s = c.d ? JSON.stringify(c.d).length : 8;
    if (batch.length && (batch.length >= 400 || size + s > 1_500_000)) await flush();
    batch.push(c);
    size += s;
  }
  await flush();
  return apart;
}
/** …and when they were last tried: at which of the server's changes (each start — once more). */
let apartAt: number | undefined;

/** The commercial server took a batch of a mechanic's for one change in it that is not his to make. */
const refusedOne = (e: unknown): boolean => e instanceof SyncError && e.status === 403 && !!e.body.t && !!e.body.k;
/** The garage is suspended: nothing is taken, everything is given. */
const suspendedNow = (e: unknown): boolean => e instanceof SyncError && e.status === 403 && e.body.code === 'suspended';

/** A change refused for good (v. mechanic.mjs): the server's record in its place — none there: gone here too — and he is told once. */
async function putBack(c: Change, theirs: Row | null | undefined): Promise<void> {
  const table = tableOf(c.t);
  if (!table) return;
  await db.transaction('rw', table, async () => {
    markRemote(Dexie.currentTransaction);
    const row = (await table.get(c.k)) as Row | undefined;
    if (theirs) await table.put({ ...theirs, [table.schema.primKey.keyPath as string]: c.k, [STAMP]: 0 });
    else if (theirs === null || !row) await table.delete(c.k);
    else await table.put({ ...row, [STAMP]: 0 });
  });
  // (a copy sent again is nothing he did)
  if (!c.c) setSyncState({ refused: (syncState().refused ?? 0) + 1 });
}

const withApart = (was: Apart[], more: Apart[]): Apart[] | undefined => {
  const all = [...new Map([...was, ...more].map((x) => [`${x.t} ${x.k}`, x])).values()];
  return all.length ? all : undefined;
};

/** What changed here since the last push (everything, the first time), sent in parts. */
async function pushRecords(cfg: SyncConfig): Promise<number> {
  const st = syncState();
  // Changes after this moment are left for the next push (they get later stamps).
  const mark = nextStamp();
  const changes: Change[] = [];
  const tombs = await db.syncTombs.toArray();
  for (const tomb of tombs) {
    const table = sends(tomb.t) ? tableOf(tomb.t) : undefined;
    // Brought back since («Отменить»): sent as it is now, not as deleted.
    if (!table || (await table.get(tomb.k))) continue;
    changes.push({ t: tomb.t, k: tomb.k, d: null });
  }
  // A photo's record goes once its files are there (v0.41.2): another device shows it at once, never an empty frame.
  const held = new Set(st.held ?? []);
  const sent = new Set<string>();
  for (const table of synced()) {
    if (!sends(table.name)) continue;
    const rows = (st.initialDone ? await table.where(STAMP).above(st.pushedT).toArray() : await table.toArray()) as Row[];
    const waiting = table.name === 'media' ? await filesWaiting(rows.map((r) => keyOf(table, r))) : undefined;
    for (const row of rows) {
      const k = keyOf(table, row);
      if (waiting?.has(k)) {
        held.add(k);
        continue;
      }
      if (table.name === 'media') sent.add(k);
      // Everything at a first connection: what came from the server and was not changed here goes as a copy — it
      // never brings back what was deleted there since, or overrides a newer version.
      if (!st.initialDone && row[STAMP] === 0) changes.push({ t: table.name, k, d: strip(row), c: 1 });
      else changes.push({ t: table.name, k, d: strip(row) });
    }
  }
  if (held.size) {
    const still = await filesWaiting([...held]);
    for (const k of [...held]) {
      if (still.has(k)) continue;
      held.delete(k);
      const row = (await db.media.get(k)) as Row | undefined;
      if (row && !sent.has(k)) changes.push({ t: 'media', k, d: strip(row) });
    }
  }
  // What waited for its job: once more, when something has come since.
  const waited = st.apart ?? [];
  const again = waited.length > 0 && apartAt !== st.cursor;
  if (again) {
    const going = new Set(changes.map((c) => `${c.t} ${c.k}`));
    for (const { t, k, c } of waited) {
      const row = going.has(`${t} ${k}`) ? undefined : ((await tableOf(t)?.get(k)) as Row | undefined);
      if (row) changes.push({ t, k, d: strip(row), ...(c ? { c } : {}) });
    }
    apartAt = st.cursor;
  }
  const apart = await sendChanges(cfg, changes);
  // The server has these jobs now: their numbers are its own (taken as they were, or renumbered — that comes next).
  jobsSure(changes.filter((c) => c.t === 'orders').map((c) => c.k));
  if (tombs.length) await db.syncTombs.bulkDelete(tombs.map((t) => t.n!));
  setSyncState({ pushedT: Math.max(st.pushedT, mark), initialDone: true, held: [...held], apart: withApart(again ? [] : waited, apart) });
  return changes.length;
}

/** The server's changes written here — as they are, in one transaction marked as the server's (db/syncHooks). */
/**
 * Told whenever the garage's data changed on this device — written here, or brought from the server (v0.74: the
 * notifications' plan is made again from the data as it now is, services/notify.ts).
 */
const dataSubs = new Set<() => void>();
export function onDataChanged(fn: () => void): () => void {
  dataSubs.add(fn);
  return () => void dataSubs.delete(fn);
}
const dataChanged = () => dataSubs.forEach((f) => f());

export async function applyChanges(changes: Change[]): Promise<void> {
  const { pushedT, apart } = syncState();
  // (his change waits for its job: the server's record does not go over it)
  const waits = new Set((apart ?? []).filter((x) => !x.c).map((x) => `${x.t} ${x.k}`));
  const tables = [...new Set(changes.map((c) => c.t))].map(tableOf).filter((t): t is Table => !!t);
  if (!tables.length) return;
  // Deleted here and not sent yet (audit 25/11): this device's deletion goes up next and wins, as a change here does —
  // another device's version of the record does not bring it back (and with it, say, a debt payment's job payment).
  const gone = new Set((await db.syncTombs.toArray()).map((t) => `${t.t}\u0000${t.k}`));
  // (Told after this call's own work; the listeners wait a few seconds before they read anyway.)
  setTimeout(dataChanged, 0);
  await db.transaction('rw', tables, async () => {
    markRemote(Dexie.currentTransaction);
    for (const c of changes) {
      const table = tableOf(c.t);
      if (!table) continue;
      const local = (await table.get(c.k)) as Row | undefined;
      // Changed here and not sent yet: this device's goes up next (and wins).
      if (local && (Number(local[STAMP] ?? 0) > pushedT || waits.has(`${c.t} ${c.k}`))) continue;
      if (!local && gone.has(`${c.t}\u0000${c.k}`)) continue;
      if (c.d === null) {
        if (local) await table.delete(c.k);
        continue;
      }
      // Put under the change's own key (v0.45): a record the server wrote without its id inside (its renumbering of
      // v0.42.3 did) went nowhere — and stopped every change after it on this device.
      const key = table.schema.primKey.keyPath as string;
      if (c.t === 'counters') {
        // Numbers only go up — unless the main device's own are given (`reset`): taken as they are.
        const { reset, ...counter } = c.d;
        if (local && Number(local.value) > Number(counter.value) && !reset) continue;
        // The main device's numbers (v0.84.2): those kept for this device went with the data before — asked anew.
        if (reset && c.k === 'order') setSyncState({ numbers: [] });
        await table.put({ ...counter, [key]: c.k, [STAMP]: 0 });
        continue;
      }
      await table.put({ ...c.d, [key]: c.k, [STAMP]: 0 });
    }
  });
}

/** The tables added in v0.43 — the first version that keeps the list of tables it took (`SyncState.tables`). */
const ADDED_IN_V043 = ['drivers'];

/**
 * A table this version has and the one before it did not (v0.43: `drivers`): what the server had of it came while
 * this device skipped it (`applyChanges` has nowhere to put it) and its cursor went past — taken once, from the start,
 * that table only. Without a cursor yet (pairing) everything comes anyway.
 */
async function catchUp(cfg: SyncConfig): Promise<void> {
  const now = synced().map((t) => t.name);
  const st = syncState();
  const known = st.tables ?? now.filter((n) => !ADDED_IN_V043.includes(n));
  const fresh = now.filter((n) => !known.includes(n));
  if (fresh.length && st.cursor > 0) {
    const end = st.cursor;
    let since = 0;
    for (;;) {
      const res = await callJson<{ changes: Change[]; cursor: number; more: boolean }>(cfg, `/api/sync/pull?since=${since}&limit=1000`, { timeout: 90_000 });
      const theirs = res.changes.filter((c) => fresh.includes(c.t) && (c.r ?? 0) <= end);
      if (theirs.length) await applyChanges(theirs);
      since = res.cursor;
      if (!res.more || since >= end) break;
    }
  }
  if (!st.tables || now.some((n) => !st.tables!.includes(n))) setSyncState({ tables: now });
}

/**
 * What a device never took, filled in once (v0.62.1, the user: «в телефоне все долги отображаются, а на ПК только
 * новые»). A device that went from a version before v0.43 (no list of tables kept) straight to one with more tables took
 * all but `drivers` for tables it had always had: the invoices from before the app, written on the server while it was
 * still on the old version (skipped — nowhere to put them — its cursor past them), never came, and the company's old
 * debts were not on the computer. Once: everything the server has up to this device's cursor that it has no record of —
 * and has not deleted itself (a deletion still to go) — is put here as the server's. Nothing this device has is
 * overwritten. A device starting from nothing takes it all anyway and does not need it.
 */
async function fillHoles(cfg: SyncConfig): Promise<void> {
  const st = syncState();
  if (st.holes) return;
  if (!(st.cursor > 0)) {
    setSyncState({ holes: 1 });
    return;
  }
  if (st.replacing || !st.initialDone) return;
  const end = st.cursor;
  let since = 0;
  for (;;) {
    const res = await callJson<{ changes: Change[]; cursor: number; more: boolean }>(cfg, `/api/sync/pull?since=${since}&limit=1000`, { timeout: 90_000 });
    const theirs = res.changes.filter((c) => c.d !== null && (c.r ?? 0) <= end && !!tableOf(c.t));
    if (theirs.length) await putMissing(theirs);
    since = res.cursor;
    if (!res.more || since >= end) break;
  }
  setSyncState({ holes: 1 });
}

/** The server's records this device has nothing of (no record, no deletion of its own waiting to go): put as they are. */
async function putMissing(changes: Change[]): Promise<void> {
  const tombs = new Set((await db.syncTombs.toArray()).map((x) => `${x.t}\u0000${x.k}`));
  const byTable = new Map<string, Change[]>();
  for (const c of changes) if (!tombs.has(`${c.t}\u0000${c.k}`)) byTable.set(c.t, [...(byTable.get(c.t) ?? []), c]);
  const tables = [...byTable.keys()].map(tableOf).filter((t): t is Table => !!t);
  if (!tables.length) return;
  await db.transaction('rw', tables, async () => {
    markRemote(Dexie.currentTransaction);
    for (const table of tables) {
      const list = byTable.get(table.name)!;
      const have = await table.bulkGet(list.map((c) => c.k));
      const key = table.schema.primKey.keyPath as string;
      const missing = list.filter((_, i) => !have[i]).map((c) => ({ ...c.d!, [key]: c.k, [STAMP]: 0 }));
      if (missing.length) await table.bulkPut(missing);
    }
  });
}

async function pullRecords(cfg: SyncConfig): Promise<number> {
  await catchUp(cfg);
  await fillHoles(cfg);
  let cursor = syncState().cursor;
  let n = 0;
  for (;;) {
    // After a loss (v1.133.1, lost.ts) this device's own records too: they are nowhere else.
    const refill = !!syncState().refill;
    const res = await callJson<{ changes: Change[]; cursor: number; more: boolean; main?: MainDevice | null; mediaKey?: string; relay?: { url: string }; epoch?: number }>(cfg, `/api/sync/pull?since=${cursor}&limit=1000${refill ? '&own=1' : ''}`, { timeout: 90_000 });
    // Started again from the beginning while this was asked: its answer is of the base before.
    if (syncState().cursor !== cursor) {
      cursor = syncState().cursor;
      continue;
    }
    if (res.changes.length) await applyChanges(res.changes);
    if (syncState().cursor !== cursor) {
      cursor = syncState().cursor;
      continue;
    }
    if (res.main !== undefined) setSyncState({ main: res.main });
    heardEpoch(res.epoch);
    // This device's key for its pictures and videos (given since v0.41.3) and where the server leaves its address
    // (v0.42.2): kept with the connection.
    const now = syncConfig();
    if (now && now.token === cfg.token) {
      const patch: Partial<SyncConfig> = {};
      if (res.mediaKey && now.mediaKey !== res.mediaKey) patch.mediaKey = res.mediaKey;
      if (res.relay?.url && now.relayUrl !== res.relay.url) patch.relayUrl = res.relay.url;
      if (Object.keys(patch).length) setSyncConfig({ ...now, ...patch });
    }
    const photos = res.changes.filter((c) => c.t === 'media' && c.d && c.d.kind === 'photo');
    if (photos.length) arrived?.(photos.map((c) => ({ id: c.k, card: isCover(String(c.d!.slot ?? '')) })));
    n += res.changes.length;
    cursor = res.cursor;
    setSyncState(refill && !res.more ? { cursor, refill: false } : { cursor });
    if (!res.more) return n;
  }
}

/** Another device is the main one: this one may not replace the garage's data (nothing is sent — nothing is mixed). */
async function mayBeMain(cfg: SyncConfig): Promise<void> {
  const st = await callJson<{ main?: MainDevice | null }>(cfg, '/api/status', { timeout: 30_000 });
  setSyncState({ main: st.main ?? null });
  if (st.main && st.main.id !== cfg.deviceId) throw new SyncError(409, 'main');
}

/** The main device's data becomes the garage's: what it does not have is deleted on the server (and the others). */
async function replaceServer(cfg: SyncConfig): Promise<void> {
  const keys: Record<string, string[]> = {};
  let counters: { name: string; value: number }[] = [];
  for (const table of synced()) {
    keys[table.name] = (await table.toCollection().primaryKeys()).map(String);
    // Its own numbers are taken as they are; one it only had from the server stays the server's.
    if (table.name === 'counters')
      counters = ((await table.toArray()) as { name: string; value: number; _t?: number }[]).filter((c) => c._t !== 0).map((c) => ({ name: c.name, value: c.value }));
  }
  // The database lost meanwhile (v1.133.1): its empty lists would delete everything on the server.
  if (!syncState().replacing || syncState().refill) return;
  await callJson(cfg, '/api/sync/replace', { method: 'POST', body: { keys, counters }, timeout: 90_000 });
  // The numbers kept for devices went with the data replaced (v0.84.2): kept anew from this device's.
  setSyncState({ replacing: false, main: { id: cfg.deviceId, name: cfg.deviceName }, numbers: [] });
}

/* ---------- Photos and files ---------- */

/** Photo slots that may be a car's main photo (services/cover.ts): their cards are brought ahead. */
const COVERS = new Set(['cover', 'front_left', 'front_right', 'front', 'rear_left', 'rear_right', 'left', 'right', 'rear']);
const isCover = (slot: string) => COVERS.has(slot);

type Arrived = (list: { id: string; card: boolean }[]) => void;
let arrived: Arrived | null = null;
/** Told of the photos that came from other devices (services/media.ts brings their previews ahead). */
export function onMediaArrived(fn: Arrived) {
  arrived = fn;
}

/**
 * How many files go at once (v1.89, the server audit 17/12): one at a time, each file waited for its own trip through the
 * tunnel (0.3–2 s before a byte went) — ten photos, thirty files, half a minute of waiting alone.
 */
export const FILE_LANES = 3;

/** Sends the photos' files; true when a photo whose record was held can go now (its record is sent at once). */
async function pushMedia(server: SyncConfig): Promise<boolean> {
  // Files to this computer's own server when it is the one (v0.42.3).
  const cfg = { ...server, url: filesBase(server) };
  if (!syncState().mediaScanned) {
    // Photos from before syncing: each one waits to be sent.
    await db.mediaBlobs.filter((r) => r.up === undefined).modify({ up: 0 });
    setSyncState({ mediaScanned: true });
  }
  const ids = await db.mediaBlobs.where('up').equals(0).primaryKeys();
  let released = false;
  // (a file that is not this mechanic's to give: kept here, sent no more)
  const kept = new Set<string>();
  const given = async (id: string, variant: 'thumb' | 'card' | 'blob', file: Blob) => {
    await stillMine();
    try {
      await putFile(cfg, id, variant, file);
      return true;
    } catch (e) {
      if (!refusedOne(e)) throw e;
      await db.mediaBlobs.update(id, { up: 1 });
      kept.add(id);
      return false;
    }
  };
  const release = (id: string) => {
    if (syncState().held?.includes(id)) {
      released = true;
      void syncRecords();
    }
  };
  // The small ones first (v0.41.3) — and since v1.89 of every photo waiting, before any original: the previews and a photo's
  // card show it on the other devices (its record goes now), while the originals are still on their way.
  const sent: { id: string; row: MediaBlob; media: Media | undefined }[] = [];
  await inLanes(ids, FILE_LANES, async (id) => {
    const row = await db.mediaBlobs.get(id);
    if (!row || row.up) return;
    const media = await db.media.get(id);
    await stillMine();
    sent.push({ id, row, media });
    // (sent before, its original not: the small ones are there already)
    if (!media || row.ready) return;
    if (row.thumb && !(await given(id, 'thumb', row.thumb))) return;
    if (media.kind === 'photo' && (row.blob || row.card)) {
      const card = row.card ?? (await cardOf(row.blob!));
      if (card) {
        await putFile(cfg, id, 'card', card);
        if (!row.card) await db.mediaBlobs.update(id, { card });
      }
      await db.mediaBlobs.update(id, { ready: 1 });
      release(id);
    } else if (media.slot === 'scan' && row.card) {
      // A paper's scan (v1.67.1): its page for the screen first — it shows on the other devices while its PDF goes.
      await putFile(cfg, id, 'card', row.card);
      await db.mediaBlobs.update(id, { ready: 1 });
      release(id);
    }
  });
  sent.sort((x, y) => ids.indexOf(x.id) - ids.indexOf(y.id));
  await inLanes(sent, FILE_LANES, async ({ id, row, media }) => {
    if (kept.has(id)) return;
    if (media && row.blob && !(await given(id, 'blob', row.blob))) return;
    const off = !!media && offloadOn() && !!row.blob && row.blob.size >= OFFLOAD_MIN && media.kind !== 'signature';
    await db.mediaBlobs
      .where('id')
      .equals(id)
      .modify((r) => {
        r.up = 1;
        // A file never changes (a turned photo is a new one): the one sent is the one here.
        if (off) delete r.blob;
      });
    // (its original is not here to be sent: not told as one that went)
    if (!media || row.lost) return release(id);
    const st = syncState();
    setSyncState({ uploaded: (st.uploaded ?? 0) + 1, freedBytes: (st.freedBytes ?? 0) + (off ? row.blob!.size : 0) });
    // Its record waited for it: it goes now, while the next photos are still being sent.
    release(id);
  });
  return released;
}

/** Turned on later: files the server already has leave the phone now. */
async function offloadSent(): Promise<void> {
  if (!offloadOn() || syncState().offloadSwept) return;
  let freed = 0;
  const kinds = new Map((await db.media.toArray()).map((m) => [m.id, m.kind]));
  await db.mediaBlobs
    .where('up')
    .equals(1)
    .modify((r) => {
      if (r.blob && r.blob.size >= OFFLOAD_MIN && kinds.get(r.id) && kinds.get(r.id) !== 'signature') {
        freed += r.blob.size;
        delete r.blob;
      }
    });
  setSyncState({ offloadSwept: true, freedBytes: (syncState().freedBytes ?? 0) + freed });
}

const inflight = new Map<string, Promise<Blob | undefined>>();
/** A photo's (PDF's…) file from the server, when it is not on this device (none — no server, offline, not there). */
export function remoteMedia(id: string, variant: 'blob' | 'thumb' | 'card'): Promise<Blob | undefined> {
  const cfg = syncConfig();
  if (!cfg) return Promise.resolve(undefined);
  const key = `${id}:${variant}`;
  let p = inflight.get(key);
  if (!p) {
    // By the file's own address (v0.42.3), kept by the browser: what a picture or the viewer has loaded already is
    // not downloaded a second time (to share, to save).
    const src = remoteMediaSrc(id, variant);
    p = (src ? cachedFile(src) : getFile({ ...cfg, url: filesBase(cfg) }, id, variant))
      .catch(() => undefined)
      .finally(() => inflight.delete(key));
    inflight.set(key, p);
  }
  return p;
}

/** A file by its own address, from the browser's cache when it is there (the server marks files as never changing). */
async function cachedFile(src: string): Promise<Blob | undefined> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 120_000);
  try {
    const res = await fetch(src, { signal: ctl.signal, cache: 'force-cache' });
    if (res.status === 404) return undefined;
    if (!res.ok) throw new SyncError(res.status, res.statusText);
    return await res.blob();
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- This computer's own server (v0.42.3) ---------- */

const phoneLike = () => typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

/**
 * On the computer the garage's server runs on (v0.42.3, the user: «на десктопной версии фотографии и видео открываются
 * очень [медленно]»): photos and videos come straight from it — not out through the tunnel and back (≈1 s a file and the
 * garage's upload speed: a 12 MB video 8.6 s, straight 0.2 s). Checked once: this device's own key must work there (the
 * same server). Anywhere else — or if the browser does not allow it — through the tunnel, as before.
 * v1.89 (the server audit 17/12): every call of this device, not only its files (route.ts), and its stream of events —
 * there a stream passes, the quick tunnel does not (`asking`).
 */
export async function findNearServer(): Promise<boolean> {
  const cfg = syncConfig();
  if (!cfg || cfg.cloud || phoneLike() || typeof fetch === 'undefined' || cfg.url === NEAR) return false;
  const was = nearNow();
  if (was?.token === cfg.token && (was.ok || Date.now() < was.again)) return was.ok;
  setNear({ token: cfg.token, ok: false, at: Date.now(), again: Date.now() + 10 * 60_000 });
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 2000);
  let ok = false;
  try {
    const init = { headers: { Authorization: `Bearer ${cfg.token}`, 'X-Sync': '2' }, signal: ctl.signal, cache: 'no-store', targetAddressSpace: 'loopback' } as RequestInit;
    const res = await fetch(`${NEAR}/api/status`, init);
    ok = res.ok && syncConfig()?.token === cfg.token;
  } catch {
    // not this computer, or not allowed: the tunnel
  } finally {
    clearTimeout(timer);
  }
  if (ok) {
    nearTries = 0;
    setNear({ token: cfg.token, ok: true, at: Date.now(), again: 0 });
    // found now: the events from it, by its stream (v1.89)
    if (!was?.ok && started) relisten();
  } else if (nearTries > 0 && nearTries < 10) {
    // lost a moment ago (it starts again in seconds): looked for again in half a minute, ten times, not in ten minutes
    nearTries++;
    setNear({ token: cfg.token, ok: false, at: Date.now(), again: Date.now() + 30_000 });
    lookNearLater(30_000);
  }
  return ok;
}
let nearLook: ReturnType<typeof setTimeout> | undefined;
let nearTries = 0;
function lookNearLater(ms: number) {
  clearTimeout(nearLook);
  nearLook = setTimeout(() => void findNearServer(), ms);
}
onNearLost(() => {
  nearTries = 1;
  // the tunnel meanwhile: the stream reopened there now; this computer's server looked for again in 15 s
  if (started) relisten();
  lookNearLater(15_000);
});

/** Where this device's files come from and go to: this computer's own server when it is here, else its address. */
export function filesBase(cfg: SyncConfig): string {
  return serverBase(cfg);
}

/**
 * A file's own address on the server (v0.41.3): a picture or a video element loads it by itself — streamed, shown as it
 * comes, kept by the browser. None without this device's media key (connected before it was given: the next sync).
 */
export function remoteMediaSrc(id: string, variant: 'blob' | 'thumb' | 'card' = 'blob'): string | undefined {
  const cfg = syncConfig();
  if (!cfg?.mediaKey) return undefined;
  return `${filesBase(cfg)}/api/media/${encodeURIComponent(id)}/${variant}?d=${encodeURIComponent(cfg.deviceId)}&k=${encodeURIComponent(cfg.mediaKey)}`;
}

/** A card made here from the server's original: the server keeps it too (best effort). */
export function sendCard(id: string, card: Blob) {
  const cfg = syncConfig();
  if (cfg) void putFile({ ...cfg, url: filesBase(cfg) }, id, 'card', card).catch(() => undefined);
}

/* ---------- Running ---------- */

/*
 * Two lanes (v0.41.2, the user: «данные передавались моментально»): records — sent an eighth of a second after a
 * change, taken the moment the server says another device changed something (`listen`); files — the photos' and
 * PDFs' files, sent on their own, so a photo being sent never holds up a job, a payment, a note.
 */

let recRun: Promise<void> | null = null;
let recAgain = false;
let fileRun: Promise<void> | null = null;
let fileAgain = false;
let failures = 0;

export async function pendingCount(): Promise<number> {
  const st = syncState();
  let n = (await db.syncTombs.count()) + (await db.mediaBlobs.where('up').equals(0).count());
  for (const table of synced()) if (sends(table.name)) n += await table.where(STAMP).above(st.pushedT).count();
  for (const { t, k, c } of st.apart ?? []) {
    const row = c ? undefined : ((await tableOf(t)?.get(k)) as Row | undefined);
    if (row && !(Number(row[STAMP] ?? 0) > st.pushedT)) n++;
  }
  return n;
}

/**
 * What only the person can put right (v0.42.1, the user: «пишет нет связи с сервером — исправь, чтобы не было никогда
 * таких сообщений»): this device cut off on the server, an app too old for it, another device the main one. Anything
 * else — no network, the server starting again, the tunnel's moment, the app just back from the background — is not
 * a message: it is tried again, quietly, in seconds (what waits stays here and goes then).
 */
export function lastingError(e: unknown): 'revoked' | 'update' | 'main' | undefined {
  if (!(e instanceof SyncError)) return undefined;
  return e.status === 401 ? 'revoked' : e.status === 426 ? 'update' : e.status === 409 ? 'main' : undefined;
}

/** Signed out by the commercial server (its key works no more): nothing is asked of it till the person signs in again. */
const signedOut = (cfg: SyncConfig): boolean => !!cfg.cloud && syncState().lastError === 'revoked';

function failed(e: unknown, cfg: SyncConfig) {
  // (this base is another garage's now: the window opens anew)
  if (staleWindow() || (e as Error)?.message === 'moved') return baseMoved();
  // The key it was sent with was changed for a new one meanwhile (signed in again): the word is of the old one.
  if (e instanceof SyncError && e.status === 401 && syncConfig() && syncConfig()!.token !== cfg.token) {
    setSyncState({ busy: false }, false);
    return scheduleSync(0);
  }
  failures++;
  const err = lastingError(e);
  setSyncState({ lastError: err, busy: false });
  void pendingCount().then((pending) => setSyncState({ pending }, false), () => undefined);
  // Tried again soon, a little less often each time (2, 4, 8 … at most every 30 s) — the server started again is
  // found in seconds.
  if (err !== 'revoked') scheduleSync(Math.min(30_000, 1000 * 2 ** Math.min(failures, 5)));
  // Not reached at all: its address may be new (the computer restarted) — looked up where the server leaves it.
  if (!err) void findServer();
}

let finding: Promise<boolean> | null = null;
let lookedAt = 0;

/**
 * The server not reached: its address may have changed — the computer started again, and its free tunnel with a new
 * address (v0.42.2). The address the server left on the relay is read; if it is another one and this device's own key
 * works there (the same server — another would not know it), syncing goes on there. At most every 30 s (`now`: at
 * once); quiet either way.
 */
export function findServer(now = false): Promise<boolean> {
  if (finding) return finding;
  const cfg = syncConfig();
  if (!cfg || (!now && Date.now() - lookedAt < 30_000)) return Promise.resolve(false);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(false);
  // The commercial server is where the build says, nowhere else is asked: a device connected at its address of before moves over.
  if (cfg.cloud && (!SERVER || SERVER === cfg.url)) return Promise.resolve(false);
  lookedAt = Date.now();
  finding = (async () => {
    try {
      const relay = cfg.relayUrl ?? RELAY;
      if (!cfg.cloud && !addressAllowed(relay)) return false;
      const left = cfg.cloud ? { u: SERVER } : await readRelay(relay, cfg.token);
      const url = left ? parseAddress(left.u).url : '';
      if (!url || url === cfg.url || !addressAllowed(url)) return false;
      await callJson({ url, token: cfg.token }, '/api/status', { timeout: 15_000 });
      const here = syncConfig();
      if (!here || here.token !== cfg.token) return false;
      setSyncConfig({ ...here, url });
      relisten();
      scheduleSync(0);
      return true;
    } catch {
      return false;
    } finally {
      finding = null;
    }
  })();
  return finding;
}

/** A garage suspended takes nothing: asked with a word whether it is active again, not by sending everything each time. */
async function mayWrite(cfg: SyncConfig): Promise<boolean> {
  if (!syncState().suspended) return true;
  const me = await callJson<{ garage?: { state?: string } }>(cfg, '/api/account/me', { timeout: 30_000 });
  if (me.garage?.state !== 'active') return false;
  setSyncState({ suspended: undefined });
  scheduleSync(0);
  return true;
}

/** Records: send, take — once at a time (asked again meanwhile: once more after). */
export function syncRecords(): Promise<void> {
  if (recRun) {
    recAgain = true;
    return recRun;
  }
  const cfg = syncConfig();
  // Not connected: nothing to do (checked before the run is set — a run that ended at once would leave it set).
  if (!cfg || signedOut(cfg) || staleWindow()) return Promise.resolve();
  recRun = (async () => {
    setSyncState({ busy: true }, false);
    try {
      do {
        recAgain = false;
        const replacing = syncState().replacing;
        if (await mayWrite(cfg)) {
          try {
            if (replacing) await mayBeMain(cfg);
            await pushRecords(cfg);
            if (replacing && syncState().replacing) await replaceServer(cfg);
          } catch (e) {
            if (!suspendedNow(e)) throw e;
            setSyncState({ suspended: true });
          }
        }
        await pullRecords(cfg);
        // Brought back from a copy: what it lost is here (sync/again.ts).
        if (syncState().again && !syncState().again!.files && !syncState().suspended) {
          await recordsAgain(async (list) => {
            const apart = await sendChanges(cfg, list);
            if (apart.length) setSyncState({ apart: withApart(syncState().apart ?? [], apart) });
          });
          // (a job's number may have been taken meanwhile: its own comes back)
          recAgain = true;
        }
        // (something came: what waits for its job is tried once more)
        if (syncState().apart && apartAt !== syncState().cursor && !syncState().suspended) recAgain = true;
        // A few job numbers kept for this device, for jobs made without the server (v0.84.2). Inside the loop: a sync
        // asked for meanwhile (making this device the main one) is not lost.
        if (!isMechanic() && !syncState().suspended) await topUpNumbers(cfg);
      } while (recAgain);
      failures = 0;
      setSyncState({ lastAt: nowIso(), lastError: undefined, busy: false });
    } catch (e) {
      failed(e, cfg);
    } finally {
      recRun = null;
    }
  })();
  return recRun;
}

/** Files: the photos' (PDFs'…) files sent, and those the server has leave this device. */
function syncFiles(): Promise<void> {
  if (fileRun) {
    fileAgain = true;
    return fileRun;
  }
  const cfg = syncConfig();
  if (!cfg || staleWindow()) return Promise.resolve();
  // (nothing goes now: how much waits is still said)
  if (signedOut(cfg) || syncState().suspended) return pendingCount().then((pending) => setSyncState({ pending }, false));
  fileRun = (async () => {
    try {
      let released = false;
      do {
        fileAgain = false;
        if (await pushMedia(cfg)) released = true;
        await filesAgain({ ...cfg, url: filesBase(cfg) }, FILE_LANES);
        await offloadSent();
      } while (fileAgain);
      // The photos' records that waited for their files: sent (the last of them is in by the time this ends).
      if (released) await syncRecords();
      setSyncState({ pending: await pendingCount() }, false);
    } catch (e) {
      if (suspendedNow(e)) setSyncState({ suspended: true });
      else failed(e, cfg);
    } finally {
      fileRun = null;
    }
  })();
  return fileRun;
}

/**
 * What the other devices changed, here (v1.122): before something heard late is written onto a record — a row goes to the server whole, and
 * one not read since the morning would undo what was put right elsewhere. At once — with no server, or in step a moment ago. False — not
 * known (no connection, a long sync): to be asked again.
 */
export async function recordsFresh(ms = 10_000): Promise<boolean> {
  const s = syncState();
  if (!syncConfig() || (s.lastAt && !s.busy && Date.now() - Date.parse(s.lastAt) < 20_000)) return true;
  await Promise.race([syncRecords(), new Promise<void>((done) => setTimeout(done, ms))]);
  return syncState().lastAt !== s.lastAt;
}

/** Everything: the records, then the files. */
export async function syncNow(): Promise<void> {
  await syncRecords();
  await syncFiles();
}

let timer: ReturnType<typeof setTimeout> | undefined;
export function scheduleSync(ms = 3000) {
  if (!syncConfig()) return;
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), ms);
}

/* ---------- Told at once (v0.41.2) ---------- */

let stream: AbortController | null = null;
let streamTries = 0;
let heard = 0;
let reopen: ReturnType<typeof setTimeout> | undefined;

/** The number of the server's change in an event (`data: {"rev": N}`); a comment (`: ping`) — none. */
export function eventRev(block: string): number | undefined {
  const data = block
    .split('\n')
    .filter((l) => l.startsWith('data:'))
    .map((l) => l.slice(5).trim())
    .join('');
  if (!data) return undefined;
  try {
    const rev = Number((JSON.parse(data) as { rev?: unknown }).rev);
    return Number.isFinite(rev) ? rev : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What the server says on the stream besides the data's changes (v0.78: `{"wa": …}` — the garage's WhatsApp: a
 * message, its ticks, the state): handed to whoever listens for that word. The data's own events (`rev`) are not these.
 */
type Said = (value: unknown) => void;
const said = new Map<string, Set<Said>>();
export function onServerSaid(word: string, fn: Said): () => void {
  const set = said.get(word) ?? new Set<Said>();
  said.set(word, set);
  set.add(fn);
  return () => void set.delete(fn);
}
/** An event's block read for such words (exported for the tests). */
export function tellSaid(block: string) {
  if (!said.size || !block.includes('data:')) return;
  const data = block
    .split('\n')
    .filter((l) => l.startsWith('data:'))
    .map((l) => l.slice(5).trim())
    .join('');
  if (!data || data.startsWith('{"rev"')) return;
  let event: Record<string, unknown>;
  try {
    event = JSON.parse(data) as Record<string, unknown>;
  } catch {
    return;
  }
  tellEvent(event);
}
/** An event (read already — an ask's answer, v0.88) handed to whoever listens for its word. */
function tellEvent(event: Record<string, unknown>) {
  if (!said.size || 'rev' in event) return;
  for (const [word, set] of said) {
    if (!(word in event)) continue;
    for (const fn of set) {
      try {
        fn(event[word]);
      } catch {
        // a listener's own trouble does not close the stream
      }
    }
  }
}

/**
 * The stream open again after it was closed (v0.87): what the server said meanwhile — WhatsApp's messages above all — was
 * not heard. Whoever keeps such things reads them again (the data's own changes are taken by their number anyway).
 */
const backs = new Set<() => void>();
export function onStreamBack(fn: () => void): () => void {
  backs.add(fn);
  return () => void backs.delete(fn);
}
/** The stream has been open once since the app started (the first time, every screen reads what it shows by itself). */
let everOpen = false;

/**
 * Asking instead of a stream (v0.88, the owner: «отправленное сообщение висит с часиками, в настоящем WhatsApp оно давно
 * отправлено»): the garage's address is a Cloudflare quick tunnel (`…trycloudflare.com`), and a quick tunnel never passes
 * a stream on — its documentation says so, and measured 25/11 not one of the server's events came through it in 70 s.
 * The phone heard nothing live: WhatsApp's messages and ticks only when a chat was opened again, the other devices'
 * changes by the 20-second check. There the app asks (`/api/sync/poll`): the server answers the moment it has
 * something, else in 25 s, and is asked again at once. Any other address keeps the stream — and is asked too, once
 * its stream has let nothing through for a few seconds (another proxy that holds it back).
 */
const askOnly = new Set<string>();
/** A server too old to be asked: its stream, as before. */
const noAsking = new Set<string>();
const quickTunnel = (url: string): boolean => {
  try {
    return /(^|\.)trycloudflare\.com$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
};
const asks = (url: string): boolean => !noAsking.has(url) && (askOnly.has(url) || quickTunnel(url));
/** Where the asking stands: the number to ask after, of this run of the server (the app's whole visit). */
let asked: { url: string; boot: string; seq: number } | undefined;
/** The server's own stream gives its first event at once: none in this long — the way holds it back. */
const FIRST_MS = 4000;

/** How one listening ended: on its own (asked again), cut off for good, or to be done the other way. */
type Ended = 'again' | 'revoked' | 'held' | 'old';

/** Heard: «На связи», what is said handed on, another device's changes taken. */
function heardEvent(event: Record<string, unknown> | undefined, block?: string) {
  heard = Date.now();
  if (!syncState().live) setSyncState({ live: true }, false);
  if (block !== undefined) tellSaid(block);
  else if (event) tellEvent(event);
  const rev = event ? Number(event.rev) : NaN;
  // Another device's changes (or ones missed while not listening): taken now.
  if (Number.isFinite(rev) && rev > syncState().cursor) void syncRecords();
}
/** Opened again after it was closed: whoever keeps what was said reads it again (v0.87). */
function tellBack() {
  for (const fn of backs) {
    try {
      fn();
    } catch {
      // a listener's own trouble does not close the stream
    }
  }
}

async function streaming(cfg: SyncConfig, base: string, ctl: AbortController): Promise<Ended> {
  const init = { headers: { Authorization: `Bearer ${cfg.token}` }, signal: ctl.signal, cache: 'no-store', ...(base === NEAR ? { targetAddressSpace: 'loopback' } : {}) } as RequestInit;
  const res = await fetch(`${base}/api/sync/events`, init);
  if (res.status === 401) return 'revoked';
  if (!res.ok || !res.body) throw new Error(`events ${res.status}`);
  heard = Date.now();
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  // «На связи» once the server's first event has come through: a way that holds the stream back is not live — after
  // a few seconds of nothing it is asked instead (v0.88).
  let through = false;
  let held = false;
  const wait = setTimeout(() => {
    if (through) return;
    held = true;
    ctl.abort();
  }, FIRST_MS);
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      heard = Date.now();
      buf += dec.decode(value, { stream: true }).replace(/\r/g, '');
      let i: number;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (!through) {
          through = true;
          streamTries = 0;
          if (everOpen) tellBack();
          everOpen = true;
        }
        // (Read for its number only when it is the data's: WhatsApp's events are not parsed twice — v0.80.2.)
        const rev = block.includes('"rev"') ? eventRev(block) : undefined;
        // Said again with each event and ping (15 s), should anything have put it out meanwhile.
        heardEvent(rev !== undefined ? { rev } : undefined, block);
      }
    }
  } catch (e) {
    if (!held) throw e;
  } finally {
    clearTimeout(wait);
  }
  return held ? 'held' : 'again';
}

async function asking(cfg: SyncConfig, base: string, ctl: AbortController): Promise<Ended> {
  let first = true;
  // (An ask unanswered for 45 s is a dead one, as a silent stream: opened anew by the 20-second check.)
  heard = Date.now();
  for (;;) {
    const at = asked?.url === base ? asked : undefined;
    const q = at ? `?after=${at.seq}&boot=${encodeURIComponent(at.boot)}` : '';
    // at the one address (v1.89): asked on at once, not after a second trip for the browser's leave
    const res = await serverFetch({ url: base, token: cfg.token }, `/api/sync/poll${q}`, { headers: { Authorization: `Bearer ${cfg.token}` }, signal: ctl.signal, cache: 'no-store' });
    if (res.status === 401) return 'revoked';
    if (res.status === 404) return 'old';
    if (!res.ok) throw new Error(`poll ${res.status}`);
    const r = (await res.json()) as { boot?: string; seq?: number; events?: Record<string, unknown>[]; gap?: boolean };
    if (typeof r.boot !== 'string' || !Number.isInteger(r.seq)) throw new Error('poll answer');
    asked = { url: base, boot: r.boot, seq: r.seq! };
    if (first) {
      first = false;
      streamTries = 0;
      // Asked on from where it was: what was said meanwhile comes now — read again only what was not kept for it.
      if (r.gap || (!at && everOpen)) tellBack();
      everOpen = true;
    }
    heard = Date.now();
    if (!syncState().live) setSyncState({ live: true }, false);
    for (const ev of r.events ?? []) if (ev && typeof ev === 'object') heardEvent(ev);
  }
}

/**
 * One stream open to the server (or asking it, v0.88): each time another device's changes are kept there, this device takes them at once.
 * Gone (no network, the app in the background, the server restarted): opened again; the minute's check stays as the net.
 */
function listen() {
  const cfg = syncConfig();
  if (!started || !cfg || stream || signedOut(cfg) || staleWindow()) return;
  clearTimeout(reopen);
  // this computer's own server (v1.89): its stream, straight; else the device's address
  const base = serverBase(cfg);
  const ctl = new AbortController();
  stream = ctl;
  let ended: Ended = 'again';
  void (async () => {
    try {
      ended = asks(base) ? await asking(cfg, base, ctl) : await streaming(cfg, base, ctl);
    } catch {
      // closed, or no network
    } finally {
      if (stream === ctl) stream = null;
      setSyncState({ live: false }, false);
      if (ended === 'revoked') {
        if (syncConfig()?.token === cfg.token) setSyncState({ lastError: 'revoked' });
      }
      else if (syncConfig()?.token === cfg.token && (ended === 'held' || ended === 'old')) {
        // The other way, at once.
        if (ended === 'held') askOnly.add(base);
        else noAsking.add(base);
        listen();
      } else if (!ctl.signal.aborted && syncConfig()?.token === cfg.token) {
        streamTries++;
        // Again in 2, 4, then every 5 s: the server back (it starts again in two seconds) is heard at once.
        reopen = setTimeout(listen, Math.min(5_000, 1000 * 2 ** Math.min(streamTries, 3)));
      }
    }
  })();
}

/**
 * The tests: listening alone, as the app does (`ask` — by asking, as through a quick tunnel), without the rest of the
 * start (its timers, the look for this computer's server). Gives the way to stop it.
 */
export function listenForTests(ask: boolean): () => void {
  const cfg = syncConfig();
  started = true;
  if (ask && cfg) askOnly.add(cfg.url);
  listen();
  return () => {
    started = false;
    stream?.abort();
    stream = null;
    clearTimeout(reopen);
    if (cfg) askOnly.delete(cfg.url);
  };
}

/** The stream opened anew (back in the app, online again, a new address or connection), or closed when disconnected. */
export function relisten() {
  void findNearServer();
  stream?.abort();
  stream = null;
  streamTries = 0;
  clearTimeout(reopen);
  if (started) setSyncState({ live: false }, false);
  listen();
}

let started = false;
/** Once, at the app's start: syncing runs by itself — at once after a change, at once when told, on coming back. */
export function startSync() {
  if (started || typeof document === 'undefined') return;
  started = true;
  // The computer with the server: its files straight from it (v0.42.3).
  void findNearServer();
  // A change here: sent an eighth of a second later (one action's several writes go together).
  onLocalChange(() => {
    scheduleSync(120);
    dataChanged();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    // Back in the app: the stream iOS cut in the background opened anew, and what changed meanwhile taken.
    relisten();
    scheduleSync(0);
  });
  window.addEventListener('online', () => {
    relisten();
    scheduleSync(0);
  });
  // Signed in again (or out) in another window.
  onConfigElsewhere(() => {
    relisten();
    scheduleSync(0);
  });
  // (the commercial server moved to another address: the new build says it)
  if (syncConfig()?.cloud && SERVER && syncConfig()!.url !== SERVER) void findServer(true);
  let ticks = 0;
  setInterval(() => {
    // A stream silent for long (its pings stopped) is a dead one.
    if (stream && Date.now() - heard > 45_000) relisten();
    if (document.visibilityState !== 'visible') return;
    // The net under the stream: every 20 s without it, every minute with it.
    ticks++;
    if (!syncState().live || ticks % 3 === 0) scheduleSync(0);
  }, 20_000);
  listen();
  scheduleSync(800);
}

/* ---------- Pairing ---------- */

export interface MainDevice {
  id: string;
  name: string;
}
/** A device paired, its choice not made yet: nothing is kept or synced until `finishPairing`. */
export interface Pairing {
  config: SyncConfig;
  /** The server's jobs (none — an empty server; a garage set up there without a job yet counts for a device that is nobody's). */
  server: number;
  /** This device's jobs. */
  local: number;
  /** The device whose data is the garage's, if there is one. */
  main: MainDevice | null;
  /** The same app connected again (its install): it stays what it was — its data and the server's are put together. */
  rejoined: boolean;
  /** The commercial server's (sync/account.ts): whose device this is, and the garage's count of returns from a copy. */
  account?: Account;
  epoch?: number;
  suspended?: boolean;
  /** Of a garage made on its first step: true — new, and empty; false — he had it already (made from another device). */
  fresh?: boolean;
}

/** This device paired with the server (the code shown on the computer): how much each side has; nothing synced yet. */
export async function pairDevice(address: string, code: string, name: string): Promise<Pairing> {
  const parsed = parseAddress(address);
  const pin = (code || parsed.code || '').replace(/\D/g, '');
  if (!parsed.url || !addressAllowed(parsed.url)) throw new SyncError(0, 'address');
  if (pin.length !== 6) throw new SyncError(0, 'code');
  const res = await callJson<{ token: string; deviceId: string; mediaKey?: string; relay?: { url: string }; records: number; byTable?: Record<string, number>; main?: MainDevice | null; rejoined?: boolean }>(
    { url: parsed.url, token: '' },
    '/api/pair',
    { method: 'POST', body: { code: pin, name, install: installId() } },
  );
  const local = await db.orders.count();
  // A new device of a garage with no jobs yet takes its name: its own empty settings, sent, would be written over it.
  const nobodys = !local && !garageNamed((await db.settings.get('main'))?.name);
  return {
    config: { url: parsed.url, token: res.token, deviceId: res.deviceId, deviceName: name, pairedAt: nowIso(), mediaKey: res.mediaKey, relayUrl: res.relay?.url },
    server: res.byTable ? res.byTable.orders || (nobodys && res.byTable.settings ? 1 : 0) : res.records ? 1 : 0,
    local,
    main: res.main ?? null,
    rejoined: !!res.rejoined,
  };
}

/**
 * The choice made: «send» — this device's data goes to the (empty) server; «main» — it becomes the garage's, replacing
 * the server's; «take» — the server's replaces this device's.
 */
export async function finishPairing(p: Pairing, how: 'send' | 'main' | 'take'): Promise<void> {
  setSyncConfig(p.config);
  relisten();
  if (how === 'take') return takeServerData();
  if (how === 'main') return makeMain();
  return sendLocalData();
}

/** Not connected after all: the server forgets this device (it never sent anything). */
export function cancelPairing(p: Pairing) {
  void callJson(p.config, '/api/forget', { method: 'POST', timeout: 10_000 }).catch(() => undefined);
}

/** This device's data becomes the garage's: sent whole; what it does not have goes from the server and the others. */
export async function makeMain(): Promise<void> {
  // (the commercial server lets an owner alone replace the garage's data)
  if (accountNow() && accountNow()!.role !== 'owner') return syncNow();
  // A part of the garage's data is never made the whole of it (v1.133.1): what is not here yet would be deleted everywhere.
  if (syncState().refill) return syncNow();
  if (syncState().part) return sendLocalData();
  resetSyncState({ replacing: true });
  await syncNow();
}

/** The first device: everything here goes to the server. */
export async function sendLocalData(): Promise<void> {
  const { part } = syncState();
  // Disconnected while its data was being taken again (v1.133.1): what was made here goes up, the starter lists do not, the rest comes.
  if (part) await dropStarter(0);
  resetSyncState();
  if (part) markLost();
  await syncNow();
}

/** Another device: what is here is replaced by the garage's data from the server. */
export async function takeServerData(): Promise<void> {
  const tables = [...synced(), db.mediaBlobs, db.syncTombs];
  await db.transaction('rw', tables, async () => {
    markRemote(Dexie.currentTransaction);
    for (const t of tables) await t.clear();
  });
  resetSyncState({ initialDone: true, pushedT: nextStamp(), mediaScanned: true, offloadSwept: true });
  await syncNow();
}

/**
 * The same server at a new address (its tunnel started again after a reboot; moved to Docker and Tailscale): this
 * device keeps its key — checked at the new address before it is kept.
 */
export async function changeServerAddress(address: string): Promise<void> {
  const cfg = syncConfig();
  const parsed = parseAddress(address);
  if (!cfg) throw new SyncError(0, 'address');
  if (!parsed.url || !addressAllowed(parsed.url)) throw new SyncError(0, 'address');
  await callJson({ url: parsed.url, token: cfg.token }, '/api/status', { timeout: 15_000 });
  setSyncConfig({ ...cfg, url: parsed.url });
  relisten();
  scheduleSync(0);
}

/** Disconnected: the data here stays; it is not sent any more (the server forgets this device). */
export function forgetSync() {
  const cfg = syncConfig();
  if (cfg) void callJson(cfg, '/api/forget', { method: 'POST', timeout: 10_000 }).catch(() => undefined);
  const { refill, part } = syncState();
  setSyncConfig(null);
  resetSyncState(refill || part ? { part: true } : {});
  relisten();
}
