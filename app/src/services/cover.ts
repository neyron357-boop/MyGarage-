import { db, whereAnyOf } from '../db/db';
import type { Media, Order } from '../domain/types';
import { nowIso } from '../domain/dates';
import { photoAt, photoOf, photosByVisit, photoWhose, visitAt, type CarPhoto, type PhotoWhose } from '../domain/visitPhotos';
import { AppError } from './errors';
import { addMedia, deleteMedia, mediaBlob, putBackMedia, takeMedia, turnPhoto, type RemovedMedia } from './media';

/*
 * The car's main photo, on its job and on the board: the one taken for it (media of the vehicle,
 * slot "cover"), else the best walk-around photo of its latest visit — the front three-quarter
 * first, the way a car is pictured. The next visit shows it too, until it has a photo of its own.
 *
 * v1.107 (the owner: «когда клиент снова приезжает и до создания заказа сфотографирую его авто, то фото меняется также на предыдущих
 * заказах»): the photo is of the visit it was taken at (`Media.visit`) — a new one replaces only that visit's, the photos of the
 * visits before stay, each job shows its own (`visitCovers`); the car by itself (a search, a new job) — its latest.
 */

export const COVER_SLOTS = ['front_left', 'front_right', 'front', 'rear_left', 'rear_right', 'left', 'right', 'rear'];
const rank = (slot: string) => COVER_SLOTS.indexOf(slot);

/** The main photos taken for each car, by its visits — the oldest first. (A car with one photo: its jobs are not read.) */
async function photosTaken(ids: string[]): Promise<Map<string, CarPhoto[]>> {
  const by = new Map<string, Media[]>();
  for (const m of await db.media.where('ownerId').anyOf(ids).toArray()) if (m.slot === 'cover' && m.kind === 'photo') by.set(m.ownerId, [...(by.get(m.ownerId) ?? []), m]);
  const many = [...by].filter(([, list]) => list.length > 1).map(([id]) => id);
  const visits = new Map<string, Order[]>();
  if (many.length) for (const o of await whereAnyOf(db.orders, 'vehicleId', many)) visits.set(o.vehicleId, [...(visits.get(o.vehicleId) ?? []), o]);
  return new Map([...by].map(([id, list]) => [id, photosByVisit(list, visits.get(id) ?? [])]));
}

/** Main photos of many cars at once: vehicle id → media id, each car's latest. Cars without photos are left out. */
export async function coverIndex(vehicleIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(vehicleIds)];
  if (!ids.length) return new Map();
  return withActPhotos(ids, new Map([...(await photosTaken(ids))].map(([id, list]) => [id, list[list.length - 1].id])));
}

/** What a visit is found by. */
export type Visit = Pick<Order, 'id' | 'vehicleId' | 'arrivedAt' | 'createdAt'>;

/**
 * The car's photo on each of these jobs (v1.107, the board, the archive): job id → media id. The one taken at that visit; none — the
 * car as it was the time before; the car never photographed until later — the first photo of it there is (it does not change with the
 * next visits' ones).
 */
