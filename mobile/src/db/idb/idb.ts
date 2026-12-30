import { pack, unpack, type BlobLike, type BlobPort, type Packed } from './clone';
import { domError, IdbEvent, IdbVersionChangeEvent, isDomError, Target } from './events';
export { IdbKeyRange } from './keys';
import { canPutKey, checkKeyPath, compareKeys, IdbKeyRange, indexTexts, keyAt, needKey, putKey, rangeOf, textKey, type KeyPath, type TextRange } from './keys';
import type { SqlDatabase } from './sql';
import { Store, type DbInfo, type Dir, type IndexInfo, type Row, type Source, type StoreInfo } from './store';

/**
 * IndexedDB over SQLite: the part of the standard that Dexie and the app stand on.
 *
 * Transactions. SQLite has one connection here and one open transaction, so of IndexedDB's transactions that write only one runs at a
 * time; those that read run beside it when their stores are others, as the standard has it. Each waits for those made before it.
 *
 * Its life. A request is answered in a task of its own, and what its listener does — with every microtask after it — may ask for more. When a
 * task comes and nothing is asked, the transaction commits itself. Dexie stands on exactly this; so `nextTask` must be a real task,
 * not a microtask (React Native's `setImmediate` is one — never give it here).
 */
export interface IdbOptions {
  blobs?: BlobPort;
  nextTask?: (fn: () => void) => void;
}

type Handler = ((ev: any) => unknown) | null;
type Mode = 'readonly' | 'readwrite' | 'versionchange';

function defaultTask(): (fn: () => void) => void {
  const g = globalThis as any;
  if (g.process?.versions?.node && typeof g.setImmediate === 'function') {
    const now = g.setImmediate;
    return (fn) => void now(fn);
  }
  if (typeof g.MessageChannel === 'function') {
    const line: (() => void)[] = [];
    const channel = new g.MessageChannel();
    channel.port1.onmessage = () => line.shift()?.();
    return (fn) => {
      line.push(fn);
      channel.port2.postMessage(0);
    };
  }
  const later = g.setTimeout;
  return (fn) => void later(fn, 0);
}

/** A list of names as the DOM has it: an array with `contains` and `item`. */
function nameList(names: Iterable<string>): string[] & { contains(s: string): boolean; item(i: number): string | null } {
  const list = [...names].sort() as any;
  Object.defineProperty(list, 'contains', { value: (s: string) => list.includes(s) });
  Object.defineProperty(list, 'item', { value: (i: number) => list[i] ?? null });
  return list;
}

// ── Who waits for whom ─────────────────────────────────────────────────────

interface Lock {
  write: boolean;
  scope: Set<number>;
  started: boolean;
  start(): void;
}

class Engine {
  readonly store: Store;
  readonly nextTask: (fn: () => void) => void;
  readonly blobs: BlobPort;
  private locks: Lock[] = [];

  constructor(sql: SqlDatabase, o: IdbOptions) {
    this.store = new Store(sql, o.blobs);
    this.blobs = this.store.blobs;
    this.nextTask = o.nextTask ?? defaultTask();
  }

  take(lock: Lock) {
    this.locks.push(lock);
    this.pump();
  }
  give(lock: Lock) {
    this.locks = this.locks.filter((l) => l !== lock);
    this.pump();
  }
  private pump() {
    const list = this.locks;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.started) continue;
      let free = true;
      for (let j = 0; j < i && free; j++) free = !((a.write && list[j].write) || ((a.write || list[j].write) && meets(a.scope, list[j].scope)));
      if (free) {
        a.started = true;
        a.start();
      }
    }
  }
}

function meets(a: Set<number>, b: Set<number>): boolean {
  for (const x of a) if (b.has(x)) return true;
  return false;
}

// ── Requests ───────────────────────────────────────────────────────────────

export class IdbRequest extends Target {
  onsuccess: Handler = null;
  onerror: Handler = null;
  readyState: 'pending' | 'done' = 'pending';
  /** @internal */ _result: unknown = undefined;
  /** @internal */ _error: Error | null = null;
  constructor(
    readonly source: unknown,
    public transaction: IdbTransaction | null,
  ) {
    super();
  }
  protected get parent(): Target | null {
    return this.transaction;
  }
  get result(): any {
    if (this.readyState === 'pending') throw domError('InvalidStateError', 'The request has not finished.');
    return this._result;
  }
  get error(): Error | null {
    if (this.readyState === 'pending') throw domError('InvalidStateError', 'The request has not finished.');
    return this._error;
  }
  /** @internal */ _settle(result: unknown, error: Error | null) {
    this.readyState = 'done';
    this._result = result;
    this._error = error;
  }
}

export class IdbOpenDBRequest extends IdbRequest {
  onupgradeneeded: Handler = null;
  onblocked: Handler = null;
  constructor() {
    super(null, null);
  }
  protected get parent(): Target | null {
    return null;
  }
}

