import crypto from 'node:crypto';
import { sealText } from './gen/parts.mjs';

/*
 * What was said and done of each part (v1.133, the owner: «mechanic parts confirmation… подтверждённая версия неизменяема… журнал нельзя
 * изменить или удалить»), in tables of its own beside the records: the records are written by any of the garage's devices, these — only
 * by this server's own rules (parts.mjs). `part_events` only grows: the database itself refuses to change or delete a row, and each row
 * carries the seal of the one before it. Added to the base, nothing of the old changed (docs/server/DEPLOYMENT.md): an older server opens
 * the same base and does not see them. In every copy of the base with the rest.
 */

/** Tables of records only this server writes: a device's word on them is not taken. */
export const OWN_TABLES = new Set(['partChecks']);

export function createPartsStore(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS part_events (
      n INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, at TEXT NOT NULL, part TEXT NOT NULL, job TEXT NOT NULL,
      ver INTEGER NOT NULL, t TEXT NOT NULL, who TEXT NOT NULL, d TEXT NOT NULL, prev TEXT NOT NULL, hash TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS part_events_part ON part_events (part, n);
    CREATE INDEX IF NOT EXISTS part_events_job ON part_events (job, n);
    CREATE TRIGGER IF NOT EXISTS part_events_fixed BEFORE UPDATE ON part_events BEGIN SELECT RAISE(ABORT, 'the parts journal is not changed'); END;
    CREATE TRIGGER IF NOT EXISTS part_events_kept BEFORE DELETE ON part_events BEGIN SELECT RAISE(ABORT, 'the parts journal is not deleted'); END;
    CREATE TABLE IF NOT EXISTS part_index (part TEXT PRIMARY KEY, job TEXT NOT NULL, what TEXT NOT NULL, car TEXT, at TEXT NOT NULL, first TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS part_index_what ON part_index (what);
    CREATE INDEX IF NOT EXISTS part_index_job ON part_index (job);
    CREATE INDEX IF NOT EXISTS part_index_car ON part_index (car);
    CREATE TABLE IF NOT EXISTS part_old (part TEXT PRIMARY KEY);
    CREATE TABLE IF NOT EXISTS part_ops (op TEXT PRIMARY KEY, at INTEGER NOT NULL, result TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS part_files (media TEXT PRIMARY KEY, part TEXT, job TEXT, by TEXT, kind TEXT, at TEXT NOT NULL, sha256 TEXT);
    CREATE TABLE IF NOT EXISTS part_links (
      id TEXT PRIMARY KEY, hash TEXT UNIQUE NOT NULL, job TEXT, employee TEXT NOT NULL, at TEXT NOT NULL, by TEXT NOT NULL,
      until INTEGER NOT NULL, off INTEGER NOT NULL DEFAULT 0, opened TEXT
    );
    CREATE INDEX IF NOT EXISTS part_links_job ON part_links (job);
    CREATE TABLE IF NOT EXISTS part_pins (id TEXT PRIMARY KEY, salt TEXT NOT NULL, hash TEXT NOT NULL, at TEXT NOT NULL, tries INTEGER NOT NULL DEFAULT 0, locked INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS part_sessions (hash TEXT PRIMARY KEY, employee TEXT NOT NULL, until INTEGER NOT NULL, device TEXT, at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS records_item_job ON records (json_extract(data, '$.orderId')) WHERE tbl = 'items';
  `);

  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const r = fn();
      db.exec('COMMIT');
      return r;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  };
  const eventOf = (r) => ({ id: r.id, n: Number(r.n), at: r.at, part: r.part, job: r.job, ver: Number(r.ver), t: r.t, who: JSON.parse(r.who), d: JSON.parse(r.d), prev: r.prev, hash: r.hash });
  const seal = (e) => crypto.createHash('sha256').update(sealText(e)).digest('hex');
  const last = db.prepare('SELECT n, hash FROM part_events ORDER BY n DESC LIMIT 1');
  const add = db.prepare('INSERT INTO part_events (n, id, at, part, job, ver, t, who, d, prev, hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const byPart = db.prepare("SELECT * FROM part_events WHERE part = ? AND part <> '' ORDER BY n");
  const ofJob = db.prepare("SELECT * FROM part_events WHERE job = ? AND part = '' ORDER BY n");
  const opGet = db.prepare('SELECT result FROM part_ops WHERE op = ?');
  const opPut = db.prepare('INSERT INTO part_ops (op, at, result) VALUES (?, ?, ?)');
  const index = db.prepare('INSERT INTO part_index (part, job, what, car, at, first) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (part) DO UPDATE SET job = excluded.job, what = excluded.what, car = excluded.car, at = excluded.at');
  const get = (sql) => {
    const s = db.prepare(sql);
    return (...a) => s.get(...a);
  };
  const all = (sql) => {
    const s = db.prepare(sql);
    return (...a) => s.all(...a);
  };
  const run = (sql) => {
    const s = db.prepare(sql);
    return (...a) => Number(s.run(...a).changes);
  };
  const itemsOf = all("SELECT id, data FROM records WHERE tbl = 'items' AND deleted = 0 AND json_extract(data, '$.orderId') = ?");
  const written = db.prepare('SELECT rev, tbl, id, data, deleted, device FROM records WHERE rev > ? ORDER BY rev LIMIT ?');

  return {
    tx,
    /** Events put at the end of the journal (inside `tx`), with the server's own time and seal. */
    append(list, at) {
      const l = last.get();
      let n = Number(l?.n ?? 0);
      let prev = l?.hash ?? '';
      return list.map((x) => {
        n += 1;
        const e = { id: `${n}-${crypto.randomBytes(6).toString('hex')}`, n, at, part: x.part, job: x.job, ver: x.ver, t: x.t, who: x.who, d: x.d, prev };
        e.hash = seal(e);
        add.run(n, e.id, at, e.part, e.job, e.ver, e.t, JSON.stringify(e.who), JSON.stringify(e.d), prev, e.hash);
        prev = e.hash;
        return e;
      });
    },
    events: (part) => byPart.all(part).map(eventOf),
    jobEvents: (job) => ofJob.all(job).map(eventOf),
    /** The chain read through: the first event that does not agree with its seal, or none. */
    broken(from = 0) {
      let prev;
      for (const r of db.prepare('SELECT * FROM part_events WHERE n > ? ORDER BY n').iterate(from)) {
        const e = eventOf(r);
        const { hash, ...rest } = e;
        if ((prev !== undefined && e.prev !== prev) || seal(rest) !== hash) return e.id;
        prev = hash;
      }
      return undefined;
    },
    index: (part, job, what, car, at) => index.run(part, job, what, car ?? null, at, at),
    partsOfJob: ((q) => (job) => q(job).map((r) => r.part))(all('SELECT part FROM part_index WHERE job = ? ORDER BY first, part')),
    partsOfCar: ((q) => (car) => q(car).map((r) => r.part))(all('SELECT part FROM part_index WHERE car = ?')),
    alike: ((q) => (what, but) => q(what, but).map((r) => r.part))(all('SELECT part FROM part_index WHERE what = ? AND part <> ? ORDER BY at DESC LIMIT 40')),
    since: ((q) => (from, to) => q(from, to).map((r) => r.part))(all('SELECT part FROM part_index WHERE first >= ? AND first < ? ORDER BY first')),
    everyPart: ((q) => () => q().map((r) => r.part))(all('SELECT part FROM part_index')),
    known: ((q) => (part) => !!q(part))(get('SELECT 1 FROM part_index WHERE part = ?')),
    old: ((q) => (part) => !!q(part))(get('SELECT 1 FROM part_old WHERE part = ?')),
    markOld: ((q) => (part) => q(part))(run('INSERT OR IGNORE INTO part_old (part) VALUES (?)')),
    /** Everything already on the jobs when this began: said to be from before, never confirmed after the fact. */
    markAllOld: () => run("INSERT OR IGNORE INTO part_old (part) SELECT id FROM records WHERE tbl = 'items' AND deleted = 0")(),
    itemsOf: (job) => itemsOf(job).map((r) => ({ ...JSON.parse(r.data), id: r.id })),
    /** The records written after `rev`, oldest first (the device — whose hand it was). */
    written: (rev, limit = 1000) => written.all(rev, limit).map((r) => ({ rev: Number(r.rev), tbl: r.tbl, id: r.id, data: r.deleted ? undefined : JSON.parse(r.data), device: r.device })),
    /** What was answered to this very command before: a command sent twice is done once. */
    done(op) {
      const r = opGet.get(op);
      return r ? JSON.parse(r.result) : undefined;
    },
    keep: (op, at, result) => opPut.run(op, at, JSON.stringify(result ?? null)),
    dropOps: run('DELETE FROM part_ops WHERE at < ?'),
    /** A car's main photo: the newest of its covers. */
    cover: ((q) => (car) => q(car)?.id)(get("SELECT id FROM records WHERE tbl = 'media' AND deleted = 0 AND json_extract(data, '$.ownerId') = ? AND json_extract(data, '$.slot') = 'cover' AND json_extract(data, '$.kind') = 'photo' ORDER BY json_extract(data, '$.createdAt') DESC LIMIT 1")),
    file: get('SELECT * FROM part_files WHERE media = ?'),
    fileAdd: run('INSERT OR IGNORE INTO part_files (media, part, job, by, kind, at, sha256) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    fileFor: run('UPDATE part_files SET part = ? WHERE media = ? AND part IS NULL'),
    linkAdd: run('INSERT INTO part_links (id, hash, job, employee, at, by, until) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    linkBy: get('SELECT * FROM part_links WHERE hash = ?'),
    linksOf: all('SELECT id, job, employee, at, by, until, off, opened FROM part_links WHERE job = ? ORDER BY at'),
    ownLinks: all('SELECT id, job, employee, at, by, until, off, opened FROM part_links WHERE job IS NULL ORDER BY at'),
    linkOff: run('UPDATE part_links SET off = 1 WHERE id = ? AND off = 0'),
    linkOpened: run('UPDATE part_links SET opened = ? WHERE id = ? AND opened IS NULL'),
    pin: get('SELECT * FROM part_pins WHERE id = ?'),
    pins: all('SELECT id, at, tries, locked FROM part_pins'),
    pinPut: run('INSERT INTO part_pins (id, salt, hash, at) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET salt = excluded.salt, hash = excluded.hash, at = excluded.at, tries = 0, locked = 0'),
    pinTry: run('UPDATE part_pins SET tries = ?, locked = ? WHERE id = ?'),
    pinDrop: run('DELETE FROM part_pins WHERE id = ?'),
    sessionAdd: run('INSERT INTO part_sessions (hash, employee, until, device, at) VALUES (?, ?, ?, ?, ?)'),
    session: get('SELECT * FROM part_sessions WHERE hash = ?'),
    sessionsDrop: run('DELETE FROM part_sessions WHERE employee = ?'),
    sessionsOld: run('DELETE FROM part_sessions WHERE until < ?'),
  };
}
