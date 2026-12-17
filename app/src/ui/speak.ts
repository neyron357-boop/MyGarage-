/**
 * Speaking with the device's own voices (`speechSynthesis`) — no AI, no network of ours, nothing leaves the phone.
 *
 * v1.78 (the owner's note #56: «добавить кнопку озвучки всех задач по порядку»): each part in a voice of its own words' language
 * (Russian words — a Russian voice, Latin — an English one, Arabic — an Arabic one): the garage's to-dos come in both.
 *
 * v1.92 (замечание №81: «озвучка автоматическим должна быть, и сделай покачественнее озвучку без ИИ… живым»): Gemini's voice is gone;
 * the device's own is made to sound better —
 *  — the best voice it has: a natural, neural, premium or enhanced one first (iPhone's «Улучшенный», Edge's «Online (Natural)»), Chrome's
 *    own Google voices before the old Windows ones; a voice that fails (a network one offline) — the next one, for the rest of the app's
 *    life (`bestVoice`, `voiceScore`);
 *  — sentence by sentence, each an utterance of its own with a tone of its own: a question rises, an exclamation is brighter, the first
 *    is a greeting, the last settles (`speechSentences`, `prosodyOf`) — and Chrome no more cuts a long one off after 15 s;
 *  — words as they are said: «4,200 AED» — «4200 дирхамов», no phone numbers read out as billions, no codes, links, pictures
 *    (`speechText`);
 *  — every word said is told (`onSpokenWord`): «Зам»'s mouth moves with it.
 * iPhone speaks only once a tap has woken the speech (`wakeSpeech` — in that tap); after that, whenever.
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

/** «дирхам · дирхама · дирхамов» — the word after a number, as said. */
function plural(n: number, lang: string, [one, few, many]: readonly [string, string, string], en: readonly [string, string]): string {
  if (!lang.startsWith('ru')) return n === 1 ? en[0] : en[1];
  const form = new Intl.PluralRules('ru-RU').select(n);
  return form === 'one' ? one : form === 'few' ? few : many;
}

/** «4,200.50 AED» as said: «4200 дирхамов 50 филсов». */
function moneySaid(whole: string, fils: string | undefined, lang: string): string {
  const n = Number(whole.replace(/,/g, ''));
  const f = fils ? Number(fils) : 0;
  const head = `${n} ${plural(n, lang, ['дирхам', 'дирхама', 'дирхамов'], ['dirham', 'dirhams'])}`;
  return f ? `${head} ${f} ${plural(f, lang, ['филс', 'филса', 'филсов'], ['fil', 'fils'])}` : head;
}