// ── Transactions ───────────────────────────────────────────────────────────

interface Job {
  op: () => unknown;
  req?: IdbRequest;
  /** In place of the event of a request. */
  then?: () => void;
}

export class IdbTransaction extends Target implements Lock {
  oncomplete: Handler = null;
  onerror: Handler = null;
  onabort: Handler = null;
  error: Error | null = null;
  /** @internal */ write: boolean;
  /** @internal */ scope: Set<number>;
  /** @internal */ started = false;
  /** @internal */ _state: 'active' | 'ending' | 'done' = 'active';
  /** @internal */ _ended: ((ok: boolean) => void) | null = null;
  /** @internal */ _undo: (() => void) | null = null;
  /** Those before `at` are done: nothing is moved in a queue of tens of thousands (`bulkAdd`). */
  private queue: (Job | undefined)[] = [];
  private at = 0;
  private begun = false;
  /** Bytes of Blobs still on their way in. */
  private landing = new Set<number>();
  private idle = false;
  private stores = new Map<string, IdbObjectStore>();
  private names: string[] | null;

  constructor(
    /** @internal */ readonly _engine: Engine,
    readonly db: IdbDatabase,
    names: string[] | null,
    readonly mode: Mode,
    readonly durability: string = 'default',
  ) {
    super();
    this.names = names;
    this.write = mode !== 'readonly';
    this.scope = new Set((names ?? []).map((n) => db._info.stores.get(n)!.id));
    db._running++;
  }
  protected get parent(): Target | null {
    return this.db;
  }
  get objectStoreNames() {
    return nameList(this.names ?? this.db._info.stores.keys());
  }

  objectStore(name: string): IdbObjectStore {
    if (this._state === 'done') throw domError('InvalidStateError', 'The transaction has finished.');
    const info = this.names && !this.names.includes(name) ? undefined : this.db._info.stores.get(name);
    if (!info) throw domError('NotFoundError', `No objectStore named ${name} in this transaction.`);
    let s = this.stores.get(name);
    if (!s || s._info !== info) this.stores.set(name, (s = new IdbObjectStore(this, info)));
    return s;
  }

  start() {
    this.next();
  }

  /** @internal */ _alive() {
    if (this._state !== 'active') throw domError('TransactionInactiveError', 'The transaction is not active: it has finished or is committing.');
  }

  /** @internal */ _ask(req: IdbRequest | undefined, op: () => unknown, then?: () => void): IdbRequest {
    this._alive();
    this.queue.push({ op, req, then });
    return req as IdbRequest;
  }

  /** @internal */ _land = (id: number, blob: BlobLike) => {
    const { store, blobs } = this._engine;
    this.landing.add(id);
    store.landing.set(id, blob);
    blobs.read(blob).then(
      (bytes) => {
        if (this._state === 'done') return;
        try {
          if (store.landing.delete(id)) store.saveBytes(id, bytes);
        } catch (e) {
          return this._fail(sqlError(e));
        }
        this.landing.delete(id);
        if (this.idle && !this.landing.size) this.next();
      },
      (e) => this._state !== 'done' && this._fail(domError('DataError', `The bytes of a Blob cannot be read: ${String(e)}`)),
    );
  };

  private next() {
    this.idle = false;
    this._engine.nextTask(this.step);
  }

  private step = () => {
    if (this._state === 'done') return;
    const job = this.queue[this.at];
    if (job) this.queue[this.at++] = undefined;
    if (this.at === this.queue.length) this.queue.length = this.at = 0;
    if (!job) {
      this._state = 'ending';
      if (this.landing.size) this.idle = true;
      else this.finish();
      return;
    }
    let result: unknown;
    let error: Error | null = null;
    try {
      if (this.write && !this.begun) {
        this._engine.store.sql.exec('BEGIN IMMEDIATE');
        this.begun = true;
        this._engine.store.sweep();
      }
      result = job.op();
    } catch (e) {
      // Something of SQLite's own, or a schema that cannot be: a half of the change may be in — all of it goes.
      if (!isDomError(e) || !job.req) {
        if (job.req) this.queue.splice(0, this.at, job);
        this.at = 0;
        return this._fail(isDomError(e) ? e : sqlError(e));
      }
      error = e;
    }
    if (job.then) job.then();
    else if (job.req) {
      job.req._settle(result, error);
      const ev = error ? new IdbEvent('error', true, true) : new IdbEvent('success');
      const calm = job.req.dispatchEvent(ev);
      if ((this._state as string) !== 'done') {
        if (ev.threw) this._fail(domError('AbortError', 'A listener of a request threw.'));
        else if (error && calm) this._fail(error);
      }
    }
    if ((this._state as string) !== 'done') this.next();
  };

