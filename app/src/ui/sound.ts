/*
 * A short sound when the garage's AI has finished with a result (v0.52, the user: «добавь звуковые оповещения, когда ИИ
 * заканчивает работу с результатом»): two or three soft notes made on the device itself (Web Audio — no file to load,
 * nothing from the network). A phone lets a page sound only after a touch: the first touches unlock it. On by default;
 * «Ещё → Оформление → Звук ИИ» turns it off on this device. The iPhone's silent switch silences it, as it should.
 */

const KEY = 'mygarage.sound';
let ctx: AudioContext | undefined;
let enabled = read();
const subs = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

export function soundEnabled(): boolean {
  return enabled;
}
export function subscribeSound(f: () => void): () => void {
  subs.add(f);
  return () => void subs.delete(f);
}
export function setSoundEnabled(on: boolean): void {
  enabled = on;
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // ignore
  }
  subs.forEach((f) => f());
  // Turned on in a tap: heard at once (and the sound unlocked by that very tap).
  if (on) {
    unlock();
    chime('found');
  }
}

function audio(): AudioContext | undefined {
  if (typeof window === 'undefined') return undefined;
  const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!C) return undefined;
  try {
    // The page's audio session is never set here (v1.26.2, «голосовая запись не работает»). Web Audio alone is already «ambient»
    // on the iPhone (WebKit picks AmbientSound for it: it mixes with the phone's music, the silent switch silences it). v1.19.7
    // set `navigator.audioSession.type = 'ambient'` at the first touch: WebKit puts that override before the capture's
    // PlayAndRecord, so the microphone recorded nothing (notes, dictated lines, WhatsApp voice, a video's sound) and voice notes
    // and videos went silent with the switch. Not to bring back.
    if (!ctx) ctx = new C();
  } catch {
    return undefined;
  }
  return ctx;
}

/* ---------- The interface's sounds (v1.19.7) ----------
 * The owner: «добавить звуковые эффекты интерфейса (максимально качественные)». Made on the device (Web Audio, no file, nothing
 * from the network), each a few dozen milliseconds, under one quiet master with a soft ceiling — the iPhone's own clicks are the
 * measure: a tick for a pick, a tap for an action, a two-note lift when something is done, two falling notes for a warning, a low
 * double for an error, a rising breath for a message sent, a bright coin for money in or a car handed over. The calls are
 * `haptic()`'s own (ui/haptics.ts — every one of them in the app) and `celebrate()`; «Ещё → Оформление → Звуки» turns them off on
 * this device (on by default). The same sound twice within 40 ms plays once. */

export type UiSound = 'tick' | 'tap' | 'thunk' | 'success' | 'warning' | 'error' | 'send' | 'coin';

const UI_KEY = 'mygarage.uiSound';
let uiOn = readUi();
function readUi(): boolean {
  try {
    return localStorage.getItem(UI_KEY) !== '0';
  } catch {
    return true;
  }
}
export function uiSoundEnabled(): boolean {
  return uiOn;
}
export function setUiSoundEnabled(on: boolean): void {
  uiOn = on;
  try {
    localStorage.setItem(UI_KEY, on ? '1' : '0');
  } catch {
    // ignore
  }
  subs.forEach((f) => f());
  if (on) {
    unlock();
    uiSound('success');
  }
}

/**
 * The page's sound, open (after the first touches), and the quiet master every sound of the app goes through — for sounds made
 * elsewhere («Зам»'s, v1.92). None — not yet opened by a touch, or no Web Audio.
 */
export function openSound(): { a: AudioContext; out: AudioNode } | undefined {
  const a = audio();
  if (!a || a.state !== 'running') return undefined;
  return { a, out: out(a) };
}

/** The same master on an offline context (the tests: how loud, how long). */
export const masterOf = (a: BaseAudioContext): AudioNode => out(a as AudioContext);

/** Opens the page's sound now — in a tap (a phone opens it only there). */
export function wakeSound(): void {
  unlock();
}

