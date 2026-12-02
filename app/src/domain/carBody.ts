import type { DamageMark, VehicleType } from './types';
import { vehicleTypeOf } from './vehicleType';

/*
 * The job card's car as its body type has it (v1.31, the owner: «3D-моделька авто должна быть разной в зависимости от
 * типа кузова… отделять части деталей авто чётко, и при отметке к какой-либо части авто приложение должно понимать
 * это и вписывать в Job card»): a sedan, a hatchback, an SUV, an MPV, a pickup, a van, a bus, a truck — each drawn from
 * its own numbers (ui/car3d/scene.ts builds the meshes; no model file), and from the same numbers its panels: where the
 * bonnet, the doors, the bumpers, the windows end. A point on the car belongs to the first panel whose region holds it —
 * the same regions tint the panels on the screen (a shader made of them) and name the point in the job card and its PDF.
 *
 * Metres; z — forward, y — up, x — the car's left (facing forward, its left hand). A cross-section of the body at `z` is
 * a rounded box (`skin(z, s)`: `s` — the angle round it, 0 its left side halfway up, π/2 the top, π its right side); the
 * glass is an arch on top of it (`glass(z, s)`, 0 its left foot, π its right). The sedan's numbers are the car of v0.19–
 * v1.26 as it was: its kept points stay where they were.
 */

/** A car's body as the job card draws it — its type as the car's card has it. */
export type BodyShape = VehicleType;

/** The order the bodies are offered in the job card. */
export const BODY_SHAPES: BodyShape[] = ['sedan', 'hatch', 'suv', 'mpv', 'pickup', 'van', 'bus', 'truck'];

/** The body the job card draws for a car: its type when set, else what its make and model say, else a sedan. */
export function bodyShapeOf(car: { type?: VehicleType; make?: string; model?: string } | undefined): BodyShape {
  return car?.type ?? vehicleTypeOf(car?.make ?? '', car?.model ?? '') ?? 'sedan';
}

/* ---------- The parts ---------- */

/** A part of the car (those on one side of it: with `.l` — its left, `.r` — its right). */
export type PartId =
  | 'bumperFront'
  | 'bumperRear'
  | 'bonnet'
  | 'roof'
  | 'boot'
  | 'tailgate'
  | 'tailboard'
  | 'rearDoors'
  | 'bed'
  | 'boxRoof'
  | 'frontPanel'
  | 'rearPanel'
  | 'grille'
  | 'windscreen'
  | 'rearWindow'
  | 'body'
  | SidePart;

export type SidePart =
  | 'fender'
  | 'doorFront'
  | 'doorRear'
  | 'slidingDoor'
  | 'quarter'
  | 'sill'
  | 'sidePanel'
  | 'bedSide'
  | 'boxSide'
  | 'cabSide'
  | 'windowFront'
  | 'windowRear'
  | 'windowQuarter'
  | 'windowSide'
  | 'pillarA'
  | 'pillarB'
  | 'pillarC'
  | 'pillarD'
  | 'post'
  | 'mirror'
  | 'headlight'
  | 'taillight'
  | 'wheelFront'
  | 'wheelRear';

/** A part as kept on a damage point (`DamageMark.part`): 'bonnet', 'doorFront.l', 'mirror.r'… */
export type PartKey = string;

/** The i18n key of a part's name: `carPart.bonnet`, `carPart.doorFront.l`. */
export const partLabelKey = (key: PartKey) => `carPart.${key}`;

/** Which side a part is on (none — across the car). */
export function sideOfPart(key: PartKey): 'l' | 'r' | undefined {
  const s = key.split('.')[1];
  return s === 'l' || s === 'r' ? s : undefined;
}

/* ---------- The numbers of a body ---------- */

type Pts = [number, number][];
/** A lamp: from z0 to z1 along the car, y0 to y1 up (it lies on the body, round its corner). */
interface Lamp {
  z: [number, number];
  y: [number, number];
}
/** A pillar slanting down the glass: from (z, s) at the roof's edge to (z, s) at the glass's foot. */
export interface Diag {
  from: [number, number];
  to: [number, number];
  w: number;
  part: SidePart;
}
/** A pillar straight down the glass (between two side windows), from z0 to z1. */
export interface Post {
  z: [number, number];
  part: SidePart;
}
/** A part lying on the top or across an end: from z0 to z1; `s` — its edges on the top (both sides alike); `above` — over a height. */
interface TopPart {
  part: PartId;
  z: [number, number];
  s?: number;
  above?: number;
  /** Its edges drawn on the body: along the top at `s` from z0 to z1 and across at both ends (a lid); or a seam down the side at z (a tailgate). */
  lid?: [number, number];
  edge?: number;
}
/** The side of the car from its front back: each part until `to` (the last — to its end). */
interface Seg {
  part: SidePart;
  to: number;
}

export interface BodySpec {
  shape: BodyShape;
  length: number;
  width: number;
  height: number;
  /** The cross-section's squareness (a superellipse's power: 0.4 rounded … 0.2 a box) and its shoulder (narrower at the top). */
  e: number;
  shoulder: number;
  /** How square the nose and the tail are from above (6 round … 14 square). */
  ends: number;
  /** The width along the car (a share of the half-width: a truck's box is wider than its cab). */
  widthAt?: Pts;
  /** Lines with a step in them (a truck's box over its cab): no overshoot. */
  steep?: boolean;
  /** Where the shape steps (stations drawn closer there). */
  breaks?: number[];
  /** The top of the body along the car (z, y). */
  waist: Pts;
  /** The bottom of the body (before the arches and the lift at the ends). */
  floor: number | Pts;
  /** The bottom lifted at the ends: from |z|, over a length, by a height. */
  lift: [number, number, number];
  wheel: { r: number; hole: number; rim: number; w: number; inset: number; zs: [number, number]; arch: number; dual?: boolean; arches?: [boolean, boolean] };
  glass: { z: [number, number]; roof: Pts; inset: number; tumble: number; e: number; stations: number; breaks?: number[] };
  /** The roof in the car's colour on top of the glass: from z0 to z1, `half` an angle each side of the top. */
  roof: { z: [number, number]; half: number; rails?: [number, number] };
  front: Diag;
  rear: Diag;
  posts: Post[];
  /** The side windows from the front back (after the windscreen and the rear window). */
  windows: Seg[];
  /** The seams of the side panels: from s0 to s1 round the body. */
  seam: [number, number];
  sides: { l: Seg[]; r: Seg[] };
  tops: TopPart[];
  bumpers: { front: { y: number; z: number }; rear: { y: number; z: number } };
  sill?: { z: [number, number]; s: [number, number] };
  /** The dark lips of the wheel arches (round the body: s0 to s1). */
  lips: [number, number];
  lamps: { head: Lamp; lens: Lamp; tail: Lamp };
  handles: { zs: number[]; y: number };
  mirror: { x: number; y: number; z: number; scale?: number };
  grille: { w: number; h: number; y: number };
  plates: { front: number; rear: number };
  /** A pickup's bed: its floor drawn dark from z0 to z1, inside s. */
  bed?: { z: [number, number]; s: number };
  /** A truck's chassis under its box. */
  chassis?: { z: [number, number]; y: [number, number]; x: number };
  /** How close two fingers may bring it (a bus is long). */
  zoomMax?: number;
}

