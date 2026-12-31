import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { copyTree, createMirror, hourStamp } from '../src/mirror.mjs';
import { DatabaseSync } from 'node:sqlite';
import { checkBase, FORMER, takeReturned } from '../src/baseFile.mjs';
import { DIRS, openStore } from '../src/store.mjs';

/* v1.06: the base every hour, a second copy of the garage's files — never the service folder. Made-up files only. */

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mg-mirror-'));
const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

describe('the copies (mirror.mjs)', () => {
  it('copies new and changed files only, whole', async () => {
    const a = tmp();
    const b = tmp();
    put(path.join(a, 'x', '1.jpg'), 'one');
    put(path.join(a, '2.pdf'), 'two');
    assert.equal(await copyTree(a, b), 2);
    assert.equal(fs.readFileSync(path.join(b, 'x', '1.jpg'), 'utf8'), 'one');
    assert.equal(await copyTree(a, b), 0);
    put(path.join(a, '2.pdf'), 'two, longer');
    assert.equal(await copyTree(a, b), 1);
    assert.equal(fs.readFileSync(path.join(b, '2.pdf'), 'utf8'), 'two, longer');
    assert.ok(!fs.existsSync(path.join(b, '2.pdf.part')));
  });

  it('the base every hour (the last 48), and the second copy: the base, the week’s daily copies, photos, documents, the PDFs’ own files and the previews — nothing else of the service folder', async () => {
    const data = tmp();
    const stick = path.join(tmp(), 'MyGarage копия');
    fs.mkdirSync(stick);
    fs.mkdirSync(path.join(data, DIRS.service), { recursive: true });
    const base = path.join(data, DIRS.service, 'garage.db');
    const made = new DatabaseSync(base);
    made.exec('CREATE TABLE records (id TEXT); INSERT INTO records VALUES (1)');
    made.close();
    put(path.join(data, DIRS.service, 'whatsapp', 'session'), 'SECRET');
    put(path.join(data, DIRS.service, 'ai.json'), 'KEY');
    put(path.join(data, DIRS.files, 'i.pdf'), 'PDF');
    put(path.join(data, DIRS.previews, 'p.card.jpg'), 'CARD');
    put(path.join(data, DIRS.media, '2026-11', 'p.jpg'), 'PHOTO');
    put(path.join(data, DIRS.docs, 'Инвойсы', 'i.pdf'), 'PDF');
    for (let d = 1; d <= 9; d++) put(path.join(data, DIRS.backups, `garage-2026-11-0${d}.db`), fs.readFileSync(base));
    // forty-nine hours already kept: the oldest goes
    for (let h = 0; h < 49; h++) put(path.join(data, DIRS.backups, 'Каждый час', `garage-2026-01-01-${String(h).padStart(2, '0')}.db`), 'H');
    const meta = new Map();
    const store = { snapshot: (to) => fs.copyFileSync(path.join(data, DIRS.service, 'garage.db'), to), metaGet: (k) => meta.get(k), metaSet: (k, v) => meta.set(k, v) };
    const m = createMirror({ store, dataDir: data, log: () => {}, oneDrive: '', places: [stick] });
    await m.run();
    const hours = fs.readdirSync(path.join(data, DIRS.backups, 'Каждый час'));
    assert.equal(hours.length, 48);
    assert.ok(hours.includes(`garage-${hourStamp()}.db`));
    assert.deepEqual(fs.readFileSync(path.join(stick, 'garage.db')), fs.readFileSync(base));
    assert.equal(fs.readFileSync(path.join(stick, DIRS.media, '2026-11', 'p.jpg'), 'utf8'), 'PHOTO');
    assert.equal(fs.readFileSync(path.join(stick, DIRS.docs, 'Инвойсы', 'i.pdf'), 'utf8'), 'PDF');
    assert.deepEqual(fs.readdirSync(path.join(stick, DIRS.backups)).sort(), ['garage-2026-11-03.db', 'garage-2026-11-04.db', 'garage-2026-11-05.db', 'garage-2026-11-06.db', 'garage-2026-11-07.db', 'garage-2026-11-08.db', 'garage-2026-11-09.db']);
    assert.deepEqual(fs.readdirSync(path.join(stick, DIRS.service)).sort(), ['Превью', 'Файлы']);
    assert.equal(fs.readFileSync(path.join(stick, DIRS.files, 'i.pdf'), 'utf8'), 'PDF');
    assert.equal(fs.readFileSync(path.join(stick, DIRS.previews, 'p.card.jpg'), 'utf8'), 'CARD');
    const st = m.status();
    assert.equal(st.targets.length, 1);
    assert.equal(st.targets[0].error, '');
    assert.ok(st.targets[0].copied >= 10);
    // nothing changed since: no new copy of the base (a quiet night takes no room); changed — a new one
    let rev = 5;
    const quiet = createMirror({ store: { ...store, lastRev: () => rev }, dataDir: data, log: () => {}, oneDrive: '', places: [] });
    for (const f of fs.readdirSync(path.join(data, DIRS.backups, 'Каждый час'))) fs.rmSync(path.join(data, DIRS.backups, 'Каждый час', f));
    await quiet.run();
    const one = fs.readdirSync(path.join(data, DIRS.backups, 'Каждый час'));
    assert.equal(one.length, 1);
    fs.renameSync(path.join(data, DIRS.backups, 'Каждый час', one[0]), path.join(data, DIRS.backups, 'Каждый час', 'garage-2026-01-01-00.db'));
    await quiet.run();
    assert.deepEqual(fs.readdirSync(path.join(data, DIRS.backups, 'Каждый час')), ['garage-2026-01-01-00.db']);
    rev = 6;
    await quiet.run();
    assert.equal(fs.readdirSync(path.join(data, DIRS.backups, 'Каждый час')).length, 2);
    // the OneDrive only when turned on
    assert.equal(st.oneDriveOn, false);
    m.setOneDrive(false);
    assert.equal(meta.get('mirror.onedrive'), 'off');
  });
});

