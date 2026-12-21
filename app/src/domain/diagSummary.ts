import { dubaiDate, dubaiTime } from './dates';
import { carOf, codesByKey, compareDiags, diagCar, diagTime, dtcKeyIn, dtcState, earlierOf, mileageOf, seenBefore, type DtcState, type MileageRead, type ScanComparison } from './scanDiag';
import type { ScanDiag, ScanDtc, ScanSystem } from './types';

/*
 * The AI Diagnostic Summary of one scanner session (v1.105, the owner: «после разбора отдельных кодов автоматически строить AI
 * Diagnostic Summary по всей диагностике… вероятные первопричины, связи между кодами, возможные следствия, независимые неисправности и
 * порядок проверок… не советуй менять всё подряд… AI Recommended Parts… процент не является подтверждением покупки или замены; при
 * слабых основаниях — N/A»). What goes to the garage's AI (`diagInput`: the car, the VIN, the mileage with its unit or «unknown», the
 * units, every code with its unit, LAUNCH's words and status as written, the comparison with the car's earlier scan and its history)
 * and what the app takes of the answer (`diagSummaryOf`): the codes only by the keys it sent, a part number never, «Возможна замена»
 * only when the answer stands on the codes, a weak percentage — N/A. Pure functions; the question — services/diagSummary.ts.
 */

/** The question's own version: a new rule of the input — a new answer (the device's and the server's keys change with it). */
export const DIAG_V = 1;
/** At most this many codes go to the AI (the rest — said as a number): a session of 126 codes is still one question. */
export const DIAG_MAX_CODES = 150;

export type DiagLang = 'en' | 'ru';
export const diagLangOf = (x?: string | null): DiagLang => (x === 'ru' ? 'ru' : 'en');

export interface DiagCodeIn {
  /** c1, c2… — how the answer names it. */
  key: string;
  code: string;
  unit: string;
  text: string;
  /** LAUNCH's status as written ('' — none, never «active» by itself). */
  status: string;
  /** What the app reads in it (`dtcState`): «unknown» — not said. */
  state: DtcState;
  /** In how many of the car's earlier scans it was. */
  seenBefore: number;
}

export interface DiagInput {
  v: number;
  car: string;
  vin: string;
  mileage: string;
  date: string;
  units: string[];
  codes: DiagCodeIn[];
  /** Codes past DIAG_MAX_CODES (not sent, only counted). */
  more: number;
  comparison: null | {
    before: string;
    beforeUnits: number;
    new: string[];
    persistent: string[];
    returned: string[];
    statusChanged: { key: string; before: string; after: string }[];
    firstRead: string[];
    notDetectedAgain: { code: string; unit: string; text: string }[];
    unitsNotChecked: string[];
  };
  history: { date: string; codes: number; units: number }[];
}

const clip = (x: unknown, max: number) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const when = (d: ScanDiag) => {
  const t = diagTime(d);
  if (!t) return '';
  const iso = new Date(t).toISOString();
  return `${dubaiDate(iso)} ${dubaiTime(iso)}`;
};
const unitName = (s?: ScanSystem) => clip(s?.name ?? s?.nameId ?? '', 80);

/** «402954 km», «402954 (unit unknown)», «unknown» — never a number LAUNCH did not read (16777215, 0). */
export function mileageWords(m: MileageRead): string {
  if (m.doubt || m.value === undefined) return 'unknown';
  return m.unit === 'unknown' ? `${m.value} (unit unknown)` : `${m.value} ${m.unit}`;
}