const big = 99;

const SEDAN: BodySpec = {
  shape: 'sedan',
  length: 4.6,
  width: 1.82,
  height: 1.45,
  e: 0.4,
  shoulder: 0.07,
  ends: 6,
  waist: [
    [-2.3, 0.8],
    [-2.12, 0.95],
    [-1.6, 1.0],
    [-1.15, 0.985],
    [0, 0.965],
    [0.95, 0.945],
    [1.8, 0.875],
    [2.16, 0.8],
    [2.3, 0.66],
  ],
  floor: 0.24,
  lift: [1.95, 0.35, 0.14],
  wheel: { r: 0.335, hole: 0.215, rim: 0.205, w: 0.115, inset: 0.135, zs: [1.37, -1.38], arch: 0.43 },
  glass: {
    z: [-1.36, 0.96],
    roof: [
      [-1.36, 0.99],
      [-1.16, 1.2],
      [-0.95, 1.4],
      [-0.5, 1.45],
      [0, 1.45],
      [0.35, 1.42],
      [0.64, 1.22],
      [0.96, 0.96],
    ],
    inset: 0.12,
    tumble: 0.16,
    e: 0.5,
    stations: 60,
  },
  roof: { z: [-0.96, 0.37], half: 1.02 },
  front: { from: [0.37, 0.56], to: [0.95, 0.05], w: 0.075, part: 'pillarA' },
  rear: { from: [-0.96, 0.56], to: [-1.35, 0.05], w: 0.12, part: 'pillarC' },
  posts: [{ z: [-0.075, 0.035], part: 'pillarB' }],
  windows: [
    { part: 'windowFront', to: 0.035 },
    { part: 'windowRear', to: -big },
  ],
  seam: [-0.7, 0.62],
  sides: {
    l: [
      { part: 'fender', to: 0.93 },
      { part: 'doorFront', to: -0.02 },
      { part: 'doorRear', to: -0.93 },
      { part: 'quarter', to: -big },
    ],
    r: [
      { part: 'fender', to: 0.93 },
      { part: 'doorFront', to: -0.02 },
      { part: 'doorRear', to: -0.93 },
      { part: 'quarter', to: -big },
    ],
  },
  tops: [
    { part: 'bonnet', z: [1.0, big], s: 0.76, lid: [1.0, 2.12] },
    { part: 'boot', z: [-big, -1.4], s: 0.76, above: 0.625, lid: [-1.4, -2.12] },
  ],
  bumpers: { front: { y: 0.575, z: 1.83 }, rear: { y: 0.625, z: -1.84 } },
  sill: { z: [-0.92, 0.91], s: [-1.45, -0.7] },
  lips: [-1.45, -1.06],
  lamps: {
    head: { z: [2.02, 2.278], y: [0.612, 0.718] },
    lens: { z: [2.06, 2.262], y: [0.632, 0.698] },
    tail: { z: [-2.278, -2.0], y: [0.725, 0.83] },
  },
  handles: { zs: [0.2, -0.72], y: 0.79 },
  mirror: { x: 0.965, y: 1.0, z: 0.72 },
  grille: { w: 0.6, h: 0.12, y: 0.53 },
  plates: { front: 0.42, rear: 0.6 },
};

const HATCH: BodySpec = {
  ...SEDAN,
  shape: 'hatch',
  length: 4.0,
  width: 1.72,
  height: 1.5,
  ends: 5,
  waist: [
    [-2.0, 0.82],
    [-1.94, 0.96],
    [-1.6, 1.0],
    [-1.0, 0.99],
    [0, 0.97],
    [0.85, 0.95],
    [1.5, 0.89],
    [1.86, 0.8],
    [2.0, 0.66],
  ],
  floor: 0.22,
  lift: [1.6, 0.4, 0.12],
  wheel: { r: 0.31, hole: 0.2, rim: 0.19, w: 0.105, inset: 0.125, zs: [1.3, -1.3], arch: 0.4 },
  glass: {
    z: [-1.9, 0.9],
    roof: [
      [-1.9, 0.955],
      [-1.84, 1.1],
      [-1.62, 1.34],
      [-1.3, 1.47],
      [-0.6, 1.5],
      [0.1, 1.47],
      [0.35, 1.36],
      [0.62, 1.16],
      [0.9, 0.935],
    ],
    inset: 0.115,
    tumble: 0.15,
    e: 0.5,
    stations: 60,
  },
  roof: { z: [-1.36, 0.3], half: 1.04 },
  front: { from: [0.3, 0.56], to: [0.88, 0.05], w: 0.075, part: 'pillarA' },
  rear: { from: [-1.36, 0.58], to: [-1.88, 0.05], w: 0.17, part: 'pillarC' },
  posts: [{ z: [-0.12, -0.02], part: 'pillarB' }],
  windows: [
    { part: 'windowFront', to: -0.02 },
    { part: 'windowRear', to: -big },
  ],
  sides: {
    l: [
      { part: 'fender', to: 0.84 },
      { part: 'doorFront', to: -0.07 },
      { part: 'doorRear', to: -0.94 },
      { part: 'quarter', to: -big },
    ],
    r: [
      { part: 'fender', to: 0.84 },
      { part: 'doorFront', to: -0.07 },
      { part: 'doorRear', to: -0.94 },
      { part: 'quarter', to: -big },
    ],
  },
  tops: [
    { part: 'bonnet', z: [0.92, big], s: 0.76, lid: [0.92, 1.86] },
    { part: 'tailgate', z: [-big, -1.87], above: 0.58, edge: -1.87 },
  ],
  bumpers: { front: { y: 0.52, z: 1.62 }, rear: { y: 0.58, z: -1.68 } },
  sill: { z: [-0.92, 0.86], s: [-1.45, -0.7] },
  lamps: {
    head: { z: [1.72, 1.985], y: [0.6, 0.71] },
    lens: { z: [1.76, 1.97], y: [0.62, 0.69] },
    tail: { z: [-1.988, -1.8], y: [0.8, 0.95] },
  },
  handles: { zs: [0.14, -0.8], y: 0.8 },
  mirror: { x: 0.91, y: 0.99, z: 0.66 },
  grille: { w: 0.5, h: 0.1, y: 0.5 },
  plates: { front: 0.4, rear: 0.72 },
};