  private finish() {
    try {
      if (this.begun) this._engine.store.sql.exec('COMMIT');
    } catch (e) {
      return this._fail(sqlError(e));
    }
    try {
      if (this.begun) this._engine.store.tidy();
    } catch {
      // The file stays as long as it was: the next one tries.
    }
    this._state = 'done';
    this._engine.give(this);
    this.db._settled();
    this.dispatchEvent(new IdbEvent('complete'));
    this._ended?.(true);
  }

  commit() {
    if (this._state !== 'active') throw domError('InvalidStateError', 'The transaction is not active.');
    this._state = 'ending';
  }

  abort() {
    if (this._state !== 'active') throw domError('InvalidStateError', 'The transaction has finished or is committing.');
    this._fail(null);
  }

  /** @internal */ _fail(error: Error | null) {
    const { store } = this._engine;
    this._state = 'done';
    this.error = error;
    if (this.begun)
      try {
        store.sql.exec('ROLLBACK');
      } catch {
        // SQLite rolled back by itself (the disk is full, say): there is nothing left to roll back.
      }
    store.writes++;
    for (const id of this.landing) store.landing.delete(id);
    this._undo?.();
    this._engine.give(this);
    const left = this.queue.slice(this.at) as Job[];
    this.queue = [];
    this.at = 0;
    this._engine.nextTask(() => {
      for (const { req } of left) {
        if (!req) continue;
        req._settle(undefined, domError('AbortError', 'The transaction was aborted.'));
        req.dispatchEvent(new IdbEvent('error', true, true));
      }
      this.db._settled();
      this.dispatchEvent(new IdbEvent('abort', true));
      this._ended?.(false);
    });
  }
}

function sqlError(e: unknown): Error {
  const text = e instanceof Error ? e.message : String(e);
  return domError(/full/i.test(text) ? 'QuotaExceededError' : 'UnknownError', text);
}

// ── Stores and indexes ─────────────────────────────────────────────────────

interface AllOptions {
  query?: unknown;
  count?: number;
  direction?: Dir;
}
/** `getAll(query, count)` and, of the third edition, `getAll({ query, count, direction })`. */
function allOptions(q: unknown, count?: number): { range: TextRange | null; limit: number | undefined; dir: Dir } {
  const o: AllOptions =
    typeof q === 'object' && q !== null && !(q instanceof IdbKeyRange) && Object.prototype.toString.call(q) === '[object Object]' ? (q as AllOptions) : { query: q, count };
  if (o.count !== undefined && !(o.count >= 0 && o.count < 2 ** 32)) throw new TypeError('count is out of range.');
  return { range: rangeOf(o.query), limit: Math.floor(o.count ?? 0) || undefined, dir: direction(o.direction) };
}
function direction(d: unknown): Dir {
  if (d === undefined) return 'next';
  if (d === 'next' || d === 'nextunique' || d === 'prev' || d === 'prevunique') return d;
  throw new TypeError(`${String(d)} is not a direction of a cursor.`);
}

abstract class Reads {
  /** @internal */ abstract _from(): Source;
  /** @internal */ abstract get _tx(): IdbTransaction;

  private ask(op: (store: Store, from: Source) => unknown): IdbRequest {
    const tx = this._tx;
    const from = this._from();
    return tx._ask(new IdbRequest(this, tx), () => op(tx._engine.store, from));
  }
  get(q: unknown) {
    this._from();
    const range = rangeOf(q, true);
    return this.ask((s, from) => {
      const row = s.rows(from, range, 'next', { limit: 1 })[0];
      return row && s.value(row[2], row[3]);
    });
  }
  getKey(q: unknown) {
    this._from();
    const range = rangeOf(q, true);
    return this.ask((s, from) => {
      const row = s.rows(from, range, 'next', { limit: 1, keys: true })[0];
      return row && textKey(row[1]);
    });
  }
  getAll(q?: unknown, count?: number) {
    this._from();
    const { range, limit, dir } = allOptions(q, count);
    return this.ask((s, from) => s.rows(from, range, dir, { limit }).map((r) => s.value(r[2], r[3])));
  }
  getAllKeys(q?: unknown, count?: number) {
    this._from();
    const { range, limit, dir } = allOptions(q, count);
    return this.ask((s, from) => s.rows(from, range, dir, { limit, keys: true }).map((r) => textKey(r[1])));
  }
  getAllRecords(o?: AllOptions) {
    this._from();
    const { range, limit, dir } = allOptions(o ?? {});
    return this.ask((s, from) => s.rows(from, range, dir, { limit }).map((r) => ({ key: textKey(r[0]), primaryKey: textKey(r[1]), value: s.value(r[2], r[3]) })));
  }
  count(q?: unknown) {
    this._from();
    const range = rangeOf(q);
    return this.ask((s, from) => s.count(from, range));
  }
  openCursor(q?: unknown, dir?: Dir) {
    return this.cursor(IdbCursorWithValue, q, dir);
  }
  openKeyCursor(q?: unknown, dir?: Dir) {
    return this.cursor(IdbCursor, q, dir);
  }
  private cursor(Kind: typeof IdbCursor, q: unknown, dir?: Dir) {
    const tx = this._tx;
    const from = this._from();
    const range = rangeOf(q);
    const req = new IdbRequest(this, tx);
    const c = new Kind(this, from, range, direction(dir), req, Kind === IdbCursor);
    return tx._ask(req, () => c._go({}));
  }
}

