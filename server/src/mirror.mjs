import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { checkBase, copyFile, dropParts, FORMER } from './baseFile.mjs';
import { DIRS } from './store.mjs';

/*
 * The garage's copies (v1.06, the owner, 428 supplier invoices scanned in a day, «ещё 1000–2000»: «сделай так, чтобы данные
 * хранились надёжно, потому что эти данные нельзя потерять… пока не буду покупать платные серверы, пускай остаётся в этом
 * компьютере, но сделай понадёжнее, чтобы случайно не терялись»). The computer has one disk: the daily copy of the base (store
 * `backup`, 30 kept) lies on it, and the photos have none. Now:
 *  - every hour a copy of the base (`Резервные копии/Каждый час`, the last 48): a day's work is never more than an hour away;
 *  - a second copy of everything that matters — the base (its newest copy, as `garage.db`), its daily copies of the last week,
 *    the photos and videos, the documents — in each place it can go: a disk or a USB stick with a folder «MyGarage копия» at its
 *    root (found by itself, every hour), and the owner's OneDrive (only when turned on on this computer's page: it is a copy in
 *    Microsoft's cloud). New and changed files only; nothing is ever deleted there.
 *  - of «Служебное» only the PDFs' own files and the previews; never the WhatsApp session, the AI key, the tunnel: they are this
 *    computer's, not the garage's data.
 * v1.143.5 (the audit Б-11): the copy put back as its note says gives the whole garage — the server takes the base at the root
 * (baseFile.mjs `takeReturned`), the PDFs open, the pictures have their small ones. A base goes there only read through, the one before
 * it stays beside («garage-прежняя.db»); a photo or a document that changed here does not replace its copy: the former one is kept beside
 * it with the day (a virus or a bad script changes the originals — the good ones stay). A base much smaller than the copy's own (a new, empty server
 * with the stick already in) never goes over it: said as an error on the server's page.
 */

export const MIRROR_DIR = 'MyGarage копия';
const HOURS_KEPT = 48;
const DAYS_COPIED = 7;
const pad = (n) => String(n).padStart(2, '0');

