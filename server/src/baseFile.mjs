import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/*
 * The base as a file (v1.143.5, the audit Б-11): a copy is a copy only when it was read back whole, and a base brought back into the
 * garage's folder from a second copy is taken by the server itself.
 */

/** Rows of a table; no such table — 0. A table that is there and is not read is an error, not «empty». */
const count = (db, table) => (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table) ? Number(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n) : 0);

/**
 * Tables of a feature that is no more (v1.166: «Детали и механик», v1.133–v1.165 — the owner: «удали… полностью»): what a base still has of
 * them is not the garage's data, and a device's word on them is not taken. Their journal (`part_*`) stays in an old base, read by nobody.
 */
export const GONE_TABLES = new Set(['partChecks']);

/** The garage's own records: not those the server writes for itself at its first start. */
const SERVERS = [...GONE_TABLES, 'news'].map((t) => `'${t}'`).join(', ');
const garages = (db) => (count(db, 'records') ? Number(db.prepare(`SELECT COUNT(*) AS n FROM records WHERE tbl NOT IN (${SERVERS})`).get().n) : 0);

/** How far a base went (its last revision); nothing of the garage in it — 0; not read — -1. */
function reached(file) {
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    return garages(db) ? Number(db.prepare('SELECT MAX(rev) AS r FROM records').get().r) || 0 : 0;
  } catch {
    return -1;
  } finally {
    db?.close();
  }
}

/** A base's file read through: whole or not, and how many records it has. `quick` — only its records counted, not every page read. */
export function checkBase(file, { quick = false } = {}) {
  let db;
  try {
    if (!fs.statSync(file).size) return { ok: false, records: 0, devices: 0 };
    db = new DatabaseSync(file, { readOnly: true });
    const ok = (quick || db.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok') && !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'records'").get();
    return { ok, records: count(db, 'records'), devices: count(db, 'devices') };
  } catch {
    return { ok: false, records: 0, devices: 0 };
  } finally {
    db?.close();
  }
}

/** Written to the disk itself, not only to its cache: a computer that goes off a second later still has it. */
export async function flushFile(file) {
  const h = await fs.promises.open(file, 'r+');
  try {
    await h.sync();
  } finally {
    await h.close();
  }
}
export function flushFileSync(file) {
  const h = fs.openSync(file, 'r+');
  try {
    fs.fsyncSync(h);
  } finally {
    fs.closeSync(h);
  }
}

/** A file copied (a copy of a read-only file is read-only on Windows: it could not be written through, nor replaced the next time). */
export async function copyFile(from, to) {
  await fs.promises.chmod(to, 0o666).catch(() => undefined);
  await fs.promises.copyFile(from, to);
  await fs.promises.chmod(to, 0o666).catch(() => undefined);
  await flushFile(to);
}

/** The live base copied into `target`: beside it first, read back, and only then under its name. */
export function copyBase(db, target) {
  const part = `${target}.part`;
  fs.rmSync(part, { force: true });
  try {
    db.exec(`VACUUM INTO '${part.replace(/'/g, "''")}'`);
    const got = checkBase(part);
    const live = count(db, 'records');
    if (!got.ok || got.records !== live) throw new Error(`the copy of the base is not whole (${got.records} of ${live} records)`);
    flushFileSync(part);
    fs.renameSync(part, target);
  } catch (e) {
    fs.rmSync(part, { force: true });
    throw e;
  }
}

/** Copies cut off (the computer went off in the middle) are taken away. */
export function dropParts(dir) {
  for (const f of fs.readdirSync(dir)) if (/\.db\.part$/.test(f)) fs.rmSync(path.join(dir, f), { force: true });
}

/** The former base of a second copy, kept beside the new one (mirror.mjs). */
export const FORMER = 'garage-прежняя.db';

/** When a copy was made, by its name: a day's one is made at the first start of the day — before every hour's one of that day. */
const madeAt = (f) => path.basename(f).slice(7, -3).padEnd(13, ' ');

/**
 * A second copy put back into the garage's folder has its base at the root (`garage.db`), as mirror.mjs left it. The server that finds
 * no base of its own — or one it has just made, with nothing in it — takes it; a base with records, or one that is not read, is never
 * touched, and what is replaced is only set aside. Of all there is — the one at the root, the former one beside it, «Резервные копии» —
 * the whole one that went the furthest is taken (an old one forgotten at the root is not); none, or only empty ones beside a damaged one
 * that was brought — the server does not start empty as if all were well. The base lost with its copies
 * here (no copy brought back) — the same: an empty server would take every device's data for another garage's.
 */
export function takeReturned({ dataDir, live, backups, log = () => {} }) {
  const brought = [path.join(dataDir, 'garage.db'), path.join(dataDir, FORMER)].filter((f) => fs.existsSync(f));
  const here = fs.existsSync(live) && fs.statSync(live).size > 0;
  if (here) {
    if (!brought.length) return false;
    let db;
    try {
      db = new DatabaseSync(live);
      if (garages(db) || count(db, 'devices')) {
        log('a garage.db lies at the root of the data folder: not taken — the base here has records');
        return false;
      }
    } catch (e) {
      log(`the base here is not read (${e.message}); the garage.db at the root is not taken by itself`);
      return false;
    } finally {
      db?.close();
    }
  }
  const older = [];
  for (const dir of [backups, path.join(backups, 'Каждый час')]) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) if (/^garage-\d{4}-\d{2}-\d{2}(-\d{2})?\.db$/.test(f)) older.push(path.join(dir, f));
  }
  if (!brought.length && !older.length) return false;
  older.sort((a, b) => (madeAt(a) < madeAt(b) ? 1 : -1));
  // (a sort keeps the order of equals: the one brought, then the newest)
  const all = [...brought, ...older].map((f) => ({ f, to: reached(f) })).sort((a, b) => b.to - a.to);
  const spoilt = brought.some((f) => !checkBase(f).ok);
  const from = all.find((x) => x.to >= 0 && !(spoilt && x.to === 0) && checkBase(x.f).ok)?.f;
  if (!from) throw new Error('the base is not here and no copy of it is whole (garage.db at the root of the data folder, «Резервные копии»): the server does not start with an empty base');
  const part = `${live}.part`;
  fs.rmSync(part, { force: true });
  fs.copyFileSync(from, part);
  fs.chmodSync(part, 0o666);
  flushFileSync(part);
  // Nothing is deleted: what was here and what was brought back stay, under other names (and are not taken a second time).
  const stamp = new Date().toLocaleString('sv').replace(/[: ]/g, '-');
  for (const x of ['', '-wal', '-shm']) if (fs.existsSync(live + x)) fs.renameSync(live + x, path.join(path.dirname(live), `garage-до-возврата-${stamp}.db${x}`));
  fs.renameSync(part, live);
  for (const f of brought) fs.renameSync(f, path.join(dataDir, `${path.basename(f, '.db')}-${f === from ? 'возвращена' : 'не-взята'}-${stamp}.db`));
  log(`the base was brought back from ${path.relative(dataDir, from)}: ${checkBase(live).records} records`);
  return true;
}