export class IdbObjectStore extends Reads {
  private handles = new Map<string, IdbIndex>();
  constructor(
    readonly transaction: IdbTransaction,
    /** @internal */ readonly _info: StoreInfo,
  ) {
    super();
  }
  /** @internal */ get _tx() {
    return this.transaction;
  }
  /** @internal */ _from(): Source {
    this.there();
    this.transaction._alive();
    return { store: this._info, index: null };
  }
  private there() {
    if (this.transaction.db._info.stores.get(this._info.name) !== this._info) throw domError('InvalidStateError', 'The object store has been deleted.');
  }
  private writable() {
    this._from();
    if (this.transaction.mode === 'readonly') throw domError('ReadOnlyError', 'The transaction is read-only.');
  }
  private upgrade(): IdbTransaction {
    if (this.transaction.mode !== 'versionchange') throw domError('InvalidStateError', 'Only an upgrade may change the schema.');
    this._from();
    return this.transaction;
  }

  get name() {
    return this._info.name;
  }
  set name(name: string) {
    const tx = this.upgrade();
    const all = tx.db._info.stores;
    if (name === this._info.name) return;
    if (all.has(name)) throw domError('ConstraintError', `There is a store "${name}" already.`);
    all.delete(this._info.name);
    this._info.name = name;
    all.set(name, this._info);
    tx._ask(undefined, () => tx._engine.store.renameStore(this._info, name));
  }
  get keyPath(): KeyPath {
    return this._info.keyPath;
  }
  get autoIncrement() {
    return this._info.auto;
  }
  get indexNames() {
    return nameList(this._info.indexes.keys());
  }

  put(value: unknown, key?: unknown) {
    return this._put(value, key, false, this);
  }
  add(value: unknown, key?: unknown) {
    return this._put(value, key, true, this);
  }
  /** @internal */ _put(value: unknown, key: unknown, add: boolean, source: unknown): IdbRequest {
    this.writable();
    const tx = this.transaction;
    const { store, blobs } = tx._engine;
    const info = this._info;
    const path = info.keyPath;
    if (path !== null && key !== undefined) throw domError('DataError', 'The store has keys in its records: no key may be given.');
    if (path === null && !info.auto && key === undefined) throw domError('DataError', 'The store needs a key.');
    let k = key === undefined ? null : needKey(key);
    // The clone is taken here and now: what the caller does to the object after is not its business.
    let packed: Packed = pack(value, blobs);
    if (path !== null) {
      const at = keyAt(value, path);
      if (!at.none && at.text === null) throw domError('DataError', 'The value at the key path is not a valid key.');
      if (at.none && (!info.auto || !canPutKey(value, path as string))) throw domError('DataError', 'There is no key at the key path.');
      k = at.text;
    }
    const list = [...info.indexes.values()];
    const entries = (v: unknown) => list.map((x) => ({ x, texts: indexTexts(v, x.keyPath, x.multi) }));
    let indexes = k === null && path !== null ? [] : entries(value);
    return tx._ask(new IdbRequest(source, tx), () => {
      let at = k;
      const made = at === null ? store.nextKey(info) : 0;
      if (at === null) {
        at = needKey(made);
        if (path !== null) {
          const { refs } = packed;
          const bytes = (i: number) => (refs[i] as { bytes: Uint8Array }).bytes;
          const whole = unpack(packed.text, bytes, (i) => (refs[i] as { blob: BlobLike }).blob);
          putKey(whole, path as string, made);
          packed = pack(whole, blobs);
          indexes = entries(whole);
        }
      } else if (info.auto && at[0] === '1') store.tellKey(info, textKey(at) as number);
      store.put(info, indexes, at, packed, add, tx._land);
      if (made) store.tellKey(info, made);
      return textKey(at);
    });
  }

  delete(q: unknown) {
    this.writable();
    return this._delete(rangeOf(q, true)!, this);
  }
  /** @internal */ _delete(range: TextRange, source: unknown) {
    this.writable();
    const list = [...this._info.indexes.values()];
    return this.transaction._ask(new IdbRequest(source, this.transaction), () => this.transaction._engine.store.remove(this._info, list, range));
  }
  clear() {
    this.writable();
    const list = [...this._info.indexes.values()];
    return this.transaction._ask(new IdbRequest(this, this.transaction), () => this.transaction._engine.store.clear(this._info, list));
  }

