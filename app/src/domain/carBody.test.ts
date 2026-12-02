import { describe, expect, it } from 'vitest';
import { en } from '../i18n/en';
import { ru } from '../i18n/ru';
import { BODIES, BODY_SHAPES, bodyMath, bodyShapeOf, damagedParts, orderMarks, partAtPoint, partLabelKey, partOfMark, partOnSurface, partsOf, regionsOf, wheelsOf, mirrorOf, type BodyShape } from './carBody';
import { toDrawing } from './damage3d';
import { vehicleTypeOf } from './vehicleType';

const label = (dict: unknown, key: string) => key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), dict);

/** A point on a body's skin at (z, s), and on its glass. */
const onSkin = (shape: BodyShape, z: number, s: number) => {
  const [x, y] = bodyMath(shape).skin(z, s);
  return { x, y, z };
};
const onGlass = (shape: BodyShape, z: number, s: number) => {
  const [x, y] = bodyMath(shape).glass(z, s);
  return { x, y, z };
};

describe('the job card draws the car its body is (v1.31)', () => {
  it('takes the car’s type, else what its make and model say, else a sedan', () => {
    expect(bodyShapeOf({ type: 'van', make: 'Toyota', model: 'Camry' })).toBe('van');
    expect(bodyShapeOf({ make: 'Toyota', model: 'Land Cruiser Prado' })).toBe('suv');
    expect(bodyShapeOf({ make: 'Toyota', model: 'Hilux' })).toBe('pickup');
    expect(bodyShapeOf({ make: 'Toyota', model: 'Hiace' })).toBe('van');
    expect(bodyShapeOf({ make: 'Toyota', model: 'Coaster' })).toBe('bus');
    expect(bodyShapeOf({ make: 'Mitsubishi', model: 'Canter' })).toBe('truck');
    expect(bodyShapeOf({ make: 'Toyota', model: 'Innova' })).toBe('mpv');
    expect(bodyShapeOf({ make: 'Kia', model: 'Picanto' })).toBe('hatch');
    expect(bodyShapeOf({ make: 'Nissan', model: 'Sunny' })).toBe('sedan');
    expect(bodyShapeOf({ make: 'Lexus', model: 'LX 600' })).toBe('suv');
    expect(bodyShapeOf({ make: 'Hyundai', model: 'Santa Fe' })).toBe('suv');
    expect(bodyShapeOf({ make: 'Somebody', model: 'Something' })).toBe('sedan');
    expect(bodyShapeOf(undefined)).toBe('sedan');
    // The words of a fleet's report: «Patrol Pickup» is a pickup, not an SUV.
    expect(vehicleTypeOf('Nissan', 'Patrol Pickup')).toBe('pickup');
  });

  it('keeps the sedan of v0.19–v1.26 as it was (its kept points stay where they were)', () => {
    const m = bodyMath('sedan');
    expect(m.waist(0)).toBeCloseTo(0.965, 6);
    expect(m.waist(-1.6)).toBeCloseTo(1.0, 6);
    expect(m.roofLine(0)).toBeCloseTo(1.45, 6);
    expect(m.underside(0)).toBeCloseTo(0.24, 6);
    // Over the front wheel: the arch.
    expect(m.underside(1.37)).toBeCloseTo(0.335 + 0.43 * 0.95, 6);
    expect(m.halfWidth(0)).toBeCloseTo(0.91, 6);
  });
});

