import { cleanAnswer, cleanQuestions, completeness, guideQuestions, joinQuestions } from './guide';
import { cleanSpec, markOf, nameWith, sameCar, sameName, samePnOrNew, specChanges, specDiff, specMark, vinKey, wordsOf, type SpecDiff } from './spec';
import { pnKey } from '../partNumbers';
import type {
  EvidenceKind,
  PartAnswer,
  PartCar,
  PartEvent,
  PartEventData,
  PartEventType,
  PartQuestion,
  PartSpec,
  PartState,
  PartStatus,
  PartWho,
  Shop,
  WrongCode,
} from './types';
import { WRONG_CODES } from './types';

/*
 * The part's life: its events counted into what it is now (`foldPart`), what may be done next and what it makes (`decide*`). Five things
 * are kept apart and never mixed: is it clear which part it is · did the mechanic say «yes» · is the number checked · does it fit this
 * VIN · was the received part checked. A «yes» belongs to one version: the version changed — the «yes» stays in the past.
 */

export type Draft = { t: PartEventType; ver: number; d: PartEventData };

/** A refusal the person can be told of (a code of the dictionaries), and what the server answers. */
export class PartError extends Error {
  constructor(
    public code: string,
    public status = 409,
  ) {
    super(code);
  }
}

const short = (s: unknown, n: number) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, n);

/* ---------- The fold ---------- */

export function applyEvent(p: PartState | undefined, e: PartEvent): PartState | undefined {
  const d = e.d ?? {};
  if (!p) {
    if (e.t !== 'requested' || !d.spec) return undefined;
    return {
      id: e.part,
      orderId: e.job,
      first: { text: d.text || d.spec.name, at: e.at, by: e.who, src: d.src ?? 'line', ...(d.lang ? { lang: d.lang } : {}), ...(d.english ? { english: d.english } : {}), ...(d.media?.[0] ? { voice: d.media[0] } : {}) },
      ...(d.legacy ? { legacy: true } : {}),
      versions: [{ n: 1, spec: d.spec, at: e.at, by: e.who, event: e.id, changed: [] }],
      ver: 1,
      spec: d.spec,
      ...(d.mark ? { line: d.mark } : {}),
      lineVer: d.mark ? 1 : 0,
      questions: [],
      answers: {},
      confs: [],
      orders: [],
      buy: 'none',
      gots: [],
      gotBefore: 0,
      superseded: [],
      proofs: [],
      events: [e],
    };
  }
  const n: PartState = { ...p, events: [...p.events, e] };
  const mine = { at: e.at, by: e.who, event: e.id };
  switch (e.t) {
    case 'version':
      n.ver = e.ver;
      n.spec = d.spec!;
      n.versions = [...p.versions, { n: e.ver, spec: d.spec!, ...mine, changed: d.changed ?? [], ...(d.why ? { why: d.why } : {}) }];
      if (d.mark) n.line = d.mark;
      if (!d.behind && n.line !== undefined && (d.mark || n.line === lineMark(d.spec!))) n.lineVer = e.ver;
      n.questions = [];
      n.checkedBy = undefined;
      n.checkNote = undefined;
      n.answers = Object.fromEntries(Object.entries(p.answers).filter(([k]) => d.spec!.attrs?.[k]));
      n.correction = undefined;
      n.refusal = undefined;
      if (p.buy === 'returned') n.buy = 'none';
      break;
    case 'number':
      n.spec = { ...p.spec, ...(d.pn ? { pn: d.pn } : {}), ...(d.vin ? { car: { ...p.spec.car, vin: d.vin } } : {}) };
      if (d.mark) n.line = d.mark;
      if (!d.behind) n.lineVer = p.ver;
      break;
    case 'line':
      n.line = d.mark;
      if (!d.behind) n.lineVer = p.ver;
      break;
    case 'checked':
      n.questions = d.questions ?? [];
      n.checkedBy = d.by;
      n.checkNote = d.note;
      break;
    case 'asked':
      n.asked = { ...mine, ver: e.ver, ...(d.to ? { to: d.to } : {}) };
      n.correction = undefined;
      break;
    case 'answered':
      n.answers = { ...p.answers, ...d.answers };
      n.questions = p.questions.filter((q) => !d.answers?.[q.k]);
      break;
    case 'confirmed': {
      const conf = { ver: e.ver, ...mine, how: d.how ?? 'button', spec: d.spec ?? p.spec };
      n.conf = conf;
      n.confs = [...p.confs, conf];
      n.refusal = undefined;
      n.correction = undefined;
      break;
    }
    case 'corrected':
      n.correction = { ...mine, ver: e.ver, ...(d.note ? { note: d.note } : {}), media: d.media ?? [] };
      n.conf = undefined;
      break;
    case 'rejected':
      n.refusal = { ...mine, ver: e.ver, ...(d.code ? { code: d.code } : {}), ...(d.reason ? { reason: d.reason } : {}) };
      n.conf = undefined;
      break;
    case 'oem':
      n.oem = { ok: d.ok !== false, ...mine, pn: d.pn, ...(d.source ? { source: d.source } : {}), ...(d.note ? { note: d.note } : {}) };
      break;
    case 'fitment':
      n.fit = { ok: d.ok !== false, ...mine, pn: d.pn, vin: d.vin, ...(d.source ? { source: d.source } : {}), ...(d.note ? { note: d.note } : {}) };
      break;
    case 'override':
      n.override = { ...mine, ver: e.ver, reason: d.reason ?? '' };
      break;
    case 'ordered':
      n.orders = [
        ...p.orders,
        { ...mine, ver: e.ver, name: d.name ?? p.spec.name, qty: d.qty ?? p.spec.qty, ...(d.pn ? { pn: d.pn } : {}), ...(d.kind ? { kind: d.kind } : {}), ...(d.shop ? { shop: d.shop } : {}), ...(d.unconfirmed?.length ? { unconfirmed: d.unconfirmed } : {}), src: d.src === 'line' ? 'line' : 'manager' },
      ];
      n.buy = 'ordered';
      n.gotBefore = p.gots.length;
      n.check = undefined;
      n.installed = undefined;
      n.returned = undefined;
      break;
    case 'order_off':
      n.orders = p.orders.map((o, i) => (i === p.orders.length - 1 ? { ...o, off: true } : o));
      n.buy = 'none';
      break;
    case 'got_off':
      n.gotBefore = p.gots.length;
      n.buy = lastOrder(p) ? 'ordered' : 'none';
      n.check = undefined;
      break;
    case 'received':
      n.gots = [
        ...p.gots,
        { ...mine, src: d.src === 'line' ? 'line' : 'manager', media: d.media ?? [], ...(d.name ? { name: d.name } : {}), ...(d.pn ? { pn: d.pn } : {}), ...(d.boxPn ? { boxPn: d.boxPn } : {}), ...(d.partPn ? { partPn: d.partPn } : {}), ...(d.packed ? { packed: d.packed } : {}), ...(d.note ? { note: d.note } : {}) },
      ];
      n.buy = 'received';
      n.check = undefined;
      break;
    case 'superseded':
      n.superseded = [...p.superseded, { from: d.was ?? '', to: d.pn ?? '', ...(d.source ? { source: d.source } : {}), event: e.id }];
      break;
    case 'gotcheck':
      n.check = { ok: d.ok === true, ...mine, ...(d.code ? { code: d.code as WrongCode } : {}), ...(d.note ? { note: d.note } : {}), media: d.media ?? [] };
      break;
    case 'installed':
      n.installed = mine;
      break;
    case 'returned':
      n.buy = 'returned';
      n.returned = { ...mine, ...(d.reason ? { reason: d.reason } : {}) };
      break;
    case 'removed':
      n.off = 'removed';
      break;
    case 'cancelled':
      n.off = 'cancelled';
      break;
    case 'restored':
      n.off = undefined;
      break;
    case 'dispute_opened':
      n.dispute = { open: true, ...mine, ...(d.note ? { note: d.note } : {}) };
      break;
    case 'dispute_closed':
      n.dispute = {
        ...(p.dispute ?? mine),
        open: false,
        closed: { ...mine, causes: d.causes ?? [], ...(d.note ? { note: d.note } : {}), ...(d.lossFils !== undefined ? { lossFils: d.lossFils } : {}), ...(d.minutes !== undefined ? { minutes: d.minutes } : {}) },
      };
      break;
    default:
      break;
  }
  if (d.media?.length && e.t !== 'requested') {
    const kind: EvidenceKind = d.evidence ?? (e.t === 'received' ? 'part' : e.t === 'gotcheck' ? 'compare' : 'old');
    n.proofs = [
      ...p.proofs,
      ...d.media.map((media) => ({ media, kind, ...mine, ver: e.ver, ...(d.of ? { of: d.of } : {}), ...(d.note ? { note: d.note } : {}), ...(d.q ? { q: d.q } : {}), ...(d.v ? { v: d.v } : {}), ...(d.spots?.length ? { spots: d.spots } : {}) })),
    ];
  }
  return n;
}

