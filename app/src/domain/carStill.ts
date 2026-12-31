import { BODIES, bodyMath, dimsOf, pointOfMark, type BodyShape, type P3 } from './carBody';
import { PAINTS, type PaintKey } from './carColor';
import { STILLS } from './carStills.gen';
import type { DamageMark } from './types';

/*
 * The car on the job's «Машина» tab (v1.148, the owner's №15 option 10 «Машина вместо списка»: «касаетесь места на самой машине: VIN у
 * стекла, пробег в салоне, кузов — где царапина»): a still of the job card's own 3D car — its body, its paint, its number — with no 3D on
 * the tab. The pictures are made beforehand (scripts/car-stills.cjs): the body painted light over the body painted black; any paint is
 * made of the two (`paintStill`). Here: where a point of the car is on its picture, and what of the car is seen from there.
 */

export interface Still {
  w: number;
  h: number;
  /** Rows (x, y, w) of the picture's projection, 4 numbers each: a point of the car → 0–1 of the picture. */
  m: number[];
  /** Where the camera stands. */
  eye: number[];
}

/** How light the light one of a body's two pictures is painted (linear, 1 — white): lighter, its highlights would burn out. */
export const LIGHT_PAINT = 0.62;

/** A paint of a car whose colour is not known — the 3D car's own light grey (ui/car3d/scene.ts `NO_PAINT`). */
const NO_PAINT = '#e9ecef';

export interface Spot {
  x: number;
  y: number;
}

/** Where a point of the car is on its picture (0–1 from its left top corner). */
export function spotOn(shape: BodyShape, p: P3): Spot {
  const { m } = STILLS[shape];
  const row = (i: number) => m[i] * p.x + m[i + 1] * p.y + m[i + 2] * p.z + m[i + 3];
  const w = row(8);
  return { x: row(0) / w, y: row(4) / w };
}

/** Whether a point of the car is seen on its picture: the body itself does not stand between it and the camera (a mirror hides nothing). */
export function seenOnStill(shape: BodyShape, p: P3): boolean {
  const { inside } = bodyMath(shape);
  const [x, y, z] = STILLS[shape].eye;
  const far = Math.hypot(x - p.x, y - p.y, z - p.z);
  const d = { x: (x - p.x) / far, y: (y - p.y) / far, z: (z - p.z) / far };
  // (From a little off the surface: the point itself lies on it, or just inside.)
  for (let t = 0.09; t < Math.min(far, dimsOf(shape).length); t += 0.03) if (inside({ x: p.x + d.x * t, y: p.y + d.y * t, z: p.z + d.z * t })) return false;
  return true;
}

/** The damage points on the picture — those its side shows. */
export function marksOnStill<M extends Pick<DamageMark, 'view' | 'x' | 'y'>>(shape: BodyShape, marks: M[]): { mark: M; at: Spot }[] {
  return marks.flatMap((mark) => {
    const p = pointOfMark(shape, mark);
    return p && seenOnStill(shape, p) ? [{ mark, at: spotOn(shape, p) }] : [];
  });
}

/** What the tab asks of the car, and where on the car it is. */
export type CarPlace = 'vin' | 'odo' | 'body' | 'papers';

const spots = new Map<BodyShape, Record<CarPlace, Spot>>();

/**
 * Where each thing is on the car: the VIN at the foot of the windscreen (the passenger's side), the mileage behind the wheel (the car's
 * left), the body on its nose, the papers in the cabin — at its side window.
 */
export function placesOnStill(shape: BodyShape): Record<CarPlace, Spot> {
  const known = spots.get(shape);
  if (known) return known;
  const { glass, skin } = bodyMath(shape);
  const { front, windows, tops, glass: g } = BODIES[shape];
  const at = (f: typeof glass, z: number, s: number): Spot => {
    const [x, y] = f(z, s);
    return spotOn(shape, { x, y, z });
  };
  // The windscreen from its foot (0) to its top (1).
  const screen = (k: number) => front.from[0] + (Math.min(front.to[0], g.z[1]) - front.from[0]) * k;
  const nose = tops.find((t) => t.z[0] > 0) ?? { z: [0, BODIES[shape].length / 2] };
  const top = Math.min(nose.z[1], BODIES[shape].length / 2);
  const made = {
    vin: at(glass, screen(0.6), Math.PI * 0.62),
    odo: at(glass, screen(0.45), Math.PI * 0.4),
    body: at(skin, nose.z[0] + (top - nose.z[0]) * 0.55, Math.PI * 0.56),
    papers: at(glass, Math.max(windows[0].to, (g.z[0] + front.from[0]) / 2), 0.22),
  };
  spots.set(shape, made);
  return made;
}

/** The front plate's corners on the picture: left top, right top, left bottom (as one reads it). */
export function plateOnStill(shape: BodyShape): [Spot, Spot, Spot] {
  const z = bodyMath(shape).zEnd + 0.0215;
  const y = BODIES[shape].plates.front;
  // Standing in front of the car, its right is on one's left.
  return [spotOn(shape, { x: -0.26, y: y + 0.056, z }), spotOn(shape, { x: 0.26, y: y + 0.056, z }), spotOn(shape, { x: -0.26, y: y - 0.056, z })];
}

const LINEAR = Float32Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));
const STEPS = 4095;
let srgb: Uint8ClampedArray | undefined;
const toSrgb = () =>
  (srgb ??= Uint8ClampedArray.from({ length: STEPS + 1 }, (_, i) => {
    const v = i / STEPS;
    return (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 255;
  }));

/**
 * The body in a paint, of its two pictures (RGBA, the same size): what the light paint added over the black one is the paint's own light —
 * as much of it as this paint gives; the glass, the wheels, the lamps are the same on both and stay. Written over `light`.
 */
export function paintStill(light: Uint8ClampedArray, dark: Uint8ClampedArray, paint?: PaintKey): void {
  const hex = parseInt((paint ? PAINTS[paint].hex : NO_PAINT).slice(1), 16);
  const share = [16, 8, 0].map((by) => LINEAR[(hex >> by) & 255] / LIGHT_PAINT);
  const out = toSrgb();
  for (let i = 0; i < light.length; i += 4) {
    if (!light[i + 3]) continue;
    for (let c = 0; c < 3; c++) {
      const a = light[i + c];
      const b = dark[i + c];
      if (a === b) continue;
      const base = LINEAR[b];
      const v = base + (LINEAR[a] - base) * share[c];
      light[i + c] = out[v <= 0 ? 0 : v >= 1 ? STEPS : (v * STEPS + 0.5) | 0];
    }
  }
}
