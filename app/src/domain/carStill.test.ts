import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BODY_SHAPES } from './carBody';
import { LIGHT_PAINT, marksOnStill, paintStill, placesOnStill, plateOnStill } from './carStill';
import { placeOnPart } from './damage3d';

const ALL = ['vin', 'odo', 'body', 'papers'] as const;

describe('the car on the «Машина» tab (v1.148)', () => {
  it('every body has its picture, and its four places are on it, apart from one another', () => {
    for (const shape of BODY_SHAPES) {
      expect(existsSync(`public/bodies/${shape}.webp`), shape).toBe(true);
      const at = placesOnStill(shape);
      for (const k of ALL) {
        expect(at[k].x > 0.05 && at[k].x < 0.95 && at[k].y > 0.05 && at[k].y < 0.95, `${shape} ${k}`).toBe(true);
        for (const other of ALL) if (other !== k) expect(Math.hypot(at[k].x - at[other].x, at[k].y - at[other].y), `${shape} ${k}/${other}`).toBeGreaterThan(0.07);
      }
      // The windscreen: the VIN on the passenger's side, the wheel on the driver's — the car's left, the picture's right.
      expect(at.vin.x).toBeLessThan(at.odo.x);
      expect(at.odo.x).toBeLessThan(at.papers.x);
    }
  });
  it('the plate is read left to right and hangs down', () => {
    const [a, b, d] = plateOnStill('sedan');
    expect(b.x).toBeGreaterThan(a.x);
    expect(d.y).toBeGreaterThan(a.y);
  });
  it('shows a damage of the side seen, not one behind the car', () => {
    const on = (part: string) => ({ id: part, ...placeOnPart('sedan', part)! });
    const seen = marksOnStill('sedan', [on('bonnet'), on('doorFront.l'), on('doorFront.r'), on('bumperRear'), on('fender.l')]);
    expect(seen.map((s) => s.mark.id)).toEqual(['bonnet', 'doorFront.l', 'fender.l']);
  });
  it('paints only what the paint lights: glass and wheels stay, a red car is red, a black one keeps its highlights', () => {
    const light = () => Uint8ClampedArray.from([200, 200, 200, 255, 30, 40, 50, 255, 9, 9, 9, 0]);
    const dark = Uint8ClampedArray.from([40, 40, 40, 255, 30, 40, 50, 255, 0, 0, 0, 0]);
    const red = light();
    paintStill(red, dark, 'red');
    expect(red[0]).toBeGreaterThan(red[1] + 60);
    expect([...red.slice(4)]).toEqual([30, 40, 50, 255, 9, 9, 9, 0]);
    const black = light();
    paintStill(black, dark, 'black');
    expect(black[0]).toBeGreaterThanOrEqual(40);
    expect(black[0]).toBeLessThan(60);
    const white = light();
    paintStill(white, dark, 'white');
    expect(white[0]).toBeGreaterThan(200);
    expect(LIGHT_PAINT).toBeLessThan(1);
  });
});