export function foldPart(events: PartEvent[]): PartState | undefined {
  let p: PartState | undefined;
  for (const e of events) p = applyEvent(p, e);
  return p;
}

/* ---------- The five things, each by itself ---------- */

export const openNeeds = (p: PartState): PartQuestion[] => p.questions.filter((q) => q.need && !p.answers[q.k]);
/** The mechanic's «yes» to the part as it is now. */
export const validConf = (p: PartState) => (p.conf && p.conf.ver === p.ver ? p.conf : undefined);
/** The job's line says another thing than the version the mechanic made: not taken over yet. */
export const drifted = (p: PartState): boolean => !p.off && p.lineVer !== p.ver;

export type Seal = 'none' | 'open' | 'ok' | 'bad';
export function oemSeal(p: PartState): Seal {
  const pn = pnKey(p.spec.pn);
  if (!pn) return 'none';
  return p.oem && pnKey(p.oem.pn) === pn ? (p.oem.ok ? 'ok' : 'bad') : 'open';
}
export function vinSeal(p: PartState): Seal {
  const vin = vinKey(p.spec.car.vin);
  if (!pnKey(p.spec.pn) || !vin) return 'none';
  return p.fit && vinKey(p.fit.vin) === vin && pnKey(p.fit.pn) === pnKey(p.spec.pn) ? (p.fit.ok ? 'ok' : 'bad') : 'open';
}
export const lastOrder = (p: PartState) => p.orders.filter((o) => !o.off).pop();
export function lastGot(p: PartState) {
  const now = p.gots.slice(p.gotBefore);
  if (!now.length) return undefined;
  // What the line said («received»), and what the person saw with it: one receiving.
  return now.reduce((a, b) => ({ ...a, ...b, media: [...a.media, ...b.media] }));
}

