import { matchPartName } from '../partsVocab';
import { pnKey, pnKeys } from '../partNumbers';
import type { PartCar, PartSpec, SpecField } from './types';

/*
 * What makes a part another part, and what does not: its name by meaning (not by letters), where it stands, how many, its number, the
 * car. A word order, a plural, «LH» for «LEFT», a typing mistake the dictionary knows — the same part. FRONT for REAR — another one.
 */

/** Words for the place on the car, as they are written here and there. */
const SPOT: Record<string, string> = {
  FRONT: 'FRONT', FR: 'FRONT', FRT: 'FRONT', FRONTAL: 'FRONT',
  REAR: 'REAR', BACK: 'REAR',
  LEFT: 'LEFT', LH: 'LEFT', LHS: 'LEFT', DRIVERSIDE: 'LEFT',
  RIGHT: 'RIGHT', RH: 'RIGHT', RHS: 'RIGHT',
  UPPER: 'UPPER', UP: 'UPPER', TOP: 'UPPER',
  LOWER: 'LOWER', LWR: 'LOWER', LOW: 'LOWER', BOTTOM: 'LOWER',
  INNER: 'INNER', INSIDE: 'INNER', INTERNAL: 'INNER', INR: 'INNER',
  OUTER: 'OUTER', OUTSIDE: 'OUTER', EXTERNAL: 'OUTER', OTR: 'OUTER',
};
const SPOT_RU: [stem: string, spot: string][] = [
  ['передн', 'FRONT'], ['перед', 'FRONT'], ['задн', 'REAR'], ['зад', 'REAR'], ['лев', 'LEFT'], ['прав', 'RIGHT'],
  ['верхн', 'UPPER'], ['нижн', 'LOWER'], ['внутрен', 'INNER'], ['наружн', 'OUTER'], ['внешн', 'OUTER'],
];
export const SPOT_WORDS = ['FRONT', 'REAR', 'LEFT', 'RIGHT', 'UPPER', 'LOWER', 'INNER', 'OUTER'] as const;
export type SpotWord = (typeof SPOT_WORDS)[number];
const SPOTS = new Set<string>(SPOT_WORDS);

/** Words that say nothing of which part it is: its kind and brand live elsewhere. */
const EMPTY = new Set(['THE', 'AND', 'OF', 'FOR', 'A', 'AN', 'WITH', 'SIDE', 'SIDES', 'GENUINE', 'ORIGINAL', 'ORG', 'OEM', 'AFTERMARKET', 'COPY', 'DUPLICATE', 'USED', 'NEW', 'NO', 'NOS', 'PC', 'PCS', 'PIECE', 'PIECES', 'REPLACE', 'REPLACEMENT', 'И', 'НА', 'ДЛЯ', 'С']);
/** One thing under two names. */
const ALIAS: Record<string, string> = {
  CRANKSHAFT: 'CRANK', CAMSHAFT: 'CAM', ABSORBER: 'SHOCK', STRUT: 'SHOCK', DISK: 'DISC', ROTOR: 'DISC', GEARBOX: 'GEAR', TRANSMISSION: 'GEAR', MOUNTING: 'MOUNT',
  HEADLAMP: 'HEADLIGHT', TAILLAMP: 'TAILLIGHT', BUSHING: 'BUSH', CV: 'CV', AXLE: 'SHAFT', CONDITIONER: 'AC', TYRE: 'TIRE', AIRCON: 'AC',
};

const cyr = (s: string) => /[а-яё]/i.test(s);

function single(w: string): string {
  if (w.length <= 3 || w.endsWith('SS') || /\d/.test(w)) return w;
  if (w.endsWith('IES')) return `${w.slice(0, -3)}Y`;
  if (/(SH|CH|X|S)ES$/.test(w)) return w.slice(0, -2);
  return w.endsWith('S') ? w.slice(0, -1) : w;
}

/**
 * A name's words by their meaning: what it is, and where. `loose` — typing mistakes put right too: to ask about a part, never to say two
 * names are one («HEADER HOSE» is a letter off «HEATER HOSE»).
 */
