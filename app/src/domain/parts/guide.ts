import { looksLikePn } from '../partNumbers';
import { wordsOf } from './spec';
import type { PartAnswer, PartOption, PartQuestion, PartSpec } from './types';

/*
 * What a part's name leaves unsaid. Two readers, one shape of question (`PartQuestion`), drawn by the page as it comes:
 *  - these tables: the names a garage says every day — answered at once, with no network and no tokens;
 *  - the garage's AI (server/src/ai.mjs `partClarify`): any part at all, by the car and the complaint. Its questions pass
 *    `cleanQuestions` before anyone sees them: a known shape, sane limits, never a part number.
 * Neither ever answers its own question, and a name that says everything gets no question. New kinds of parts need no change here: what
 * the tables do not know is the AI's, and without the AI — the mechanic's own words and photo.
 */

type Q = Omit<PartQuestion, 'by'>;
const o = (label: string, where?: string, v = label.toLowerCase().replace(/[^a-z0-9]+/g, '_')): PartOption => ({ v, label, ...(where ? { where } : {}) });

const LR = [o('LEFT', 'Driver’s side (left-hand drive)'), o('RIGHT', 'Passenger’s side'), o('BOTH SIDES', undefined, 'both')];
const ASK = {
  end: { k: 'end', label: 'Front or rear?', kind: 'pick', role: 'spot', need: true, options: [o('FRONT'), o('REAR')] },
  sealEnd: { k: 'end', label: 'Front or rear?', kind: 'pick', role: 'spot', need: true, options: [o('FRONT', 'Timing side of the engine'), o('REAR', 'Gearbox side of the engine')] },
  side: { k: 'side', label: 'Left or right?', kind: 'pick', role: 'spot', need: true, options: LR },
  level: { k: 'level', label: 'Upper or lower?', kind: 'pick', role: 'spot', need: true, options: [o('UPPER'), o('LOWER'), o('ONLY ONE ON THIS CAR', undefined, 'one')] },
  depth: { k: 'depth', label: 'Inner or outer?', kind: 'pick', role: 'spot', need: true, options: [o('INNER', 'At the gearbox or rack'), o('OUTER', 'At the wheel')] },
  lamp: { k: 'lamp', label: 'Which lamp type?', kind: 'pick', role: 'spec', need: true, options: [o('HALOGEN'), o('XENON'), o('LED')] },
  wear: { k: 'wear', label: 'With the wear sensor?', kind: 'pick', role: 'spec', need: false, options: [o('YES'), o('NO')] },
  litres: { k: 'litres', label: 'How many litres?', kind: 'number', role: 'spec', need: false, unit: 'L', min: 0.5, max: 40 },
  grade: { k: 'grade', label: 'Which grade?', kind: 'text', role: 'spec', need: false },
  size: { k: 'size', label: 'What size?', kind: 'text', role: 'spec', need: true },
  motor: { k: 'motor', label: 'The motor only or the whole assembly?', kind: 'pick', role: 'spec', need: true, options: [o('MOTOR ONLY'), o('COMPLETE ASSEMBLY')] },
  bank: { k: 'bank', label: 'Which cylinder bank?', kind: 'pick', role: 'spec', need: true, options: [o('BANK 1'), o('BANK 2')] },
  cat: { k: 'cat', label: 'Before or after the catalyst?', kind: 'pick', role: 'spec', need: true, options: [o('BEFORE THE CATALYST'), o('AFTER THE CATALYST')] },
} satisfies Record<string, Q>;
type AskKey = keyof typeof ASK;