/** Its number as it came: the part's own mark first, then the box's. */
export const gotPn = (g?: { pn?: string; partPn?: string; boxPn?: string }) => g?.partPn || g?.pn || g?.boxPn;

/** One number replaced by another, by a word with its source. */
export function supersededBy(p: PartState, a?: string, b?: string): boolean {
  const x = pnKey(a);
  const y = pnKey(b);
  return p.superseded.some((s) => (pnKey(s.from) === x && pnKey(s.to) === y) || (pnKey(s.from) === y && pnKey(s.to) === x));
}

const notSuperseded = (p: PartState, diffs: SpecDiff[]) => diffs.filter((x) => !(x.field === 'pn' && supersededBy(p, x.a, x.b)));

/** What was ordered against what the mechanic said «yes» to at that time. */
export function orderDiff(p: PartState): SpecDiff[] {
  const o = lastOrder(p);
  if (!o) return [];
  const before = p.confs.filter((c) => c.at <= o.at);
  const conf = before[before.length - 1];
  if (!conf) return [];
  return notSuperseded(p, specDiff({ ...conf.spec, car: undefined }, { name: o.name, qty: o.qty, pn: o.pn }));
}
/** What came against what was ordered (nothing ordered here — against the confirmed). */
export function gotDiff(p: PartState): SpecDiff[] {
  const g = lastGot(p);
  if (!g) return [];
  const o = lastOrder(p);
  const base = o ? { name: o.name, pn: o.pn } : { name: p.spec.name, pn: p.spec.pn };
  const out = notSuperseded(p, specDiff(base, { ...(g.name ? { name: g.name } : {}), pn: gotPn(g) }));
  if (g.boxPn && g.partPn && pnKey(g.boxPn) !== pnKey(g.partPn) && !supersededBy(p, g.boxPn, g.partPn) && !out.some((x) => x.field === 'pn')) out.push({ field: 'pn', a: g.boxPn, b: g.partPn });
  return out;
}

export type PartIssue = 'drift' | 'again' | 'correction' | 'rejected' | 'changed_after_order' | 'order_differs' | 'got_differs' | 'box_differs' | 'wrong' | 'unconfirmed_order' | 'oem_bad' | 'vin_bad';

/** What is out of step, worst first. */
export function issuesOf(p: PartState): PartIssue[] {
  if (p.off || p.buy === 'returned') return [];
  const out: PartIssue[] = [];
  const o = p.buy === 'none' ? undefined : lastOrder(p);
  const got = p.buy === 'received' ? lastGot(p) : undefined;
  if (p.check && !p.check.ok) out.push('wrong');
  if (got && !p.check?.ok && gotDiff(p).length) out.push('got_differs');
  if (got?.packed === 'other' && !p.check?.ok) out.push('box_differs');
  if (o && !p.installed && notSuperseded(p, specDiff({ name: p.spec.name, qty: p.spec.qty, pn: p.spec.pn }, { name: o.name, qty: o.qty, pn: o.pn })).length) out.push(o.ver < p.ver ? 'changed_after_order' : 'order_differs');
  else if (o && !p.check?.ok && orderDiff(p).length) out.push('order_differs');
  if (o?.unconfirmed?.length && !p.check?.ok) out.push('unconfirmed_order');
  if (oemSeal(p) === 'bad') out.push('oem_bad');
  if (vinSeal(p) === 'bad') out.push('vin_bad');
  if (p.refusal && p.refusal.ver === p.ver) out.push('rejected');
  if (p.correction && p.correction.ver === p.ver) out.push('correction');
  if (drifted(p) && !untouched(p)) out.push('drift');
  if (!o && p.confs.length && !validConf(p) && !out.length) out.push('again');
  return out;
}

/** Nobody asked and nobody answered: a part from before the confirmations, with nothing made up about it. */
export const untouched = (p: PartState): boolean => !!p.legacy && !p.asked && !p.confs.length && !p.correction && !p.refusal && !p.override;

/**
 * «Order without the mechanic» while it holds: of this version, and given knowing what he said — his refusal or correction after it asks for a
 * reason again.
 */
export function overrideOf(p: PartState): PartState['override'] {
  const o = p.override;
  if (!o || o.ver !== p.ver) return undefined;
  const at = (id: string) => p.events.findIndex((e) => e.id === id);
  const said = [p.refusal, p.correction].filter((x) => x && x.ver === p.ver);
  return said.some((x) => at(x!.event) > at(o.event)) ? undefined : o;
}

export type BuyStop = 'off' | 'drift' | 'clarify' | 'rejected' | 'correction' | 'again' | 'unconfirmed' | 'oem' | 'oem_bad' | 'vin' | 'vin_bad';

