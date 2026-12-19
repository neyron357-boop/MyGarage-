import { canonicalMake } from './carCatalog';
import type { Ranked } from './supplierRank';
import type { Supplier } from './types';

/**
 * v1.98 (the owner's note #86: «нужно, чтобы можно было добавить исключения марок и чтобы в рекомендациях при отправке заявок
 * не отображалось для таких марок, а также сделать наоборот — только эти марки»): a supplier's card says the makes it is not
 * for (`notMakes`), or that its makes are the only ones (`onlyMakes`). Such a supplier is not offered for a car of another make
 * — not in a job's request list, its best three, the AI's shortlist, the autopilot or the part's chips; searched for by name it
 * is found, with the reason said (the manager may still ask it on purpose).
 */

const key = (m?: string) => (m?.trim() ? canonicalMake(m.trim()).toLowerCase() : '');

/** Why a supplier is not for this car's make: excluded by hand (`not`), only its own makes (`only`); none — it is. */
export function notForMake(s: Pick<Supplier, 'makes' | 'notMakes' | 'onlyMakes'>, make?: string): 'not' | 'only' | undefined {
  const m = key(make);
  if (!m) return undefined;
  if (s.notMakes?.some((x) => key(x) === m)) return 'not';
  if (s.onlyMakes && s.makes?.length && !s.makes.some((x) => key(x) === m)) return 'only';
  return undefined;
}

/**
 * A make tapped on the card: among those it works with (`yes`) or those it is not for (`not`) — again, out of it. A make is
 * never both: put in one list, it leaves the other. Empty lists are none.
 */
export function pickMake(card: Pick<Supplier, 'makes' | 'notMakes'>, make: string, as: 'yes' | 'not'): Pick<Supplier, 'makes' | 'notMakes'> {
  const m = canonicalMake(make.trim());
  const k = key(m);
  if (!k) return { makes: card.makes, notMakes: card.notMakes };
  const without = (list?: string[]) => (list ?? []).filter((x) => key(x) !== k);
  const has = (list?: string[]) => (list ?? []).some((x) => key(x) === k);
  const none = (list: string[]) => (list.length ? list : undefined);
  if (as === 'yes') return has(card.makes) ? { makes: none(without(card.makes)), notMakes: card.notMakes } : { makes: [...(card.makes ?? []), m], notMakes: none(without(card.notMakes)) };
  return has(card.notMakes) ? { makes: card.makes, notMakes: none(without(card.notMakes)) } : { makes: none(without(card.makes)), notMakes: [...(card.notMakes ?? []), m] };
}

/**
 * A job's suppliers as ranked (domain/supplierRank.ts `rankForJob`), split by the car's make: those it may be offered to
 * (`fit`, in their order) and those their cards say are not for it (`notFor`, in their order, the reason said first).
 */
export function splitForMake(ranked: Ranked[], make?: string): { fit: Ranked[]; notFor: Ranked[] } {
  const fit: Ranked[] = [];
  const notFor: Ranked[] = [];
  const shown = make?.trim() ? canonicalMake(make.trim()) : '';
  for (const r of ranked) {
    const how = notForMake(r.supplier, make);
    if (!how) fit.push(r);
    else notFor.push({ ...r, why: [{ kind: 'notFor', make: shown, how, ...(how === 'only' ? { makes: r.supplier.makes } : {}) }, ...r.why] });
  }
  return { fit, notFor };
}

/** The card's make rules as they are kept: «only these» — with makes only (and then no exclusions), exclusions — when any. */
export function keptMakeRules(card: Pick<Supplier, 'makes' | 'notMakes' | 'onlyMakes'>): Pick<Supplier, 'makes' | 'notMakes' | 'onlyMakes'> {
  const makes = card.makes?.length ? card.makes : undefined;
  const only = !!card.onlyMakes && !!makes;
  return { makes, onlyMakes: only || undefined, notMakes: !only && card.notMakes?.length ? card.notMakes : undefined };
}
