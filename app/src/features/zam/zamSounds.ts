/**
 * «Зам»'s own sounds (v1.92, замечания владельца №80–81: «сделай так, чтобы Зам звук издавал, разные звуки робототехника, чтобы
 * чувствовался побольше живым»; «живым, чтобы чувствовалась, с разными робототехниками, звуками мимики»): a little droid's voice —
 * chirps, warbles, bleeps and burbles — made on the device (Web Audio, nothing fetched, no AI). Only numbers here: which notes a sound
 * is, which sound an expression of its face makes, how often it may chatter by itself. Playing them is `zamSound.ts`.
 *
 * Each sound is drawn anew every time (`notesFor` with a random source): the same kind is never twice the very same — its pitch, the
 * number of its pips and the steps between them change, the character stays. Notes lie on a pentatonic scale: random pips still sound
 * like a tune, not like noise.
 */
import type { PoseId } from './zamMimic';

export type ZamSound =
  | 'hello'
  | 'chirp'
  | 'glad'
  | 'curious'
  | 'hm'
  | 'wonder'
  | 'doubt'
  | 'ponder'
  | 'wink'
  | 'content'
  | 'hop'
  | 'worry'
  | 'stern'
  | 'startle'
  | 'clock'
  | 'laugh'
  | 'giggle'
  | 'snore'
  | 'yawn'
  | 'done'
  | 'later'
  | 'news'
  | 'bye'
  | 'talk'
  | 'hush';

export const ZAM_SOUNDS: readonly ZamSound[] = ['hello', 'chirp', 'glad', 'curious', 'hm', 'wonder', 'doubt', 'ponder', 'wink', 'content', 'hop', 'worry', 'stern', 'startle', 'clock', 'laugh', 'giggle', 'snore', 'yawn', 'done', 'later', 'news', 'bye', 'talk', 'hush'];

/** One note of a sound. */
export interface Blip {
  /** Seconds from the sound's start. */
  at: number;
  dur: number;
  /** Hz at its start; `mid` — in its middle (a bend), `to` — at its end (a glide). */
  f: number;
  mid?: number;
  to?: number;
  wave?: 'sine' | 'triangle' | 'square' | 'sawtooth';
  /** Peak, before the quiet master (the interface's sounds stand at 0,06–0,14). */
  gain: number;
  /** A warble: [how fast, Hz; how deep, a share of the pitch]. */
  wob?: readonly [number, number];
  /** A metallic edge: a modulator at pitch × ratio, its depth × the pitch. */
  fm?: readonly [number, number];
}

type Rnd = () => number;
const SCALE = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2] as const;
const pick = <T>(list: readonly T[], rnd: Rnd): T => list[Math.min(list.length - 1, Math.floor(rnd() * list.length))];
const range = (a: number, b: number, rnd: Rnd) => a + rnd() * (b - a);
const int = (a: number, b: number, rnd: Rnd) => Math.floor(range(a, b + 1, rnd));