/** What stands between this part and an order to a shop; empty — it may be bought. */
export function buyStops(p: PartState): BuyStop[] {
  if (p.off) return ['off'];
  if (untouched(p)) return [];
  if (overrideOf(p)) return [];
  const out: BuyStop[] = [];
  if (p.refusal && p.refusal.ver === p.ver) out.push('rejected');
  else if (p.correction && p.correction.ver === p.ver) out.push('correction');
  else if (openNeeds(p).length) out.push('clarify');
  else if (!validConf(p)) out.push(p.confs.length ? 'again' : 'unconfirmed');
  if (drifted(p)) out.push('drift');
  const oem = oemSeal(p);
  if (oem === 'bad') out.push('oem_bad');
  else if (oem === 'open') out.push('oem');
  const vin = vinSeal(p);
  if (vin === 'bad') out.push('vin_bad');
  else if (vin === 'open') out.push('vin');
  return out;
}

export function statusOf(p: PartState): PartStatus {
  if (p.off) return 'cancelled';
  if (p.buy === 'returned') return 'returned';
  if (p.check && !p.check.ok) return 'wrong';
  if (p.installed) return 'installed';
  if (p.buy === 'received') return p.check?.ok ? 'verified' : 'received';
  if (p.buy === 'ordered') return 'ordered';
  if (untouched(p)) return 'legacy';
  if (p.refusal && p.refusal.ver === p.ver) return 'rejected';
  if (p.correction && p.correction.ver === p.ver) return 'correction';
  if (openNeeds(p).length) return 'clarify';
  if (validConf(p)) {
    if (!buyStops(p).length) return 'ready';
    return oemSeal(p) === 'ok' ? 'oem' : 'confirmed';
  }
  if (p.asked || p.confs.length) return 'awaiting';
  return 'draft';
}

export const knownPct = (p: PartState) => completeness(p.questions, p.answers, !!p.checkedBy);

/* ---------- What may be done ---------- */

/** Several drafts in a row, each seeing what the one before made. */
class Run {
  out: Draft[] = [];
  constructor(
    public p: PartState | undefined,
    private who: PartWho,
  ) {}
  add(t: PartEventType, d: PartEventData, ver = this.p?.ver ?? 1): this {
    const draft: Draft = { t, ver, d };
    this.out.push(draft);
    this.p = applyEvent(this.p, { id: `~${this.out.length}`, n: 0, at: '9999', part: this.p?.id ?? '', job: this.p?.orderId ?? '', ver, t, who: this.who, d });
    return this;
  }
  /** A new version, and what its name leaves unsaid. */
  version(spec: PartSpec, src: NonNullable<PartEventData['src']>, why?: string, mark?: string, more: Pick<PartEventData, 'behind'> = {}): this {
    const p = this.p!;
    const changed = specChanges(p.spec, spec);
    this.add('version', { spec, changed, src, ...(why ? { why } : {}), ...(mark ? { mark } : {}), ...more }, p.ver + 1);
    return this.check();
  }
  check(): this {
    const p = this.p!;
    const g = guideQuestions(p.spec);
    if (g.known && !(p.checkedBy && !g.questions.length && !p.questions.length)) this.add('checked', { questions: g.questions, by: 'rules' });
    return this;
  }
}

/**
 * The mark of a line of the job: its name, quantity, number and car — not its price, seller or kind. In three pieces, so that it is seen which
 * of them changed: what it is · the number · the VIN.
 */
export const lineMark = (s: PartSpec): string => [specMark({ name: s.name, qty: s.qty, car: { id: s.car.id } }), markOf(pnKey(s.pn)), markOf(vinKey(s.car.vin))].join('.');

/** A line of the job as the server sees it. */
export interface LineSeen {
  /** The line's name first, then the other names it goes by (the same line in Russian). */
  names: string[];
  qty: number;
  unit?: string;
  pn?: string;
  car: PartCar;
  gone?: 'removed' | 'cancelled';
  bought?: 'none' | 'ordered' | 'received' | 'installed' | 'returned';
  shop?: Shop;
  kind?: string;
  reason?: string;
  legacy?: boolean;
  /** Taken from the garage's own shelf: no shop is asked. */
  stock?: boolean;
}