describe('a point on the car is named by its part', () => {
  for (const shape of BODY_SHAPES) {
    const spec = BODIES[shape];
    it(`${shape}: the panels of its sides, the front and the back, the glass, the wheels, the mirrors`, () => {
      const m = bodyMath(shape);
      // Each side panel, in the middle of its length, halfway up, on the left (s 0) and the right (s π).
      const segs = spec.sides.l;
      segs.forEach((g, i) => {
        const from = i ? segs[i - 1].to : m.zEnd;
        const to = Math.max(g.to, -m.zEnd);
        const z = (from + to) / 2;
        const p = onSkin(shape, z, 0.15);
        const part = partOnSurface(shape, 'skin', p);
        // A lamp or a bumper may lie over the end of a panel at the very nose or tail; in the middle it is the panel.
        if (!/headlight|taillight|bumper|tailgate|tailboard|rearDoors|rearPanel|frontPanel/.test(part)) expect(part).toBe(`${g.part}.l`);
      });
      const r = spec.sides.r;
      const doorZ = (r[0].to + r[1].to) / 2;
      expect(partOnSurface(shape, 'skin', onSkin(shape, doorZ, Math.PI - 0.15))).toBe(`${r[1].part}.r`);
      // Low at the nose and the tail: the bumpers.
      const zf = m.zEnd - 0.02;
      expect(partOnSurface(shape, 'skin', onSkin(shape, zf, m.sAtHeight(zf, spec.bumpers.front.y - 0.08)))).toBe('bumperFront');
      expect(partOnSurface(shape, 'skin', onSkin(shape, -zf, m.sAtHeight(-zf, spec.bumpers.rear.y - 0.08)))).toBe('bumperRear');
      // The top at the front: the bonnet (a bus or a truck has its front panel there, its roof above).
      const front = spec.tops.find((t) => t.part === 'bonnet');
      if (front?.lid) expect(partOnSurface(shape, 'skin', onSkin(shape, (front.lid[0] + front.lid[1]) / 2, Math.PI / 2))).toBe('bonnet');
      // The glass: the windscreen in the middle of its slope, the roof over the middle, a side window.
      const ws = (spec.front.from[0] + spec.glass.z[1]) / 2;
      expect(partOnSurface(shape, 'glass', onGlass(shape, ws, Math.PI / 2))).toBe('windscreen');
      const mid = (spec.roof.z[0] + spec.roof.z[1]) / 2;
      expect(partOnSurface(shape, 'glass', onGlass(shape, mid, Math.PI / 2))).toBe('roof');
      const firstEnd = Math.max(spec.windows[0].to, spec.rear.from[0]);
      expect(partOnSurface(shape, 'glass', onGlass(shape, (firstEnd + spec.front.to[0]) / 2 - 0.05, 0.15))).toBe(`${spec.windows[0].part}.l`);
      // The wheels by their middles, the mirrors by theirs.
      for (const w of wheelsOf(shape)) {
        expect(partAtPoint(shape, { x: w.x[0], y: spec.wheel.r, z: w.z })).toBe(`${w.part}.l`);
        expect(partAtPoint(shape, { x: -w.x[0], y: spec.wheel.r, z: w.z })).toBe(`${w.part}.r`);
      }
      const mr = mirrorOf(shape).at;
      expect(partAtPoint(shape, mr)).toBe('mirror.l');
      expect(partAtPoint(shape, { ...mr, x: -mr.x })).toBe('mirror.r');
    });
  }

  it('a point kept before (no part on it) is found by its place on its side’s drawing', () => {
    for (const shape of BODY_SHAPES) {
      const spec = BODIES[shape];
      const m = bodyMath(shape);
      const d = { length: spec.length, width: spec.width, height: spec.height };
      const z = (spec.sides.l[0].to + spec.sides.l[1].to) / 2;
      const y = (m.underside(z) + m.waist(z)) / 2;
      const door = { view: 'left' as const, ...toDrawing('left', { x: 1, y, z }, d) };
      expect(partOfMark(shape, door)).toBe(`${spec.sides.l[1].part}.l`);
      const right = { view: 'right' as const, ...toDrawing('right', { x: -1, y, z }, d) };
      expect(partOfMark(shape, right)).toBe(`${spec.sides.r[1].part}.r`);
      // As it was put (or chosen by hand): kept.
      expect(partOfMark(shape, { ...door, part: 'roof' })).toBe('roof');
    }
    // The sedan's bonnet from above, the rear bumper from behind.
    const top = toDrawing('top', { x: 0.1, y: 2, z: 1.6 });
    expect(partOfMark('sedan', { view: 'top', ...top })).toBe('bonnet');
    const back = toDrawing('rear', { x: 0.3, y: 0.45, z: -3 });
    expect(partOfMark('sedan', { view: 'rear', ...back })).toBe('bumperRear');
  });

  it('every part has its name in both languages', () => {
    for (const shape of BODY_SHAPES) {
      const keys = new Set([...partsOf(shape), ...regionsOf(shape).map((r) => r.key), 'body']);
      for (const k of keys) {
        expect(typeof label(ru, partLabelKey(k)), `ru ${k}`).toBe('string');
        expect(typeof label(en, partLabelKey(k)), `en ${k}`).toBe('string');
      }
    }
  });

  it('numbers the points in the order they were put (one kept before — first)', () => {
    const marks = [{ id: 'b', at: '2026-12-02T10:05:00Z' }, { id: 'old' }, { id: 'a', at: '2026-12-02T10:01:00Z' }];
    expect(orderMarks(marks).map((m) => m.id)).toEqual(['old', 'a', 'b']);
  });

  it('v1.33: the places to copy — each part once, in the points’ order', () => {
    const at = (min: number) => `2026-12-02T10:0${min}:00Z`;
    const marks = [
      { view: 'top' as const, x: 0, y: 0, part: 'doorFront.l', at: at(3) },
      { view: 'top' as const, x: 0, y: 0, part: 'bonnet', at: at(1) },
      { view: 'top' as const, x: 0, y: 0, part: 'bonnet', at: at(2) },
      { view: 'top' as const, x: 0, y: 0, part: 'bumperRear', at: at(4) },
    ];
    expect(damagedParts('sedan', marks)).toEqual(['bonnet', 'doorFront.l', 'bumperRear']);
    expect(damagedParts('sedan', [])).toEqual([]);
  });
});
