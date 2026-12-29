import { pnKey } from '../partNumbers';
import { drifted, gotDiff, gotPn, lastGot, lastOrder, openNeeds, orderDiff, supersededBy } from './state';
import { specDiff } from './spec';
import type { PartEvent, PartProof, PartState } from './types';

/*
 * «Wrong part» read from the records alone: what was requested, confirmed, ordered, received, what is said now — and what of it does not
 * agree. Nobody is found guilty here: a reason is named only with the events that show it, several may stand together, and what is not
 * on record is said to be not on record.
 */

export type DisputeCause = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';
export interface CauseFound {
  cause: DisputeCause;
  /** The events that show it (their ids). */
  events: string[];
  /** The two sides of the difference, as recorded. */
  a?: string;
  b?: string;
}

const ofType = (p: PartState, ...t: PartEvent['t'][]) => p.events.filter((e) => t.includes(e.t));

export function causesOf(p: PartState): CauseFound[] {
  const out: CauseFound[] = [];
  const order = lastOrder(p);
  const got = lastGot(p);
  const wrong = p.check && !p.check.ok ? p.check : undefined;

  // A — the mechanic said «yes» to one thing, and later asked for another.
  const confirmed = ofType(p, 'confirmed');
  for (const v of p.versions) {
    if (v.by.kind !== 'mechanic') continue;
    const before = confirmed.filter((e) => e.ver < v.n && e.at <= v.at);
    const conf = before[before.length - 1];
    if (!conf?.d.spec) continue;
    const d = specDiff({ ...conf.d.spec, car: undefined }, { ...v.spec, car: undefined });
    if (d.length) out.push({ cause: 'A', events: [conf.id, v.event], a: d.map((x) => x.a).join(' · '), b: d.map((x) => x.b).join(' · ') });
  }
  const after = p.correction ?? p.refusal;
  if (after && confirmed.some((e) => e.at <= after.at) && !out.some((x) => x.cause === 'A')) out.push({ cause: 'A', events: [confirmed[confirmed.length - 1].id, after.event] });

  // B — ordered something other than confirmed at that time.
  const od = orderDiff(p);
  if (order && od.length) {
    const conf = p.confs.filter((c) => c.at <= order.at).pop();
    out.push({ cause: 'B', events: [conf!.event, order.event], a: od.map((x) => x.a).join(' · '), b: od.map((x) => x.b).join(' · ') });
  }

  // C — another part came than ordered. H — the box says one number, what is in it another.
  const box = got?.boxPn;
  const own = got?.partPn;
  const boxOk = !!box && !!order?.pn && (pnKey(box) === pnKey(order.pn) || supersededBy(p, box, order.pn));
  const inside = (!!box && !!own && pnKey(box) !== pnKey(own) && !supersededBy(p, box, own)) || got?.packed === 'other' || wrong?.code === 'box_differs';
  if (got && inside) out.push({ cause: 'H', events: [...(order ? [order.event] : []), got.event, ...(wrong ? [wrong.event] : [])], ...(box ? { a: box } : {}), ...(own ? { b: own } : {}) });
  const gd = gotDiff(p);
  if (got && order && gd.length && !(inside && boxOk)) out.push({ cause: 'C', events: [order.event, got.event], a: gd.map((x) => x.a).join(' · '), b: gd.map((x) => x.b).join(' · ') });

  // G — the car itself is not as it left the factory.
  const modified = p.events.filter((e) => e.d.code === 'modified');
  if (modified.length) out.push({ cause: 'G', events: modified.map((e) => e.id) });

  // D — the ordered number came and does not fit, or the number was found not to be this car's.
  const pnCame = gotPn(got);
  const asOrdered = !!order?.pn && !!pnCame && !gd.length;
  const badSeal = [p.oem, p.fit].filter((s) => s && !s.ok);
  if ((wrong && asOrdered && !od.length && wrong.code !== 'damaged' && wrong.code !== 'incomplete' && !inside && !modified.length) || badSeal.length)
    out.push({ cause: 'D', events: [...(wrong && asOrdered ? [order!.event, wrong.event] : []), ...badSeal.map((s) => s!.event)], ...(order?.pn ? { a: order.pn } : {}) });

  // E — it was ordered while something needed was not said.
  const unclear = ofType(p, 'ordered').filter((e) => e.d.unconfirmed?.includes('clarify'));
  const askedLate = order ? ofType(p, 'checked').filter((e) => e.at <= order.at && e.d.questions?.some((q) => q.need)) : [];
  const answeredBefore = order ? ofType(p, 'answered').some((e) => e.at <= order.at) || p.confs.some((c) => c.at <= order.at) : true;
  if (unclear.length) out.push({ cause: 'E', events: unclear.map((e) => e.id) });
  else if (order && askedLate.length && !answeredBefore) out.push({ cause: 'E', events: [askedLate[askedLate.length - 1].id, order.event] });

  // F — the records do not reach far enough to say.
  if (!out.length || missingOf(p).includes('confirmation')) out.push({ cause: 'F', events: order ? [order.event] : [] });
  return out;
}

