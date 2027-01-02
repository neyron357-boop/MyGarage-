import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApi, createPairing } from '../src/api.mjs';
import { loadConfig } from '../src/config.mjs';
import { createOwner, phoneName } from '../src/owner.mjs';
import { createPush } from '../src/push.mjs';
import { channelOf, createRelay, keyHash } from '../src/relay.mjs';
import { openStore } from '../src/store.mjs';

/*
 * The owner's money app on the server (v1.109) — the real store, API and notifications with a clock and a push service of the test's own;
 * all records invented.
 */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-owner-'));
const config = loadConfig({ DATA_DIR: dir, ALLOWED_ORIGINS: 'https://app.example' });
const store = openStore(dir, { keepBackups: 1 });
const pairing = createPairing();
let clock = Date.parse('2027-03-10T10:00:00+04:00');
const now = () => clock;

/* A phone: its keys, and what the push service took for it, opened. */
function phone(host = 'web.push.apple.com') {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  const sub = { endpoint: `https://${host}/${crypto.randomUUID()}`, keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };
  const open = (body) => {
    const salt = body.subarray(0, 16);
    const pub = body.subarray(21, 21 + body[20]);
    const secret = ecdh.computeSecret(pub);
    const ikm = Buffer.from(crypto.hkdfSync('sha256', secret, auth, Buffer.concat([Buffer.from('WebPush: info\0'), ecdh.getPublicKey(), pub]), 32));
    const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
    const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
    const data = body.subarray(21 + body[20]);
    const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
    d.setAuthTag(data.subarray(data.length - 16));
    const plain = Buffer.concat([d.update(data.subarray(0, data.length - 16)), d.final()]);
    return JSON.parse(plain.subarray(0, plain.length - 1).toString('utf8'));
  };
  return { sub, open };
}
const box = [];
let service = 201;
const push = createPush({ store, now, fetchImpl: async (url, init) => (service === 0 ? Promise.reject(new Error('no net')) : (service === 201 && box.push({ url, body: Buffer.from(init.body), headers: init.headers }), new Response('', { status: service }))) });
const left = [];
let owner;
const relay = createRelay({ store, base: 'http://127.0.0.1:9/relay', fetchImpl: async (url) => (left.push(url), new Response('{}')), extra: () => owner?.relayHash() ?? [] });
const changed = [];
owner = createOwner({ store, push, relay, now, wait: 1500, every: 3_600_000, events: { changed: (rev, by) => changed.push([rev, by]) } });