/** The session as the AI is asked about it, with its comparison against `before` (the car's nearest earlier scan by default). */
export function diagInput(d: ScanDiag, others: ScanDiag[], unit: MileageRead['unit'], before?: ScanDiag): DiagInput {
  const car = diagCar(d);
  const raw = carOf(d);
  const units = new Map(d.systems.map((s) => [s.id, s]));
  const earlier = earlierOf(d, others);
  const seen = seenBefore(earlier);
  const all = [...codesByKey(d).entries()];
  const keyOf = new Map<string, string>();
  const codes: DiagCodeIn[] = all.slice(0, DIAG_MAX_CODES).map(([k, x], i) => {
    const key = `c${i + 1}`;
    keyOf.set(k, key);
    return {
      key,
      code: (x.code ?? '').trim().toUpperCase().slice(0, 24),
      unit: x.unknownSystem ? 'Unknown system' : unitName(units.get(x.systemId)),
      text: clip(x.description, 200),
      status: clip(x.status, 80),
      state: dtcState(x.status),
      seenBefore: seen.get(k) ?? 0,
    };
  });
  const base = before ?? earlier[0];
  let comparison: DiagInput['comparison'] = null;
  if (base) {
    const c = compareDiags(base, d, earlier);
    const keys = (xs: ScanDtc[]) => xs.map((x) => keyOf.get(dtcKeyIn(x, units)) ?? '').filter(Boolean);
    const unitsB = new Map(base.systems.map((s) => [s.id, s]));
    comparison = {
      before: when(base),
      beforeUnits: base.systems.length,
      new: keys(c.new),
      persistent: keys(c.persistent),
      returned: keys(c.returned),
      statusChanged: c.statusChanged.map((x) => ({ key: keyOf.get(dtcKeyIn(x.after, units)) ?? '', before: clip(x.before.status, 80), after: clip(x.after.status, 80) })).filter((x) => x.key),
      firstRead: keys(c.firstRead),
      notDetectedAgain: c.noLongerDetected.slice(0, 80).map((x) => ({ code: (x.code ?? '').trim().toUpperCase(), unit: x.unknownSystem ? 'Unknown system' : unitName(unitsB.get(x.systemId)), text: clip(x.description, 120) })),
      unitsNotChecked: c.unitsNotTested.map(unitName).filter(Boolean),
    };
  }
  return {
    v: DIAG_V,
    car: [raw.year.raw, car.make || raw.make, car.model || raw.model].filter(Boolean).join(' ') + (raw.engine || raw.displacement ? `, ${raw.engine || raw.displacement}` : ''),
    vin: d.vin ?? 'unknown',
    mileage: mileageWords(mileageOf(d.vehicle?.mileage, unit)),
    date: when(d),
    units: d.systems.map(unitName).filter(Boolean),
    codes,
    more: Math.max(0, all.length - DIAG_MAX_CODES),
    comparison,
    history: earlier.slice(0, 12).map((o) => ({ date: when(o), codes: o.dtcs.length, units: o.systems.length })),
  };
}

/** A short stable hash of the input (FNV-1a, 2 × 32 bits) — the device's key for its answer. */
export function inputHash(x: unknown): string {
  const s = JSON.stringify(x);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

/* ---------- The answer ---------- */

export type PartStatus = 'checkFirst' | 'checkWiring' | 'mayReplace' | 'noData';
export const PART_STATUS: PartStatus[] = ['checkFirst', 'checkWiring', 'mayReplace', 'noData'];
export type Basis = 'strong' | 'some' | 'weak';
export type Likelihood = 'high' | 'medium' | 'low';
export const CHECK_AREAS = ['battery', 'power', 'ground', 'fuse', 'connector', 'wiring', 'network', 'mechanical', 'sensor', 'module', 'software', 'other'] as const;
export type CheckArea = (typeof CHECK_AREAS)[number];

export interface DiagPart {
  name: string;
  codes: string[];
  /** 0..100 — how sure the hypothesis is; never a decision to buy or replace. */
  confidence: number;
  basis: Basis;
  status: PartStatus;
  why: string;
  alternatives: string[];
  checks: string[];
}

export interface DiagSummary {
  headline: string;
  picture: string;
  causes: { title: string; codes: string[]; why: string; likelihood: Likelihood }[];
  links: { codes: string[]; how: string }[];
  effects: { codes: string[]; what: string }[];
  separate: { title: string; codes: string[] }[];
  checks: { what: string; why: string; codes: string[]; area: CheckArea }[];
  parts: DiagPart[];
  dynamics: string;
  next: string;
}

/** Below it a part's percentage is «N/A»: the hypothesis is too weak to be a number. */
export const PART_SURE_MIN = 30;
/** «Возможна замена» only with this and a strong basis — else «Сначала проверить». */
export const REPLACE_MIN = 50;

const LIKE: Likelihood[] = ['high', 'medium', 'low'];
const BASIS: Basis[] = ['strong', 'some', 'weak'];

/**
 * A part number the AI was told never to give — taken out of a name or a sentence all the same (Nissan «28500-3TA0A», Toyota
 * «04465-02220», a bare 8–12 digit run); a fault code (P0300, B26E9-00) is not one.
 */
const PART_NO = /\b(?![PBCU][0-9A-F]{4}(?:-[0-9A-F]{2})?\b)(?!(?:19|20)\d\d-(?:19|20)?\d\d\b)(?=[A-Z0-9]*\d)[A-Z0-9]{4,}-[A-Z0-9]{3,}(?:-[A-Z0-9]+)*\b|\b\d{8,13}\b/g;
export const noPartNumbers = (s: string): string => s.replace(PART_NO, '').replace(/\(\s*\)/g, '').replace(/\s{2,}/g, ' ').replace(/\s+([,.;:)])/g, '$1').trim();

