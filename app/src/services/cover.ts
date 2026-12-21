import { db, whereAnyOf } from '../db/db';
import type { Media, Order } from '../domain/types';
import { nowIso } from '../domain/dates';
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

/** When a visit began: the day the car came (a job typed in later — its day), a booking — when it was made. */
const visitAt = (o: Pick<Order, 'arrivedAt' | 'createdAt'>) => o.arrivedAt ?? o.createdAt;

interface CarPhoto {
  id: string;
  /** The visit it was taken at (none — before the car's first job). */
  visit?: string;
  /** Its place in time: when that visit began, else when it was taken. */
  at: string;
  made: string;
}

/** A photo kept before v1.107 does not say its visit: the latest one that had begun when it was taken. */
function photoOf(m: Media, visits: Order[]): CarPhoto {
  const own = m.visit ? visits.find((o) => o.id === m.visit) : undefined;
  const o = own ?? visits.filter((x) => visitAt(x) <= m.createdAt).sort((a, b) => visitAt(b).localeCompare(visitAt(a)) || b.createdAt.localeCompare(a.createdAt))[0];
  return { id: m.id, visit: o?.id, at: o ? visitAt(o) : m.createdAt, made: m.createdAt };
}

/** The main photos taken for each car, by its visits — the oldest first. (A car with one photo: its jobs are not read.) */
async function photosTaken(ids: string[]): Promise<Map<string, CarPhoto[]>> {
  const by = new Map<string, Media[]>();
  for (const m of await db.media.where('ownerId').anyOf(ids).toArray()) if (m.slot === 'cover' && m.kind === 'photo') by.set(m.ownerId, [...(by.get(m.ownerId) ?? []), m]);
  const many = [...by].filter(([, list]) => list.length > 1).map(([id]) => id);
  const visits = new Map<string, Order[]>();
  if (many.length) for (const o of await whereAnyOf(db.orders, 'vehicleId', many)) visits.set(o.vehicleId, [...(visits.get(o.vehicleId) ?? []), o]);
  return new Map([...by].map(([id, list]) => [id, list.map((m) => photoOf(m, visits.get(id) ?? [])).sort((a, b) => a.at.localeCompare(b.at) || a.made.localeCompare(b.made))]));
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
    const list = taken.get(o.vehicleId);
    const at = visitAt(o);
    const mine = list?.filter((p) => p.visit === o.id).pop() ?? list?.filter((p) => p.at <= at).pop() ?? list?.filter((p) => p === list[0] || (!!p.visit && p.visit === list[0].visit)).pop();
    const id = mine?.id ?? acts.get(o.vehicleId);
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

/** One photo the car keeps (its VIN plate, a side of its Mulkiya): a new one replaces the one before. */
async function setCarPhoto(vehicleId: string, slot: Exclude<CarSlot, 'cover'>, file: Blob, thumb?: Blob, takenAt?: string): Promise<Media> {
  const before = (await db.media.where('ownerId').equals(vehicleId).toArray()).filter((m) => m.slot === slot);
  const media = await addMedia({ ownerType: 'vehicle', ownerId: vehicleId, slot, file, thumb, takenAt });
  for (const m of before) await deleteMedia(m.id);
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
  if (slot !== 'cover') return setCarPhoto(vehicleId, slot, turned.blob, turned.thumb, takenAt);
  // The same photo of the same visit (v1.107) — whichever job it was turned on; an act's — a photo of this job.
  const own = was?.ownerType === 'vehicle' ? (await photosNow(vehicleId)).find((p) => p.id === mediaId) : undefined;
  return setCover(vehicleId, turned.blob, own ? own.visit : visit, { thumb: turned.thumb, takenAt, instead: own ? [mediaId] : undefined });
}

/** Which of these photos are the car's own (taken for it — not a check-in act's, which stay as they are). */
export async function carOwned(ids: (string | undefined)[]): Promise<Set<string>> {
  const list = (await db.media.bulkGet(ids.filter((id): id is string => !!id))).filter((m): m is Media => !!m);
  return new Set(list.filter((m) => m.ownerType === 'vehicle').map((m) => m.id));
}

/** A wrong photo of the car taken off (its own only) — kept to put back ("Undo"). */
export async function removeCarPhoto(mediaId: string): Promise<RemovedMedia> {
  const m = await db.media.get(mediaId);
  if (!m || m.ownerType !== 'vehicle') throw new AppError('err.notFound');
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
  const media = await addMedia({ ownerType: 'vehicle', ownerId: vehicleId, slot: 'cover', file, thumb: opts.thumb, takenAt: opts.takenAt, visit: of });
  for (const id of opts.instead ?? had.filter((p) => p.visit === of).map((p) => p.id)) await deleteMedia(id);
  return media;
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