/** The local hour as a file's name: «2026-11-28-22» (this computer's clock — Dubai). */
export function hourStamp(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}`;
}

/** A file's own mark (read in parts: a video is not held in memory). */
export function shaOf(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file)
      .on('data', (d) => h.update(d))
      .on('error', reject)
      .on('end', () => resolve(h.digest('hex')));
  });
}

/** A file of the copy that is about to be replaced, kept beside with the day; one kept that day already — the older is the good one. */
async function setAside(file) {
  const { dir, name, ext } = path.parse(file);
  const aside = path.join(dir, `${name} (прежний ${new Date().toLocaleDateString('sv')})${ext}`);
  if (await fs.promises.stat(aside).catch(() => undefined)) return false;
  await fs.promises.rename(file, aside);
  return true;
}

/**
 * Copies a folder's files into another: new ones and those changed (size or newer time); returns how many were copied. `keepOld` —
 * originals: what they replace is kept beside, the same bytes under a newer time are not a change.
 */
export async function copyTree(from, to, { only, keepOld = false, onAside, onFail } = {}) {
  let copied = 0;
  let seen = 0;
  const walk = async (src, dst) => {
    let list;
    try {
      list = await fs.promises.readdir(src, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of list) {
      const a = path.join(src, e.name);
      const b = path.join(dst, e.name);
      if (e.isDirectory()) {
        await walk(a, b);
        continue;
      }
      if (!e.isFile() || (only && !only(e.name))) continue;
      // Not all at once: the server answers the phones meanwhile.
      if (++seen % 50 === 0) await new Promise((r) => setImmediate(r));
      try {
        const [sa, sb] = await Promise.all([fs.promises.stat(a), fs.promises.stat(b).catch(() => undefined)]);
        if (sb && sb.size === sa.size && sb.mtimeMs >= sa.mtimeMs - 2000) continue;
        if (sb && keepOld && sb.size === sa.size && (await shaOf(a)) === (await shaOf(b))) {
          await fs.promises.utimes(b, sa.atime, sa.mtime).catch(() => undefined);
          continue;
        }
        await fs.promises.mkdir(dst, { recursive: true });
        // Written whole or not at all: a copy cut off (the stick pulled out) is not left as the file.
        const tmp = `${b}.part`;
        await copyFile(a, tmp);
        if (sb && keepOld && (await setAside(b))) onAside?.();
        await fs.promises.rename(tmp, b);
        await fs.promises.utimes(b, sa.atime, sa.mtime).catch(() => undefined);
        copied++;
      } catch (e) {
        // One file that is not read does not keep the rest from the copy; a full or pulled-out disk ends it.
        if (!onFail || !fs.existsSync(to) || ['ENOSPC', 'EROFS', 'EIO', 'ENODEV', 'ENXIO'].includes(e?.code)) throw e;
        onFail(a, e);
      }
    }
  };
  await walk(from, to);
  return copied;
}

export function createMirror({ store, dataDir, log, oneDrive = process.env.OneDrive, drives = 'DEFGHIJKLMNOPQRSTUVWXYZ', places }) {
  let running = false;
  /** The hour's copies read through since the server started. */
  const whole = new Set();
  const state = { hourlyAt: '', hourly: '', targets: [] };

  /** A day's copy read through once (each hour all seven of them would hold the server up). */
  const read = new Map();
  function isWhole(file) {
    const { size, mtimeMs } = fs.statSync(file);
    const mark = `${size} ${mtimeMs}`;
    if (read.get(file)?.mark !== mark) read.set(file, { mark, ok: checkBase(file).ok });
    return read.get(file).ok;
  }

  /** The base copied this hour (once); the oldest beyond 48 go. */
  function hourly() {
    const dir = path.join(dataDir, DIRS.backups, 'Каждый час');
    fs.mkdirSync(dir, { recursive: true });
    dropParts(dir);
    const list = () =>
      fs
        .readdirSync(dir)
        .filter((f) => /^garage-\d{4}-\d{2}-\d{2}-\d{2}\.db$/.test(f))
        .sort();
    // Only when the base changed since the last copy (the owner: «не заполнится ли память ПК?»): a quiet night or a day off
    // takes no room, and the 48 kept reach further back.
    const rev = store.lastRev?.();
    let last = list().at(-1);
    // (a copy of before v1.143.5 may have been cut off in the middle: it is not a copy)
    if (last && !whole.has(last) && store.checkBase) {
      if (store.checkBase(path.join(dir, last)).ok) whole.add(last);
      else {
        log(`copies: ${last} is not whole — made again`);
        fs.renameSync(path.join(dir, last), path.join(dir, `${last}.broken`));
        last = undefined;
      }
    }
    if (last && rev !== undefined && String(rev) === store.metaGet('mirror.hourRev')) {
      state.hourly = path.join(dir, last);
      state.hourlyAt = fs.statSync(state.hourly).mtime.toISOString();
      return state.hourly;
    }
    const target = path.join(dir, `garage-${hourStamp()}.db`);
    // (the base changed since this hour's copy — it was made before a restart: made again)
    store.snapshot(target);
    whole.add(path.basename(target));
    if (rev !== undefined) store.metaSet('mirror.hourRev', String(rev));
    const old = list();
    for (const f of old.slice(0, Math.max(0, old.length - HOURS_KEPT))) fs.rmSync(path.join(dir, f), { force: true });
    state.hourly = target;
    state.hourlyAt = new Date().toISOString();
    return target;
  }

  /** Where a second copy goes: a disk with «MyGarage копия» at its root; the OneDrive, when turned on. */
  function targets() {
    const out = [];
    if (oneDrive && fs.existsSync(oneDrive) && store.metaGet('mirror.onedrive') === 'on') out.push({ kind: 'onedrive', dir: path.join(oneDrive, MIRROR_DIR) });
    // (tests: the places given)
    if (places) for (const dir of places) if (fs.existsSync(dir)) out.push({ kind: 'drive', dir });
    if (!places && process.platform === 'win32')
      for (const letter of drives) {
        const dir = `${letter}:\\${MIRROR_DIR}`;
        try {
          if (fs.statSync(dir).isDirectory()) out.push({ kind: 'drive', dir });
        } catch {
          // no such disk, or no folder on it
        }
      }
    return out;
  }

  async function copyTo(t, snap) {
    const was = state.targets.find((x) => x.dir === t.dir);
    const res = { kind: t.kind, dir: t.dir, at: new Date().toISOString(), copied: 0, aside: 0, error: '', okAt: was?.okAt ?? '' };
    const failed = [];
    const onFail = (f, e) => failed.push(`${path.basename(f)} (${e?.code || e?.message})`);
    const originals = { keepOld: true, onAside: () => res.aside++, onFail };
    try {
      fs.mkdirSync(t.dir, { recursive: true });
      // The base: its newest copy, as a whole file, the same byte for byte; the one before it stays beside.
      const base = path.join(t.dir, 'garage.db');
      const part = `${base}.part`;
      const mark = await shaOf(snap);
      if ((await shaOf(base).catch(() => '')) !== mark) {
        // Records are never taken out of a base (a deletion is a mark): far fewer here — another, new server, not a newer copy.
        const theirs = checkBase(base);
        const most = Math.max(theirs.records, checkBase(path.join(t.dir, FORMER), { quick: true }).records);
        const mine = checkBase(snap, { quick: true });
        if (mine.records < most / 2) throw new Error(`в этой копии записей больше, чем на сервере (${most} и ${mine.records}) — она не заменена. Чтобы вернуть её: ПРОЧТИ.txt в папке копии`);
        await copyFile(snap, part);
        if ((await shaOf(part)) !== mark) throw new Error('the base did not arrive whole');
        // (one damaged on the disk does not take the place of the good former one)
        // (fewer records than it had — another server's or an older base: the fuller one is kept beside for good, with its day)
        if (theirs.ok && !(mine.records < theirs.records && (await setAside(base)))) await fs.promises.rename(base, path.join(t.dir, FORMER));
        await fs.promises.rename(part, base);
      }
      res.copied++;
      // Its daily copies of the last week.
      const days = new Set(
        fs
          .readdirSync(path.join(dataDir, DIRS.backups))
          .filter((f) => /^garage-\d{4}-\d{2}-\d{2}\.db$/.test(f))
          .sort()
          .slice(-DAYS_COPIED),
      );
      res.copied += await copyTree(path.join(dataDir, DIRS.backups), path.join(t.dir, DIRS.backups), { only: (n) => days.has(n) && isWhole(path.join(dataDir, DIRS.backups, n)), ...originals });
      res.copied += await copyTree(path.join(dataDir, DIRS.media), path.join(t.dir, DIRS.media), originals);
      res.copied += await copyTree(path.join(dataDir, DIRS.docs), path.join(t.dir, DIRS.docs), originals);
      // The PDFs the app opens and the pictures' small ones — these two folders of «Служебное» only.
      res.copied += await copyTree(path.join(dataDir, DIRS.files), path.join(t.dir, DIRS.files), originals);
      res.copied += await copyTree(path.join(dataDir, DIRS.previews), path.join(t.dir, DIRS.previews), { onFail });
      if (res.aside) log(`copy to ${t.dir}: ${res.aside} originals changed here — the former ones are kept beside them`);
      fs.writeFileSync(path.join(t.dir, 'ПРОЧТИ.txt'), [
          'Копия данных MyGarage (обновляется сама каждый час, пока работает сервер).',
          '',
          'garage.db — база (самая свежая копия), garage-прежняя.db — та, что была до неё; Резервные копии — копии базы за последние дни;',
          'Фото и видео, Документы, Служебное — как в C:\\MyGarage.',
          '«(прежний ГГГГ-ММ-ДД)» в имени — файл, который потом изменился на сервере: прежний сохранён.',
          '',
          'Чтобы вернуть на новый компьютер:',
          '1. Остановить сервер MyGarage, если он запущен, и только потом подключать этот диск.',
          '2. Скопировать всё из этой папки в пустую папку C:\\MyGarage.',
          '3. Запустить сервер: базу garage.db он возьмёт сам. Устройства останутся подключёнными.',
          '4. WhatsApp привязать заново, ключ ИИ ввести на странице сервера — их здесь нет.',
          '',
        ].join('\r\n'), 'utf8');
      if (failed.length) throw new Error(`не скопировано файлов: ${failed.length}, первый — ${failed[0]}`);
      res.okAt = res.at;
    } catch (e) {
      res.error = String((/^[A-Z_]+$/.test(e?.code ?? '') && e.code) || e?.message || e);
      log(`copy to ${t.dir} failed: ${res.error}`);
    }
    return res;
  }

  /** The hour's copy, then the second copies. One at a time. */
  async function run() {
    if (running) return;
    running = true;
    try {
      const snap = hourly();
      const list = targets();
      const next = [];
      for (const t of list) next.push(await copyTo(t, snap));
      state.targets = next;
      const copied = next.reduce((a, x) => a + x.copied, 0);
      if (copied > 1) log(`copies: ${next.map((x) => `${x.kind} ${x.copied}${x.error ? ' (failed)' : ''}`).join(', ')}`);
    } catch (e) {
      log(`copies failed: ${e?.message || e}`);
    } finally {
      running = false;
    }
  }

  return {
    run,
    status: () => ({ hourlyAt: state.hourlyAt, hours: HOURS_KEPT, oneDrive: !!oneDrive && fs.existsSync(oneDrive), oneDriveOn: store.metaGet('mirror.onedrive') === 'on', folder: MIRROR_DIR, running, targets: state.targets }),
    setOneDrive(on) {
      store.metaSet('mirror.onedrive', on ? 'on' : 'off');
      if (on) setTimeout(() => void run(), 500);
    },
  };
}