/** A name that says only the kind of thing: «BEARING», «SENSOR» — which one is asked first. */
const WHICH: Record<string, string[]> = {
  BEARING: ['WHEEL BEARING', 'GEARBOX BEARING', 'ALTERNATOR BEARING', 'AC COMPRESSOR BEARING', 'PROPELLER SHAFT CENTER BEARING', 'CLUTCH RELEASE BEARING'],
  SENSOR: ['ABS SENSOR', 'OXYGEN SENSOR', 'CRANKSHAFT POSITION SENSOR', 'CAMSHAFT POSITION SENSOR', 'COOLANT TEMPERATURE SENSOR', 'OIL PRESSURE SENSOR', 'KNOCK SENSOR', 'AIR FLOW SENSOR', 'PARKING SENSOR'],
  SEAL: ['CRANKSHAFT SEAL', 'CAMSHAFT SEAL', 'GEARBOX SHAFT SEAL', 'DIFFERENTIAL SEAL', 'WHEEL HUB SEAL'],
  GASKET: ['CYLINDER HEAD GASKET', 'VALVE COVER GASKET', 'OIL PAN GASKET', 'INTAKE MANIFOLD GASKET', 'EXHAUST MANIFOLD GASKET', 'FULL ENGINE GASKET SET'],
  HOSE: ['UPPER RADIATOR HOSE', 'LOWER RADIATOR HOSE', 'HEATER HOSE', 'BRAKE HOSE', 'POWER STEERING HOSE', 'AC HOSE', 'FUEL HOSE'],
  BELT: ['TIMING BELT', 'SERPENTINE BELT', 'AC BELT'],
  PUMP: ['WATER PUMP', 'FUEL PUMP', 'OIL PUMP', 'POWER STEERING PUMP', 'WASHER PUMP'],
  VALVE: ['INTAKE VALVE', 'EXHAUST VALVE', 'EGR VALVE', 'PCV VALVE', 'VVT SOLENOID VALVE', 'AC EXPANSION VALVE'],
  FILTER: ['OIL FILTER', 'AIR FILTER', 'CABIN FILTER', 'FUEL FILTER', 'GEARBOX FILTER'],
  MOTOR: ['STARTER MOTOR', 'AC BLOWER MOTOR', 'RADIATOR FAN MOTOR', 'WINDOW MOTOR', 'WIPER MOTOR'],
  SWITCH: ['WINDOW SWITCH', 'BRAKE LIGHT SWITCH', 'IGNITION SWITCH'],
  LIGHT: ['HEADLIGHT', 'TAILLIGHT', 'FOG LIGHT'],
  MOUNT: ['ENGINE MOUNT', 'GEARBOX MOUNT', 'SHOCK ABSORBER MOUNT'],
  BUSH: ['CONTROL ARM BUSH', 'STABILIZER BUSH', 'SUBFRAME BUSH'],
  RADIATOR: ['ENGINE RADIATOR', 'AC CONDENSER', 'HEATER CORE'],
  COMPRESSOR: ['AC COMPRESSOR', 'AIR SUSPENSION COMPRESSOR'],
  FAN: ['ENGINE RADIATOR FAN', 'AC CONDENSER FAN'],
};
/** Two words that still leave which one open. */
const WHICH_OF: { words: string[]; of: string[] }[] = [
  { words: ['ENGINE', 'GASKET'], of: WHICH.GASKET },
  { words: ['DRIVE', 'SHAFT'], of: ['CV AXLE SHAFT', 'PROPELLER SHAFT'] },
  { words: ['GEAR', 'OIL'], of: ['AUTOMATIC GEARBOX OIL', 'MANUAL GEARBOX OIL', 'FRONT DIFFERENTIAL OIL', 'REAR DIFFERENTIAL OIL', 'TRANSFER CASE OIL'] },
  { words: ['DIFFERENTIAL', 'OIL'], of: ['FRONT DIFFERENTIAL OIL', 'REAR DIFFERENTIAL OIL'] },
  { words: ['RADIATOR', 'HOSE'], of: ['UPPER RADIATOR HOSE', 'LOWER RADIATOR HOSE'] },
];

