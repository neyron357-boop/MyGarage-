import type { TFunction } from 'i18next';
import { ensureSeed } from '../../app/src/services/seed';
import { SyncError } from '../../app/src/services/sync/api';
import { refilled, setSyncState, syncConfig, syncState } from '../../app/src/services/sync/config';
import { finishPairing, pairDevice, startSync, type Pairing } from '../../app/src/services/sync/engine';
import { keepBaseOpen, watchBaseLost } from '../../app/src/services/sync/lost';
import { watchAway, type Life } from './away';

/*
 * This app and the garage's server: one more device of it. The syncing itself is the web app's (app/src/services/sync), untouched; here is
 * what its page does around it — main.tsx at the start, ServerCard.tsx at the pairing. Nothing of React Native in this file: test/device.ts
 * runs it in Node.
 */

/** What the garage's computer shows it as: the web app of the same phone is «iPhone» there. */
const DEVICE = 'iPhone app';

/**
 * Paired by the address and the code. One side empty — it takes the other's data at once; both have some — given back to be asked, nothing is
 * kept or synced before the answer (`finishPairing` «take», or `cancelPairing`). This app never makes its data the garage's («main») by itself
 * or by a button here: the garage has its main phone.
 */
export async function connect(address: string, code: string): Promise<Pairing | undefined> {
  const p = await pairDevice(address, code, DEVICE);
  // The same app connected again: its data and the garage's are put together, nothing twice.
  const how = !p.server ? 'send' : !p.local ? 'take' : p.rejoined ? 'send' : undefined;
  if (!how) return p;
  void finishPairing(p, how);
  return undefined;
}

/** What went wrong at the pairing or at a new address, in the screen's words. */
export function connectError(t: TFunction, e: unknown): string {
  const s = e instanceof SyncError ? e : undefined;
  if (s?.message === 'address') return t('sync.err.address');
  if (s?.message === 'code') return t('sync.err.code');
  const known: Record<number, string> = { 0: 'offline', 401: 'revoked', 403: 'wrongCode', 426: 'update', 429: 'tooMany' };
  const key = s && known[s.status];
  return key ? t(`sync.err.${key}`) : t('sync.err.other', { message: (e as Error)?.message ?? String(e) });
}

/** Before the first screen: the starter data — never on a paired device whose own is not here (it comes from the server, lost.ts). */
export async function openBase(lang: 'ru' | 'en', reload: () => void): Promise<void> {
  let running = false;
  watchBaseLost(() => {
    // (the write that opened the base anew is finished first)
    if (running) setTimeout(reload, 2500);
  });
  await ensureSeed(lang);
  running = true;
}

/** Behind the first screen: syncing by itself from now on, paired already or later. */
export async function startServer(lang: 'ru' | 'en', life: Life): Promise<void> {
  keepBaseOpen();
  watchAway(life);
  // The power gone, the database may have lost its last records, sent already: the server has them, and gives them once more.
  if (syncConfig() && syncState().initialDone) setSyncState({ own: true });
  startSync();
  if (!syncState().refill) return;
  await refilled();
  if (syncConfig() && !syncState().refill) await ensureSeed(lang, true);
}
