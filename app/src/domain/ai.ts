import { canonicalMake, canonicalModel } from './carCatalog';
import { lineName } from './items';
import { detailCaps } from './lineDetail';
import type { Vehicle, VehicleType } from './types';
import { isVin, makeMatches, vinYear } from './vin';

/*
 * What the garage's AI says (v0.48 — Gemini on the garage's server, server/src/ai.mjs) and what of it the app takes:
 * the AI is asked, the app decides. Like a VIN read off a photo, nothing it says goes over what was typed — it fills
 * what is empty, and only what agrees with what the app knows itself. (A part's number found in the catalogues —
 * v0.48–v0.84 — is no longer asked: v0.85, the owner's decision.)
 */

/** The server's reading of a VIN. */
export interface AiVin {
  vin: string;
  make?: string;
  model?: string;
  year?: number;
  engine?: string;
  body?: string;
  confidence?: number;
  /** The official NHTSA decoder's facts it was given. */
  facts?: { make?: string; model?: string; year?: string } | null;
}

/** The server's answer about a part's name as typed. */
export interface AiName {
  fixed?: string;
  english?: string;
  isPart?: boolean;
  /** v0.91.7: a part, the labour charge, or work done to the car (a service); `kindSure` 0..1. */
  kind?: 'part' | 'labour' | 'service';
  kindSure?: number;
  confidence?: number;
}

/**
 * The kind the AI says for a line whose kind was the app's guess (v0.91.7): a part or work (the labour charge and a service
 * are both work lines) — only when it is sure (0.75); else the guess stays.
 */
export function aiKindOf(ai: AiName | undefined): 'part' | 'labor' | undefined {
  if (!ai?.kind || (ai.kindSure ?? 0) < 0.75) return undefined;
  return ai.kind === 'part' ? 'part' : 'labor';
}

type CarFields = Pick<Vehicle, 'make' | 'model' | 'year' | 'engine' | 'type'>;
const TYPES: VehicleType[] = ['pickup', 'van', 'bus', 'truck', 'suv', 'mpv', 'sedan'];

/** «TOYOTA» → «Toyota» (a make not in the catalogue, written in capitals). */
const titleCase = (s: string) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase()) : s);
const same = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
/** Two names of one model: «HiLux» and «Hilux», «Land Cruiser» and «Land Cruiser 200» — not «Land Cruiser» and «Veloz». */
export const sameModel = (a: string, b: string): boolean => {
  const x = a.toLowerCase().replace(/[^a-z0-9]/g, '');
  const y = b.toLowerCase().replace(/[^a-z0-9]/g, '');
  return !!x && !!y && (x === y || x.startsWith(y) || y.startsWith(x));
};

/**
 * What the AI's reading of a VIN puts in the car's card: only fields that are empty, only when it is sure enough, and
 * only what agrees with the VIN itself — its maker by its first characters, its year by its 10th (or the year 30 before:
 * the code repeats), the official decoder's year when it gave one. A car whose make is typed and is not the AI's keeps
 * its model too: one of them is wrong.
 */
/** How sure the AI must be of a VIN's model (and of a make its maker code does not confirm) — v1.48, by the garage's own cars. */
export const VIN_SUREST = 0.95;