/** The job's line changed (or is new): what of it is an event of the part. */
export function decideLine(p: PartState | undefined, line: LineSeen, who: PartWho): Draft[] {
  const run = new Run(p, who);
  if (line.gone) {
    if (p && !p.off && p.line !== undefined) run.add(line.gone, {});
    return run.out;
  }
  const seen = cleanSpec({ name: line.names[0] ?? '', qty: line.qty, unit: line.unit, pn: line.pn, car: line.car });
  if (!seen) return [];
  const mark = lineMark(seen);
  if (!p) {
    run.add('requested', { spec: seen, text: seen.name, src: 'line', mark, ...(line.legacy ? { legacy: true } : {}) });
    if (!line.legacy) run.check();
  } else {
    if (p.off) run.add('restored', {});
    if (p.line !== mark) {
      const now = p.spec;
      const [what0, pn0, vin0] = (p.line ?? '').split('.');
      const [what1, pn1, vin1] = mark.split('.');
      const named = line.names.some((n) => sameName(n, now.name));
      if (what0 === what1) {
        // Only its number or the car's VIN is another: what the mechanic said of the part stands, and the line is as far behind him as it was.
        const behind = drifted(p) ? { behind: true } : {};
        const next: PartSpec = { ...now, car: vin0 === vin1 ? now.car : { ...now.car, ...seen.car } };
        if (pn0 !== pn1) {
          if (seen.pn) next.pn = seen.pn;
          else delete next.pn;
        }
        if (sameCar(now.car, next.car) && samePnOrNew(now.pn, next.pn)) {
          const pn = pnKey(now.pn) !== pnKey(next.pn) ? next.pn : undefined;
          const vin = vinKey(now.car.vin) !== vinKey(next.car.vin) ? next.car.vin : undefined;
          if (pn || vin) run.add('number', { ...(pn ? { pn } : {}), ...(vin ? { vin } : {}), mark, ...behind });
          else run.add('line', { mark, ...behind });
        } else run.version(next, 'line', undefined, mark, behind);
      } else if (named && now.qty === seen.qty && sameCar(now.car, seen.car) && samePnOrNew(now.pn, seen.pn)) {
        const vin = !vinKey(now.car.vin) && vinKey(seen.car.vin) ? seen.car.vin : undefined;
        const pn = pnKey(now.pn) !== pnKey(seen.pn) ? seen.pn : undefined;
        if (pn || vin) run.add('number', { ...(pn ? { pn } : {}), ...(vin ? { vin } : {}), mark });
        else run.add('line', { mark });
      } else {
        // The same thing in another place or number of pieces keeps what was said of it; another thing — starts anew.
        const same = wordsOf(now.name).what.join(' ') === wordsOf(named ? now.name : seen.name).what.join(' ');
        const attrs = same && now.attrs ? Object.fromEntries(Object.entries(now.attrs).filter(([, v]) => !wordsOf(v).spots.length || wordsOf(v).spots.every((s) => wordsOf(seen.name).spots.includes(s)))) : undefined;
        run.version({ ...seen, ...(attrs && Object.keys(attrs).length ? { attrs } : {}) }, 'line', undefined, mark);
      }
    }
  }
  const bought = line.bought ?? 'none';
  // Undone on the job: what the line itself said is taken back; what a person recorded with photos stays.
  if ((bought === 'none' || bought === 'ordered') && run.p!.buy === 'received' && !run.p!.check && run.p!.gots.slice(run.p!.gotBefore).every((g) => g.src === 'line')) run.add('got_off', {});
  if (bought === 'none' && run.p!.buy === 'ordered' && lastOrder(run.p!)?.src === 'line') run.add('order_off', {});
  const q = run.p!;
  if (line.stock) {
    if ((bought === 'received' || bought === 'installed') && (q.buy === 'none' || q.buy === 'returned')) run.add('received', { src: 'line', stock: true });
  } else if ((bought === 'ordered' || bought === 'received' || bought === 'installed') && (q.buy === 'none' || (q.buy === 'returned' && bought === 'ordered'))) orderInto(run, { name: seen.name, qty: seen.qty, pn: seen.pn, kind: line.kind, shop: line.shop, src: 'line' }, !!line.legacy && !p);
  if ((bought === 'received' || bought === 'installed') && run.p!.buy === 'ordered') run.add('received', { src: 'line' });
  if (bought === 'installed' && !run.p!.installed && run.p!.buy === 'received') run.add('installed', {});
  if (bought === 'returned' && run.p!.buy !== 'returned' && run.p!.buy !== 'none') run.add('returned', line.reason ? { reason: short(line.reason, 300) } : {});
  return run.out;
}

function orderInto(run: Run, o: Pick<PartEventData, 'name' | 'qty' | 'pn' | 'kind' | 'shop' | 'note' | 'src'>, quiet = false): void {
  const p = run.p!;
  const stops = quiet || untouched(p) ? [] : overrideOf(p) && !validConf(p) ? ['override'] : buyStops(p);
  run.add('ordered', { ...o, ...(stops.length ? { unconfirmed: stops } : {}) });
}

/** What was on the person's screen is what is here now — else they said «yes» to another thing. */
function seenNow(p: PartState | undefined, ver: unknown, mark: unknown): PartState {
  if (!p) throw new PartError('gone', 404);
  if (p.off) throw new PartError('off');
  if (Number(ver) !== p.ver || String(mark ?? '') !== specMark(p.spec)) throw new PartError('stale');
  return p;
}

function answerInto(run: Run, raw: Record<string, unknown> | undefined, src: 'mechanic' | 'manager'): void {
  const p = run.p!;
  const answers: Record<string, PartAnswer> = {};
  const asked = [...p.questions];
  for (const q of asked) {
    if (raw?.[q.k] === undefined) continue;
    const a = cleanAnswer(q, raw[q.k]);
    if (!a) throw new PartError('answer', 400);
    answers[q.k] = a;
  }
  if (!Object.keys(answers).length) return;
  const left = asked.filter((q) => !answers[q.k]);
  run.add('answered', { answers });
  let name = p.spec.name;
  let qty = p.spec.qty;
  const attrs: Record<string, string> = { ...p.spec.attrs };
  const which = asked.find((q) => q.role === 'which' && answers[q.k]);
  if (which) name = nameWith(answers[which.k].label, wordsOf(p.spec.name).spots);
  for (const q of asked) {
    const a = answers[q.k];
    if (!a) continue;
    if (q.role === 'spot') {
      const spots: string[] = a.v === 'both' ? ['BOTH'] : wordsOf(a.label).spots;
      name = nameWith(name, spots);
    }
    if (q.role === 'qty') qty = Math.max(0.1, Number(a.v) || qty);
    // Kept as said, whatever it did to the name: the same thing is not asked twice.
    attrs[q.k] = a.label;
  }
  const was = p.spec;
  const spec = cleanSpec({ ...was, name, qty, attrs })!;
  // Another part has another number: the one written for the first is not carried over.
  if (which || (!sameName(was.name, name) && was.pn)) delete spec.pn;
  run.add('version', { spec, changed: specChanges(was, spec), src }, p.ver + 1);
  // What was asked and not answered stays asked; «which one» answered — the new name may leave its own things unsaid.
  const g = guideQuestions(spec);
  const rest = which ? [] : left.filter((q) => !spec.attrs?.[q.k]);
  run.add('checked', { questions: joinQuestions(rest, g.questions, spec), by: g.known ? 'rules' : (p.checkedBy ?? 'manager') });
}

