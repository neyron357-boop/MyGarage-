import { domError } from './events';

/**
 * Keys of IndexedDB as SQLite text whose plain byte order IS the order of IndexedDB: number < date < string < binary < array.
 *
 * Text and not bytes: a string crosses from Hermes to SQLite cheaper than an array buffer. The order of IndexedDB is by UTF-16 units and
 * that of SQLite by UTF-8 bytes; they part at the surrogates (an emoji is "less" than U+E000 in the first, "more" in the second), so
 * units from U+D7FF up are written as three signs of their own. U+0000–U+0002 are written in two: U+0001 ends a string or an array.
 */
export type Key = number | string | Date | ArrayBuffer | Key[];

const END = '\u0001';
const LOW = '\u0002';
const HIGH = '\uD7FF';
const ODD = /[\u0000-\u0002\uD7FF-\uFFFF]/;

const bits = new DataView(new ArrayBuffer(8));
const hex8 = (n: number) => (n >>> 0).toString(16).padStart(8, '0');
const tagOf = (v: unknown) => Object.prototype.toString.call(v).slice(8, -1);

function numberText(n: number): string {
  bits.setFloat64(0, n === 0 ? 0 : n);
  const hi = bits.getUint32(0);
  const lo = bits.getUint32(4);
  return hi & 0x80000000 ? hex8(~hi) + hex8(~lo) : hex8(hi | 0x80000000) + hex8(lo);
}

function textNumber(s: string): number {
  const hi = parseInt(s.slice(0, 8), 16);
  const lo = parseInt(s.slice(8, 16), 16);
  const positive = hi >= 0x80000000;
  bits.setUint32(0, positive ? hi & 0x7fffffff : ~hi);
  bits.setUint32(4, positive ? lo : ~lo);
  return bits.getFloat64(0);
}

function stringText(s: string): string {
  if (!ODD.test(s)) return s;
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c <= 2) out += LOW + String.fromCharCode(c + 0x20);
    else if (c >= 0xd7ff) out += HIGH + String.fromCharCode(0x100 + (c >> 8), 0x100 + (c & 0xff));
    else out += s[i];
  }
  return out;
}

function bytesOf(v: ArrayBuffer | ArrayBufferView): Uint8Array {
  return ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : new Uint8Array(v);
}

/** The text of a key, or `null` when this is not a key at all. */
export function keyText(v: unknown, inside?: unknown[]): string | null {
  switch (typeof v) {
    case 'string':
      return `3${stringText(v)}${END}`;
    case 'number':
      return v !== v ? null : `1${numberText(v)}`;
    case 'object':
      break;
    default:
      return null;
  }
  if (v === null) return null;
  if (Array.isArray(v)) {
    if (inside?.includes(v)) return null;
    const path = inside ? [...inside, v] : [v];
    let out = '5';
    for (let i = 0; i < v.length; i++) {
      const one = keyText(v[i], path);
      if (one === null) return null;
      out += one;
    }
    return out + END;
  }
  const tag = tagOf(v);
  if (tag === 'Date') {
    const t = (v as Date).getTime();
    return t !== t ? null : `2${numberText(t)}`;
  }
  if (tag === 'ArrayBuffer' || ArrayBuffer.isView(v)) {
    let out = '4';
    for (const b of bytesOf(v as ArrayBuffer)) out += (b < 16 ? '0' : '') + b.toString(16);
    return out + END;
  }
  return null;
}

/** The text of a key; not a key — `DataError`, as the standard has it. */
export function needKey(v: unknown): string {
  const t = keyText(v);
  if (t === null) throw domError('DataError', 'The parameter is not a valid key.');
  return t;
}

/** The key a text was made of. */
export function textKey(text: string): Key {
  let at = 0;
  const read = (): Key => {
    const tag = text[at++];
    if (tag === '1' || tag === '2') {
      const n = textNumber(text.slice(at, (at += 16)));
      return tag === '1' ? n : new Date(n);
    }
    if (tag === '5') {
      const out: Key[] = [];
      while (text[at] !== END) out.push(read());
      at++;
      return out;
    }
    const end = text.indexOf(END, at);
    const raw = text.slice(at, end);
    at = end + 1;
    if (tag === '4') {
      const out = new Uint8Array(raw.length / 2);
      for (let i = 0; i < out.length; i++) out[i] = parseInt(raw.slice(i * 2, i * 2 + 2), 16);
      return out.buffer;
    }
    if (!ODD.test(raw)) return raw;
    let out = '';
    for (let i = 0; i < raw.length; i++) {
      if (raw[i] === LOW) out += String.fromCharCode(raw.charCodeAt(++i) - 0x20);
      else if (raw[i] === HIGH) out += String.fromCharCode(((raw.charCodeAt(++i) - 0x100) << 8) | (raw.charCodeAt(++i) - 0x100));
      else out += raw[i];
    }
    return out;
  };
  return read();
}

