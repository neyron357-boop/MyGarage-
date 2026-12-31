import { db } from '../../../app/src/db/db';
import { STAMP } from '../../../app/src/db/syncHooks';
import { addMedia, mediaBlob, mediaSrc } from '../../../app/src/services/media';
import { base64, type AppBlob } from '../platform/blob';
import { changeServerAddress, findServer, finishPairing, forgetSync, listenForTests } from '../../../app/src/services/sync/engine';
import { syncConfig, syncState } from '../../../app/src/services/sync/config';
import { connect } from '../server';
import { makeHistory, wholeJob } from './history';
import { asked, refused } from './onlyLocal';

/*
 * The app and the garage's server: another device, a server that goes away and comes back, a wrong code, the same app connected again. The
 * server and the other device are ci/server.mjs on this computer; `startServer` runs, as in the app: nothing here asks for a sync.
 */
type Order = 'start' | 'stop' | 'drop' | 'code' | 'pair' | 'send' | 'edit' | 'get' | 'counts' | 'file' | 'photo' | 'road' | 'move' | 'forge' | 'relay';
/** What a computer has not: a real picture, and eyes for it (`shows` — a picture's address as the screen loads it, its size). */
export interface Eyes {
  photo(): Promise<Blob>;
  sha(b: Blob): Promise<string>;
  shows?(url: string): Promise<[number, number]>;
  size?(b: Blob): Promise<[number, number]>;
}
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

