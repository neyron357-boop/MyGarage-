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
import { openPicture } from './jpegEncode';
import { calmStorage } from './storage';

/*
 * What the app's shared logic (app/src) finds on a web page and React Native has not — thin stand-ins, put in place before that logic
 * and Dexie load: index.ts imports this file first (Dexie looks for IndexedDB once, at its loading — later its `liveQuery` is silent).
 */
const g = globalThis as Record<string, any>;
const put = (name: string, value: unknown) => Object.defineProperty(g, name, { value, configurable: true, writable: true, enumerable: true });

put('localStorage', calmStorage(g.localStorage));
put('Blob', AppBlob);
put('File', AppFile);
put('FileReader', AppFileReader);
emptyBlobFiles();
put('createImageBitmap', openPicture);
g.URL.createObjectURL = blobUrl;
g.URL.revokeObjectURL = forgetUrl;

// By it the shared logic knows an iPhone: it does not look for the garage's server on this very device (sync/engine.ts `findNearServer`).
Object.defineProperty(g.navigator, 'userAgent', { value: 'MyGarage (iPhone)', configurable: true });

// Without `subtle`: the app has its own SHA-256 for that, and Dexie would look at it for a Promise of the system's. The server's new address
// is therefore not looked for on its relay yet (sync/relay.ts, portion 3б).
put('crypto', { getRandomValues, randomUUID });

if (typeof g.addEventListener !== 'function') Object.assign(g, earsOf());
if (typeof g.Event !== 'function') put('Event', PlainEvent);
if (typeof g.CustomEvent !== 'function') put('CustomEvent', PlainEvent);
const page = {
  ...earsOf(),
  documentElement: { lang: 'ru' },
  get visibilityState() {
    return AppState.currentState === 'background' ? 'hidden' : 'visible';
  },
  get hidden() {
    return AppState.currentState === 'background';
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
export const newFactory = (file: string) => new IdbFactory(openExpoSqlite(openDatabaseSync(file)), { blobs: appBlobs, nextTask });
export const garageIdb = newFactory(FILE);
install(garageIdb);