const say = (x: unknown, max: number) => noPartNumbers(clip(x, max));

/**
 * What a scan never says (the question forbids it — the answer says it now and then all the same, 21/12 on the garage's Nissan: «…remain
 * after prior low voltage codes cleared»): codes cleared, fixed, resolved; a scan that proves or confirms. The sentence that says it is
 * left out of the overall words (the headline, the picture, the dynamics) — a code not reported again is not a repair.
 */
const CLAIM = /\b(?:clear(?:ed|ing)|fixed|resolved|repaired|confirm(?:s|ed)?|prov(?:es|ed|en))\b|сброшен|стерт|стёрт|устранен|устранён|исправлен|подтвержда|доказыва|доказан/i;
export function noClaims(text: string): string {
  return (text.match(/[^.!?]+[.!?]*/g) ?? []).filter((x) => !CLAIM.test(x)).join(' ').replace(/\s{2,}/g, ' ').trim();
}

/** A part's name as compared (one part said twice is one card). */
export const partKey = (name: string): string => name.toLocaleLowerCase('en').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * The answer as the app takes it: every array cut, the codes only those it sent (by key, each once), a part without its name — none,
 * the same part twice — once, «Возможна замена» only on a strong basis and from REPLACE_MIN, a part with no code — «Недостаточно
 * данных». Nothing to show at all — undefined (asked again next time).
 */