export function vinFill(car: CarFields, vin: string, ai: AiVin, now = new Date()): Partial<CarFields> {
  const out: Partial<CarFields> = {};
  if (!isVin(vin) || ai.vin !== vin || (ai.confidence ?? 0) < 0.6) return out;
  const make = ai.make?.trim() ? titleCase(canonicalMake(ai.make)) : '';
  // The AI's make is not the VIN's maker: nothing it says about the car is taken.
  if (make && makeMatches(vin, make) === false) return out;
  if (make && car.make?.trim() && !same(canonicalMake(car.make), make)) return out;
  /*
   * v1.48 (the AI checked on the garage's own cars, `npm run ai:eval`: its wrong models — «Ertiga» said «Baleno», «Innova» —
   * «Avanza», a Hilux's VIN — «Mitsubishi L200» — came at 0.85–0.9, its right ones at 0.95–0.99): a model, and a make the VIN's own
   * maker code does not confirm, only when it is surest (the official decoder answers at 0.95). An empty field is better than a
   * wrong car (v0.88).
   */
  const surest = (ai.confidence ?? 0) >= VIN_SUREST;
  if (make && !car.make?.trim() && (surest || makeMatches(vin, make) === true)) out.make = make;
  const theMake = car.make?.trim() || out.make || '';
  if (ai.model?.trim() && !car.model?.trim() && theMake && surest) out.model = titleCase(canonicalModel(theMake, ai.model.trim())).slice(0, 40);
  const y = vinYear(vin, now);
  const factsYear = Number(ai.facts?.year) || undefined;
  if (ai.year && !car.year && y && (ai.year === y || ai.year === y - 30) && (!factsYear || factsYear === ai.year)) out.year = ai.year;
  // The card says another model than the AI (typed, or the garage's own car of the same VIN — v0.88): what the AI says
  // of the engine and the body is of another car.
  if (ai.model?.trim() && car.model?.trim() && !sameModel(canonicalModel(theMake, ai.model.trim()), canonicalModel(theMake, car.model.trim()))) return out;
  // Its engine and body are its model's (v1.48: not surest — not taken: a van's body for an SUV)
  if (!surest) return out;
  if (ai.engine?.trim() && !car.engine?.trim()) out.engine = ai.engine.trim().slice(0, 40);
  const body = ai.body?.trim().toLowerCase() as VehicleType | undefined;
  if (body && TYPES.includes(body) && !car.type) out.type = body;
  return out;
}

/**
 * Edits between two words, a swap of two letters side by side counted once (optimal string alignment). Three rows of
 * numbers, not a table of arrays (v0.54: called thousands of times a search, the table was most of a phone's work).
 */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const n = b.length;
  let before = new Uint16Array(n + 1);
  let prev = new Uint16Array(n + 1);
  let cur = new Uint16Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= n; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, before[j - 2] + 1);
      cur[j] = v;
    }
    [before, prev, cur] = [prev, cur, before];
  }
  return prev[n];
}

/**
 * The name as typed and the AI's spelling of it are the same words with typing mistakes put right: as many words, in
 * the same order, each a letter or two off (a quarter of the word at most), numbers and sizes exactly as typed.
 */
export function onlyTypos(typed: string, fixed: string): boolean {
  const a = typed.trim().toUpperCase().split(/\s+/).filter(Boolean);
  const b = fixed.trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (!a.length || !b.length) return false;
  // v1.19: a word split or two joined («SHOCKABSORBER» → «SHOCK ABSORBER», «AIR CON» ↔ «AIRCON») — the same letters, spaces
  // aside, a letter or two off; the numbers as typed; one or two words more or fewer at most
  if (a.length !== b.length) {
    if (Math.abs(a.length - b.length) > 2) return false;
    const digits = (ws: string[]) => ws.join(' ').match(/\d+/g)?.join(',') ?? '';
    if (digits(a) !== digits(b)) return false;
    const x = a.join('');
    return editDistance(x, b.join('')) <= Math.max(1, Math.ceil(x.length / 8));
  }
  return a.every((w, i) => {
    const v = b[i];
    if (/\d/.test(w) || /\d/.test(v)) return w === v;
    return editDistance(w, v) <= Math.max(1, Math.ceil(w.length / 4));
  });
}

/**
 * The typing mistakes alone out of an AI's answer that also said something its own way (v1.132, note №156: «FROMT LOW ARM…» — the AI
 * answered «FRONT LOWER ARM…»; LOW → LOWER is a rewording, so the whole answer went and FROMT stayed). A word typed that the answer
 * does not have, a letter or two off exactly one of the answer's own words, is put right; every other word stays as typed. Words of
 * four letters and more, no digits: «OIL» is never made «AIR».
 */