/** Kinds of parts by the words of the name, and what each has to say. The longest set of words wins. */
const KIND: { words: string[]; ask: AskKey[] }[] = [
  { words: ['MAIN', 'SEAL'], ask: ['sealEnd'] },
  { words: ['CRANK', 'SEAL'], ask: ['sealEnd'] },
  { words: ['CRANK', 'OIL', 'SEAL'], ask: ['sealEnd'] },
  { words: ['BRAKE', 'PAD'], ask: ['end', 'wear'] },
  { words: ['BRAKE', 'PAD', 'SENSOR'], ask: ['end'] },
  { words: ['BRAKE', 'DISC'], ask: ['end'] },
  { words: ['BRAKE', 'CALIPER'], ask: ['end', 'side'] },
  { words: ['CALIPER'], ask: ['end', 'side'] },
  { words: ['BRAKE', 'HOSE'], ask: ['end', 'side'] },
  { words: ['SHOCK'], ask: ['end', 'side'] },
  { words: ['SHOCK', 'MOUNT'], ask: ['end', 'side'] },
  { words: ['SHOCK', 'BOOT'], ask: ['end'] },
  { words: ['COIL', 'SPRING'], ask: ['end', 'side'] },
  { words: ['CONTROL', 'ARM'], ask: ['end', 'side', 'level'] },
  { words: ['SUSPENSION', 'ARM'], ask: ['end', 'side', 'level'] },
  { words: ['CONTROL', 'ARM', 'BUSH'], ask: ['end', 'level'] },
  { words: ['BALL', 'JOINT'], ask: ['side', 'level'] },
  { words: ['TIE', 'ROD'], ask: ['side', 'depth'] },
  { words: ['TIE', 'ROD', 'END'], ask: ['side'] },
  { words: ['STABILIZER', 'LINK'], ask: ['end', 'side'] },
  { words: ['STABILIZER', 'BUSH'], ask: ['end'] },
  { words: ['WHEEL', 'BEARING'], ask: ['end', 'side'] },
  { words: ['WHEEL', 'HUB'], ask: ['end', 'side'] },
  { words: ['WHEEL', 'HUB', 'BEARING'], ask: ['end', 'side'] },
  { words: ['WHEEL', 'HUB', 'SEAL'], ask: ['end', 'side'] },
  { words: ['ABS', 'SENSOR'], ask: ['end', 'side'] },
  { words: ['OXYGEN', 'SENSOR'], ask: ['cat'] },
  { words: ['PARKING', 'SENSOR'], ask: ['end'] },
  { words: ['CV', 'SHAFT'], ask: ['end', 'side'] },
  { words: ['CV', 'JOINT'], ask: ['side', 'depth'] },
  { words: ['CV', 'BOOT'], ask: ['side', 'depth'] },
  { words: ['HEADLIGHT'], ask: ['side', 'lamp'] },
  { words: ['TAILLIGHT'], ask: ['side'] },
  { words: ['FOG', 'LIGHT'], ask: ['side'] },
  { words: ['MIRROR'], ask: ['side'] },
  { words: ['FENDER'], ask: ['side'] },
  { words: ['DOOR', 'HANDLE'], ask: ['end', 'side', 'depth'] },
  { words: ['DOOR', 'LOCK'], ask: ['end', 'side'] },
  { words: ['WINDOW', 'REGULATOR'], ask: ['end', 'side'] },
  { words: ['WINDOW', 'MOTOR'], ask: ['end', 'side'] },
  { words: ['BUMPER'], ask: ['end'] },
  { words: ['WINDSHIELD'], ask: [] },
  { words: ['ENGINE', 'MOUNT'], ask: ['side'] },
  { words: ['RADIATOR', 'FAN'], ask: ['motor'] },
  { words: ['GEAR', 'OIL'], ask: ['litres', 'grade'] },
  { words: ['DIFFERENTIAL', 'OIL'], ask: ['litres', 'grade'] },
  { words: ['ENGINE', 'OIL'], ask: ['litres', 'grade'] },
  { words: ['TIRE'], ask: ['size'] },
];
/** The engine's mounts are four, not two. */
const MOUNT: Q = { ...ASK.side, k: 'side', label: 'Which one exactly?', options: [o('LEFT'), o('RIGHT'), o('FRONT'), o('REAR'), o('BOTH SIDES', undefined, 'both')] };

const SPOT_OF: Partial<Record<AskKey, string[]>> = { end: ['FRONT', 'REAR'], sealEnd: ['FRONT', 'REAR'], side: ['LEFT', 'RIGHT'], level: ['UPPER', 'LOWER'], depth: ['INNER', 'OUTER'] };

