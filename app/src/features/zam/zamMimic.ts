/**
 * «Зам»'s face, what it does (v1.84, замечание владельца №63: «хочу, чтобы персонаж был живым, анимированным, с живыми и постоянными
 * мимиками»): poses of its eyes, lids, mouth and head, and which of them it shows now and then in each mood. Only numbers here — moving
 * them is `ZamFace.tsx` (a timer sets a pose, a short transition carries it: no endless animation).
 *
 * An eye is a white pill on the dark screen of the nut; its lids are of the screen's own dark: the top one comes down (and slants — the
 * inner side lower is stern, higher is worried), the bottom one rises with a round edge — the eye smiles.
 */
export type ZamMood = 'calm' | 'alert' | 'happy' | 'sleep' | 'think';

export interface Eye {
  /** Up − / down +, units of the face (64 across). */
  y?: number;
  sx?: number;
  sy?: number;
  /** The top lid: 0 open … 1 shut (a share of the eye's height). */
  lid?: number;
  /** The top lid's slant, degrees: + the inner side lower (stern), − higher (worried). */
  tilt?: number;
  /** The bottom lid: 0 … 1 — the eye smiles. */
  low?: number;
}

export type Mouth = 'smile' | 'grin' | 'o' | 'flat';

export interface Pose {
  /** The left eye; the right one the same, mirrored, unless `r` says otherwise (in the same mirrored sense). */
  l?: Eye;
  r?: Eye;
  mouth?: Mouth;
  /** The head: tilt in degrees (+ clockwise), y — up − / down +. */
  tilt?: number;
  y?: number;
  /** Eyes shut — asleep (two lines down) or laughing (two arcs up). */
  shut?: 'sleep' | 'laugh';
  /** Where the eyes look, −1 … 1 each way (y − up); nothing — where they please. */
  gaze?: readonly [number, number];
  /** How long it is held, ms. */
  ms: readonly [number, number];
}

export const POSES = {
  // — calm —
  rest: { ms: [1000, 2600] },
  glad: { l: { low: 0.4 }, mouth: 'smile', y: -0.5, ms: [1200, 2400] },
  curious: { l: { sx: 1.08, sy: 1.08 }, r: { lid: 0.26, tilt: -6 }, tilt: 7, gaze: [0.25, -0.35], ms: [1100, 2200] },
  focus: { l: { lid: 0.3, tilt: 9, low: 0.14 }, gaze: [0, 0.2], ms: [1000, 2000] },
  wonder: { l: { sx: 1.12, sy: 1.14 }, mouth: 'o', y: -0.8, ms: [700, 1300] },
  doubt: { l: { lid: 0.44, tilt: 2 }, r: { lid: 0.16, tilt: -8 }, mouth: 'flat', gaze: [-0.6, 0], tilt: -3, ms: [1100, 2000] },
  up: { l: { lid: 0.08 }, gaze: [0.55, -0.85], tilt: -4, ms: [900, 1800] },
  wink: { l: { low: 0.3 }, r: { sy: 0.1 }, mouth: 'smile', tilt: -5, ms: [450, 750] },
  content: { l: { lid: 0.3, low: 0.22 }, mouth: 'smile', ms: [1400, 2600] },
  hop: { l: { low: 0.22 }, y: -1.8, ms: [240, 340] },
  tiltL: { l: { low: 0.18 }, tilt: -8, ms: [900, 1700] },
  tiltR: { l: { low: 0.18 }, tilt: 8, ms: [900, 1700] },
  // — something is late —
  tense: { l: { lid: 0.14, tilt: 10 }, ms: [900, 2000] },
  worry: { l: { lid: 0.26, tilt: -15 }, mouth: 'flat', tilt: 4, ms: [1100, 2000] },
  stern: { l: { lid: 0.34, tilt: 16, low: 0.1 }, mouth: 'flat', ms: [1000, 1800] },
  startle: { l: { sx: 1.16, sy: 1.18 }, mouth: 'o', y: -1.2, ms: [500, 900] },
  clock: { l: { lid: 0.18, tilt: 6 }, gaze: [0.85, 0.25], ms: [700, 1300] },
  // — all done —
  beam: { l: { low: 0.42 }, mouth: 'smile', ms: [1000, 2400] },
  laugh: { shut: 'laugh', mouth: 'grin', y: -1, ms: [700, 1300] },
  bounce: { l: { low: 0.4 }, mouth: 'grin', y: -1.8, ms: [240, 320] },
  // — asleep —
  doze: { shut: 'sleep', tilt: 5, y: 0.6, ms: [2400, 4400] },
  nod: { shut: 'sleep', tilt: 9, y: 1.4, ms: [900, 1600] },
  peek: { l: { lid: 0.62 }, r: { lid: 0.8 }, gaze: [-0.5, 0.2], tilt: 3, ms: [900, 1500] },
  yawn: { l: { lid: 0.56, low: 0.1 }, mouth: 'o', tilt: -4, y: -0.4, ms: [900, 1400] },
  // — thinking —
  ponder: { l: { lid: 0.16 }, gaze: [0.45, -0.7], ms: [500, 900] },
  ponderL: { l: { lid: 0.16 }, gaze: [-0.45, -0.7], ms: [500, 900] },
  squint: { l: { lid: 0.32, tilt: 8, low: 0.12 }, tilt: 5, gaze: [0, -0.3], ms: [700, 1200] },
  // — while it talks —
  nodTalk: { y: 0.9, ms: [200, 300] },
  raise: { l: { sx: 1.04, sy: 1.07 }, y: -0.6, ms: [500, 900] },
} satisfies Record<string, Pose>;

