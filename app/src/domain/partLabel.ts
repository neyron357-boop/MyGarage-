import { CAR_MAKES, canonicalMake, canonicalModel, modelsFor } from './carCatalog';
import { lineName } from './items';
import { pnKey, pnKeys } from './partNumbers';
import type { StockPart } from './types';

/*
 * A stock part off its photo (v1.47.1, the owner's note #41: «добавить возможность сфоткать товар с названием товара и номерами
 * деталей и бренд и тд, чтобы автовставились поля, также с фото; использовать ИИ мастерской»): what the garage's AI read off the
 * box, the label or the part (server/src/ai.mjs `label`) — and what of it the app takes. Pure.
 *
 * Taken only what can be checked: a name in capitals; numbers that are numbers (not a barcode, a year, a placeholder); a make the
 * catalogue knows, its model only when the catalogue has it; and only into a field that is empty — what the manager typed stays.
 */

/** The server's answer. */
export interface AiPartLabel {
  isPart?: boolean;
  name?: string;
  partNumbers?: string[];
  brand?: string;
  kind?: string;
  make?: string;
  model?: string;
  confidence?: number;
}

/** What the photo says of the part. */
export interface LabelRead {
  name?: string;
  partNumber?: string;
  brand?: string;
  kind?: 'oem' | 'aftermarket';
  make?: string;
  model?: string;
}

export type LabelField = keyof LabelRead;

/** Below this the AI is not sure enough of what it read: nothing is taken. */
export const LABEL_SURE = 0.5;
/** At most this many numbers kept in the field (the maker's own first, «A / B / C» — each found by `pnKeys`). */
const MAX_NUMBERS = 3;

const words = (s?: string) => (s ?? '').replace(/\s+/g, ' ').trim();

/** A number printed on a part: letters and digits with a digit among them; not a barcode (12–13 digits), a year or a placeholder. */
export function labelNumber(s?: string): string | undefined {
  const t = words(s).replace(/^(P\/?N|PART\s*(NO|NUMBER)|REF|OEM|ART(\.|ICLE)?\s*(NO)?)[\s.:#-]*/i, '');
  const k = pnKey(t);
  if (k.length < 4 || k.length > 20 || !/\d/.test(k)) return undefined;
  if (/^\d{12,13}$/.test(k)) return undefined;
  if (/^(19|20)\d{2}$/.test(k)) return undefined;
  if (!pnKeys(t).length) return undefined;
  return t;
}

/** What the app takes of the AI's answer (nothing: not a part, not sure, nothing readable). */
export function labelRead(a?: AiPartLabel | null): LabelRead | undefined {
  if (!a || a.isPart === false || !(Number(a.confidence) >= LABEL_SURE)) return undefined;
  const out: LabelRead = {};
  const name = lineName(words(a.name).slice(0, 80));
  if (name && /[A-Z]/.test(name)) out.name = name;
  const seen = new Set<string>();
  const numbers: string[] = [];
  for (const n of Array.isArray(a.partNumbers) ? a.partNumbers : []) {
    const t = labelNumber(String(n ?? ''));
    if (!t || seen.has(pnKey(t))) continue;
    seen.add(pnKey(t));
    numbers.push(t);
    if (numbers.length >= MAX_NUMBERS) break;
  }
  if (numbers.length) out.partNumber = numbers.join(' / ');
  const brand = lineName(words(a.brand).slice(0, 40));
  if (brand && /[A-Z]/.test(brand)) out.brand = brand;
  if (a.kind === 'oem' || a.kind === 'aftermarket') out.kind = a.kind;
  const make = canonicalMake(words(a.make));
  if (make && CAR_MAKES.includes(make)) {
    out.make = make;
    const model = canonicalModel(make, words(a.model));
    if (model && modelsFor(make).includes(model)) out.model = model;
  }
  return Object.keys(out).length ? out : undefined;
}

/** The fields of a stock part the photo fills. */
type Fillable = Pick<StockPart, 'name' | 'partNumber' | 'brand' | 'kind' | 'make' | 'model'>;

/**
 * The read put into the part's empty fields only — what was typed stays; a model only with its own make (an empty make, or the
 * same one). What was filled — for the AI's mark and «Отменить».
 */
export function labelFill<T extends Partial<Fillable>>(current: T, read: LabelRead): { next: T; filled: LabelField[] } {
  const next = { ...current };
  const filled: LabelField[] = [];
  const empty = (v?: string) => !words(v);
  const put = <K extends LabelField>(k: K, v: LabelRead[K]) => {
    if (!v) return;
    (next as Record<string, unknown>)[k] = v;
    filled.push(k);
  };
  if (empty(current.name)) put('name', read.name);
  if (empty(current.partNumber)) put('partNumber', read.partNumber);
  if (empty(current.brand)) put('brand', read.brand);
  if (!current.kind) put('kind', read.kind);
  if (empty(current.make)) {
    put('make', read.make);
    if (read.make && empty(current.model)) put('model', read.model);
  } else if (read.make && canonicalMake(current.make!) === read.make && empty(current.model)) put('model', read.model);
  return { next, filled };
}