let master: GainNode | undefined;
function out(a: AudioContext): AudioNode {
  if (master && master.context === a) return master;
  // One quiet master through a gentle limiter: chords never clip, a burst of ticks never grows loud.
  const lim = a.createDynamicsCompressor();
  lim.threshold.value = -18;
  lim.knee.value = 12;
  lim.ratio.value = 6;
  lim.attack.value = 0.002;
  lim.release.value = 0.12;
  master = a.createGain();
  master.gain.value = 0.9;
  master.connect(lim).connect(a.destination);
  return master;
}

/** A pure tone with a soft attack and an exponential fall — optionally gliding, with a quiet octave for body. */
function tone(a: AudioContext, at: number, o: { f: number; to?: number; dur: number; gain: number; type?: OscillatorType; octave?: number; attack?: number }) {
  const g = a.createGain();
  const attack = o.attack ?? 0.004;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(o.gain, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + o.dur);
  g.connect(out(a));
  const osc = (f: number, mul: number) => {
    const x = a.createOscillator();
    x.type = o.type ?? 'sine';
    x.frequency.setValueAtTime(f, at);
    if (o.to) x.frequency.exponentialRampToValueAtTime(o.to * (f / o.f), at + o.dur * 0.8);
    if (mul === 1) x.connect(g);
    else {
      const h = a.createGain();
      h.gain.value = mul;
      x.connect(h).connect(g);
    }
    x.start(at);
    x.stop(at + o.dur + 0.02);
  };
  osc(o.f, 1);
  if (o.octave) osc(o.f * 2, o.octave);
}