const SUV: BodySpec = {
  shape: 'suv',
  length: 4.95,
  width: 1.98,
  height: 1.9,
  e: 0.32,
  shoulder: 0.05,
  ends: 8,
  steep: true,
  waist: [
    [-2.475, 1.06],
    [-2.44, 1.14],
    [-2.3, 1.16],
    [-1.0, 1.16],
    [0, 1.155],
    [1.2, 1.15],
    [1.8, 1.13],
    [2.25, 1.1],
    [2.42, 1.04],
    [2.475, 0.94],
  ],
  floor: 0.42,
  lift: [2.0, 0.47, 0.12],
  wheel: { r: 0.39, hole: 0.255, rim: 0.245, w: 0.14, inset: 0.165, zs: [1.45, -1.42], arch: 0.5 },
  glass: {
    z: [-2.43, 1.22],
    roof: [
      [-2.43, 1.13],
      [-2.38, 1.6],
      [-2.25, 1.84],
      [-2.0, 1.89],
      [-1.0, 1.9],
      [0.3, 1.88],
      [0.55, 1.84],
      [1.22, 1.13],
    ],
    inset: 0.1,
    tumble: 0.1,
    e: 0.36,
    stations: 70,
    breaks: [-2.4],
  },
  roof: { z: [-2.2, 0.5], half: 1.1, rails: [-1.95, 0.15] },
  front: { from: [0.52, 0.62], to: [1.2, 0.05], w: 0.09, part: 'pillarA' },
  rear: { from: [-2.2, 0.62], to: [-2.42, 0.05], w: 0.16, part: 'pillarD' },
  posts: [
    { z: [-0.02, 0.08], part: 'pillarB' },
    { z: [-0.95, -0.85], part: 'pillarC' },
  ],
  windows: [
    { part: 'windowFront', to: 0.08 },
    { part: 'windowRear', to: -0.85 },
    { part: 'windowQuarter', to: -big },
  ],
  seam: [-0.75, 0.66],
  sides: {
    l: [
      { part: 'fender', to: 0.97 },
      { part: 'doorFront', to: 0.03 },
      { part: 'doorRear', to: -0.9 },
      { part: 'quarter', to: -big },
    ],
    r: [
      { part: 'fender', to: 0.97 },
      { part: 'doorFront', to: 0.03 },
      { part: 'doorRear', to: -0.9 },
      { part: 'quarter', to: -big },
    ],
  },
  tops: [
    { part: 'bonnet', z: [1.25, big], s: 0.8, lid: [1.25, 2.4] },
    { part: 'tailgate', z: [-big, -2.36], above: 0.78, edge: -2.36 },
  ],
  bumpers: { front: { y: 0.74, z: 2.05 }, rear: { y: 0.78, z: -2.1 } },
  sill: { z: [-0.98, 0.93], s: [-1.45, -0.68] },
  lips: [-1.45, -1.04],
  lamps: {
    head: { z: [2.28, 2.462], y: [0.84, 0.98] },
    lens: { z: [2.3, 2.455], y: [0.86, 0.96] },
    tail: { z: [-2.465, -2.27], y: [0.86, 1.1] },
  },
  handles: { zs: [0.4, -0.52], y: 1.02 },
  mirror: { x: 1.06, y: 1.22, z: 1.05, scale: 1.15 },
  grille: { w: 0.9, h: 0.2, y: 0.87 },
  plates: { front: 0.64, rear: 0.96 },
};

const MPV: BodySpec = {
  ...SUV,
  shape: 'mpv',
  length: 4.75,
  width: 1.83,
  height: 1.8,
  e: 0.36,
  shoulder: 0.06,
  ends: 7,
  waist: [
    [-2.375, 0.94],
    [-2.33, 1.04],
    [-2.1, 1.06],
    [0, 1.05],
    [1.05, 1.03],
    [1.7, 0.97],
    [2.15, 0.88],
    [2.3, 0.8],
    [2.375, 0.68],
  ],
  floor: 0.3,
  lift: [1.95, 0.43, 0.12],
  wheel: { r: 0.34, hole: 0.22, rim: 0.21, w: 0.12, inset: 0.14, zs: [1.45, -1.4], arch: 0.44 },
  glass: {
    z: [-2.34, 1.08],
    roof: [
      [-2.34, 1.02],
      [-2.3, 1.35],
      [-2.15, 1.7],
      [-1.9, 1.78],
      [-1.0, 1.8],
      [0.2, 1.76],
      [0.55, 1.6],
      [1.08, 1.0],
    ],
    inset: 0.11,
    tumble: 0.12,
    e: 0.4,
    stations: 70,
    breaks: [-2.32],
  },
  roof: { z: [-2.1, 0.4], half: 1.06 },
  front: { from: [0.4, 0.6], to: [1.07, 0.05], w: 0.08, part: 'pillarA' },
  rear: { from: [-2.1, 0.6], to: [-2.33, 0.05], w: 0.14, part: 'pillarD' },
  posts: [
    { z: [-0.05, 0.05], part: 'pillarB' },
    { z: [-0.98, -0.88], part: 'pillarC' },
  ],
  windows: [
    { part: 'windowFront', to: 0.05 },
    { part: 'windowRear', to: -0.88 },
    { part: 'windowQuarter', to: -big },
  ],
  seam: [-0.72, 0.64],
  sides: {
    l: [
      { part: 'fender', to: 0.99 },
      { part: 'doorFront', to: 0.0 },
      { part: 'doorRear', to: -0.93 },
      { part: 'quarter', to: -big },
    ],
    r: [
      { part: 'fender', to: 0.99 },
      { part: 'doorFront', to: 0.0 },
      { part: 'slidingDoor', to: -0.93 },
      { part: 'quarter', to: -big },
    ],
  },
  tops: [
    { part: 'bonnet', z: [1.1, big], s: 0.78, lid: [1.1, 2.25] },
    { part: 'tailgate', z: [-big, -2.3], above: 0.62, edge: -2.3 },
  ],
  bumpers: { front: { y: 0.58, z: 1.95 }, rear: { y: 0.62, z: -2.02 } },
  sill: { z: [-0.95, 0.98], s: [-1.45, -0.7] },
  lips: [-1.45, -1.06],
  lamps: {
    head: { z: [2.12, 2.36], y: [0.72, 0.84] },
    lens: { z: [2.15, 2.35], y: [0.74, 0.82] },
    tail: { z: [-2.365, -2.2], y: [0.8, 1.02] },
  },
  handles: { zs: [0.3, -0.7], y: 0.88 },
  mirror: { x: 0.98, y: 1.08, z: 0.95 },
  grille: { w: 0.7, h: 0.14, y: 0.66 },
  plates: { front: 0.45, rear: 0.8 },
};

