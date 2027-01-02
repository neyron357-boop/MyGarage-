import { PRODUCT } from '../../product';
import { formatDateTime } from '../dates';
import { causesOf, compareRows, disputable, missingOf, type CompareRow, type DisputeCause, type Missing } from './dispute';
import { specDiff, wordsOf, type SpecDiff } from './spec';
import { applyEvent, gotDiff, gotPn, lastGot, lastOrder, oemSeal, orderDiff, untouched, validConf, vinSeal } from './state';
import type { EvidenceKind, PartConfirm, PartEvent, PartEventType, PartGot, PartSpec, PartState, PartWho, WrongCode } from './types';

/*
 * «Parts confirmation report» (v1.133): everything the paper prints, made of the parts' events and nothing else — pdf/partsReport.tsx only
 * draws it. In English, neutral. What is not on record is said so («Not recorded», «Not verified»); an order allowed without the mechanic
 * is never called a confirmation; a part from before the confirmations has no story made up for it. The paper may leave the garage: no
 * price, cost or loss ever, sums written in notes are covered, a supplier's name — only when it is asked for.
 */

export const NOT_RECORDED = 'Not recorded';
export const NOT_VERIFIED = 'Not verified';
export const NO_IMAGE = 'Image unavailable';
export const NOT_A_FINDING = 'Based on recorded events only; not a finding of fault.';
export const WITHOUT_CONFIRMATION = 'ORDERED WITHOUT MECHANIC CONFIRMATION';
export const LEGACY = 'LEGACY / NO CONFIRMATION RECORD';

export interface ReportJob {
  number: string | number;
  /** Make, model and year in one line. */
  car?: string;
  plate?: string;
  vin?: string;
}
export interface ReportOpts {
  /** The moment of the report; none — now. */
  now?: string;
  /** Suppliers' names on the paper: only for the garage itself. */
  suppliers?: boolean;
  /** The garage's suppliers by name: covered wherever a note says them (those of these orders are known without it). */
  names?: string[];
}

/** Who, as they were then, and the event that says so. */
export interface ReportMark {
  who: string;
  role: string;
  at: string;
  /** The event's number in the garage's log. */
  n: number;
}
export type Tone = 'ok' | 'bad' | 'wait' | 'none';
export interface ReportSpec {
  name: string;
  qty: string;
  place: string;
  /** Characteristics: a question and its answer. */
  details: [question: string, answer: string][];
  pn: string;
  car: string;
}
export interface ReportConfirm extends ReportMark, ReportSpec {
  ver: number;
  /** The part is still what was confirmed. */
  current: boolean;
  method: string;
  statement: string;
}
export interface ReportCheck {
  text: string;
  tone: Tone;
  mark?: ReportMark;
  source?: string;
  note?: string;
}
export interface ReportPhoto {
  no: number;
  media: string;
  what: string;
  mark: ReportMark;
  ver: number;
  note?: string;
  /** What is marked on it. */
  labels: string[];
}
export interface ReportChange {
  label: string;
  what: string[];
  mark: ReportMark;
  why: string;
}
/** Ordered with something not done: told plainly, with who allowed it and why. */
export interface ReportWarning {
  title: string;
  lines: string[];
}
export interface ReportBuy {
  title: string;
  off?: boolean;
  order?: { ver: number; name: string; qty: string; pn: string; kind?: string; supplier?: string; note?: string; open: string[]; mark: ReportMark };
  got?: { name: string; boxPn: string; partPn: string; pn?: string; packed?: string; note?: string; mark: ReportMark };
  check?: ReportCheck;
  installed?: ReportMark;
  returned?: ReportMark & { why: string };
}
export interface ReportCompareRow {
  k: CompareRow['k'];
  label: string;
  name: string;
  qty: string;
  pn: string;
  mark?: ReportMark;
  /** «FRONT → REAR»: against what stands before it. */
  differs: string[];
  photos: number[];
}
export interface ReportDispute {
  rows: ReportCompareRow[];
  causes: { cause: DisputeCause; text: string; between?: string; events: number[] }[];
  missing: string[];
  opened?: ReportMark & { note: string };
  notes: (ReportMark & { note: string })[];
  settled?: ReportMark & { causes: string[]; note: string };
}
export interface ReportPart {
  no: number;
  id: string;
  name: string;
  ver: number;
  /** Is it confirmed. */
  state: { text: string; tone: Tone; more?: string };
  /** Where it is now: ordered, received… */
  stage: string;
  request: { text: string; english?: string; lang?: string; voice: boolean; legacy: boolean; who: string; role: string; at: string; n: number };
  now: ReportSpec;
  confirmed?: ReportConfirm;
  /** Earlier «yes»es, to earlier versions. */
  earlier: ReportConfirm[];
  /** The number the part has now was written after the mechanic’s «yes»: not what was confirmed. */
  pnAfter: boolean;
  oem: ReportCheck;
  vin: ReportCheck;
  replaced: string[];
  photos: ReportPhoto[];
  changes: ReportChange[];
  warnings: ReportWarning[];
  buys: ReportBuy[];
  dispute?: ReportDispute;
}
export interface ReportLogRow {
  n: number;
  at: string;
  part: number;
  event: string;
  who: string;
  role: string;
  method: string;
  change: string;
}
export interface PartsReport {
  title: string;
  at: string;
  job: { number: string; car: string; plate: string; vin: string };
  summary: { parts: number; confirmed: number; waiting: number; disputed: number; settled: number; rejected: number; unconfirmedOrders: number; legacy: number; off: number };
  summaryLine: string;
  parts: ReportPart[];
  log: ReportLogRow[];
  source: string;
}