export async function serverCheck(port: number, jobs: number, save: (r: object) => void, eyes: Eyes) {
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
  // (every garage has its settings: a paired app without them takes its database for lost and begins anew — services/sync/lost.ts)
  rows.set('settings', await db.settings.toArray());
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
  const row = async (id: string) => (await db.mediaBlobs.get(id))!;
  const sent = (id: string, ms = 60_000) => until('its file sent', async () => (await row(id)).up === 1, ms);
  const theirs = async (id: string, variant: string) => (await garage('file', { id, variant })).sha;
  let photo = '';
  const take = async (more: object = {}) => addMedia({ ownerType: 'order', ownerId: one, slot: 'front', file: await eyes.photo(), ...more });
  await test('фото отсюда — на другом устройстве, байт в байт; здесь место свободно, открывается с сервера', async () => {
    const t = performance.now();
    const m = await take();
    photo = m.id;
    const was = await row(m.id);
    if (!was.blob || was.blob.size < 48 * 1024) throw new Error(`too small to leave the phone: ${was.blob?.size}`);
    await sent(m.id);
    ms['фото ушло'] = Math.round(performance.now() - t);
    const now = await row(m.id);
    same([!!now.blob, !!now.card], [false, true]);
    same([await theirs(m.id, 'blob'), await theirs(m.id, 'card')], [m.sha256, await eyes.sha(now.card!)]);
    if (now.thumb) same(await theirs(m.id, 'thumb'), await eyes.sha(now.thumb));
    await until('its record', async () => (await garage('get', { t: 'media', k: m.id })).row?.sha256 === m.sha256);
    same(await eyes.sha((await mediaBlob(m.id))!), m.sha256, 'from the server');
    const src = (await mediaSrc(m.id))!;
    same([src.startsWith('http://localhost'), src.includes(syncConfig()!.token)], [true, false], 'its address');
    if (eyes.size) about.photo = { bytes: was.blob.size, photo: await eyes.size(was.blob), card: await eyes.size(now.card!), thumb: await eyes.size(now.thumb!), shown: await eyes.shows!(src) };
  });
  await test('без связи фото остаётся здесь, пока не дошло', async () => {
    await garage('stop');
    const m = await take();
    await until('tried', async () => (syncState().pending ?? 0) > 0);
    await new Promise((r) => setTimeout(r, 5000));
    const still = await row(m.id);
    same([still.up, await eyes.sha(still.blob!), await eyes.sha((await mediaBlob(m.id))!)], [0, m.sha256, m.sha256]);
    await garage('start');
    await sent(m.id);
    same([!!(await row(m.id)).blob, await theirs(m.id, 'blob')], [false, m.sha256]);
  });
  await test('чужое фото: превью и карточка приходят сами, оригинал — когда открыт', async () => {
    const [blob, card, thumb] = [await eyes.photo(), await eyes.photo(), await eyes.photo()];
    const text = async (b: Blob) => base64((b as unknown as AppBlob).bytesNow());
    const { id } = await garage('photo', { orderId: two, files: { blob: await text(blob), card: await text(card), thumb: await text(thumb) } });
    ms['чужое фото здесь'] = await until('its preview and card', async () => (await db.mediaBlobs.get(id))?.thumb && (await row(id)).card, 20_000);
    const got = await row(id);
    same([await eyes.sha(got.thumb!), await eyes.sha(got.card!), !!got.blob], [await eyes.sha(thumb), await eyes.sha(card), false]);
    same([(await db.media.get(id))?.sha256, await eyes.sha((await mediaBlob(id))!)], [await eyes.sha(blob), await eyes.sha(blob)]);
  });
  await test('большой файл — частями через рвущуюся связь, байт в байт, не с начала', async () => {
    const size = 24 * 1024 * 1024 + 12345;
    const bytes = new Uint8Array(size);
    for (let i = 0; i < size; i += 4) bytes[i] = (i * 31) >> 7;
    await changeServerAddress(`http://localhost:${port + 4}`);
    await garage('road', { every: 3 * 1024 * 1024 });
    const t = performance.now();
    const m = await take({ kind: 'video', file: new Blob([bytes], { type: 'video/mp4' }), slot: 'note' });
    await sent(m.id, 240_000);
    ms['24 МБ через обрывы'] = Math.round(performance.now() - t);
    const way = await garage('road');
    await garage('road', { every: 0 });
    about.road = way;
    if (way.cuts < 3 || way.up > size * 2) throw new Error(`the road: ${JSON.stringify(way)}`);
    same([!!(await row(m.id)).blob, (await garage('file', { id: m.id, variant: 'blob' })).size, await theirs(m.id, 'blob')], [false, size, m.sha256]);
    same(await eyes.sha((await mediaBlob(m.id))!), m.sha256, 'from the server');
    await changeServerAddress(url);
  });
  await test('подделанный адрес не принят, новый найден сам', async () => {
    await garage('stop');
    await garage('forge');
    same([await findServer(true), syncConfig()!.url], [false, url]);
    const { strangers } = await garage('relay');
    // The one sealed with this device's own key is asked — and does not know the device; the others are never even asked.
    if (!strangers) throw new Error('the relay was not read');
    same(refused, [], 'asked');
    const { url: next } = await garage('move');
    ms['новый адрес найден'] = await until('the new address', () => syncConfig()!.url === next, 60_000);
    await until('«На связи»', () => syncState().live);
    await garage('edit', { t: 'orders', k: two, set: { mileageKm: 777 } });
    await until('its change', async () => (await mileage(two)) === 777, 15_000);
  });
  await test('ни одного обращения к чужому адресу', async () => same(refused, []));
  about.left = { one, counts: await here(), photo, cursor: syncState().cursor };
  said(true);
}

/** The next start: what the other device changed while the app was closed (ci/simulator.sh), and everything still here. */
export async function afterServer(left: { one: string; counts: object; photo?: string }, sha: Eyes['sha']) {
  await until('changed while closed', async () => (await mileage(left.one)) === 555, 30_000);
  await until('all of it', async () => JSON.stringify(await here()) === JSON.stringify(left.counts), 15_000);
  // A photo that left the phone before the restart: opened from the server, at its new address.
  const m = (await db.media.get(left.photo!))!;
  same([!!(await db.mediaBlobs.get(m.id))?.blob, await sha((await mediaBlob(m.id))!)], [false, m.sha256]);
}