const PICKUP: BodySpec = {
  ...SUV,
  shape: 'pickup',
  length: 5.33,
  width: 1.86,
  height: 1.82,
  e: 0.33,
  shoulder: 0.05,
  ends: 9,
  breaks: [-0.8],
  waist: [
    [-2.665, 1.0],
    [-2.64, 1.12],
    [-2.55, 1.16],
    [-0.9, 1.18],
    [0, 1.16],
    [1.3, 1.14],
    [2.0, 1.08],
    [2.4, 1.0],
    [2.58, 0.92],
    [2.665, 0.78],
  ],
  floor: 0.4,
  lift: [2.1, 0.56, 0.12],
  wheel: { r: 0.38, hole: 0.245, rim: 0.24, w: 0.13, inset: 0.15, zs: [1.62, -1.55], arch: 0.48 },
  glass: {
    z: [-0.8, 1.32],
    roof: [
      [-0.8, 1.155],
      [-0.77, 1.4],
      [-0.7, 1.74],
      [-0.55, 1.82],
      [0.4, 1.81],
      [0.7, 1.76],
      [1.32, 1.12],
    ],
    inset: 0.1,
    tumble: 0.11,
    e: 0.38,
    stations: 50,
    breaks: [-0.76],
  },
  roof: { z: [-0.62, 0.6], half: 1.08 },
  front: { from: [0.62, 0.6], to: [1.3, 0.05], w: 0.085, part: 'pillarA' },
  rear: { from: [-0.6, 0.6], to: [-0.79, 0.05], w: 0.22, part: 'pillarC' },
  posts: [{ z: [0.12, 0.22], part: 'pillarB' }],
  windows: [
    { part: 'windowFront', to: 0.22 },
    { part: 'windowRear', to: -big },
  ],
  seam: [-0.74, 0.66],
  sides: {
    l: [
      { part: 'fender', to: 1.12 },
      { part: 'doorFront', to: 0.17 },
      { part: 'doorRear', to: -0.84 },
      { part: 'bedSide', to: -big },
    ],
    r: [
      { part: 'fender', to: 1.12 },
      { part: 'doorFront', to: 0.17 },
      { part: 'doorRear', to: -0.84 },
      { part: 'bedSide', to: -big },
    ],
  },
  tops: [
    { part: 'bonnet', z: [1.35, big], s: 0.8, lid: [1.35, 2.55] },
    { part: 'tailboard', z: [-big, -2.61], above: 0.72, edge: -2.61 },
    { part: 'bed', z: [-2.61, -0.86], s: 0.95, lid: [-0.86, -2.61] },
  ],
  bumpers: { front: { y: 0.7, z: 2.2 }, rear: { y: 0.72, z: -2.45 } },
  sill: { z: [-0.84, 1.15], s: [-1.45, -0.68] },
  lamps: {
    head: { z: [2.4, 2.655], y: [0.88, 0.98] },
    lens: { z: [2.43, 2.645], y: [0.9, 0.96] },
    tail: { z: [-2.658, -2.52], y: [0.82, 1.12] },
  },
  handles: { zs: [0.55, -0.42], y: 1.0 },
  mirror: { x: 1.0, y: 1.24, z: 1.12, scale: 1.1 },
  grille: { w: 0.85, h: 0.2, y: 0.83 },
  plates: { front: 0.56, rear: 0.6 },
  bed: { z: [-2.56, -0.92], s: 1.07 },
};

const VAN: BodySpec = {
  ...SUV,
  shape: 'van',
  length: 5.38,
  width: 1.95,
  height: 2.28,
  e: 0.24,
  shoulder: 0.03,
  ends: 11,
  waist: [
    [-2.69, 1.02],
    [-2.66, 1.1],
    [-2.5, 1.12],
    [0, 1.12],
    [1.95, 1.11],
    [2.3, 1.05],
    [2.55, 0.97],
    [2.69, 0.86],
  ],
  floor: 0.32,
  lift: [2.35, 0.34, 0.1],
  wheel: { r: 0.34, hole: 0.22, rim: 0.2, w: 0.125, inset: 0.2, zs: [1.78, -1.55], arch: 0.44 },
  glass: {
    z: [-2.65, 2.0],
    roof: [
      [-2.65, 1.08],
      [-2.62, 1.6],
      [-2.6, 2.2],
      [-2.4, 2.27],
      [1.2, 2.24],
      [1.45, 2.12],
      [2.0, 1.09],
    ],
    inset: 0.07,
    tumble: 0.08,
    e: 0.28,
    stations: 80,
    breaks: [-2.63],
  },
  roof: { z: [-2.55, 1.35], half: 1.22 },
  front: { from: [1.35, 0.62], to: [1.98, 0.05], w: 0.09, part: 'pillarA' },
  rear: { from: [-2.58, 0.62], to: [-2.65, 0.05], w: 0.12, part: 'pillarD' },
  posts: [
    { z: [0.95, 1.05], part: 'pillarB' },
    { z: [-0.3, -0.2], part: 'post' },
    { z: [-1.5, -1.4], part: 'post' },
  ],
  windows: [
    { part: 'windowFront', to: 1.05 },
    { part: 'windowSide', to: -big },
  ],
  seam: [-0.78, 0.7],
  sides: {
    l: [
      { part: 'fender', to: 1.9 },
      { part: 'doorFront', to: 1.0 },
      { part: 'sidePanel', to: -big },
    ],
    r: [
      { part: 'fender', to: 1.9 },
      { part: 'doorFront', to: 1.0 },
      { part: 'slidingDoor', to: -0.25 },
      { part: 'sidePanel', to: -big },
    ],
  },
  tops: [
    { part: 'bonnet', z: [2.02, big], s: 0.85, lid: [2.02, 2.58] },
    { part: 'rearDoors', z: [-big, -2.6], above: 0.62, edge: -2.6 },
  ],
  bumpers: { front: { y: 0.62, z: 2.4 }, rear: { y: 0.62, z: -2.5 } },
  sill: { z: [-1.15, 1.4], s: [-1.45, -0.74] },
  lips: [-1.45, -1.06],
  lamps: {
    head: { z: [2.42, 2.68], y: [0.92, 1.04] },
    lens: { z: [2.45, 2.67], y: [0.94, 1.02] },
    tail: { z: [-2.683, -2.56], y: [0.7, 1.05] },
  },
  handles: { zs: [1.15, -0.15], y: 1.0 },
  mirror: { x: 1.065, y: 1.42, z: 1.82, scale: 1.25 },
  grille: { w: 0.9, h: 0.16, y: 0.84 },
  plates: { front: 0.45, rear: 0.48 },
};