export function diagSummaryOf(raw: unknown, keys: string[] | Map<string, string>): DiagSummary | undefined {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== 'object') return undefined;
  const codeOf = keys instanceof Map ? keys : new Map(keys.map((k) => [k, k]));
  const known = new Set(codeOf.keys());
  // a key the words name («…the ABS engine signal fault c5») — its code (the words never show a key)
  const words = (x: unknown, max: number) => say(x, max).replace(/\bc(\d{1,3})\b/g, (m, n) => codeOf.get(`c${n}`) ?? m);
  const list = (x: unknown, n: number, max: number) => (Array.isArray(x) ? x : []).map((v) => words(v, max)).filter(Boolean).slice(0, n);
  const codes = (x: unknown) => [...new Set((Array.isArray(x) ? x : []).map((k) => String(k).trim()).filter((k) => known.has(k)))];
  const objs = (x: unknown, n: number) => (Array.isArray(x) ? x : []).filter((v): v is Record<string, unknown> => !!v && typeof v === 'object').slice(0, n);
  const seen = new Set<string>();
  const parts: DiagPart[] = [];
  for (const p of objs(r.parts, 10)) {
    const name = words(p.name, 80);
    const k = partKey(name);
    if (!name || !k || seen.has(k)) continue;
    seen.add(k);
    const c = codes(p.codes);
    const n = Math.round(Number(p.confidence));
    const confidence = Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
    const basis: Basis = BASIS.includes(p.basis as Basis) ? (p.basis as Basis) : 'weak';
    let status: PartStatus = PART_STATUS.includes(p.status as PartStatus) ? (p.status as PartStatus) : 'checkFirst';
    if (!c.length) status = 'noData';
    else if (status === 'mayReplace' && (basis !== 'strong' || confidence < REPLACE_MIN)) status = 'checkFirst';
    parts.push({ name, codes: c, confidence, basis, status, why: words(p.why, 300), alternatives: list(p.alternatives, 3, 140), checks: list(p.checks, 3, 160) });
    if (parts.length >= 6) break;
  }
  const picture = noClaims(words(r.picture, 700));
  const out: DiagSummary = {
    headline: noClaims(words(r.headline, 200)) || (picture.match(/[^.!?]+[.!?]*/)?.[0] ?? '').trim(),
    picture,
    causes: objs(r.causes, 4)
      .map((c) => ({ title: words(c.title, 120), codes: codes(c.codes), why: words(c.why, 300), likelihood: LIKE.includes(c.likelihood as Likelihood) ? (c.likelihood as Likelihood) : 'medium' }))
      .filter((c) => c.title),
    links: objs(r.links, 6)
      .map((l) => ({ codes: codes(l.codes), how: words(l.how, 300) }))
      .filter((l) => l.how && l.codes.length >= 2),
    effects: objs(r.effects, 4)
      .map((e) => ({ codes: codes(e.codes), what: words(e.what, 240) }))
      .filter((e) => e.what),
    separate: objs(r.separate, 5)
      .map((s) => ({ title: words(s.title, 160), codes: codes(s.codes) }))
      .filter((s) => s.title),
    checks: objs(r.checks, 10)
      .map((c) => ({ what: words(c.what, 220), why: words(c.why, 240), codes: codes(c.codes), area: (CHECK_AREAS as readonly string[]).includes(c.area as string) ? (c.area as CheckArea) : 'other' }))
      .filter((c) => c.what),
    parts,
    dynamics: noClaims(words(r.dynamics, 400)),
    next: words(r.next, 240),
  };
  if (!out.headline && !out.picture && !out.parts.length && !out.checks.length) return undefined;
  return out;
}

/** The percentage a card shows — or null («N/A»): a weak basis, no code, «Недостаточно данных», under PART_SURE_MIN. */
export function partPercent(p: DiagPart): number | null {
  if (p.basis === 'weak' || p.status === 'noData' || !p.codes.length || p.confidence < PART_SURE_MIN) return null;
  return p.confidence;
}

/** The fields a translation never changes: the codes it is about, the verdicts, the numbers. */
const KEEP = new Set(['codes', 'likelihood', 'area', 'basis', 'status', 'confidence']);

/**
 * The answer in the other language laid over the one it was translated from (the server keeps both): only its words — the codes, the
 * percentages, the statuses, the order and the number of everything stay the source's; a word the translation left empty — the
 * source's. Then `diagSummaryOf` as any answer (a translation never changes a code, a VIN or a verdict).
 */
export function wordsOver(src: unknown, tr: unknown, key = ''): unknown {
  if (KEEP.has(key)) return src;
  if (typeof src === 'string') return typeof tr === 'string' && tr.trim() ? tr : src;
  if (Array.isArray(src)) return src.map((v, i) => wordsOver(v, Array.isArray(tr) ? tr[i] : undefined, key));
  if (src && typeof src === 'object') {
    const t = tr && typeof tr === 'object' && !Array.isArray(tr) ? (tr as Record<string, unknown>) : {};
    return Object.fromEntries(Object.entries(src as Record<string, unknown>).map(([k, v]) => [k, wordsOver(v, t[k], k)]));
  }
  return src;
}

/** The keys of an input → the codes they stand for (what a card shows and a job's line keeps). */
export function codeOfKey(input: DiagInput): Map<string, DiagCodeIn> {
  return new Map(input.codes.map((c) => [c.key, c]));
}

/** The numbers of a comparison for the counters on top (the empty ones counted too — a zero says something). */
export function comparisonCounts(c: ScanComparison) {
  return {
    new: c.new.length,
    persistent: c.persistent.length,
    returned: c.returned.length,
    statusChanged: c.statusChanged.length,
    noLongerDetected: c.noLongerDetected.length,
    notTested: c.notTested.length,
    unitsNotTested: c.unitsNotTested.length,
    firstRead: c.firstRead.length,
  };
}