export async function visitCovers(orders: Visit[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = [...new Set(orders.map((o) => o.vehicleId))];
  if (!ids.length) return out;
  const taken = await photosTaken(ids);
  const acts = await withActPhotos(ids, new Map([...taken].map(([id, list]) => [id, list[list.length - 1].id])));
  for (const o of orders) {
    const id = photoAt(taken.get(o.vehicleId) ?? [], o) ?? acts.get(o.vehicleId);
    if (id) out.set(o.id, id);
  }
  return out;
}

/** The cars still without a photo: the best of their check-in acts, the latest visit's first. */
async function withActPhotos(ids: string[], out: Map<string, string>): Promise<Map<string, string>> {
  const rest = ids.filter((id) => !out.has(id));
  if (!rest.length) return out;
  // A car's photo is its latest visit's that has one: the visits are gone over the latest first, a few dozen at a time,
  // and older ones only for the cars still without (v0.37 — a regular's years of visits and their photos are not all
  // read). Visits made at the same moment are looked at together, as one.
  const orders = (await whereAnyOf(db.orders, 'vehicleId', rest)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const todo = new Set(rest);
  for (let from = 0; from < orders.length && todo.size; ) {
    let to = Math.min(orders.length, from + 24);
    while (to < orders.length && orders[to].createdAt === orders[to - 1].createdAt) to++;
    const batch = orders.slice(from, to).filter((o) => todo.has(o.vehicleId));
    from = to;
    if (!batch.length) continue;
    const inspections = await db.inspections.where('orderId').anyOf(batch.map((o) => o.id)).toArray();
    if (!inspections.length) continue;
    const orderOf = new Map(batch.map((o) => [o.id, o]));
    const inspOf = new Map(inspections.map((i) => [i.id, i]));
    const photos = (await whereAnyOf(db.media, 'ownerId', inspections.map((i) => i.id)))
      .filter((m) => m.kind === 'photo' && rank(m.slot) >= 0)
      .map((m) => {
        const insp = inspOf.get(m.ownerId)!;
        const order = orderOf.get(insp.orderId)!;
        return { m, vehicleId: order.vehicleId, at: order.createdAt, rank: rank(m.slot), handover: insp.kind === 'handover' ? 1 : 0 };
      })
      // The latest visit first, then the best angle, the check-in before the hand-over.
      .sort((a, b) => b.at.localeCompare(a.at) || a.rank - b.rank || a.handover - b.handover || a.m.createdAt.localeCompare(b.m.createdAt));
    for (const p of photos) if (todo.delete(p.vehicleId)) out.set(p.vehicleId, p.m.id);
  }
  return out;
}

/** The car's main photo: on a job (`visit`) — that visit's, else the car's latest. */
export async function coverOf(vehicleId: string, visit?: Visit): Promise<string | undefined> {
  return visit ? (await visitCovers([visit])).get(visit.id) : (await coverIndex([vehicleId])).get(vehicleId);
}

/** The places of the car's own photos: its main photo, its VIN plate, the two sides of the Mulkiya. */
export type CarSlot = 'cover' | 'vin' | MulkiyaSide;

/** One photo the car keeps (its VIN plate, a side of its Mulkiya): a new one replaces the one before (`instead` — only these go). */
async function setCarPhoto(vehicleId: string, slot: Exclude<CarSlot, 'cover'>, file: Blob, opts: { thumb?: Blob; takenAt?: string; instead?: string[] } = {}): Promise<Media> {
  const before = await standing({ vehicleId, slot });
  const media = await addMedia({ ownerType: 'vehicle', ownerId: vehicleId, slot, file, thumb: opts.thumb, takenAt: opts.takenAt, after: before.at(-1)?.made });
  for (const id of opts.instead ?? before.map((p) => p.id)) await deleteMedia(id);
  return media;
}

/**
 * The photo shown in a place of the car turned a quarter (−90 — to the left): kept with the car in place of
 * the one before. A photo of a check-in act is not changed — the car gets its turned copy.
 */
export async function rotateCarPhoto(vehicleId: string, slot: CarSlot, mediaId: string, turn: 90 | -90 = -90, visit?: string): Promise<Media> {
  const blob = await mediaBlob(mediaId);
  if (!blob) throw new AppError('err.notFound');
  const turned = await turnPhoto(blob, turn);
  // The turned copy keeps the moment the photo was taken (v0.88): its own, or when it was added.
  const was = await db.media.get(mediaId);
  const takenAt = was?.takenAt ?? was?.createdAt;
  // (Only the one turned goes: the one under it may still be brought back — `swapCarPhoto`. A check-in act's stays.)
  if (slot !== 'cover') return setCarPhoto(vehicleId, slot, turned.blob, { thumb: turned.thumb, takenAt, instead: was?.ownerType === 'vehicle' ? [mediaId] : [] });
  // The same photo of the same visit (v1.107) — whichever job it was turned on; an act's — a photo of this job.
  const own = was?.ownerType === 'vehicle' ? (await photosNow(vehicleId)).find((p) => p.id === mediaId) : undefined;
  return setCover(vehicleId, turned.blob, own ? own.visit : visit, { thumb: turned.thumb, takenAt, instead: own ? [mediaId] : undefined });
}

/** Which of these photos are the car's own (taken for it — not a check-in act's, which stay as they are). */
export async function carOwned(ids: (string | undefined)[]): Promise<Set<string>> {
  const list = (await db.media.bulkGet(ids.filter((id): id is string => !!id))).filter((m): m is Media => !!m);
  return new Set(list.filter((m) => m.ownerType === 'vehicle').map((m) => m.id));
}

/**
 * A wrong photo of the car taken off (its own only) — kept to put back ("Undo"). On a job (`visit`, v1.155) — not another visit's: that one
 * was shown here for want of this visit's own, and «Удалить» took it off the old job too.
 */
export async function removeCarPhoto(mediaId: string, visit?: Visit): Promise<RemovedMedia> {
  const m = await db.media.get(mediaId);
  if (!m || m.ownerType !== 'vehicle' || (visit && m.slot === 'cover' && !(await coverSeen(visit)).removable)) throw new AppError('err.notFound');
  const removed = await takeMedia(mediaId);
  if (!removed) throw new AppError('err.notFound');
  return removed;
}

export const restoreCarPhoto = (r: RemovedMedia) => putBackMedia(r);

/** The car's main photos with the visit each is of, read with all its jobs. */
async function photosNow(vehicleId: string): Promise<CarPhoto[]> {
  const [media, visits] = await Promise.all([db.media.where('ownerId').equals(vehicleId).toArray(), db.orders.where('vehicleId').equals(vehicleId).toArray()]);
  return media.filter((m) => m.slot === 'cover' && m.kind === 'photo').map((m) => photoOf(m, visits));
}

/**
 * A new main photo of the car at a visit (`visit` — the job's id, always said: a photo of no visit in particular changed the job
 * before): the one taken at that visit before goes, the photos of its other visits and the check-in photos stay (v1.107).
 */
export async function setCover(vehicleId: string, file: Blob, visit: string | undefined, opts: { thumb?: Blob; takenAt?: string; instead?: string[] } = {}): Promise<Media> {
  const had = await photosNow(vehicleId);
  const now = nowIso();
  const of =
    visit ??
    (await db.orders.where('vehicleId').equals(vehicleId).toArray()).filter((o) => visitAt(o) <= now).sort((a, b) => visitAt(b).localeCompare(visitAt(a)) || b.createdAt.localeCompare(a.createdAt))[0]?.id;
  const before = had.filter((p) => p.visit === of);
  const media = await addMedia({ ownerType: 'vehicle', ownerId: vehicleId, slot: 'cover', file, thumb: opts.thumb, takenAt: opts.takenAt, visit: of, after: before.map((p) => p.made).sort().pop() });
  for (const id of opts.instead ?? before.map((p) => p.id)) await deleteMedia(id);
  return media;
}

/** What a job's photo view needs (v1.155): the photo, whether it is the car's own, whose visit's it is, whether it may be taken off here. */
export interface CoverSeen {
  id?: string;
  own: boolean;
  whose?: PhotoWhose;
  removable: boolean;
}

export async function coverSeen(order: Visit): Promise<CoverSeen> {
  const id = await coverOf(order.vehicleId, order);
  const m = id ? await db.media.get(id) : undefined;
  if (!m) return { id, own: false, removable: false };
  const visits = await db.orders.where('vehicleId').equals(order.vehicleId).toArray();
  const own = m.ownerType === 'vehicle';
  const visit = own ? photoOf(m, visits).visit : (await db.inspections.get(m.ownerId))?.orderId;
  return { id, own, whose: photoWhose(visit, order, visits), removable: own && (!visit || visit === order.id) };
}

/* ---------- A photo taken again: the one before can be brought back (v1.155, the owner's choice of №29) ---------- */

/** A place of a photo of the car: its main photo at a visit, its VIN, a side of its Mulkiya. */
export interface CarPlace {
  vehicleId: string;
  slot: CarSlot;
  /** The main photo: the job. */
  visit?: string;
}

/** The car's own photos standing in a place, the oldest first — the last one is shown. */
async function standing(at: CarPlace): Promise<{ id: string; made: string }[]> {
  const list = at.slot === 'cover' ? (await photosNow(at.vehicleId)).filter((p) => p.visit === at.visit) : (await db.media.where('ownerId').equals(at.vehicleId).toArray()).filter((m) => m.slot === at.slot && m.kind === 'photo').map((m) => ({ id: m.id, made: m.createdAt }));
  return list.sort((a, b) => a.made.localeCompare(b.made));
}

/** Photos under the one that took their place, until they can no longer be brought back: nobody shows them (services/jobGallery.ts). */
const under = new Map<string, symbol>();
export const isUnder = (id: string) => under.has(id);

/** …and kept on this device, should the app be closed meanwhile: they go at the next time a photo is opened or taken. */
const LEFT_KEY = 'mygarage.photosUnder';
const LEFT_MS = 15 * 60_000;
const readLeft = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(LEFT_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
};
function writeLeft(change: (left: Record<string, number>) => void) {
  try {
    const left = readLeft();
    change(left);
    if (Object.keys(left).length) localStorage.setItem(LEFT_KEY, JSON.stringify(left));
    else localStorage.removeItem(LEFT_KEY);
  } catch {
    // no storage: they stay under, out of sight, until that place's next photo
  }
}

/** Photos left under others by an app closed before they went. */
export async function dropLeftUnder(now = Date.now()): Promise<void> {
  const old = Object.entries(readLeft()).filter(([id, at]) => !under.has(id) && now - at > LEFT_MS);
  if (!old.length) return;
  const shown = await shownAgain(old.map(([id]) => id));
  letGo(shown);
  await settleCarPhoto(old.map(([id]) => id).filter((id) => !shown.includes(id)));
}

/**
 * Those of them with nothing over them any more (v1.164.1): the new photo was deleted, the one before is the photo of its place again — what
 * goes by time (`settleCarPhotoLater`, `dropLeftUnder`) leaves it: it went a minute later, shown, with no word and no way back.
 */
async function shownAgain(ids: readonly string[]): Promise<string[]> {
  const out = [];
  for (const id of ids) {
    const m = await db.media.get(id);
    if (!m || m.ownerType !== 'vehicle') continue;
    const visit = m.slot === 'cover' ? (await photosNow(m.ownerId)).find((p) => p.id === id)?.visit : undefined;
    if ((await standing({ vehicleId: m.ownerId, slot: m.slot as CarSlot, visit })).at(-1)?.id === id) out.push(id);
  }
  return out;
}

/** Photos under nothing any more: no mark of it left. */
function letGo(ids: readonly string[]): void {
  for (const id of ids) under.delete(id);
  writeLeft((left) => ids.forEach((id) => void delete left[id]));
}

/**
 * A new photo in a place, the one before left under it as it was — its record, date, turn, file and all — until `settleCarPhoto`
 * (a retake used to delete it at once). `kept` — what this view left under already; comes back with the last one added.
 */
export async function swapCarPhoto(at: CarPlace, file: Blob, kept: string[] = []): Promise<{ media: Media; kept: string[] }> {
  const had = await standing(at);
  const last = had.at(-1)?.id;
  const stay = last ? [...kept.filter((id) => id !== last), last] : kept;
  if (last) {
    under.set(last, Symbol());
    writeLeft((left) => void (left[last] = Date.now()));
  }
  try {
    const media = at.slot === 'cover' ? await setCover(at.vehicleId, file, at.visit, { instead: [] }) : await setCarPhoto(at.vehicleId, at.slot, file, { instead: [] });
    for (const p of had) if (!stay.includes(p.id)) await deleteMedia(p.id);
    return { media, kept: stay };
  } catch (e) {
    // not taken: the one standing stands on
    if (last) {
      under.delete(last);
      writeLeft((left) => void delete left[last]);
    }
    throw e;
  }
}

/** «Вернуть»: the photo that stood there before is the one again, what was taken (and turned) since goes. Gives what is still under it. */
export async function swapBack(at: CarPlace, kept: string[]): Promise<string[]> {
  const had = await standing(at);
  const back = had.find((p) => p.id === kept.at(-1));
  if (!back) throw new AppError('err.notFound');
  for (const p of had) if (p.made > back.made && !kept.includes(p.id)) await deleteMedia(p.id);
  under.delete(back.id);
  writeLeft((left) => void delete left[back.id]);
  return kept.slice(0, -1);
}

/** The photo taken stays: those under it go for good. */
export async function settleCarPhoto(kept: readonly string[]): Promise<void> {
  for (const id of kept) await deleteMedia(id).catch(() => undefined);
  letGo(kept);
}

/**
 * The same once a toast's «Вернуть» is long gone (`undoToast`) — unless they were brought back, or left under once more, meanwhile. One shown
 * again (`shownAgain`) stays; its «Фото удалено · Отменить» may still cover it — looked at once more, then it is simply the photo.
 */
export function settleCarPhotoLater(kept: readonly string[], ms = 60_000, again = true): void {
  const was = kept.map((id) => [id, under.get(id)] as const);
  setTimeout(() => {
    void (async () => {
      const ids = was.filter(([id, mark]) => mark && under.get(id) === mark).map(([id]) => id);
      const shown = await shownAgain(ids);
      await settleCarPhoto(ids.filter((id) => !shown.includes(id)));
      if (!shown.length) return;
      if (again) settleCarPhotoLater(shown, ms, false);
      else letGo(shown);
    })();
  }, ms);
}

/** The photo of the car's VIN (the plate on the body or the windscreen), kept with the car for every visit. */
export const setVinPhoto = (vehicleId: string, file: Blob) => setCarPhoto(vehicleId, 'vin', file);

export async function vinPhotoOf(vehicleId: string): Promise<string | undefined> {
  const list = (await db.media.where('ownerId').equals(vehicleId).toArray()).filter((m) => m.slot === 'vin' && m.kind === 'photo');
  return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.id;
}

/** The two sides of the Mulkiya (the registration card): the front with the owner, the back with the car's data. */
export type MulkiyaSide = 'mulkiya' | 'mulkiya_back';
export const MULKIYA_SIDES: MulkiyaSide[] = ['mulkiya', 'mulkiya_back'];

/**
 * The car's Mulkiya, both sides: taken for the car (kept for every visit), else the photos of it in its
 * check-in acts (the latest visit first) — where the Mulkiya was photographed before.
 */
export async function mulkiyaOf(vehicleId: string): Promise<Partial<Record<MulkiyaSide, string>>> {
  const isSide = (slot: string): slot is MulkiyaSide => (MULKIYA_SIDES as string[]).includes(slot);
  const out: Partial<Record<MulkiyaSide, string>> = {};
  const own = (await db.media.where('ownerId').equals(vehicleId).toArray())
    .filter((m) => m.kind === 'photo' && isSide(m.slot))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const m of own) if (isSide(m.slot) && !out[m.slot]) out[m.slot] = m.id;
  if (MULKIYA_SIDES.every((s) => out[s])) return out;
  const orders = await db.orders.where('vehicleId').equals(vehicleId).toArray();
  if (!orders.length) return out;
  const visit = new Map(orders.map((o) => [o.id, o.createdAt]));
  const acts = (await db.inspections.where('orderId').anyOf(orders.map((o) => o.id)).toArray()).filter((i) => i.kind === 'intake');
  if (!acts.length) return out;
  const when = new Map(acts.map((i) => [i.id, visit.get(i.orderId) ?? '']));
  const shots = (await db.media.where('ownerId').anyOf(acts.map((i) => i.id)).toArray())
    .filter((m) => m.kind === 'photo' && isSide(m.slot))
    .sort((a, b) => (when.get(b.ownerId) ?? '').localeCompare(when.get(a.ownerId) ?? '') || b.createdAt.localeCompare(a.createdAt));
  for (const m of shots) if (isSide(m.slot) && !out[m.slot]) out[m.slot] = m.id;
  return out;
}

/** One side of the Mulkiya, kept with the car: a new one replaces the one taken for it before. */
export const setMulkiya = (vehicleId: string, side: MulkiyaSide, file: Blob) => setCarPhoto(vehicleId, side, file);