/* ---------- Words ---------- */

const EVENT: Record<PartEventType, string> = {
  requested: 'Requested',
  version: 'New version',
  number: 'Number or VIN written',
  line: 'Job line updated',
  checked: 'Checked for missing details',
  asked: 'Sent to the mechanic',
  answered: 'Questions answered',
  confirmed: 'Confirmed by the mechanic',
  corrected: 'Correction by the mechanic',
  rejected: 'Rejected by the mechanic',
  oem: 'OEM number check',
  fitment: 'VIN fitment check',
  override: 'Order allowed without all checks',
  ordered: 'Ordered',
  order_off: 'Order taken back',
  received: 'Received',
  got_off: 'Receipt taken back',
  superseded: 'Number replaced by the maker',
  gotcheck: 'Received part checked',
  installed: 'Installed',
  returned: 'Returned',
  cancelled: 'Cancelled on the job',
  removed: 'Removed from the job',
  restored: 'Back on the job',
  evidence: 'Evidence added',
  dispute_opened: 'Dispute opened',
  dispute_note: 'Dispute note',
  dispute_closed: 'Dispute closed',
  link_made: 'Link made',
  link_off: 'Link closed',
  link_opened: 'Link opened',
  pin_set: 'PIN set',
  pin_reset: 'PIN reset',
  refused: 'Refused',
};
const HOW: Record<PartConfirm['how'], string> = {
  button: 'Confirm button',
  all: '“Confirm all” button',
  answer: 'By answering the questions',
  correction: 'With the mechanic’s own correction',
  voice: 'With the mechanic’s own voice request',
  added: 'With the mechanic’s own request',
};
const SRC: Record<string, string> = { line: 'Job line', mechanic: 'Mechanic’s page', voice: 'Voice', manager: 'Parts card' };
const BY: Record<string, string> = { rules: 'Garage’s rules', ai: 'AI questions', manager: 'Manager’s questions' };
const KIND: Record<EvidenceKind, string> = {
  old: 'Old part',
  place: 'Place on the car',
  damage: 'Damage',
  diagram: 'Diagram',
  catalogue: 'Catalogue',
  sample: 'Sample',
  marked: 'Marked photo',
  box: 'Box received',
  label: 'Label received',
  part: 'Part received',
  compare: 'Old and new compared',
  voice: 'Voice message',
  document: 'Document',
};
const WRONG: Record<WrongCode, string> = {
  other_part: 'another part',
  wrong_side: 'wrong side or place',
  not_fit: 'does not fit',
  box_differs: 'the box and the part inside differ',
  modified: 'the car is not in its factory configuration',
  damaged: 'damaged',
  incomplete: 'incomplete',
  other: 'other reason',
};
const PACKED = { same: 'The part inside matches the box', other: 'Another part inside the box', none: 'Came without a box' } as const;
/** What was not done when it was ordered. */
const UNDONE: Record<string, string> = {
  off: 'the part was off the job',
  drift: 'job line not yet the confirmed version',
  clarify: 'required details not answered',
  rejected: 'rejected by the mechanic',
  correction: 'mechanic’s correction not taken in',
  again: 'only an earlier version was confirmed',
  unconfirmed: 'no mechanic confirmation',
  override: 'no mechanic confirmation',
  oem: 'OEM number not verified',
  oem_bad: 'OEM number found not to match',
  vin: 'VIN fitment not verified',
  vin_bad: 'found not to fit this VIN',
};
const NO_YES = new Set(['clarify', 'rejected', 'correction', 'again', 'unconfirmed', 'override']);
export const CAUSE: Record<DisputeCause, string> = {
  A: 'The request changed after it was confirmed',
  B: 'The order differs from what was confirmed',
  C: 'The part received differs from the part ordered',
  D: 'The number as ordered does not suit this car',
  E: 'Ordered while required details were still open',
  F: 'Not enough on record to say',
  G: 'The car is not in its factory configuration',
  H: 'The box and the part inside it differ',
};
const MISSING: Record<Missing, string> = {
  confirmation: 'mechanic confirmation before the order',
  order: 'the order',
  received: 'the receipt of the part',
  received_pn: 'the number on the part received',
  received_photo: 'a photo of the part received',
  mechanic_check: 'the mechanic’s check of the part received',
  vin: 'the VIN',
  pn: 'the part number',
  oem_check: 'an OEM number check',
};
const ROW: Record<CompareRow['k'], string> = { requested: 'Requested', confirmed: 'Confirmed', ordered: 'Ordered', received: 'Received', now: 'Asked now' };
const LANG: Record<string, string> = { en: 'English', ru: 'Russian', hi: 'Hindi', ur: 'Urdu', ar: 'Arabic', tg: 'Tajik', bn: 'Bengali', ml: 'Malayalam', ta: 'Tamil' };

