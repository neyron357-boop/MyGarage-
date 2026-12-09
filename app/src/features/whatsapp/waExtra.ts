import { useSyncExternalStore } from 'react';
import { inLanguage, worthTranslating } from '../../domain/foreignText';
import type { Lang } from '../../domain/types';
import { aiTranslate, aiVoiceText } from '../../services/ai';

/*
 * A message's translation or a voice message's words (audit 27/11), asked of the garage's AI by a tap — and kept only in
 * memory while the app is open: the chat's words are never stored (v0.78), not here, not on the server.
 */

export interface WaExtra {
  kind: 'translate' | 'voice';
  state: 'busy' | 'done' | 'failed';
  /** The translation, or the voice message's words. */
  text?: string;
  /** A voice message in another language — the same in the manager's. */
  also?: string;
  /** v1.58.2: the voice's words made easy to read (`text` — word for word). */
  clean?: string;
  /** v1.58.2: a long one's point, a few lines in the manager's language. */
  brief?: string;
}

const extras = new Map<string, WaExtra>();
const listeners = new Set<() => void>();
let version = 0;
const changed = () => {
  version++;
  listeners.forEach((f) => f());
};
const set = (id: string, x: WaExtra) => {
  extras.set(id, x);
  changed();
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** The message's extra, re-rendering only when extras change. */
export function useWaExtra(id: string): WaExtra | undefined {
  useSyncExternalStore(subscribe, () => version);
  return extras.get(id);
}

/** A message worth translating for the manager: Arabic, Urdu, Hindi letters; v1.59.2 — Tajik (typed without its letters too), Uzbek. */
export const foreignScript = (text: string): boolean => worthTranslating(text);

export async function translateMessage(id: string, text: string, to: Lang): Promise<void> {
  if (extras.get(id)?.state === 'busy') return;
  set(id, { kind: 'translate', state: 'busy' });
  const r = await aiTranslate(text, to);
  set(id, r && r.text ? { kind: 'translate', state: 'done', text: r.text } : { kind: 'translate', state: 'failed' });
}

/** v1.58.3 («убрать повторяющиеся»): the meaning's lines, each once, without list marks. */
export function onlyOnce(brief?: string): string | undefined {
  const seen = new Set<string>();
  const lines = (brief ?? '')
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-•*]|\d{1,2}[.)])\s+/, '').trim())
    .filter((l) => {
      const k = l.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      if (!k || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  return lines.join('\n') || undefined;
}

export async function voiceMessageText(id: string, to: Lang): Promise<void> {
  if (extras.get(id)?.state === 'busy') return;
  set(id, { kind: 'voice', state: 'busy' });
  const r = await aiVoiceText(id, to);
  if (!r || !(r.text || r.clean)) return set(id, { kind: 'voice', state: 'failed' });
  // The words as said; in the manager's language too when it was another — v1.59.2: the AI's own translation into it (Tajik with
  // its dialects and Russian words, Arabic…); a server before v1.59.2 — the English one, as before (English is read by both).
  const said = (r.clean || r.text).trim();
  const mine = inLanguage(r.translated, to) && r.translated!.trim() !== said ? r.translated!.trim() : undefined;
  const other = r.from && r.from !== to && r.from !== 'en';
  // The meaning in another language (a light model once wrote an Arabic voice's in Arabic) — not shown as the manager's.
  const brief = inLanguage(r.brief, to) ? onlyOnce(r.brief) : undefined;
  set(id, { kind: 'voice', state: 'done', text: r.text || r.clean, clean: r.clean?.trim() || undefined, brief, also: mine ?? (other && r.english ? r.english : undefined) });
}
