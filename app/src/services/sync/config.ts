import { useSyncExternalStore } from 'react';
import { setWriteGuard } from '../../db/syncHooks';
import { SyncError } from './error';

/*
 * The connection to the garage's server (v0.40) and how syncing stands, kept on this device (localStorage — the key
 * of a paired device never goes into the data that is synced or backed up).
 */

export interface SyncConfig {
  /** https://… — the server's address. */
  url: string;
  /** This device's key, given at pairing. */
  token: string;
  deviceId: string;
  deviceName: string;
  pairedAt: string;
  /** This device's key for its pictures and videos only (v0.41.3): an element loads them by their address with it. */
  mediaKey?: string;
  /** Where the server leaves its address, sealed, when it changes (v0.42.2; none said — ntfy.sh): found there by itself. */
  relayUrl?: string;
  /** The commercial server (docs/production/server.md): only its own address is ever asked — no relay, no server on this computer. */
  cloud?: true;
}

export interface SyncState {
  /** The server's number of the last change taken. */
  cursor: number;
  /** The stamp (db/syncHooks) of the last change sent. */
  pushedT: number;
  /** Everything that was here before pairing has been sent (or replaced by the server's). */
  initialDone: boolean;
  /** Photos from before v0.40 found and queued. */
  mediaScanned?: boolean;
  /** Files the server had before «Освобождать память» was on have left the phone too. */
  offloadSwept?: boolean;
  lastAt?: string;
  lastError?: string;
  busy?: boolean;
  /** Changes and photos still to send. */
  pending?: number;
  /** Photos and files sent, and the space they no longer take here. */
  uploaded?: number;
  freedBytes?: number;
  /** This device's data is becoming the garage's (v0.41.1): sent whole, then the server keeps only it. */
  replacing?: boolean;
  /** The device whose data is the garage's, as the server last said. */
  main?: { id: string; name: string } | null;
  /** Photos whose records wait for their own files to be on the server (v0.41.2). */
  held?: string[];
  /** The stream is open: other devices' changes come the moment they are made (not kept between visits). */
  live?: boolean;
  /**
   * The tables this device took the server's changes into, up to `cursor` (v0.43). A table added since (an older
   * version skipped its records — it had nowhere to put them) is taken once from the start (engine `catchUp`).
   */
  tables?: string[];
  /**
   * Everything the server had up to `cursor` that this device had no record of was put here once (v0.62.1, engine
   * `fillHoles`): records an old version skipped while its list of tables already said it took them.
   */
  holes?: 1;
  /**
   * This device's database was found empty while it is paired (v1.133.1, services/sync/lost.ts): everything is being taken from
   * the server again, this device's own records too. Until it is done nothing starter is put in and no settings are written.
   */
  refill?: boolean;
  /** When the loss was found (ms): another window tells a new loss from this one's progress. */
  lostAt?: number;
  /** Disconnected in the middle of a `refill`: what is here is a part of the garage's data, never the whole of it. */
  part?: true;
  /** An empty database with an old cursor was looked for once here (v1.133.1: a loss from before this version). */
  looked?: 1;
  /** Job numbers the server keeps for this device, not taken yet (v0.84.2, sync/numbers.ts). */
  numbers?: number[];
  /** Jobs made here whose number the server has not had yet — the device's guess (v0.84.2). */
  unsure?: string[];
  /** The commercial server's count of the times this garage was brought back from a copy, as this device last answered it. */
  epoch?: number;
  /** Brought back from a copy since: what is here is being sent again (sync/again.ts) — how far it is. */
  again?: { epoch: number; t?: string; k?: string; files?: true; file?: string };
  /** The garage is suspended: everything is read, nothing is sent till it is active again. */
  suspended?: true;
  /** Changes of this mechanic's device the server refused and that were put back, not told to him yet. */
  refused?: number;
  /** …and those that wait for their job to come back, in a garage brought back from a copy (sync/engine.ts `sendChanges`). */
  apart?: { t: string; k: string; c?: 1 }[];
}

