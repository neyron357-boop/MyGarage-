import { domError } from './events';

/**
 * A value of the database as text — the structured clone of IndexedDB, kept in SQLite.
 *
 * Plain JSON goes as it is and comes back by `JSON.parse` alone: that is nearly every record of the garage. What JSON does not hold
 * (undefined, Date, NaN, −0, Map, Set, typed arrays, Blob, a loop…) makes the text begin with `#`, and stands in it as `{"$": kind, …}`.
 * Bytes are never in the text: they are in a table of their own, the text knows their place in the record's list (`refs`).
 */

/** What a Blob is on this platform: Node and browsers have theirs; React Native's keeps its bytes on the native side. */
export interface BlobPort {
  is(v: unknown): v is BlobLike;
  read(b: BlobLike): Promise<Uint8Array>;
  /** `load` (a part of the bytes, or all) may be called at once or when they are asked for: the bytes under an id never change, and a record thrown away leaves them to the Blobs not read yet. */
  make(load: (from?: number, to?: number) => Uint8Array, about: { type: string; size: number; name?: string; lastModified?: number }): BlobLike;
}
export interface BlobLike {
  readonly size: number;
  readonly type: string;
  readonly name?: string;
  readonly lastModified?: number;
}

export const standardBlobs: BlobPort = {
  is: (v): v is BlobLike => typeof Blob !== 'undefined' && v instanceof Blob,
  read: async (b) => new Uint8Array(await (b as Blob).arrayBuffer()),
  make(load, { type, name, lastModified }) {
    const bytes = load() as Uint8Array<ArrayBuffer>;
    return name !== undefined && typeof File !== 'undefined' ? new File([bytes], name, { type, lastModified }) : new Blob([bytes], { type });
  },
};

export type Ref = { bytes: Uint8Array } | { blob: BlobLike };
export interface Packed {
  text: string;
  refs: Ref[];
}

const refuse = (what: string) => domError('DataCloneError', `${what} could not be cloned.`);
const tagOf = (v: object) => Object.prototype.toString.call(v).slice(8, -1);
const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const set = (o: Record<string, unknown>, k: string, v: unknown) =>
  k === '__proto__' ? Object.defineProperty(o, k, { value: v, enumerable: true, configurable: true, writable: true }) : (o[k] = v);
const UNCLONEABLE = new Set(['Promise', 'WeakMap', 'WeakSet', 'WeakRef', 'Generator', 'Proxy']);

export function pack(value: unknown, blobs: BlobPort): Packed {
  const refs: Ref[] = [];
  const seen = new Map<object, number>();
  let odd = false;
  const special = (o: object) => {
    odd = true;
    return o;
  };
  const walk = (v: unknown): unknown => {
    switch (typeof v) {
      case 'string':
      case 'boolean':
        return v;
      case 'number':
        return Number.isFinite(v) && !Object.is(v, -0) ? v : special({ $: 'n', v: Object.is(v, -0) ? '-0' : String(v) });
      case 'undefined':
        return special({ $: 'u' });
      case 'bigint':
        return special({ $: 'i', v: String(v) });
      case 'object':
        break;
      default:
        throw refuse(String(v));
    }
    if (v === null) return v;
    const before = seen.get(v);
    if (before !== undefined) return special({ $: 'r', v: before });
    seen.set(v, seen.size);
    if (Array.isArray(v)) return list(v);
    if (blobs.is(v)) {
      const about = v.name === undefined ? {} : { n: v.name, l: v.lastModified };
      return special({ $: 'f', i: refs.push({ blob: v }) - 1, t: v.type, s: v.size, ...about });
    }
    const tag = tagOf(v);
    if (tag !== 'Object') {
      if (tag === 'Date') {
        const t = (v as Date).getTime();
        return special({ $: 'd', v: t !== t ? null : t });
      }
      if (tag === 'ArrayBuffer') return special({ $: 'b', c: tag, i: refs.push({ bytes: new Uint8Array((v as ArrayBuffer).slice(0)) }) - 1 });
      if (ArrayBuffer.isView(v)) {
        const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength).slice();
        // A Buffer of Node is a Uint8Array: what it is called is its own matter.
        return special({ $: 'b', c: tag, i: refs.push({ bytes }) - 1 });
      }
      if (v instanceof Map) return special({ $: 'm', v: [...v].map(([k, x]) => [walk(k), walk(x)]) });
      if (v instanceof Set) return special({ $: 's', v: [...v].map(walk) });
      if (tag === 'RegExp') return special({ $: 'x', s: (v as RegExp).source, f: (v as RegExp).flags });
      if (tag === 'Error') return special({ $: 'e', n: (v as Error).name, m: (v as Error).message, s: (v as Error).stack });
      if (UNCLONEABLE.has(tag)) throw refuse(`#<${tag}>`);
    }
    return fields(v as Record<string, unknown>);
  };
  /** A list as it is; a copy only from the first item that changed. */
  const list = (a: unknown[]): unknown => {
    if (Object.keys(a).length !== a.length) return special({ $: 'a', n: a.length, v: Object.keys(a).map((k) => [k, walk((a as never)[k])]) });
    let out: unknown[] | null = null;
    for (let i = 0; i < a.length; i++) {
      const w = walk(a[i]);
      if (out) out.push(w);
      else if (w !== a[i]) (out = a.slice(0, i)).push(w);
    }
    return out ?? a;
  };
  const fields = (o: Record<string, unknown>): unknown => {
    const keys = Object.keys(o);
    let out: Record<string, unknown> | null = null;
    // `JSON.stringify` would ask an inherited `toJSON` what to write: such an object goes by its fields.
    if (typeof o.toJSON === 'function') out = {};
    for (let i = 0; i < keys.length; i++) {
      const v = o[keys[i]];
      const w = walk(v);
      if (!out && w !== v) {
        out = {};
        for (let j = 0; j < i; j++) set(out, keys[j], o[keys[j]]);
      }
      if (out) set(out, keys[i], w);
    }
    return own(o, '$') ? special({ $: 'o', v: out ?? o }) : (out ?? o);
  };
  const top = walk(value);
  const text = JSON.stringify(top);
  return { text: odd ? `#${text}` : text, refs };
}

