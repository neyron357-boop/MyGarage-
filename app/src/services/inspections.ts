import { db, uid } from '../db/db';
import { partOfMark, type BodyShape } from '../domain/carBody';
import { placeOnPart } from '../domain/damage3d';
import { nowIso } from '../domain/dates';
import { validateInspection } from '../domain/inspection';
import { quickList } from '../domain/quickLists';
import type { DamageMark, Inspection } from '../domain/types';
import { AppError } from './errors';
import { addMedia, deleteMedia, lockMediaOf } from './media';
import { bundleAmountDue, loadOrderBundle, logEvent, tryStage } from './orders';


export async function getOrCreateInspection(orderId: string, kind: Inspection['kind']): Promise<Inspection> {
  const find = () => db.inspections.where('orderId').equals(orderId).filter((i) => i.kind === kind).first();
  const existing = await find();
  if (existing) return existing;
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  const intake = kind === 'handover' ? await db.inspections.where('orderId').equals(orderId).filter((i) => i.kind === 'intake').first() : undefined;
  // What gets checked: the garage's list from Settings → Lists (the handover repeats the check-in's list).
  const checks = intake && Object.keys(intake.functionChecks).length ? Object.keys(intake.functionChecks) : quickList(await db.settings.get('main'), 'functionChecks');
  const draft: Inspection = {
    id: uid(),
    orderId,
    kind,
    step: 0,
    warningLights: [],
    obdCodes: [],
    functionChecks: Object.fromEntries(checks.map((c) => [c, 'unchecked'])),
    skippedPhotos: {},
    complaint: kind === 'intake' ? order.complaint : undefined,
    keysCount: intake?.keysCount,
    // Fast check-in asks only for the test drive; no-call limit, parking and diagnostics fees are gone.
    conditions: kind === 'intake' ? { testDriveAllowed: true } : undefined,
    language: order.docLanguage,
    locked: false,
    createdAt: nowIso(),
  };
  // Check-and-create in one read-write transaction: two screens opening at once must not create two acts.
  return db.transaction('rw', db.inspections, async () => {
    const again = await find();
    if (again) return again;
    await db.inspections.add(draft);
    return draft;
  });
}

async function getUnlocked(id: string): Promise<Inspection> {
  const insp = await db.inspections.get(id);
  if (!insp) throw new AppError('err.notFound');
  if (insp.locked) throw new AppError('err.signedLocked');
  return insp;
}

export async function updateInspection(id: string, patch: Partial<Inspection>): Promise<void> {
  await getUnlocked(id);
  await db.inspections.update(id, patch);
}

/**
 * Add a photo to an open act. `replace`: a retake — the photos already in this slot are deleted only
 * after the new one is stored, so a failed save never leaves the slot empty.
 */
export async function addInspectionPhoto(inspectionId: string, slot: string, file: Blob, opts: { thumb?: Blob; replace?: boolean; sharp?: boolean } = {}) {
  await getUnlocked(inspectionId);
  const old = opts.replace ? await db.media.where('ownerId').equals(inspectionId).filter((m) => m.slot === slot && m.kind === 'photo').toArray() : [];
  const media = await addMedia({ ownerType: 'inspection', ownerId: inspectionId, slot, file, thumb: opts.thumb, sharp: opts.sharp });
  for (const m of old) await deleteMedia(m.id);
  const insp = await db.inspections.get(inspectionId);
  if (insp?.skippedPhotos[slot]) {
    const skipped = { ...insp.skippedPhotos };
    delete skipped[slot];
    await db.inspections.update(inspectionId, { skippedPhotos: skipped });
  }
  return media;
}

export async function addDamageMark(inspectionId: string, mark: Omit<DamageMark, 'id' | 'inspectionId'>): Promise<DamageMark> {
  await getUnlocked(inspectionId);
  const m: DamageMark = { ...mark, id: uid(), inspectionId, at: mark.at ?? nowIso() };
  await db.damageMarks.add(m);
  await db.inspections.update(inspectionId, { noDamage: false });
  return m;
}

export async function updateDamageMark(id: string, patch: Partial<DamageMark>): Promise<void> {
  const m = await db.damageMarks.get(id);
  if (!m) return;
  await getUnlocked(m.inspectionId);
  await db.damageMarks.update(id, patch);
}

export async function removeDamageMark(id: string): Promise<void> {
  const m = await db.damageMarks.get(id);
  if (!m) return;
  await getUnlocked(m.inspectionId);
  await db.damageMarks.delete(id);
}

/*
 * The job card's points (v1.31): taken off with «Отменить» — their photos stay until the undo has passed (a point brought
 * back comes with them); a photo of a point the same way; more than one photo of a point, sharper than the usual.
 */