/* v1.143.5 (the audit Б-11): the second copy put back as its note says is the whole garage; a copy cut off is not one. */

const doc = (id, d) => ({ t: 'orders', k: id, d: { id, number: 1, ...d } });
/** A garage of its own: a job, a photo with its small ones, an invoice's PDF. */
function garage() {
  const data = tmp();
  const store = openStore(data, { keepBackups: 3 });
  store.push(null, [doc('o1', { complaint: 'made up' }), { t: 'media', k: 'pdf1', d: { id: 'pdf1', kind: 'pdf', ownerType: 'invoice', name: 'INV-1.pdf', createdAt: '2026-12-01T00:00:00Z' } }], { server: true });
  const keep = (id, variant, type, text) => {
    const t = path.join(data, `${id}.${variant}.tmp`);
    fs.writeFileSync(t, text);
    store.keepFile(id, variant, type, t, Buffer.byteLength(text), 'x');
  };
  keep('pdf1', 'blob', 'application/pdf', '%PDF-1.4 made up');
  keep('ph1', 'blob', 'image/jpeg', 'PHOTO');
  keep('ph1', 'card', 'image/jpeg', 'CARD');
  keep('ph1', 'thumb', 'image/jpeg', 'THUMB');
  const token = store.addDevice('iPhone', 'install-made-up-1').token;
  return { data, store, token };
}
const text = (f) => f && fs.readFileSync(f.abs, 'utf8');

