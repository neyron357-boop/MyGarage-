import { canonicalMake, canonicalModel, CAR_CATALOG } from './carCatalog';
import { dubaiDate } from './dates';
import type { ScanDiag, ScanDtc, ScanSystem, ScannerPrefs } from './types';

/*
 * The LAUNCH scanner's diagnostics (v1.102, MyGarage Scanner Sync): what a session says, read as LAUNCH wrote it — never more sure than
 * it is. A VIN only when it is a real 17-character one; a year range never a year; a mileage of 16777215 (a unit with no reading) or 0
 * never written to a car; a status "0" or empty never "active". Comparing two sessions of one car: by unit and code, never by the
 * description; a code gone from a unit checked again is "no longer detected" (not a repair), a unit not checked again leaves its codes
 * "not tested". Pure functions; the same rules as the tablet's own (scanner-android/…/launch).
 */

export const DEFAULT_SCANNER: Required<ScannerPrefs> = {
  drafts: true,
  autoLink: true,
  autoMileage: false,
  autoJob: false,
  history: true,
  notify: true,
  unit: 'unknown',
};

export const scannerOf = (p?: ScannerPrefs): Required<ScannerPrefs> => ({ ...DEFAULT_SCANNER, ...(p ?? {}) });

/** A session is "fresh" when it reached the garage within a day of being made: history imported later is never linked or told. */
export const FRESH_MS = 24 * 3_600_000;

const VIN_RE = /^[A-HJ-NPR-Z0-9]{17}$/;
export function normalVin(raw?: string | null): string | undefined {
  const v = (raw ?? '').trim().toUpperCase();
  return VIN_RE.test(v) ? v : undefined;
}

export const NO_READING = 16_777_215;

export interface MileageRead {
  raw?: string;
  value?: number;
  unit: 'km' | 'mi' | 'unknown';
  /** Why it is not to be trusted (then it is never written to a car). */
  doubt?: 'empty' | 'notNumber' | 'noReading' | 'zero' | 'tooHigh';
}

export function mileageOf(raw: string | null | undefined, unit: MileageRead['unit'] = 'unknown'): MileageRead {
  const t = (raw ?? '').trim();
  if (!t) return { unit, doubt: 'empty' };
  const n = Number(t.replace(/[,\s]/g, ''));
  if (!Number.isInteger(n)) return { raw: t, unit, doubt: 'notNumber' };
  if (n === NO_READING) return { raw: t, value: n, unit, doubt: 'noReading' };
  if (n <= 0) return { raw: t, value: n, unit, doubt: 'zero' };
  if (n > 2_000_000) return { raw: t, value: n, unit, doubt: 'tooHigh' };
  return { raw: t, value: n, unit };
}

/** The mileage in km, only when it can be trusted and its unit is known. */
export function mileageKm(m: MileageRead): number | undefined {
  if (m.doubt || m.value === undefined || m.unit === 'unknown') return undefined;
  return m.unit === 'km' ? m.value : Math.round(m.value * 1.609344);
}

export interface YearRead {
  raw?: string;
  from?: number;
  to?: number;
  kind: 'exact' | 'month' | 'range' | 'from' | 'unknown';
}

/** "2016", "2010.11" (a production month), "2019.08-" (from), "2017 - 2022" (a range): a single year only when LAUNCH said one. */
export function yearOf(raw?: string | null): YearRead {
  const t = (raw ?? '').trim();
  const ok = (y: number) => y >= 1950 && y <= 2100;
  let m = /^(\d{4})$/.exec(t);
  if (m && ok(+m[1])) return { raw: t, from: +m[1], to: +m[1], kind: 'exact' };
  m = /^(\d{4})\.(\d{1,2})$/.exec(t);
  if (m && ok(+m[1])) return { raw: t, from: +m[1], to: +m[1], kind: 'month' };
  m = /^(\d{4})(?:\.\d{1,2})?\s*-\s*(\d{4})(?:\.\d{1,2})?$/.exec(t);
  if (m && ok(+m[1]) && ok(+m[2])) return { raw: t, from: Math.min(+m[1], +m[2]), to: Math.max(+m[1], +m[2]), kind: 'range' };
  m = /^\/?(\d{4})(?:\.\d{1,2})?\s*-$/.exec(t);
  if (m && ok(+m[1])) return { raw: t, from: +m[1], kind: 'from' };
  return { raw: t || undefined, kind: 'unknown' };
}