/** Photos of points taken off, waiting for their «Отменить» to pass before they go. */
const leaving = new Map<string, ReturnType<typeof setTimeout>>();
const UNDO_GRACE_MS = 9500;
function letGoLater(ids: string[]) {
  for (const id of ids) {
    clearTimeout(leaving.get(id));
    leaving.set(
      id,
      setTimeout(() => {
        leaving.delete(id);
        void deleteMedia(id).catch(() => undefined);
      }, UNDO_GRACE_MS),
    );
  }
}
function keepPhotos(ids: string[]) {
  for (const id of ids) {
    clearTimeout(leaving.get(id));
    leaving.delete(id);
  }
}

/** The photos of a point, the first first. */
export const markPhotos = (m: Pick<DamageMark, 'mediaId' | 'more'>): string[] => [...(m.mediaId ? [m.mediaId] : []), ...(m.more ?? [])];

/** A point off the car: it can be brought back (`restoreDamageMark`) until its photos go. */
export async function takeDamageMark(id: string): Promise<DamageMark | undefined> {
  const m = await db.damageMarks.get(id);
  if (!m) return undefined;
  await removeDamageMark(id);
  letGoLater(markPhotos(m));
  return m;
}

/** A point taken off, back as it was (with its photos, if they are still here). */
export async function restoreDamageMark(m: DamageMark): Promise<void> {
  await getUnlocked(m.inspectionId);
  keepPhotos(markPhotos(m));
  const here = new Set((await db.media.bulkGet(markPhotos(m))).flatMap((x) => (x ? [x.id] : [])));
  const photos = markPhotos(m).filter((id) => here.has(id));
  const back: DamageMark = { ...m, mediaId: photos[0], more: photos.length > 1 ? photos.slice(1) : undefined };
  await db.damageMarks.put(back);
  await db.inspections.update(m.inspectionId, { noDamage: false });
}

/** One more photo of a point (sharp: a close-up of a damage). */
export async function addMarkPhoto(markId: string, file: Blob): Promise<void> {
  const m = await db.damageMarks.get(markId);
  if (!m) throw new AppError('err.notFound');
  const media = await addInspectionPhoto(m.inspectionId, 'damage', file, { sharp: true });
  // (v1.154.1: read and written in one transaction — several photos picked at once wrote over one another, and the lost ones were in the
  // base with no point: neither on the card nor in the PDF)
  const kept = await db.transaction('rw', db.damageMarks, async () => {
    const now = await db.damageMarks.get(markId);
    if (now) await db.damageMarks.update(markId, photosPatch([...markPhotos(now), media.id]));
    return !!now;
  });
  if (!kept) await deleteMedia(media.id).catch(() => undefined);
}

/** A point's photos as it keeps them: the first — its face, the others after it. */
const photosPatch = (photos: string[]): Pick<DamageMark, 'mediaId' | 'more'> => ({ mediaId: photos[0], more: photos.length > 1 ? photos.slice(1) : undefined });

/** A photo off a point: it can be brought back (`restoreMarkPhoto`) until it goes. */
export async function takeMarkPhoto(markId: string, mediaId: string): Promise<{ index: number } | undefined> {
  const m = await db.damageMarks.get(markId);
  if (!m) return undefined;
  await getUnlocked(m.inspectionId);
  const index = await db.transaction('rw', db.damageMarks, async () => {
    const now = await db.damageMarks.get(markId);
    const photos = now ? markPhotos(now) : [];
    const at = photos.indexOf(mediaId);
    if (at >= 0) await db.damageMarks.update(markId, photosPatch(photos.filter((id) => id !== mediaId)));
    return at;
  });
  if (index < 0) return undefined;
  letGoLater([mediaId]);
  return { index };
}

/** A photo taken off a point, back in its place. */
export async function restoreMarkPhoto(markId: string, mediaId: string, index: number): Promise<void> {
  const m = await db.damageMarks.get(markId);
  if (!m || !(await db.media.get(mediaId))) return;
  await getUnlocked(m.inspectionId);
  keepPhotos([mediaId]);
  await db.transaction('rw', db.damageMarks, async () => {
    const now = await db.damageMarks.get(markId);
    if (!now) return;
    const photos = markPhotos(now).filter((id) => id !== mediaId);
    photos.splice(Math.min(index, photos.length), 0, mediaId);
    await db.damageMarks.update(markId, photosPatch(photos));
  });
}

/** What a point says of where it is. */
export type MarkWhere = Pick<DamageMark, 'view' | 'x' | 'y' | 'part'>;

