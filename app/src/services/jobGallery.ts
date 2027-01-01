import { db } from '../db/db';
import { circleTitle } from '../domain/circleTitle';
import { jobGallery, type GalleryItem } from '../domain/jobGallery';
import type { Lang, Media } from '../domain/types';
import { isUnder, visitCovers } from './cover';
import type { OrderBundle } from './orders';

/**
 * A job's photos and videos in one place (v1.108, the owner's note №121; what belongs there — domain/jobGallery.ts): those of the
 * job's own records are read with it, the notes' and the car's — here. The car's photo is the one of this visit (or the one the job
 * shows for want of its own).
 */
export async function loadGallery(b: OrderBundle, lang: Lang): Promise<GalleryItem[]> {
  const noteFiles = b.notes.map((n) => n.mediaId).filter((x): x is string => !!x);
  const [noted, car, covers] = await Promise.all([
    noteFiles.length ? db.media.bulkGet(noteFiles) : Promise.resolve([] as (Media | undefined)[]),
    db.media.where('ownerId').equals(b.vehicle.id).toArray(),
    visitCovers([b.order]),
  ]);
  const shown = covers.get(b.order.id);
  // (a photo out of an older visit's check-in act stands for the car too — it is the picture the job shows)
  const act = shown && !car.some((m) => m.id === shown) && !b.media.some((m) => m.id === shown) ? await db.media.get(shown) : undefined;
  // (one just taken again is under the new one, until it can no longer be brought back — not a second photo)
  // — unless the new one was deleted: then it is the photo again (v1.164.1)
  const stands = (m: Media) => (m.slot === 'cover' ? m.id === shown : !car.some((x) => x.slot === m.slot && x.createdAt > m.createdAt));
  const own = car.filter((m) => (!isUnder(m.id) || stands(m)) && (m.slot !== 'cover' || m.id === shown || m.visit === b.order.id));
  const media = [...b.media, ...own, ...(act ? [act] : []), ...noted.filter((m): m is Media => !!m)];
  const titles = new Map(b.notes.filter((n) => n.round).flatMap((n) => {
    const title = circleTitle(n, b.items, lang);
    return title ? [[n.id, title] as const] : [];
  }));
  return jobGallery({ media, notes: b.notes, items: b.items, marks: b.marks, lang, titles });
}