let base = '';
let server;
let token = '';
const put = (t, d) => store.push('dev', [{ t, k: d.id, d }]);
const del = (t, k) => store.push('dev', [{ t, k, d: null }]);
const iso = (hhmm, day = '2027-03-10') => new Date(`${day}T${hhmm}:00+04:00`).toISOString();
const expense = (id, x = {}) => ({ id, date: '2027-03-10', categoryId: 'cat1', amountFils: 12_600, vatFils: 600, method: 'cash', vendor: 'Star Spares', createdAt: iso('10:00'), ...x });
const moved = (id, x = {}) => ({ id: `mv-${id}`, at: iso('10:00'), direction: 'out', amountFils: 12_600, reason: 'expense', expenseId: id, ...x });
const ask = async (b, headers = {}) => {
  const r = await fetch(`${base}/api/o`, { method: 'POST', headers: { 'Content-Type': 'text/plain', 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)', ...headers }, body: JSON.stringify(b) });
  return { status: r.status, body: r.headers.get('content-type')?.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()), headers: r.headers };
};
const manager = async (b) => {
  const r = await fetch(`${base}/api/owner`, { method: b ? 'POST' : 'GET', headers: { 'X-Sync': '2', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: b ? JSON.stringify(b) : undefined });
  return { status: r.status, body: await r.json() };
};
/** Time goes on: what is due is said and sent. */
async function later(ms) {
  clock += ms;
  owner.look();
  await owner.pump();
}

before(async () => {
  server = createServer(createApi({ store, config, pairing, log: () => {}, onSeen: () => {}, relay, push, owner }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const { code } = pairing.issue();
  token = (await (await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'X-Sync': '2', 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name: 'iPhone', install: 'install-owner-test-1' }) })).json()).token;
  put('settings', { id: 'main', name: 'Test Garage', phone: '+971500000000', cashStartFils: 100_000, trn: '100000000000003', logoDataUrl: 'data:image/png;base64,AAAA' });
  put('expenseCategories', { id: 'cat1', code: 'parts', nameRu: 'Запчасти', nameEn: 'Spare parts' });
  put('expenses', expense('old'));
  put('cashMovements', moved('old'));
  put('media', { id: 'pic-old', ownerType: 'expense', ownerId: 'old', slot: 'receipt', kind: 'photo', createdAt: iso('10:00') });
  put('media', { id: 'mulkiya', ownerType: 'vehicle', ownerId: 'v1', slot: 'mulkiya', kind: 'photo', createdAt: iso('10:00') });
  for (const id of ['pic-old', 'mulkiya']) {
    const tmp = path.join(dir, `${id}.tmp`);
    fs.writeFileSync(tmp, `bytes of ${id}`);
    store.keepFile(id, 'card', 'image/jpeg', tmp, fs.statSync(tmp).size, 'x');
  }
  owner.start();
});
after(() => {
  owner.stop();
  relay.stop();
  server.closeAllConnections?.();
  server.close();
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

let key = '';
const V = 'copy-of-the-app-1';

describe('the owner’s money app (v1.109)', () => {
  it('no link — nothing answers; the manager makes one, the page’s channel gets the address', async () => {
    assert.equal((await ask({ k: 'A'.repeat(22), v: V, do: 'feed' })).status, 404);
    assert.equal((await manager()).body.link, null);
    relay.publish('http://tunnel.example');
    const r = await manager({ do: 'make' });
    key = r.body.link.key;
    assert.match(key, /^[2-9a-km-zA-HJ-NP-Z]{22}$/);
    // Asked again — the same link: the one he has goes on working.
    assert.equal((await manager({ do: 'make' })).body.link.key, key);
    await new Promise((ok) => setTimeout(ok, 50));
    assert.ok(left.some((u) => u.endsWith(channelOf(keyHash(key)).topic)));
    // Only a paired device of the garage may.
    assert.equal((await fetch(`${base}/api/owner`)).status, 401);
  });

  it('the money, and nothing else of the garage', async () => {
    const r = await ask({ k: key, v: V, do: 'feed', on: 1, app: true, lang: 'en' });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    assert.equal(r.body.head.garage, 'Test Garage');
    assert.equal(r.body.head.cash.f, 100_000 - 12_600);
    assert.equal(r.body.ops['2027-03'].length, 1);
    assert.deepEqual(r.body.ops['2027-03'][0].pics, ['pic-old']);
    assert.ok(r.body.push);
    for (const x of ['971500000000', '100000000000003', 'AAAA', 'mulkiya']) assert.ok(!JSON.stringify(r.body).includes(x), x);
    // What he has already is not sent again.
    const m = r.body.head.months[0];
    assert.deepEqual((await ask({ k: key, v: V, do: 'feed', have: { [m.m]: m.h } })).body.ops, {});
    assert.equal((await ask({ k: key, v: V, do: 'feed', ver: r.body.ver })).body.same, true);
  });

  it('v1.112: the invoices given to customers, the car’s photo; one opened — the paper the customer has', async () => {
    const line = { description: 'RADIATOR', kind: 'part', qty: 1, unit: 'pcs', unitPriceFils: 50_000, net: 50_000, vatRateBp: 500, vat: 2_500, gross: 52_500 };
    put('customers', { id: 'cu1', name: 'OMAR HADDAD', phone: '+971501112233', trn: '100222222222223', type: 'person' });
    put('vehicles', { id: 'v1', make: 'Toyota', model: 'Camry', plate: { emirate: 'DXB', code: 'A', number: '11111' }, vin: '4T1BF1FK0HU000001' });
    put('orders', { id: 'or1', number: 412, customerId: 'cu1', vehicleId: 'v1', stage: 'ready', createdAt: iso('09:00'), arrivedAt: iso('09:00') });
    put('invoices', { id: 'in1', number: 'INV-2027-412', type: 'tax_invoice', orderId: 'or1', issuedAt: iso('09:30'), status: 'issued', currency: 'AED', seller: { name: 'Test Garage', trn: '100000000000003' }, buyer: { name: 'OMAR HADDAD', phone: '+971501112233' }, lines: [line], subtotalFils: 50_000, vatFils: 2_500, totalFils: 52_500 });
    put('media', { id: 'cover1', ownerType: 'vehicle', ownerId: 'v1', slot: 'cover', kind: 'photo', visit: 'or1', createdAt: iso('09:05') });
    const tmp = path.join(dir, 'cover1.tmp');
    fs.writeFileSync(tmp, 'bytes of cover1');
    store.keepFile('cover1', 'thumb', 'image/jpeg', tmp, fs.statSync(tmp).size, 'x');
    const r = await ask({ k: key, v: V, do: 'feed', inv: {} });
    assert.deepEqual(r.body.head.inv.map(({ m, n, f, due }) => ({ m, n, f, due })), [{ m: '2027-03', n: 1, f: 52_500, due: 52_500 }]);
    const [i] = r.body.inv['2027-03'];
    assert.deepEqual([i.id, i.n, i.j, i.who, i.car, i.plate, i.pic, i.st, i.due], ['in1', 'INV-2027-412', 412, 'Omar Haddad', 'Toyota Camry', 'Dubai A 11111', 'cover1', 'open', 52_500]);
    // Not the customer's phone, TRN, VIN: they are on the paper, asked for by itself.
    for (const x of ['971501112233', '100222222222223', '4T1BF1FK0HU000001', 'Mulkiya', 'mulkiya']) assert.ok(!JSON.stringify(r.body).includes(x), x);
    // What he has is not sent again; a page from before does not ask, and is not given them.
    assert.deepEqual((await ask({ k: key, v: V, do: 'feed', inv: { '2027-03': r.body.head.inv[0].h } })).body.inv, {});
    assert.equal('inv' in (await ask({ k: key, v: V, do: 'feed' })).body, false);
    const p = await ask({ k: key, v: V, do: 'invoice', id: 'in1' });
    assert.equal(p.status, 200);
    assert.equal(p.body.paper.name, 'INV-2027-412 - Toyota Camry - Dubai A 11111.pdf');
    const { view } = p.body.paper;
    assert.deepEqual([view.number, view.total, view.vat, view.buyer.name, view.car.vin, view.rows.length], ['INV-2027-412', 52_500, 2_500, 'OMAR HADDAD', '4T1BF1FK0HU000001', 1]);
    assert.equal(view.paidAt, undefined);
    // Not paid yet, and the garage kept the file it was given as: that very file, only of the invoices he sees.
    assert.equal(p.body.paper.kept, undefined);
    assert.equal((await ask({ k: key, v: V, do: 'invoice', id: 'in1', file: 1 })).status, 404);
    put('media', { id: 'pdf1', ownerType: 'invoice', ownerId: 'in1', slot: 'document_pdf', kind: 'pdf', name: 'INV-2027-412 - Toyota Camry - Dubai A 11111.pdf', createdAt: iso('09:31') });
    fs.writeFileSync(tmp, '%PDF of in1');
    store.keepFile('pdf1', 'blob', 'application/pdf', tmp, fs.statSync(tmp).size, 'y');
    assert.equal((await ask({ k: key, v: V, do: 'invoice', id: 'in1' })).body.paper.kept, 1);
    assert.equal((await ask({ k: key, v: V, do: 'invoice', id: 'in1', file: 1 })).body.toString(), '%PDF of in1');
    assert.equal((await ask({ k: key, v: V, do: 'file', id: 'pdf1' })).status, 404);
    // Only the invoices he sees, only with his key.
    assert.equal((await ask({ k: key, v: V, do: 'invoice', id: 'or1' })).status, 404);
    assert.equal((await ask({ k: 'B'.repeat(22), v: V, do: 'invoice', id: 'in1' })).status, 404);
    // The car's photo — yes; its Mulkiya — never.
    assert.equal((await ask({ k: key, v: V, do: 'file', id: 'cover1', size: 'thumb' })).status, 200);
    assert.equal((await ask({ k: key, v: V, do: 'file', id: 'mulkiya', size: 'card' })).status, 404);
    // (gone again: the tests after this one count their own operations)
    for (const [t, k] of [['invoices', 'in1'], ['orders', 'or1'], ['vehicles', 'v1'], ['customers', 'cu1'], ['media', 'cover1'], ['media', 'pdf1']]) del(t, k);
  });

  it('a photo of the feed — whole, in the size there is; no other file of the garage', async () => {
    const f = await ask({ k: key, v: V, do: 'file', id: 'pic-old', size: 'thumb' });
    assert.equal(f.body.toString(), 'bytes of pic-old');
    assert.equal((await ask({ k: key, v: V, do: 'file', id: 'mulkiya', size: 'card' })).status, 404);
    assert.equal((await ask({ k: 'B'.repeat(22), v: V, do: 'file', id: 'pic-old' })).status, 404);
  });

  it('a new operation reaches the open page at once', async () => {
    const { body } = await ask({ k: key, v: V, do: 'feed' });
    const waits = ask({ k: key, v: V, do: 'feed', ver: body.ver, have: Object.fromEntries(body.head.months.map((m) => [m.m, m.h])), wait: 1 });
    await new Promise((ok) => setTimeout(ok, 80));
    put('expenses', expense('e1', { amountFils: 5_000, vendor: 'Blue' }));
    const r = await waits;
    assert.equal(r.body.ops['2027-03'].length, 2);
    // Nothing new: it says so, in its time.
    assert.equal((await ask({ k: key, v: V, do: 'feed', ver: r.body.ver, wait: 1 })).body.same, true);
  });

  const a = phone();
  const said = () => box.splice(0).map((x) => a.open(x.body));

  it('notifications: his tap shows one at once; every operation after it, none from before', async () => {
    await later(120_000);
    assert.equal(box.length, 0);
    assert.equal((await ask({ k: key, v: V, do: 'sub', sub: { endpoint: 'https://evil.example/x', keys: a.sub.keys } })).status, 400);
    const r = await ask({ k: key, v: V, do: 'sub', sub: a.sub, hello: 1 });
    assert.deepEqual(r.body.me, { mode: 'all', on: true });
    await owner.pump();
    const hello = said();
    assert.equal(hello.length, 1);
    assert.equal(hello[0].web_push, 8030);
    assert.equal(hello[0].notification.title, '🔔 Notifications are on');
    put('expenses', expense('e2', { amountFils: 7_000, lines: [{ name: 'OIL FILTER', qty: 1 }], createdAt: new Date(clock).toISOString() }));
    await later(5_000);
    assert.equal(said().length, 0);
    await later(31_000);
    const [n, ...none] = said();
    assert.equal(none.length, 0);
    assert.equal(n.notification.title, '⚙️ −70.00 AED · Cash');
    assert.equal(n.notification.body, 'Oil filter · Star Spares');
    assert.equal(n.notification.navigate, 'https://neyron357-boop.github.io/owner/?open=expense%3Ae2');
    assert.equal(n.app_badge, 1);
    // The link's key is never in it.
    assert.ok(!JSON.stringify(n).includes(key));
    await later(600_000);
    assert.equal(said().length, 0);
  });

  it('put right — corrected, on its line too; taken back — cancelled; opened — nothing unread', async () => {
    put('expenses', expense('e2', { amountFils: 8_000, lines: [{ name: 'OIL FILTER', qty: 1 }] }));
    await later(1_000);
    await later(31_000);
    const [c] = said();
    assert.equal(c.notification.title, '✏️ Corrected · −80.00 AED');
    assert.equal(c.notification.body, 'Oil filter · Star Spares\nCash · was 70.00');
    assert.equal(c.app_badge, 2);
    const f = await ask({ k: key, v: V, do: 'feed', on: 1 });
    assert.equal(f.body.ops['2027-03'].find((o) => o.k === 'expense:e2').was.f, 7_000);
    del('expenses', 'e2');
    await later(1_000);
    await later(31_000);
    const [x] = said();
    assert.equal(x.notification.title, '❌ Cancelled · −80.00 AED');
    assert.equal(x.app_badge, 1);
  });

  it('v1.168: a customer paid him straight — written for the garage once, he is not told of his own, the manager is; taken back', async () => {
    const line = { description: 'RADIATOR', kind: 'part', qty: 1, unit: 'pcs', unitPriceFils: 50_000, net: 50_000, vatRateBp: 500, vat: 2_500, gross: 52_500 };
    const job = { id: 'or2', number: 413, customerId: 'cu2', vehicleId: 'v2', stage: 'delivered', createdAt: iso('09:00'), arrivedAt: iso('09:00'), deliveredAt: iso('09:40'), complaint: 'kept as it was' };
    put('customers', { id: 'cu2', name: 'OMAR HADDAD', type: 'person' });
    put('vehicles', { id: 'v2', make: 'Toyota', model: 'Camry', plate: { emirate: 'DXB', code: 'A', number: '11111' } });
    put('orders', job);
    put('invoices', { id: 'in2', number: 'INV-2027-413', type: 'tax_invoice', orderId: 'or2', issuedAt: iso('09:30'), status: 'issued', currency: 'AED', seller: { name: 'Test Garage' }, buyer: { name: 'OMAR HADDAD' }, lines: [line], subtotalFils: 50_000, vatFils: 2_500, totalFils: 52_500 });
    await later(1_000);
    await later(600_000);
    said();
    const f = await ask({ k: key, v: V, do: 'feed', on: 1 });
    assert.deepEqual(f.body.head.can, { got: 1 });
    assert.equal(f.body.head.debts.toUs.f, 52_500);
    const q = { k: key, v: V, do: 'got', id: 'asked-once-1', inv: 'in2', f: 52_500, way: 'transfer' };
    // A stranger — no; more than is due — what is due is said; a broken question — nothing.
    assert.equal((await ask({ ...q, k: 'C'.repeat(22) })).status, 404);
    const over = await ask({ ...q, f: 60_000 });
    assert.deepEqual([over.status, over.body], [409, { ok: false, no: 'over', due: 52_500 }]);
    assert.equal((await ask({ ...q, f: 1.5 })).status, 400);
    assert.equal(store.record('payments', 'own-asked-once-1'), undefined);
    const waits = ask({ k: key, v: V, do: 'feed', ver: f.body.ver, wait: 1 });
    const from = store.lastRev();
    changed.length = 0;
    const r = await ask(q);
    assert.equal(r.status, 200);
    assert.deepEqual([r.body.op.k, r.body.op.f, r.body.op.way, r.body.op.got], ['payment:own-asked-once-1', 52_500, 'you', 'transfer']);
    // The answer was lost, he taps again — the same payment, whatever the sum says now.
    assert.deepEqual((await ask({ ...q, f: 100 })).body.op, r.body.op);
    // His open page has it at once, and every device of the garage.
    assert.equal((await waits).body.head.debts.toUs.f, 0);
    assert.equal(changed.length, 1);
    assert.equal(changed[0][1], null);
    const sent = store.pull('dev', from, 100).changes;
    assert.deepEqual([...new Set(sent.map((c) => c.t))].sort(), ['counters', 'events', 'moneyLog', 'news', 'orders', 'payments']);
    const p = store.record('payments', 'own-asked-once-1');
    assert.deepEqual([p.method, p.byOwner.way, p.receiptNumber, p.orderId, p.customerId], ['outside', 'transfer', 'RCO-2027-00001', 'or2', 'cu2']);
    assert.equal(store.record('counters', 'receipt-owner-2027').value, 1);
    assert.deepEqual([store.record('orders', 'or2').stage, store.record('orders', 'or2').complaint], ['closed', 'kept as it was']);
    assert.match(store.record('news', 'owner:own-asked-once-1').title, /Владелец получил 525\.00 AED переводом/);
    await later(1_000);
    await later(600_000);
    assert.deepEqual(said(), [], 'he is not told of what he did himself');
    // A phone that had not heard of it sends its own copy of the job: closed once more, its words kept.
    put('orders', { ...job, complaint: 'typed on the phone' });
    await later(6_000);
    assert.deepEqual([store.record('orders', 'or2').stage, store.record('orders', 'or2').complaint], ['closed', 'typed on the phone']);
    // The manager puts the sum right: that he is told.
    put('payments', { ...p, amountFils: 50_000 });
    await later(1_000);
    await later(31_000);
    assert.match(said()[0].notification.title, /Corrected · \+500\.00 AED/);
    // Taken back — once, twice; not what the manager wrote.
    const back = await ask({ k: key, v: V, do: 'ungot', op: 'payment:own-asked-once-1' });
    assert.equal(back.status, 200);
    assert.equal((await ask({ k: key, v: V, do: 'ungot', op: 'payment:own-asked-once-1' })).status, 200);
    assert.equal(store.record('payments', 'own-asked-once-1'), undefined);
    assert.equal(store.record('orders', 'or2').stage, 'delivered');
    assert.match(store.record('news', 'owner:own-asked-once-1').title, /отменил/);
    // The first request was long on its way: what he took back does not come again.
    const late = await ask(q);
    assert.deepEqual([late.status, late.body.no], [409, 'gone']);
    assert.equal(store.record('payments', 'own-asked-once-1'), undefined);
    put('payments', { ...p, id: 'managers', byOwner: undefined });
    assert.equal((await ask({ k: key, v: V, do: 'ungot', op: 'payment:managers' })).status, 409);
    assert.ok(store.record('payments', 'managers'));
    await later(1_000);
    await later(600_000);
    assert.equal(said().length, 1, 'of the manager’s own he is told as before');
    for (const [t, k] of [['payments', 'managers'], ['invoices', 'in2'], ['orders', 'or2'], ['vehicles', 'v2'], ['customers', 'cu2']]) del(t, k);
    await later(1_000);
    await later(600_000);
    said();
    await ask({ k: key, v: V, do: 'feed', on: 1 });
  });

  it('no internet — said when it is back, in order; the server started again says nothing twice', async () => {
    service = 0;
    put('expenses', expense('e3', { amountFils: 1_100, note: 'TEA' }));
    await later(1_000);
    await later(31_000);
    put('expenses', expense('e4', { amountFils: 1_200, note: 'WATER' }));
    await later(1_000);
    await later(31_000);
    assert.equal(box.length, 0);
    service = 201;
    owner.stop();
    owner = createOwner({ store, push, relay, now, wait: 1500, every: 3_600_000 });
    owner.start();
    await later(3_600_000);
    await later(60_000);
    assert.deepEqual(said().map((n) => n.notification.body.split('\n')[0]), ['Tea · Star Spares', 'Water · Star Spares']);
    await later(600_000);
    assert.equal(said().length, 0);
  });

  it('only the evening, when he wants only that; none at all', async () => {
    const o = createServer(createApi({ store, config, pairing, log: () => {}, onSeen: () => {}, relay, push, owner }));
    await new Promise((r) => o.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${o.address().port}`;
    server.closeAllConnections?.();
    server.close();
    server = o;
    assert.equal((await ask({ k: key, v: V, do: 'set', mode: 'day', lang: 'ru' })).body.me.mode, 'day');
    put('expenses', expense('e5', { amountFils: 2_000, note: 'SOAP' }));
    await later(1_000);
    await later(31_000);
    assert.equal(said().length, 0);
    clock = Date.parse('2027-03-10T22:01:00+04:00');
    owner.tick();
    await owner.pump();
    const [d] = said();
    assert.equal(d.notification.title, '🌙 Сегодня');
    assert.equal(d.notification.body, 'Ушло 219.00\nНаличные в гараже: 781.00');
    owner.tick();
    await owner.pump();
    assert.equal(said().length, 0);
    assert.equal((await ask({ k: key, v: V, do: 'unsub' })).body.me.on, false);
  });

  it('the app removed from the phone: its notifications stop, the manager sees it', async () => {
    await ask({ k: key, v: V, do: 'sub', sub: a.sub });
    await ask({ k: key, v: V, do: 'set', mode: 'all' });
    assert.equal((await manager()).body.copies[0].push, true);
    service = 410;
    put('expenses', expense('e6', { amountFils: 3_000 }));
    await later(1_000);
    await later(31_000);
    service = 201;
    const s = (await manager()).body;
    assert.equal(s.copies.length, 1);
    assert.deepEqual([s.copies[0].name, s.copies[0].app, s.copies[0].push], ['iPhone', true, false]);
  });

  it('turned off — the link says so, and a page that waits hears it; on again — nothing of the meantime is told', async () => {
    const { body } = await ask({ k: key, v: V, do: 'feed' });
    const waits = ask({ k: key, v: V, do: 'feed', ver: body.ver, wait: 1 });
    await new Promise((ok) => setTimeout(ok, 80));
    assert.equal((await manager({ do: 'off' })).body.link.off, true);
    assert.equal((await waits).status, 410);
    assert.deepEqual((await ask({ k: key, v: V, do: 'feed' })).body, { ok: false, off: true });
    put('expenses', expense('e7', { amountFils: 4_000 }));
    await later(60_000);
    await manager({ do: 'on' });
    await ask({ k: key, v: V, do: 'sub', sub: a.sub });
    await later(60_000);
    assert.equal(said().length, 0);
    assert.equal((await ask({ k: key, v: V, do: 'feed' })).status, 200);
  });

  it('a new link: the old one is off for good, its phones forgotten', async () => {
    const old = key;
    key = (await manager({ do: 'make', again: true })).body.link.key;
    assert.notEqual(key, old);
    assert.equal((await ask({ k: old, v: V, do: 'feed' })).status, 410);
    assert.deepEqual((await manager()).body.copies, []);
    assert.equal((await ask({ k: key, v: V, do: 'feed' })).status, 200);
  });

  it('who guesses is not answered; no way in by the devices’ one address', async () => {
    for (let i = 0; i < 30; i++) await ask({ k: `${'C'.repeat(20)}${String(i).padStart(2, '0')}`, v: V, do: 'feed' }, { 'CF-Connecting-IP': '9.9.9.9' });
    assert.equal((await ask({ k: key, v: V, do: 'feed' }, { 'CF-Connecting-IP': '9.9.9.9' })).status, 429);
    assert.equal((await ask({ k: key, v: V, do: 'feed' })).status, 200);
    assert.equal((await fetch(`${base}/api/via`, { method: 'POST', headers: { 'X-Path': '/api/o' }, body: '{}' })).status, 400);
  });

  it('the phones by their names', () => {
    assert.deepEqual(['Mozilla/5.0 (Linux; Android 15)', 'Mozilla/5.0 (Windows NT 10.0)', ''].map(phoneName), ['Android', 'Windows', 'Browser']);
  });

  it('no internet for half an hour: what waits goes within two minutes of its return, each once — the computer turned off in between too', async () => {
    const { body } = await ask({ k: key, v: V, do: 'feed' });
    assert.equal(body.ok, true);
    await ask({ k: key, v: V, do: 'sub', sub: a.sub });
    await ask({ k: key, v: V, do: 'set', mode: 'all', lang: 'en' });
    said();
    service = 503;
    put('expenses', expense('w1', { amountFils: 1_100 }));
    await later(1_000);
    await later(31_000);
    for (let n = 0; n < 20; n++) await later(100_000);
    said();
    service = 201;
    put('expenses', expense('w2', { amountFils: 1_200 }));
    await later(1_000);
    await later(120_000);
    assert.deepEqual(said().map((x) => x.notification.title), ['⚙️ −11.00 AED · Cash', '⚙️ −12.00 AED · Cash']);
    await later(120_000);
    assert.equal(said().length, 0);
  });

  it('off the manager’s list: the phone goes on being told, «Undo» puts it back, opened — it is there again', async () => {
    const id = (await manager()).body.copies[0].id;
    assert.equal((await manager({ do: 'drop', id })).body.copies.some((c) => c.id === id), false);
    put('expenses', expense('h1', { amountFils: 1_300 }));
    await later(1_000);
    await later(31_000);
    assert.equal(said().length, 1);
    assert.equal((await manager({ do: 'keep', id })).body.copies.some((c) => c.id === id), true);
    await manager({ do: 'drop', id });
    await ask({ k: key, v: id, do: 'feed', on: 1 });
    assert.equal((await manager()).body.copies.some((c) => c.id === id), true);
  });

  it('the computer off in the evening: the day is told in the morning', async () => {
    await ask({ k: key, v: V, do: 'set', mode: 'day' });
    clock = Date.parse('2027-04-02T15:00:00+04:00');
    put('expenses', expense('m1', { date: '2027-04-02', amountFils: 5_000, createdAt: new Date(clock).toISOString() }));
    await later(60_000);
    said();
    clock = Date.parse('2027-04-03T09:00:00+04:00');
    owner.tick();
    await owner.pump();
    assert.deepEqual(said().map((x) => [x.notification.title, x.notification.body.split('\n')[0]]), [['🌙 Yesterday', 'Went out 50.00']]);
    owner.tick();
    await owner.pump();
    assert.equal(said().length, 0);
  });

});