export function wordsOf(name: string, loose = false): { what: string[]; spots: SpotWord[] } {
  const raw = name.trim();
  const m = matchPartName(raw);
  const said = cyr(raw) ? m.english || raw : loose && m.known ? m.fixed || raw : raw;
  const upper = said
    .toUpperCase()
    .replace(/\bL\s*[/&+]\s*R\b/g, ' LEFT RIGHT ')
    // («BOTH» of a thing whose side is said is not its side: «CONTROL ARM LEFT WITH BOTH BUSHES»)
    .replace(/\bBOTH\b/g, /\b(LEFT|RIGHT|LH|RH)\b/i.test(name) ? ' ' : ' LEFT RIGHT ')
    .replace(/\bL\s*\/\s*H\b/g, ' LEFT ')
    .replace(/\bR\s*\/\s*H\b/g, ' RIGHT ')
    .replace(/\bA\s*\/\s*C\b/g, ' AC ')
    .replace(/\bF\/R\b/g, ' FRONT ');
  const what = new Set<string>();
  const spots = new Set<string>();
  for (const w of upper.split(/[^A-ZА-ЯЁ0-9]+/).filter(Boolean)) {
    const ru = cyr(w) ? SPOT_RU.find(([stem]) => w.toLowerCase().replace(/ё/g, 'е').startsWith(stem)) : undefined;
    const spot = SPOT[w] ?? ru?.[1];
    if (spot) {
      spots.add(spot);
      continue;
    }
    if (EMPTY.has(w)) continue;
    const s = single(w);
    if (!EMPTY.has(s)) what.add(ALIAS[s] ?? s);
  }
  // What the dictionary lost on the way (it knows no «upper» in a Russian name).
  if (cyr(raw))
    for (const w of raw.toLowerCase().replace(/ё/g, 'е').split(/[^а-яa-z0-9]+/)) {
      const spot = SPOT_RU.find(([stem]) => w.startsWith(stem));
      if (spot) spots.add(spot[1]);
    }
  return { what: [...what].sort(), spots: SPOT_WORDS.filter((s) => spots.has(s)) };
}

const key = (name: string) => {
  const w = wordsOf(name);
  return `${w.what.join(' ')}|${w.spots.join(' ')}`;
};

/** Two names of one part in one place. */
export const sameName = (a: string, b: string): boolean => a.trim().toUpperCase() === b.trim().toUpperCase() || key(a) === key(b);

const cut = (s: unknown, n: number) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
export const vinKey = (v?: string) => cut(v, 40).toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Another car: by the VIN when both have one, else by the plate and the model. A VIN written where there was none is the same car. */
export function sameCar(a: PartCar, b: PartCar): boolean {
  const va = vinKey(a.vin);
  const vb = vinKey(b.vin);
  if (va && vb) return va === vb;
  const plate = (c: PartCar) => cut(c.plate, 40).toUpperCase();
  if (a.id && b.id && a.id === b.id) return true;
  if (plate(a) && plate(b)) return plate(a) === plate(b);
  return !a.id || !b.id || a.id === b.id;
}

/** The number is the same, or one of them has none yet. */
export function samePnOrNew(was?: string, is?: string): boolean {
  const a = pnKeys(was);
  if (!a.length) return true;
  const b = pnKeys(is);
  return b.length ? a[0] === b[0] : false;
}

const attrsKey = (a?: Record<string, string>) =>
  Object.entries(a ?? {})
    .filter(([, v]) => v)
    .sort(([x], [y]) => (x < y ? -1 : 1))
    .map(([k, v]) => `${k}=${v.toUpperCase()}`)
    .join(';');

/** What of the spec is other than it was, for the mechanic to say «yes» again. */
export function specChanges(was: PartSpec, is: PartSpec): SpecField[] {
  const out: SpecField[] = [];
  if (!sameName(was.name, is.name)) out.push('name');
  if (was.qty !== is.qty) out.push('qty');
  if (!samePnOrNew(was.pn, is.pn)) out.push('pn');
  if (attrsKey(was.attrs) !== attrsKey(is.attrs)) out.push('attrs');
  if (!sameCar(was.car, is.car)) out.push('car');
  return out;
}

/** A short mark of a text (not a secret: only to tell one from another). */
export function markOf(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761);
    b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
}

