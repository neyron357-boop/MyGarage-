import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it } from 'node:test';
import { createApi, createPairing } from '../src/api.mjs';
import { createClientPages } from '../src/client.mjs';
import { loadConfig } from '../src/config.mjs';
import { createParts, kindOfBytes } from '../src/parts.mjs';
import { DIRS, openStore } from '../src/store.mjs';
import { createOutbox } from '../src/waOutbox.mjs';

/*
 * v1.133 — mechanic parts confirmation on the garage's server: through its real addresses, as the app and the mechanic's page ask them.
 * People, cars and numbers are made up.
 */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-parts-'));
const config = loadConfig({ DATA_DIR: dir, ALLOWED_ORIGINS: 'https://app.example' });
const store = openStore(dir, { keepBackups: 1 });
const pairing = createPairing();
const told = [];
let clock = 0;
const now = () => Date.now() + clock;
let aiOn = false;
const ai = {
  on: () => aiOn,
  partClarify: async ({ lines }) => ({ lines: lines.map((l) => ({ n: l.n, note: '', questions: /WIDGET/.test(l.name) ? [{ k: 'teeth', label: 'How many teeth?', kind: 'number', role: 'spec', need: true, options: [], min: 1, max: 90 }, { k: 'x', label: 'Fits 95% for 120 AED?', kind: 'text', role: 'spec', need: true, options: [] }] : [] })) }),
  partWords: async ({ words }) => ({ words: words.map((w) => `ты ${w}`) }),
  partVoice: async () => ({ text: 'main seal chahiye', lang: 'hi', english: 'I need a main seal', parts: [{ name: 'MAIN SEAL', qty: 1, note: '' }] }),
};
const pages = createClientPages({ store, ai });
const make = (s = store) => createParts({ store: s, ai, push: { news: async (_d, b) => told.push(b) }, events: { changed: () => {} }, clientPages: pages, now, lookMs: 1, aiMs: 1, tellMs: 5 });
let parts;
let base = '';
let server;
let token = '';

const FRONT = 'AB123-45C00';
const REAR = 'AB777-45C00';
let n = 0;
const op = () => `op-${String(++n).padStart(8, '0')}`;
const uid = (x) => `item-${String(x).padStart(12, '0')}`;

const item = (id, titleEn, more = {}) => ({ id, orderId: 'job-1', kind: 'part', titleEn, titleRu: '', qty: 1, unit: 'pcs', priceFils: 45_000, costFils: 30_000, approvalState: 'approved', procurementStatus: 'needed', ...more });
let device = '';
const write = (t, k, d) => store.push(device, [d ? { t, k, d } : { t, k, x: 1 }]);
const change = (id, more) => write('items', id, { ...store.record('items', id), ...more });

