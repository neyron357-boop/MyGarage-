import { BODIES, bodyMath, dimsOf, mirrorOf, partOfMark, partOnSurface, partsOf, pointOfMark, rayOf, wheelsOf, type BodyShape, type Dims, type P3, type PartKey } from './carBody';
import type { DamageMark, DamageType, DamageView } from './types';

export type { P3 };

/*
 * The job card's car in 3D (ui/car3d) and the damage marks as they are kept: a side of the car and a place on its
 * 2D drawing (ui/DamageDiagram.tsx, 0–1 of the drawing) — so the check-in act, its PDF and older marks stay as they
 * are. A point tapped on the 3D car belongs to the side its surface faces and lands where that side's drawing has
 * it; a kept mark is found on the 3D car by a ray from outside that side, straight at its place.
 *
 * The 3D car (metres; z — forward, y — up, x — the car's left: facing forward, its left hand) is drawn to the
 * drawings' proportions — each body (v1.31, domain/carBody.ts) to its own: its length, width and height fill the
 * drawing as the sedan's did.
 */
export const CAR: Dims = { length: 4.6, width: 1.82, height: 1.45 };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The side of the car a point on it belongs to, by which way its surface faces (`n` — its outward normal). */
export function viewOfNormal(n: P3): DamageView {
  if (n.y > 0.55) return 'top';
  if (Math.abs(n.x) >= Math.abs(n.z)) return n.x > 0 ? 'left' : 'right';
  return n.z > 0 ? 'front' : 'rear';
}

/**
 * A point on the 3D car → its place on that side's drawing. The drawings: from above, the front up (200 × 400; the
 * body 120 wide, 360 long from 20); from the sides, the front towards the car's nose (400 × 200; the body from 20 to
 * 385, the ground at 166, the roof at 38; the right side the left one mirrored about 202.5); from the front and the
 * back as one stands there (300 × 220; the body 220 wide about 150, the ground at 198, the roof at 40).
 */
export function toDrawing(view: DamageView, p: P3, d: Dims = CAR): { x: number; y: number } {
  const { length: L, width: W, height: H } = d;
  const along = 20 + ((L / 2 - p.z) / L) * 365;
  const side = (166 - (p.y / H) * 128) / 200;
  const end = (198 - (p.y / H) * 158) / 220;
  switch (view) {
    case 'top':
      // From above, the front up: the car's left on the left.
      return { x: clamp01((40 + ((W / 2 - p.x) / W) * 120) / 200), y: clamp01((20 + ((L / 2 - p.z) / L) * 360) / 400) };
    case 'left':
      return { x: clamp01(along / 400), y: clamp01(side) };
    case 'right':
      return { x: clamp01((405 - along) / 400), y: clamp01(side) };
    case 'front':
      // Standing in front of the car, its right is on one's left.
      return { x: clamp01((150 + (p.x / (W / 2)) * 110) / 300), y: clamp01(end) };
    case 'rear':
      return { x: clamp01((150 - (p.x / (W / 2)) * 110) / 300), y: clamp01(end) };
  }
}

/** A mark kept on a side's drawing → the ray that finds it on the 3D car: from outside that side, straight at it. */
export function rayOfMark(view: DamageView, x: number, y: number, d: Dims = CAR): { from: P3; dir: P3 } {
  return rayOf(view, x, y, d);
}

/** Where the camera looks from to face a side (degrees: `turn` about the car from its front towards its left, `rise` above the ground). */
export const VIEW_ANGLES: Record<DamageView | '3d', { turn: number; rise: number }> = {
  '3d': { turn: 38, rise: 24 },
  top: { turn: 180, rise: 89 },
  left: { turn: 90, rise: 6 },
  right: { turn: -90, rise: 6 },
  front: { turn: 0, rise: 6 },
  rear: { turn: 180, rise: 6 },
};

/* ---------- A point and its part (v1.148) ---------- */

/** A place on the car as a point keeps it: a side and a place on its drawing. */
export type MarkPlace = Pick<DamageMark, 'view' | 'x' | 'y'>;

