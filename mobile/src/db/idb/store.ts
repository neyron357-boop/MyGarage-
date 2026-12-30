import { standardBlobs, unpack, type BlobLike, type BlobPort, type Packed } from './clone';
import { domError } from './events';
import { indexTexts, type KeyPath, type TextRange } from './keys';
import type { SqlDatabase, SqlStatement, SqlValue } from './sql';

/**
 * How the stores of IndexedDB lie in SQLite. All databases are in one file:
 *   · `idb_db`, `idb_store`, `idb_index` — what there is;
 *   · `s<id>` — the records of a store: `k` the key as text (keys.ts), `v` the value as text (clone.ts), `b` the ids of its bytes;
 *   · `x<id>` — an index: `i` the key of the index, `k` the primary key;
 *   · `idb_blob` — bytes, in pieces (`n`). A record owns its own; they never change under an id;
 *   · `idb_left` — bytes whose record is gone while a Blob may still ask for them (`dropBytes`).
 */
export interface IndexInfo {
  id: number;
  name: string;
  keyPath: string | string[];
  unique: boolean;
  multi: boolean;
}
export interface StoreInfo {
  id: number;
  name: string;
  keyPath: KeyPath;
  auto: boolean;
  indexes: Map<string, IndexInfo>;
}
export interface DbInfo {
  name: string;
  /** 0 — not made yet. */
  version: number;
  id: number;
  stores: Map<string, StoreInfo>;
}

/** Where a read goes: a store, or an index of it. */
export interface Source {
  store: StoreInfo;
  index: IndexInfo | null;
}
export type Dir = 'next' | 'nextunique' | 'prev' | 'prevunique';
/** A record read: the key of the index (of a store — the key itself), the primary key, the value and the ids of its bytes. */
export type Row = [i: string, k: string, v: string, b: string | null];

const LAYOUT = 2;
/** Bytes lie in pieces: a part of a video goes to the server without the whole of it read (SQLite reads a value whole). */
const PIECE = 1024 * 1024;
/** A number of a made key above which there are no more (as the standard has it). */
const LAST_KEY = 2 ** 53;

export class Store {
  private made = new Map<string, SqlStatement>();
  private nextId = 1;
  private nextBlob = 1;
  /** Bytes a transaction still reads from a Blob: until they are in, whoever reads the record gets the Blob itself. */
  readonly landing = new Map<number, BlobLike>();
  /** A Blob read from here is known by the id of its bytes: put back, it need not be written again. */
  private known = new WeakMap<object, number>();
  /** Bytes a Blob will ask for later, by their id: thrown away with their record, they are read for it first (`BlobPort.make`). */
  private lent = new Map<number, WeakRef<{ bytes?: Uint8Array }>>();
  /** Long bytes gone with their record and still asked for by a Blob: they stay in the file until it is let go (`sweep`). */
  private left = new Map<number, WeakRef<object>>();
  private freed = false;
  /** Goes up with every change: what a cursor read ahead is good only while this stands. */
  writes = 0;

  constructor(
    readonly sql: SqlDatabase,
    readonly blobs: BlobPort = standardBlobs,
  ) {
    // WAL with NORMAL: the app killed loses nothing; the power gone may take the last transactions, never the file.
    const layout = Number(this.all('PRAGMA user_version')[0][0]);
    // The file gives back the room of what is taken out (`tidy`): this can be said only before anything is in it.
    if (!layout) sql.exec('PRAGMA auto_vacuum=INCREMENTAL');
    sql.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA checkpoint_fullfsync=1; PRAGMA temp_store=MEMORY; PRAGMA cache_size=-16000;');
    if (layout > LAYOUT) throw domError('VersionError', `The file of the database is of a newer layout (${layout}).`);
    if (layout && layout < LAYOUT) throw domError('VersionError', `The file of the database is of an older layout (${layout}): no app was ever given out with it.`);
    if (!layout)
      sql.exec(`BEGIN;
        CREATE TABLE idb_db(id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, version INTEGER NOT NULL);
        CREATE TABLE idb_store(id INTEGER PRIMARY KEY, db INTEGER NOT NULL, name TEXT NOT NULL, path TEXT NOT NULL, auto INTEGER NOT NULL, next INTEGER NOT NULL);
        CREATE TABLE idb_index(id INTEGER PRIMARY KEY, store INTEGER NOT NULL, name TEXT NOT NULL, path TEXT NOT NULL, uniq INTEGER NOT NULL, multi INTEGER NOT NULL);
        CREATE TABLE idb_blob(id INTEGER NOT NULL, n INTEGER NOT NULL, bytes BLOB, PRIMARY KEY(id, n));
        CREATE TABLE idb_left(id INTEGER PRIMARY KEY);
        PRAGMA user_version=${LAYOUT};
        COMMIT;`);
    this.nextId = Number(this.all('SELECT max((SELECT ifnull(max(id),0) FROM idb_db),(SELECT ifnull(max(id),0) FROM idb_store),(SELECT ifnull(max(id),0) FROM idb_index))')[0][0]) + 1;
    this.nextBlob = Number(this.all('SELECT ifnull(max(id),0) FROM idb_blob')[0][0]) + 1;
    this.sweep(true);
  }