/** What the garage's own tables ask of a part; `known` — they know such a part (no questions then means it is clear). */
export function guideQuestions(spec: Pick<PartSpec, 'name' | 'qty' | 'attrs'>): { known: boolean; questions: PartQuestion[] } {
  const w = wordsOf(spec.name, true);
  const by = 'rules' as const;
  if (!w.what.length) return { known: false, questions: [] };
  const which = (of: string[]): PartQuestion => ({ k: 'which', label: 'Which one exactly?', kind: 'pick', role: 'which', need: true, options: of.map((x) => o(x)), by });
  if (w.what.length === 1 && WHICH[w.what[0]]) {
    const own = WHICH[w.what[0]];
    // «FRONT BEARING» still says little, but what does not stand there is not offered.
    return { known: true, questions: [which(own)] };
  }
  const exact = WHICH_OF.find((x) => x.words.length === w.what.length && x.words.every((y) => w.what.includes(y)));
  if (exact) {
    const fits = exact.of.filter((x) => {
      const s = wordsOf(x).spots;
      return !s.length || !w.spots.length || s.some((y) => w.spots.includes(y));
    });
    if (fits.length > 1) return { known: true, questions: [which(fits)] };
  }
  const kinds = KIND.filter((k) => k.words.every((x) => w.what.includes(x))).sort((a, b) => b.words.length - a.words.length);
  const kind = kinds[0];
  if (!kind) return { known: false, questions: [] };
  const mount = kind.words.join(' ') === 'ENGINE MOUNT';
  const questions: PartQuestion[] = [];
  for (const k of kind.ask) {
    const spots = SPOT_OF[k];
    if (spots && w.spots.some((s) => spots.includes(s) || (mount && ['FRONT', 'REAR'].includes(s)))) continue;
    // Two of them, one for each side; four — all round the car.
    if (k === 'side' && spec.qty >= 2) continue;
    if (k === 'end' && spec.qty >= 4) continue;
    // A car's kind said in the name («LED HEADLIGHT»).
    const q: Q = mount && k === 'side' ? MOUNT : ASK[k];
    const opts = q.options ?? [];
    if (q.role === 'spec' && opts.some((x) => x.label.split(' ').every((y) => spec.name.toUpperCase().split(/[^A-Z0-9]+/).includes(y)) && x.v !== 'no' && x.v !== 'yes')) continue;
    if (spec.attrs?.[q.k]) continue;
    questions.push({ ...q, options: q.options?.map((x) => ({ ...x })), by });
  }
  // «TYRE 205/55 R16», «BATTERY 70AH» have their size in the name.
  return { known: true, questions: questions.filter((q) => !(q.k === 'size' && /\d{3}|\d+\s*(AH|R\d\d)/i.test(spec.name))) };
}

const LIMIT = { questions: 6, options: 10, label: 80, option: 60, text: 120 } as const;
const cut = (s: unknown, n: number) => String(s ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const slug = (s: unknown) => cut(s, 32).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
const KINDS = new Set(['pick', 'number', 'text']);
const ROLES = new Set(['spot', 'which', 'spec', 'qty']);

/** A part number, a percentage, a price: never a question's or a choice's words, whoever wrote them. */
export function forbiddenWord(s: string): boolean {
  if (/%|\b(AED|DHS?|USD|price|cost)\b/i.test(s)) return true;
  return s.split(/\s+/).some((w) => {
    const bare = w.replace(/[^A-Za-z0-9]/g, '');
    return bare.length >= 7 && /\d{4,}/.test(bare) && looksLikePn(w.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, ''));
  });
}