function confirmInto(run: Run, how: NonNullable<PartEventData['how']>): void {
  const p = run.p!;
  run.add('confirmed', { how, spec: p.spec, sum: specMark(p.spec), statement: STATEMENT });
}

/** The words a mechanic says «yes» with (section 5 of the owner's task): kept in the event with it. */
export const STATEMENT = 'I confirm that this is the part required for the repair of this vehicle.';

export type MechanicDo =
  | { do: 'answer' | 'confirm'; ver: number; mark: string; answers?: Record<string, unknown>; how?: 'all' }
  | { do: 'correct'; ver: number; mark: string; name?: string; spots?: string[]; qty?: number; note?: string; media?: string[] }
  | { do: 'reject'; ver: number; mark: string; code?: string; reason?: string }
  | { do: 'gotcheck'; ok: boolean; code?: string; note?: string; media?: string[] }
  | { do: 'installed' };

/** The mechanic's own word. Who they are was settled by the server before this. */
export function decideMechanic(p0: PartState | undefined, c: MechanicDo, who: PartWho): Draft[] {
  if (who.kind !== 'mechanic' || !who.id) throw new PartError('who', 403);
  if (!p0) throw new PartError('gone', 404);
  const run = new Run(p0, who);
  switch (c.do) {
    case 'answer':
    case 'confirm': {
      const p = seenNow(p0, c.ver, c.mark);
      answerInto(run, c.answers, 'mechanic');
      if (c.do === 'answer') {
        if (!run.out.length) throw new PartError('answer', 400);
        break;
      }
      if (openNeeds(run.p!).length) {
        // Something was answered and something more came of it: kept, and asked on. Nothing answered — refused.
        if (!run.out.length) throw new PartError('clarify');
        break;
      }
      if (!run.out.length && validConf(p)) break; // the same «yes» twice is one
      confirmInto(run, c.how === 'all' ? 'all' : run.out.length ? 'answer' : 'button');
      break;
    }
    case 'correct': {
      const p = seenNow(p0, c.ver, c.mark);
      const note = short(c.note, 1000);
      const media = mediaOf(c.media);
      const spots = (c.spots ?? []).filter((s) => ['FRONT', 'REAR', 'LEFT', 'RIGHT', 'UPPER', 'LOWER', 'INNER', 'OUTER', 'BOTH'].includes(s));
      let name = short(c.name, 120).toUpperCase() || p.spec.name;
      if (spots.length) {
        // The place said anew: the old one goes out of the name.
        const bare = name.split(/\s+/).filter((w) => !wordsOf(w).spots.length && !(w === 'AND' && wordsOf(name).spots.length)).join(' ');
        name = nameWith(bare || name, spots);
      }
      const spec = cleanSpec({ ...p.spec, name, qty: c.qty ?? p.spec.qty })!;
      const changed = specChanges(p.spec, spec);
      if (!changed.length && !note && !media.length) throw new PartError('empty', 400);
      run.add('corrected', { ...(note ? { note } : {}), ...(media.length ? { media, evidence: 'old' as const } : {}) });
      if (changed.length) {
        if (changed.includes('name')) {
          delete spec.pn;
          const keep = Object.entries(spec.attrs ?? {}).filter(([, v]) => !wordsOf(v).spots.length && wordsOf(p.spec.name).what.join() === wordsOf(name).what.join());
          if (keep.length) spec.attrs = Object.fromEntries(keep);
          else delete spec.attrs;
        }
        run.version(spec, 'mechanic', note || undefined);
        if (!openNeeds(run.p!).length) confirmInto(run, 'correction');
      }
      break;
    }
    case 'reject': {
      seenNow(p0, c.ver, c.mark);
      const reason = short(c.reason, 1000);
      const code = short(c.code, 24);
      if (!reason && !code) throw new PartError('reason', 400);
      run.add('rejected', { ...(code ? { code } : {}), ...(reason ? { reason } : {}) });
      break;
    }
    case 'gotcheck': {
      if (p0.buy !== 'received') throw new PartError('not_received');
      if (p0.installed) throw new PartError('installed');
      const code = WRONG_CODES.includes(c.code as WrongCode) ? c.code : undefined;
      const note = short(c.note, 1000);
      if (!c.ok && !code && !note) throw new PartError('reason', 400);
      const media = mediaOf(c.media);
      run.add('gotcheck', { ok: c.ok === true, ...(!c.ok && code ? { code } : {}), ...(note ? { note } : {}), ...(media.length ? { media } : {}) });
      break;
    }
    case 'installed':
      if (p0.installed) break;
      if (p0.buy !== 'received' || !p0.check?.ok) throw new PartError('not_checked');
      run.add('installed', {});
      break;
    default:
      throw new PartError('unknown', 400);
  }
  return run.out;
}