/**
 * The part a point is on, chosen by hand (the 3D car's guess put right). v1.148: the point goes there too — on the 3D car, the act and
 * the PDF it stands on the part it names (it stayed on the wing while the words said «Капот»). Where it was — for «Отменить».
 */
export async function setMarkPart(markId: string, part: string, shape: BodyShape): Promise<MarkWhere | undefined> {
  const m = await db.damageMarks.get(markId);
  if (!m) return undefined;
  const others = (await db.damageMarks.where('inspectionId').equals(m.inspectionId).toArray()).filter((x) => x.id !== m.id);
  // Its place is on that part already (only the word was another's): it stays where the finger put it.
  const stays = partOfMark(shape, { view: m.view, x: m.x, y: m.y }) === part;
  await updateDamageMark(markId, { part, ...(stays ? {} : placeOnPart(shape, part, others)) });
  return { view: m.view, x: m.x, y: m.y, part: m.part };
}

/** «Отменить» of another part: the point back where it was. */
export async function putMarkBack(markId: string, was: MarkWhere): Promise<void> {
  await updateDamageMark(markId, was);
}

export async function inspectionState(id: string) {
  const insp = await db.inspections.get(id);
  if (!insp) throw new AppError('err.notFound');
  const [media, marks] = await Promise.all([
    db.media.where('ownerId').equals(id).toArray(),
    db.damageMarks.where('inspectionId').equals(id).toArray(),
  ]);
  const slots = new Set(media.filter((m) => m.kind === 'photo' || m.kind === 'video').map((m) => m.slot));
  return { insp, media, marks, slots, policePhoto: media.some((m) => m.slot === 'police_report') };
}

/** The car is in: move a booked job to intake and on to diagnostics (the act is done). */
async function intakeDoneMoves(orderId: string) {
  const order = await db.orders.get(orderId);
  if (order?.stage === 'booked') await tryStage(orderId, 'intake');
  await tryStage(orderId, 'diagnostics');
}

/**
 * Save the intake without the customer's signature: everything filled stays, nothing is required,
 * the job moves on. The act stays editable and can still be signed later.
 */
export async function completeInspection(id: string): Promise<Inspection> {
  const insp = await getUnlocked(id);
  if (insp.kind !== 'intake') throw new AppError('stageErr.notAllowed');
  if (!insp.completedAt) {
    await db.inspections.update(id, { completedAt: nowIso() });
    await logEvent(insp.orderId, 'intake_saved');
  }
  await intakeDoneMoves(insp.orderId);
  return (await db.inspections.get(id))!;
}

/** Sign and freeze the act: server-side time (device time in local mode), signature, all photos locked. */
export async function signInspection(id: string, signerName: string, signature: Blob): Promise<Inspection> {
  const { insp, marks, slots, policePhoto } = await inspectionState(id);
  if (insp.locked) throw new AppError('err.signedLocked');
  const missing = validateInspection(insp, slots, marks, { signerName, policePhoto });
  if (missing.length) throw new AppError('err.inspectionIncomplete', { missing });
  if (insp.kind === 'handover') {
    const b = await loadOrderBundle(insp.orderId);
    if (!b) throw new AppError('err.notFound');
    if (b.order.stage !== 'ready') throw new AppError('stageErr.notReady');
    if (bundleAmountDue(b) > 0 && !b.debts.some((d) => d.status === 'open')) throw new AppError('stageErr.unpaid');
  }
  const sig = await addMedia({ ownerType: 'inspection', ownerId: id, slot: 'signature', file: signature, kind: 'signature', compress: false });
  await lockMediaOf([id]);
  const signedAt = nowIso();
  await db.inspections.update(id, { signerName: signerName.trim(), signatureMediaId: sig.id, signedAt, completedAt: insp.completedAt ?? signedAt, locked: true });
  await logEvent(insp.orderId, insp.kind === 'intake' ? 'intake_signed' : 'handover_signed', { signerName });
  if (insp.kind === 'intake') {
    await intakeDoneMoves(insp.orderId);
  } else {
    await tryStage(insp.orderId, 'delivered');
    await tryStage(insp.orderId, 'closed');
  }
  return (await db.inspections.get(id))!;
}

export async function addAddendum(inspectionId: string, text: string): Promise<void> {
  const insp = await db.inspections.get(inspectionId);
  if (!insp) throw new AppError('err.notFound');
  if (!text.trim()) throw new AppError('err.textRequired');
  await db.addenda.add({ id: uid(), inspectionId, text: text.trim(), createdAt: nowIso() });
  await logEvent(insp.orderId, 'addendum', { kind: insp.kind });
}
