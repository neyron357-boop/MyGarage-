import 'expo';
import 'expo-sqlite/localStorage/install';
import { getRandomValues, randomUUID } from 'expo-crypto';
import { openDatabaseSync } from 'expo-sqlite';
import { AppState } from 'react-native';
import { openExpoSqlite } from '../db/idb/driverExpo';
import { IdbFactory, install } from '../db/idb/idb';
import { AppBlob, AppFile, AppFileReader, appBlobs } from './blob';
import { earsOf, PlainEvent } from './events';
import { blobUrl, emptyBlobFiles, forgetUrl } from './files';
import { carrying } from './handover';
import { hidden, ios } from './ios';
import { openPicture } from './jpegEncode';
import { calmStorage, SYNC_STATE } from './storage';

/*
 * What the app's shared logic (app/src) finds on a web page and React Native has not — thin stand-ins, put in place before that logic
 * and Dexie load: index.ts imports this file first (Dexie looks for IndexedDB once, at its loading — later its `liveQuery` is silent).
 */
const g = globalThis as Record<string, any>;
const put = (name: string, value: unknown) => Object.defineProperty(g, name, { value, configurable: true, writable: true, enumerable: true });

/**
 * How far the syncing is goes to the file only after what it speaks of is on the disk itself: the two are files apart, and with the power gone
 * the database could lose its last seconds while the cursor stood past them — the server would never give those records again. Do not weaken.
 */
export const onDisk = () => {
  let ok = false;
  const t = performance.now();
  try {
    ok = garageIdb.settle();
  } catch (e) {
    settles.error = String(e);
  }
  settles[ok ? 'done' : 'not']++;
  settles.most = Math.max(settles.most, performance.now() - t);
  settles.all += performance.now() - t;
  return ok;
};
/** For the check: how often the disk had it, how often it had not yet; the milliseconds of all of them and of the longest. */
export const settles: { done: number; not: number; all: number; most: number; error?: string } = { done: 0, not: 0, all: 0, most: 0 };
put('localStorage', calmStorage(g.localStorage, (key) => key !== SYNC_STATE || onDisk()));
put('Blob', AppBlob);
put('File', AppFile);
put('FileReader', AppFileReader);
emptyBlobFiles();
put('createImageBitmap', openPicture);
put('fetch', carrying(g.fetch, ios));
g.URL.createObjectURL = blobUrl;
g.URL.revokeObjectURL = forgetUrl;

// By it the shared logic knows an iPhone: it does not look for the garage's server on this very device (sync/engine.ts `findNearServer`).
Object.defineProperty(g.navigator, 'userAgent', { value: 'MyGarage (iPhone)', configurable: true });

// Without `subtle`: Dexie, loading, would take a Promise of the system's from it. It comes right after (crypto.ts).
put('crypto', { getRandomValues, randomUUID });

if (typeof g.addEventListener !== 'function') Object.assign(g, earsOf());
if (typeof g.Event !== 'function') put('Event', PlainEvent);
if (typeof g.CustomEvent !== 'function') put('CustomEvent', PlainEvent);
const page = {
  ...earsOf(),
  documentElement: { lang: 'ru' },
  get visibilityState() {
    return hidden() ? 'hidden' : 'visible';
  },
  get hidden() {
    return hidden();
  },
};
// No `createElement` in it: by that the packages know there is no page.
if (typeof g.document === 'undefined') put('document', page);
let was = page.visibilityState;
AppState.addEventListener('change', () => {
  if (page.visibilityState === was) return;
  was = page.visibilityState;
  page.dispatchEvent(new PlainEvent('visibilitychange'));
});

/**
 * A task of the database's queue. `setTimeout(0)` waits here for the next frame of the screen — 16.7 ms a request; React Native's own
 * scheduler gives a real task at once, after every microtask. Its normal priority: a touch goes before the database. (The simulator's figures.)
 */
const NORMAL = 3;
const line = g.nativeRuntimeScheduler;
export const nextTask: ((fn: () => void) => void) | undefined = line ? (fn) => void line.unstable_scheduleCallback(line.unstable_NormalPriority ?? NORMAL, fn) : undefined;

const FILE = 'garage.db';
export const newFactory = (file: string) => new IdbFactory(openExpoSqlite((o) => openDatabaseSync(file, o)), { blobs: appBlobs, nextTask });
export const garageIdb = newFactory(FILE);
install(garageIdb);