/* ---------- What the paper may not say ---------- */

const CURRENCY = 'AED|DHS?|DIRHAMS?|USD|درهم|дирхам\\p{L}*|дхс?';
const FIGURE = '\\d(?:[\\d.,]*\\d)?';
const SUM = new RegExp(`(?<![\\p{L}\\p{N}])(?:${CURRENCY})\\.?\\s*[:=]?\\s*${FIGURE}|(?<![\\p{L}\\p{N}-])${FIGURE}\\s*(?:(?:${CURRENCY})(?![\\p{L}\\p{N}])|/-)|\\$\\s*${FIGURE}`, 'giu');
const PRICED = /(?<![\p{L}\p{N}])((?:price|cost|paid|цен\p{L}*|стоит|стоимост\p{L}*)(?:\s+(?:is|was))?\s*[:=]?\s*)\d(?:[\d.,]*\d)?/giu;

/** A name of a person, a device or a part: a seller called «Ahmed» or «Toyota» does not take it off the paper. */
const named = (s?: string) => (s ?? '').replace(/\s+/g, ' ').trim().replace(SUM, '[amount not shown]');
/** Free words: a note, a reason, a source. */
function coverOf(parts: PartState[], o: ReportOpts): (s?: string) => string {
  const shops = o.suppliers ? [] : [...(o.names ?? []), ...parts.flatMap((p) => p.events.map((e) => e.d.shop?.name ?? ''))];
  const names = [...new Set(shops.map((x) => x.trim()).filter((x) => x.length > 2))].sort((a, b) => b.length - a.length);
  const shop = names.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${names.map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')).join('|')})(?![\\p{L}\\p{N}])`, 'giu') : undefined;
  return (s) => {
    const text = (s ?? '').replace(/\s+/g, ' ').trim();
    const bare = text.replace(SUM, '[amount not shown]').replace(PRICED, '$1[amount not shown]');
    return shop ? bare.replace(shop, '[supplier not shown]') : bare;
  };
}

/* ---------- The report ---------- */

const orNone = (s?: string) => s || NOT_RECORDED;
const list = (xs: string[]) => xs.join(', ');
/** «BOTH BUSHES» is not both sides of the car: only what the name says of the place. */
const placeOf = (name: string) => wordsOf(name.replace(/\bBOTH\b(?!\s+SIDES?\b|\s*$)/gi, ' ')).spots;
const stop = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
const capital = (s: string) => s.replace(/^./u, (c) => c.toUpperCase());

/** The part before and after each of its events. */
function walk(p: PartState): { e: PartEvent; was?: PartState; is: PartState }[] {
  const out: { e: PartEvent; was?: PartState; is: PartState }[] = [];
  let was: PartState | undefined;
  for (const e of p.events) {
    const is = applyEvent(was, e);
    if (!is) continue;
    out.push({ e, was, is });
    was = is;
  }
  return out;
}

export function buildPartsReport(parts: PartState[], job: ReportJob, opts: ReportOpts = {}): PartsReport {
  const say = coverOf(parts, opts);
  const numbers = new Map(parts.flatMap((p) => p.events.map((e) => [e.id, e.n] as const)));
  const at = (iso: string) => orNone(formatDateTime(iso));
  const roleOf = (w: PartWho) => orNone(w.role || (w.kind === 'app' ? 'App' : ''));
  const mark = (x: { by: PartWho; at: string; event: string }): ReportMark => ({ who: orNone(named(x.by.name)), role: roleOf(x.by), at: at(x.at), n: numbers.get(x.event) ?? 0 });
  const markOf = (e: PartEvent) => mark({ by: e.who, at: e.at, event: e.id });
  const qty = (n?: number, unit?: string) => (n === undefined ? NOT_RECORDED : `${n}${unit ? ` ${unit}` : ''}`);
  const carText = (c?: PartSpec['car']) => orNone(c?.vin ? `VIN ${c.vin}` : c?.plate ? `Plate ${c.plate}` : '');

  const partOf = (p: PartState, no: number): { part: ReportPart; log: ReportLogRow[]; unconfirmed: boolean } => {
    const steps = walk(p);
    const byId = new Map(p.events.map((e) => [e.id, e]));
    const asked = new Map(p.events.flatMap((e) => (e.d.questions ?? []).map((q) => [q.k, q.label] as const)));
    const question = (k: string) => say(asked.get(k)) || capital(k.replace(/_/g, ' '));
    const answers = (a?: Record<string, string>): [string, string][] => Object.entries(a ?? {}).map(([k, v]) => [question(k), say(v)]);
    const specOf = (s: PartSpec): ReportSpec => ({ name: named(s.name), qty: qty(s.qty, s.unit), place: orNone(list(placeOf(s.name))), details: answers(s.attrs), pn: orNone(s.pn), car: carText(s.car) });
    // Taken into the records with its order already made: when and by whom that was, nobody wrote down.
    const before = (x: { at: string }) => !!p.legacy && x.at === p.first.at;
    const past = (x: { by: PartWho; at: string; event: string }): ReportMark => (before(x) ? { who: NOT_RECORDED, role: NOT_RECORDED, at: `before ${at(x.at)}`, n: numbers.get(x.event) ?? 0 } : mark(x));

    /* The «yes» and what it was said to. */
    const valid = validConf(p);
    const legacy = untouched(p);
    const confirm = (c: PartConfirm): ReportConfirm => ({
      ...mark(c),
      ...specOf(c.spec),
      ver: c.ver,
      current: c === valid,
      method: [HOW[c.how], c.by.via && named(c.by.via)].filter(Boolean).join(', '),
      statement: orNone(byId.get(c.event)?.d.statement),
    });
    const confs = p.confs.map(confirm);
    const last = p.confs[p.confs.length - 1];
    const waiting = p.asked ? `Sent to ${orNone(named(p.asked.to?.name))}, ${at(p.asked.at)}` : 'Not sent to a mechanic';
    const state: ReportPart['state'] = legacy
      ? { text: LEGACY, tone: 'none' }
      : valid
        ? { text: 'CONFIRMED BY THE MECHANIC', tone: 'ok' }
        : p.refusal && p.refusal.ver === p.ver
          ? { text: 'REJECTED BY THE MECHANIC', tone: 'bad' }
          : p.correction && p.correction.ver === p.ver
            ? { text: 'NOT CONFIRMED: CORRECTION ASKED', tone: 'wait' }
            : last && last.ver !== p.ver
              ? { text: 'NOT CONFIRMED IN ITS PRESENT VERSION', tone: 'wait', more: `Version ${last.ver} was confirmed; the part is now version ${p.ver}` }
              : { text: 'NOT CONFIRMED', tone: 'wait', more: last ? 'The mechanic’s earlier confirmation was taken back by the mechanic' : waiting };

    /* Its number and the car. */
    const seal = (kind: 'oem' | 'vin'): ReportCheck => {
      const s = kind === 'oem' ? oemSeal(p) : vinSeal(p);
      const x = kind === 'oem' ? p.oem : p.fit;
      if ((s !== 'ok' && s !== 'bad') || !x) return { text: NOT_VERIFIED, tone: 'none' };
      const good = s === 'ok';
      const text = kind === 'oem' ? (good ? 'Checked: matches' : 'Checked: does NOT match') : good ? `Checked: fits VIN ${x.vin}` : `Checked: does NOT fit VIN ${x.vin}`;
      return { text, tone: good ? 'ok' : 'bad', mark: mark(x), source: orNone(say(x.source)), ...(x.note ? { note: say(x.note) } : {}) };
    };

    /* Its photos: a voice is not one. */
    const photos = p.proofs
      .filter((x) => x.kind !== 'voice')
      .map((x, i): ReportPhoto => ({ no: i + 1, media: x.media, what: KIND[x.kind] ?? 'Photo', mark: mark(x), ver: x.ver, ...(x.note ? { note: say(x.note) } : {}), labels: (x.spots ?? []).map((s) => say(s.label)).filter(Boolean) }));
    const photoNo = new Map(photos.map((x) => [x.media, x.no]));

    /* From what to what. */
    const diff = (a: PartSpec, b: PartSpec): string[] => {
      const keys = [...new Set([...Object.keys(a.attrs ?? {}), ...Object.keys(b.attrs ?? {})])];
      const none = 'none';
      return [
        ...(a.name !== b.name ? [`Part: ${named(a.name)} → ${named(b.name)}`] : []),
        ...(a.qty !== b.qty ? [`Quantity: ${qty(a.qty)} → ${qty(b.qty)}`] : []),
        ...((a.pn ?? '') !== (b.pn ?? '') ? [`Number: ${a.pn ?? none} → ${b.pn ?? none}`] : []),
        ...keys.filter((k) => a.attrs?.[k] !== b.attrs?.[k]).map((k) => `${question(k)} ${say(a.attrs?.[k]) || none} → ${say(b.attrs?.[k]) || none}`),
        ...((a.car.vin ?? '') !== (b.car.vin ?? '') ? [`VIN: ${a.car.vin ?? none} → ${b.car.vin ?? none}`] : a.car.id !== b.car.id ? [`Car: ${carText(a.car)} → ${carText(b.car)}`] : []),
      ];
    };
    const answered = (e?: PartEvent) => Object.entries(e?.d.answers ?? {}).map(([k, v]) => `${question(k)} ${say(v.label)}`).join('; ');
    const refused = (e: PartEvent) => [e.d.code && capital(e.d.code.replace(/_/g, ' ')), say(e.d.reason)].filter(Boolean).join(': ');
    const changes = steps.flatMap(({ e, was, is }, i): ReportChange[] => {
      const from = steps[i - 1]?.e;
      const first = `${named(is.spec.name)}, quantity ${qty(is.spec.qty, is.spec.unit)}, number ${is.spec.pn ?? 'none'}`;
      if (e.t === 'requested') return [{ label: 'Version 1', what: [first], mark: past({ by: e.who, at: e.at, event: e.id }), why: p.legacy ? 'On the job before confirmations began' : 'First request' }];
      if (e.t === 'version') return [{ label: `Version ${e.ver}`, what: diff(was!.spec, is.spec), mark: markOf(e), why: orNone(say(e.d.why) || (from?.t === 'answered' && from.at === e.at ? `Answer: ${answered(from)}` : '')) }];
      if (e.t === 'number') return [{ label: `Version ${e.ver}, number`, what: diff(was!.spec, is.spec), mark: markOf(e), why: 'Written in; the version stays' }];
      if (e.t === 'corrected' && steps[i + 1]?.e.t !== 'version') return [{ label: `Version ${e.ver}, correction`, what: ['Correction in words, the part not changed yet'], mark: markOf(e), why: orNone(say(e.d.note) || (e.d.media?.length ? 'See the photo' : '')) }];
      if (e.t === 'rejected') return [{ label: `Version ${e.ver}, rejected`, what: ['Rejected by the mechanic'], mark: markOf(e), why: orNone(refused(e)) }];
      return [];
    });

    /* Each time it was bought: ordered, received, checked. */
    interface Buy {
      order?: PartEvent;
      off?: boolean;
      gots: PartGot[];
      check?: PartState['check'];
      installed?: PartEvent;
      returned?: PartEvent;
    }
    const cycles: Buy[] = [];
    const cycle = () => cycles[cycles.length - 1] ?? (cycles.push({ gots: [] }), cycles[0]);
    for (const { e, is } of steps) {
      if (e.t === 'ordered') cycles.push({ order: e, gots: [] });
      else if (e.t === 'order_off') cycle().off = true;
      else if (e.t === 'received') cycle().gots.push(is.gots[is.gots.length - 1]);
      else if (e.t === 'got_off') {
        cycle().gots = [];
        cycle().check = undefined;
      } else if (e.t === 'gotcheck') cycle().check = is.check;
      else if (e.t === 'installed') cycle().installed = e;
      else if (e.t === 'returned') cycle().returned = e;
    }
    const ev = (e: PartEvent) => past({ by: e.who, at: e.at, event: e.id });
    const warnings: ReportWarning[] = [];
    const used = new Set<string>();
    const overrides = p.events.filter((e) => e.t === 'override');
    const lacks = (codes?: string[]) => [...new Set((codes ?? []).map((c) => UNDONE[c] ?? c))];
    const allowed = (e: PartEvent) => {
      const m = markOf(e);
      return `Allowed by ${m.who} (${m.role}), ${m.at}. Reason: ${stop(orNone(say(e.d.reason)))}`;
    };
    const buys = cycles.map((c, i): ReportBuy => {
      const o = c.order;
      if (o) {
        const over = [...overrides].reverse().find((e) => e.ver === o.ver && e.n < o.n);
        const noYes = !!o.d.unconfirmed?.some((x) => NO_YES.has(x));
        // Allowed, and then done in time after all: not missing any more.
        const inTime = (code: string) => {
          const between = p.events.filter((e) => over && e.n > over.n && e.n < o.n && e.ver === o.ver);
          return NO_YES.has(code) ? !noYes && between.some((e) => e.t === 'confirmed') : between.some((e) => e.d.ok === true && ((code.startsWith('oem') && e.t === 'oem') || (code.startsWith('vin') && e.t === 'fitment')));
        };
        const missed = lacks([...(over?.d.unconfirmed ?? []).filter((x) => !inTime(x)), ...(o.d.unconfirmed ?? [])]);
        if (over) used.add(over.id);
        if (over && !missed.length) warnings.push({ title: 'ORDER ALLOWED BEFORE ALL CHECKS WERE DONE', lines: [allowed(over), `They were done before the order (${at(o.at)}).`] });
        else if (noYes || over) {
          const m = markOf(o);
          const later = noYes ? p.confs.find((x) => x.at >= o.at) : undefined;
          warnings.push({
            title: noYes ? WITHOUT_CONFIRMATION : 'ORDERED BEFORE ALL CHECKS WERE DONE',
            lines: [
              `Ordered by ${m.who} (${m.role}), ${m.at}${c.off ? ' (order taken back later)' : ''}.`,
              over ? allowed(over) : `Reason: ${NOT_RECORDED}.`,
              `At that time: ${list(missed)}.`,
              ...(later ? [`The mechanic’s own confirmation came after the order: version ${later.ver}, ${at(later.at)}.`] : []),
            ],
          });
        }
      }
      const g = c.gots.length ? c.gots.reduce((a, b) => ({ ...a, ...b, media: [...a.media, ...b.media] })) : undefined;
      const shop = o?.d.shop?.name;
      return {
        title: cycles.length > 1 ? `Purchase ${i + 1} of ${cycles.length}` : '',
        ...(c.off ? { off: true } : {}),
        ...(o ? { order: { ver: o.ver, name: named(o.d.name ?? NOT_RECORDED), qty: qty(o.d.qty), pn: orNone(o.d.pn), ...(o.d.kind ? { kind: say(o.d.kind) } : {}), ...(opts.suppliers ? { supplier: orNone(shop) } : {}), ...(o.d.note ? { note: say(o.d.note) } : {}), open: lacks(o.d.unconfirmed), mark: ev(o) } } : {}),
        ...(g ? { got: { name: orNone(named(g.name)), boxPn: orNone(g.boxPn), partPn: orNone(g.partPn), ...(g.pn && !g.partPn && !g.boxPn ? { pn: g.pn } : {}), ...(g.packed ? { packed: PACKED[g.packed] } : {}), ...(g.note ? { note: say(g.note) } : {}), mark: past(g) } } : {}),
        ...(c.check
          ? { check: { text: c.check.ok ? 'Right part' : `WRONG PART${c.check.code ? `: ${WRONG[c.check.code]}` : ''}`, tone: c.check.ok ? ('ok' as const) : ('bad' as const), mark: mark(c.check), ...(c.check.note ? { note: say(c.check.note) } : {}) } }
          : g
            ? { check: { text: 'Not checked by the mechanic', tone: 'none' as const } }
            : {}),
        ...(c.installed ? { installed: ev(c.installed) } : {}),
        ...(c.returned ? { returned: { ...ev(c.returned), why: orNone(say(c.returned.d.reason)) } } : {}),
      };
    });
    for (const e of overrides)
      if (!used.has(e.id)) {
        const noYes = !!e.d.unconfirmed?.some((x) => NO_YES.has(x));
        warnings.push({ title: noYes ? 'ORDER ALLOWED WITHOUT MECHANIC CONFIRMATION' : 'ORDER ALLOWED BEFORE ALL CHECKS WERE DONE', lines: [allowed(e), ...(lacks(e.d.unconfirmed).length ? [`At that time: ${list(lacks(e.d.unconfirmed))}.`] : []), 'No order for this version is on record.'] });
      }

    /* The records side by side. */
    let dispute: ReportDispute | undefined;
    if (disputable(p) || p.dispute) {
      const got = lastGot(p);
      const arrows = (d: SpecDiff[]) => d.map((x) => named(`${x.a} → ${x.b}`));
      const raw = compareRows(p);
      const against = raw[1];
      const order = lastOrder(p);
      const rows = raw.map((r): ReportCompareRow => {
        const e = r.k === 'requested' ? p.versions[0].event : r.k === 'confirmed' ? p.confs.find((c) => c.at === r.at && c.ver === r.ver)?.event : r.k === 'now' ? p.versions[p.versions.length - 1].event : r.k === 'ordered' ? order?.event : got?.event;
        const by = e ? byId.get(e) : undefined;
        const differs =
          r.k === 'ordered' ? orderDiff(p) : r.k === 'received' ? gotDiff(p) : r.k === 'now' ? specDiff({ name: against.text ?? p.versions[0].spec.name, qty: against.qty ?? p.versions[0].spec.qty, pn: against.text ? against.pn : p.versions[0].spec.pn }, { ...p.spec, car: undefined }) : [];
        return {
          k: r.k,
          label: r.k === 'confirmed' && order && r.at && r.at > order.at ? 'Confirmed after the order' : ROW[r.k],
          // The name on what came is only what somebody wrote of it, never the ordered one.
          name: r.k === 'received' ? orNone(named(got?.name)) : r.k === 'confirmed' && !r.at ? 'Not confirmed' : orNone(r.k === 'requested' && r.text !== p.versions[0].spec.name ? say(r.text) : named(r.text)),
          qty: qty(r.qty),
          pn: r.k === 'received' && got?.boxPn && got.partPn && got.boxPn !== got.partPn ? `Box: ${got.boxPn} Part: ${got.partPn}` : orNone(r.k === 'received' ? gotPn(got) : r.pn),
          ...(by ? { mark: past({ by: by.who, at: by.at, event: by.id }) } : {}),
          differs: arrows(differs),
          photos: r.photos.map((x) => photoNo.get(x.media)).filter((x): x is number => !!x),
        };
      });
      const closed = p.dispute?.closed;
      dispute = {
        rows,
        causes: causesOf(p).map((c) => ({ cause: c.cause, text: CAUSE[c.cause], ...(c.a && c.b ? { between: named(`${c.a} → ${c.b}`) } : c.a ? { between: named(c.a) } : {}), events: [...new Set(c.events.map((id) => numbers.get(id)).filter((n): n is number => !!n))].sort((a, b) => a - b) })),
        missing: missingOf(p).map((m) => MISSING[m]),
        ...(p.dispute && byId.get(p.dispute.event)?.t === 'dispute_opened' ? { opened: { ...mark(p.dispute), note: orNone(say(p.dispute.note)) } } : {}),
        notes: p.events.filter((e) => e.t === 'dispute_note').map((e) => ({ ...markOf(e), note: say(e.d.note) || 'Photo added' })),
        ...(closed ? { settled: { ...mark(closed), causes: closed.causes.map((c) => CAUSE[c as DisputeCause] ?? c), note: orNone(say(closed.note)) } } : {}),
      };
    }

    const stage = p.off ? (p.off === 'removed' ? 'Removed from the job' : 'Cancelled on the job') : p.buy === 'returned' ? 'Returned' : p.check && !p.check.ok ? 'Wrong part received' : p.installed ? 'Installed' : p.buy === 'received' ? (p.check?.ok ? 'Received, checked by the mechanic' : 'Received, not checked by the mechanic') : p.buy === 'ordered' ? 'Ordered' : 'Not ordered';

    /* Every event of it, in a line each. */
    const log = steps.map(({ e, was, is }): ReportLogRow => {
      const d = e.d;
      const source = d.source ? `against ${say(d.source)}` : '';
      const files = d.media?.length ? `${d.media.length} ${d.media.length > 1 ? 'files' : 'file'}` : '';
      const ordered = [named(d.name), d.qty !== undefined ? `quantity ${d.qty}` : '', d.pn, say(d.kind), opts.suppliers ? d.shop?.name : ''];
      const numbersCame = [d.boxPn && `box ${d.boxPn}`, d.partPn && `part ${d.partPn}`, !d.boxPn && !d.partPn && d.pn, d.packed && PACKED[d.packed]];
      const what: (string | false | undefined)[] =
        e.t === 'requested'
          ? [d.legacy ? 'Already on the job when confirmations began' : d.text !== d.spec?.name && `“${say(d.text)}”`, `${named(d.spec?.name)}, quantity ${qty(d.spec?.qty)}`, d.spec?.pn]
          : e.t === 'version' || e.t === 'number'
            ? [...diff(was!.spec, is.spec), d.why && `Why: ${say(d.why)}`]
            : e.t === 'line'
              ? ['The job’s line agrees with the part']
              : e.t === 'checked'
                ? [d.questions?.length ? `To ask: ${d.questions.map((q) => say(q.label)).join(' ')}` : 'Nothing to ask']
                : e.t === 'asked'
                  ? [`To ${orNone(named(d.to?.name))}`, d.until && `until ${at(d.until)}`]
                  : e.t === 'answered'
                    ? [answered(e)]
                    : e.t === 'confirmed'
                      ? [`Version ${e.ver}: ${named(d.spec?.name)}, quantity ${qty(d.spec?.qty)}`, d.spec?.pn]
                      : e.t === 'rejected'
                        ? [refused(e)]
                        : e.t === 'oem'
                          ? [d.pn, d.ok === false ? 'does NOT match' : 'matches', source]
                          : e.t === 'fitment'
                            ? [d.pn, d.ok === false ? `does NOT fit VIN ${d.vin}` : `fits VIN ${d.vin}`, source]
                            : e.t === 'override'
                              ? [`Reason: ${orNone(say(d.reason))}`, lacks(d.unconfirmed).length > 0 && `not done: ${list(lacks(d.unconfirmed))}`]
                              : e.t === 'ordered'
                                ? [...ordered, lacks(d.unconfirmed).length > 0 && `not done: ${list(lacks(d.unconfirmed))}`]
                                : e.t === 'received'
                                  ? [named(d.name), ...numbersCame]
                                  : e.t === 'superseded'
                                    ? [`${orNone(d.was)} → ${orNone(d.pn)}`, `source: ${orNone(say(d.source))}`]
                                    : e.t === 'gotcheck'
                                      ? [d.ok ? 'Right part' : 'WRONG PART', d.code && WRONG[d.code as WrongCode]]
                                      : e.t === 'returned'
                                        ? [say(d.reason)]
                                        : e.t === 'dispute_closed'
                                          ? [`Cause: ${list((d.causes ?? []).map((c) => CAUSE[c as DisputeCause] ?? c)) || NOT_RECORDED}`]
                                          : [];
      const how = e.t === 'confirmed' ? HOW[d.how ?? 'button'] : e.t === 'checked' && d.by ? BY[d.by] : d.src ? SRC[d.src] : '';
      const kind = e.t === 'evidence' && d.evidence ? KIND[d.evidence] : '';
      const change = [...what, kind, files, d.note && say(d.note)].filter(Boolean).join(' · ');
      return { n: e.n, at: at(e.at), part: no, event: e.t === 'override' && d.unconfirmed?.some((x) => NO_YES.has(x)) ? 'Order allowed without mechanic confirmation' : (EVENT[e.t] ?? e.t), who: orNone(named(e.who.name)), role: roleOf(e.who), method: orNone([how, named(e.who.via)].filter(Boolean).join(', ') || (e.who.kind === 'app' ? 'Automatic' : '')), change: change || '—' };
    });

    const f = p.first;
    const first = numbers.get(p.versions[0].event) ?? 0;
    return {
      part: {
        no,
        id: p.id,
        name: named(p.spec.name),
        ver: p.ver,
        state,
        stage,
        request: { text: f.text === p.versions[0].spec.name ? named(f.text) : say(f.text), ...(f.english && f.english !== f.text ? { english: say(f.english) } : {}), ...(f.lang && f.lang !== 'en' ? { lang: LANG[f.lang] ?? f.lang } : {}), voice: !!f.voice, legacy: !!p.legacy, ...(p.legacy ? { who: NOT_RECORDED, role: NOT_RECORDED, at: `before ${at(f.at)}`, n: first } : { ...mark({ by: f.by, at: f.at, event: p.versions[0].event }) }) },
        now: specOf(p.spec),
        ...(confs.length ? { confirmed: confs[confs.length - 1] } : {}),
        earlier: confs.slice(0, -1),
        pnAfter: !!valid && !!p.spec.pn && !valid.spec.pn,
        oem: seal('oem'),
        vin: seal('vin'),
        replaced: p.superseded.map((x) => {
          const m = markOf(byId.get(x.event)!);
          return `${x.from} replaced by ${x.to}. Source: ${orNone(say(x.source))}. ${m.who} (${m.role}), ${m.at}`;
        }),
        photos,
        changes,
        warnings,
        buys,
        ...(dispute ? { dispute } : {}),
      },
      log,
      unconfirmed: warnings.some((w) => w.title === WITHOUT_CONFIRMATION),
    };
  };

  const made = parts.map((p, i) => ({ p, ...partOf(p, i + 1) }));
  const sum: PartsReport['summary'] = { parts: parts.length, confirmed: 0, waiting: 0, disputed: 0, settled: 0, rejected: 0, unconfirmedOrders: 0, legacy: 0, off: 0 };
  for (const { p, part, unconfirmed } of made) {
    // Each part once; the open disputes and the orders without a «yes» are told beside.
    if (p.off) sum.off += 1;
    else if (untouched(p)) sum.legacy += 1;
    else if (validConf(p)) sum.confirmed += 1;
    else if (part.state.tone === 'bad') sum.rejected += 1;
    else sum.waiting += 1;
    // A part found wrong is in dispute until it is given back or the dispute is closed.
    if (p.dispute && !p.dispute.open) sum.settled += 1;
    else if (!p.off && (p.dispute?.open || (p.check && !p.check.ok && p.buy !== 'returned'))) sum.disputed += 1;
    if (unconfirmed) sum.unconfirmedOrders += 1;
  }
  const log = made.flatMap((x) => x.log).sort((a, b) => a.n - b.n);
  const some = (n: number, text: string) => (n ? [`${n} ${text}`] : []);
  return {
    title: 'PARTS CONFIRMATION REPORT',
    at: at(opts.now ?? new Date().toISOString()),
    job: { number: String(job.number), car: orNone(job.car?.trim()), plate: orNone(job.plate?.trim()), vin: orNone(job.vin?.trim()) },
    summary: sum,
    summaryLine: [
      `${sum.parts} ${sum.parts === 1 ? 'part' : 'parts'}`,
      `${sum.confirmed} confirmed`,
      `${sum.waiting} waiting`,
      `${sum.disputed} disputed`,
      ...some(sum.settled, 'dispute closed'),
      ...some(sum.rejected, 'rejected'),
      ...some(sum.unconfirmedOrders, 'ordered without mechanic confirmation'),
      ...some(sum.legacy, 'with no confirmation record'),
      ...some(sum.off, 'off the job'),
    ].join(' · '),
    parts: made.map((x) => x.part),
    log,
    source: log.length ? `Source: ${PRODUCT.name} append-only event log, events ${log[0].n}–${log[log.length - 1].n}` : `Source: ${PRODUCT.name} append-only event log, no events`,
  };
}
