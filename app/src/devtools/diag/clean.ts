import { ABOUT, TOKENS, type DiagFile } from './schema';
import { uiKeys } from './uiKeys';

/*
 * The last word on privacy: every string of a recording is either one of the fixed words (`TOKENS`), a database table's
 * name, a pseudo-id of this recording, a key of the app's own dictionary (uiKeys.ts — which of its buttons), or a
 * version, a date, a commit, an OS number — anything else is dropped ("?") and counted. A recording is cleaned when it is kept on the device and again when it is saved as a file.
 */

const PSEUDO_ID = /^[cfplwo]\d{1,7}$/;
/** A control's signature (names.ts `sigOf`): a hash of its classes. */
const SIG = /^s[0-9a-f]{8}$/;
// A version has a dot (a bare number may be a plate or a phone); a commit has a letter (ten digits may be a phone).
const VERSION = /^\d{1,4}(\.\d{1,4}){1,3}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const COMMIT = /^(?=[0-9]*[a-f])[0-9a-f]{7,12}$/;

/**
 * v1.42: an element's class — «.name» — only one of the app's own styles (`classes`: read from its stylesheets on the
 * device, look.ts `appClasses`); anything else that looks like one is dropped like any word.
 */
const EMPTY: ReadonlySet<string> = new Set();

export function allowedString(s: string, tables: ReadonlySet<string>, classes: ReadonlySet<string> = EMPTY): boolean {
  // "?" — what an earlier check already dropped.
  return s === '?' || TOKENS.has(s) || tables.has(s) || PSEUDO_ID.test(s) || SIG.test(s) || VERSION.test(s) || DAY.test(s) || ISO.test(s) || COMMIT.test(s) || uiKeys().has(s) || (s.startsWith('.') && classes.has(s));
}

/** The check, one value at a time (a whole day's file is cleaned event by event as it is written — build.ts). */
export function makeCleaner(tables: ReadonlySet<string>, classes: ReadonlySet<string> = EMPTY): { value: (v: unknown) => unknown; dropped: () => number } {
  let dropped = 0;
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      if (allowedString(v, tables, classes)) return v;
      dropped++;
      return '?';
    }
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (v === null || typeof v === 'boolean') return v;
    if (Array.isArray(v)) return v.map(walk);
    if (typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        if (x === undefined) continue;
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
  return { value: walk, dropped: () => dropped };
}

/** A copy with every unexpected string replaced by "?" (and how many were); `about` is the fixed text of the format. */
export function cleanFile(file: DiagFile, tables: ReadonlySet<string>, classes: ReadonlySet<string> = EMPTY): DiagFile {
  let dropped = 0;
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      if (allowedString(v, tables, classes)) return v;
      dropped++;
      return '?';
    }
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    if (v === null || typeof v === 'boolean') return v;
    if (Array.isArray(v)) return v.map(walk);
    if (typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        // An absent field (a v1 file's reading) is simply not there.
        if (x === undefined) continue;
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
  const c = walk({ build: file.build, env: file.env, limits: file.limits, state: file.state, stop: file.stop, counts: file.counts, insights: file.insights, events: file.events }) as Pick<
    DiagFile,
    'build' | 'env' | 'limits' | 'state' | 'stop' | 'counts' | 'insights' | 'events'
  >;
  return {
    format: 'mygarage-diag',
    v: file.v === 1 ? 1 : file.v === 3 ? 3 : 2,
    about: ABOUT,
    build: c.build,
    env: c.env,
    limits: c.limits,
    state: c.state,
    stop: c.stop,
    dropped: (Number.isFinite(file.dropped) ? file.dropped : 0) + dropped,
    counts: c.counts,
    ...(c.insights ? { insights: c.insights } : {}),
    events: c.events,
  };
}
