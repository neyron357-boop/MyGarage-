import fs from 'node:fs';
import path from 'node:path';
import { DIRS } from '../store.mjs';

/*
 * The commercial server's settings, from the environment. Nothing here points anywhere by itself: no address of anybody's
 * installation, no public relay — what the server needs is given, or it does not start (docs/production/server.md).
 */

/** The accounts API's contract (docs/production/server.md): raised only when an older client would read it wrong. */
export const API = 1;

/** Where the app is opened from while developing — only when the server itself listens on this computer alone. */
const DEV_ORIGINS = ['http://localhost:5173', 'http://localhost:4173'];
const LOOPBACK = new Set(['127.0.0.1', '::1', 'localhost']);

const num = (v, def, lo, hi) => {
  if (v === undefined || v === '') return def;
  const n = Number(v);
  if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`bad number «${v}» (${lo}…${hi})`);
  return n;
};

function originsOf(raw, host) {
  const list = String(raw ?? '')
    .split(',')
    .map((x) => x.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  if (!list.length) {
    if (!LOOPBACK.has(host)) throw new Error('ALLOWED_ORIGINS is not set: the addresses the app is opened from, separated by commas');
    return [...DEV_ORIGINS];
  }
  for (const o of list) {
    let u;
    try {
      u = new URL(o);
    } catch {
      throw new Error(`ALLOWED_ORIGINS: «${o}» is not an address`);
    }
    if (u.origin !== o || !/^https?:$/.test(u.protocol)) throw new Error(`ALLOWED_ORIGINS: «${o}» must be an origin like https://app.example`);
  }
  return list;
}

/** DATA_DIR alone: what the command line needs (cli.mjs). */
export function dataDirOf(env = process.env) {
  if (!env.DATA_DIR) throw new Error('DATA_DIR is not set: the folder of the control base and the garages');
  const dir = path.resolve(env.DATA_DIR);
  // The single-garage server's folder is never taken for this one's.
  if (fs.existsSync(path.join(dir, DIRS.service, 'garage.db'))) throw new Error('DATA_DIR is a single garage’s folder: the cloud server needs one of its own');
  return dir;
}

export function loadCloudConfig(env = process.env) {
  const host = env.HOST || '127.0.0.1';
  const origins = originsOf(env.ALLOWED_ORIGINS, host);
  const signup = env.SIGNUP || 'off';
  if (signup !== 'off' && signup !== 'open') throw new Error('SIGNUP: off or open');
  return {
    dataDir: dataDirOf(env),
    host,
    port: num(env.PORT, 8787, 0, 65535),
    origins,
    /** How many proxies of ours stand before the server (their word on the client's address is taken); 0 — none. */
    trustProxy: num(env.TRUST_PROXY, 0, 0, 5),
    signup,
    /** A new control base though garages without one are here: once, by hand (control.mjs). */
    startEmpty: env.START_EMPTY === '1',
    maxFileBytes: num(env.MAX_FILE_MB, 300, 1, 4096) * 1024 * 1024,
    keepBackups: num(env.KEEP_BACKUPS, 30, 1, 3650),
    /** Between two garages' daily copies: one at a time, never all at midnight. */
    backupGapMs: num(env.BACKUP_GAP_SECONDS, 20, 1, 3600) * 1000,
    /** The owner's money page, as his link opens it. */
    ownerPage: env.OWNER_PAGE_URL || `${origins[0]}/owner/`,
    /** Whom the push services write to about the notifications (VAPID `sub`). */
    pushContact: env.PUSH_CONTACT || origins[0],
  };
}
