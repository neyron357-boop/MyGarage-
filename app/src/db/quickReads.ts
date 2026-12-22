import Dexie, { cmp, type PromiseExtended, type Table } from 'dexie';

/*
 * The database answers at once, not record by record (v1.108, the speed audit on the garage's own data).
 *
 * Dexie walks a cursor wherever a read is more than one range of keys: `filter`, `anyOf`, `noneOf`, and any read backwards on an
 * iPhone. Every step of a cursor is a turn of the page's own thread — the next record is asked for only when that thread is free to
 * hear of the last one. While a screen is being built it seldom is: at the garage's start its customers came in 3.1 s, the
 * photos of the open jobs in 2.4 s, 21 expense categories in 2.3 s. The same records asked for in one request (`getAll`) are one turn.
 *
 * So, for the reads the app makes (`toArray`, `sortBy`, `first`, `last`, `count`, `primaryKeys`):
 *   · `filter` / `and` — the range read at once, then filtered in memory;
 *   · `anyOf` — a request a key, all asked together; for many keys of a table not much larger than that — the table at once;
 *   · `noneOf` — a request for each stretch between the keys;
 *   · `reverse` — read forwards and turned round.
 * What comes back is what Dexie gives, in its order (quickReads.test.ts holds the two side by side). Writes over a collection
 * (`modify`, `delete`), `each`, `offset`, `until`, `distinct`, `or` — Dexie's own way, as ever; the photos' files (`mediaBlobs`) too:
 * those are not to be brought into memory all together.
 *
 * Nothing to remember when writing a read: `db.items.filter(…).toArray()` is quick by itself.
 */

type Rec = Record<string, unknown>;
type Test = (r: any) => boolean;

/** What gives a collection's records without a cursor, and what is done to them after. */
interface Made {
  read: () => PromiseExtended<unknown[]>;
  /** Their primary keys alone, while nothing filters them. */
  keys?: () => PromiseExtended<unknown[]>;
  filters: Test[];
  reversed: boolean;
  limit: number;
}

/** Dexie's collection and where clause, as far as this looks into them (dexie 4.4, `_ctx`). */
interface Ctx {
  table: Table;
  index?: string | null;
  range: { type: number };
  dir: 'next' | 'prev';
  filter: unknown;
  algorithm: unknown;
  replayFilter: unknown;
  or?: unknown;
  unique: string;
  offset: number;
  limit: number;
  error?: unknown;
}
type Coll = { _ctx: Ctx; clone(props?: object): Coll; toArray(cb?: unknown): PromiseExtended<unknown[]>; [k: string]: any };

/** Tables read only as Dexie does: a photo's file at a time. */
const BY_ITSELF = new Set(['mediaBlobs']);

/** So many records of a table cost about as much as one more request (measured in Chrome: a request 0.35 ms and Dexie's work around it, a record 0.04 ms). */
const PER_ASK = 12;
/** Fewer keys than this — a request each, whatever the table. */
const FEW = 8;
/** A table's size is asked again when it was learnt longer ago. */
const SIZE_MS = 10 * 60_000;

const ANY = 3; // Dexie's range of every key