/** The value of a text. `bytes(i, about)` gives the i-th of the record's bytes; for a Blob — a Blob. */
export function unpack(text: string, bytes: (i: number) => Uint8Array, blob: (i: number, about: Parameters<BlobPort['make']>[1]) => BlobLike | null): unknown {
  if (text[0] !== '#') return JSON.parse(text);
  const seen: unknown[] = [];
  const keep = <T>(v: T): T => {
    seen.push(v);
    return v;
  };
  const walk = (v: any): unknown => {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) {
      keep(v);
      for (let i = 0; i < v.length; i++) v[i] = walk(v[i]);
      return v;
    }
    if (!own(v, '$')) return fields(keep(v));
    switch (v.$) {
      case 'u':
        return undefined;
      case 'n':
        return Number(v.v);
      case 'i':
        return BigInt(v.v);
      case 'r':
        return seen[v.v];
      case 'o':
        return fields(keep(v.v));
      case 'd':
        return keep(new Date(v.v === null ? NaN : v.v));
      case 'x':
        return keep(new RegExp(v.s, v.f));
      case 'e': {
        const Kind = ({ EvalError, RangeError, ReferenceError, SyntaxError, TypeError, URIError } as Record<string, ErrorConstructor>)[v.n] ?? Error;
        const e = new Kind(v.m);
        if (v.s !== undefined) Object.defineProperty(e, 'stack', { value: v.s, configurable: true, writable: true });
        return keep(e);
      }
      case 'f':
        return keep(blob(v.i, { type: v.t, size: v.s, ...(v.n === undefined ? {} : { name: v.n, lastModified: v.l }) }));
      case 'b': {
        const raw = bytes(v.i);
        const buffer = raw.byteOffset === 0 && raw.byteLength === raw.buffer.byteLength ? raw.buffer : raw.slice().buffer;
        if (v.c === 'ArrayBuffer') return keep(buffer);
        return keep(new (globalThis as unknown as Record<string, new (b: ArrayBufferLike) => unknown>)[v.c](buffer));
      }
      case 'a': {
        const out = keep(new Array(v.n)) as unknown as Record<string, unknown>;
        for (const [k, x] of v.v) out[k] = walk(x);
        return out;
      }
      case 'm': {
        const out = keep(new Map());
        for (const [k, x] of v.v) {
          const key = walk(k);
          out.set(key, walk(x));
        }
        return out;
      }
      case 's': {
        const out = keep(new Set());
        for (const x of v.v) out.add(walk(x));
        return out;
      }
      default:
        throw domError('DataError', `Unknown kind of value: ${String(v.$)}`);
    }
  };
  const fields = (o: Record<string, unknown>) => {
    for (const k of Object.keys(o)) set(o, k, walk(o[k]));
    return o;
  };
  return walk(JSON.parse(text.slice(1)));
}
