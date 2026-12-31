import { useEffect, useState } from 'react';
import type { BodyShape } from '../domain/carBody';
import type { PaintKey } from '../domain/carColor';
import { paintStill, plateOnStill } from '../domain/carStill';
import { STILLS } from '../domain/carStills.gen';
import type { Plate } from '../domain/types';
import { plateCanvas } from './car3d/plate';

/*
 * The car's picture (v1.148, domain/carStill.ts): its body in its paint with its number — made of a ready picture in public/bodies in a few
 * milliseconds, with no 3D and no network (it is installed with the app). Kept for the session: the tab opened again has it at once.
 */

const kept = new Map<string, Promise<string>>();
const ready = new Map<string, string>();
const keyOf = (shape: BodyShape, paint?: PaintKey, plate?: Plate) => [shape, paint ?? '', plate?.number ? `${plate.emirate}|${plate.code}|${plate.number}` : ''].join('#');

async function draw(shape: BodyShape, paint?: PaintKey, plate?: Plate): Promise<string> {
  const { w, h } = STILLS[shape];
  const img = new Image();
  img.src = `${import.meta.env.BASE_URL}bodies/${shape}.webp`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h * 2;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const light = g.getImageData(0, 0, w, h);
  paintStill(light.data, g.getImageData(0, h, w, h).data, paint);
  c.height = h;
  g.putImageData(light, 0, 0);
  const face = await plateCanvas(plate);
  if (face) {
    const [a, b, d] = plateOnStill(shape).map((p) => [p.x * w, p.y * h]);
    g.setTransform((b[0] - a[0]) / face.width, (b[1] - a[1]) / face.width, (d[0] - a[0]) / face.height, (d[1] - a[1]) / face.height, a[0], a[1]);
    g.imageSmoothingQuality = 'high';
    g.drawImage(face, 0, 0);
  }
  const blob = await new Promise<Blob | null>((res) => c.toBlob(res));
  if (!blob) throw new Error('no picture of the car');
  return URL.createObjectURL(blob);
}

/** The picture's address: `undefined` while it is made, `null` when it cannot be (then the plain drawing stands). */
export function useCarStill(shape: BodyShape, paint?: PaintKey, plate?: Plate): string | null | undefined {
  const key = keyOf(shape, paint, plate);
  const [made, setMade] = useState<{ key: string; url: string | null }>();
  useEffect(() => {
    if (ready.has(key)) return;
    let alive = true;
    const going = kept.get(key) ?? draw(shape, paint, plate);
    kept.set(key, going);
    going.then(
      (url) => {
        ready.set(key, url);
        if (alive) setMade({ key, url });
      },
      (e) => {
        console.warn('car still:', e);
        kept.delete(key);
        if (alive) setMade({ key, url: null });
      },
    );
    return () => {
      alive = false;
    };
  }, [key]);
  return ready.get(key) ?? (made?.key === key ? made.url : undefined);
}

/** For the checks (e2e/v1148.cjs): the picture as the tab has it. */
export const carStillUrl = draw;