export type PoseId = keyof typeof POSES;

/** What it rests in, mood by mood: between two expressions it comes back here. */
export const REST: Record<ZamMood, PoseId> = { calm: 'rest', alert: 'tense', happy: 'beam', sleep: 'doze', think: 'ponder' };

/** What it does now and then, mood by mood, with how often. */
const ACTS: Record<ZamMood, readonly (readonly [PoseId, number])[]> = {
  calm: [
    ['glad', 3],
    ['curious', 3],
    ['focus', 2],
    ['up', 2],
    ['content', 2],
    ['tiltL', 1.5],
    ['tiltR', 1.5],
    ['doubt', 1.2],
    ['wonder', 1],
    ['hop', 1],
    ['wink', 0.6],
  ],
  alert: [
    ['worry', 3],
    ['stern', 2.5],
    ['clock', 2.5],
    ['focus', 1.5],
    ['startle', 1],
    ['doubt', 1],
  ],
  happy: [
    ['laugh', 2.5],
    ['bounce', 2],
    ['glad', 2],
    ['tiltL', 1.5],
    ['tiltR', 1.5],
    ['wink', 1.5],
    ['curious', 1],
  ],
  sleep: [
    ['nod', 3],
    ['peek', 1],
    ['yawn', 1],
  ],
  think: [
    ['ponderL', 4],
    ['squint', 2],
    ['up', 1.5],
    ['curious', 1],
  ],
};

/** While it talks: it nods, raises its brows, smiles — between words of the mood's own. */
const TALK: readonly (readonly [PoseId, number])[] = [
  ['nodTalk', 4],
  ['raise', 2],
  ['glad', 2],
  ['tiltL', 1],
  ['tiltR', 1],
  ['focus', 1],
];

/** The next expression: one of the mood's own (while it talks — of the talk's too), never the one just shown. */
export function nextAct(mood: ZamMood, talking: boolean, last: PoseId | undefined, rnd: () => number = Math.random): PoseId {
  const pool = (talking && mood !== 'sleep' ? [...TALK, ...ACTS[mood]] : ACTS[mood]).filter(([id]) => id !== last);
  const sum = pool.reduce((s, [, w]) => s + w, 0);
  let x = rnd() * sum;
  for (const [id, w] of pool) {
    x -= w;
    if (x < 0) return id;
  }
  return pool[pool.length - 1][0];
}

/** How long it rests between two expressions, ms: a big face lives faster than the small one in a corner of every screen. */
export function restFor(mood: ZamMood, talking: boolean, stage: boolean, rnd: () => number = Math.random): number {
  const [a, b] = talking ? [400, 1100] : mood === 'think' ? [300, 700] : mood === 'sleep' ? [2600, 5200] : mood === 'alert' ? [900, 2200] : [1100, 2800];
  return Math.round((a + rnd() * (b - a)) * (stage || talking ? 1 : 2.6));
}

/** How long an expression is held, ms. */
export const holdFor = (id: PoseId, rnd: () => number = Math.random) => {
  const [a, b] = POSES[id].ms;
  return Math.round(a + rnd() * (b - a));
};

/** What its face does when its mood turns: something got late — it starts; all done — it laughs. */
export function reactionTo(from: ZamMood | undefined, to: ZamMood): PoseId | undefined {
  if (!from || from === to) return undefined;
  if (to === 'alert') return 'startle';
  if (to === 'happy') return 'laugh';
  if (to === 'sleep') return 'yawn';
  if (to === 'calm') return from === 'alert' ? 'glad' : 'wonder';
  return undefined;
}

/** A finger or a mouse on it: it laughs; asleep — it peeks. */
export const tickled = (mood: ZamMood): PoseId => (mood === 'sleep' ? 'peek' : mood === 'alert' ? 'startle' : 'laugh');

/** An eye as it is shown: the left one as given; the right one — its own, else the left's. */
export function eyeOf(p: Pose, side: 'l' | 'r'): Required<Eye> {
  const e = (side === 'r' ? p.r ?? p.l : p.l) ?? {};
  return { y: e.y ?? 0, sx: e.sx ?? 1, sy: e.sy ?? 1, lid: e.lid ?? 0, tilt: e.tilt ?? 0, low: e.low ?? 0 };
}