const CONFIG_KEY = 'mygarage.sync';
const INSTALL_KEY = 'mygarage.install';
const STATE_KEY = 'mygarage.sync.state';
const OFFLOAD_KEY = 'mygarage.sync.offload';
const INITIAL: SyncState = { cursor: 0, pushedT: 0, initialDone: false };

/** localStorage, or memory where there is none (tests, a refused storage). */
const memory = new Map<string, string>();
const kv = {
  keys(): string[] {
    try {
      if (globalThis.localStorage) return Array.from({ length: globalThis.localStorage.length }, (_, i) => globalThis.localStorage.key(i)!);
    } catch {
      // memory
    }
    return [...memory.keys()];
  },
  /** The base's mark as this window's own (sync/account.ts: it is the one that hands the base over). */
  take(k: string, v: string) {
    kv.set(k, v);
    mark = v;
  },
  get(k: string): string | null {
    try {
      return globalThis.localStorage ? globalThis.localStorage.getItem(k) : (memory.get(k) ?? null);
    } catch {
      return memory.get(k) ?? null;
    }
  },
  set(k: string, v: string | null) {
    try {
      if (globalThis.localStorage) {
        if (v === null) globalThis.localStorage.removeItem(k);
        else globalThis.localStorage.setItem(k, v);
        return;
      }
    } catch {
      // fall through to memory
    }
    if (v === null) memory.delete(k);
    else memory.set(k, v);
  },
};

/*
 * Whose base this is (sync/account.ts): each time the base on this device becomes another garage's or person's, it gets a new mark. A
 * window that opened with the mark before — another tab, or this one till it opens again — writes nothing any more: not into the base,
 * not into the connection, and sends nothing (sync/api.ts).
 */
const BASE_KEY = 'mygarage.base';
let mark = kv.get(BASE_KEY);
export const staleWindow = (): boolean => kv.get(BASE_KEY) !== mark;
/** The mark this window opened with. */
export const windowMark = (): string | null => mark;
export const moved = () => new SyncError(0, 'moved');
setWriteGuard(() => {
  if (staleWindow()) throw moved();
});
/** What another base's window does when it hears of it (main.tsx: opens again). */
let tellMoved: (() => void) | undefined;
/** Found out by itself (sync/baseMark.ts), before the other window's word came. */
export const baseMoved = () => tellMoved?.();
export function onBaseMoved(fn: () => void): void {
  tellMoved = fn;
  globalThis.addEventListener?.('storage', (e: Event) => {
    const { key } = e as StorageEvent;
    if ((key === BASE_KEY || key === null) && staleWindow()) fn();
  });
}
/** What this window has read of the connection already is of the base before: read anew (sync/account.ts). */
export function rereadDevice() {
  configCache = undefined;
  stateCache = undefined;
  mark = kv.get(BASE_KEY);
}
/** The device's own storage for the account (sync/account.ts). */
export { kv as deviceKv, BASE_KEY, STATE_KEY };

const subs = new Set<() => void>();
let version = 0;
const notify = () => {
  version++;
  subs.forEach((f) => f());
};

let configCache: SyncConfig | null | undefined;
export function syncConfig(): SyncConfig | null {
  if (configCache === undefined) {
    try {
      configCache = JSON.parse(kv.get(CONFIG_KEY) ?? 'null') as SyncConfig | null;
    } catch {
      configCache = null;
    }
  }
  return configCache;
}
export function setSyncConfig(c: SyncConfig | null) {
  if (staleWindow()) return;
  configCache = c;
  kv.set(CONFIG_KEY, c ? JSON.stringify(c) : null);
  notify();
}