  private st(text: string): SqlStatement {
    let s = this.made.get(text);
    if (!s) this.made.set(text, (s = this.sql.prepare(text)));
    return s;
  }
  private all(text: string, params: SqlValue[] = []): SqlValue[][] {
    return this.st(text).all(params);
  }
  private run(text: string, params: SqlValue[] = []) {
    this.st(text).run(params);
  }

  // ── What there is ────────────────────────────────────────────────────────

  names(): { name: string; version: number }[] {
    return this.all('SELECT name, version FROM idb_db ORDER BY id').map(([name, version]) => ({ name: JSON.parse(String(name)), version: Number(version) }));
  }

  load(name: string): DbInfo {
    const [row] = this.all('SELECT id, version FROM idb_db WHERE name=?', [JSON.stringify(name)]);
    const info: DbInfo = { name, version: 0, id: 0, stores: new Map() };
    if (!row) return info;
    info.id = Number(row[0]);
    info.version = Number(row[1]);
    for (const [id, n, path, auto] of this.all('SELECT id, name, path, auto FROM idb_store WHERE db=?', [info.id])) {
      const indexes = new Map<string, IndexInfo>();
      for (const [xid, xn, xp, u, m] of this.all('SELECT id, name, path, uniq, multi FROM idb_index WHERE store=?', [id])) {
        const at = JSON.parse(String(xn));
        indexes.set(at, { id: Number(xid), name: at, keyPath: JSON.parse(String(xp)), unique: !!u, multi: !!m });
      }
      const at = JSON.parse(String(n));
      info.stores.set(at, { id: Number(id), name: at, keyPath: JSON.parse(String(path)), auto: !!auto, indexes });
    }
    return info;
  }

  newId = () => this.nextId++;

  setVersion(info: DbInfo, version: number) {
    if (info.id) this.run('UPDATE idb_db SET version=? WHERE id=?', [version, info.id]);
    else this.run('INSERT INTO idb_db(id, name, version) VALUES(?,?,?)', [(info.id = this.newId()), JSON.stringify(info.name), version]);
    info.version = version;
  }

  dropDb(info: DbInfo) {
    for (const s of info.stores.values()) this.dropStore(s);
    this.run('DELETE FROM idb_db WHERE id=?', [info.id]);
  }

  makeStore(db: DbInfo, s: StoreInfo) {
    this.run('INSERT INTO idb_store(id, db, name, path, auto, next) VALUES(?,?,?,?,?,1)', [s.id, db.id, JSON.stringify(s.name), JSON.stringify(s.keyPath), s.auto ? 1 : 0]);
    this.sql.exec(`CREATE TABLE s${s.id}(k TEXT PRIMARY KEY NOT NULL, v TEXT NOT NULL, b TEXT)`);
  }

  dropStore(s: StoreInfo) {
    this.clear(s);
    for (const x of s.indexes.values()) this.dropIndex(x);
    this.sql.exec(`DROP TABLE s${s.id}`);
    this.run('DELETE FROM idb_store WHERE id=?', [s.id]);
  }

  renameStore(s: StoreInfo, name: string) {
    this.run('UPDATE idb_store SET name=? WHERE id=?', [JSON.stringify(name), s.id]);
  }
  renameIndex(x: IndexInfo, name: string) {
    this.run('UPDATE idb_index SET name=? WHERE id=?', [JSON.stringify(name), x.id]);
  }

