import { db } from '../db/db';
import { PAINTS, paintOf, photoPaint, type PaintKey } from '../domain/carColor';
import { carCheckOf, photoCar, photoFill, photoProven, sameMake, type AiCarPhoto, type PhotoCar, type VinSaid } from '../domain/carPhoto';
import { nowIso } from '../domain/dates';
import type { Vehicle } from '../domain/types';
import { aiOn, aiReadVinLater, askAi, notifyAi } from './ai';
import { coverOf } from './cover';
import { cardBlob, mediaBlob } from './media';
import { claimOnce } from './claim';
import { shrinkPhoto } from './photoSize';

/*
 * The car's make and model off its photo, then the VIN (v0.89, domain/carPhoto.ts for the rules). Tokens kept few (the
 * owner: «расход токенов минимальный»): asked only for a car the garage does not know and whose make or model is empty,
 * a small picture (512 px, looked at in low resolution on the server), the same photo once on this device and once ever
 * on the server.
 */

/** The long side of the picture sent: the badges and the shape of the car still there, a few dozen kilobytes. */
const SIDE = 512;
/** The work the app shows the AI busy with while it looks (`useAiWorking`). */
export const CAR_PHOTO_WORK = 'carPhoto';

const asked = new WeakMap<Blob, Promise<AiCarPhoto | undefined>>();

/** What the AI sees on this photo — the car, and (v1.38) its colour — asked once per photo (nothing: no server, no key). */
function askCarPhoto(file: Blob): Promise<AiCarPhoto | undefined> {
  if (!aiOn() || !file.type.startsWith('image/')) return Promise.resolve(undefined);
  let p = asked.get(file);
  if (!p) {
    p = (async () => {
      try {
        const small = (await shrinkPhoto(file, SIDE).catch(() => undefined)) ?? file;
        const bytes = new Uint8Array(await small.arrayBuffer());
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        const image = { type: small.type || 'image/jpeg', data: btoa(bin) };
        return await askAi<AiCarPhoto>('car', { image }, CAR_PHOTO_WORK, 45_000);
      } catch {
        return undefined;
      }
    })();
    asked.set(file, p);
  }
  return p;
}

/** The make and model the AI sees on this photo (asked once per photo; nothing — no server, no key, not sure). */
export async function guessCar(file: Blob): Promise<PhotoCar | undefined> {
  return photoCar(await askCarPhoto(file));
}

/** The paint the AI sees on this photo (v1.38; the same question as the make and model — never a second one). */
export async function guessColor(file: Blob): Promise<PaintKey | undefined> {
  return photoPaint(await askCarPhoto(file));
}

/**
 * The car's colour off its photo (v1.38, the owner: «в зависимости от цвета автомобиля цвет 3D-модельки должен быть таким же;
 * дай ИИ для определения цвета»): only into an empty colour, with «Отменить»; each photo asked once (`colorAi.photo`).
 */
export async function colorFromPhoto(vehicleId: string, file: Blob, photoId?: string, { quiet = false }: { quiet?: boolean } = {}): Promise<void> {
  const v = await db.vehicles.get(vehicleId);
  if (!v || v.color?.trim() || (photoId && v.colorAi?.photo === photoId)) return;
  const key = await guessColor(file);
  const now = await db.vehicles.get(vehicleId);
  if (!now) return;
  const color = key ? PAINTS[key].en : undefined;
  if (now.color?.trim() || !color) {
    await db.vehicles.update(vehicleId, { colorAi: { ...(photoId ? { photo: photoId } : {}), at: nowIso() } });
    return;
  }
  await db.vehicles.update(vehicleId, { color, colorAi: { ...(photoId ? { photo: photoId } : {}), color, at: nowIso() } });
  if (quiet) return;
  notifyAi({
    kind: 'car',
    vehicleId,
    filled: { color },
    from: 'photo',
    undo: async () => {
      const cur = await db.vehicles.get(vehicleId);
      if (cur && cur.color === color) await db.vehicles.update(vehicleId, { color: undefined });
    },
  });
}