/** The notes of a sound, drawn anew: the same kind, never quite the same twice. */
export function notesFor(kind: ZamSound, rnd: Rnd = Math.random): Blip[] {
  const k = range(0.9, 1.12, rnd);
  const out: Blip[] = [];
  const add = (b: Blip) => out.push(b);
  switch (kind) {
    case 'hello': {
      // «бип-бип-бип… уиии»: pips going up the scale, then a warbling rise
      const base = 780 * k;
      const n = int(3, 4, rnd);
      const steps = pick([[0, 2, 3, 5], [0, 1, 3, 5], [0, 2, 4, 5]] as const, rnd);
      let at = 0;
      for (let i = 0; i < n; i++) {
        add({ at, dur: 0.065, f: base * SCALE[steps[i]], gain: 0.09, wave: 'triangle' });
        at += range(0.075, 0.09, rnd);
      }
      add({ at: at + 0.02, dur: 0.24, f: base * 1.5, to: base * 2.6, gain: 0.08, wob: [22, 0.045] });
      break;
    }
    case 'chirp': {
      const f = 1150 * k;
      add({ at: 0, dur: 0.07, f, to: f * 1.5, gain: 0.08 });
      add({ at: 0.085, dur: 0.09, f: f * 1.2, to: f * range(1.8, 2.1, rnd), gain: 0.075 });
      break;
    }
    case 'glad': {
      const f = 990 * k;
      add({ at: 0, dur: 0.08, f, to: f * 1.33, gain: 0.08, wave: 'triangle' });
      add({ at: 0.09, dur: 0.12, f: f * 1.5, to: f * 2, gain: 0.08 });
      add({ at: 0.23, dur: 0.05, f: f * pick([2, 9 / 4, 5 / 2], rnd), gain: 0.06 });
      break;
    }
    case 'curious': {
      // «бвии?» — a little low blip, then a rise with a question's bend
      const f = 620 * k;
      add({ at: 0, dur: 0.05, f: f * 0.8, gain: 0.06, wave: 'triangle' });
      add({ at: 0.07, dur: 0.28, f, mid: f * 0.92, to: f * range(1.7, 2, rnd), gain: 0.085, wob: [9, 0.02] });
      break;
    }
    case 'hm': {
      const f = 330 * k;
      add({ at: 0, dur: 0.2, f, mid: f * 0.94, to: f * 1.06, gain: 0.07, wave: 'triangle', wob: [7, 0.015] });
      break;
    }
    case 'wonder': {
      const f = 560 * k;
      add({ at: 0, dur: 0.34, f: f * 0.85, to: f * range(2, 2.3, rnd), gain: 0.085, wob: [8, 0.025] });
      break;
    }
    case 'doubt': {
      const f = 520 * k;
      add({ at: 0, dur: 0.15, f: f * 1.1, to: f * 0.88, gain: 0.07, wave: 'triangle' });
      add({ at: 0.18, dur: 0.18, f: f * 0.92, to: f * 1.06, gain: 0.065, wave: 'triangle', wob: [11, 0.03] });
      break;
    }
    case 'ponder': {
      // a computing burble: quick random pips on the scale
      const base = 820 * k;
      const n = int(6, 9, rnd);
      let at = 0;
      for (let i = 0; i < n; i++) {
        const d = range(0.032, 0.05, rnd);
        add({ at, dur: d, f: base * pick(SCALE, rnd), gain: 0.045, wave: 'square' });
        at += d + range(0.012, 0.028, rnd);
      }
      break;
    }
    case 'wink': {
      const f = 1250 * k;
      add({ at: 0, dur: 0.05, f, to: f * 1.4, gain: 0.08 });
      add({ at: 0.07, dur: 0.07, f: f * 1.3, to: f * 0.95, gain: 0.07 });
      break;
    }
    case 'content': {
      const f = 520 * k;
      add({ at: 0, dur: 0.17, f, to: f * 1.15, gain: 0.06, wave: 'triangle' });
      add({ at: 0.19, dur: 0.22, f: f * 1.15, to: f * 1.06, gain: 0.055, wave: 'triangle', wob: [6, 0.012] });
      break;
    }
    case 'hop': {
      // «боинг»: up and back, springy
      const f = 520 * k;
      add({ at: 0, dur: 0.17, f: f * 0.75, mid: f * 1.7, to: f * 1.1, gain: 0.08, wob: [30, 0.03] });
      break;
    }
    case 'worry': {
      // «оу-оу»: down twice, wobbling
      const f = 700 * k;
      add({ at: 0, dur: 0.24, f: f * 1.15, to: f * 0.82, gain: 0.075, wob: [12, 0.04] });
      add({ at: 0.28, dur: 0.32, f: f * 0.86, to: f * 0.58, gain: 0.07, wob: [10, 0.05] });
      break;
    }
    case 'stern': {
      const f = 215 * k;
      add({ at: 0, dur: 0.09, f, to: f * 0.93, gain: 0.07, wave: 'square' });
      add({ at: 0.14, dur: 0.13, f: f * 0.93, to: f * 0.82, gain: 0.07, wave: 'square' });
      break;
    }
    case 'startle': {
      // a sharp whistle up, a high pip after it
      const f = 700 * k;
      add({ at: 0, dur: 0.13, f: f * 0.9, to: f * 2.5, gain: 0.085, fm: [2, 0.3] });
      add({ at: 0.16, dur: 0.05, f: f * 2.4, gain: 0.06 });
      break;
    }
    case 'clock': {
      // «тик-так»: something waits
      add({ at: 0, dur: 0.028, f: 2400 * k, gain: 0.06, wave: 'triangle' });
      add({ at: 0.16, dur: 0.028, f: 1800 * k, gain: 0.06, wave: 'triangle' });
      if (rnd() < 0.5) add({ at: 0.32, dur: 0.028, f: 2400 * k, gain: 0.05, wave: 'triangle' });
      break;
    }
    case 'laugh': {
      // «би-бу-би-бу»: staccato pips, high and low, going down
      const f = 1250 * k;
      const n = int(5, 7, rnd);
      for (let i = 0; i < n; i++) {
        const p = f * (i % 2 ? 0.8 : 1) * (1 - i * 0.045);
        add({ at: i * 0.085, dur: 0.05, f: p, to: p * 1.12, gain: 0.075 });
      }
      break;
    }
    case 'giggle': {
      // a fast trill going up
      const f = 1050 * k;
      const n = int(7, 9, rnd);
      for (let i = 0; i < n; i++) {
        const p = f * (i % 2 ? 1.25 : 1) * (1 + i * 0.05);
        add({ at: i * 0.045, dur: 0.032, f: p, gain: 0.065 });
      }
      break;
    }
    case 'snore': {
      const f = 170 * k;
      add({ at: 0, dur: 0.5, f, to: f * 0.72, gain: 0.05, wave: 'triangle', wob: [5, 0.08] });
      break;
    }
    case 'yawn': {
      const f = 900 * k;
      add({ at: 0, dur: 0.72, f, mid: f * 1.2, to: f * 0.42, gain: 0.07, wob: [6, 0.03] });
      break;
    }
    case 'done': {
      // a little fanfare: up the scale, the last one sung
      const f = 880 * k;
      [1, 5 / 4, 3 / 2].forEach((r, i) => add({ at: i * 0.075, dur: 0.065, f: f * r, gain: 0.08, wave: 'triangle' }));
      add({ at: 0.235, dur: 0.26, f: f * 2, gain: 0.075, wob: [14, 0.018] });
      break;
    }
    case 'later': {
      const f = 880 * k;
      add({ at: 0, dur: 0.12, f, to: f * 0.95, gain: 0.065, wave: 'triangle' });
      add({ at: 0.15, dur: 0.16, f: f * 0.75, to: f * 0.7, gain: 0.06, wave: 'triangle' });
      break;
    }
    case 'news': {
      // something happened: three bright beeps, the last one higher
      const f = 1500 * k;
      add({ at: 0, dur: 0.05, f, gain: 0.075 });
      add({ at: 0.09, dur: 0.05, f, gain: 0.075 });
      add({ at: 0.18, dur: 0.11, f: f * 4 / 3, to: f * 1.5, gain: 0.08 });
      break;
    }
    case 'bye': {
      const f = 620 * k;
      [2, 3 / 2, 1].forEach((r, i) => add({ at: i * 0.1, dur: i === 2 ? 0.18 : 0.08, f: f * r, gain: 0.07, wave: 'triangle' }));
      break;
    }
    case 'talk': {
      // before a story: two quick notes up — «слушай»
      const f = 900 * k;
      add({ at: 0, dur: 0.045, f, gain: 0.065, wave: 'triangle' });
      add({ at: 0.06, dur: 0.06, f: f * pick([5 / 4, 3 / 2, 5 / 3], rnd), gain: 0.065, wave: 'triangle' });
      break;
    }
    case 'hush': {
      const f = 760 * k;
      add({ at: 0, dur: 0.22, f: f * 1.4, to: f * 0.5, gain: 0.075 });
      break;
    }
  }
  return out;
}