export const exactYear = (y: YearRead): number | undefined => (y.kind === 'exact' || y.kind === 'month' ? y.from : undefined);

export type DtcState = 'active' | 'stored' | 'pending' | 'history' | 'permanent' | 'intermittent' | 'unknown';

/** What a status's words say; "0", "", " " and "Not Run…" say nothing. */
export function dtcState(raw?: string | null): DtcState {
  const t = (raw ?? '').trim().toLowerCase();
  if (!t || t === '0' || t.startsWith('not run')) return 'unknown';
  if (t.includes('permanent')) return 'permanent';
  if (t.includes('pending')) return 'pending';
  if (t === 'crnt' || /current|active|present|confirmed/.test(t)) return 'active';
  if (t.includes('intermittent')) return 'intermittent';
  if (/history|past/.test(t)) return 'history';
  if (/stored|memory/.test(t)) return 'stored';
  return 'unknown';
}

/** What a session says about its car: LAUNCH's own fields first, then its VIN_INFO; each source's value kept. */
export function carOf(d: ScanDiag) {
  const v = d.vehicle ?? {};
  const i = d.vinInfo ?? null;
  return {
    make: (v.make || i?.carBrand || '').trim(),
    model: (i?.model || v.model || '').trim(),
    year: yearOf(v.year || i?.year),
    engine: (v.engine || i?.engine || '').trim(),
    displacement: (i?.displacement || '').trim(),
    cylinders: (i?.cylinders || '').trim(),
    plate: (v.licenseNumber || i?.plate || '').trim(),
    sources: { launch: { make: v.make, model: v.model, year: v.year, engine: v.engine }, vinInfo: i },
  };
}

export const diagTitle = (d: ScanDiag): string => {
  const c = carOf(d);
  return [c.make, c.model, c.year.raw].filter(Boolean).join(' ').toUpperCase() || '—';
};

export const diagTime = (d: ScanDiag): number => (d.startedAt ? Date.parse(d.startedAt) : NaN) || Date.parse(d.receivedAt ?? '') || 0;

/** Made long before it reached the garage: history (imported), not a scan of today. */
export const isHistory = (d: ScanDiag): boolean => {
  const made = d.startedAt ? Date.parse(d.startedAt) : NaN;
  const came = Date.parse(d.firstReceivedAt ?? d.receivedAt ?? '');
  return !Number.isFinite(made) || !Number.isFinite(came) || came - made > FRESH_MS;
};

export const unitKey = (s?: ScanSystem | null): string =>
  (s?.nameId ?? '').trim().toLowerCase() || (s?.name ?? '').trim().toLowerCase().replace(/\s+/g, ' ') || '?';

export interface ScanComparison {
  new: ScanDtc[];
  persistent: ScanDtc[];
  statusChanged: { before: ScanDtc; after: ScanDtc }[];
  noLongerDetected: ScanDtc[];
  notTested: ScanDtc[];
  unitsNotTested: ScanSystem[];
}