export type Missing = 'confirmation' | 'order' | 'received' | 'received_pn' | 'received_photo' | 'mechanic_check' | 'vin' | 'pn' | 'oem_check';

/** What is not on record, and would help. */
export function missingOf(p: PartState): Missing[] {
  const order = lastOrder(p);
  const got = lastGot(p);
  const out: Missing[] = [];
  if (!(order ? p.confs.some((c) => c.at <= order.at) : p.confs.length)) out.push('confirmation');
  if (!order) out.push('order');
  if (!got) out.push('received');
  else {
    if (!gotPn(got)) out.push('received_pn');
    if (!p.proofs.some((x) => ['box', 'label', 'part', 'compare'].includes(x.kind))) out.push('received_photo');
    if (!p.check) out.push('mechanic_check');
  }
  if (!p.spec.car.vin) out.push('vin');
  if (!p.spec.pn && !order?.pn) out.push('pn');
  else if (!p.oem) out.push('oem_check');
  return out;
}

export interface CompareRow {
  k: 'requested' | 'confirmed' | 'ordered' | 'received' | 'now';
  text?: string;
  qty?: number;
  pn?: string;
  at?: string;
  by?: string;
  role?: string;
  ver?: number;
  /** Not the same as the row before that has something to compare. */
  differs?: boolean;
  photos: PartProof[];
}

/** The four records side by side, and what is asked for now. */
export function compareRows(p: PartState): CompareRow[] {
  const order = lastOrder(p);
  const got = lastGot(p);
  const conf = order ? p.confs.filter((c) => c.at <= order.at).pop() ?? p.confs[p.confs.length - 1] : p.confs[p.confs.length - 1];
  const of = (kinds: PartProof['kind'][], ver?: number) => p.proofs.filter((x) => kinds.includes(x.kind) && (ver === undefined || x.ver === ver));
  const rows: CompareRow[] = [
    { k: 'requested', text: p.first.text, at: p.first.at, by: p.first.by.name, role: p.first.by.role, ver: 1, qty: p.versions[0].spec.qty, pn: p.versions[0].spec.pn, photos: of(['old', 'place', 'damage', 'diagram', 'catalogue', 'marked'], 1) },
    conf ? { k: 'confirmed', text: conf.spec.name, qty: conf.spec.qty, pn: conf.spec.pn, at: conf.at, by: conf.by.name, role: conf.by.role, ver: conf.ver, photos: conf.ver === 1 ? [] : of(['old', 'place', 'damage', 'diagram', 'catalogue', 'marked'], conf.ver) } : { k: 'confirmed', photos: [] },
    order ? { k: 'ordered', text: order.name, qty: order.qty, pn: order.pn, at: order.at, by: order.by.name, role: order.by.role, ver: order.ver, differs: orderDiff(p).length > 0, photos: [] } : { k: 'ordered', photos: [] },
    got ? { k: 'received', text: got.name, pn: gotPn(got), at: got.at, by: got.by.name, role: got.by.role, differs: gotDiff(p).length > 0 || got.packed === 'other', photos: of(['box', 'label', 'part', 'compare']) } : { k: 'received', photos: [] },
  ];
  const against = conf?.spec ?? p.versions[0].spec;
  rows.push({ k: 'now', text: p.spec.name, qty: p.spec.qty, pn: p.spec.pn, at: p.versions[p.versions.length - 1].at, by: p.versions[p.versions.length - 1].by.name, role: p.versions[p.versions.length - 1].by.role, ver: p.ver, differs: specDiff({ ...against, car: undefined }, { ...p.spec, car: undefined }).length > 0, photos: p.ver !== 1 && p.ver !== conf?.ver ? of(['old', 'place', 'damage', 'marked'], p.ver) : [] });
  return rows;
}

/** Worth looking at: what is out of step or in dispute. */
export const disputable = (p: PartState): boolean => !!p.dispute?.open || !!(p.check && !p.check.ok) || (p.buy !== 'none' && (orderDiff(p).length > 0 || gotDiff(p).length > 0 || (!!lastOrder(p) && lastOrder(p)!.ver < p.ver)));

export { drifted, openNeeds };