before(async () => {
  store.push(null, [
    { t: 'settings', k: 'main', d: { id: 'main', name: 'Test Garage' } },
    { t: 'employees', k: 'emp-ahmed', d: { id: 'emp-ahmed', name: 'Ahmed Test', role: 'mechanic', active: true, phone: '+971500000001', salaryFils: 500_000 } },
    { t: 'employees', k: 'emp-omar', d: { id: 'emp-omar', name: 'Omar Test', role: 'mechanic', active: true } },
    { t: 'employees', k: 'emp-boss', d: { id: 'emp-boss', name: 'Boss Test', role: 'manager', active: true } },
    { t: 'customers', k: 'cus-1', d: { id: 'cus-1', name: 'Secret Customer', phone: '+971509999999' } },
    { t: 'suppliers', k: 'sup-1', d: { id: 'sup-1', name: 'Secret Shop', phone: '+971508888888' } },
    { t: 'vehicles', k: 'car-1', d: { id: 'car-1', make: 'HYUNDAI', model: 'AZERA', year: 2014, vin: 'KMHXX00XXXX000001', plate: { emirate: 'dubai', code: 'A', number: '12345' } } },
    { t: 'vehicles', k: 'car-2', d: { id: 'car-2', make: 'TOYOTA', model: 'CAMRY', year: 2019 } },
    { t: 'orders', k: 'job-1', d: { id: 'job-1', number: 101, customerId: 'cus-1', vehicleId: 'car-1', complaint: 'Oil leak', mechanicIds: ['emp-ahmed'], createdAt: '2026-12-29T05:00:00.000Z' } },
    { t: 'orders', k: 'job-2', d: { id: 'job-2', number: 102, customerId: 'cus-1', vehicleId: 'car-2', mechanicIds: ['emp-omar'], createdAt: '2026-12-29T05:00:00.000Z' } },
    { t: 'items', k: uid(900), d: item(uid(900), 'OLD WATER PUMP', { procurementStatus: 'ordered' }) },
  ]);
  parts = make();
  parts.start();
  server = createServer(createApi({ store, config, pairing, log: () => {}, onSeen: () => {}, ai, clientPages: pages, mechanics: parts }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const { code } = pairing.issue();
  const r = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'X-Sync': '2', 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name: 'iPhone', install: 'install-parts-test' }) });
  token = (await r.json()).token;
  device = store.devices().find((d) => d.name === 'iPhone').id;
});
after(() => {
  parts.stop();
  server.close();
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const app = async (body, t = token) => {
  const r = await fetch(`${base}/api/parts`, { method: 'POST', headers: { 'X-Sync': '2', Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, ...(await r.json()) };
};
const page = async (body) => {
  const r = await fetch(`${base}/api/m`, { method: 'POST', headers: { Origin: 'https://anyone.example', 'Content-Type': 'text/plain' }, body: JSON.stringify(body) });
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  if (!/json/.test(r.headers.get('content-type'))) return { status: r.status, file: Buffer.from(await r.arrayBuffer()) };
  return { status: r.status, ...(await r.json()) };
};
/** A link for the mechanic, opened with his PIN: what his page asks with. */
const PINS = { 'emp-ahmed': '4826', 'emp-omar': '7391' };
async function visit(employee = 'emp-ahmed', order = 'job-1', more = {}) {
  const made = await app({ do: 'ask', op: op(), order, employee, ...more });
  assert.equal(made.status, 200, JSON.stringify(made));
  const k = made.link.key;
  const hi = await page({ k, do: 'view' });
  const inn = await page({ k, do: hi.need, pin: PINS[employee] });
  assert.equal(inn.status, 200, JSON.stringify(inn));
  const me = { k, s: inn.s };
  return { me, link: made.link, ask: (b) => page({ ...me, ...b }), do: (b) => page({ ...me, op: op(), ...b }) };
}
const seen = async (v, id) => (await v.ask({ do: 'view' })).job.parts.find((p) => p.id === id);
const JPG = (x = 1) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(600, x)]).toString('base64');
const stops = async (id) => (await app({ do: 'may', items: [id] })).items[id];
const state = (id) => parts.partOf(id);

describe('mechanic parts confirmation: the server (v1.133)', () => {
  it('what was on the jobs before — no record of a confirmation, and none is made up; its order is not held', async () => {
    assert.equal(state(uid(900)), undefined);
    assert.deepEqual(await stops(uid(900)), []);
    assert.ok(store.record('partChecks', 'setup').since);
    // Asked of it now — a part «from before» with no confirmation.
    const r = await app({ do: 'proof', op: op(), part: uid(900), media: ['photo-x1'], kind: 'old' });
    assert.equal(r.parts[0].status, 'ordered');
    assert.ok(state(uid(900)).legacy);
    assert.equal(state(uid(900)).confs.length, 0);
  });

  it('1, 2: MAIN SEAL — front or rear first; FRONT confirmed, the manager orders REAR — not let, and said', async () => {
    const id = uid(1);
    write('items', id, item(id, 'MAIN SEAL'));
    const v = await visit();
    let p = await seen(v, id);
    assert.equal(p.status, 'clarify');
    const q = p.questions.find((x) => x.options?.some((o) => o.label === 'FRONT'));
    assert.ok(q, JSON.stringify(p.questions));
    assert.equal((await v.do({ do: 'confirm', part: id, ver: p.ver, mark: p.mark })).code, 'clarify');
    assert.equal((await v.do({ do: 'answer', part: id, ver: p.ver, mark: p.mark, answers: { [q.k]: q.options.find((o) => o.label === 'FRONT').v } })).status, 200);
    p = await seen(v, id);
    assert.equal(p.name, 'FRONT MAIN SEAL');
    if (!p.conf) assert.equal((await v.do({ do: 'confirm', part: id, ver: p.ver, mark: p.mark })).status, 200);
    p = await seen(v, id);
    assert.equal(p.conf.by, 'Ahmed Test');
    assert.equal(p.first.text, 'MAIN SEAL');
    // His «yes» puts nothing into the manager's list by itself; the manager takes the words and a number.
    change(id, { titleEn: 'FRONT MAIN SEAL', partNumber: FRONT });
    // (the number is the manager's to check against the catalogue, not the mechanic's to confirm again)
    assert.deepEqual((await stops(id)).filter((x) => x === 'unconfirmed' || x === 'again'), []);
    assert.ok((await stops(id)).includes('oem'));
    const wrong = await app({ do: 'order', op: op(), part: id, pn: REAR, name: 'REAR MAIN SEAL', qty: 1 });
    assert.equal(wrong.status, 200);
    assert.ok(state(id).orders.length === 1);
    const { issuesOf } = await import('../src/gen/parts.mjs');
    assert.ok(issuesOf(state(id)).length, 'the difference is seen');
  });

  it('3, 4: another quantity — confirmed anew; another price or shop — not', async () => {
    const id = uid(3);
    write('items', id, item(id, 'AIR FILTER'));
    const v = await visit();
    let p = await seen(v, id);
    await v.do({ do: 'confirm', part: id, ver: p.ver, mark: p.mark });
    assert.deepEqual((await stops(id)).filter((x) => x !== 'oem' && x !== 'vin'), []);
    const ver = state(id).ver;
    change(id, { priceFils: 99_000, costFils: 70_000, supplierId: 'sup-1', etaDays: 3 });
    await app({ do: 'may', items: [id] });
    assert.equal(state(id).ver, ver);
    change(id, { qty: 2 });
    assert.ok((await stops(id)).some((x) => x === 'unconfirmed' || x === 'again'));
    assert.equal(state(id).ver, ver + 1);
    assert.equal(state(id).confs.length, 1, 'the old «yes» stays in the story');
    p = await seen(v, id);
    assert.equal(p.again, true);
    assert.equal(p.conf, undefined);
  });

  it('5, 15: another number came; the right box with another part in it — written down as it is', async () => {
    const id = uid(5);
    write('items', id, item(id, 'OIL FILTER', { partNumber: FRONT }));
    const v = await visit();
    const p = await seen(v, id);
    assert.equal(p.pn, undefined, 'a number nobody checked is not shown as a fact');
    await v.do({ do: 'confirm', part: id, ver: p.ver, mark: p.mark });
    await app({ do: 'oem', op: op(), part: id, pn: FRONT, ok: true, vin: true, source: 'Dealer' });
    assert.deepEqual(await stops(id), []);
    assert.equal((await seen(v, id)).pn, FRONT);
    await app({ do: 'order', op: op(), part: id, pn: FRONT, qty: 1 });
    const got = await app({ do: 'receive', op: op(), part: id, boxPn: FRONT, partPn: REAR, packed: 'other' });
    assert.equal(got.status, 200);
    const { issuesOf, causesOf } = await import('../src/gen/parts.mjs');
    assert.ok(issuesOf(state(id)).length);
    const bad = await v.do({ do: 'gotcheck', part: id, ver: state(id).ver, mark: (await seen(v, id)).mark, ok: false, code: 'box_differs', note: 'Another seal in the box' });
    assert.equal(bad.status, 200, JSON.stringify(bad));
    assert.equal((await seen(v, id)).status, 'wrong');
    assert.ok(causesOf(state(id)).some((c) => c.type === 'H' || c.cause === 'H'), JSON.stringify(causesOf(state(id))));
  });

  it('6, 7, 8: changed his mind after the order — the old stays; nothing is taken out; nobody says «yes» for him', async () => {
    const id = uid(6);
    write('items', id, item(id, 'WATER PUMP'));
    const v = await visit();
    let p = await seen(v, id);
    await v.do({ do: 'confirm', part: id, ver: p.ver, mark: p.mark });
    await app({ do: 'order', op: op(), part: id, qty: 1 });
    p = await seen(v, id);
    const r = await v.do({ do: 'correct', part: id, ver: p.ver, mark: p.mark, name: 'THERMOSTAT', note: 'Pump is fine' });
    assert.equal(r.status, 200, JSON.stringify(r));
    const s = state(id);
    assert.equal(s.confs[0].ver, 1);
    assert.equal(s.versions[0].spec.name, 'WATER PUMP');
    assert.ok(s.events.length >= 4);
    // The base itself refuses, whoever asks.
    const raw = new DatabaseSync(path.join(dir, DIRS.service, 'garage.db'));
    raw.exec('PRAGMA busy_timeout = 3000');
    assert.throws(() => raw.exec(`DELETE FROM part_events WHERE part = '${id}'`), /not deleted/);
    assert.throws(() => raw.exec(`UPDATE part_events SET at = '2020-01-01' WHERE part = '${id}'`), /not changed/);
    raw.close();
    for (const what of ['confirm', 'gotcheck', 'reject', 'delete', 'aiCheck']) assert.equal((await app({ do: what, op: op(), part: id, ver: s.ver, mark: p.mark, ok: true })).status >= 400, true, what);
    assert.equal(state(id).events.length, s.events.length);
    // A device writing the copy itself: given back what is here.
    store.push(device, [{ t: 'partChecks', k: id, d: { id, orderId: 'job-1', confs: [] } }, { t: 'partChecks', k: uid(906), d: { id: uid(906) } }]);
    assert.equal(store.record('partChecks', id).events.length, s.events.length);
    assert.equal(store.record('partChecks', uid(906)), undefined);
    assert.equal((await app({ do: 'verify' })).whole, true);
  });

  it('9: bought without his word — with a reason only, by name, never shown as confirmed', async () => {
    const id = uid(9);
    write('items', id, item(id, 'STARTER'));
    assert.ok((await stops(id)).length);
    assert.equal((await app({ do: 'override', op: op(), part: id, reason: '' })).code, 'reason');
    assert.equal((await app({ do: 'override', op: op(), part: id, reason: 'The customer waits at the gate' })).status, 200);
    assert.deepEqual(await stops(id), []);
    const o = state(id).events.find((e) => e.t === 'override');
    assert.equal(o.who.name, 'Boss Test');
    assert.equal(state(id).confs.length, 0);
    assert.notEqual(store.record('partChecks', id).events.at(-1).t, 'confirmed');
  });

  it('10: a link past its time, turned off, another’s — closed; another job is not opened by it', async () => {
    const v = await visit('emp-ahmed', 'job-1', { hours: 2 });
    assert.equal((await v.ask({ do: 'view' })).status, 200);
    clock = 3 * 3_600_000;
    const late = await v.ask({ do: 'view' });
    clock = 0;
    assert.equal(late.status, 410);
    assert.equal(late.code, 'link_expired');
    await app({ do: 'linkOff', op: op(), order: 'job-1', link: v.link.id });
    assert.equal((await v.ask({ do: 'view' })).code, 'link_off');
    assert.equal((await page({ k: 'AAAAaaaaBBBBbbbb', do: 'view' })).status, 404);
    const own = await visit();
    assert.equal((await own.ask({ do: 'view', job: 'job-2' })).status, 404);
    const other = await visit('emp-omar', 'job-2');
    assert.equal((await page({ k: other.me.k, s: own.me.s, do: 'view' })).need, 'pin', 'another’s visit is not his');
    write('items', uid(10), item(uid(10), 'RADIATOR', { orderId: 'job-2' }));
    assert.equal((await own.do({ do: 'confirm', part: uid(10), ver: 1, mark: 'x' })).status, 404);
  });

  it('11, 12: the old version — not confirmed; sent twice — done once', async () => {
    const id = uid(11);
    write('items', id, item(id, 'BATTERY'));
    const v = await visit();
    const old = await seen(v, id);
    change(id, { qty: 3 });
    const r = await v.do({ do: 'confirm', part: id, ver: old.ver, mark: old.mark });
    assert.equal(r.status, 409);
    assert.equal(r.code, 'stale');
    assert.equal(r.view.job.parts.find((p) => p.id === id).qty, 3);
    const p = await seen(v, id);
    const one = { do: 'confirm', op: op(), part: id, ver: p.ver, mark: p.mark };
    const a = await v.ask(one);
    const b = await v.ask(one);
    assert.equal(a.status, 200);
    assert.equal(b.status, 200);
    assert.equal(state(id).confs.length, 1);
    const add = { do: 'add', op: op(), job: 'job-1', part: 'mechanic-part-000001', name: 'DRAIN PLUG', qty: 1 };
    await v.ask(add);
    await v.ask(add);
    assert.equal(P().filter((x) => x === 'mechanic-part-000001').length, 1);
    assert.equal(state('mechanic-part-000001').events.filter((e) => e.t === 'requested').length, 1);
    const up = { do: 'upload', op: op(), data: JPG(), kind: 'old' };
    const u1 = await v.ask(up);
    const u2 = await v.ask(up);
    assert.equal(u1.media, u2.media);
  });
  const P = () => store.parts.partsOfJob('job-1');

  it('13: no AI — the questions of the tables and the hand still do it; with it — its questions, cleaned; never over a «yes»', async () => {
    const id = uid(13);
    write('items', id, item(id, 'BLUE WIDGET'));
    const v = await visit();
    let p = await seen(v, id);
    assert.equal(state(id).checkedBy, undefined);
    assert.equal((await app({ do: 'questions', op: op(), part: id, questions: [{ k: 'colour', label: 'Which connector?', kind: 'pick', options: ['ROUND', 'FLAT'] }] })).status, 200);
    p = await seen(v, id);
    assert.deepEqual(p.questions[0].options.map((o) => o.label), ['ROUND', 'FLAT']);
    aiOn = true;
    const id2 = uid(131);
    write('items', id2, item(id2, 'GREEN WIDGET'));
    parts.look();
    await new Promise((r) => setTimeout(r, 30));
    await parts.askAi();
    const s = state(id2);
    assert.deepEqual(s.questions.map((q) => q.label), ['How many teeth?'], 'a price and a percentage — thrown away');
    assert.equal(s.confs.length, 0);
    aiOn = false;
  });

  it('14: what the page is shown — no money, no shop, no customer, no other’s part, no secret', async () => {
    write('items', uid(14), item(uid(14), 'FUEL PUMP', { supplierId: 'sup-1', partNumber: 'ZX999-11111' }));
    write('items', uid(141), item(uid(141), 'NOT ASKED PART', { approvalState: 'cancelled' }));
    const v = await visit();
    const text = JSON.stringify(await v.ask({ do: 'view' }));
    for (const no of ['Secret', '9715', 'Fils', '45000', '30000', 'supplier', 'customer', 'ZX999', 'NOT ASKED', 'emp-omar', 'salary', v.me.s]) assert.ok(!text.includes(no), no);
    assert.ok(text.includes('FUEL PUMP'));
    const all = JSON.stringify(store.rowsOf('partChecks'));
    // (the PIN as a word of its own: four digits also turn up inside random ids)
    assert.ok(!all.includes(v.me.k) && !all.includes(v.me.s) && !/(?<![0-9a-f-])4826(?![0-9a-f-])/i.test(all), 'no key and no PIN goes to the devices');
  });

  it('a photo: his own, kept as it was; read only through his job; not put in another’s place; not a picture — refused', async () => {
    const id = uid(15);
    write('items', id, item(id, 'ALTERNATOR'));
    const v = await visit();
    const p = await seen(v, id);
    assert.equal((await v.do({ do: 'upload', data: Buffer.from('<html>'.repeat(200)).toString('base64') })).code, 'file');
    const up = await v.do({ do: 'upload', data: JPG(2), kind: 'damage' });
    assert.equal((await v.ask({ do: 'file', media: up.media })).status, 404, 'not yet a part’s photo');
    assert.equal((await v.do({ do: 'proof', part: id, media: [up.media], kind: 'damage' })).status, 200);
    const f = await v.ask({ do: 'file', media: up.media, variant: 'blob' });
    assert.equal(f.file.length, 604);
    const other = await visit('emp-omar', 'job-2');
    assert.equal((await other.ask({ do: 'file', media: up.media })).status, 404);
    const bad = await other.do({ do: 'confirm', part: id, ver: p.ver, mark: p.mark });
    assert.equal(bad.status, 404);
    const r = await fetch(`${base}/api/media/${up.media}/blob`, { method: 'PUT', headers: { 'X-Sync': '2', Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' }, body: Buffer.alloc(900, 9) });
    assert.equal(r.status, 200);
    assert.equal(fs.statSync(store.file(up.media, 'blob').abs).size, 604, 'the first photo stays');
    store.push(device, [{ t: 'media', k: up.media, x: 1 }]);
    assert.ok(store.record('media', up.media));
  });

  it('the PIN: weak ones refused, five wrong — a wait kept over a restart, the manager opens it anew', async () => {
    const made = await app({ do: 'ask', op: op(), order: 'job-2', employee: 'emp-omar' });
    const k = made.link.key;
    assert.equal((await page({ k, do: 'newpin', pin: '5937' })).code, 'pin_set');
    for (let i = 0; i < 5; i++) assert.equal((await page({ k, do: 'pin', pin: '0000' })).code, 'pin_wrong');
    assert.equal((await page({ k, do: 'pin', pin: PINS['emp-omar'] })).code, 'pin_wait');
    clock = 2 * 60_000;
    assert.equal((await page({ k, do: 'pin', pin: PINS['emp-omar'] })).status, 200);
    clock = 0;
    await app({ do: 'pinReset', op: op(), employee: 'emp-omar' });
    assert.equal((await page({ k, do: 'view' })).need, 'newpin');
    assert.equal((await page({ k, do: 'newpin', pin: '1234' })).code, 'pin_weak');
    assert.equal((await page({ k, do: 'newpin', pin: '7391' })).status, 200);
    assert.ok(told.some((x) => /Omar/.test(x.title)), 'the manager is told whose PIN was made');
  });

  it('16: an order through WhatsApp is held against the rules — when taken and again before it goes', async () => {
    const id = 'kkkkkk-buy-0000001';
    write('items', id, item(id, 'CABIN FILTER'));
    const box = path.join(dir, 'box');
    const went = [];
    const o = createOutbox({ dir: box, store, ready: () => true, may: parts.mayOrder, pace: { message: [0, 0], chats: [0, 0] }, bridge: { json: async (p) => (went.push(p), { ok: true, chat: '1@c.us' }), file: async () => ({}) } });
    const order = (k, more) => ({ key: `buy:job-1:sup-1:kkkkkk:${k}`, phone: '971508888888', parts: [{ text: 'CABIN FILTER' }], ...more });
    for (const x of [order('00000001'), order('00000002', { items: [id] })]) {
      const r = o.put(x);
      assert.equal(r.state, 'failed');
      assert.match(r.error, /unconfirmed/);
    }
    const v = await visit();
    const p = await seen(v, id);
    await v.do({ do: 'confirm', part: id, ver: p.ver, mark: p.mark });
    o.put(order('00000003'));
    change(id, { qty: 4 });
    await o.tick?.();
    assert.equal(o.list(['buy:job-1:sup-1:kkkkkk:00000003'])[0].state, 'failed');
    assert.ok(!went.includes('/send'));
    o.stop?.();
  });

  it('the figures for the head — behind his own PIN; the clock of the server is the only one', async () => {
    assert.equal((await app({ do: 'stats' })).need, 'newpin');
    // Digits typed before he was asked to think one up are not his PIN.
    assert.equal((await app({ do: 'stats', pin: '4821' })).need, 'newpin');
    assert.ok((await app({ do: 'stats', pin: '6284', newpin: true })).stats);
    assert.equal((await app({ do: 'stats', pin: '0000' })).code, 'pin_wrong');
    const r = await app({ do: 'stats', pin: '6284' });
    assert.ok(r.stats);
    const at = Date.parse(state(uid(11)).events.at(-1).at);
    assert.ok(Math.abs(at - Date.now()) < 60_000);
  });

  it('the head’s PIN: many wrong ones make him wait, never shut him out; let go on the server’s own page', async () => {
    for (let i = 0; i < 15; i++) {
      await app({ do: 'stats', pin: '0000' });
      clock += 86_400_000;
    }
    assert.ok((await app({ do: 'stats', pin: '6284' })).stats);
    parts.headPinDrop();
    assert.equal((await app({ do: 'stats', pin: '6284' })).need, 'newpin');
    clock = 0;
  });

  it('a line written before the journal and come only now is from before; a record that cannot be read holds nothing', async () => {
    write('items', uid(910), item(uid(910), 'BRAKE PADS', { createdAt: '2020-01-01T00:00:00.000Z' }));
    write('items', uid(911), { id: uid(911), kind: 'part', titleEn: 'NO JOB' });
    write('items', uid(912), item(uid(912), 'FRONT BRAKE PADS'));
    parts.look();
    assert.equal(store.record('partChecks', uid(910)), undefined);
    assert.equal(store.record('partChecks', uid(911)), undefined);
    assert.ok(store.record('partChecks', uid(912)));
    assert.equal(parts.mayOrder({ key: 'buy:job-1:sup-1:kkkkkk:00000010', items: [uid(910)] }), undefined);
  });

  it('started again on the same base: the same story, nothing written twice; an older base opened — nothing of it lost', () => {
    const before = store.parts.events(uid(6)).length;
    parts.stop();
    parts = make();
    parts.start();
    assert.equal(store.parts.events(uid(6)).length, before);
    assert.equal(parts.partOf(uid(6)).versions[0].spec.name, 'WATER PUMP');
    assert.equal(store.record('items', uid(900)).procurementStatus, 'ordered');
  });

  it('a voice: heard, kept, nothing added by itself', async () => {
    aiOn = true;
    const v = await visit();
    const ogg = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(800, 3)]).toString('base64');
    const r = await v.do({ do: 'hear', data: ogg });
    aiOn = false;
    assert.equal(r.heard.parts[0].name, 'MAIN SEAL');
    const id = 'mechanic-part-000002';
    const a = await v.do({ do: 'add', part: id, name: 'MAIN SEAL', qty: 1, voice: r.media, text: r.heard.text, said: 'hi', english: r.heard.english });
    assert.equal(a.status, 200, JSON.stringify(a));
    const e = state(id).events[0];
    assert.deepEqual([e.d.text, e.d.english, e.d.media[0]], ['main seal chahiye', 'I need a main seal', r.media]);
    assert.equal(state(id).confs.length, 0, 'front or rear — not said yet');
    assert.equal(kindOfBytes(Buffer.from('hello world, this is a text')), undefined);
  });
});