export function compareDiags(before: ScanDiag, after: ScanDiag): ScanComparison {
  const unitsB = new Map(before.systems.map((s) => [s.id, s]));
  const unitsA = new Map(after.systems.map((s) => [s.id, s]));
  const key = (d: ScanDtc, units: Map<number | null, ScanSystem>) =>
    `${d.unknownSystem ? '?' : unitKey(units.get(d.systemId))}|${(d.code ?? '').trim().toUpperCase()}`;
  const tested = new Set(after.systems.map(unitKey));
  const b = new Map(before.dtcs.map((d) => [key(d, unitsB), d]));
  const a = new Map(after.dtcs.map((d) => [key(d, unitsA), d]));
  const out: ScanComparison = { new: [], persistent: [], statusChanged: [], noLongerDetected: [], notTested: [], unitsNotTested: [] };
  for (const [k, d] of a) {
    const was = b.get(k);
    if (!was) out.new.push(d);
    else if ((was.status ?? '').trim() !== (d.status ?? '').trim()) out.statusChanged.push({ before: was, after: d });
    else out.persistent.push(d);
  }
  for (const [k, d] of b) {
    if (a.has(k)) continue;
    const unit = k.split('|')[0];
    if (unit !== '?' && tested.has(unit)) out.noLongerDetected.push(d);
    else out.notTested.push(d);
  }
  out.unitsNotTested = before.systems.filter((s) => !tested.has(unitKey(s)));
  return out;
}

/** Search: VIN, plate, make and model, a code (with or without its suffix). */
export function diagMatches(d: ScanDiag, q: string, plate = ''): boolean {
  const words = q.trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const c = carOf(d);
  const hay = [d.vin, d.vehicle?.vin, c.make, c.model, c.plate, plate, d.vehicle?.path, ...d.dtcs.map((x) => x.code)].filter(Boolean).join(' ').toUpperCase();
  const flat = hay.replace(/\s+/g, '');
  return words.every((w) => hay.includes(w) || flat.includes(w.replace(/\s+/g, '')));
}

/** What the garage does with a new fresh diagnostic: from its VIN, the cars with it, the car's open jobs. */
export type LinkPlan =
  | { kind: 'none' }
  | { kind: 'car'; vehicleId: string }
  | { kind: 'job'; vehicleId: string; orderId: string }
  | { kind: 'choose'; vehicleId: string }
  | { kind: 'newCar' };

export function planLink(
  d: ScanDiag,
  cars: { id: string; vin?: string }[],
  openJobs: { id: string; vehicleId: string }[],
  prefs: Required<ScannerPrefs>,
): LinkPlan {
  const vin = normalVin(d.vin ?? d.vehicle?.vin);
  if (!vin) return { kind: 'none' };
  const mine = cars.filter((c) => normalVin(c.vin) === vin);
  // two cards with one VIN: not guessed
  if (mine.length !== 1) return mine.length === 0 && prefs.drafts ? { kind: 'newCar' } : { kind: 'none' };
  const car = mine[0];
  if (isHistory(d)) return { kind: 'car', vehicleId: car.id };
  const jobs = openJobs.filter((o) => o.vehicleId === car.id);
  if (jobs.length === 1 && prefs.autoLink) return { kind: 'job', vehicleId: car.id, orderId: jobs[0].id };
  if (jobs.length > 1) return { kind: 'choose', vehicleId: car.id };
  return { kind: 'car', vehicleId: car.id };
}

/** The codes as text (copy, WhatsApp): the car, the VIN, then each code with its unit. */
export function dtcText(d: ScanDiag, titleOf?: (x: ScanDtc) => string | undefined): string {
  const units = new Map(d.systems.map((s) => [s.id, s]));
  const lines = [diagTitle(d), d.vin ? `VIN ${d.vin}` : '', d.startedRaw ?? ''].filter(Boolean);
  for (const x of d.dtcs) {
    const st = (x.status ?? '').trim();
    const unit = x.unknownSystem ? 'Unknown system' : units.get(x.systemId)?.name ?? '';
    lines.push(`${x.code ?? ''} — ${(x.description ?? '').trim()}${st && st !== '0' ? ` (${st.replace(/\n/g, ' · ')})` : ''}${unit ? ` [${unit}]` : ''}`);
    const plain = titleOf?.(x);
    if (plain) lines.push(`   → ${plain}`);
  }
  return lines.join('\n');
}

