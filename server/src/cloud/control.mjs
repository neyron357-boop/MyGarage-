import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/*
 * The control base (<DATA_DIR>/control/control.db): which garages there are, who belongs to them, and whose each credential is. The
 * garage of a request is found here and only here — by the hash of a device's key, a device's id of a media address, the hash of a
 * link's key. Not a word of a garage's own data: that is in the garage's folder (garages.mjs).
 *
 * People's names and logins are in `users`, nowhere else here; the journal has ids only. No key is kept — its hash.
 */

export const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

/** A garage's id: made here, never taken from a client; checked before it becomes a folder. */
export const GARAGE_ID = /^g[0-9a-f]{24}$/;
export const newGarageId = () => `g${crypto.randomBytes(12).toString('hex')}`;
export const newUserId = () => `u${crypto.randomBytes(12).toString('hex')}`;

/**
 * Each step — once, in its own transaction, its number in `user_version`. A step may be run again over a base that has it (the number
 * lost with a copy brought back): nothing is dropped, nothing is made twice.
 */
export const MIGRATIONS = [
  `
  CREATE TABLE IF NOT EXISTS garages (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, country TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'suspended')),
    created_at TEXT NOT NULL, opened_at TEXT
  );
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, login TEXT UNIQUE, pass TEXT, created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS memberships (
    garage_id TEXT NOT NULL REFERENCES garages (id), user_id TEXT NOT NULL REFERENCES users (id),
    role TEXT NOT NULL CHECK (role IN ('owner', 'admin', 'mechanic')), created_at TEXT NOT NULL, PRIMARY KEY (garage_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS memberships_user ON memberships (user_id);
  CREATE TABLE IF NOT EXISTS devices (
    id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, garage_id TEXT NOT NULL REFERENCES garages (id), user_id TEXT NOT NULL REFERENCES users (id),
    role TEXT NOT NULL, install TEXT, created_at TEXT NOT NULL, revoked_at TEXT
  );
  CREATE INDEX IF NOT EXISTS devices_garage ON devices (garage_id, user_id);
  CREATE TABLE IF NOT EXISTS links (
    kind TEXT NOT NULL, hash TEXT NOT NULL, garage_id TEXT NOT NULL REFERENCES garages (id), at TEXT NOT NULL, PRIMARY KEY (kind, hash)
  );
  CREATE TABLE IF NOT EXISTS invites (
    hash TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('member', 'device')), garage_id TEXT NOT NULL REFERENCES garages (id), user_id TEXT, role TEXT, name TEXT,
    by_user TEXT, until INTEGER NOT NULL, used_at TEXT
  );
  CREATE TABLE IF NOT EXISTS audit (
    n INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, garage_id TEXT, user_id TEXT, act TEXT NOT NULL, target TEXT
  );
  CREATE INDEX IF NOT EXISTS audit_garage ON audit (garage_id, n);
  `,
  // How far each garage's base went (`seen`), from where its change numbers go on after it was brought back from a copy (`floor`), how
  // many times it was (`epoch`).
  `
  CREATE TABLE IF NOT EXISTS revisions (
    garage_id TEXT PRIMARY KEY REFERENCES garages (id), seen INTEGER NOT NULL DEFAULT 0, floor INTEGER NOT NULL DEFAULT 0, epoch INTEGER NOT NULL DEFAULT 0
  );
  `,
];

const AUDIT_DAYS = 400;

/** Past every change number a device may have had of a base that is now an older copy of itself. */
export const REV_GAP = 1_000_000;

export const controlFile = (dataDir) => path.join(dataDir, 'control', 'control.db');

const has = (dir, re) => fs.existsSync(dir) && fs.readdirSync(dir).some((f) => re.test(f));
const hasGarages = (dataDir) => has(path.join(dataDir, 'garages'), GARAGE_ID);
const COPY = /^control-\d{4}-\d{2}-\d{2}\.db$/;
const LOST = 'the control base is not here (control/control.db is missing or empty), but garages or its copies are: is the disk there? Put it back (cli.mjs restore-control), or start with START_EMPTY=1 to begin a new one';