/** The words as said: no VINs and codes letter by letter, no phone numbers, no links, no pictures; money and numbers as spoken. */
export function speechText(text: string, lang = speakLangOf(text)): string {
  return (
    text
      .replace(/https?:\/\/\S+/g, '')
      .replace(/\b(?=[A-Z0-9]*\d)(?=[A-Z0-9]*[A-Z])[A-Z0-9]{9,}\b/g, '')
      // a phone number — on the screen; read out it is a number of billions
      .replace(/\+\d[\d\s-]{6,}\d|\b\d{9,}\b/g, '')
      .replace(/\bAED\s*(\d[\d,]*)(?:\.(\d{2}))?/g, (_, w: string, f?: string) => moneySaid(w, f, lang))
      .replace(/(\d[\d,]*)(?:\.(\d{2}))?\s*AED\b/g, (_, w: string, f?: string) => moneySaid(w, f, lang))
      // «4,200» — a Russian voice reads the comma as a decimal one
      .replace(/(\d),(?=\d{3}\b)/g, '$1')
      .replace(/(\d),(?=\d{3}\b)/g, '$1')
      .replace(/\p{Extended_Pictographic}/gu, '')
      .replace(/\s*[·•|]\s*/g, ', ')
      .replace(/\s+([,.;:!?])/g, '$1')
      .replace(/([,;:])(?:\s*[,;:])+/g, '$1')
      .replace(/^[\s,.;:]+/, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
  );
}

/** The sentences of a text, each said on its own; a very long one — at a comma near its middle. */
export function speechSentences(text: string): string[] {
  const out: string[] = [];
  for (const s of text.split(/(?<=[.!?…])\s+/)) {
    let rest = s.trim();
    while (rest.length > 180) {
      const cut = Math.max(rest.lastIndexOf(', ', 160), rest.lastIndexOf(' — ', 160));
      if (cut < 40) break;
      out.push(rest.slice(0, cut + 1).trim());
      rest = rest.slice(cut + 1).trim();
    }
    if (rest && /[\p{L}\p{N}]/u.test(rest)) out.push(rest);
  }
  return out;
}

/** How a sentence is said: a question rises, an exclamation is brighter, the first one greets, the last one settles. */
export function prosodyOf(sentence: string, i: number, n: number): { rate: number; pitch: number } {
  if (/\?\s*$/.test(sentence)) return { rate: 1, pitch: 1.14 };
  if (/!\s*$/.test(sentence)) return { rate: 1.05, pitch: 1.1 };
  if (i === 0) return { rate: 1.02, pitch: 1.08 };
  if (i === n - 1 && n > 1) return { rate: 0.97, pitch: 1.02 };
  return { rate: 1.02, pitch: i % 2 ? 1.06 : 1.03 };
}

export interface VoiceLike {
  name: string;
  lang: string;
  localService: boolean;
  default: boolean;
}

/** How good a voice is for a language: higher — better; below zero — not for it. */
export function voiceScore(v: VoiceLike, lang: string): number {
  const vl = v.lang.replace('_', '-').toLowerCase();
  if (!vl.startsWith(lang.slice(0, 2).toLowerCase())) return -100;
  return (
    (/\b(natural|neural|premium|enhanced|online)\b/i.test(v.name) ? 8 : 0) +
    (/siri/i.test(v.name) ? 7 : 0) +
    (/^google\b/i.test(v.name) ? 5 : 0) +
    (vl === lang.toLowerCase() ? 2 : 0) +
    (v.default ? 1 : 0) +
    (v.localService ? 0.5 : 0) -
    (/compact|novelty|eloquence|bad news|bells|bubbles|cellos|whisper|zarvox|trinoids|organ|jester|superstar|wobble|albert|hysterical|boing|deranged|pipe organ|good news/i.test(v.name) ? 12 : 0)
  );
}

/** The best voice of a language this device has (one that failed here — not again). */
export function bestVoice<V extends VoiceLike>(all: readonly V[], lang: string, skip: ReadonlySet<string> = new Set()): V | undefined {
  let best: V | undefined;
  let top = -1;
  for (const v of all) {
    if (skip.has(v.name)) continue;
    const s = voiceScore(v, lang);
    if (s > top) {
      top = s;
      best = v;
    }
  }
  return top >= 0 ? best : undefined;
}

const failed = new Set<string>();
const voices = (): SpeechSynthesisVoice[] => (canSpeak() ? window.speechSynthesis.getVoices?.() ?? [] : []);

/** The device's voices are known (Chrome tells them a moment after the page opens); at most `ms`. */
export function voicesReady(ms = 1500): Promise<void> {
  if (!canSpeak() || voices().length) return Promise.resolve();
  const synth = window.speechSynthesis;
  return new Promise((resolve) => {
    let timer = 0;
    const done = () => {
      window.clearTimeout(timer);
      synth.removeEventListener?.('voiceschanged', done);
      resolve();
    };
    synth.addEventListener?.('voiceschanged', done);
    timer = window.setTimeout(done, ms);
  });
}

/* Every word said — whoever listens (a face's mouth). */
const wordSubs = new Set<() => void>();
export function onSpokenWord(f: () => void): () => void {
  wordSubs.add(f);
  return () => void wordSubs.delete(f);
}

let token = 0;
/** No sentence started this long after the first was asked for — the phone would not speak (no tap woke it). */
const BLOCKED_MS = 4000;

export interface SpeakOptions {
  fallback?: 'ru' | 'en';
  /** The part being said (its id). */
  onPart?: (id: string | undefined) => void;
  /** Sound is coming out now (true) or has stopped (false). */
  onVoice?: (on: boolean) => void;
  /** All said (not when stopped). */
  onEnd?: () => void;
  /** Nothing came out — the phone would not speak. */
  onBlocked?: () => void;
}

/**
 * Says the parts one after another, sentence by sentence; returns the stop. A new call stops the one before.
 */
export function speakParts(parts: SpeakPart[], opts: SpeakOptions = {}): () => void {
  if (!canSpeak()) {
    opts.onEnd?.();
    return () => undefined;
  }
  const synth = window.speechSynthesis;
  const mine = ++token;
  synth.cancel();
  const queue = parts.flatMap((p) => {
    const lang = speakLangOf(p.text, opts.fallback);
    const said = speechSentences(speechText(p.text, lang));
    return said.map((text, i) => ({ id: p.id, text, lang, first: i === 0, ...prosodyOf(text, i, said.length) }));
  });
  let started = false;
  let watch = 0;
  const stop = () => {
    window.clearTimeout(watch);
    if (mine !== token) return;
    token++;
    synth.cancel();
    opts.onVoice?.(false);
  };
  const next = (at: number, retry = false): void => {
    if (mine !== token) return;
    const s = queue[at];
    if (!s) {
      token++;
      opts.onVoice?.(false);
      opts.onEnd?.();
      return;
    }
    const u = new SpeechSynthesisUtterance(s.text);
    u.lang = s.lang;
    const voice = bestVoice(voices(), s.lang, failed);
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    }
    u.rate = s.rate;
    u.pitch = s.pitch;
    let over = false;
    u.onstart = () => {
      if (mine !== token) return;
      started = true;
      window.clearTimeout(watch);
      opts.onVoice?.(true);
      if (s.first) opts.onPart?.(s.id);
    };
    u.onboundary = (e) => {
      if (mine === token && (!e.name || e.name === 'word')) wordSubs.forEach((f) => f());
    };
    u.onend = () => {
      if (over) return;
      over = true;
      next(at + 1);
    };
    u.onerror = (e) => {
      if (over) return;
      over = true;
      if (mine !== token || e.error === 'interrupted' || e.error === 'canceled') return;
      // a voice that cannot speak here (a network one offline): the next best one says it
      if (voice && !retry) {
        failed.add(voice.name);
        return next(at, true);
      }
      next(at + 1);
    };
    synth.speak(u);
    // Chrome lets the queue sleep while the page is quiet for long — a nudge keeps it going (harmless elsewhere)
    if (synth.paused) synth.resume();
  };
  next(0);
  if (opts.onBlocked)
    watch = window.setTimeout(() => {
      if (mine !== token || started) return;
      stop();
      opts.onBlocked?.();
    }, BLOCKED_MS);
  return stop;
}

/** Whatever is being said — stopped (the screen that started it went away). */
export function stopSpeaking(): void {
  if (!canSpeak()) return;
  token++;
  window.speechSynthesis.cancel();
}

/** In a tap: the device's speech allowed to speak later (an utterance of nothing, heard by no one). */
export function wakeSpeech(): void {
  if (!canSpeak()) return;
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}