let stateCache: SyncState | undefined;
export function syncState(): SyncState {
  if (!stateCache) {
    try {
      stateCache = { ...INITIAL, ...(JSON.parse(kv.get(STATE_KEY) ?? '{}') as Partial<SyncState>) };
    } catch {
      stateCache = { ...INITIAL };
    }
  }
  return stateCache;
}
export function setSyncState(patch: Partial<SyncState>, keep = true) {
  stateCache = { ...syncState(), ...patch };
  if (staleWindow()) keep = false;
  // The moment-to-moment (busy, pending) is not worth a write each time.
  if (keep) {
    const { busy: _b, pending: _p, live: _l, ...lasting } = stateCache;
    kv.set(STATE_KEY, JSON.stringify(lasting));
  }
  notify();
}
export function resetSyncState(patch: Partial<SyncState> = {}) {
  // The stream open now stays open (v0.42.1: a computer connected just after its stream had opened showed no
  // «На связи» at all); only what is kept starts again.
  const { live, busy } = syncState();
  stateCache = { ...INITIAL, live, busy, ...patch };
  if (staleWindow()) return;
  const { busy: _b, pending: _p, live: _l, ...lasting } = stateCache;
  kv.set(STATE_KEY, JSON.stringify(lasting));
  notify();
}

/** Another window signed in again, or out (the same base): its connection is this one's too. */
export function onConfigElsewhere(fn: () => void): void {
  globalThis.addEventListener?.('storage', (e: Event) => {
    if ((e as StorageEvent).key !== CONFIG_KEY || staleWindow()) return;
    configCache = undefined;
    stateCache = { ...syncState(), lastError: undefined };
    notify();
    fn();
  });
}

/** Another window of this app found the database lost (v1.133.1): its word taken instead of this window's own, older one. */
export function onLossElsewhere(fn: () => void): void {
  globalThis.addEventListener?.('storage', (e: Event) => {
    const { key, newValue } = e as StorageEvent;
    if (key !== STATE_KEY || !newValue) return;
    let theirs: Partial<SyncState> = {};
    try {
      theirs = JSON.parse(newValue) as Partial<SyncState>;
    } catch {
      return;
    }
    // (only a new loss: the other window's progress of the one both know is not one)
    if (!theirs.refill || (theirs.lostAt ?? 0) <= (syncState().lostAt ?? 0)) return;
    stateCache = undefined;
    notify();
    fn();
  });
}

/** The garage's data all here: at once, unless it is being taken again after a loss (`refill`) — then when it is, or disconnected. */
export function refilled(): Promise<void> {
  const here = () => !syncConfig() || !syncState().refill;
  if (here()) return Promise.resolve();
  return new Promise((done) => {
    const f = () => {
      if (!here()) return;
      subs.delete(f);
      done();
    };
    subs.add(f);
  });
}

/** Photos and PDFs sent to the server leave this device (their small previews stay) — on by default. */
export function offloadOn(): boolean {
  return kv.get(OFFLOAD_KEY) !== '0';
}
export function setOffload(on: boolean) {
  kv.set(OFFLOAD_KEY, on ? '1' : '0');
  // Turned on: what the server already has leaves the phone at the next sync.
  if (on) setSyncState({ offloadSwept: false });
  else notify();
}

/** The connection and its state, for the screens. */
export function useSync(): { config: SyncConfig | null; state: SyncState; offload: boolean } {
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => version,
  );
  return { config: syncConfig(), state: syncState(), offload: offloadOn() };
}

/**
 * This app's own number on this device (v0.41.2): kept when it is disconnected, so the same app connected again is
 * the same device to the server (the main one stays the main one).
 */
export function installId(): string {
  let id = kv.get(INSTALL_KEY);
  if (!id) {
    const bytes = new Uint8Array(16);
    globalThis.crypto.getRandomValues(bytes);
    id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    kv.set(INSTALL_KEY, id);
  }
  return id;
}

/** Testing: a test device's own install number put back (each keeps its own). */
export function restoreInstallId(id: string | undefined) {
  if (id) kv.set(INSTALL_KEY, id);
}

/** Testing: the storage forgotten (each test device starts clean). */
export function forgetSyncMemory() {
  memory.clear();
  configCache = undefined;
  stateCache = undefined;
  mark = kv.get(BASE_KEY);
}