const BUS: BodySpec = {
  ...VAN,
  shape: 'bus',
  length: 7.0,
  width: 2.03,
  height: 2.65,
  e: 0.22,
  shoulder: 0.02,
  ends: 14,
  waist: [
    [-3.5, 1.15],
    [-3.47, 1.25],
    [-3.3, 1.27],
    [0, 1.27],
    [3.3, 1.25],
    [3.44, 1.12],
    [3.5, 0.95],
  ],
  floor: 0.42,
  lift: [3.2, 0.3, 0.06],
  wheel: { r: 0.38, hole: 0.24, rim: 0.23, w: 0.14, inset: 0.24, zs: [2.35, -1.75], arch: 0.5 },
  glass: {
    z: [-3.46, 3.36],
    roof: [
      [-3.46, 1.23],
      [-3.43, 1.8],
      [-3.38, 2.52],
      [-3.15, 2.62],
      [3.0, 2.58],
      [3.18, 2.42],
      [3.36, 1.24],
    ],
    inset: 0.06,
    tumble: 0.06,
    e: 0.25,
    stations: 110,
    breaks: [-3.44, 3.3],
  },
  roof: { z: [-3.3, 3.05], half: 1.25 },
  front: { from: [3.08, 0.65], to: [3.35, 0.05], w: 0.09, part: 'pillarA' },
  rear: { from: [-3.3, 0.65], to: [-3.45, 0.05], w: 0.1, part: 'pillarD' },
  posts: [2.3, 1.35, 0.4, -0.55, -1.5, -2.45].map((z) => ({ z: [z - 0.045, z + 0.045] as [number, number], part: 'post' as const })),
  windows: [
    { part: 'windowFront', to: 2.345 },
    { part: 'windowSide', to: -big },
  ],
  seam: [-0.8, 0.72],
  sides: {
    l: [
      { part: 'fender', to: 3.3 },
      { part: 'doorFront', to: 2.75 },
      { part: 'sidePanel', to: -big },
    ],
    r: [
      { part: 'fender', to: 3.3 },
      { part: 'doorFront', to: 2.45 },
      { part: 'sidePanel', to: -big },
    ],
  },
  tops: [
    { part: 'frontPanel', z: [3.38, big], above: 0.75 },
    { part: 'rearPanel', z: [-big, -3.42], above: 0.75, edge: -3.42 },
  ],
  bumpers: { front: { y: 0.75, z: 3.25 }, rear: { y: 0.75, z: -3.3 } },
  sill: { z: [-1.2, 1.8], s: [-1.45, -0.76] },
  lamps: {
    head: { z: [3.32, 3.495], y: [0.8, 0.98] },
    lens: { z: [3.34, 3.49], y: [0.82, 0.96] },
    tail: { z: [-3.495, -3.38], y: [0.85, 1.35] },
  },
  handles: { zs: [3.0, 2.6], y: 1.1 },
  mirror: { x: 1.175, y: 1.95, z: 3.3, scale: 1.6 },
  grille: { w: 1.0, h: 0.14, y: 0.9 },
  plates: { front: 0.55, rear: 0.6 },
  zoomMax: 7,
};

const TRUCK: BodySpec = {
  ...VAN,
  shape: 'truck',
  length: 6.3,
  width: 1.94,
  height: 2.95,
  e: 0.2,
  shoulder: 0.02,
  ends: 14,
  steep: true,
  breaks: [1.47],
  widthAt: [
    [-3.15, 1.08],
    [1.42, 1.08],
    [1.52, 1.0],
    [3.15, 1.0],
  ],
  waist: [
    [-3.15, 2.8],
    [-3.12, 2.9],
    [1.42, 2.92],
    [1.52, 1.45],
    [2.9, 1.45],
    [3.05, 1.38],
    [3.15, 1.25],
  ],
  floor: [
    [-3.15, 1.0],
    [1.42, 1.0],
    [1.52, 0.55],
    [3.15, 0.55],
  ],
  lift: [3.0, 0.15, 0.1],
  wheel: { r: 0.4, hole: 0.26, rim: 0.25, w: 0.15, inset: 0.22, zs: [2.45, -1.55], arch: 0.5, dual: true, arches: [true, false] },
  glass: {
    z: [1.53, 3.06],
    roof: [
      [1.53, 1.43],
      [1.58, 2.2],
      [1.7, 2.3],
      [2.8, 2.3],
      [2.95, 2.2],
      [3.06, 1.43],
    ],
    inset: 0.06,
    tumble: 0.05,
    e: 0.25,
    stations: 50,
    breaks: [1.56, 3.0],
  },
  roof: { z: [1.68, 2.82], half: 1.3 },
  front: { from: [2.93, 0.66], to: [3.05, 0.05], w: 0.07, part: 'pillarA' },
  rear: { from: [1.72, 0.66], to: [1.55, 0.05], w: 0.5, part: 'pillarC' },
  posts: [],
  windows: [{ part: 'windowFront', to: -big }],
  seam: [-0.8, 0.7],
  sides: {
    l: [
      { part: 'fender', to: 2.95 },
      { part: 'doorFront', to: 1.95 },
      { part: 'cabSide', to: 1.47 },
      { part: 'boxSide', to: -big },
    ],
    r: [
      { part: 'fender', to: 2.95 },
      { part: 'doorFront', to: 1.95 },
      { part: 'cabSide', to: 1.47 },
      { part: 'boxSide', to: -big },
    ],
  },
  tops: [
    { part: 'frontPanel', z: [2.98, big], above: 0.78 },
    { part: 'rearDoors', z: [-big, -3.09], above: 1.2, edge: -3.09 },
    { part: 'boxRoof', z: [-big, 1.47], s: 0.55 },
  ],
  bumpers: { front: { y: 0.78, z: 2.95 }, rear: { y: 1.2, z: -3.02 } },
  sill: undefined,
  lips: [-1.45, -1.1],
  lamps: {
    head: { z: [3.0, 3.145], y: [0.84, 0.98] },
    lens: { z: [3.02, 3.14], y: [0.86, 0.96] },
    tail: { z: [-3.147, -3.06], y: [1.24, 1.4] },
  },
  handles: { zs: [2.1], y: 1.38 },
  mirror: { x: 1.15, y: 1.95, z: 2.95, scale: 1.5 },
  grille: { w: 0.9, h: 0.16, y: 1.05 },
  plates: { front: 0.62, rear: 1.32 },
  chassis: { z: [-2.95, 1.6], y: [0.6, 0.85], x: 0.45 },
  zoomMax: 7,
};

/** Every body's numbers. */
export const BODIES: Record<BodyShape, BodySpec> = { sedan: SEDAN, hatch: HATCH, suv: SUV, mpv: MPV, pickup: PICKUP, van: VAN, bus: BUS, truck: TRUCK };

/** The size of a body (the drawings of its sides keep its proportions). */
export const dimsOf = (shape: BodyShape) => ({ length: BODIES[shape].length, width: BODIES[shape].width, height: BODIES[shape].height });

/* ---------- The body's surfaces ---------- */

