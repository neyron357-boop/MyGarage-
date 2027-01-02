import { db, uid } from '../../db/db';
import { garageNamed } from '../../product';
import type { Country } from '../../domain/countries';
import { COUNTRIES } from '../../domain/countries';
import { nowIso } from '../../domain/dates';
import { addressAllowed, callJson, parseAddress, SyncError } from './api';
import { readBase, writeBase, type Home } from './baseMark';
import { BASE_KEY, baseMoved, deviceKv, installId, rereadDevice, resetSyncState, setSyncConfig, setSyncState, syncConfig, syncState, windowMark, type SyncConfig } from './config';
import { finishPairing, pendingCount, relisten, syncNow, type MainDevice, type Pairing } from './engine';
import { accountNow, setAccount, type Account, type Role } from './identity';

/*
 * The commercial server's people and garages (docs/production/server.md), as the app uses them: signing in, making a garage, joining by
 * a code — and whose the base on this device is.
 *
 * The local base belongs to one garage, one person and one role (identity.ts). The same again — the connection goes on, what waited is
 * sent. Anybody else's — the base, every trace of that garage on this device (`wipeTraces`) go first, and all is taken from the server:
 * nothing of one is ever under the other's key. It is done across a reload (`moveTo`, `settleMove`): every window of this device that
 * opened before writes and sends nothing any more (config.ts `staleWindow`), nothing kept in memory is left.
 */

export type { Account, Role };
export const sameAccount = (a: Account, b: Account): boolean => a.garage === b.garage && a.user === b.user && a.role === b.role;

/* ---------- Asked of the server ---------- */

interface Entered {
  token: string;
  deviceId: string;
  mediaKey?: string;
  rejoined?: boolean;
  main?: MainDevice | null;
  role: Role;
  records?: number;
  epoch?: number;
  /** Of `register`: false — the garage he had made a moment ago, on this device or another. */
  made?: boolean;
  user?: { id: string; name: string; login?: string };
  garage?: { id: string; name: string; country?: string; state?: string };
}
export interface Choice {
  id: string;
  name: string;
  role: Role;
}
/** Signing in: this device's way in, or the garages to choose from. */
export type SignedIn = { pairing: Pairing } | { choose: Choice[] };

const ask = <T>(cfg: Pick<SyncConfig, 'url' | 'token'>, what: string, body?: unknown) => callJson<T>(cfg, `/api/account/${what}`, { ...(body === undefined ? {} : { method: 'POST', body }), timeout: 30_000 });
const urlOf = (address: string): string => {
  const { url } = parseAddress(address);
  if (!url || !addressAllowed(url)) throw new SyncError(0, 'address');
  return url;
};

/** What answers at this address: the commercial server (and whether it takes new garages), or a garage's own. */
export async function serverInfo(address: string): Promise<{ cloud: boolean; signup: boolean }> {
  const r = await callJson<{ kind?: string; signup?: boolean }>({ url: urlOf(address), token: '' }, '/api/health', { timeout: 10_000 });
  return { cloud: r.kind === 'cloud', signup: !!r.signup };
}

/** What a person's work is in: none of it here — nothing would be lost. (Lists the app itself puts in are not.) */
const WORK = ['orders', 'customers', 'vehicles', 'payments', 'incomes', 'expenses', 'debts', 'suppliers', 'notes'] as const;
const workHere = async (): Promise<number> => (await Promise.all(WORK.map((t) => db.table(t).count()))).reduce((s, n) => s + n, 0);

async function paired(url: string, device: string, r: Entered): Promise<Pairing> {
  const config: SyncConfig = { url, token: r.token, deviceId: r.deviceId, deviceName: device, pairedAt: nowIso(), mediaKey: r.mediaKey, cloud: true };
  // (by a code alone, as the app has always been connected: whose it is now — asked)
  const me = r.user && r.garage ? { user: r.user, garage: r.garage } : await ask<{ user: NonNullable<Entered['user']>; garage: NonNullable<Entered['garage']> }>(config, 'me');
  return {
    config,
    account: { garage: me.garage.id, garageName: me.garage.name, country: me.garage.country, user: me.user.id, userName: me.user.name, login: me.user.login, role: r.role },
    epoch: r.epoch,
    // (anything at all: a garage set up and not at work yet has its tax number, its prices, its people)
    server: r.records ?? 0,
    suspended: me.garage.state === 'suspended',
    local: await workHere(),
    main: r.main ?? null,
    rejoined: !!r.rejoined,
  };
}

export async function signIn(address: string, o: { login: string; password: string; garage?: string; device: string }): Promise<SignedIn> {
  const url = urlOf(address);
  const r = await ask<Entered & { choose?: Choice[] }>({ url, token: '' }, 'login', { ...o, install: installId() });
  return r.choose ? { choose: r.choose } : { pairing: await paired(url, o.device, r) };
}