  index(name: string): IdbIndex {
    if (this.transaction._state === 'done') throw domError('InvalidStateError', 'The transaction has finished.');
    this.there();
    const x = this._info.indexes.get(name);
    if (!x) throw domError('NotFoundError', `No index named ${name}.`);
    let h = this.handles.get(name);
    if (!h || h._index !== x) this.handles.set(name, (h = new IdbIndex(this, x)));
    return h;
  }
  createIndex(name: string, keyPath: unknown, o: { unique?: boolean; multiEntry?: boolean } = {}): IdbIndex {
    const tx = this.upgrade();
    if (this._info.indexes.has(name)) throw domError('ConstraintError', `There is an index "${name}" already.`);
    const path = checkKeyPath(keyPath === null || keyPath === undefined ? String(keyPath) : keyPath) as string | string[];
    if (Array.isArray(path) && o.multiEntry) throw domError('InvalidAccessError', 'An index of several paths cannot be multiEntry.');
    const x: IndexInfo = { id: tx._engine.store.newId(), name: String(name), keyPath: path, unique: !!o.unique, multi: !!o.multiEntry };
    this._info.indexes.set(x.name, x);
    tx._ask(undefined, () => tx._engine.store.makeIndex(this._info, x));
    return this.index(x.name);
  }
  deleteIndex(name: string) {
    const tx = this.upgrade();
    const x = this._info.indexes.get(name);
    if (!x) throw domError('NotFoundError', `No index named ${name}.`);
    this._info.indexes.delete(name);
    tx._ask(undefined, () => tx._engine.store.dropIndex(x));
  }
}

export class IdbIndex extends Reads {
  constructor(
    readonly objectStore: IdbObjectStore,
    /** @internal */ readonly _index: IndexInfo,
  ) {
    super();
  }
  /** @internal */ get _tx() {
    return this.objectStore.transaction;
  }
  /** @internal */ _from(): Source {
    const { store } = this.objectStore._from();
    if (store.indexes.get(this._index.name) !== this._index) throw domError('InvalidStateError', 'The index has been deleted.');
    return { store, index: this._index };
  }
  get name() {
    return this._index.name;
  }
  set name(name: string) {
    const tx = this._tx;
    if (tx.mode !== 'versionchange') throw domError('InvalidStateError', 'Only an upgrade may change the schema.');
    const { indexes } = this._from().store;
    if (name === this._index.name) return;
    if (indexes.has(name)) throw domError('ConstraintError', `There is an index "${name}" already.`);
    indexes.delete(this._index.name);
    this._index.name = name;
    indexes.set(name, this._index);
    tx._ask(undefined, () => tx._engine.store.renameIndex(this._index, name));
  }
  get keyPath() {
    return this._index.keyPath;
  }
  get unique() {
    return this._index.unique;
  }
  get multiEntry() {
    return this._index.multi;
  }
}

// ── Cursors ────────────────────────────────────────────────────────────────

/** How many records a cursor reads ahead, once it is clear that it walks on. */
const AHEAD = [1, 16, 64];

export class IdbCursor {
  /** Where it stands. */
  private row: Row | null = null;
  private moving = true;
  private ahead: Row[] = [];
  private at = 0;
  private stamp = -1;
  private pace = 0;
  private over = false;
  private read: { key?: unknown; primaryKey?: unknown; value?: unknown } = {};

  constructor(
    readonly source: Reads,
    private from: Source,
    private range: TextRange | null,
    readonly direction: Dir,
    readonly request: IdbRequest,
    private keysOnly: boolean,
  ) {}

  private get tx() {
    return this.request.transaction!;
  }
  private get back() {
    return this.direction === 'prev' || this.direction === 'prevunique';
  }
  get key(): unknown {
    if (!this.row) return undefined;
    return 'key' in this.read ? this.read.key : (this.read.key = textKey(this.row[0]));
  }
  get primaryKey(): unknown {
    if (!this.row) return undefined;
    return 'primaryKey' in this.read ? this.read.primaryKey : (this.read.primaryKey = textKey(this.row[1]));
  }
  /** @internal */ get _value(): unknown {
    if (!this.row) return undefined;
    return 'value' in this.read ? this.read.value : (this.read.value = this.tx._engine.store.value(this.row[2], this.row[3]));
  }