/** A smooth line through (z, value) points: Catmull–Rom pieces, or (`steep`) monotone ones — no overshoot at a step. */
export function curve(points: Pts, steep = false): (z: number) => number {
  const p = [...points].sort((a, b) => a[0] - b[0]);
  const n = p.length;
  if (!steep)
    return (z) => {
      if (z <= p[0][0]) return p[0][1];
      if (z >= p[n - 1][0]) return p[n - 1][1];
      let i = 0;
      while (z > p[i + 1][0]) i++;
      const [z0, y0] = p[Math.max(0, i - 1)];
      const [z1, y1] = p[i];
      const [z2, y2] = p[i + 1];
      const [z3, y3] = p[Math.min(n - 1, i + 2)];
      const span = z2 - z1;
      const t = (z - z1) / span;
      const m1 = ((y2 - y0) / (z2 - z0 || 1)) * span;
      const m2 = ((y3 - y1) / (z3 - z1 || 1)) * span;
      const t2 = t * t;
      const t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * y1 + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * y2 + (t3 - t2) * m2;
    };
  // Fritsch–Carlson: the slopes kept so that each piece stays between its two points.
  const d = p.slice(0, -1).map((a, i) => (p[i + 1][1] - a[1]) / (p[i + 1][0] - a[0]));
  const m = p.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const h = a * a + b * b;
    if (h > 9) {
      const k = 3 / Math.sqrt(h);
      m[i] = k * a * d[i];
      m[i + 1] = k * b * d[i];
    }
  }
  return (z) => {
    if (z <= p[0][0]) return p[0][1];
    if (z >= p[n - 1][0]) return p[n - 1][1];
    let i = 0;
    while (z > p[i + 1][0]) i++;
    const h = p[i + 1][0] - p[i][0];
    const t = (z - p[i][0]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}

/** A surface: the point (x, y) of its cross-section at `z`, at the angle `s` round it. */
export type Surface = (z: number, s: number) => [number, number];

export interface BodyMath {
  spec: BodySpec;
  /** Where the body's skin ends at the nose (and, minus, the tail). */
  zEnd: number;
  waist: (z: number) => number;
  roofLine: (z: number) => number;
  underside: (z: number) => number;
  halfWidth: (z: number) => number;
  heights: (z: number) => { yb: number; yt: number; yc: number; hh: number };
  skin: Surface;
  glassAt: (lift: number) => Surface;
  glass: Surface;
  /** The angle round the skin at height `y` on the car's left side at `z` (its right side: π − that). */
  sAtHeight: (z: number, y: number) => number;
  /** The angle round the skin of a point on it (−π/2 … 3π/2; underneath where it wraps). */
  sOfSkin: (p: P3) => number;
  /** The angle round the glass of a point on it (0 … π). */
  sOfGlass: (p: P3) => number;
  /** Whether a point is inside the body or its glass (a ray from outside finds a kept point by it). */
  inside: (p: P3) => 'skin' | 'glass' | undefined;
}

export interface P3 {
  x: number;
  y: number;
  z: number;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const made = new Map<BodyShape, BodyMath>();

/** The surfaces of a body (made once for each). */
export function bodyMath(shape: BodyShape): BodyMath {
  const known = made.get(shape);
  if (known) return known;
  const spec = BODIES[shape];
  const L = spec.length;
  const W = spec.width;
  const waist = curve(spec.waist, spec.steep);
  const roofLine = curve(spec.glass.roof, spec.steep);
  const floor = typeof spec.floor === 'number' ? () => spec.floor as number : curve(spec.floor, true);
  const widthAt = spec.widthAt ? curve(spec.widthAt, true) : () => 1;
  const ends = spec.ends;
  const halfWidth = (z: number) => (W / 2) * widthAt(z) * Math.pow(1 - Math.pow(Math.min(1, Math.abs((2 * z) / L)), ends), 1 / ends);
  const { r, zs, arch } = spec.wheel;
  const arches = spec.wheel.arches ?? [true, true];
  const [liftFrom, liftOver, liftBy] = spec.lift;
  const underside = (z: number) => {
    const end = Math.max(0, (Math.abs(z) - liftFrom) / liftOver);
    let y = floor(z) + liftBy * end * end;
    zs.forEach((zw, i) => {
      const d = z - zw;
      if (arches[i] && Math.abs(d) < arch) y = Math.max(y, r + Math.sqrt(arch * arch - d * d) * 0.95);
    });
    return y;
  };
  const heights = (z: number) => {
    const yb = underside(z);
    const yt = Math.max(yb + 0.06, waist(z));
    return { yb, yt, yc: (yb + yt) / 2, hh: (yt - yb) / 2 };
  };
  const E = spec.e;
  // The cross-section's sizes at a few z's just asked for (a patch asks the same z for each of its rows).
  const sizes: { z: number; hw: number; yc: number; hh: number }[] = [];
  const sizeAt = (z: number) => {
    for (const k of sizes) if (k.z === z) return k;
    const { yc, hh } = heights(z);
    const k = { z, hw: Math.max(0.04, halfWidth(z)), yc, hh };
    sizes.unshift(k);
    if (sizes.length > 6) sizes.pop();
    return k;
  };
  const skin: Surface = (z, s) => {
    const { hw, yc, hh } = sizeAt(z);
    const c = Math.cos(s);
    const sn = Math.sin(s);
    const shoulder = 1 - spec.shoulder * Math.pow(Math.max(0, sn), E);
    return [hw * shoulder * Math.sign(c) * Math.pow(Math.abs(c), E), yc + hh * Math.sign(sn) * Math.pow(Math.abs(sn), E)];
  };
  const G = spec.glass;
  const glassFrame = (z: number) => {
    const hwb = Math.max(0.05, halfWidth(z) - G.inset);
    const hwt = Math.max(0.04, hwb - G.tumble);
    const yb = waist(z) - 0.03;
    return { hwb, hwt, yb, h: Math.max(0.01, roofLine(z) - yb) };
  };
  const glassAt = (lift: number): Surface => (z, s) => {
    const { hwb, hwt, yb, h } = glassFrame(z);
    const c = Math.cos(s);
    const up = Math.pow(Math.max(0, Math.sin(s)), G.e);
    const hws = (hwb + (hwt - hwb) * up) * (1 + lift / 2);
    return [hws * Math.sign(c) * Math.pow(Math.abs(c), G.e), yb + h * up + lift];
  };
  const glass = glassAt(0);
  const sAtHeight = (z: number, y: number) => {
    const { yc, hh } = heights(z);
    const t = clamp((y - yc) / hh, -1, 1);
    return Math.asin(Math.sign(t) * Math.pow(Math.abs(t), 1 / E));
  };
  const zEnd = (L / 2) * 0.997;
  const sOfSkin = (p: P3) => {
    const z = clamp(p.z, -zEnd, zEnd);
    const { yc, hh, hw } = sizeAt(z);
    const t = clamp((p.y - yc) / hh, -1, 1);
    const sn = Math.sign(t) * Math.pow(Math.abs(t), 1 / E);
    const sh = 1 - spec.shoulder * Math.pow(Math.max(0, sn), E);
    const u = clamp(p.x / (hw * sh), -1, 1);
    const c = Math.sign(u) * Math.pow(Math.abs(u), 1 / E);
    let s = Math.atan2(sn, c);
    if (s < -Math.PI / 2) s += Math.PI * 2;
    return s;
  };
  const sOfGlass = (p: P3) => {
    const { hwb, hwt, yb, h } = glassFrame(clamp(p.z, G.z[0], G.z[1]));
    const up = clamp((p.y - yb) / h, 0, 1);
    const sn = Math.pow(up, 1 / G.e);
    const hws = hwb + (hwt - hwb) * up;
    const u = clamp(p.x / hws, -1, 1);
    const c = Math.sign(u) * Math.pow(Math.abs(u), 1 / G.e);
    return Math.atan2(sn, c);
  };
  const inside = (p: P3): 'skin' | 'glass' | undefined => {
    if (Math.abs(p.z) <= zEnd) {
      const { yc, hh, hw } = sizeAt(p.z);
      const t = Math.abs(p.y - yc) / hh;
      if (t <= 1) {
        const sn = Math.pow(t, 1 / E);
        const sh = 1 - spec.shoulder * Math.pow(p.y > yc ? sn : 0, E);
        const c = Math.pow(Math.abs(p.x) / (hw * sh), 1 / E);
        if (sn * sn + c * c <= 1) return 'skin';
      }
    }
    if (p.z >= G.z[0] && p.z <= G.z[1]) {
      const { hwb, hwt, yb, h } = glassFrame(p.z);
      const up = (p.y - yb) / h;
      if (up >= 0 && up <= 1) {
        const hws = hwb + (hwt - hwb) * up;
        const sn = Math.pow(up, 1 / G.e);
        const c = Math.pow(Math.abs(p.x) / hws, 1 / G.e);
        if (sn * sn + c * c <= 1) return 'glass';
      }
    }
    return undefined;
  };
  const m: BodyMath = { spec, zEnd, waist, roofLine, underside, halfWidth, heights, skin, glassAt, glass, sAtHeight, sOfSkin, sOfGlass, inside };
  made.set(shape, m);
  return m;
}

/* ---------- The panels: regions of the surfaces ---------- */

/**
 * A panel's region: on the skin or the glass, from z0 to z1, a height y0–y1 and/or an angle round it from
 * a0 + a1·z to b0 + b1·z (the car's left side's angles: its right side is mirrored, s → π − s), on one side or both.
 */
export interface Region {
  key: PartKey;
  on: 'skin' | 'glass';
  side: 1 | -1 | 0;
  z: [number, number];
  y?: [number, number];
  s?: [number, number, number, number];
}

const regionsMade = new Map<BodyShape, Region[]>();

/** A body's panels in the order a point is matched against them (the first that holds it is its part). */
export function regionsOf(shape: BodyShape): Region[] {
  const known = regionsMade.get(shape);
  if (known) return known;
  const spec = BODIES[shape];
  const out: Region[] = [];
  const both = (r: Omit<Region, 'side'>) => out.push({ ...r, side: 0 });
  const each = (part: SidePart, r: Omit<Region, 'side' | 'key'>, sides: (1 | -1)[] = [1, -1]) => {
    for (const side of sides) out.push({ ...r, key: `${part}.${side > 0 ? 'l' : 'r'}`, side });
  };
  const { head, tail } = spec.lamps;
  each('headlight', { on: 'skin', z: head.z, y: head.y });
  each('taillight', { on: 'skin', z: tail.z, y: tail.y });
  const { front, rear } = spec.bumpers;
  both({ key: 'bumperFront', on: 'skin', z: [front.z, big], y: [-big, front.y] });
  both({ key: 'bumperRear', on: 'skin', z: [-big, rear.z], y: [-big, rear.y] });
  for (const t of spec.tops)
    both({ key: t.part, on: 'skin', z: t.z, ...(t.above !== undefined ? { y: [t.above, big] as [number, number] } : {}), ...(t.s !== undefined ? { s: [t.s, 0, Math.PI - t.s, 0] as [number, number, number, number] } : {}) });
  if (spec.sill) each('sill', { on: 'skin', z: spec.sill.z, s: [spec.sill.s[0], 0, spec.sill.s[1], 0] });
  for (const [side, segs] of [
    [1, spec.sides.l],
    [-1, spec.sides.r],
  ] as const) {
    let from = big;
    for (const g of segs) {
      each(g.part, { on: 'skin', z: [g.to, from] }, [side]);
      from = g.to;
    }
  }
  // The glass: the windscreen and the rear window between their pillars, then the side windows.
  // (Under the roof in the car's colour: the roof.)
  const lineOf = (d: Diag): [number, number, number, number] => {
    const k = (d.to[1] - d.from[1]) / (d.to[0] - d.from[0]);
    const a0 = d.from[1] - d.from[0] * k;
    return [a0, k, Math.PI - a0, -k];
  };
  const half = spec.roof.half;
  both({ key: 'roof', on: 'glass', z: spec.roof.z, s: [Math.PI / 2 - half, 0, Math.PI / 2 + half, 0] });
  both({ key: 'windscreen', on: 'glass', z: [spec.front.from[0], big], s: lineOf(spec.front) });
  both({ key: 'rearWindow', on: 'glass', z: [-big, spec.rear.from[0]], s: lineOf(spec.rear) });
  let from = big;
  for (const g of spec.windows) {
    each(g.part, { on: 'glass', z: [g.to, from] });
    from = g.to;
  }
  regionsMade.set(shape, out);
  return out;
}

/** The angle of a point as its car's left side has it (its right side mirrored), −π/2 … 3π/2. */
export function leftAngle(s: number, x: number): number {
  if (x >= 0) return s;
  let m = Math.PI - s;
  if (m < -Math.PI / 2) m += Math.PI * 2;
  if (m >= (Math.PI * 3) / 2) m -= Math.PI * 2;
  return m;
}

/** Whether a region holds a point (`s` — its angle round its surface, as the car's left side has it). */
export function regionHolds(r: Region, on: 'skin' | 'glass', p: P3, s: number): boolean {
  if (r.on !== on) return false;
  if (r.side && Math.sign(p.x || 1) !== r.side) return false;
  if (p.z < r.z[0] || p.z > r.z[1]) return false;
  if (r.y && (p.y < r.y[0] || p.y > r.y[1])) return false;
  if (r.s) {
    const lo = r.s[0] + r.s[1] * p.z;
    const hi = r.s[2] + r.s[3] * p.z;
    if (s < lo || s > hi) return false;
  }
  return true;
}

/** The part a point on the body's skin or glass belongs to. */
export function partOnSurface(shape: BodyShape, on: 'skin' | 'glass', p: P3): PartKey {
  const m = bodyMath(shape);
  const s = leftAngle(on === 'skin' ? m.sOfSkin(p) : m.sOfGlass(p), p.x);
  for (const r of regionsOf(shape)) if (regionHolds(r, on, p, s)) return r.key;
  return on === 'glass' ? 'windscreen' : 'body';
}

/** Which pillar a point on a pillar is (by where it is along the car). */
export function pillarAt(shape: BodyShape, p: P3): PartKey {
  const spec = BODIES[shape];
  const side = p.x >= 0 ? 'l' : 'r';
  const near = [
    { part: spec.front.part, z: (spec.front.from[0] + spec.front.to[0]) / 2 },
    { part: spec.rear.part, z: (spec.rear.from[0] + spec.rear.to[0]) / 2 },
    ...spec.posts.map((q) => ({ part: q.part, z: (q.z[0] + q.z[1]) / 2 })),
  ].sort((a, b) => Math.abs(a.z - p.z) - Math.abs(b.z - p.z))[0];
  return `${near.part}.${side}`;
}

/** Where the wheels are: their middles (x — on the car's left; the right is mirrored), and which part each is. */
export function wheelsOf(shape: BodyShape): { part: 'wheelFront' | 'wheelRear'; z: number; x: number[] }[] {
  const { wheel, width } = BODIES[shape];
  const x = width / 2 - wheel.inset;
  return [
    { part: 'wheelFront', z: wheel.zs[0], x: [x] },
    { part: 'wheelRear', z: wheel.zs[1], x: wheel.dual ? [x, x - wheel.w * 2 - 0.04] : [x] },
  ];
}

/** The mirror's housing: its middle (on the car's left) and its half sizes. */
export function mirrorOf(shape: BodyShape): { at: P3; size: P3 } {
  const { mirror } = BODIES[shape];
  const k = mirror.scale ?? 1;
  return { at: { x: mirror.x, y: mirror.y, z: mirror.z }, size: { x: 0.055 * k, y: 0.06 * k, z: 0.1 * k } };
}

/** The part at a point found off the surfaces (a wheel, a mirror), or on them. */
export function partAtPoint(shape: BodyShape, p: P3): PartKey | undefined {
  const spec = BODIES[shape];
  for (const w of wheelsOf(shape))
    for (const wx of w.x)
      if (Math.abs(Math.abs(p.x) - wx) <= spec.wheel.w * 1.15 && Math.hypot(p.y - spec.wheel.r, p.z - w.z) <= spec.wheel.r) return `${w.part}.${p.x >= 0 ? 'l' : 'r'}`;
  const mr = mirrorOf(shape);
  const dx = (Math.abs(p.x) - mr.at.x) / (mr.size.x * 1.25);
  const dy = (p.y - mr.at.y) / (mr.size.y * 1.25);
  const dz = (p.z - mr.at.z) / (mr.size.z * 1.25);
  if (dx * dx + dy * dy + dz * dz <= 1) return `mirror.${p.x >= 0 ? 'l' : 'r'}`;
  const on = bodyMath(shape).inside(p);
  return on && partOnSurface(shape, on, p);
}

/* ---------- The kept points: on which side's drawing, where — and the car's parts ---------- */

/** The size the drawings of the sides are proportioned to. */
export interface Dims {
  length: number;
  width: number;
  height: number;
}

/**
 * A mark kept on a side's drawing → the ray that finds it on the 3D car: from outside that side, straight at it. The
 * drawings: from above, the front up (200 × 400; the body 120 wide, 360 long from 20); from the sides, the front towards
 * the car's nose (400 × 200; the body from 20 to 385, the ground at 166, the roof at 38; the right side the left one
 * mirrored about 202.5); from the front and the back as one stands there (300 × 220; the body 220 wide about 150, the
 * ground at 198, the roof at 40).
 */
export function rayOf(view: DamageMark['view'], x: number, y: number, d: Dims): { from: P3; dir: P3 } {
  const { length: L, width: W, height: H } = d;
  const far = Math.max(6, L);
  const sideY = ((166 - y * 200) / 128) * H;
  const endY = ((198 - y * 220) / 158) * H;
  const zAlong = (u: number) => L / 2 - ((u - 20) / 365) * L;
  switch (view) {
    case 'top':
      return { from: { x: W / 2 - ((x * 200 - 40) / 120) * W, y: far, z: L / 2 - ((y * 400 - 20) / 360) * L }, dir: { x: 0, y: -1, z: 0 } };
    case 'left':
      return { from: { x: far, y: sideY, z: zAlong(x * 400) }, dir: { x: -1, y: 0, z: 0 } };
    case 'right':
      return { from: { x: -far, y: sideY, z: zAlong(405 - x * 400) }, dir: { x: 1, y: 0, z: 0 } };
    case 'front':
      return { from: { x: ((x * 300 - 150) / 110) * (W / 2), y: endY, z: far }, dir: { x: 0, y: 0, z: -1 } };
    case 'rear':
      return { from: { x: ((150 - x * 300) / 110) * (W / 2), y: endY, z: -far }, dir: { x: 0, y: 0, z: 1 } };
  }
}

/**
 * Where a kept mark is on the car, without drawing it: its ray from outside its side, walked in until it meets a wheel, a
 * mirror, the body or its glass (a mark just off the outline — the drawings are drawings — drawn in a little, as on the
 * 3D car).
 */
export function pointOfMark(shape: BodyShape, m: Pick<DamageMark, 'view' | 'x' | 'y'>): P3 | undefined {
  const d = dimsOf(shape);
  for (let k = 0; k <= 6; k++) {
    const f = k * 0.12;
    const { from, dir } = rayOf(m.view, m.x + (0.5 - m.x) * f, m.y + (0.5 - m.y) * f, d);
    const reach = Math.max(6, d.length) * 2;
    for (let t = 0; t < reach; t += 0.008) {
      const p = { x: from.x + dir.x * t, y: from.y + dir.y * t, z: from.z + dir.z * t };
      if (partAtPoint(shape, p)) return p;
    }
  }
  return undefined;
}

/** The parts found for kept points (the walk in along a ray is not done again at each drawing of the list). */
const found = new Map<string, PartKey>();

/** The part a damage point is on: as it was put (or chosen), else where its place on its side's drawing falls on this body. */
export function partOfMark(shape: BodyShape, m: Pick<DamageMark, 'view' | 'x' | 'y' | 'part'>): PartKey {
  if (m.part) return m.part;
  const key = `${shape}:${m.view}:${m.x}:${m.y}`;
  const known = found.get(key);
  if (known) return known;
  const p = pointOfMark(shape, m);
  const part = (p && partAtPoint(shape, p)) ?? 'body';
  if (found.size > 500) found.clear();
  found.set(key, part);
  return part;
}

/** The parts of a body, as the job card offers them to choose from (front to back, left side before right). */
export function partsOf(shape: BodyShape): PartKey[] {
  const keys = new Set<PartKey>();
  const spec = BODIES[shape];
  const add = (k: PartKey) => keys.add(k);
  const pair = (p: SidePart) => (add(`${p}.l`), add(`${p}.r`));
  add('bumperFront');
  if (spec.grille) add('grille');
  for (const t of spec.tops) if (t.z[0] > 0) add(t.part);
  pair('headlight');
  add('windscreen');
  add('roof');
  pair('mirror');
  for (const side of ['l', 'r'] as const) {
    for (const g of spec.sides[side]) add(`${g.part}.${side}`);
    for (const g of spec.windows) add(`${g.part}.${side}`);
    if (spec.sill) add(`sill.${side}`);
    add(`wheelFront.${side}`);
    add(`wheelRear.${side}`);
  }
  for (const t of spec.tops) if (t.z[0] <= 0) add(t.part);
  add('rearWindow');
  pair('taillight');
  add('bumperRear');
  return [...keys];
}

/** The points of a card in the order they were put (numbered so: a new one never takes another's number). */
export function orderMarks<M extends Pick<DamageMark, 'at'>>(marks: M[]): M[] {
  return [...marks].sort((a, b) => (a.at ?? '').localeCompare(b.at ?? ''));
}

/**
 * Where the car is damaged (v1.33, the owner: «из Job card одной кнопкой скопировать текст мест, где дефект — только мест и всё»):
 * the parts its points are on, each once, in the order the points were put — no numbers, no kinds of damage.
 */
export function damagedParts(shape: BodyShape, marks: Pick<DamageMark, 'view' | 'x' | 'y' | 'part' | 'at'>[]): PartKey[] {
  return [...new Set(orderMarks(marks).map((m) => partOfMark(shape, m)))];
}