export async function registerGarage(address: string, o: { garageName: string; country: string; name: string; login: string; password: string; device: string }): Promise<Pairing> {
  const url = urlOf(address);
  const r = await ask<Entered>({ url, token: '' }, 'register', { ...o, install: installId() });
  const p = await paired(url, o.device, r);
  // Asked once more by the same device, the first answer lost on the way, and nothing in it yet: as if just made.
  return { ...p, fresh: !p.server && (r.made !== false || p.rejoined) };
}

export interface CodeFor {
  kind: 'member' | 'device';
  role?: Role;
  garage: string;
}
const digits = (code: string) => code.replace(/\D/g, '');
/** What the code is for (it is not used up by this). */
export const codeFor = (address: string, code: string): Promise<CodeFor> => ask<CodeFor>({ url: urlOf(address), token: '' }, 'code', { code: digits(code) });

/** In by an invitation: with a login of one's own. */
export async function joinGarage(address: string, o: { code: string; name: string; login: string; password: string; device: string }): Promise<Pairing> {
  const url = urlOf(address);
  return paired(url, o.device, await ask<Entered>({ url, token: '' }, 'join', { ...o, code: digits(o.code), install: installId() }));
}
/** One more device of somebody's, by his code alone. */
export async function joinDevice(address: string, code: string, device: string): Promise<Pairing> {
  const url = urlOf(address);
  return paired(url, device, await callJson<Entered>({ url, token: '' }, '/api/pair', { method: 'POST', body: { code: digits(code), name: device, install: installId() } }));
}

/* ---------- The team ---------- */

export interface Member {
  id: string;
  name: string;
  role: Role;
  since: string;
  devices: number;
  you?: boolean;
  login?: string;
}
export interface TeamDevice {
  id: string;
  user: string;
  name: string;
  since: string;
  lastSeen: string | null;
  this?: boolean;
}
/** A one-time code and how long it is good for. */
export interface CodeMade {
  code: string;
  minutes: number;
}
const mine = (): SyncConfig => {
  const cfg = syncConfig();
  if (!cfg?.cloud) throw new SyncError(0, 'offline');
  return cfg;
};
export const team = {
  /** As the server has him now: his name, the garage's, its state. */
  async me() {
    const r = await ask<{ user: NonNullable<Entered['user']>; garage: NonNullable<Entered['garage']>; role: Role; garages: Choice[] }>(mine(), 'me');
    const a = accountNow();
    if (a && a.garage === r.garage.id && a.user === r.user.id) setAccount({ ...a, garageName: r.garage.name, userName: r.user.name, login: r.user.login });
    setSyncState({ suspended: r.garage.state === 'suspended' || undefined });
    return r;
  },
  members: async () => (await ask<{ members: Member[] }>(mine(), 'members')).members,
  devices: async () => (await ask<{ devices: TeamDevice[] }>(mine(), 'devices')).devices,
  invite: (role: Role, name?: string) => ask<CodeMade>(mine(), 'invite', { role, ...(name ? { name } : {}) }),
  deviceCode: () => ask<CodeMade>(mine(), 'device-code', {}),
  setRole: (user: string, role: Role) => ask(mine(), 'members/role', { user, role }),
  revoke: (user: string) => ask(mine(), 'members/revoke', { user }),
  cutDevice: (device: string) => ask(mine(), 'devices/revoke', { device }),
  /** His password changed (`old`), or the first one with a login — for who came by a code. */
  password: (b: { old: string; password: string } | { login: string; password: string }) => ask(mine(), 'password', b),
};

/* ---------- Whose the base here is ---------- */

/**
 * What a way in means for what is on this device: `same` — its own garage, person and role: it goes on; `other` — the base is somebody
 * else's: it goes, whatever it holds; `take` — nothing was done here yet; `send` — an owner's work begun here, his garage is new or empty;
 * `ask` — there is work here and there: one replaces the other, never both (`main` — an owner may make his the garage's).
 */
export type Way = { how: 'same' | 'take' | 'send' } | { how: 'other'; unsent: number } | { how: 'ask'; main: boolean };
export async function wayOf(p: Pairing, phone: boolean): Promise<Way> {
  const was = accountNow() ?? (await readBase()).home?.to?.account;
  if (was && p.account && sameAccount(was, p.account)) return { how: 'same' };
  if (was) return { how: 'other', unsent: await pendingCount() };
  // (just made, on a device that had none: what its first step said is its settings, and all that is here is its own)
  if (p.fresh) return { how: 'send' };
  if (!p.local) return { how: 'take' };
  if (p.account?.role !== 'owner') return { how: 'ask', main: false };
  // (`fresh` false — made from another device a moment ago: what that one has to say of it may be on its way)
  return p.server || p.fresh === false ? { how: 'ask', main: phone && !p.main } : { how: 'send' };
}