  /** @internal To the next record: the first past where it stands, from the key `at`, `skip` over. */
  _go(o: { at?: string; atPrimary?: string; skip?: number }): IdbCursor | null {
    const { store } = this.tx._engine;
    const beyond = (r: Row) => {
      if (o.at === undefined) return true;
      const same = r[0] === o.at;
      if (same && o.atPrimary !== undefined) return this.back ? r[1] <= o.atPrimary : r[1] >= o.atPrimary;
      return same || (this.back ? r[0] < o.at : r[0] > o.at);
    };
    let next: Row | undefined;
    if (o.skip || this.stamp !== store.writes) {
      // The records changed since they were read ahead: read again from here, and no further than needed.
      this.ahead = [];
      this.at = this.pace = 0;
      this.over = false;
    }
    while (this.at < this.ahead.length && !next) {
      const r = this.ahead[this.at++];
      if (beyond(r)) next = r;
    }
    if (!next && !this.over) {
      const limit = AHEAD[this.pace];
      this.pace = Math.min(this.pace + 1, AHEAD.length - 1);
      this.ahead = store.rows(this.from, this.range, this.direction, { limit, skip: o.skip, keys: this.keysOnly, at: o.at, atPrimary: o.atPrimary, after: this.row ? [this.row[0], this.row[1]] : undefined });
      this.stamp = store.writes;
      this.over = this.ahead.length < limit;
      next = this.ahead[0];
      this.at = 1;
    }
    this.row = next ?? null;
    this.read = {};
    this.moving = false;
    if (!next) return null;
    // Its bytes may go with the record before anybody looks at the value.
    if (next[3]) void this._value;
    return this;
  }

  private move(o: Parameters<IdbCursor['_go']>[0]) {
    this.moving = true;
    this.request.readyState = 'pending';
    this.tx._ask(this.request, () => this._go(o));
  }
  private ready() {
    this.source._from();
    if (this.moving || !this.row) throw domError('InvalidStateError', 'The cursor is being moved or has come to the end.');
    return this.row;
  }
  advance(count: number) {
    if (!(count >= 1 && count < 2 ** 32)) throw new TypeError('count is out of range.');
    this.ready();
    this.move({ skip: Math.floor(count) - 1 });
  }
  continue(key?: unknown) {
    const row = this.ready();
    if (key === undefined) return this.move({});
    const at = needKey(key);
    if (this.back ? at >= row[0] : at <= row[0]) throw domError('DataError', 'The key is not ahead of the cursor.');
    this.move({ at });
  }
  continuePrimaryKey(key: unknown, primaryKey: unknown) {
    if (!this.from.index || this.direction.endsWith('unique')) throw domError('InvalidAccessError', 'Only a cursor of an index, and not a unique one, moves so.');
    const row = this.ready();
    const at = needKey(key);
    const atPrimary = needKey(primaryKey);
    const c = at < row[0] ? -1 : at > row[0] ? 1 : atPrimary < row[1] ? -1 : atPrimary > row[1] ? 1 : 0;
    if (this.back ? c >= 0 : c <= 0) throw domError('DataError', 'The key is not ahead of the cursor.');
    this.move({ at, atPrimary });
  }
  private owner(): IdbObjectStore {
    if (this.tx.mode === 'readonly') throw domError('ReadOnlyError', 'The transaction is read-only.');
    this.ready();
    if (this.keysOnly) throw domError('InvalidStateError', 'A cursor of keys changes nothing.');
    return this.source instanceof IdbIndex ? this.source.objectStore : (this.source as IdbObjectStore);
  }
  update(value: unknown) {
    this.tx._alive();
    const store = this.owner();
    const [, k] = this.row!;
    if (store.keyPath === null) return store._put(value, textKey(k), false, this);
    if (keyAt(value, store.keyPath).text !== k) throw domError('DataError', 'The key of the record may not change.');
    return store._put(value, undefined, false, this);
  }
  delete() {
    this.tx._alive();
    const store = this.owner();
    const k = this.row![1];
    return store._delete({ lower: k, upper: k, lowerOpen: false, upperOpen: false }, this);
  }
}

export class IdbCursorWithValue extends IdbCursor {
  get value(): unknown {
    return this._value;
  }
}

// ── Databases ──────────────────────────────────────────────────────────────

export class IdbDatabase extends Target {
  onabort: Handler = null;
  onclose: Handler = null;
  onerror: Handler = null;
  onversionchange: Handler = null;
  /** @internal */ _running = 0;
  /** @internal */ _closing = false;
  /** @internal */ _closed = false;
  /** @internal */ _upgrade: IdbTransaction | null = null;
  constructor(
    /** @internal */ readonly _engine: Engine,
    /** @internal */ readonly _info: DbInfo,
    private gone: (db: IdbDatabase) => void,
  ) {
    super();
  }
  get name() {
    return this._info.name;
  }
  get version() {
    return this._info.version;
  }
  get objectStoreNames() {
    return nameList(this._info.stores.keys());
  }

