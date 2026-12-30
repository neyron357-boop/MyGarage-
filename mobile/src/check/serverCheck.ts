import { db } from '../../../app/src/db/db';
import { STAMP } from '../../../app/src/db/syncHooks';
import { addMedia } from '../../../app/src/services/media';
import { changeServerAddress, finishPairing, forgetSync, listenForTests } from '../../../app/src/services/sync/engine';
import { syncConfig, syncState } from '../../../app/src/services/sync/config';
import { connect } from '../server';
import { makeHistory, wholeJob } from './history';
import { asked, refused } from './onlyLocal';

/*
 * The app and the garage's server: another device, a server that goes away and comes back, a wrong code, the same app connected again. The
 * server and the other device are ci/server.mjs on this computer; `startServer` runs, as in the app: nothing here asks for a sync.
 */
type Order = 'start' | 'stop' | 'code' | 'pair' | 'send' | 'edit' | 'get' | 'counts' | 'file';
export const garageAt = (port: number) => async (what: Order, body: unknown = {}) => {
  const r = await fetch(`http://localhost:${port + 2}/${what}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const out = await r.json();
  if (!r.ok) throw new Error(`${what}: ${out.error}`);
  return out;
};

export async function until(what: string, ok: () => unknown, ms = 60_000): Promise<number> {
  const t = performance.now();
  while (!(await ok())) {
    if (performance.now() - t > ms) throw new Error(`${what}: not in ${ms / 1000} s (${JSON.stringify({ ...syncState(), numbers: undefined, tables: undefined })})`);
    await new Promise((r) => setTimeout(r, 20));
  }
  return Math.round(performance.now() - t);
}
const same = (a: unknown, b: unknown, what = '') => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what} ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
};

/** Tables counted on both sides. */
const LOOK = ['orders', 'customers', 'vehicles', 'items', 'events', 'invoices', 'payments'];
const here = async () => Object.fromEntries(await Promise.all(LOOK.map(async (t) => [t, await db.table(t).count()])));
const mileage = async (id: string) => (await db.orders.get(id))?.mileageKm;

export async function serverCheck(port: number, jobs: number, save: (r: object) => void) {
  const garage = garageAt(port);
  const url = `http://localhost:${port}`;
  const there = async () => {
    const all = await garage('counts');
    return Object.fromEntries(LOOK.map((t) => [t, all[t] ?? 0]));
  };
  const code = async () => (await garage('code')).code as string;
  const passed: string[] = [];
  const failed: string[] = [];
  const ms: Record<string, number> = {};
  const about: Record<string, unknown> = {};
  const said = (done: boolean) => save({ done, ok: done && !failed.length, passed: passed.length, failed, ms, about, names: passed });
  const test = async (name: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      passed.push(name);
    } catch (e: any) {
      failed.push(`${name}: ${e?.name} ${e?.message}`);
    }
    said(false);
  };

  // What the garage has: jobs made here by the app's own services, sent by the other device as its own.
  const { rows, orders } = await makeHistory(jobs + 1);
  await garage('pair');
  let records = 0;
  for (const [t, list] of rows)
    for (let i = 0; i < list.length; i += 1000) {
      const changes = (list.slice(i, i + 1000) as Record<string, unknown>[]).map(({ [STAMP]: _, ...d }, n) => ({ t, k: d.id, d: t === 'orders' ? { ...d, number: 5000 + i + n } : d }));
      records += changes.length;
      await garage('send', { changes });
    }
  about.records = records;
  const mine = await here();

  await test('неверный код отклонён, ничего не изменилось', async () => {
    const right = await code();
    const wrong = right === '000000' ? '000001' : '000000';
    const e = await connect(url, wrong).then(() => null, (x) => x);
    same([e?.status, syncConfig(), await here()], [403, null, mine]);
  });
  await test('первое подключение: спрошено, взято всё с сервера', async () => {
    const p = await connect(`${url}/#pair=${await code()}`, '');
    if (!p) throw new Error('not asked: both sides have jobs');
    same([syncConfig(), await here()], [null, mine], 'before the answer');
    const t = performance.now();
    void finishPairing(p, 'take');
    await until('the first sync', () => syncState().lastAt && !syncState().busy, 240_000);
    ms['первая синхронизация'] = Math.round(performance.now() - t);
    same(await here(), await there());
    same(await db.orders.count(), jobs);
    await until('«На связи»', () => syncState().live);
  });
  const [one, two] = orders;
  await test('запись с другого устройства приходит сама', async () => {
    await garage('edit', { t: 'orders', k: one, set: { mileageKm: 111 } });
    ms['с другого устройства сюда'] = await until('its change', async () => (await mileage(one)) === 111, 15_000);
  });
  await test('запись отсюда приходит на другое устройство сама', async () => {
    await db.orders.update(two, { mileageKm: 222 });
    ms['отсюда на другое'] = await until('the change', async () => (await garage('get', { t: 'orders', k: two })).row.mileageKm === 222, 15_000);
  });
  await test('без связи: заказ, правка и удаление ждут и уходят сами', async () => {
    const [note] = await db.items.where('orderId').equals(orders[2]).toArray();
    await garage('stop');
    const id = await wholeJob(8001);
    await db.orders.update(one, { mileageKm: 333 });
    await db.items.delete(note.id);
    await until('what waits is counted', () => (syncState().pending ?? 0) > 5);
    about.waited = syncState().pending;
    same(syncState().lastError, undefined, 'no message of a lost connection');
    await garage('start');
    ms['после появления связи'] = await until('sent', async () => (await garage('get', { t: 'orders', k: id })).row, 60_000);
    await until('all of it', async () => JSON.stringify(await here()) === JSON.stringify(await there()));
    same([(await garage('get', { t: 'orders', k: one })).row.mileageKm, (await garage('get', { t: 'items', k: note.id })).row], [333, null]);
  });
  await test('подключено снова: ничего не задвоилось', async () => {
    const was = await here();
    // Disconnected with no server to hear of it: for the server it is the same app coming back.
    await garage('stop');
    forgetSync();
    await garage('start');
    const only = await wholeJob(8002);
    same(await connect(url, await code()), undefined, 'the same app is not asked');
    await until('in step', () => syncState().lastAt && !syncState().busy && syncState().live, 120_000);
    same(await here(), await there());
    same((await here()).orders, was.orders + 1);
    same((await garage('get', { t: 'orders', k: only })).row?.id, only);
  });
  await test('через быстрый туннель: спрашивая, без потока', async () => {
    listenForTests(true);
    asked.clear();
    await changeServerAddress(url);
    await until('asking', () => asked.has('/api/sync/poll') && syncState().live);
    await garage('edit', { t: 'orders', k: two, set: { mileageKm: 444 } });
    ms['с другого устройства, спрашивая'] = await until('its change', async () => (await mileage(two)) === 444, 15_000);
  });
  await test('ни одного обращения к чужому адресу', async () => same(refused, []));
  about.left = { one, counts: await here() };
  // Portion 3б, looked at only: does a photo's file go as it is.
  try {
    const { demoPhoto } = await import('../platform/demoPhotos');
    const { id } = await addMedia({ ownerType: 'order', ownerId: one, slot: 'front', file: await demoPhoto('front', '') });
    await until('its files', async () => (await garage('file', { id, variant: 'blob' })).status === 200, 20_000);
    about.photo = 'sent';
  } catch (e: any) {
    about.photo = `${e?.name} ${e?.message}`.slice(0, 300);
  }
  said(true);
}

/** The next start: what the other device changed while the app was closed (ci/simulator.sh), and everything still here. */
export async function afterServer(left: { one: string; counts: object }) {
  await until('changed while closed', async () => (await mileage(left.one)) === 555, 30_000);
  same(await here(), left.counts);
}