/** Photos and papers whose original is on the garage's own server alone (services/sync/engine.ts `offloadOn`): this one cannot be given them. */
const originalAway = async () => {
  const known = new Set((await db.media.toCollection().primaryKeys()) as string[]);
  return db.mediaBlobs.filter((r) => r.up === 1 && !r.blob && known.has(r.id));
};
export const originalsAway = async (): Promise<number> => (await originalAway()).count();

/** What waits here to be sent — tried once more before it is asked about. */
export async function unsentHere(ms = 8000): Promise<number> {
  const waits = await pendingCount();
  if (!waits || !syncConfig()) return waits;
  await Promise.race([syncNow(), new Promise((done) => setTimeout(done, ms))]).catch(() => undefined);
  return pendingCount();
}

/** In: with this device's base as `wayOf` and the person said of it. */
export async function enter(p: Pairing, how: 'same' | 'take' | 'send' | 'main'): Promise<void> {
  if (how === 'take') return moveTo({ config: p.config, account: p.account, epoch: p.epoch, main: p.main, suspended: p.suspended });
  if (!(await keepBase(p, how !== 'same'))) return;
  if (how === 'same') {
    // (the numbers kept for the device before are not this one's)
    setSyncState({ lastError: undefined, suspended: p.suspended || undefined, numbers: [] });
    relisten();
    return syncNow();
  }
  if (p.account) {
    // A garage's own server had its files before: this one has none of them — and what is there alone is not here to be sent.
    await (await originalAway()).modify({ lost: 1 });
    await db.mediaBlobs.where('up').equals(1).modify({ up: 0, ready: undefined });
    // (never the starter lists over what a garage has: they stay out, the rest is taken from there — engine.ts `sendLocalData`)
    if (how === 'send' && p.server) setSyncState({ part: true });
  }
  return finishPairing(p, how);
}

/**
 * What is here stays and is this garage's from now on — said beside the base first, then in localStorage. False: the base has become
 * somebody else's meanwhile (another window) — this one opens anew.
 */
async function keepBase(p: Pairing, sent: boolean): Promise<boolean> {
  const { now, home } = await readBase();
  if (now !== undefined && now !== windowMark()) {
    baseMoved();
    return false;
  }
  const mark = windowMark() ?? uid();
  const to: Home['to'] = { config: p.config, account: p.account, main: p.main, epoch: sent ? p.epoch : (home?.to?.epoch ?? p.epoch) };
  await writeBase({ now: mark, done: mark, home: { base: mark, to, ...(sent || home?.sent ? { sent: true } : {}) } });
  setAccount(p.account);
  setSyncConfig(p.config);
  deviceKv.take(BASE_KEY, mark);
  deviceKv.set(SETTLED_KEY, mark);
  return true;
}

/** Out: the garage is not on this device any more. */
export async function signOut(): Promise<void> {
  return moveTo(null);
}

/* ---------- The base handed over ---------- */

/** localStorage says the same as the base's own words (baseMark.ts): written last, so all of it is there or this is not. */
const SETTLED_KEY = 'mygarage.settled';

const ANEW_KEY = 'mygarage.anew';
/** The app opened anew at its first screen: the one it stood on is of the garage before. */
export function openAnew() {
  globalThis.history?.replaceState(null, '', `${location.pathname}${location.search}#/`);
  globalThis.location?.reload();
}
/** Told by another window, or found out by itself (main.tsx) — once for a mark: still the old one after it, it would open again for ever. */
export function openAnewOnce() {
  try {
    const mark = windowMark() ?? 'none';
    if (sessionStorage.getItem(ANEW_KEY) === mark) return;
    sessionStorage.setItem(ANEW_KEY, mark);
  } catch {
    // no storage of its own
  }
  openAnew();
}
let reload = openAnew;
/** The tests: no page to open again. */
export function onMove(fn: () => void) {
  reload = fn;
}

async function moveTo(to: Home['to']): Promise<void> {
  const was = syncConfig();
  // This device leaves the garage it was in (its key is no good to anybody after it); no answer — it is left all the same.
  if (was && was.token !== to?.config.token) await callJson(was, was.cloud ? '/api/account/logout' : '/api/forget', { method: 'POST', body: {}, timeout: 4000 }).catch(() => undefined);
  const base = uid();
  await writeBase({ now: base, home: { base, to } });
  // From here on no window of before writes or sends a thing — this one neither.
  deviceKv.set(BASE_KEY, base);
  reload();
}

/** What is the device's own and says nothing of a garage: kept. Everything else of the app's goes. */
const KEPT = new Set(
  ['install', 'base', 'sync.clock', 'sync.offload', 'lang', 'scheme', 'skin', 'accent.v2', 'haptics', 'hapticLabels', 'sound', 'uiSound', 'voiceRate', 'vhistory', 'swipeHint', 'deskSide', 'offlineReadyShown', 'previewNoticeHidden'].map((k) => `mygarage.${k}`),
);

