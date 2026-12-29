import { pnKey } from '../partNumbers';
import { causesOf, type DisputeCause } from './dispute';
import { lastGot, lastOrder, openNeeds, validConf } from './state';
import { wordsOf } from './spec';
import type { PartCar, PartState } from './types';

/*
 * What the garage has learnt of its own parts: numbers it checked, names its mechanics use, what went wrong before. Only a hint beside a
 * part — never an answer given for anybody (section 7 of the owner's addition).
 */

const model = (c: PartCar) => `${(c.make ?? '').trim().toUpperCase()} ${(c.model ?? '').trim().toUpperCase()}`.trim();
const what = (name: string) => wordsOf(name).what.join(' ');

export interface PartHint {
  kind: 'issue' | 'number';
  part: string;
  orderId: string;
  at: string;
  name: string;
  pn?: string;
  causes?: DisputeCause[];
  /** This very car, or its model. */
  car: 'same' | 'model';
}

/** Earlier stories of the same kind of part: on this car, or on this model. */
export function hintsFor(p: PartState, all: PartState[]): PartHint[] {
  const mine = what(p.spec.name);
  if (!mine) return [];
  const out: PartHint[] = [];
  for (const x of all) {
    if (x.id === p.id || what(x.spec.name) !== mine) continue;
    const same = !!p.spec.car.vin && !!x.spec.car.vin && p.spec.car.vin.toUpperCase() === x.spec.car.vin.toUpperCase();
    if (!same && (!model(p.spec.car) || model(p.spec.car) !== model(x.spec.car))) continue;
    const car = same ? 'same' : 'model';
    if ((x.check && !x.check.ok) || x.dispute || x.buy === 'returned') {
      const causes = x.dispute?.closed?.causes.length ? (x.dispute.closed.causes as DisputeCause[]) : causesOf(x).map((c) => c.cause);
      out.push({ kind: 'issue', part: x.id, orderId: x.orderId, at: x.events[x.events.length - 1].at, name: x.spec.name, ...(x.spec.pn ? { pn: x.spec.pn } : {}), causes: [...new Set(causes)], car });
    } else if (x.check?.ok && x.oem?.ok && x.spec.pn && wordsOf(x.spec.name).spots.join() === wordsOf(p.spec.name).spots.join() && pnKey(x.spec.pn) !== pnKey(p.spec.pn)) {
      out.push({ kind: 'number', part: x.id, orderId: x.orderId, at: x.check.at, name: x.spec.name, pn: x.spec.pn, car });
    }
  }
  const rank = (h: PartHint) => (h.kind === 'issue' ? 0 : 2) + (h.car === 'same' ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b) || (a.at < b.at ? 1 : -1)).slice(0, 4);
}

/* ---------- The head's figures ---------- */

export type StatKey =
  | 'requests'
  | 'incomplete'
  | 'changedAfterConfirm'
  | 'changedAfterOrder'
  | 'orderMistakes'
  | 'supplierMistakes'
  | 'fitment'
  | 'returns'
  | 'overrides'
  | 'noEvidence';

export interface StatRow {
  k: StatKey;
  n: number;
  /** The very parts counted: each figure opens them. */
  parts: { id: string; orderId: string; name: string; at: string }[];
}
export interface PartStats {
  from: string;
  to: string;
  rows: StatRow[];
  people: { id: string; name: string; rows: StatRow[]; confirmMinutes?: number }[];
  lossFils: number;
  lossParts: StatRow['parts'];
  lostMinutes: number;
  confirmMinutes?: number;
  /** By their nature: the car's and the catalogue's own, mistakes, not enough on record. */
  groups: { objective: StatRow['parts']; mistakes: StatRow['parts']; unknown: StatRow['parts'] };
}

const KEYS: StatKey[] = ['requests', 'incomplete', 'changedAfterConfirm', 'changedAfterOrder', 'orderMistakes', 'supplierMistakes', 'fitment', 'returns', 'overrides', 'noEvidence'];

/** The causes a person has settled on; none settled — what the records show. */
const settled = (p: PartState): DisputeCause[] => (p.dispute?.closed ? (p.dispute.closed.causes as DisputeCause[]) : []);

