import { masterOf, openSound, wakeSound } from '../../ui/sound';
import { wakeSpeech } from '../../ui/speak';
import { zamSoundOn } from '../../ui/zamAlive';
import { CHATTER, lengthOf, mayChatter, newChatter, notesFor, touchedChatter, type Blip, type ZamSound } from './zamSounds';

/**
 * «Зам»'s sounds played (v1.92, замечания №80–81; what they are — `zamSounds.ts`): oscillators on the page's sound, through the quiet
 * master every sound of the app goes through (ui/sound.ts — its soft ceiling, the iPhone's silent switch silences it). Nothing before
 * the first touches (a phone keeps a page's sound shut till then), nothing while the page is not seen; «Оформление → Звуки Зама» turns
 * them off on this device.
 */

/** How loud each wave is next to a sine of the same peak (a square has its odd partials: the same peak sounds much louder). */
const LEVEL = { sine: 1, triangle: 0.85, square: 0.3, sawtooth: 0.36 } as const;

/** The notes as oscillators from `t0` on `a`'s clock, into `dest`. */
export function playBlips(a: BaseAudioContext, dest: AudioNode, blips: readonly Blip[], t0: number): void {
  // one gentle low-pass for the whole sound: the square's edge softened, a droid — not a buzzer
  const lp = a.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 4800;
  lp.Q.value = 0.6;
  lp.connect(dest);
  for (const b of blips) {
    const at = t0 + b.at;
    const end = at + b.dur;
    const peak = b.gain * LEVEL[b.wave ?? 'sine'];
    const attack = Math.min(0.008, b.dur / 4);
    const release = Math.min(0.04, b.dur / 2);
    const g = a.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + attack);
    g.gain.setValueAtTime(peak, Math.max(at + attack, end - release));
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    g.connect(lp);
    const o = a.createOscillator();
    o.type = b.wave ?? 'sine';
    o.frequency.setValueAtTime(b.f, at);
    if (b.mid) o.frequency.exponentialRampToValueAtTime(b.mid, at + b.dur * 0.45);
    if (b.to) o.frequency.exponentialRampToValueAtTime(b.to, end);
    const extra: OscillatorNode[] = [];
    const mod = (hz: number, depth: number, type: OscillatorType) => {
      const m = a.createOscillator();
      m.type = type;
      m.frequency.value = hz;
      const d = a.createGain();
      d.gain.value = depth;
      m.connect(d).connect(o.frequency);
      extra.push(m);
    };
    if (b.wob) mod(b.wob[0], b.f * b.wob[1], 'sine');
    if (b.fm) mod(b.f * b.fm[0], b.f * b.fm[1], 'sine');
    o.connect(g);
    for (const x of [o, ...extra]) {
      x.start(at);
      x.stop(end + 0.02);
    }
  }
}

/* Who is about: a touch of the app lets it chatter again (and a corner's face chatters only while someone is using the app). */
const chat = { stage: newChatter(CHATTER.stage), corner: newChatter(CHATTER.corner) };
let lastTouch = -Infinity;
let watching = false;
function watchTouches(): void {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  const on = () => {
    lastTouch = performance.now();
    touchedChatter(chat.stage, CHATTER.stage, lastTouch);
  };
  window.addEventListener('pointerdown', on, { capture: true, passive: true });
  window.addEventListener('keydown', on, { capture: true, passive: true });
}

let spy: ((kind: ZamSound, played: boolean) => void) | undefined;
/** The tests: every sound it means to make (and whether the page's sound let it out). */
export const setZamSoundSpy = (f: typeof spy): void => void (spy = f);

let busyUntil = 0;
const lastOf = new Map<ZamSound, number>();

/**
 * One of its sounds. `chatter` — said by itself (an expression on a face of that size): only as often as `CHATTER` lets, never over
 * another of its sounds. Returns whether it sounded.
 */
export function zamSound(kind: ZamSound, o: { chatter?: keyof typeof CHATTER } = {}): boolean {
  watchTouches();
  if (!zamSoundOn()) return false;
  if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return false;
  const s = openSound();
  const now = performance.now();
  if (o.chatter) {
    if (s && s.a.currentTime < busyUntil) return false;
    if (!mayChatter(chat[o.chatter], CHATTER[o.chatter], now, lastTouch)) return false;
  }
  if (now - (lastOf.get(kind) ?? -Infinity) < 150) return false;
  lastOf.set(kind, now);
  spy?.(kind, !!s);
  if (!s) return false;
  const blips = notesFor(kind);
  const t0 = s.a.currentTime + 0.01;
  playBlips(s.a, s.out, blips, t0);
  busyUntil = Math.max(busyUntil, t0 + lengthOf(blips));
  return true;
}

/** How long one of its sounds takes, ms (what it waits before it speaks after one). */
export const soundMs = (kind: ZamSound): number => Math.round(lengthOf(notesFor(kind, () => 0.5)) * 1000);

/** In a tap that opens its screen: its sound and its speech woken (a phone lets them out later only so). */
export function wakeZam(): void {
  wakeSound();
  wakeSpeech();
}

/** A sound drawn offline (the tests: how loud, how long) — the same notes as heard, from a seed. */
export async function renderZamSound(kind: ZamSound, seed = 1, seconds = 1.4): Promise<Float32Array> {
  const off = new OfflineAudioContext(1, Math.ceil(48000 * seconds), 48000);
  playBlips(off, masterOf(off), notesFor(kind, seeded(seed)), 0.005);
  return (await off.startRendering()).getChannelData(0);
}

/** A repeatable random source. */
export function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