const mediaOf = (m: unknown): string[] => (Array.isArray(m) ? m : []).map((x) => String(x)).filter((x) => /^[A-Za-z0-9_-]{3,80}$/.test(x)).slice(0, 12);

/** A part the mechanic asks for himself: his own words, already his «yes» when they say everything. */
export function decideAdd(c: { name?: string; qty?: number; spots?: string[]; note?: string; media?: string[]; voice?: string; text?: string; lang?: string; english?: string }, car: PartCar, who: PartWho, ids: { part: string; job: string }): Draft[] {
  const name = nameWith(short(c.name, 120).toUpperCase(), c.spots ?? []);
  const spec = cleanSpec({ name, qty: c.qty, car });
  if (!spec) throw new PartError('name', 400);
  const run = new Run(undefined, who);
  run.add('requested', {
    spec,
    text: short(c.text, 2000) || spec.name,
    src: c.voice ? 'voice' : 'mechanic',
    ...(c.lang ? { lang: short(c.lang, 16) } : {}),
    ...(c.english ? { english: short(c.english, 2000) } : {}),
    ...(c.voice ? { media: [c.voice] } : {}),
  });
  if (!run.p) throw new PartError('name', 400);
  run.p = { ...run.p, id: ids.part, orderId: ids.job };
  run.check();
  const media = mediaOf(c.media);
  const note = short(c.note, 1000);
  if (media.length || note) run.add('evidence', { ...(media.length ? { media, evidence: 'old' as const } : {}), ...(note ? { note } : {}) });
  if (!openNeeds(run.p).length) confirmInto(run, c.voice ? 'voice' : 'added');
  return run.out;
}

export type ManagerDo =
  | { do: 'ask'; to?: PartWho; link?: string; until?: string }
  | { do: 'answer'; ver: number; answers: Record<string, unknown> }
  | { do: 'questions'; questions: unknown }
  | { do: 'aiCheck'; ver: number; mark: string; questions: unknown; note?: string }
  | { do: 'oem'; ok: boolean; pn: string; source?: string; note?: string; vin?: boolean; media?: string[] }
  | { do: 'override'; reason: string }
  | { do: 'order'; name?: string; qty?: number; pn?: string; kind?: string; shop?: Shop; note?: string }
  | { do: 'receive'; name?: string; boxPn?: string; partPn?: string; packed?: 'same' | 'other' | 'none'; note?: string; media?: string[]; kinds?: Record<string, EvidenceKind> }
  | { do: 'supersede'; from: string; to: string; source: string }
  | { do: 'return'; reason?: string }
  | { do: 'proof'; media: string[]; kind?: EvidenceKind; note?: string; of?: string; q?: string; v?: string; spots?: { x: number; y: number; label: string }[] }
  | { do: 'dispute'; note?: string }
  | { do: 'disputeNote'; note: string; media?: string[] }
  | { do: 'disputeClose'; causes: string[]; note?: string; lossFils?: number; minutes?: number };

const EVIDENCE = new Set<EvidenceKind>(['old', 'place', 'damage', 'diagram', 'catalogue', 'sample', 'marked', 'box', 'label', 'part', 'compare', 'voice', 'document']);
export const DISPUTE_CAUSES = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const;