/** `fresh` — a new control base is begun though there are garages without one (said by whoever runs the server, never by itself). */
export function openControl(dataDir, { migrations = MIGRATIONS, now = () => Date.now(), fresh = false } = {}) {
  const dir = path.join(dataDir, 'control');
  const here = fs.statSync(controlFile(dataDir), { throwIfNoEntry: false })?.size > 0;
  if (!fresh && !here && (hasGarages(dataDir) || has(path.join(dir, 'backups'), COPY))) throw new Error(LOST);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(controlFile(dataDir));
  // (the command line writes here beside the running server; a device cut off stays cut off whatever happens to the computer)
  db.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON;');

  let depth = 0;
  function tx(fn) {
    if (depth) return fn();
    db.exec('BEGIN IMMEDIATE');
    depth++;
    try {
      const r = fn();
      db.exec('COMMIT');
      return r;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    } finally {
      depth--;
    }
  }

  const version = () => Number(db.prepare('PRAGMA user_version').get().user_version);
  if (version() > migrations.length) {
    db.close();
    throw new Error('the control base is of a newer server');
  }
  while (version() < migrations.length) {
    tx(() => {
      // (asked again inside: the command line may have just done it)
      const v = version();
      if (v >= migrations.length) return;
      db.exec(migrations[v]);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    });
  }

  // (a base with the steps done and nothing in it: one begun in the place of the lost one)
  if (!fresh && hasGarages(dataDir) && !db.prepare('SELECT (SELECT COUNT(*) FROM garages) + (SELECT COUNT(*) FROM audit) AS n').get().n) {
    db.close();
    throw new Error(LOST);
  }

  const iso = () => new Date(now()).toISOString();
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

  const CREDENTIAL = `SELECT d.id AS device, d.garage_id AS garage, d.user_id AS user, m.role AS role, g.state AS state
    FROM devices d JOIN memberships m ON m.garage_id = d.garage_id AND m.user_id = d.user_id AND m.role = d.role JOIN garages g ON g.id = d.garage_id
    WHERE d.revoked_at IS NULL AND`;
  const byToken = get(`${CREDENTIAL} d.token_hash = ?`);
  const byDevice = get(`${CREDENTIAL} d.id = ?`);
  const linkGet = get('SELECT l.garage_id AS garage, g.state AS state FROM links l JOIN garages g ON g.id = l.garage_id WHERE l.kind = ? AND l.hash = ?');
  const linkAdd = run('INSERT OR IGNORE INTO links (kind, hash, garage_id, at) VALUES (?, ?, ?, ?)');
  const garageGet = get('SELECT id, name, country, state, created_at AS createdAt FROM garages WHERE id = ?');
  const userGet = get('SELECT id, name, login, pass FROM users WHERE id = ?');
  const userByLogin = get('SELECT id, name, login, pass FROM users WHERE login = ?');
  const memberGet = get('SELECT role FROM memberships WHERE garage_id = ? AND user_id = ?');
  const memberAdd = run('INSERT INTO memberships (garage_id, user_id, role, created_at) VALUES (?, ?, ?, ?)');
  const installsOf = all('SELECT DISTINCT garage_id AS garage, install FROM devices WHERE user_id = ? AND install IS NOT NULL');
  const inviteGet = get('SELECT * FROM invites WHERE hash = ? AND used_at IS NULL AND until > ?');
  const inviteUse = run('UPDATE invites SET used_at = ? WHERE hash = ? AND used_at IS NULL AND until > ?');
  const revisionGet = get('SELECT seen, floor, epoch FROM revisions WHERE garage_id = ?');
  const revisionSeen = run('INSERT INTO revisions (garage_id, seen) VALUES (?, ?) ON CONFLICT (garage_id) DO UPDATE SET seen = excluded.seen');
  const auditAdd = run('INSERT INTO audit (at, garage_id, user_id, act, target) VALUES (?, ?, ?, ?, ?)');

  return {
    tx,
    version,
    close: () => db.close(),
    /** Is the base read at all (readiness). */
    alive: () => !!db.prepare('SELECT 1 AS ok').get()?.ok,

    /* ---------- Whose a credential is ---------- */
    byToken: (token) => (token ? byToken(sha(token)) : undefined),
    byDevice: (id) => (id ? byDevice(String(id)) : undefined),
    byLink: (kind, key) => linkGet(kind, sha(key)),
    /** A link taken for a garage; false — it is another garage's already, and stays so. */
    claimLink(kind, hash, garage) {
      if (linkAdd(kind, hash, garage, iso())) return true;
      return linkGet(kind, hash).garage === garage;
    },

    /* ---------- Garages ---------- */
    garage: garageGet,
    garages: all('SELECT id, name, country, state, created_at AS createdAt FROM garages ORDER BY created_at, id'),
    addGarage(name, country) {
      const id = newGarageId();
      db.prepare('INSERT INTO garages (id, name, country, created_at) VALUES (?, ?, ?, ?)').run(id, name, country, iso());
      return id;
    },
    /** A garage that could not be made (its folder was not opened): nothing of it stays. */
    dropGarage: (id) =>
      tx(() => {
        for (const t of ['devices', 'links', 'invites', 'memberships', 'revisions']) db.prepare(`DELETE FROM ${t} WHERE garage_id = ?`).run(id);
        db.prepare('DELETE FROM garages WHERE id = ?').run(id);
      }),
    /** Its base was made: from now on a garage without one has lost it. */
    wasOpened: (id) => !!db.prepare('SELECT opened_at FROM garages WHERE id = ?').get(id)?.opened_at,
    setOpened: (id) => run('UPDATE garages SET opened_at = ? WHERE id = ? AND opened_at IS NULL')(iso(), id),
    setState: run('UPDATE garages SET state = ? WHERE id = ?'),

    /** The change numbers of its base: how far it went, from where they go on, how many times it was brought back. */
    revision: (id) => {
      const r = revisionGet(id);
      return { seen: Number(r?.seen ?? 0), floor: Number(r?.floor ?? 0), epoch: Number(r?.epoch ?? 0) };
    },
    /** `[id, rev]…` — how far each went by now. */
    sawRevisions: (list) =>
      tx(() => {
        for (const [id, rev] of list) revisionSeen(id, rev);
      }),
    /** The base is an older copy of itself: its numbers go on past all that were given out. `at` — how far the copy goes. */
    wentBack(id, at) {
      const { seen, floor } = this.revision(id);
      const from = Math.max(seen, floor, at) + REV_GAP;
      run('INSERT INTO revisions (garage_id, seen, floor, epoch) VALUES (?, ?, ?, 1) ON CONFLICT (garage_id) DO UPDATE SET seen = excluded.seen, floor = excluded.floor, epoch = epoch + 1')(id, at, from);
      auditAdd(iso(), id, null, 'base_returned', String(at));
      return this.revision(id);
    },

    /* ---------- People ---------- */
    user: userGet,
    userByLogin,
    addUser({ name, login = null, pass = null }) {
      const id = newUserId();
      db.prepare('INSERT INTO users (id, name, login, pass, created_at) VALUES (?, ?, ?, ?, ?)').run(id, name, login, pass, iso());
      return id;
    },
    dropUser: run('DELETE FROM users WHERE id = ?'),
    setPass: run('UPDATE users SET pass = ? WHERE id = ?'),
    setLogin: run('UPDATE users SET login = ?, pass = ? WHERE id = ? AND login IS NULL'),

    roleOf: (garage, user) => memberGet(garage, user)?.role,
    addMember: (garage, user, role) => memberAdd(garage, user, role, iso()),
    setRole: (garage, user, role) => run('UPDATE memberships SET role = ? WHERE garage_id = ? AND user_id = ?')(role, garage, user),
    dropMember: run('DELETE FROM memberships WHERE garage_id = ? AND user_id = ?'),
    owners: (garage) => Number(db.prepare("SELECT COUNT(*) AS n FROM memberships WHERE garage_id = ? AND role = 'owner'").get(garage).n),
    members: all('SELECT u.id, u.name, u.login, m.role, m.created_at AS since FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.garage_id = ? ORDER BY m.created_at, u.id'),
    garagesOf: all('SELECT g.id, g.name, g.country, g.state, m.role FROM memberships m JOIN garages g ON g.id = m.garage_id WHERE m.user_id = ? ORDER BY m.created_at, g.id'),

    /* ---------- Devices ---------- */
    addDevice: ({ id, tokenHash, garage, user, role, install }) => run('INSERT INTO devices (id, token_hash, garage_id, user_id, role, install, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')(id, tokenHash, garage, user, role, install ?? null, iso()),
    device: get('SELECT id, garage_id AS garage, user_id AS user, role FROM devices WHERE id = ? AND revoked_at IS NULL'),
    devicesOf: all('SELECT id, user_id AS user, role, created_at AS since FROM devices WHERE garage_id = ? AND revoked_at IS NULL ORDER BY created_at, id'),
    devicesOfUser: all('SELECT id, garage_id AS garage FROM devices WHERE user_id = ? AND revoked_at IS NULL'),
    /** This person has signed in from this installation of the app before (in any garage of his). */
    knownInstall: (user, install) => !!install && installsOf(user).some((d) => d.install === sha(`${d.garage} ${install}`)),
    devicesByInstall: all('SELECT id, user_id AS user, role FROM devices WHERE garage_id = ? AND install = ? AND revoked_at IS NULL'),
    revokeDevice: (id) => run('UPDATE devices SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')(iso(), id),

    /* ---------- One-time codes ---------- */
    addInvite({ hash, kind, garage, user = null, role = null, name = null, by = null, until }) {
      db.prepare('DELETE FROM invites WHERE until < ?').run(now() - 86_400_000);
      db.prepare('INSERT INTO invites (hash, kind, garage_id, user_id, role, name, by_user, until) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(hash, kind, garage, user, role, name, by, until);
    },
    invite: (hash) => inviteGet(hash, now()),
    useInvite: (hash) => inviteUse(iso(), hash, now()) > 0,
    /** What a person let go (or given another role) had given out is worth nothing any more, nor his own new devices' codes. */
    dropInvites: (garage, user) => run('DELETE FROM invites WHERE garage_id = ? AND (by_user = ? OR user_id = ?) AND used_at IS NULL')(garage, user, user),
    dropDeviceCodes: run("DELETE FROM invites WHERE garage_id = ? AND user_id = ? AND kind = 'device' AND used_at IS NULL"),
    openInvites: (garage) => Number(db.prepare('SELECT COUNT(*) AS n FROM invites WHERE garage_id = ? AND kind = \'member\' AND used_at IS NULL AND until > ?').get(garage, now()).n),

    /* ---------- The journal: who did what, by ids alone ---------- */
    note: (act, { garage = null, user = null, target = null } = {}) => auditAdd(iso(), garage, user, act, target),
    journal: (garage, limit = 200) => db.prepare('SELECT at, user_id AS user, act, target FROM audit WHERE garage_id IS ? ORDER BY n DESC LIMIT ?').all(garage, limit),

    /** The day's copy, whole or none (<DATA_DIR>/control/backups); false — it is there already. */
    backup(keep = 30) {
      db.prepare('DELETE FROM audit WHERE at < ?').run(new Date(now() - AUDIT_DAYS * 86_400_000).toISOString());
      const to = path.join(dir, 'backups');
      fs.mkdirSync(to, { recursive: true, mode: 0o700 });
      const target = path.join(to, `control-${new Date(now()).toISOString().slice(0, 10)}.db`);
      if (fs.existsSync(target)) return false;
      const part = `${target}.part`;
      fs.rmSync(part, { force: true });
      db.exec(`VACUUM INTO '${part.replace(/'/g, "''")}'`);
      const copy = new DatabaseSync(part, { readOnly: true });
      let ok;
      try {
        ok = copy.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok';
      } finally {
        copy.close();
      }
      if (!ok) {
        fs.rmSync(part, { force: true });
        throw new Error('the copy of the control base is not whole');
      }
      fs.renameSync(part, target);
      const old = fs.readdirSync(to).filter((f) => COPY.test(f)).sort();
      for (const f of old.slice(0, Math.max(0, old.length - keep))) fs.rmSync(path.join(to, f), { force: true });
      return true;
    },
  };
}

/**
 * One server a folder: two of them would give out the same change numbers. Held by the base's own lock — let go by the system itself
 * however the server ends.
 */
export function lockDataDir(dataDir) {
  const dir = path.join(dataDir, 'control');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(dir, 'server.lock'));
  try {
    db.exec('PRAGMA busy_timeout = 0; PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE');
  } catch {
    db.close();
    throw new Error('another server works on this DATA_DIR');
  }
  return () => db.close();
}