  transaction(names: string | Iterable<string>, mode: Mode = 'readonly', o?: { durability?: string }): IdbTransaction {
    if (this._upgrade) throw domError('InvalidStateError', 'An upgrade is running.');
    if (this._closing) throw domError('InvalidStateError', 'The connection is closed.');
    const list = [...new Set(typeof names === 'string' ? [names] : [...names].map(String))];
    for (const n of list) if (!this._info.stores.has(n)) throw domError('NotFoundError', `No objectStore named ${n}.`);
    if (!list.length) throw domError('InvalidAccessError', 'No stores are named.');
    if (mode !== 'readonly' && mode !== 'readwrite') throw new TypeError(`${String(mode)} is not a mode of a transaction.`);
    const tx = new IdbTransaction(this._engine, this, list, mode, o?.durability);
    this._engine.take(tx);
    return tx;
  }

  private upgrading(): IdbTransaction {
    if (!this._upgrade) throw domError('InvalidStateError', 'Only an upgrade may change the schema.');
    this._upgrade._alive();
    return this._upgrade;
  }
  createObjectStore(name: string, o: { keyPath?: unknown; autoIncrement?: boolean } | null = {}): IdbObjectStore {
    const tx = this.upgrading();
    const keyPath = checkKeyPath(o?.keyPath);
    if (this._info.stores.has(name)) throw domError('ConstraintError', `There is a store "${name}" already.`);
    if (o?.autoIncrement && (keyPath === '' || Array.isArray(keyPath))) throw domError('InvalidAccessError', 'Keys cannot be made at such a key path.');
    const s: StoreInfo = { id: this._engine.store.newId(), name: String(name), keyPath, auto: !!o?.autoIncrement, indexes: new Map() };
    this._info.stores.set(s.name, s);
    tx._ask(undefined, () => this._engine.store.makeStore(this._info, s));
    return tx.objectStore(s.name);
  }
  deleteObjectStore(name: string) {
    const tx = this.upgrading();
    const s = this._info.stores.get(name);
    if (!s) throw domError('NotFoundError', `No objectStore named ${name}.`);
    this._info.stores.delete(name);
    // Its indexes as they are now: what was asked for before is done before.
    const whole = { ...s, indexes: new Map(s.indexes) };
    tx._ask(undefined, () => this._engine.store.dropStore(whole));
  }

  close() {
    this._closing = true;
    if (!this._running) this.end();
  }
  /** @internal */ _settled() {
    if (!--this._running && this._closing) this.end();
  }
  private end() {
    if (this._closed) return;
    this._closed = true;
    this.gone(this);
  }
}

const copyInfo = (i: DbInfo): Pick<DbInfo, 'id' | 'version' | 'stores'> => ({
  id: i.id,
  version: i.version,
  stores: new Map([...i.stores].map(([n, s]) => [n, { ...s, indexes: new Map([...s.indexes].map(([xn, x]) => [xn, { ...x }])) }])),
});

export class IdbFactory {
  private engine: Engine;
  private open_ = new Map<string, { info: DbInfo; list: Set<IdbDatabase> }>();
  /** Openings and deletions of one database go one after another. */
  private lines = new Map<string, (() => void)[]>();
  /** Who waits for the connections of a database to close. */
  private waiting = new Map<string, () => void>();

  constructor(
    private sql: SqlDatabase,
    options: IdbOptions = {},
  ) {
    this.engine = new Engine(sql, options);
  }

  cmp(a: unknown, b: unknown) {
    return compareKeys(a, b);
  }
  databases(): Promise<{ name: string; version: number }[]> {
    return Promise.resolve(this.engine.store.names());
  }
  /** What is written is on the disk itself (sql.ts `settle`). */
  settle = (): boolean => this.sql.settle();
  /** The file itself is closed (the tests; the app keeps it open for its life). */
  closeFile() {
    this.sql.close();
  }

  private line(name: string, job: (done: () => void) => void) {
    const queue = this.lines.get(name) ?? [];
    this.lines.set(name, queue);
    const done = () => {
      queue.shift();
      if (queue.length) this.engine.nextTask(queue[0]);
      else this.lines.delete(name);
    };
    queue.push(() => job(done));
    if (queue.length === 1) this.engine.nextTask(queue[0]);
  }

  private connect(info: DbInfo): IdbDatabase {
    const at = this.open_.get(info.name) ?? { info, list: new Set<IdbDatabase>() };
    this.open_.set(info.name, at);
    const db = new IdbDatabase(this.engine, info, () => {
      at.list.delete(db);
      if (at.list.size) return;
      this.open_.delete(info.name);
      const go = this.waiting.get(info.name);
      this.waiting.delete(info.name);
      if (go) this.engine.nextTask(go);
    });
    at.list.add(db);
    return db;
  }