/** The whole of the spec as it is shown: what a person said «yes» to is compared with this. */
export function specMark(s: PartSpec): string {
  return markOf([key(s.name), s.qty, pnKey(s.pn), attrsKey(s.attrs), vinKey(s.car.vin), s.car.id ?? ''].join('¦'));
}

/** How the places go into a name: «REAR MAIN SEAL», «FRONT UPPER CONTROL ARM LEFT» — as the garage's dictionary writes them. */
export function nameWith(name: string, spots: string[]): string {
  const have = new Set<string>(wordsOf(name).spots);
  const add = [...new Set(spots.flatMap((s) => (s === 'BOTH' ? ['LEFT', 'RIGHT'] : [s])))].filter((s) => SPOTS.has(s) && !have.has(s));
  const before = add.filter((s) => s !== 'LEFT' && s !== 'RIGHT').sort((a, b) => SPOT_WORDS.indexOf(a as SpotWord) - SPOT_WORDS.indexOf(b as SpotWord));
  const sides = add.filter((s) => s === 'LEFT' || s === 'RIGHT').sort();
  return cut([...before, name.trim(), sides.length === 2 ? 'LEFT AND RIGHT' : sides[0]].filter(Boolean).join(' '), 120);
}

export interface SpecDiff {
  field: 'name' | 'spot' | 'qty' | 'pn' | 'car' | 'attrs';
  a: string;
  b: string;
}

/** The difference in the words of the two: FRONT — REAR, and the numbers. */
export function specDiff(a: Partial<PartSpec>, b: Partial<PartSpec>): SpecDiff[] {
  const out: SpecDiff[] = [];
  if (a.name && b.name && !sameName(a.name, b.name)) {
    const x = wordsOf(a.name);
    const y = wordsOf(b.name);
    if (x.what.join(' ') === y.what.join(' ')) out.push({ field: 'spot', a: x.spots.join(' ') || '—', b: y.spots.join(' ') || '—' });
    else out.push({ field: 'name', a: a.name, b: b.name });
  }
  if (a.qty !== undefined && b.qty !== undefined && a.qty !== b.qty) out.push({ field: 'qty', a: String(a.qty), b: String(b.qty) });
  const pa = pnKeys(a.pn);
  const pb = pnKeys(b.pn);
  if (pa.length && pb.length && !pa.some((k) => pb.includes(k))) out.push({ field: 'pn', a: a.pn!, b: b.pn! });
  if (a.car && b.car && !sameCar(a.car, b.car)) out.push({ field: 'car', a: a.car.vin || a.car.plate || '—', b: b.car.vin || b.car.plate || '—' });
  return out;
}

/** A spec written by a person or a device, put in order and in its limits. */
export function cleanSpec(s: Partial<PartSpec> | undefined): PartSpec | undefined {
  const name = cut(s?.name, 120).toUpperCase();
  if (name.length < 2) return undefined;
  const qty = Number(s?.qty);
  const car = (s?.car ?? {}) as PartCar;
  const attrs = Object.fromEntries(
    Object.entries(s?.attrs ?? {})
      .slice(0, 16)
      .map(([k, v]) => [cut(k, 32), cut(v, 80)] as const)
      .filter(([k, v]) => k && v),
  );
  const pn = cut(s?.pn, 60);
  return {
    name,
    qty: Number.isFinite(qty) && qty > 0 && qty <= 999 ? Math.round(qty * 100) / 100 : 1,
    ...(s?.unit ? { unit: cut(s.unit, 8) } : {}),
    ...(pnKeys(pn).length ? { pn } : {}),
    ...(Object.keys(attrs).length ? { attrs } : {}),
    car: {
      ...(car.id ? { id: cut(car.id, 64) } : {}),
      ...(car.vin ? { vin: cut(car.vin, 40) } : {}),
      ...(car.plate ? { plate: cut(car.plate, 40) } : {}),
      ...(car.make ? { make: cut(car.make, 40) } : {}),
      ...(car.model ? { model: cut(car.model, 60) } : {}),
      ...(Number(car.year) ? { year: Number(car.year) } : {}),
      ...(car.engine ? { engine: cut(car.engine, 60) } : {}),
    },
  };
}
