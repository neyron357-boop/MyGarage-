import { dubaiDate } from '../domain/dates';
import { callJson } from './sync/api';
import { syncConfig } from './sync/config';

/*
 * How the garage takes what its AI did (v1.48, the AI audit У1: «приложение не считает, сколько раз менеджер нажал «Отменить»
 * или исправил то, что поставил ИИ»): by kind of question —
 *   taken  — the AI's answer put in (a name put right, a VIN's car, a supplier's price as the cost, a chat's status…);
 *   undone — «Отменить» on it, or its proposal turned down;
 *   edited — changed by hand afterwards (the cost typed over, the model put right).
 * Counted on this device by its Dubai day, sent to the garage's server a few seconds later (`POST /api/ai/trust`) — numbers and
 * the kind only, never what was read or typed; the server's page shows them by kind for the month beside the tokens. Not sent
 * (no server, offline) — kept here and sent the next time, a month at most.
 */

export type TrustKind = 'name' | 'detail' | 'follow' | 'labour' | 'labourPrice' | 'vin' | 'car' | 'reply' | 'roles' | 'request' | 'receipt' | 'group' | 'client' | 'payment' | 'lines' | 'answer' | 'complaint' | 'vinPhoto' | 'plate' | 'mine' | 'todo' | 'warranty' | 'heard' | 'shelf' | 'oil' | 'wash' | 'dtc' | 'diag' | 'expenseCats' | 'place';
export type TrustWhat = 'taken' | 'undone' | 'edited';
/** Day → kind → what → how many. */
export type TrustCounts = Record<string, Partial<Record<TrustKind, Partial<Record<TrustWhat, number>>>>>;

const KEY = 'mygarage.aiTrust';
const KEEP_DAYS = 31;
const SEND_AFTER_MS = 5000;
/** Where the device keeps nothing (private mode, the tests): counted while the app is open. */
let here: TrustCounts = {};
let timer: ReturnType<typeof setTimeout> | undefined;
type Send = (day: string, kinds: TrustCounts[string]) => Promise<void>;
let sendHere: Send | undefined;
/** The server's part played by a test. */
export function setTrustTransport(s: Send | undefined) {
  sendHere = s;
}

/** A copy each time — the counts sent are never the counts being added to. */
function read(): TrustCounts {
  let raw: TrustCounts = JSON.parse(JSON.stringify(here)) as TrustCounts;
  try {
    if (typeof localStorage !== 'undefined') raw = JSON.parse(localStorage.getItem(KEY) || '{}') as TrustCounts;
  } catch {
    // as kept here
  }
  const oldest = dubaiDate(new Date(Date.now() - KEEP_DAYS * 86_400_000));
  return Object.fromEntries(Object.entries(raw ?? {}).filter(([d, v]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= oldest && !!v && typeof v === 'object'));
}

function write(c: TrustCounts) {
  here = c;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    // kept here only
  }
}

/** What is counted and not sent yet. */
export const pendingAiTrust = (): TrustCounts => read();

/** One more of the AI's answers taken, undone or edited (`n` at once — the lines of one dictation). */
export function aiTrust(kind: TrustKind, what: TrustWhat, n = 1): void {
  if (!(n > 0)) return;
  const c = read();
  const day = dubaiDate();
  const k = ((c[day] ??= {})[kind] ??= {});
  k[what] = (k[what] ?? 0) + Math.round(n);
  write(c);
  if (!timer && (sendHere || syncConfig())) {
    timer = setTimeout(() => {
      timer = undefined;
      void flushAiTrust();
    }, SEND_AFTER_MS);
  }
}

let flushing: Promise<number> | undefined;
/** The counts sent to the garage's server, day by day; what went is forgotten here, what did not stays for the next time. */
export function flushAiTrust(): Promise<number> {
  flushing ??= sendAll().finally(() => {
    flushing = undefined;
  });
  return flushing;
}

async function sendAll(): Promise<number> {
  let sent = 0;
  try {
    const cfg = syncConfig();
    const send: Send | undefined = sendHere ?? (cfg ? async (day, kinds) => void (await callJson(cfg, '/api/ai/trust', { method: 'POST', body: { day, kinds }, timeout: 20_000 })) : undefined);
    if (!send) return 0;
    for (const [day, kinds] of Object.entries(read())) {
      await send(day, kinds);
      // Counted on that day meanwhile stays: only what was sent goes.
      const now = read();
      const left = now[day] ?? {};
      for (const [k, ws] of Object.entries(kinds) as [TrustKind, Partial<Record<TrustWhat, number>>][]) {
        const kept = left[k];
        for (const [w, n] of Object.entries(ws) as [TrustWhat, number][]) {
          sent += n;
          if (!kept) continue;
          const rest = (kept[w] ?? 0) - n;
          if (rest > 0) kept[w] = rest;
          else delete kept[w];
        }
        if (kept && !Object.keys(kept).length) delete left[k];
      }
      if (Object.keys(left).length) now[day] = left;
      else delete now[day];
      write(now);
    }
  } catch {
    // the server away, an old server without the count (404): sent the next time
  }
  return sent;
}
