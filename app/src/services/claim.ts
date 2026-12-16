import { callJson } from './sync/api';
import { syncConfig } from './sync/config';

/*
 * One piece of work for one device (v0.98): what any open device of the garage may do by itself — a request in WhatsApp
 * made a job — is done by the first that asks the garage's server for it (`POST /api/claim`). No server — nobody: it is not
 * done twice when it comes back.
 *
 * v1.86 (the AI audit Н6): its AI did not answer — the device lets the work go (`releaseClaim`): the next pass of any device takes
 * it (until v1.86 it waited for the device that took it — closed, it waited for good; a request and a group's photo were dropped after
 * three failures on that one device). `max` — how many tries the work is worth: past them nobody takes it (`spent`). A server before
 * v1.86 knows neither: the device that took the work keeps it, as before.
 */

/** 'mine' — this device does it; 'taken' — another device has it; 'spent' — tried `max` times: nobody does it; 'off' — no server. */
export type Claim = 'mine' | 'taken' | 'spent' | 'off';
export interface ClaimHow {
  /** How many tries the work is worth across the devices (0 — no limit). */
  max?: number;
  /** Held longer than this (ms) by a device gone quiet (closed in the middle of it) — another device takes it, a try counted. */
  lease?: number;
}
/** v1.86: a device closed in the middle of a piece of work — another takes it after this (the work of a pass, ten minutes). */
export const LEASE_MS = 10 * 60_000;
type Said = boolean | { mine: boolean; spent?: boolean };
type Transport = (key: string, how: ClaimHow) => Promise<Said>;
type Release = (key: string, tried: boolean) => void | Promise<void>;
let transport: Transport | undefined;
let releaser: Release | undefined;
/** The server played by a test (`release` — what it hears when a device lets the work go). */
export function setClaimTransport(t: Transport | undefined, release?: Release) {
  transport = t;
  releaser = release;
}

const claimOf = (r: Said): Claim => (typeof r === 'boolean' ? (r ? 'mine' : 'taken') : r.mine ? 'mine' : r.spent ? 'spent' : 'taken');

export async function claimWork(key: string, how: ClaimHow = {}): Promise<Claim> {
  try {
    if (transport) return claimOf(await transport(key, how));
    const cfg = syncConfig();
    if (!cfg) return 'off';
    const r = await callJson<{ ok: boolean; mine: boolean; spent?: boolean }>(cfg, '/api/claim', { method: 'POST', body: { key, ...(how.max ? { max: how.max } : {}), ...(how.lease ? { lease: how.lease } : {}) }, timeout: 15_000 });
    return claimOf(r);
  } catch {
    return 'off';
  }
}

export async function claimOnce(key: string): Promise<boolean> {
  return (await claimWork(key)) === 'mine';
}

/**
 * The work let go (v1.86): the AI did not answer (`tried` — counted as a try) or the work was not there yet (a recording not sent:
 * `tried` false). The server away — it stays this device's, tried here again on its next pass.
 */
export async function releaseClaim(key: string, tried = true): Promise<void> {
  try {
    if (transport) return void (await releaser?.(key, tried));
    const cfg = syncConfig();
    if (!cfg) return;
    await callJson(cfg, '/api/claim/release', { method: 'POST', body: { key, tried }, timeout: 15_000 });
  } catch {
    // a server before v1.86, or away: the claim stays this device's
  }
}
