import type { Media, Order } from './types';

/*
 * Which of a car's main photos is a visit's (v1.107; pure since v1.112 — the garage's server says it to the owner's app too): each visit
 * its own, the visit without one — the car as it was the time before.
 */

/** When a visit began: the day the car came (a job typed in later — its day), a booking — when it was made. */
export const visitAt = (o: Pick<Order, 'arrivedAt' | 'createdAt'>) => o.arrivedAt ?? o.createdAt;

export interface CarPhoto {
  id: string;
  /** The visit it was taken at (none — before the car's first job). */
  visit?: string;
  /** Its place in time: when that visit began, else when it was taken. */
  at: string;
  made: string;
}
type Visits = readonly Pick<Order, 'id' | 'arrivedAt' | 'createdAt'>[];

/** A photo kept before v1.107 does not say its visit: the latest one that had begun when it was taken. */
export function photoOf(m: Pick<Media, 'id' | 'visit' | 'createdAt'>, visits: Visits): CarPhoto {
  const own = m.visit ? visits.find((o) => o.id === m.visit) : undefined;
  const o = own ?? visits.filter((x) => visitAt(x) <= m.createdAt).sort((a, b) => visitAt(b).localeCompare(visitAt(a)) || b.createdAt.localeCompare(a.createdAt))[0];
  return { id: m.id, visit: o?.id, at: o ? visitAt(o) : m.createdAt, made: m.createdAt };
}
/** A car's main photos, by its visits — the oldest first. */
export const photosByVisit = (photos: readonly Pick<Media, 'id' | 'visit' | 'createdAt'>[], visits: Visits): CarPhoto[] =>
  photos.map((m) => photoOf(m, visits)).sort((a, b) => a.at.localeCompare(b.at) || a.made.localeCompare(b.made));

/**
 * The car's photo on a job: the one taken at that visit; none — the car as it was the time before; the car never photographed until
 * later — the first photo of it there is (it does not change with the next visits' ones). `list` — `photosByVisit`.
 */
export function photoAt(list: readonly CarPhoto[], o: Pick<Order, 'id' | 'arrivedAt' | 'createdAt'>): string | undefined {
  const at = visitAt(o);
  return (list.filter((p) => p.visit === o.id).pop() ?? list.filter((p) => p.at <= at).pop() ?? list.filter((p) => p === list[0] || (!!p.visit && p.visit === list[0].visit)).pop())?.id;
}