describe('the garage brought back from the second copy (v1.143.5)', () => {
  it('copied back into an empty folder: the records, the devices, the PDFs, the pictures', async () => {
    const { data, store, token } = garage();
    const stick = path.join(tmp(), 'MyGarage копия');
    fs.mkdirSync(stick);
    await createMirror({ store, dataDir: data, log: () => {}, oneDrive: '', places: [stick] }).run();
    store.close();
    const fresh = tmp();
    // (not fs.cpSync: Node 22 on Windows falls down on a folder's Cyrillic name)
    await copyTree(stick, fresh);
    const log = [];
    const back = openStore(fresh, { log: (m) => log.push(m) });
    assert.equal(back.record('orders', 'o1').complaint, 'made up');
    assert.ok(back.deviceOf(token), 'the devices are still paired');
    assert.equal(text(back.file('pdf1', 'blob')), '%PDF-1.4 made up');
    assert.equal(text(back.file('ph1', 'card')), 'CARD');
    assert.equal(text(back.file('ph1', 'thumb')), 'THUMB');
    assert.ok(log.some((l) => /brought back/.test(l)));
    assert.ok(!fs.existsSync(path.join(fresh, 'garage.db')), 'not taken a second time');
    back.close();
    // started again — as it is
    const again = openStore(fresh);
    assert.equal(again.record('orders', 'o1').complaint, 'made up');
    again.close();
  });

  it('put back over a server that has already started empty: taken; over one with records: never', () => {
    const { data, store } = garage();
    const copy = path.join(tmp(), 'c.db');
    store.snapshot(copy);
    store.close();
    const empty = tmp();
    openStore(empty).close();
    fs.copyFileSync(copy, path.join(empty, 'garage.db'));
    const back = openStore(empty);
    assert.ok(back.record('orders', 'o1'));
    back.push(null, [doc('o2', {})], { server: true });
    back.close();
    fs.copyFileSync(copy, path.join(empty, 'garage.db'));
    const kept = openStore(empty);
    assert.ok(kept.record('orders', 'o2'), 'the base with records stays');
    assert.ok(fs.existsSync(path.join(empty, 'garage.db')));
    kept.close();
    assert.ok(data);
  });

  it('a damaged base in the copy: the newest whole one of «Резервные копии»; none — no empty start', () => {
    const { store } = garage();
    const good = path.join(tmp(), 'c.db');
    store.snapshot(good);
    store.close();
    const dir = tmp();
    put(path.join(dir, 'garage.db'), 'not a base');
    assert.throws(() => openStore(dir), /no copy of it is whole/);
    fs.mkdirSync(path.join(dir, DIRS.backups), { recursive: true });
    fs.copyFileSync(good, path.join(dir, DIRS.backups, 'garage-2026-12-01.db'));
    put(path.join(dir, DIRS.backups, 'garage-2026-12-02.db'), '');
    const back = openStore(dir);
    assert.ok(back.record('orders', 'o1'));
    back.close();
  });

  it('a base here that is damaged is never taken for an empty one, nor removed', () => {
    const { data, store } = garage();
    const old = path.join(data, 'garage.db');
    store.snapshot(old);
    for (let i = 0; i < 400; i++) store.push(null, [doc(`x${i}`, { complaint: 'made up '.repeat(20) })], { server: true });
    store.close();
    const live = path.join(data, DIRS.service, 'garage.db');
    const d = new DatabaseSync(live);
    d.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    const size = Number(d.prepare('PRAGMA page_size').get().page_size);
    const roots = d.prepare("SELECT rootpage FROM sqlite_master WHERE tbl_name IN ('records','devices') AND rootpage > 0").all().map((r) => Number(r.rootpage));
    d.close();
    const h = fs.openSync(live, 'r+');
    for (const p of roots) fs.writeSync(h, Buffer.alloc(size), 0, size, (p - 1) * size);
    fs.closeSync(h);
    const was = fs.readFileSync(live);
    const log = [];
    assert.equal(takeReturned({ dataDir: data, live, backups: path.join(data, DIRS.backups), log: (m) => log.push(m) }), false);
    assert.deepEqual(fs.readFileSync(live), was);
    assert.ok(fs.existsSync(old));
    assert.match(log.join(), /not read|not taken/);
  });

  it('the copy cut off between its two names: the former base is taken; the live one lost — its newest copy, not an empty start', () => {
    const { data, store } = garage();
    const dir = tmp();
    store.snapshot(path.join(dir, FORMER));
    const back = openStore(dir);
    assert.ok(back.record('orders', 'o1'));
    back.close();
    assert.equal(store.backup(), true);
    store.push(null, [doc('o9', {})], { server: true });
    const hours = path.join(data, DIRS.backups, 'Каждый час');
    fs.mkdirSync(hours, { recursive: true });
    store.snapshot(path.join(hours, `garage-${new Date().toLocaleDateString('sv')}-23.db`));
    store.close();
    for (const x of ['', '-wal', '-shm']) fs.rmSync(path.join(data, DIRS.service, `garage.db${x}`), { force: true });
    const again = openStore(data);
    assert.ok(again.record('orders', 'o9'), 'the hour’s copy is newer than the day’s');
    again.close();
  });

  it('a new, empty server with the stick already in does not write over it', async () => {
    const { data, store } = garage();
    for (let i = 0; i < 10; i++) store.push(null, [doc(`y${i}`, {})], { server: true });
    const stick = path.join(tmp(), 'MyGarage копия');
    fs.mkdirSync(stick);
    await createMirror({ store, dataDir: data, log: () => {}, oneDrive: '', places: [stick] }).run();
    store.close();
    const good = fs.readFileSync(path.join(stick, 'garage.db'));
    const fresh = tmp();
    const empty = openStore(fresh);
    empty.backup();
    const m = createMirror({ store: empty, dataDir: fresh, log: () => {}, oneDrive: '', places: [stick] });
    await m.run();
    empty.push(null, [doc('new', {})], { server: true });
    await m.run();
    assert.match(m.status().targets[0].error, /не заменена/);
    assert.deepEqual(fs.readFileSync(path.join(stick, 'garage.db')), good);
    assert.ok(!fs.existsSync(path.join(stick, FORMER)));
    empty.close();
  });

  it('the base changed since the hour’s copy and the server started again: copied again; a read-only photo stops nothing', async () => {
    const { data, store } = garage();
    const stick = path.join(tmp(), 'MyGarage копия');
    fs.mkdirSync(stick);
    const run = () => {
      const m = createMirror({ store, dataDir: data, log: () => {}, oneDrive: '', places: [stick] });
      return m.run().then(() => m.status().targets[0]);
    };
    const photo = path.join(data, DIRS.media, 'read-only.jpg');
    put(photo, 'ONE');
    fs.chmodSync(photo, 0o444);
    assert.equal((await run()).error, '');
    store.push(null, [doc('o5', {})], { server: true });
    fs.chmodSync(photo, 0o666);
    fs.writeFileSync(photo, 'TWO, changed');
    fs.chmodSync(photo, 0o444);
    assert.equal((await run()).error, '');
    assert.equal(fs.readFileSync(path.join(stick, DIRS.media, 'read-only.jpg'), 'utf8'), 'TWO, changed');
    const d = new DatabaseSync(path.join(stick, 'garage.db'), { readOnly: true });
    assert.ok(d.prepare("SELECT 1 FROM records WHERE id = 'o5'").get());
    d.close();
    fs.chmodSync(photo, 0o666);
    store.close();
  });

  it('a server started once writes a record of its own — still nothing of the garage: the copy is taken', () => {
    const { store } = garage();
    const copy = path.join(tmp(), 'c.db');
    store.snapshot(copy);
    store.close();
    const dir = tmp();
    const once = openStore(dir);
    once.push(null, [{ t: 'partChecks', k: 'setup', d: { id: 'setup' } }], { server: true });
    once.backup();
    once.close();
    fs.copyFileSync(copy, path.join(dir, 'garage.db'));
    const back = openStore(dir);
    assert.ok(back.record('orders', 'o1'));
    back.close();
  });

  it('an empty copy of the new server is not «the newest whole one»; an old base at the root does not beat a newer copy', () => {
    const { data, store } = garage();
    const good = path.join(tmp(), 'c.db');
    store.snapshot(good);
    const dir = tmp();
    const once = openStore(dir);
    once.backup();
    once.close();
    fs.writeFileSync(path.join(dir, 'garage.db'), fs.readFileSync(good).subarray(0, 9000));
    assert.throws(() => openStore(dir), /no copy of it is whole/);
    fs.copyFileSync(good, path.join(dir, DIRS.backups, 'garage-2026-12-01.db'));
    const back = openStore(dir);
    assert.ok(back.record('orders', 'o1'));
    back.close();
    fs.copyFileSync(good, path.join(data, 'garage.db'));
    store.push(null, [doc('later', {})], { server: true });
    store.backup();
    store.close();
    for (const x of ['', '-wal', '-shm']) fs.rmSync(path.join(data, DIRS.service, `garage.db${x}`), { force: true });
    const again = openStore(data);
    assert.ok(again.record('orders', 'later'));
    again.close();
  });

  it('a poorer base on the same stick: the fuller one and the day’s copy stay beside', async () => {
    const { data, store } = garage();
    for (let i = 0; i < 20; i++) store.push(null, [doc(`f${i}`, {})], { server: true });
    store.backup();
    const stick = path.join(tmp(), 'MyGarage копия');
    fs.mkdirSync(stick);
    await createMirror({ store, dataDir: data, log: () => {}, oneDrive: '', places: [stick] }).run();
    const full = checkBase(path.join(stick, 'garage.db')).records;
    store.close();
    const fresh = tmp();
    const poor = openStore(fresh);
    poor.backup();
    const soon = new Date(Date.now() + 60_000);
    for (const f of fs.readdirSync(path.join(fresh, DIRS.backups))) if (/\.db$/.test(f)) fs.utimesSync(path.join(fresh, DIRS.backups, f), soon, soon);
    for (let i = 0; i < 15; i++) poor.push(null, [doc(`f${i}`, {})], { server: true });
    const m = createMirror({ store: poor, dataDir: fresh, log: () => {}, oneDrive: '', places: [stick] });
    await m.run();
    poor.push(null, [doc('n', {})], { server: true });
    await m.run();
    assert.equal(m.status().targets[0].error, '');
    const kept = (d) => fs.readdirSync(d).filter((f) => /прежний/.test(f)).map((f) => checkBase(path.join(d, f)).records);
    assert.deepEqual(kept(stick), [full]);
    assert.deepEqual(kept(path.join(stick, DIRS.backups)), [full]);
    poor.close();
  });

  it('a PDF and a photo open from an older copy without «Служебное»', () => {
    const { data, store } = garage();
    fs.rmSync(path.join(data, DIRS.files), { recursive: true });
    fs.rmSync(path.join(data, DIRS.previews), { recursive: true });
    assert.equal(text(store.file('pdf1', 'blob')), '%PDF-1.4 made up');
    assert.equal(text(store.file('ph1', 'thumb')), 'PHOTO');
    assert.equal(store.photosWithoutCard().length, 0);
    assert.equal(store.file('ph1', 'card'), undefined);
    assert.equal(store.photosWithoutCard().length, 1, 'its card is made again');
    store.close();
  });

  it('a copy cut off in the middle is no copy: made again, and never over the good one of the second place', async () => {
    const { data, store } = garage();
    const stick = path.join(tmp(), 'MyGarage копия');
    fs.mkdirSync(stick);
    const hours = path.join(data, DIRS.backups, 'Каждый час');
    fs.mkdirSync(hours, { recursive: true });
    const day = path.join(data, DIRS.backups, `garage-${new Date().toLocaleDateString('sv')}.db`);
    put(day, '');
    put(`${day}.part`, 'half');
    assert.equal(store.backup(), true);
    assert.ok(checkBase(day).ok);
    assert.ok(!fs.existsSync(`${day}.part`));
    assert.equal(store.backup(), false);
    // the last hour's one was cut off by a server of before
    put(path.join(hours, 'garage-2026-12-01-10.db'), 'half of a base');
    store.metaSet('mirror.hourRev', String(store.lastRev()));
    const m = createMirror({ store, dataDir: data, log: () => {}, oneDrive: '', places: [stick] });
    await m.run();
    assert.equal(m.status().targets[0].error, '');
    assert.ok(checkBase(path.join(stick, 'garage.db')).ok);
    assert.ok(fs.existsSync(path.join(hours, 'garage-2026-12-01-10.db.broken')));
    // changed since: the one before stays beside; not changed — nothing moves
    const first = fs.readFileSync(path.join(stick, 'garage.db'));
    store.push(null, [doc('o3', {})], { server: true });
    for (const f of fs.readdirSync(hours)) fs.rmSync(path.join(hours, f));
    await m.run();
    assert.deepEqual(fs.readFileSync(path.join(stick, 'garage-прежняя.db')), first);
    assert.equal(checkBase(path.join(stick, 'garage.db')).records, checkBase(path.join(stick, 'garage-прежняя.db')).records + 1);
    await m.run();
    assert.deepEqual(fs.readFileSync(path.join(stick, 'garage-прежняя.db')), first);
    store.close();
    // read by any program as a base
    const db = new DatabaseSync(path.join(stick, 'garage.db'), { readOnly: true });
    db.close();
  });

  it('an original changed here does not replace its copy: the former one is kept beside', async () => {
    const a = tmp();
    const b = tmp();
    put(path.join(a, 'p.jpg'), 'GOOD');
    await copyTree(a, b, { keepOld: true });
    put(path.join(a, 'p.jpg'), 'BAD, much longer');
    let aside = 0;
    assert.equal(await copyTree(a, b, { keepOld: true, onAside: () => aside++ }), 1);
    const old = `p (прежний ${new Date().toLocaleDateString('sv')}).jpg`;
    assert.equal(fs.readFileSync(path.join(b, old), 'utf8'), 'GOOD');
    assert.equal(fs.readFileSync(path.join(b, 'p.jpg'), 'utf8'), 'BAD, much longer');
    assert.equal(aside, 1);
    // twice in a day: the first one kept is the good one
    put(path.join(a, 'p.jpg'), 'WORSE');
    await copyTree(a, b, { keepOld: true });
    assert.equal(fs.readFileSync(path.join(b, old), 'utf8'), 'GOOD');
    // the same bytes with a newer time — not a change
    fs.utimesSync(path.join(a, 'p.jpg'), new Date(Date.now() + 60_000), new Date(Date.now() + 60_000));
    assert.equal(await copyTree(a, b, { keepOld: true }), 0);
  });
});