  makeIndex(s: StoreInfo, x: IndexInfo) {
    this.run('INSERT INTO idb_index(id, store, name, path, uniq, multi) VALUES(?,?,?,?,?,?)', [x.id, s.id, JSON.stringify(x.name), JSON.stringify(x.keyPath), x.unique ? 1 : 0, x.multi ? 1 : 0]);
    this.sql.exec(`CREATE TABLE x${x.id}(i TEXT NOT NULL, k TEXT NOT NULL, PRIMARY KEY(i, k)) WITHOUT ROWID`);
    for (const [k, v, b] of this.all(`SELECT k, v, b FROM s${s.id}`) as [string, string, string | null][])
      for (const i of indexTexts(this.bare(v, b), x.keyPath, x.multi)) {
        this.free(x, i, k);
        this.run(`INSERT INTO x${x.id}(i, k) VALUES(?,?)`, [i, k]);
      }
  }

  dropIndex(x: IndexInfo) {
    this.sql.exec(`DROP TABLE x${x.id}`);
    this.run('DELETE FROM idb_index WHERE id=?', [x.id]);
  }

  // ── Values ───────────────────────────────────────────────────────────────

  private bytes(id: number, from = 0, to = Infinity): Uint8Array {
    const first = Math.floor(from / PIECE);
    const last = to === Infinity ? LAST_KEY : Math.max(first, Math.ceil(to / PIECE) - 1);
    const rows = this.all('SELECT bytes FROM idb_blob WHERE id=? AND n BETWEEN ? AND ? ORDER BY n', [id, first, last]);
    if (!rows.length) throw domError('NotReadableError', 'The bytes went with their record.');
    // No bytes at all may come back as NULL: so expo-sqlite writes an empty buffer.
    const list = rows.map(([b]) => (b as Uint8Array | null) ?? new Uint8Array(0));
    let whole = list[0];
    if (list.length > 1) {
      whole = new Uint8Array(list.reduce((n, b) => n + b.length, 0));
      let at = 0;
      for (const b of list) (whole.set(b, at), (at += b.length));
    }
    return from || to !== Infinity ? whole.subarray(from - first * PIECE, to - first * PIECE) : whole;
  }

  /** The value for its keys alone: a Blob stands without its bytes (its size and type may be keys); a buffer may be a key itself. */
  private bare(text: string, ids: string | null): unknown {
    return unpack(text, (i) => this.bytes(Number(ids!.split(',')[i])), (_i, about) => about);
  }

  value(text: string, ids: string | null): unknown {
    if (ids === null) return unpack(text, () => new Uint8Array(0), () => null);
    const list = ids.split(',').map(Number);
    return unpack(
      text,
      (i) => this.bytes(list[i]),
      (i, about) => {
        const landing = this.landing.get(list[i]);
        if (landing) return landing;
        const id = list[i];
        const hold = this.lent.get(id)?.deref() ?? {};
        let now = false;
        const load = (from?: number, to?: number) => ((now = true), hold.bytes ? hold.bytes.subarray(from ?? 0, to) : this.bytes(id, from, to));
        const b = this.blobs.make(load, about);
        if (!now) this.lent.set(id, new WeakRef(hold));
        this.known.set(b, id);
        return b;
      },
    );
  }

  // ── Writing ──────────────────────────────────────────────────────────────

  /** Another record already has this key of a unique index. */
  private free(x: IndexInfo, i: string, k: string) {
    if (x.unique && this.all(`SELECT 1 FROM x${x.id} WHERE i=? AND k<>? LIMIT 1`, [i, k]).length)
      throw domError('ConstraintError', `A record with this key of the unique index "${x.name}" is already there.`);
  }

