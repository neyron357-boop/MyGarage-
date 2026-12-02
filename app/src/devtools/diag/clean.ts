import { ABOUT, TOKENS, type DiagFile } from './schema';

/*
 * The last word on privacy: every string of a recording is either one of the fixed words (`TOKENS`), a database table's
 * name, a pseudo-id of this recording, or a version, a date, a commit, an OS number — anything else is dropped ("?")
 * and counted. A recording is cleaned when it is kept on the device and again when it is saved as a file.
 */

const PSEUDO_ID = /^[cfplw]\d{1,5}$/;
// A version has a dot (a bare number may be a plate or a phone); a commit has a letter (ten digits may be a phone).
const VERSION = /^\d{1,4}(\.\d{1,4}){1,3}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const COMMIT = /^(?=[0-9]*[a-f])[0-9a-f]{7,12}$/;

export function allowedString(s: string, tables: ReadonlySet<string>): boolean {
  // "?" — what an earlier check already dropped.
  return s === '?' || TOKENS.has(s) || tables.has(s) || PSEUDO_ID.test(s) || VERSION.test(s) || DAY.test(s) || ISO.test(s) || COMMIT.test(s);
}

/** A copy with every unexpected string replaced by "?" (and how many were); `about` is the fixed text of the format. */
export function cleanFile(file: DiagFile, tables: ReadonlySet<string>): DiagFile {
  let dropped = 0;
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      if (allowedString(v, tables)) return v;
      dropped++;
      return '?';
    }
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (v === null || typeof v === 'boolean') return v;
    if (Array.isArray(v)) return v.map(walk);
    if (typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        // Keys are the format's own field names; one that is not a plain word is not ours.
        if (!/^[A-Za-z][A-Za-z0-9.]{0,31}$/.test(k)) {
          dropped++;
          continue;
        }
        out[k] = walk(x);
      }
      return out;
    }
    dropped++;
    return null;
  };
  const c = walk({ build: file.build, env: file.env, limits: file.limits, state: file.state, stop: file.stop, counts: file.counts, events: file.events }) as Pick<
    DiagFile,
    'build' | 'env' | 'limits' | 'state' | 'stop' | 'counts' | 'events'
  >;
  return {
    format: file.format === 'mygarage-diag' ? file.format : 'mygarage-diag',
    v: 1,
    about: ABOUT,
    build: c.build,
    env: c.env,
    limits: c.limits,
    state: c.state,
    stop: c.stop,
    dropped: (Number.isFinite(file.dropped) ? file.dropped : 0) + dropped,
    counts: c.counts,
    events: c.events,
  };
}