/** Texts of keys are compared as SQLite compares them: there are no surrogates in them, so by units is by bytes. */
export function compareKeys(a: unknown, b: unknown): -1 | 0 | 1 {
  const x = needKey(a);
  const y = needKey(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

// ── Key paths ──────────────────────────────────────────────────────────────

export type KeyPath = string | string[] | null;

// Any letter past ASCII is taken for one: `\p{…}` is not in every Hermes.
const NAME = /^[$_a-zA-Z\u0080-\uFFFF][$\w\u0080-\uFFFF]*$/;
const okPath = (p: string) => p === '' || p.split('.').every((s) => NAME.test(s));

export function checkKeyPath(path: unknown): KeyPath {
  if (path === null || path === undefined) return null;
  const list = Array.isArray(path) ? path.map(String) : [String(path)];
  if (!list.length || !list.every(okPath)) throw domError('SyntaxError', 'The keyPath argument contains an invalid key path.');
  return Array.isArray(path) ? list : list[0];
}

const NONE = Symbol('none');

function onePath(value: unknown, path: string): unknown {
  if (path === '') return value;
  let v = value;
  for (const name of path.split('.')) {
    if (typeof v === 'string' && name === 'length') v = v.length;
    else if (v === null || typeof v !== 'object') return NONE;
    else if (Object.prototype.hasOwnProperty.call(v, name)) v = (v as Record<string, unknown>)[name];
    else {
      const tag = tagOf(v);
      if ((tag === 'Blob' || tag === 'File') && ['size', 'type', 'name', 'lastModified'].includes(name)) v = (v as Record<string, unknown>)[name];
      else return NONE;
    }
  }
  return v;
}

/** What stands at the path: `{ none }` — nothing there; `text` null — there, but no key. */
export function keyAt(value: unknown, path: string | string[]): { none: boolean; text: string | null } {
  if (!Array.isArray(path)) {
    const v = onePath(value, path);
    return v === NONE ? { none: true, text: null } : { none: false, text: keyText(v) };
  }
  const parts: unknown[] = [];
  for (const p of path) {
    const v = onePath(value, p);
    if (v === NONE) return { none: true, text: null };
    parts.push(v);
  }
  return { none: false, text: keyText(parts) };
}

/** The entries a record has in an index: none, one, or — `multiEntry` — one for each different key of its array. */
export function indexTexts(value: unknown, path: string | string[], multi: boolean): string[] {
  if (multi && !Array.isArray(path)) {
    const v = onePath(value, path);
    if (Array.isArray(v)) {
      const out = new Set<string>();
      for (const one of v) {
        const t = keyText(one);
        if (t !== null) out.add(t);
      }
      return [...out];
    }
  }
  const { text } = keyAt(value, path);
  return text === null ? [] : [text];
}

/** Can a key made here be put into this value at the path (`autoIncrement` with a key path)? */
export function canPutKey(value: unknown, path: string): boolean {
  let v = value;
  const names = path.split('.');
  for (let i = 0; i < names.length; i++) {
    if (v === null || typeof v !== 'object') return false;
    if (i === names.length - 1 || !Object.prototype.hasOwnProperty.call(v, names[i])) return true;
    v = (v as Record<string, unknown>)[names[i]];
  }
  return false;
}

export function putKey(value: unknown, path: string, key: Key) {
  const names = path.split('.');
  let v = value as Record<string, unknown>;
  for (const n of names.slice(0, -1)) {
    if (!Object.prototype.hasOwnProperty.call(v, n)) v[n] = {};
    v = v[n] as Record<string, unknown>;
  }
  v[names[names.length - 1]] = key;
}

// ── Ranges ─────────────────────────────────────────────────────────────────

export class IdbKeyRange {
  constructor(
    readonly lower: unknown,
    readonly upper: unknown,
    readonly lowerOpen: boolean,
    readonly upperOpen: boolean,
  ) {}
  static only(v: unknown) {
    needKey(v);
    return new IdbKeyRange(v, v, false, false);
  }
  static lowerBound(v: unknown, open = false) {
    needKey(v);
    return new IdbKeyRange(v, undefined, !!open, true);
  }
  static upperBound(v: unknown, open = false) {
    needKey(v);
    return new IdbKeyRange(undefined, v, true, !!open);
  }
  static bound(lower: unknown, upper: unknown, lowerOpen = false, upperOpen = false) {
    const c = compareKeys(lower, upper);
    if (c > 0 || (c === 0 && (lowerOpen || upperOpen))) throw domError('DataError', 'The lower key is greater than the upper key.');
    return new IdbKeyRange(lower, upper, !!lowerOpen, !!upperOpen);
  }
  includes(v: unknown): boolean {
    const k = needKey(v);
    const r = rangeOf(this)!;
    if (r.lower !== null && (r.lowerOpen ? k <= r.lower : k < r.lower)) return false;
    return !(r.upper !== null && (r.upperOpen ? k >= r.upper : k > r.upper));
  }
}

/** A range in texts of keys, ready for SQL; `null` — everything. */
export interface TextRange {
  lower: string | null;
  upper: string | null;
  lowerOpen: boolean;
  upperOpen: boolean;
}

export function rangeOf(q: unknown, needed = false): TextRange | null {
  if (q === undefined || q === null) {
    if (needed) throw domError('DataError', 'No key or key range specified.');
    return null;
  }
  if (q instanceof IdbKeyRange) {
    return {
      lower: q.lower === undefined ? null : needKey(q.lower),
      upper: q.upper === undefined ? null : needKey(q.upper),
      lowerOpen: q.lowerOpen,
      upperOpen: q.upperOpen,
    };
  }
  const k = needKey(q);
  return { lower: k, upper: k, lowerOpen: false, upperOpen: false };
}