/** The manager's part of it: everything but the mechanic's «yes» — there is no such command here at all. */
export function decideManager(p: PartState | undefined, c: ManagerDo, who: PartWho): Draft[] {
  if (who.kind === 'mechanic') throw new PartError('who', 403);
  if (!p) throw new PartError('gone', 404);
  const run = new Run(p, who);
  const note = 'note' in c ? short(c.note, 2000) : '';
  switch (c.do) {
    case 'ask':
      if (p.off) throw new PartError('off');
      if (!p.checkedBy) run.check();
      run.add('asked', { ...(c.to ? { to: c.to } : {}), ...(c.link ? { link: c.link } : {}), ...(c.until ? { until: c.until } : {}) });
      break;
    case 'answer':
      if (Number(c.ver) !== p.ver) throw new PartError('stale');
      answerInto(run, c.answers, 'manager');
      if (!run.out.length) throw new PartError('answer', 400);
      break;
    case 'questions':
      if (validConf(p)) throw new PartError('confirmed');
      run.add('checked', { questions: cleanQuestions(c.questions, 'manager'), by: 'manager' });
      break;
    case 'aiCheck': {
      // The AI came late: the part is another one already, or the mechanic has said «yes» — nothing is asked anew.
      if (Number(c.ver) !== p.ver || c.mark !== specMark(p.spec) || validConf(p) || p.off || p.checkedBy === 'manager') break;
      const own = p.questions;
      const more = cleanQuestions(c.questions, 'ai');
      const questions = joinQuestions(own, more, p.spec);
      if (questions.length === own.length && p.checkedBy) break;
      run.add('checked', { questions, by: 'ai', ...(note ? { note } : {}) });
      break;
    }
    case 'oem': {
      const pn = short(c.pn, 60);
      if (!pnKey(pn) || pnKey(pn) !== pnKey(p.spec.pn)) throw new PartError('stale');
      const media = mediaOf(c.media);
      run.add('oem', { ok: c.ok !== false, pn, ...(c.source ? { source: short(c.source, 60) } : {}), ...(note ? { note } : {}), ...(media.length ? { media, evidence: 'catalogue' as const } : {}) });
      if (c.vin && p.spec.car.vin) run.add('fitment', { ok: c.ok !== false, pn, vin: p.spec.car.vin, ...(c.source ? { source: short(c.source, 60) } : {}), ...(note ? { note } : {}) });
      break;
    }
    case 'override': {
      const reason = short(c.reason, 500);
      if (reason.length < 3) throw new PartError('reason', 400);
      if (p.off) throw new PartError('off');
      run.add('override', { reason, unconfirmed: buyStops(p) });
      break;
    }
    case 'order':
      if (p.buy === 'ordered') break;
      orderInto(run, { name: short(c.name, 120).toUpperCase() || p.spec.name, qty: Number(c.qty) > 0 ? Number(c.qty) : p.spec.qty, ...(c.pn || p.spec.pn ? { pn: short(c.pn, 60) || p.spec.pn } : {}), ...(c.kind ? { kind: short(c.kind, 60) } : {}), ...(c.shop ? { shop: c.shop } : {}), ...(note ? { note } : {}) });
      break;
    case 'receive': {
      if (p.installed) throw new PartError('installed');
      const media = mediaOf(c.media);
      const box = short(c.boxPn, 60);
      const own = short(c.partPn, 60);
      run.add('received', {
        src: 'manager',
        ...(c.name ? { name: short(c.name, 120).toUpperCase() } : {}),
        ...(own || box ? { pn: own || box } : {}),
        ...(box ? { boxPn: box } : {}),
        ...(own ? { partPn: own } : {}),
        ...(c.packed ? { packed: c.packed } : {}),
        ...(note ? { note } : {}),
      });
      const byKind = new Map<EvidenceKind, string[]>();
      for (const m of media) {
        const kind = c.kinds?.[m] && EVIDENCE.has(c.kinds[m]) ? c.kinds[m] : 'part';
        byKind.set(kind, [...(byKind.get(kind) ?? []), m]);
      }
      for (const [evidence, list] of byKind) run.add('evidence', { media: list, evidence });
      break;
    }
    case 'supersede':
      if (!pnKey(c.from) || !pnKey(c.to) || pnKey(c.from) === pnKey(c.to) || short(c.source, 200).length < 2) throw new PartError('source', 400);
      run.add('superseded', { was: short(c.from, 60), pn: short(c.to, 60), source: short(c.source, 200) });
      break;
    case 'return':
      if (p.buy === 'none' || p.buy === 'returned') throw new PartError('not_received');
      run.add('returned', c.reason ? { reason: short(c.reason, 300) } : {});
      break;
    case 'proof': {
      const media = mediaOf(c.media);
      if (!media.length) throw new PartError('empty', 400);
      const spots = (c.spots ?? [])
        .slice(0, 20)
        .map((s) => ({ x: Math.min(1, Math.max(0, Number(s.x) || 0)), y: Math.min(1, Math.max(0, Number(s.y) || 0)), label: short(s.label, 40).toUpperCase() }))
        .filter((s) => s.label);
      run.add('evidence', { media, evidence: c.kind && EVIDENCE.has(c.kind) ? c.kind : 'old', ...(note ? { note } : {}), ...(c.of ? { of: short(c.of, 80) } : {}), ...(c.q ? { q: short(c.q, 32) } : {}), ...(c.v ? { v: short(c.v, 60) } : {}), ...(spots.length ? { spots } : {}) });
      break;
    }
    case 'dispute':
      if (p.dispute?.open) break;
      run.add('dispute_opened', note ? { note } : {});
      break;
    case 'disputeNote': {
      const media = mediaOf(c.media);
      if (!note && !media.length) throw new PartError('empty', 400);
      run.add('dispute_note', { ...(note ? { note } : {}), ...(media.length ? { media, evidence: 'document' as const } : {}) });
      break;
    }
    case 'disputeClose': {
      if (!p.dispute?.open) throw new PartError('no_dispute');
      const causes = [...new Set((c.causes ?? []).filter((x) => (DISPUTE_CAUSES as readonly string[]).includes(x)))].sort();
      if (!causes.length) throw new PartError('cause', 400);
      const loss = Math.round(Number(c.lossFils) || 0);
      const minutes = Math.round(Number(c.minutes) || 0);
      run.add('dispute_closed', { causes, ...(note ? { note } : {}), ...(loss > 0 ? { lossFils: Math.min(loss, 100_000_000) } : {}), ...(minutes > 0 ? { minutes: Math.min(minutes, 100_000) } : {}) });
      break;
    }
    default:
      throw new PartError('unknown', 400);
  }
  return run.out;
}

/** The chain's own seal: each event with the one before it — a record changed or taken out by hand shows. */
export const sealText = (e: Omit<PartEvent, 'hash'>): string => JSON.stringify([e.id, e.n, e.at, e.part, e.job, e.ver, e.t, e.who, e.d, e.prev ?? '']);

export { markOf, specMark };