/** How long a sound lasts, seconds. */
export const lengthOf = (blips: readonly Blip[]): number => blips.reduce((m, b) => Math.max(m, b.at + b.dur), 0);

/** The sound an expression of its face makes; none — it is quiet in it (its rest, its talking). */
export const POSE_SOUND: Partial<Record<PoseId, ZamSound>> = {
  glad: 'glad',
  curious: 'curious',
  focus: 'hm',
  wonder: 'wonder',
  doubt: 'doubt',
  up: 'ponder',
  wink: 'wink',
  content: 'content',
  hop: 'hop',
  tiltL: 'chirp',
  tiltR: 'chirp',
  worry: 'worry',
  stern: 'stern',
  startle: 'startle',
  clock: 'clock',
  laugh: 'laugh',
  bounce: 'hop',
  nod: 'snore',
  peek: 'wonder',
  yawn: 'yawn',
  ponderL: 'ponder',
  squint: 'hm',
};

/*
 * Chatter — the sounds it makes by itself, with no one asking (an expression comes on its face). A big face on its own screen is
 * looked at: it chatters often, a few in a row, quieter again after a while without a touch. A small face in a corner of a working
 * screen is not (and a PC's rail is seen all day): now and then, only while someone is using the app (a touch within two minutes) —
 * not into an empty room, and never more than once in two minutes. A tap, news, a story done — not chatter: those always sound (while the sounds are on).
 */