/** The base: every table at once, past the hooks (nothing of it is news, no mark of a deletion is left). */
async function wipeBase(): Promise<void> {
  await db.open();
  const raw = db.backendDB();
  await new Promise<void>((done, fail) => {
    const names = [...raw.objectStoreNames];
    const tx = raw.transaction(names, 'readwrite');
    for (const n of names) tx.objectStore(n).clear();
    tx.oncomplete = () => done();
    tx.onabort = tx.onerror = () => fail(tx.error ?? new Error('not cleared'));
  });
}
/** Every other trace of a garage on this device. */
async function wipeTraces(): Promise<void> {
  for (const k of deviceKv.keys()) if (/^mygarage[.-]/.test(k) && !KEPT.has(k)) deviceKv.set(k, null);
  const quiet = async (fn: () => unknown) => {
    try {
      await Promise.race([fn(), new Promise((r) => setTimeout(r, 3000))]);
    } catch {
      // not in this browser
    }
  };
  await quiet(() => Object.keys(sessionStorage).forEach((k) => k.startsWith('mygarage') && sessionStorage.removeItem(k)));
  await quiet(async () => {
    // (the reader's engine and the models' photos are the app's own)
    for (const k of await caches.keys()) if (k.startsWith('mygarage-') && !/^mygarage-(ocr|cars)$/.test(k)) await caches.delete(k);
  });
  await quiet(() => ['mygarage-diag', 'mygarage-feedback'].forEach((n) => indexedDB.deleteDatabase(n)));
  await quiet(async () => {
    const reg = await navigator.serviceWorker?.getRegistration();
    await (await reg?.pushManager?.getSubscription())?.unsubscribe();
    for (const n of (await reg?.getNotifications?.()) ?? []) n.close();
    await (navigator as Navigator & { clearAppBadge?: () => Promise<void> }).clearAppBadge?.();
  });
}

/**
 * At the start, before anything is read: the base handed over — closed half way, again from the beginning —, and localStorage put right by
 * what is written beside the base (baseMark.ts): it may have come back older than the base is, or not at all.
 */
export async function settleMove(): Promise<void> {
  const go = async () => {
    const at = await readBase();
    const account = accountNow();
    const config = syncConfig();
    const base = deviceKv.get(BASE_KEY);
    if (at.now === undefined) {
      // Never a garage's of the commercial server — or the browser dropped the bases (sync/lost.ts takes all again): said anew.
      if (!account || !config || !base) return;
      await writeBase({ now: base, done: base, home: { base, to: { config, account, epoch: syncState().epoch } } });
      return deviceKv.set(SETTLED_KEY, base);
    }
    if (at.done === at.now && base === at.now && deviceKv.get(SETTLED_KEY) === at.now) return;
    let home = at.home;
    let whole = at.done === at.now;
    if (home?.base !== at.now) {
      // Whose it is, is not written: never gone on with. Taken anew by whoever is signed in here.
      home = { base: uid(), to: account && config ? { config, account } : null };
      whole = false;
      await writeBase({ now: home.base, home });
    }
    if (!whole) await wipeBase();
    // (one's own work just sent to a new garage: the drafts here are of it too)
    if (!whole || !home.sent || (account && !(home.to?.account && sameAccount(account, home.to.account)))) await wipeTraces();
    if (!whole) await writeBase({ done: home.base });
    deviceKv.take(BASE_KEY, home.base);
    const { to } = home;
    setAccount(to?.account);
    setSyncConfig(to?.config ?? null);
    // All of it comes from the server — what was written here since goes there first; till then nothing starter is put in (sync/lost.ts).
    if (to) resetSyncState(home.sent ? { epoch: to.epoch } : { refill: true, lostAt: Date.now(), looked: 1, holes: 1, initialDone: true, mediaScanned: true, offloadSwept: true, main: to.main ?? null, epoch: to.epoch, suspended: to.suspended || undefined });
    deviceKv.set(SETTLED_KEY, home.base);
  };
  // Two windows opening at once: one does it, the other finds it done.
  const locks = globalThis.navigator?.locks;
  await (locks ? locks.request('mygarage.move', go) : go());
  // (whoever did it: nothing read before it stays in this window)
  rereadDevice();
}

/** A garage with no settings yet (its first device): the name and the country it was made with. */
export async function nameFromAccount(): Promise<void> {
  const a = accountNow();
  const s = await db.settings.get('main');
  if (!a || a.role === 'mechanic' || !s || garageNamed(s.name) || !garageNamed(a.garageName)) return;
  const country = COUNTRIES.find((c) => c === a.country) as Country | undefined;
  await db.settings.update('main', { name: a.garageName, ...(country ? { country } : {}), setupDone: true });
}
