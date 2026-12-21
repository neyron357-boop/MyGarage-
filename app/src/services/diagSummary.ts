import { diagSummaryOf, inputHash, wordsOver, type DiagInput, type DiagLang, type DiagSummary } from '../domain/diagSummary';
import { aiOn, askAi } from './ai';

/*
 * The AI Diagnostic Summary of an opened session (v1.105): asked once its codes are explained (DiagnosticPage), only for a session a
 * person opened — nothing asks by itself. Kept on this device by its input and language (the server keeps it a year the same way): the
 * same session opened again, on the phone or the PC, never costs a question; the other language is the same answer translated (the
 * server's word, services/../server/src/ai.mjs `diagSummary`). The AI away — nothing; the codes and the comparison stand on their own.
 */

const KEY = 'mygarage.diagSum.v1';
const MAX = 150;

interface Kept {
  at: number;
  /** The server's answer as it came: the summary in its own language and, translated, its words. */
  raw: { summary: unknown; words?: unknown };
}

let memory: Map<string, Kept> | undefined;
function mem(): Map<string, Kept> {
  if (memory) return memory;
  memory = new Map();
  try {
    for (const [k, v] of JSON.parse(localStorage.getItem(KEY) ?? '[]') as [string, Kept][]) if (v?.raw?.summary) memory.set(k, v);
  } catch {
    // a broken store — asked again
  }
  return memory;
}
function keep() {
  try {
    localStorage.setItem(KEY, JSON.stringify([...mem().entries()].sort((a, b) => a[1].at - b[1].at).slice(-MAX)));
  } catch {
    // the device's storage full — the server keeps it anyway
  }
}

const keyOf = (input: DiagInput, lang: DiagLang) => `${lang}|${inputHash(input)}`;

const read = (input: DiagInput, k: Kept | undefined): DiagSummary | undefined => {
  if (!k) return undefined;
  const keys = new Map(input.codes.map((c) => [c.key, c.code]));
  return diagSummaryOf(k.raw.words ? wordsOver(k.raw.summary, k.raw.words) : k.raw.summary, keys);
};

/** What this device already has for the session in this language (no question). */
export function knownSummary(input: DiagInput, lang: DiagLang): DiagSummary | undefined {
  return read(input, mem().get(keyOf(input, lang)));
}

const flying = new Map<string, Promise<DiagSummary | undefined>>();

/**
 * The summary: kept — at once; else one question (two screens of the same session wait for the same one). No codes or no AI —
 * undefined. A failure throws (the screen says it quietly and offers to ask again).
 */
export function askSummary(input: DiagInput, lang: DiagLang): Promise<DiagSummary | undefined> {
  const k = keyOf(input, lang);
  const have = knownSummary(input, lang);
  if (have) return Promise.resolve(have);
  if (!input.codes.length || !aiOn()) return Promise.resolve(undefined);
  const was = flying.get(k);
  if (was) return was;
  const p = (async () => {
    const r = await askAi<{ summary?: unknown; words?: unknown }>('diag-summary', { lang, input }, `diag:${k}`, 110_000);
    const kept: Kept = { at: Date.now(), raw: { summary: r?.summary, ...(r?.words ? { words: r.words } : {}) } };
    const out = read(input, kept);
    if (out) {
      mem().set(k, kept);
      keep();
    }
    return out;
  })().finally(() => flying.delete(k));
  flying.set(k, p);
  return p;
}

/** Tests: the device's memory forgotten. */
export function forgetDiagSummaries() {
  memory = undefined;
  flying.clear();
  try {
    localStorage.removeItem(KEY);
  } catch {
    // none
  }
}