interface Sample {
  p: P3;
  /** Which way the surface faces there (asked only of a point that is chosen). */
  n: () => P3;
}

const sampled = new Map<BodyShape, Map<PartKey, Sample[]>>();
const minus = (a: P3, b: P3): P3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const apart = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Points of each part of a body, with the way its surface faces there: the skin and the glass walked over once. */
function samplesOf(shape: BodyShape): Map<PartKey, Sample[]> {
  const known = sampled.get(shape);
  if (known) return known;
  const m = bodyMath(shape);
  const spec = BODIES[shape];
  const out = new Map<PartKey, Sample[]>();
  const put = (key: PartKey, s: Sample) => void (out.get(key)?.push(s) ?? out.set(key, [s]));
  const walk = (on: 'skin' | 'glass', from: number, to: number, zs: number[], s0: number, s1: number, ns: number) => {
    const at = (z: number, s: number): P3 => {
      const [x, y] = m[on](z, s);
      return { x, y, z };
    };
    for (const z of zs)
      for (let j = 0; j <= ns; j++) {
        const s = s0 + ((s1 - s0) * j) / ns;
        const p = at(z, s);
        const part = partOnSurface(shape, on, p);
        // (Underneath nobody looks — but the sill turns under.)
        if ((s < -0.75 || s > Math.PI + 0.75) && !part.startsWith('sill')) continue;
        const n = () => {
          const a = minus(at(z, s + 0.02), at(z, s - 0.02));
          const b = minus(at(Math.min(to, z + 0.02), s), at(Math.max(from, z - 0.02), s));
          const c = { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
          const len = Math.hypot(c.x, c.y, c.z) || 1;
          return { x: c.x / len, y: c.y / len, z: c.z / len };
        };
        put(part, { p, n });
      }
  };
  const even = (from: number, to: number, n: number) => Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n);
  // (And the middle of every panel of the sides: a truck's wing is a few centimetres.)
  const mids = [spec.sides.l, spec.sides.r].flatMap((segs) => segs.map((seg, i) => (Math.min(i ? segs[i - 1].to : m.zEnd, m.zEnd) + Math.max(seg.to, -m.zEnd)) / 2));
  walk('skin', -m.zEnd, m.zEnd, [...even(-m.zEnd, m.zEnd, 60), ...mids], -1.45, Math.PI + 1.45, 44);
  // (Closer where the glass ends: a van's rear window and a bus's windscreen stand almost upright.)
  const [g0, g1] = spec.glass.z;
  walk('glass', g0, g1, [...even(g0, g0 + 0.09, 9), ...even(g0 + 0.12, g1 - 0.12, 36), ...even(g1 - 0.09, g1, 9)], 0.02, Math.PI - 0.02, 28);
  // The flat ends the skin closes with: the nose and the tail (a tailgate is almost all there).
  for (const end of [1, -1] as const) {
    const z = m.zEnd * end;
    const { yc } = m.heights(z);
    for (let i = 0; i < 9; i++)
      for (let j = 0; j < 40; j++) {
        const [x, y] = m.skin(z, (j / 40) * Math.PI * 2);
        const p = { x: (x * i) / 9, y: yc + ((y - yc) * i) / 9, z };
        put(partOnSurface(shape, 'skin', p), { p, n: () => ({ x: 0, y: 0, z: end }) });
      }
  }
  // What is not of the surfaces: a wheel from its side, a mirror from its side, the grille from the front.
  for (const side of [1, -1] as const) {
    const lr = side > 0 ? 'l' : 'r';
    const n = () => ({ x: side, y: 0, z: 0 });
    for (const w of wheelsOf(shape)) out.set(`${w.part}.${lr}`, [0.5, -0.5, 0].map((k) => ({ p: { x: side * (w.x[0] + spec.wheel.w / 2), y: spec.wheel.r * (1 + Math.abs(k) * 0.6), z: w.z + spec.wheel.r * k }, n })));
    const mr = mirrorOf(shape);
    out.set(`mirror.${lr}`, [{ p: { x: side * mr.at.x, y: mr.at.y, z: mr.at.z }, n }]);
  }
  out.set('grille', [0, 0.3, -0.3].map((k) => ({ p: { x: k * spec.grille.w, y: spec.grille.y, z: m.zEnd }, n: () => ({ x: 0, y: 0, z: 1 }) })));
  // A panel wholly under others (a truck's wing — under its lamps, its bumper and its nose): its middle all the same.
  for (const [side, lr, segs] of [[1, 'l', spec.sides.l], [-1, 'r', spec.sides.r]] as const)
    segs.forEach((seg, i) => {
      if (out.has(`${seg.part}.${lr}`)) return;
      const z = mids[(side > 0 ? 0 : spec.sides.l.length) + i];
      const [x, y] = m.skin(z, 0);
      put(`${seg.part}.${lr}`, { p: { x: side * Math.abs(x), y, z }, n: () => ({ x: side, y: 0, z: 0 }) });
    });
  sampled.set(shape, out);
  return out;
}

