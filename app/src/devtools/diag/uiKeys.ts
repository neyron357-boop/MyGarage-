import i18n from 'i18next';
import { en } from '../../i18n/en';
import { ru } from '../../i18n/ru';

/*
 * Which button it was (v1.41.1): a control's words are the app's own when they are exactly one entry of its dictionary
 * (`i18n/ru.ts`, `en.ts`) in the language on the screen — then the entry's key is noted (`key: 'job.addLine'`), a fixed
 * word of the app like the rest of a recording, never the words themselves. Anything else on a control — a customer's
 * name, a plate, a part, a sum, words with a number put in («Отправить · 3») — matches no entry and gives nothing.
 */

type Dict = { [k: string]: unknown };

function walk(o: Dict, prefix: string, each: (key: string, value: string) => void): void {
  for (const [k, v] of Object.entries(o)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') each(key, v);
    else if (v && typeof v === 'object' && !Array.isArray(v)) walk(v as Dict, key, each);
  }
}

let all: Set<string> | null = null;
/** Every entry of the dictionary (clean.ts: a `key` is kept only if it is one of them). */
export function uiKeys(): ReadonlySet<string> {
  if (!all) {
    all = new Set();
    walk(ru as unknown as Dict, '', (k) => all!.add(k));
  }
  return all;
}

const norm = (x: string) => x.replace(/\s+/g, ' ').trim();
const byLang = new Map<string, Map<string, string>>();

function mapOf(lang: string): Map<string, string> {
  let m = byLang.get(lang);
  if (m) return m;
  m = new Map();
  const map = m;
  walk((lang === 'en' ? en : ru) as unknown as Dict, '', (key, value) => {
    // words with something put in them, a letter, a sentence — not a control's name
    if (value.includes('{{') || value.length < 2 || value.length > 48) return;
    const w = norm(value);
    if (!map.has(w)) map.set(w, key);
  });
  byLang.set(lang, map);
  return map;
}

/** The dictionary's key for exactly these words in the language on the screen, or null. */
export function keyOfWords(words: string | null | undefined): string | null {
  if (!words) return null;
  const w = norm(words);
  if (w.length < 2 || w.length > 48) return null;
  return mapOf(i18n.language === 'en' ? 'en' : 'ru').get(w) ?? null;
}

/** A control's name in the app's words: its label for the screen reader, else what is written on it. */
export function keyOfControl(el: Element): string | null {
  return keyOfWords(el.getAttribute('aria-label')) ?? keyOfWords(el.getAttribute('title')) ?? keyOfWords(el.textContent);
}

/** The words a key stands for, in the language on the screen (the section shows them; the file has only the key). */
export function wordsOfKey(key: string): string | null {
  return uiKeys().has(key) ? i18n.t(key) : null;
}
