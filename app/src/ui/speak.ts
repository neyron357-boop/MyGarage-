/**
 * v1.78 (the owner's note #56: «добавить кнопку озвучки всех задач по порядку, чтобы не тратить время читая их»): reading aloud with
 * the device's own voices (`speechSynthesis`) — no AI, no network, nothing leaves the phone. Every part is queued in the tap itself
 * (iPhone speaks only what a tap started), each in a voice of its own words' language (Russian words — a Russian voice, Latin — an
 * English one, Arabic — an Arabic one): the garage's to-dos come in both.
 */

export interface SpeakPart {
  /** What the screen marks while it is said (a to-do's id); none — a heading. */
  id?: string;
  text: string;
}

export function canSpeak(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
}

/** The language a part is said in, by its letters. */
export function speakLangOf(text: string, fallback: 'ru' | 'en' = 'en'): string {
  const cyr = (text.match(/[а-яё]/gi) ?? []).length;
  const ar = (text.match(/[؀-ۿ]/g) ?? []).length;
  const lat = (text.match(/[a-z]/gi) ?? []).length;
  if (ar > cyr && ar > lat) return 'ar-AE';
  if (cyr && cyr >= lat / 3) return 'ru-RU';
  if (lat) return 'en-US';
  return fallback === 'ru' ? 'ru-RU' : 'en-US';
}

/** The words as said: no VINs and codes letter by letter, no links, no pictures. */
export function speechText(text: string): string {
  return text
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{9,}\b/g, '')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** The best voice of a language this device has: its premium or enhanced one (iPhone), a natural one (Edge), else its own. */
function voiceFor(lang: string): SpeechSynthesisVoice | undefined {
  const all = window.speechSynthesis.getVoices();
  const code = lang.slice(0, 2).toLowerCase();
  const of = all.filter((v) => v.lang.replace('_', '-').toLowerCase().startsWith(code));
  if (!of.length) return undefined;
  const score = (v: SpeechSynthesisVoice) =>
    (/premium|enhanced|natural|neural/i.test(v.name) ? 4 : 0) +
    (v.lang.replace('_', '-').toLowerCase() === lang.toLowerCase() ? 2 : 0) +
    (v.localService ? 1 : 0) +
    (v.default ? 1 : 0) -
    (/compact|novelty|eloquence|bad news|bells|bubbles|cellos|whisper|zarvox|trinoids|organ|jester|superstar|wobble/i.test(v.name) ? 6 : 0);
  return [...of].sort((a, b) => score(b) - score(a))[0];
}

let token = 0;

/**
 * Says the parts one after another; `onPart` — the part being said (its id), `onEnd` — all said (not when stopped). Returns the
 * stop. A new call stops the one before.
 */
export function speakParts(parts: SpeakPart[], opts: { fallback?: 'ru' | 'en'; rate?: number; onPart?: (id: string | undefined) => void; onEnd?: () => void } = {}): () => void {
  if (!canSpeak()) return () => undefined;
  const synth = window.speechSynthesis;
  const mine = ++token;
  synth.cancel();
  const said = parts.map((p) => ({ ...p, text: speechText(p.text) })).filter((p) => p.text);
  if (!said.length) {
    opts.onEnd?.();
    return () => undefined;
  }
  for (const [i, p] of said.entries()) {
    const u = new SpeechSynthesisUtterance(p.text);
    u.lang = speakLangOf(p.text, opts.fallback);
    const voice = voiceFor(u.lang);
    if (voice) u.voice = voice;
    u.rate = opts.rate ?? 1;
    u.onstart = () => {
      if (mine === token) opts.onPart?.(p.id);
    };
    if (i === said.length - 1) {
      const end = () => {
        if (mine !== token) return;
        token++;
        opts.onEnd?.();
      };
      u.onend = end;
      u.onerror = end;
    }
    synth.speak(u);
  }
  // Chrome lets the queue sleep while the page is quiet for long — a nudge keeps it going (harmless elsewhere)
  if (synth.paused) synth.resume();
  return () => {
    if (mine !== token) return;
    token++;
    synth.cancel();
  };
}

/** Whatever is being said — stopped (the screen that started it went away). */
export function stopSpeaking(): void {
  if (!canSpeak()) return;
  token++;
  window.speechSynthesis.cancel();
}