const middleOf = (list: Sample[]): P3 => {
  const sum = list.reduce((a, { p }) => ({ x: a.x + p.x, y: a.y + p.y, z: a.z + p.z }), { x: 0, y: 0, z: 0 });
  return { x: sum.x / list.length, y: sum.y / list.length, z: sum.z / list.length };
};

/**
 * Where a point stands on a part chosen by its name (v1.148, the variants' study of №21: «слово и закраска меняются, а точка нет:
 * написано „Капот“, точка на крыле — так и в PDF»): the middle of the part — a little aside when another point (`taken`) is there
 * already. None — a part this body does not have (the point then stays where it was).
 */
export function placeOnPart(shape: BodyShape, part: PartKey, taken: MarkPlace[] = []): MarkPlace | undefined {
  const list = samplesOf(shape).get(part);
  if (!list?.length) return undefined;
  const d = dimsOf(shape);
  const middle = middleOf(list);
  const others = taken.flatMap((m) => pointOfMark(shape, m) ?? []);
  const near = (s: Sample) => Math.min(1, ...others.map((o) => apart(o, s.p)));
  const sorted = [...list].sort((a, b) => apart(a.p, middle) - apart(b.p, middle));
  const free = sorted.filter((s) => near(s) > 0.22);
  // (The first that its own side's drawing finds on that part again: an edge seen askew may land on its neighbour.)
  const onSurface = !/^(wheel|mirror|grille)/.test(part);
  const step = Math.max(1, Math.floor(free.length / 40));
  for (const s of [...free.slice(0, 20), ...free.filter((_, i) => i % step === 0), ...sorted.slice(0, 20)]) {
    const view = viewOfNormal(s.n());
    const place = { view, ...toDrawing(view, s.p, d) };
    if (!onSurface || partOfMark(shape, place) === part) return place;
  }
  const view = viewOfNormal(sorted[0].n());
  return { view, ...toDrawing(view, sorted[0].p, d) };
}

/** The parts of a body to choose another from — the nearest to the point first (a guess is off by one panel, not by the car). */
export function partsNear(shape: BodyShape, m: MarkPlace & Pick<DamageMark, 'part'>): PartKey[] {
  const at = pointOfMark(shape, m);
  const all = partsOf(shape);
  if (!at) return all;
  const own = partOfMark(shape, m);
  const samples = samplesOf(shape);
  const far = new Map(all.map((k) => [k, k === own ? -1 : Math.min(99, ...(samples.get(k) ?? []).map((s) => apart(s.p, at)))]));
  return [...all].sort((a, b) => far.get(a)! - far.get(b)!);
}

/**
 * The kind the next point gets (v1.148, the owner's №21 option 4: «вид запоминается: следующая точка сразу такая же. Пять царапин — пять
 * касаний»): the one chosen last on this card, else the last point's, else a scratch.
 */
export function nextKind(marks: Pick<DamageMark, 'type'>[], chosen?: DamageType): DamageType {
  return chosen ?? marks[marks.length - 1]?.type ?? 'scratch';
}
