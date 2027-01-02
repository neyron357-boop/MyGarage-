import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { checkBase, flushFileSync } from '../baseFile.mjs';
import { DIRS } from '../store.mjs';
import { controlFile, openControl } from './control.mjs';
import { garageDir } from './garages.mjs';

/*
 * A base brought back from its daily copy — by the command line (cli.mjs), the server stopped. What a copy put in its place by hand
 * lacks: the photos sent after it lie in the folder and no row names them, and the change numbers begin again below those the devices
 * have (garages.mjs sees that at the opening and counts on past them). What was written after the copy and is on the devices alone does
 * not come back by itself (docs/production/server.md).
 */

const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', gif: 'image/gif', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', m4a: 'audio/mp4', aac: 'audio/aac', mp3: 'audio/mpeg', ogg: 'audio/ogg', pdf: 'application/pdf' };
const COPY_DAY = /^\d{4}-\d{2}-\d{2}$/;

function shaOfFile(file) {
  const h = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024);
    for (let n; (n = fs.readSync(fd, buf, 0, buf.length, null)) > 0; ) h.update(buf.subarray(0, n));
  } finally {
    fs.closeSync(fd);
  }
  return h.digest('hex');
}

/** The files of the folder no row of the base names, or names as another size: written down. Returns how many. */
export function adoptFiles(dir) {
  const found = [];
  const look = (rel, re, as) => {
    const abs = path.join(dir, rel);
    if (!fs.existsSync(abs)) return;
    for (const f of fs.readdirSync(abs, { withFileTypes: true })) {
      const m = f.isFile() && re.exec(f.name);
      if (m) found.push({ ...as(m), path: path.join(rel, f.name) });
    }
  };
  const media = path.join(dir, DIRS.media);
  for (const month of fs.existsSync(media) ? fs.readdirSync(media) : []) if (/^\d{4}-\d{2}$/.test(month)) look(path.join(DIRS.media, month), /^([\w.-]{1,120})\.([a-z0-9]{2,4})$/, (m) => ({ id: m[1], variant: 'blob', ext: m[2] }));
  look(DIRS.files, /^([\w.-]{1,120})\.(pdf)$/, (m) => ({ id: m[1], variant: 'blob', ext: m[2] }));
  look(DIRS.previews, /^([\w.-]{1,120})\.(thumb|card)\.([a-z0-9]{2,4})$/, (m) => ({ id: m[1], variant: m[2], ext: m[3] }));

  const db = new DatabaseSync(path.join(dir, DIRS.service, 'garage.db'));
  let n = 0;
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const have = db.prepare('SELECT path, size FROM files WHERE id = ? AND variant = ?');
    const put = db.prepare('INSERT INTO files (id, variant, path, size, type, sha256, at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id, variant) DO UPDATE SET path = excluded.path, size = excluded.size, type = excluded.type, sha256 = excluded.sha256, at = excluded.at');
    for (const f of found) {
      const abs = path.join(dir, f.path);
      const { size, mtime } = fs.statSync(abs);
      const row = have.get(f.id, f.variant);
      if (row && (row.path === f.path ? Number(row.size) === size : fs.existsSync(path.join(dir, row.path)))) continue;
      put.run(f.id, f.variant, f.path, size, TYPES[f.ext] ?? 'application/octet-stream', shaOfFile(abs), mtime.toISOString());
      n++;
    }
  } finally {
    db.close();
  }
  return n;
}

/** How far a base went; not read — 0. */
function revOf(file) {
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    return Number(db.prepare('SELECT COALESCE(MAX(rev), 0) AS r FROM records').get().r);
  } catch {
    return 0;
  } finally {
    db?.close();
  }
}

/** The copy of a day, or the last whole one. */
function copyOf(dir, name, day, whole) {
  if (day !== undefined && !COPY_DAY.test(day)) throw new Error('--day YYYY-MM-DD');
  const list = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => f.startsWith(`${name}-`) && COPY_DAY.test(f.slice(name.length + 1, -3)) && f.endsWith('.db')).sort().reverse();
  const f = (day ? list.filter((x) => x === `${name}-${day}.db`) : list).find((x) => whole(path.join(dir, x)));
  if (!f) throw new Error(`no whole copy${day ? ` of ${day}` : ''} in ${dir}`);
  return path.join(dir, f);
}

/** The base set aside under another name (nothing is deleted), the copy in its place. */
function swap(live, copy) {
  const part = `${live}.part`;
  fs.rmSync(part, { force: true });
  fs.copyFileSync(copy, part);
  flushFileSync(part);
  const aside = `${live.slice(0, -3)}-before-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.db`;
  for (const x of ['', '-wal', '-shm']) if (fs.existsSync(live + x)) fs.renameSync(live + x, aside + x);
  fs.renameSync(part, live);
}

/** A garage's base from its copy: its numbers go on past the devices', the photos sent since are found again. */
export function restoreGarage({ dataDir, control, id, day }) {
  const dir = garageDir(dataDir, id);
  const live = path.join(dir, DIRS.service, 'garage.db');
  const copy = copyOf(path.join(dir, DIRS.backups), 'garage', day, (f) => checkBase(f).ok);
  const was = revOf(live);
  fs.mkdirSync(path.dirname(live), { recursive: true });
  swap(live, copy);
  // (how far the lost one went, said before: written down with a gap past it)
  control.sawRevisions([[id, Math.max(was, control.revision(id).seen)]]);
  control.wentBack(id, revOf(live));
  return { copy: path.basename(copy), records: checkBase(live).records, files: adoptFiles(dir) };
}

/** The control base from its copy. Every garage's numbers go on with a gap: how far each went since the copy is not known. */
export function restoreControl({ dataDir, day }) {
  const live = controlFile(dataDir);
  const whole = (f) => {
    try {
      const db = new DatabaseSync(f, { readOnly: true });
      try {
        return db.prepare('PRAGMA integrity_check').get()?.integrity_check === 'ok' && !!db.prepare('SELECT COUNT(*) AS n FROM garages').get();
      } finally {
        db.close();
      }
    } catch {
      return false;
    }
  };
  const copy = copyOf(path.join(dataDir, 'control', 'backups'), 'control', day, whole);
  swap(live, copy);
  const control = openControl(dataDir);
  try {
    const garages = control.garages();
    for (const g of garages) {
      const file = path.join(garageDir(dataDir, g.id), DIRS.service, 'garage.db');
      if (fs.existsSync(file)) control.wentBack(g.id, revOf(file));
    }
    return { copy: path.basename(copy), garages: garages.length };
  } finally {
    control.close();
  }
}