  /** `land(id, blob)` — the bytes of a Blob are to be read and kept under this id before the transaction ends. */
  put(s: StoreInfo, indexes: { x: IndexInfo; texts: string[] }[], k: string, value: Packed, add: boolean, land: (id: number, blob: BlobLike) => void) {
    const t = `s${s.id}`;
    const old = this.all(`SELECT v, b FROM ${t} WHERE k=?`, [k])[0] as [string, string | null] | undefined;
    if (old && add) throw domError('ConstraintError', 'A record with this key is already there.');
    for (const { x, texts } of indexes) for (const i of texts) this.free(x, i, k);
    const had = old?.[1] ? old[1].split(',').map(Number) : [];
    const ids = value.refs.map((r) => {
      const known = 'blob' in r ? this.known.get(r.blob) : undefined;
      if (known !== undefined && had.includes(known)) return known;
      const id = this.nextBlob++;
      if ('blob' in r) land(id, r.blob);
      else this.saveBytes(id, r.bytes);
      return id;
    });
    const b = ids.length ? ids.join(',') : null;
    if (old && old[0] === value.text && old[1] === b) return;
    this.writes++;
    const was = old && indexes.length ? this.bare(old[0], old[1]) : undefined;
    this.dropBytes(had.filter((id) => !ids.includes(id)));
    if (old) this.run(`UPDATE ${t} SET v=?, b=? WHERE k=?`, [value.text, b, k]);
    else this.run(`INSERT INTO ${t}(k, v, b) VALUES(?,?,?)`, [k, value.text, b]);
    for (const { x, texts } of indexes) {
      const before = old ? indexTexts(was, x.keyPath, x.multi) : [];
      for (const i of before) if (!texts.includes(i)) this.run(`DELETE FROM x${x.id} WHERE i=? AND k=?`, [i, k]);
      for (const i of texts) if (!before.includes(i)) this.run(`INSERT INTO x${x.id}(i, k) VALUES(?,?)`, [i, k]);
    }
  }

  saveBytes(id: number, bytes: Uint8Array) {
    if (bytes.length <= PIECE) return this.run('INSERT INTO idb_blob(id, n, bytes) VALUES(?,0,?)', [id, bytes]);
    for (let n = 0; n * PIECE < bytes.length; n++) this.run('INSERT INTO idb_blob(id, n, bytes) VALUES(?,?,?)', [id, n, bytes.slice(n * PIECE, (n + 1) * PIECE)]);
  }

  /** Bytes thrown away before they came in (`landing`) must not come in after. */
  private dropBytes(ids: number[]) {
    for (const id of ids) {
      this.landing.delete(id);
      const hold = this.lent.get(id)?.deref();
      this.lent.delete(id);
      const long = this.all('SELECT 1 FROM idb_blob WHERE id=? AND n=1', [id]).length > 0;
      if (hold && !hold.bytes) {
        if (long) {
          // Never a video into memory only because somebody still holds its Blob (sent to the server, it leaves the phone just so).
          this.run('INSERT OR IGNORE INTO idb_left(id) VALUES(?)', [id]);
          this.left.set(id, new WeakRef(hold));
          continue;
        }
        hold.bytes = this.bytes(id);
      }
      this.run('DELETE FROM idb_blob WHERE id=?', [id]);
      if (long) this.freed = true;
    }
  }

  /** The bytes left for a Blob nobody holds any more go (`first` — those of the app's last run). The table is asked, not `left`: a rollback brings a record back. */
  sweep(first = false) {
    if (!first && !this.left.size) return;
    for (const [n] of this.all('SELECT id FROM idb_left')) {
      const id = Number(n);
      if (this.left.get(id)?.deref()) continue;
      this.left.delete(id);
      this.run('DELETE FROM idb_blob WHERE id=?', [id]);
      this.run('DELETE FROM idb_left WHERE id=?', [id]);
      this.freed = true;
    }
  }

  /** After a commit: the room of long bytes thrown away goes back to the phone. */
  tidy() {
    if (!this.freed) return;
    this.freed = false;
    this.sql.exec('PRAGMA incremental_vacuum');
  }

  remove(s: StoreInfo, indexes: IndexInfo[], range: TextRange) {
    const { where, params } = within('k', range);
    const rows = this.all(`SELECT k, v, b FROM s${s.id}${where}`, params) as [string, string, string | null][];
    if (!rows.length) return;
    this.writes++;
    for (const [k, v, b] of rows) {
      const was = indexes.length ? this.bare(v, b) : null;
      for (const x of indexes) for (const i of indexTexts(was, x.keyPath, x.multi)) this.run(`DELETE FROM x${x.id} WHERE i=? AND k=?`, [i, k]);
      if (b) this.dropBytes(b.split(',').map(Number));
      this.run(`DELETE FROM s${s.id} WHERE k=?`, [k]);
    }
  }

  clear(s: StoreInfo, indexes: IndexInfo[] = []) {
    this.writes++;
    for (const [b] of this.all(`SELECT b FROM s${s.id} WHERE b IS NOT NULL`)) this.dropBytes(String(b).split(',').map(Number));
    this.run(`DELETE FROM s${s.id}`);
    for (const x of indexes) this.run(`DELETE FROM x${x.id}`);
  }