export function typosOf(typed: string, fixed: string): string {
  const a = typed.trim().toUpperCase().split(/\s+/).filter(Boolean);
  const b = fixed.trim().toUpperCase().split(/\s+/).filter(Boolean);
  const fresh = [...new Set(b.filter((w) => !a.includes(w)))];
  return a
    .map((w) => {
      if (w.length < 4 || /\d/.test(w) || b.includes(w)) return w;
      const near = fresh.filter((v) => v.length >= 4 && !/\d/.test(v) && editDistance(w, v) <= Math.ceil(w.length / 4) && !sameButEnding(w, v) && !markGlued(w, v));
      return near.length === 1 ? near[0] : w;
    })
    .join(' ');
}
/**
 * A side or a place written with the word («FRBUMPER», «R/MIRROR», «DOORLH», «FFENDR»): without it the word comes nearer to the answer's —
 * put right, it would lose FR, R, LH. And a word of another first letter is another word (two swapped — still a mistake).
 */
const markGlued = (w: string, v: string): boolean => {
  if (/[^\p{L}]/u.test(w) || /[^\p{L}]/u.test(v)) return true;
  if (w[0] !== v[0] && !(w[0] === v[1] && w[1] === v[0])) return true;
  const d = editDistance(w, v);
  return [1, 2].some((n) => editDistance(w.slice(n), v) < d || editDistance(w.slice(0, -n), v) < d);
};
/** One word in two forms («PAD» and «PADS», «ПЕРЕДНИЙ» and «ПЕРЕДНЯЯ»): the manager's own form, not a mistake. */
const sameButEnding = (a: string, b: string): boolean => {
  let n = 0;
  while (n < a.length && a[n] === b[n]) n++;
  return n >= 3 && a.length - n <= 2 && b.length - n <= 2 && (a.startsWith(b) || b.startsWith(a) || /[А-ЯЁ]/.test(a));
};

/**
 * What the AI changes in a part's name: its spelling, when only typing mistakes were put right and it is sure; and
 * its English name (the documents are in English) — for a name typed in Russian with no English one yet.
 */
export function nameFix(typed: string, ai: AiName, hasEnglish: boolean): { title?: string; english?: string } {
  const out: { title?: string; english?: string } = {};
  if (!ai.isPart || (ai.confidence ?? 0) < 0.7) return out;
  const was = lineName(typed.trim());
  const fixed = ai.fixed?.trim() ? lineName(ai.fixed.trim()) : '';
  if (fixed && fixed !== was) {
    const title = onlyTypos(was, fixed) ? fixed : typosOf(was, fixed);
    if (title !== was.replace(/\s+/g, ' ')) out.title = title;
  }
  const en = ai.english?.trim() ? lineName(ai.english.trim()) : '';
  if (!hasEnglish && /[а-яё]/i.test(was) && en && !/[а-яё]/i.test(en) && en.length <= 60) out.english = en;
  return out;
}

/** A line's description looked at by the AI (v1.33): its spelling put right (`fixed`), the same said in English. */
export interface AiDetail {
  fixed?: string;
  english?: string;
  confidence?: number;
}

/**
 * What the AI changes in a line's description (v1.33, the owner: «добавь также автоисправления с помощью ИИ в описаниях деталей»):
 * its spelling, when only typing mistakes were put right and it is sure (0.7) — the same words, in the same order; typed in Russian
 * for documents in English (`english`) — its English words, short (the description prints on the English quote and invoice). In
 * capitals, as descriptions are. Anything else — none (the words stay as typed).
 */
export function detailFix(typed: string, ai: AiDetail, english: boolean): string | undefined {
  const was = detailCaps(typed);
  if (!was || (ai.confidence ?? 0) < 0.7) return undefined;
  const words = (s: string) => s.replace(/·/g, ' ');
  if (english && /[а-яё]/i.test(was)) {
    const en = detailCaps(ai.english);
    return en && !/[а-яё]/i.test(en) && en.length <= Math.max(40, was.length * 3) && en.length <= 160 && en !== was ? en : undefined;
  }
  const fixed = detailCaps(ai.fixed);
  return fixed && fixed !== was && onlyTypos(words(was), words(fixed)) ? fixed : undefined;
}

/** The site a picture came from, as said under it («amayama.com» — a line's diagram kept from the AI's search before v0.85). */
export const siteOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
};