export interface ChatterRule {
  /** Sounds in a row before it waits for a touch or for time. */
  max: number;
  /** One more sound comes back after this long without a touch. */
  refillMs: number;
  /** Never two closer than this. */
  gapMs: number;
  /** An expression sounds with this chance. */
  chance: number;
  /** Only while the app was touched within this long (none — always). */
  presentMs?: number;
}

export const CHATTER: Record<'stage' | 'corner', ChatterRule> = {
  stage: { max: 6, refillMs: 20_000, gapMs: 2_400, chance: 0.7 },
  corner: { max: 1, refillMs: 120_000, gapMs: 120_000, chance: 0.3, presentMs: 120_000 },
};

export interface Chatter {
  left: number;
  /** When the last chatter sounded (ms). */
  lastAt: number;
  /** When `left` was last counted. */
  countedAt: number;
}

export const newChatter = (rule: ChatterRule): Chatter => ({ left: rule.max, lastAt: -Infinity, countedAt: 0 });

/** A touch of the app: it may chatter again as much as it likes. */
export function touchedChatter(c: Chatter, rule: ChatterRule, now: number): void {
  c.left = rule.max;
  c.countedAt = now;
}

/** May it chatter now (and if so, counted)? */
export function mayChatter(c: Chatter, rule: ChatterRule, now: number, lastTouch: number, rnd: Rnd = Math.random): boolean {
  if (rule.presentMs !== undefined && !(now - lastTouch <= rule.presentMs)) return false;
  if (now - c.lastAt < rule.gapMs) return false;
  // time gives back what was spent
  const back = Math.floor((now - c.countedAt) / rule.refillMs);
  if (back > 0) {
    c.left = Math.min(rule.max, c.left + back);
    c.countedAt += back * rule.refillMs;
  }
  if (c.left <= 0) return false;
  if (rnd() >= rule.chance) return false;
  c.left--;
  c.lastAt = now;
  if (c.left === rule.max - 1) c.countedAt = now;
  return true;
}