/** The job card opened on a car whose colour is not known: its main photo asked (once a photo), not waited for. */
export function colorFromCoverLater(vehicleId: string) {
  void (async () => {
    const v = await db.vehicles.get(vehicleId);
    if (!v || v.color?.trim() || !aiOn()) return;
    const cover = await coverOf(vehicleId);
    if (!cover || v.colorAi?.photo === cover) return;
    const file = await mediaBlob(cover).catch(() => undefined);
    if (file) await colorFromPhoto(vehicleId, file, cover);
  })();
}

const SWEPT = 'mygarage.colorSweep';
/** Cars a device asks the colour of in a day (each ~500 tokens: a 512 px copy, the light model). */
export const COLORS_A_DAY = 8;

/**
 * v1.55 (the owner: «доработай распознавание цветов автомобилей, автовставка цвета»; «смотри, чтобы не слишком часто запросы кидал
 * в API ИИ мастерской, чтобы резкого скачка расхода токенов не было»): the cars whose colour is not known and whose main photo the
 * AI never saw — a photo set before v1.38 was never asked (05/12: 77 cars with a photo, 39 colours) — a few a day, each photo once
 * and on one device (`claimOnce`), into the empty colour only, with no card (nothing just done is answered; the job card's colour
 * capsule shows it as the AI's). Measured on 20 cars whose colour a person wrote: 15 the same, 4 the same family («maroon» for a
 * dark «red»), 1 wrong. A day with nothing to ask is not looked at again.
 */
export async function sweepColors(max = COLORS_A_DAY, now = Date.now()): Promise<number> {
  if (!aiOn() || typeof localStorage === 'undefined') return 0;
  const day = new Date(now + 4 * 3600_000).toISOString().slice(0, 10);
  let was: { day?: string; n?: number; idle?: boolean } = {};
  try {
    was = JSON.parse(localStorage.getItem(SWEPT) ?? '{}');
  } catch {
    // none kept
  }
  const done = was.day === day ? (was.n ?? 0) : 0;
  if (done >= max || (was.day === day && was.idle)) return 0;
  let n = 0;
  let left = false;
  for (const v of await db.vehicles.filter((x) => !x.archivedAt && !x.color?.trim()).toArray()) {
    const cover = await coverOf(v.id);
    if (!cover || v.colorAi?.photo === cover) continue;
    if (done + n >= max) {
      left = true;
      break;
    }
    if (!(await claimOnce(`color:${cover}`))) continue;
    const file = (await cardBlob(cover).catch(() => undefined)) ?? (await mediaBlob(cover).catch(() => undefined));
    if (!file) continue;
    await colorFromPhoto(v.id, file, cover, { quiet: true });
    n++;
  }
  localStorage.setItem(SWEPT, JSON.stringify({ day, n: done + n, ...(left ? {} : { idle: true }) }));
  return n;
}

/** The colour as the job card draws it: the card's words as a paint (none — the app's grey). */
export const carPaint = (v: { color?: string } | undefined): PaintKey | undefined => paintOf(v?.color);

/**
 * The colour chosen by hand in the job card (a paint of the palette — its English name, as the AI writes it), with
 * «Отменить» from the screen: it gets back the colour as it was (the words it had, or none). Returns that.
 */
export async function setCarColor(vehicleId: string, to: PaintKey | { was: string | undefined }): Promise<string | undefined> {
  const v = await db.vehicles.get(vehicleId);
  if (!v) return undefined;
  const color = typeof to === 'string' ? PAINTS[to].en : to.was?.trim() || undefined;
  await db.vehicles.update(vehicleId, { color });
  return v.color;
}

/** This photo was asked about already (the «Новый заказ» form asked it): its answer is used, not asked again. */
export const guessedFor = (file: Blob): boolean => asked.has(file);

/**
 * The car's main photo set (a new job's, or on the job): its make and model asked of it — only when the card lacks one
 * of them and no photo said them before; or, when «Новый заказ» asked this photo already, its answer kept for the VIN.
 * Not waited for.
 */
export function carPhotoLater(vehicleId: string, file: Blob, photoId?: string) {
  void (async () => {
    const v = await db.vehicles.get(vehicleId);
    if (!v) return;
    // Its colour (v1.38): asked with the make and model when they are asked, else alone — only for an empty colour.
    if (!v.color?.trim()) void colorFromPhoto(vehicleId, file, photoId);
    if (v.photoAi) return;
    if (v.make?.trim() && v.model?.trim() && !guessedFor(file)) return;
    const guess = await guessCar(file);
    if (guess) await takePhotoCar(vehicleId, guess);
  })();
}