export function installQuickReads(db: Dexie): void {
  const made = new WeakMap<object, Made>();
  const C = db.Collection.prototype as unknown as Record<string, any>;
  const W = db.WhereClause.prototype as unknown as Record<string, any>;
  const own = {
    filter: C.filter,
    limit: C.limit,
    reverse: C.reverse,
    toArray: C.toArray,
    count: C.count,
    primaryKeys: C.primaryKeys,
    offset: C.offset,
    until: C.until,
    distinct: C.distinct,
    raw: C.raw,
    anyOf: W.anyOf,
    noneOf: W.noneOf,
  };

  /** The sizes of the tables, learnt from what is read whole (and asked for when a read by many keys has to choose). */
  const sizes = new Map<string, { n: number; at: number }>();
  const learn = (table: string, n: number) => void sizes.set(table, { n, at: Date.now() });

  /** A stretch of keys and nothing more: Dexie reads it in one request. */
  const plain = (c: Coll): boolean => {
    const x = c._ctx;
    return !BY_ITSELF.has(x.table.name) && !x.filter && !x.algorithm && !x.or && !x.replayFilter && !x.unique && !x.offset && x.limit === Infinity && !x.error;
  };
  /** The collection as it stands: what is done to it after does not reach this copy. */
  const still = (c: Coll, more: Partial<Ctx> = {}): Coll => {
    const ctx: Rec = {};
    for (const k in c._ctx) ctx[k] = (c._ctx as unknown as Rec)[k];
    return c.clone({ ...ctx, ...more });
  };
  /** Dexie's own read of a stretch; a whole table says its size by the way. */
  const read = (c: Coll): PromiseExtended<unknown[]> => {
    const whole = c._ctx.range?.type === ANY && !c._ctx.index;
    const p = own.toArray.call(c) as PromiseExtended<unknown[]>;
    return whole ? p.then((l) => (learn(c._ctx.table.name, l.length), l)) : p;
  };
  const after = (list: unknown[], m: Made): unknown[] => {
    let out = list;
    for (const f of m.filters) out = out.filter(f);
    if (m.reversed) out.reverse();
    return out.length > m.limit ? out.slice(0, m.limit) : out;
  };

  C.filter = function (this: Coll, f: Test) {
    const m = made.get(this);
    const base = !m && plain(this) ? still(this, { dir: 'next' }) : undefined;
    const reversed = this._ctx.dir === 'prev';
    const c = own.filter.call(this, f);
    // (a filter after a limit looks at the limited ones only: Dexie's own way)
    if (m && m.limit < Infinity) made.delete(this);
    else if (m) made.set(this, { ...m, keys: undefined, filters: [...m.filters, f] });
    else if (base) made.set(this, { read: () => read(base), filters: [f], reversed, limit: Infinity });
    return c;
  };
  C.limit = function (this: Coll, n: number) {
    const m = made.get(this);
    const c = own.limit.call(this, n);
    if (m) made.set(this, { ...m, limit: Math.min(m.limit, n) });
    return c;
  };
  C.reverse = function (this: Coll) {
    const m = made.get(this);
    const c = own.reverse.call(this);
    if (m) made.set(this, { ...m, reversed: !m.reversed });
    return c;
  };
  for (const k of ['offset', 'until', 'distinct', 'raw'] as const) {
    C[k] = function (this: Coll, ...a: unknown[]) {
      made.delete(this);
      return own[k].apply(this, a);
    };
  }

  C.toArray = function (this: Coll, cb?: (list: unknown[]) => unknown) {
    const m = made.get(this);
    if (m) return m.read().then((l) => after(l, m)).then(cb as never);
    if (!plain(this)) return own.toArray.call(this, cb);
    if (this._ctx.dir === 'prev') return read(still(this, { dir: 'next' })).then((l) => l.reverse()).then(cb as never);
    return read(this).then(cb as never);
  };
  C.count = function (this: Coll, cb?: (n: number) => unknown) {
    return made.has(this) ? this.toArray().then((l) => l.length).then(cb as never) : own.count.call(this, cb);
  };
  C.primaryKeys = function (this: Coll, cb?: (keys: unknown[]) => unknown) {
    const m = made.get(this);
    if (!m) return own.primaryKeys.call(this, cb);
    if (m.keys) return m.keys().then((l) => after(l, m)).then(cb as never);
    const path = this._ctx.table.schema.primKey.keyPath as string;
    return this.toArray().then((l) => l.map((r) => Dexie.getByKeyPath(r as object, path))).then(cb as never);
  };

  const keysOf = (args: unknown[]): unknown[] => {
    const a = args.length === 1 ? args[0] : args;
    const list = Array.isArray(a) ? a : typeof a === 'object' && a && Symbol.iterator in a ? [...(a as Iterable<unknown>)] : [a];
    return [...new Set(list)].sort((x, y) => cmp(x, y));
  };
  /** A table's size — known, or asked for now. */
  const sizeOf = (table: Table): PromiseExtended<number> => {
    const known = sizes.get(table.name);
    if (known && Date.now() - known.at < SIZE_MS) return Dexie.Promise.resolve(known.n) as unknown as PromiseExtended<number>;
    return table.count().then((n) => (learn(table.name, n), n));
  };
  /** The records of these keys, by key and then by primary key, as the index has them. */
  const ofKeys = (table: Table, index: string | null | undefined, keys: unknown[]): PromiseExtended<unknown[]> => {
    if (!index) return table.bulkGet(keys as never[]).then((l) => l.filter((r) => r !== undefined));
    const each = () => Dexie.Promise.all(keys.map((k) => table.where(index).equals(k as never).toArray())).then((l) => l.flat()) as unknown as PromiseExtended<unknown[]>;
    if (keys.length < FEW || table.schema.idxByName[index]?.multi || table.schema.idxByName[index]?.compound) return each();
    return sizeOf(table).then((n) => {
      if (n > keys.length * PER_ASK) return each();
      return (table.toCollection() as unknown as Coll).toArray().then((all) => {
        const by = new Map<unknown, unknown[]>(keys.map((k) => [k, []]));
        for (const r of all) by.get(Dexie.getByKeyPath(r as object, index))?.push(r);
        return [...by.values()].flat();
      });
    });
  };

  W.anyOf = function (this: { _ctx: { table: Table; index?: string | null; or?: unknown } }, ...args: unknown[]) {
    const c: Coll = own.anyOf.apply(this, args);
    const { table, index, or } = this._ctx;
    if (or || c._ctx.error || BY_ITSELF.has(table.name)) return c;
    const keys = keysOf(args);
    if (keys.length)
      made.set(c, {
        read: () => ofKeys(table, index, keys),
        keys: index ? () => Dexie.Promise.all(keys.map((k) => own.primaryKeys.call(table.where(index).equals(k as never)))).then((l) => l.flat()) as unknown as PromiseExtended<unknown[]> : undefined,
        filters: [],
        reversed: false,
        limit: Infinity,
      });
    return c;
  };
  W.noneOf = function (this: { _ctx: { table: Table; index?: string | null; or?: unknown } }, ...args: unknown[]) {
    const c: Coll = own.noneOf.apply(this, args);
    const { table, index, or } = this._ctx;
    if (or || c._ctx.error || BY_ITSELF.has(table.name)) return c;
    const keys = keysOf(args) as never[];
    if (keys.length) {
      const name = index ?? ':id';
      const stretches = () => [table.where(name).below(keys[0]), ...keys.slice(1).map((k, i) => table.where(name).between(keys[i], k, false, false)), table.where(name).above(keys[keys.length - 1])];
      made.set(c, {
        read: () => Dexie.Promise.all(stretches().map((s) => s.toArray())).then((l) => l.flat()) as unknown as PromiseExtended<unknown[]>,
        keys: () => Dexie.Promise.all(stretches().map((s) => s.primaryKeys())).then((l) => l.flat()) as unknown as PromiseExtended<unknown[]>,
        filters: [],
        reversed: false,
        limit: Infinity,
      });
    }
    return c;
  };
}
