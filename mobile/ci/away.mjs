import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/*
 * The app put away while it sends, stopped in the middle, left without a network: ci/away.mjs <udid> <app id> <its Documents> <port>. What
 * the app itself does — src/check/awayCheck.ts; the server and the road to it — ci/server.mjs.
 */
const [udid, id, docs, p] = process.argv.slice(2);
const port = Number(p);
const sim = (...a) => execFileSync('xcrun', ['simctl', ...a], { stdio: ['ignore', 'pipe', 'inherit'] });
const file = (n) => join(docs, n);
const read = (n) => JSON.parse(readFileSync(file(n), 'utf8'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ask = async (what, body = {}) => {
  const r = await fetch(`http://127.0.0.1:${port + 2}/${what}`, { method: 'POST', body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${what}: ${await r.text()}`);
  return r.json();
};
/** Seconds until it is so; `null` — it is not. */
async function until(ok, s) {
  const t = Date.now();
  while (!(await ok())) {
    if (Date.now() - t > s * 1000) return null;
    await wait(500);
  }
  return Math.round((Date.now() - t) / 1000);
}
const order = read('server.json').about.left.one;
const out = { ok: true };
const must = (what, yes) => yes || ((out.ok = false), (out.failed ??= []).push(what));

function open(step) {
  try {
    sim('terminate', udid, id);
  } catch {
    // not running
  }
  for (const n of ['away.json', 'awake.json', 'error.json']) rmSync(file(n), { force: true });
  writeFileSync(file('away.txt'), JSON.stringify({ step, port, order }));
  sim('launch', udid, id);
}
async function made(step, first = true) {
  if (first) open(step === 'at rest' ? 'offline' : step);
  if ((await until(() => existsSync(file('away.json')) && read('away.json').step === step, 120)) === null) throw new Error(`${step}: the app made nothing ${existsSync(file('awake.json')) ? readFileSync(file('awake.json'), 'utf8') : ''}`);
  return read('away.json');
}
/** Another app over it. */
const away = () => sim('launch', udid, 'com.apple.Preferences');
const file1 = (f) => async () => (await ask('file', { id: f.id, variant: 'blob' })).sha === f.sha;
const record = (f) => async () => (await ask('get', { t: 'media', k: f.id })).row?.sha256 === f.sha;
const km = (n) => async () => (await ask('get', { t: 'orders', k: order })).row.mileageKm === n;

try {
  await ask('start').catch(() => undefined);
  // 40 MB at 0.8 MB/s: longer than any time iOS gives an app put away.
  await ask('road', { every: 0, pace: 800_000 });
  let m = await made('video');
  away();
  const t = Date.now();
  const since = () => Math.round((Date.now() - t) / 1000);
  const v = (out.video = {});
  await until(km(m.km), 60).then((s) => must('the record', s !== null) && (v.recordS = since()));
  await until(file1(m.photo), 60).then((s) => must('the photo', s !== null) && (v.photoS = since()));
  await until(file1(m.video), 180).then((s) => must('the video', s !== null) && (v.videoS = since()));
  await until(record(m.video), 60).then((s) => must('the video’s record', s !== null) && (v.videoRecordS = since()));
  v.up = (await ask('road')).up;
  v.size = m.video.size + m.photo.size;
  must('sent once', v.up < v.size * 1.1);
  v.awake = read('awake.json');
  must('put away all the time', v.awake.hidden);
  v.elsewhere = { status: m.elsewhere, ...(await ask('relay')) };

  await ask('road', { every: 0, pace: 2_000_000 });
  m = await made('killed');
  const k = (out.killed = {});
  await until(async () => (await ask('road')).up > 15_000_000, 60);
  away();
  sim('terminate', udid, id);
  await ask('drop');
  k.upWhenKilled = (await ask('road')).up;
  must('killed in the middle', k.upWhenKilled < m.video.size);
  await wait(8000);
  k.upWithoutTheApp = (await ask('road')).up;
  k.thereWithoutTheApp = await file1(m.video)();
  open('after');
  await until(record(m.video), 120).then((s) => must('the video after the start', s !== null) && (k.afterStartS = s));
  must('byte for byte', await file1(m.video)());
  k.up = (await ask('road')).up;
  k.size = m.video.size;
  must('not from the beginning', k.up < k.size * 1.25);

  // Taken without a network, put away; the network is back later. When iOS sends it is iOS's own business: told, not demanded.
  await ask('road', { every: 0 });
  await made('at rest');
  await ask('stop');
  m = await made('offline', false);
  away();
  await wait(45_000);
  const awake = read('awake.json');
  await ask('start');
  const o = (out.offline = { stoppedByIos: awake.s < 44, photoS: await until(file1(m.photo), 120) });
  o.givenToIos = read('awake.json').given;
  sim('launch', udid, id);
  await until(record(m.photo), 60).then((s) => must('the photo, the app opened', s !== null) && (o.afterOpenedS = s));
  must('the record, the app opened', (await until(km(m.km), 30)) !== null);
  must('byte for byte', await file1(m.photo)());
  o.awake = read('awake.json');
} catch (e) {
  must(String(e?.message ?? e), false);
}
out.last = existsSync(file('awake.json')) && read('awake.json');
console.log(JSON.stringify(out, null, 1));
writeFileSync(file('away-result.json'), JSON.stringify(out, null, 1));
process.exit(out.ok ? 0 : 1);