/** The photo's word into the card (only what is empty, with «Отменить»), kept for the VIN; held against a VIN said already. */
export async function takePhotoCar(vehicleId: string, guess: PhotoCar, { checked = false }: { /** A person chose it over the VIN already («Новый заказ»). */ checked?: boolean } = {}): Promise<void> {
  const v = await db.vehicles.get(vehicleId);
  if (!v || v.photoAi) return;
  const fill = photoFill(v, guess);
  await db.vehicles.update(vehicleId, { ...fill, photoAi: { make: guess.make, model: guess.model, at: nowIso(), ...(checked ? { checked: true as const } : {}) } });
  const keys = Object.keys(fill) as (keyof typeof fill)[];
  if (keys.length)
    notifyAi({
      kind: 'car',
      vehicleId,
      filled: fill,
      from: 'photo',
      undo: async () => {
        const cur = await db.vehicles.get(vehicleId);
        if (!cur) return;
        const back: Partial<Vehicle> = {};
        for (const k of keys) if (cur[k] === fill[k]) back[k] = v[k];
        await db.vehicles.update(vehicleId, back);
      },
    });
  // The VIN came first: read already — its word is there to hold the photo's against; not read yet (typed or scanned in
  // «Новый заказ») — read now, the photo's word to hold against it.
  const vin = v.vin?.toUpperCase();
  if (vin && v.vinAi?.vin === vin) await checkCarByVin(vehicleId, vin, { make: v.vinAi.make, model: v.vinAi.model });
  else if (vin) aiReadVinLater(vehicleId);
}

/** «Новый заказ» found the photo and the VIN apart and nobody chose before «Принять»: the job asks it. */
export async function askCarCheck(vehicleId: string, check: { photo: PhotoCar; vin: VinSaid }): Promise<void> {
  await db.vehicles.update(vehicleId, { carCheck: { photo: check.photo, vin: check.vin, at: nowIso() } });
}

/**
 * What the VIN said, against the photo's word in the card (services/ai.ts `aiReadVin` calls it with the VIN's reading):
 * another car — the person is asked (`carCheck`); the same car, its model too — the photo's word is proven.
 */
export async function checkCarByVin(vehicleId: string, vin: string, said: VinSaid): Promise<void> {
  const v = await db.vehicles.get(vehicleId);
  if (!v) return;
  const check = carCheckOf(v, vin, said);
  if (check) await db.vehicles.update(vehicleId, { carCheck: { photo: check.photo, vin: check.vin, at: nowIso() } });
  else if (photoProven(v, vin, said)) await db.vehicles.update(vehicleId, { photoAi: { ...v.photoAi!, checked: true }, carCheck: undefined });
}

/**
 * The person chose (the job's «Фото или VIN» sheet): that make and model are the card's, the question goes. The photo's
 * own chosen — it counts as proven (a person said so).
 */
export async function settleCarCheck(vehicleId: string, pick: { make?: string; model?: string }): Promise<void> {
  const v = await db.vehicles.get(vehicleId);
  if (!v) return;
  const make = pick.make?.trim() || v.make;
  // Another make and no model said with it: the old model is of the other car — empty, for the person to write.
  const model = pick.model !== undefined ? pick.model.trim() : sameMake(make, v.make) ? v.model : '';
  const photoChosen = !!v.photoAi && sameMake(make, v.photoAi.make) && model.toLowerCase() === v.photoAi.model.toLowerCase();
  await db.vehicles.update(vehicleId, {
    make,
    model,
    carCheck: undefined,
    ...(photoChosen ? { photoAi: { ...v.photoAi!, checked: true as const } } : {}),
    // A person's word now (the garage's next car of the same VIN takes it — domain/vinDecode.ts `stemCar`).
    ...(v.vinAi?.filled.some((k) => k === 'make' || k === 'model') ? { vinAi: { ...v.vinAi, filled: v.vinAi.filled.filter((k) => k !== 'make' && k !== 'model') } } : {}),
  });
}