let noiseBuf: AudioBuffer | undefined;
/** A breath of filtered noise (a click's edge, a whoosh): band-passed, its centre gliding from → to. */
function breath(a: AudioContext, at: number, o: { from: number; to: number; dur: number; gain: number; q?: number }) {
  if (!noiseBuf || noiseBuf.sampleRate !== a.sampleRate) {
    noiseBuf = a.createBuffer(1, Math.ceil(a.sampleRate * 0.4), a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = a.createBufferSource();
  src.buffer = noiseBuf;
  const bp = a.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = o.q ?? 1.2;
  bp.frequency.setValueAtTime(o.from, at);
  bp.frequency.exponentialRampToValueAtTime(o.to, at + o.dur);
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(o.gain, at + Math.min(0.02, o.dur / 3));
  g.gain.exponentialRampToValueAtTime(0.0001, at + o.dur);
  src.connect(bp).connect(g).connect(out(a));
  src.start(at);
  src.stop(at + o.dur + 0.02);
}

const lastPlayed = new Map<UiSound, number>();

/** One of the interface's sounds — quiet, short, in the phone's own manner (nothing when off, silent or locked). */
export function uiSound(kind: UiSound): void {
  if (!uiOn) return;
  const a = audio();
  if (!a || a.state !== 'running') return;
  const now = a.currentTime;
  if (now - (lastPlayed.get(kind) ?? -1) < 0.04) return;
  lastPlayed.set(kind, now);
  play(a, kind, now + 0.005);
}

/** A sound drawn offline (the tests: how loud, how long) — the same notes as heard. */
export async function renderUiSound(kind: UiSound, seconds = 0.6): Promise<Float32Array> {
  const off = new OfflineAudioContext(1, Math.ceil(48000 * seconds), 48000);
  play(off as unknown as AudioContext, kind, 0.005);
  return (await off.startRendering()).getChannelData(0);
}

function play(a: AudioContext, kind: UiSound, t: number): void {
  switch (kind) {
    case 'tick':
      // a pick: the keyboard's click, smaller
      breath(a, t, { from: 4200, to: 3600, dur: 0.018, gain: 0.12, q: 2.5 });
      tone(a, t, { f: 2350, dur: 0.03, gain: 0.06 });
      break;
    case 'tap':
      // an action: a soft wooden knock
      breath(a, t, { from: 2600, to: 1800, dur: 0.025, gain: 0.12, q: 1.6 });
      tone(a, t, { f: 1180, to: 900, dur: 0.06, gain: 0.1, type: 'triangle' });
      break;
    case 'thunk':
      tone(a, t, { f: 240, to: 150, dur: 0.09, gain: 0.14, type: 'sine', octave: 0.25 });
      breath(a, t, { from: 900, to: 400, dur: 0.04, gain: 0.04 });
      break;
    case 'success':
      // done: two bright notes up a fifth, a bell's octave in them
      tone(a, t, { f: 1046.5, dur: 0.22, gain: 0.09, octave: 0.18 });
      tone(a, t + 0.075, { f: 1568, dur: 0.32, gain: 0.08, octave: 0.15 });
      break;
    case 'warning':
      tone(a, t, { f: 880, dur: 0.16, gain: 0.08, type: 'triangle' });
      tone(a, t + 0.11, { f: 698.5, dur: 0.22, gain: 0.07, type: 'triangle' });
      break;
    case 'error':
      tone(a, t, { f: 196, dur: 0.09, gain: 0.13, type: 'triangle', octave: 0.3 });
      tone(a, t + 0.13, { f: 174.6, dur: 0.13, gain: 0.12, type: 'triangle', octave: 0.3 });
      break;
    case 'send':
      // a message gone: a rising breath with a soft lift
      breath(a, t, { from: 700, to: 3400, dur: 0.17, gain: 0.08, q: 0.9 });
      tone(a, t + 0.02, { f: 740, to: 1480, dur: 0.14, gain: 0.055 });
      break;
    case 'coin':
      // money in, a car handed over: a bright coin — two high partials and a glint
      tone(a, t, { f: 1975.5, dur: 0.18, gain: 0.07, octave: 0.12 });
      tone(a, t + 0.06, { f: 2637, dur: 0.42, gain: 0.08, octave: 0.1 });
      breath(a, t + 0.06, { from: 6000, to: 5200, dur: 0.05, gain: 0.025, q: 3 });
      break;
  }
}

function unlock(): void {
  const a = audio();
  if (a && a.state === 'suspended') void a.resume().catch(() => undefined);
}

/** The first touches unlock the page's sound (a phone keeps it shut until then); called once at the start. */
export function armSound(): void {
  if (typeof window === 'undefined') return;
  const events = ['pointerdown', 'touchend', 'keydown'] as const;
  const off = () => {
    for (const e of events) window.removeEventListener(e, on, true);
  };
  // Let go as soon as it runs — its resume says so later, not at once (v0.89: it was asked again on every key typed).
  const on = () => {
    const a = audio();
    if (!a || a.state === 'running') return off();
    if (a.state === 'suspended') void a.resume().then(() => a.state === 'running' && off(), () => undefined);
  };
  for (const e of events) window.addEventListener(e, on, { capture: true, passive: true });
}

/**
 * The AI's sound: `found` — a result for one thing (a car filled, a name, a receipt), two rising notes; `done` — a long
 * work finished, three. Quiet, short, not a ring.
 */
export function waPing(): void {
  // A new message on a PC (v1.58.2, the WhatsApp audit М2): two short soft notes, down a fourth — not the AI's rising ones.
  const a = audio();
  if (!a || a.state !== 'running') return;
  const t0 = a.currentTime + 0.02;
  [987.77, 739.99].forEach((f, i) => {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    const s = t0 + i * 0.09;
    g.gain.setValueAtTime(0.0001, s);
    g.gain.exponentialRampToValueAtTime(0.14, s + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, s + 0.26);
    o.connect(g).connect(a.destination);
    o.start(s);
    o.stop(s + 0.3);
  });
}

export function chime(kind: 'found' | 'done' = 'found'): void {
  if (!enabled) return;
  const a = audio();
  if (!a || a.state !== 'running') return;
  const notes = kind === 'done' ? [659.25, 880, 1318.51] : [880, 1318.51];
  const t0 = a.currentTime + 0.02;
  notes.forEach((f, i) => {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    const s = t0 + i * 0.1;
    g.gain.setValueAtTime(0.0001, s);
    g.gain.exponentialRampToValueAtTime(0.16, s + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, s + 0.38);
    o.connect(g).connect(a.destination);
    o.start(s);
    o.stop(s + 0.42);
  });
}