  private free(info: DbInfo, version: number | null, req: IdbOpenDBRequest, go: () => void) {
    const at = this.open_.get(info.name);
    if (!at) return go();
    for (const db of [...at.list]) if (!db._closing) db.dispatchEvent(new IdbVersionChangeEvent('versionchange', info.version, version));
    this.engine.nextTask(() => {
      if (!this.open_.has(info.name)) return go();
      this.waiting.set(info.name, go);
      if ([...at.list].some((db) => !db._closing)) req.dispatchEvent(new IdbVersionChangeEvent('blocked', info.version, version));
    });
  }

  open(name: string, version?: number): IdbOpenDBRequest {
    if (version !== undefined && !(version >= 1 && version <= Number.MAX_SAFE_INTEGER)) throw new TypeError('The version is out of range.');
    const req = new IdbOpenDBRequest();
    name = String(name);
    this.line(name, (done) => {
      const finish = (db: IdbDatabase | undefined, error: Error | null) => {
        req._settle(db, error);
        req.dispatchEvent(error ? new IdbEvent('error', true, true) : new IdbEvent('success'));
        done();
      };
      let info: DbInfo;
      try {
        info = this.open_.get(name)?.info ?? this.engine.store.load(name);
      } catch (e) {
        return finish(undefined, sqlError(e));
      }
      const want = version === undefined ? info.version || 1 : Math.floor(version);
      if (want < info.version) return finish(undefined, domError('VersionError', `The database is of version ${info.version}, ${want} was asked for.`));
      if (want === info.version) return finish(this.connect(info), null);
      this.free(info, want, req, () => this.upgrade(this.connect(info), want, req, finish));
    });
    return req;
  }

  private upgrade(db: IdbDatabase, want: number, req: IdbOpenDBRequest, finish: (db: IdbDatabase | undefined, error: Error | null) => void) {
    const info = db._info;
    const { store } = this.engine;
    const before = copyInfo(info);
    const tx = new IdbTransaction(this.engine, db, null, 'versionchange');
    db._upgrade = tx;
    tx._undo = () => void Object.assign(info, before);
    tx._ended = (ok) => {
      db._upgrade = null;
      req.transaction = null;
      if (ok && !db._closing) return this.engine.nextTask(() => finish(db, null));
      db.close();
      this.engine.nextTask(() => finish(undefined, domError('AbortError', 'The upgrade was aborted or the connection closed.')));
    };
    tx._ask(
      undefined,
      () => store.setVersion(info, want),
      () => {
        req._settle(db, null);
        req.transaction = tx;
        const ev = new IdbVersionChangeEvent('upgradeneeded', before.version, want);
        req.dispatchEvent(ev);
        if (ev.threw && tx._state !== 'done') tx._fail(domError('AbortError', 'The upgrade threw.'));
      },
    );
    this.engine.take(tx);
  }

  deleteDatabase(name: string): IdbOpenDBRequest {
    const req = new IdbOpenDBRequest();
    name = String(name);
    this.line(name, (done) => {
      const finish = (error: Error | null, was: number) => {
        req._settle(undefined, error);
        req.dispatchEvent(error ? new IdbEvent('error', true, true) : new IdbVersionChangeEvent('success', was, null));
        done();
      };
      const { store } = this.engine;
      let info: DbInfo;
      try {
        info = this.open_.get(name)?.info ?? store.load(name);
      } catch (e) {
        return finish(sqlError(e), 0);
      }
      if (!info.id) return finish(null, 0);
      this.free(info, null, req, () => {
        const lock: Lock = {
          write: true,
          scope: new Set(),
          started: false,
          start: () =>
            this.engine.nextTask(() => {
              let error: Error | null = null;
              try {
                store.sql.exec('BEGIN IMMEDIATE');
                try {
                  store.dropDb(info);
                  store.sql.exec('COMMIT');
                } catch (e) {
                  store.sql.exec('ROLLBACK');
                  throw e;
                }
              } catch (e) {
                error = sqlError(e);
              }
              this.engine.give(lock);
              finish(error, info.version);
            }),
        };
        this.engine.take(lock);
      });
    });
    return req;
  }
}

/** Everything of IndexedDB that Dexie and the app look for by name. */
export function install(factory: IdbFactory, into: object = globalThis) {
  const all: Record<string, unknown> = {
    indexedDB: factory,
    IDBFactory: IdbFactory,
    IDBKeyRange: IdbKeyRange,
    IDBDatabase: IdbDatabase,
    IDBTransaction: IdbTransaction,
    IDBObjectStore: IdbObjectStore,
    IDBIndex: IdbIndex,
    IDBCursor: IdbCursor,
    IDBCursorWithValue: IdbCursorWithValue,
    IDBRequest: IdbRequest,
    IDBOpenDBRequest: IdbOpenDBRequest,
    IDBVersionChangeEvent: IdbVersionChangeEvent,
  };
  for (const [name, value] of Object.entries(all)) Object.defineProperty(into, name, { value, configurable: true, writable: true, enumerable: name === 'indexedDB' });
}