  /** The next number of a store that makes its keys itself. It is spent (`tellKey`) once the record is in: one refused spends none. */
  nextKey(s: StoreInfo): number {
    const n = Number(this.all('SELECT next FROM idb_store WHERE id=?', [s.id])[0][0]);
    if (n > LAST_KEY) throw domError('ConstraintError', 'The key generator has no more keys.');
    return n;
  }
  /** A number is taken — made or given by hand: the made ones go on from it. */
  tellKey(s: StoreInfo, key: number) {
    const next = Math.min(Math.floor(key), LAST_KEY) + 1;
    if (next > 1) this.run('UPDATE idb_store SET next=? WHERE id=? AND next<?', [next, s.id, next]);
  }

  // ── Reading ──────────────────────────────────────────────────────────────

  count({ store, index }: Source, range: TextRange | null): number {
    const { where, params } = within(index ? 'i' : 'k', range);
    return Number(this.all(`SELECT count(*) FROM ${index ? `x${index.id}` : `s${store.id}`}${where}`, params)[0][0]);
  }

  /**
   * Records of a range in the order of `dir`. `after` — from where on: past this place (`[i, k]`), or from this key (`at`).
   * With `keys` the values are not read (their place in the row is empty).
   */
  rows(from: Source, range: TextRange | null, dir: Dir, o: { limit?: number; skip?: number; keys?: boolean; after?: [string, string]; at?: string; atPrimary?: string } = {}): Row[] {
    const back = dir === 'prev' || dir === 'prevunique';
    const unique = from.index !== null && dir.endsWith('unique');
    const col = from.index ? 'x.i' : 's.k';
    const { conds, params } = within(col, range);
    const cmp = back ? '<' : '>';
    if (o.atPrimary !== undefined && o.at !== undefined) {
      conds.push(`(x.i, x.k) ${cmp}= (?, ?)`);
      params.push(o.at, o.atPrimary);
    } else if (o.at !== undefined) {
      conds.push(`${col} ${cmp}= ?`);
      params.push(o.at);
    }
    if (o.after) {
      if (from.index && !unique) {
        conds.push(`(x.i, x.k) ${cmp} (?, ?)`);
        params.push(...o.after);
      } else {
        conds.push(`${col} ${cmp} ?`);
        params.push(o.after[0]);
      }
    }
    const where = conds.length ? ` WHERE ${conds.join(' AND ')}` : '';
    const down = back ? ' DESC' : '';
    let text: string;
    if (!from.index) text = `SELECT s.k, s.k${o.keys ? '' : ', s.v, s.b'} FROM s${from.store.id} s${where} ORDER BY s.k${down}`;
    else {
      // One record of each key of the index — the first of its primary keys, whichever way it is read.
      const x = unique ? `(SELECT x.i AS i, min(x.k) AS k FROM x${from.index.id} x${where} GROUP BY x.i)` : `x${from.index.id}`;
      const rest = unique ? '' : where;
      text = o.keys
        ? `SELECT x.i, x.k FROM ${x} x${rest} ORDER BY x.i${down}, x.k${down}`
        : `SELECT x.i, x.k, s.v, s.b FROM ${x} x CROSS JOIN s${from.store.id} s ON s.k = x.k${rest} ORDER BY x.i${down}, x.k${down}`;
    }
    if (o.limit !== undefined || o.skip) {
      text += ' LIMIT ? OFFSET ?';
      params.push(o.limit ?? -1, o.skip ?? 0);
    }
    return this.all(text, params) as Row[];
  }
}

function within(col: string, r: TextRange | null): { conds: string[]; params: SqlValue[]; where: string } {
  const conds: string[] = [];
  const params: SqlValue[] = [];
  if (r && r.lower !== null && r.lower === r.upper) {
    conds.push(`${col} = ?`);
    params.push(r.lower);
  } else if (r) {
    if (r.lower !== null) {
      conds.push(`${col} ${r.lowerOpen ? '>' : '>='} ?`);
      params.push(r.lower);
    }
    if (r.upper !== null) {
      conds.push(`${col} ${r.upperOpen ? '<' : '<='} ?`);
      params.push(r.upper);
    }
  }
  return { conds, params, where: conds.length ? ` WHERE ${conds.join(' AND ')}` : '' };
}