/** Questions from outside (the AI, a device): only a known shape, in limits; the rest is dropped without a word. */
export function cleanQuestions(raw: unknown, by: PartQuestion['by']): PartQuestion[] {
  const out: PartQuestion[] = [];
  for (const x of (Array.isArray(raw) ? raw : []).slice(0, 20)) {
    if (!x || typeof x !== 'object') continue;
    const r = x as Record<string, unknown>;
    const label = cut(r.label, LIMIT.label);
    const kind = String(r.kind ?? '') as PartQuestion['kind'];
    const role = String(r.role ?? 'spec') as PartQuestion['role'];
    if (label.length < 3 || !KINDS.has(kind) || !ROLES.has(role) || forbiddenWord(label)) continue;
    const k = slug(r.k) || slug(label);
    if (!k || out.some((q) => q.k === k)) continue;
    let options: PartOption[] | undefined;
    if (kind === 'pick') {
      options = [];
      for (const c of (Array.isArray(r.options) ? r.options : []).slice(0, LIMIT.options)) {
        const p = (typeof c === 'string' ? { label: c } : (c ?? {})) as Record<string, unknown>;
        const name = cut(p.label, LIMIT.option).toUpperCase();
        if (!name || forbiddenWord(name) || options.some((y) => y.label === name)) continue;
        const where = cut(p.where, LIMIT.label);
        options.push({ v: slug(p.v) || slug(name), label: name, ...(where && !forbiddenWord(where) ? { where } : {}) });
      }
      // «None of these» stands under every choice by itself.
      options = options.filter((y) => !/^(NONE|OTHER|NOT SURE|UNKNOWN|I DON.?T KNOW)\b/.test(y.label));
      const seen = new Set<string>();
      options = options.filter((y) => y.v && !seen.has(y.v) && seen.add(y.v));
      if (options.length < 2) continue;
    }
    const num = (v: unknown) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : undefined);
    const min = num(r.min);
    const max = num(r.max);
    const unit = cut(r.unit, 12);
    const why = cut(r.why, LIMIT.label);
    out.push({
      k,
      label,
      kind,
      role: kind === 'pick' || role === 'qty' ? role : 'spec',
      need: r.need !== false,
      ...(options ? { options } : {}),
      ...(kind === 'number' && unit ? { unit } : {}),
      ...(kind === 'number' && min !== undefined ? { min } : {}),
      ...(kind === 'number' && max !== undefined && (min === undefined || max >= min) ? { max } : {}),
      ...(why && !forbiddenWord(why) ? { why } : {}),
      by,
    });
    if (out.length === LIMIT.questions) break;
  }
  return out;
}

/** The tables' questions and the AI's, each thing asked once: about a place or «which one» — the tables' own when they have it. */
export function joinQuestions(own: PartQuestion[], more: PartQuestion[], spec: Pick<PartSpec, 'name' | 'attrs'>): PartQuestion[] {
  const spots = wordsOf(spec.name).spots as string[];
  const words = (q: PartQuestion) => (q.options ?? []).flatMap((x) => wordsOf(x.label).spots as string[]);
  const out = [...own];
  for (const q of more) {
    if (out.some((x) => x.k === q.k) || spec.attrs?.[q.k]) continue;
    if (out.length && own.some((x) => x.role === 'which')) continue; // which part first: the rest depends on it
    const mine = words(q);
    if (q.role === 'spot' && mine.length) {
      if (out.some((x) => words(x).some((s) => mine.includes(s)))) continue;
      // The name says it already.
      if (q.options!.every((x) => wordsOf(x.label).spots.length) && spots.some((s) => mine.includes(s))) continue;
    }
    if (q.role === 'which' && out.some((x) => x.role === 'which')) continue;
    out.push(q);
  }
  return out.slice(0, LIMIT.questions);
}

/** An answer as the record keeps it; none — it does not answer this question. */
export function cleanAnswer(q: PartQuestion, raw: unknown): PartAnswer | undefined {
  const r = (raw && typeof raw === 'object' ? raw : { v: raw }) as Record<string, unknown>;
  if (q.kind === 'pick') {
    const hit = q.options?.find((x) => x.v === String(r.v ?? ''));
    return hit ? { v: hit.v, label: hit.label } : undefined;
  }
  if (q.kind === 'number') {
    const text = String(r.v ?? '').trim().replace(',', '.');
    const n = Number(text);
    if (!text || !Number.isFinite(n) || n < (q.min ?? 0) || n > (q.max ?? 100_000)) return undefined;
    return { v: String(n), label: q.unit ? `${n} ${q.unit}` : String(n) };
  }
  const text = cut(r.v, LIMIT.text);
  return text ? { v: text, label: text } : undefined;
}

/** How much of what has to be known is known: the name and the quantity, and each needed question — counted, not guessed. */
export function completeness(questions: PartQuestion[], answers: Record<string, unknown>, checked: boolean): { done: number; total: number; pct: number } | undefined {
  if (!checked) return undefined;
  const need = questions.filter((q) => q.need).map((q) => q.k);
  const said = Object.keys(answers).filter((k) => !need.includes(k)).length;
  const total = 2 + need.length + said;
  const done = 2 + said + need.filter((k) => k in answers).length;
  return { done, total, pct: Math.floor((100 * done) / total) };
}