export function statsOf(all: PartState[], from: string, to: string): PartStats {
  const list = all.filter((p) => !p.legacy || p.asked || p.confs.length).filter((p) => p.first.at >= from && p.first.at < to);
  const hit = (p: PartState, at?: string) => ({ id: p.id, orderId: p.orderId, name: p.spec.name, at: at ?? p.first.at });
  const count = (ps: PartState[]): StatRow[] => {
    const rows = new Map<StatKey, StatRow>(KEYS.map((k) => [k, { k, n: 0, parts: [] }]));
    const add = (k: StatKey, p: PartState, at?: string) => {
      const r = rows.get(k)!;
      r.n += 1;
      r.parts.push(hit(p, at));
    };
    for (const p of ps) {
      add('requests', p);
      if (p.events.some((e) => e.t === 'checked' && e.d.questions?.some((q) => q.need))) add('incomplete', p);
      const found = causesOf(p);
      const said = settled(p);
      const has = (c: DisputeCause) => (said.length ? said.includes(c) : found.some((f) => f.cause === c));
      const order = lastOrder(p);
      const changed = p.versions.find((v) => v.by.kind === 'mechanic' && p.confs.some((c) => c.ver < v.n && c.at <= v.at));
      if (changed) add(order && order.at <= changed.at ? 'changedAfterOrder' : 'changedAfterConfirm', p, changed.at);
      if (order && has('B')) add('orderMistakes', p, order.at);
      if (lastGot(p) && (has('C') || has('H'))) add('supplierMistakes', p, lastGot(p)!.at);
      if (has('D') || has('G')) add('fitment', p, p.check?.at);
      if (p.events.some((e) => e.t === 'returned')) add('returns', p, p.returned?.at);
      if (p.events.some((e) => e.t === 'override')) add('overrides', p, p.override?.at);
      if ((p.check && !p.check.ok) || p.dispute) if (has('F')) add('noEvidence', p);
    }
    return [...rows.values()];
  };
  const minutes = (ps: PartState[]): number | undefined => {
    const took = ps.flatMap((p) => {
      const asked = p.events.find((e) => e.t === 'asked');
      const conf = asked && p.confs.find((c) => c.at >= asked.at);
      return asked && conf ? [(Date.parse(conf.at) - Date.parse(asked.at)) / 60_000] : [];
    });
    return took.length ? Math.round(took.reduce((a, b) => a + b, 0) / took.length) : undefined;
  };
  const people = new Map<string, { id: string; name: string; ps: PartState[] }>();
  for (const p of list) {
    const who = p.confs[p.confs.length - 1]?.by ?? p.asked?.to ?? (p.first.by.kind === 'mechanic' ? p.first.by : undefined);
    if (!who?.id) continue;
    const row = people.get(who.id) ?? { id: who.id, name: who.name, ps: [] };
    row.ps.push(p);
    people.set(who.id, row);
  }
  // Losses: only what a person settled and wrote down.
  const lossy = list.filter((p) => p.dispute?.closed?.lossFils);
  const groups = { objective: [] as StatRow['parts'], mistakes: [] as StatRow['parts'], unknown: [] as StatRow['parts'] };
  for (const p of list) {
    if (!p.dispute && !(p.check && !p.check.ok)) continue;
    const said = settled(p);
    const h = hit(p, p.check?.at ?? p.dispute?.at);
    if (!said.length || said.every((c) => c === 'F')) groups.unknown.push(h);
    else if (said.every((c) => c === 'D' || c === 'G' || c === 'F')) groups.objective.push(h);
    else groups.mistakes.push(h);
  }
  return {
    from,
    to,
    rows: count(list),
    people: [...people.values()].map((x) => ({ id: x.id, name: x.name, rows: count(x.ps), ...(minutes(x.ps) !== undefined ? { confirmMinutes: minutes(x.ps) } : {}) })).sort((a, b) => b.rows[0].n - a.rows[0].n),
    lossFils: lossy.reduce((s, p) => s + p.dispute!.closed!.lossFils!, 0),
    lossParts: lossy.map((p) => hit(p, p.dispute!.closed!.at)),
    lostMinutes: list.reduce((s, p) => s + (p.dispute?.closed?.minutes ?? 0), 0),
    ...(minutes(list) !== undefined ? { confirmMinutes: minutes(list) } : {}),
    groups,
  };
}

/** The job's header: «8 parts · 5 confirmed · 2 pending · 1 to clarify». */
export function partCounts(parts: PartState[]): { all: number; confirmed: number; pending: number; clarify: number; issues: number } {
  const on = parts.filter((p) => !p.off);
  const confirmed = on.filter((p) => validConf(p)).length;
  const clarify = on.filter((p) => !validConf(p) && openNeeds(p).length > 0).length;
  return { all: on.length, confirmed, clarify, pending: on.length - confirmed - clarify, issues: on.filter((p) => (p.check && !p.check.ok) || p.dispute?.open).length };
}
