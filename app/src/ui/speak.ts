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

/*
 * v1.78.1: the garage's AI says the briefing in Gemini's own voice — a WAV played by an audio element. iPhone plays a sound only
 * one a tap started: the tap plays a moment of quiet on the element (`wakeAudio`), the voice comes seconds later and plays on the
 * same element. The device's speech is woken in the same tap (`wakeSpeech`) — the words said by it when no voice came.
 */

/** 0,1 s of quiet: an 8-bit WAV made here (nothing fetched). */
function quietWav(): string {
  const n = 800;
  const b = new Uint8Array(44 + n);
  const v = new DataView(b.buffer);
  const put = (at: number, s: string) => [...s].forEach((c, i) => (b[at + i] = c.charCodeAt(0)));
  put(0, 'RIFF');
  v.setUint32(4, 36 + n, true);
  put(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true);
  v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  put(36, 'data');
  v.setUint32(40, n, true);
  b.fill(128, 44);
  let s = '';
  for (const x of b) s += String.fromCharCode(x);
  return `data:audio/wav;base64,${btoa(s)}`;
}

let player: HTMLAudioElement | undefined;

/** In the tap: the element the voice plays on later, allowed to play now. */
export function wakeAudio(): HTMLAudioElement | undefined {
  if (typeof Audio === 'undefined') return undefined;
  player?.pause();
  player = new Audio();
  player.preload = 'auto';
  player.src = quietWav();
  void player.play().catch(() => undefined);
  return player;
}

/** In the tap: the device's speech allowed to speak later (an utterance of nothing, heard by no one). */
export function wakeSpeech(): void {
  if (!canSpeak()) return;
  const u = new SpeechSynthesisUtterance(' ');
  u.volume = 0;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(u);
}

/**
 * The voice played on the woken element; `onEnd` — played to the end, `onFail` — it would not play (the words are said otherwise).
 * Returns the stop.
 */
export function playAudio(el: HTMLAudioElement | undefined, audio: Blob, opts: { onEnd?: () => void; onFail?: () => void } = {}): () => void {
  if (!el) {
    opts.onFail?.();
    return () => undefined;
  }
  const url = URL.createObjectURL(audio);
  let over = false;
  const done = (fn?: () => void) => {
    if (over) return;
    over = true;
    el.onended = null;
    el.onerror = null;
    URL.revokeObjectURL(url);
    fn?.();
  };
  el.onended = () => done(opts.onEnd);
  el.onerror = () => done(opts.onFail);
  el.src = url;
  el.play().catch(() => done(opts.onFail));
  return () => {
    if (over) return;
    el.pause();
    done();
  };
}