/* ---------- How a session is shown (v1.103, the module's design) ---------- */

const title = (w: string) => w.replace(/[A-Za-z][A-Za-z']*/g, (x) => (x.length <= 3 && x === x.toUpperCase() && /[A-Z]{2}/.test(x) ? x : x[0].toUpperCase() + x.slice(1).toLowerCase()));

/** LAUNCH writes "NISSAN" and "ALTIMA sedan", "NEW RANGE ROVER(L405)": the garage's catalogue names when it knows them, else tidy words. */
export function diagCar(d: ScanDiag): { make: string; model: string; name: string; year?: string } {
  const c = carOf(d);
  const make = canonicalMake(c.make) || title(c.make);
  const raw = c.model.replace(/\(.*?\)/g, ' ').split('/')[0].replace(/\s+/g, ' ').trim();
  let model = '';
  if (make && CAR_CATALOG[make]) {
    const words = raw.split(' ');
    for (let n = words.length; n > 0 && !model; n--) {
      const tryIt = words.slice(0, n).join(' ');
      const m = canonicalModel(make, tryIt);
      if (m && m !== tryIt.trim()) model = m;
      else if (CAR_CATALOG[make].some((x) => x.toLowerCase() === tryIt.toLowerCase())) model = CAR_CATALOG[make].find((x) => x.toLowerCase() === tryIt.toLowerCase())!;
    }
    // "NEW RANGE ROVER" → "Range Rover": the catalogue's name inside LAUNCH's words
    if (!model) model = CAR_CATALOG[make].filter((x) => x.length > 2 && ` ${raw.toLowerCase()} `.includes(` ${x.toLowerCase()} `)).sort((a, b) => b.length - a.length)[0] ?? '';
  }
  if (!model) model = title(raw);
  const year = c.year.kind === 'unknown' ? undefined : c.year.kind === 'range' ? `${c.year.from}–${c.year.to}` : c.year.kind === 'from' ? `${c.year.from}+` : String(c.year.from);
  return { make, model, name: [make, model].filter(Boolean).join(' ') || '—', year };
}

/** The Dubai day of a session (its time, else when it came). */
export const diagDay = (d: ScanDiag): string => dubaiDate(new Date(diagTime(d) || Date.now()).toISOString());

/** The units with codes, as LAUNCH listed them; codes of a unit not in the session last. */
export function unitsWithCodes(d: ScanDiag): { unit?: ScanSystem; codes: ScanDtc[] }[] {
  const by = new Map<number | null, ScanDtc[]>();
  for (const x of d.dtcs) if (!x.unknownSystem) by.set(x.systemId, [...(by.get(x.systemId) ?? []), x]);
  const out: { unit?: ScanSystem; codes: ScanDtc[] }[] = d.systems.filter((s) => by.has(s.id)).map((s) => ({ unit: s, codes: by.get(s.id)! }));
  const unknown = d.dtcs.filter((x) => x.unknownSystem);
  if (unknown.length) out.push({ codes: unknown });
  return out;
}

export const cleanUnits = (d: ScanDiag): ScanSystem[] => {
  const withCodes = new Set(d.dtcs.filter((x) => !x.unknownSystem).map((x) => x.systemId));
  return d.systems.filter((s) => !withCodes.has(s.id));
};

/** A status as words, without LAUNCH's "0" and its line breaks. */
export const statusWords = (raw?: string | null): string => {
  const t = (raw ?? '').trim();
  return t === '0' ? '' : t.replace(/\s*\n\s*/g, ' · ');
};

/** How serious a state looks: red — on now, orange — may come back, grey — stored or unsaid. */
export const STATE_TONE: Record<DtcState, 'red' | 'orange' | 'gray'> = {
  active: 'red',
  permanent: 'red',
  pending: 'orange',
  intermittent: 'orange',
  stored: 'gray',
  history: 'gray',
  unknown: 'gray',
};
