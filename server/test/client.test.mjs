import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import zlib from 'node:zlib';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApi, createPairing } from '../src/api.mjs';
import { createClientPages, randomCode, saysMoney } from '../src/client.mjs';
import { loadConfig } from '../src/config.mjs';
import { channelOf, createRelay, keyHash } from '../src/relay.mjs';
import { openStore } from '../src/store.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-client-'));
const config = loadConfig({ DATA_DIR: dir, ALLOWED_ORIGINS: 'https://app.example' });
const store = openStore(dir, { keepBackups: 1 });
const pairing = createPairing();
const sent = [];
const relay = createRelay({ store, base: 'http://127.0.0.1:9/relay', fetchImpl: async (url, init) => (sent.push({ url, body: init.body }), new Response('{}')), extra: () => pages.relayHash() });
const asked = [];
let answer = 'Your front brake pads were replaced on 02/12.';
const ai = { on: () => true, assistant: async (x) => (asked.push(x), answer) };
const told = [];
const changed = [];
const pages = createClientPages({ store, ai, relay, events: { changed: (rev) => changed.push(rev) }, news: async (b) => told.push(b) });
let base = '';
let server;
let token = '';

const ID = 'AbCdEfGhIjKlMnOpQrStUv';
const page = { v: 1, lang: 'en', garage: { name: 'Test Garage', phone: '+971500000000' }, car: { title: 'Toyota Camry' }, brief: 'Car: Toyota Camry. Visit 02/12: front brake pads replaced.' };

before(async () => {
  server = createServer(createApi({ store, config, pairing, log: () => {}, onSeen: () => {}, relay, ai, clientPages: pages }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const { code } = pairing.issue();
  const r = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'X-Sync': '2', 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name: 'iPhone', install: 'install-client-test-1' }) });
  token = (await r.json()).token;
  // Two files of the garage: one the page shows, one it does not.
  for (const id of ['photo-shown', 'receipt-hidden']) {
    const tmp = path.join(dir, `${id}.tmp`);
    const bytes = Buffer.from(`bytes of ${id}`);
    fs.writeFileSync(tmp, bytes);
    store.keepFile(id, 'blob', 'image/jpeg', tmp, bytes.length, 'x');
  }
});
after(() => {
  relay.stop();
  server.close();
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const device = (p, body) => fetch(base + p, { method: body ? 'POST' : 'GET', headers: { 'X-Sync': '2', Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });

describe('a customer’s page of their car (v1.46)', () => {
  it('the link secret is made once, and the pages’ channel gets the server’s address with the devices’', async () => {
    const g = (await (await device('/api/client/info')).json()).g;
    assert.match(g, /^[\w-]{22}$/);
    assert.equal((await (await device('/api/client/info')).json()).g, g);
    relay.publish('https://new-name.trycloudflare.com');
    await relay.flush();
    const { topic } = channelOf(keyHash(g));
    assert.ok(sent.some((s) => s.url.endsWith(`/${topic}`)), 'the pages’ topic is told');
    // v1.46.1: the garage's short code — 6 clear letters, its own channel too.
    const c = (await (await device('/api/client/info')).json()).c;
    assert.match(c, /^[2-9a-km-zA-HJ-NP-Z]{6}$/);
    assert.equal((await (await device('/api/client/info')).json()).c, c);
    await relay.flush();
    assert.ok(sent.some((s) => s.url.endsWith(`/${channelOf(keyHash(c)).topic}`)), 'the code’s topic is told');
    assert.ok(sent.every((s) => !String(s.body).includes('trycloudflare')), 'only sealed text');
  });

  it('only a paired device leaves a page; anyone with the id reads it — nobody without it', async () => {
    assert.equal((await fetch(`${base}/api/client/page`, { method: 'POST', body: '{}' })).status, 401);
    const r = await device('/api/client/page', { id: ID, page, media: ['photo-shown'] });
    assert.deepEqual(await r.json(), { ok: true, same: false });
    assert.deepEqual(await (await device('/api/client/page', { id: ID, page, media: ['photo-shown'] })).json(), { ok: true, same: true });
    const read = await fetch(`${base}/api/c/${ID}`, { headers: { Origin: 'https://anyone.example' } });
    assert.equal(read.status, 200);
    assert.equal(read.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(await read.json(), page);
    assert.equal((await fetch(`${base}/api/c/${ID.slice(0, -1)}x`)).status, 404);
    assert.equal((await fetch(`${base}/api/c/short`)).status, 404);
    // Nothing else of the server answers under the page's address.
    assert.equal((await fetch(`${base}/api/c/${ID}/status`)).status, 404);
  });

  it('gives only the files the page names', async () => {
    const ok = await fetch(`${base}/api/c/${ID}/f/photo-shown/blob`);
    assert.equal(ok.status, 200);
    assert.equal(await ok.text(), 'bytes of photo-shown');
    // A thumb that was never made: the file itself.
    assert.equal((await fetch(`${base}/api/c/${ID}/f/photo-shown/thumb`)).status, 200);
    assert.equal((await fetch(`${base}/api/c/${ID}/f/receipt-hidden/blob`)).status, 404);
    assert.equal((await fetch(`${base}/api/c/${ID}/f/photo-shown/doc`)).status, 404);
    assert.equal((await fetch(`${base}/api/c/${ID}/f/..%2F..%2Fgarage.db/blob`)).status, 404);
  });

  it('answers questions from the page’s facts — never an amount of money', async () => {
    const r = await fetch(`${base}/api/c/${ID}/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://anyone.example' }, body: JSON.stringify({ q: 'What was done last time?', h: [{ r: 'u', t: 'hi' }, { r: 'a', t: 'Hello!' }] }) });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).a, answer);
    assert.equal(asked[0].brief, page.brief);
    assert.equal(asked[0].history.length, 2);
    answer = 'The pads cost 450 AED.';
    assert.doesNotMatch((await (await fetch(`${base}/api/c/${ID}/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: 'How much?' }) })).json()).a, /450/);
    // A preflight from any page.
    const pre = await fetch(`${base}/api/c/${ID}/ask`, { method: 'OPTIONS', headers: { Origin: 'https://anyone.example', 'Access-Control-Request-Method': 'POST' } });
    assert.equal(pre.status, 204);
  });

  it('a link asks a few a minute at most', async () => {
    let last = 200;
    for (let i = 0; i < 10 && last === 200; i++) last = (await fetch(`${base}/api/c/${ID}/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q: `q ${i}` }) })).status;
    assert.equal(last, 429);
  });

  it('a link turned off says only that, with the garage — its files stop', async () => {
    assert.deepEqual(await (await device('/api/client/off', { id: ID })).json(), { ok: true, had: true });
    const r = await fetch(`${base}/api/c/${ID}`);
    assert.equal(r.status, 410);
    assert.deepEqual(await r.json(), { ok: false, off: true, garage: page.garage });
    assert.equal((await fetch(`${base}/api/c/${ID}/f/photo-shown/blob`)).status, 404);
    // v1.143.5: left again by a device that has not heard of it — still off; on only when asked for.
    await device('/api/client/page', { id: ID, page: { ...page, brief: 'newer' }, media: ['photo-shown'] });
    assert.equal((await fetch(`${base}/api/c/${ID}`)).status, 410);
    await device('/api/client/page', { id: ID, page, media: ['photo-shown'] });
    await device('/api/client/off', { id: ID, off: false });
    assert.equal((await fetch(`${base}/api/c/${ID}`)).status, 200);
  });

  it('v1.143.5: a link’s own record turns its page off and on — the device that did it had no connection to say it', async () => {
    const L = 'Rec7Qm2XaB';
    const link = (d) => store.push(null, [{ t: 'clientLinks', k: L, d: { id: L, vehicleId: 'v1', customerId: 'c1', createdAt: '2026-12-01T00:00:00Z', ...d } }], { server: true });
    const status = async () => (await fetch(`${base}/api/c/${L}`)).status;
    link({});
    await device('/api/client/page', { id: L, page, media: [] });
    assert.equal(await status(), 200);
    link({ offAt: '2026-12-31T10:00:00Z' });
    assert.equal(await status(), 410);
    // another change of the record, a page from another device — still off
    link({ offAt: '2026-12-31T10:00:00Z', sentAt: '2026-12-30T10:00:00Z' });
    await device('/api/client/page', { id: L, page: { ...page, brief: 'x' }, media: [] });
    assert.equal(await status(), 410);
    link({});
    assert.equal(await status(), 200);
    // turned off by the device itself, its record not here yet: another link's change does not turn it on
    await device('/api/client/off', { id: L });
    store.push(null, [{ t: 'clientLinks', k: 'Other7Qm2X', d: { id: 'Other7Qm2X', vehicleId: 'v2', customerId: 'c2', createdAt: '2026-12-01T00:00:00Z' } }], { server: true });
    assert.equal(await status(), 410);
    // a record that says off before its first page
    store.push(null, [{ t: 'clientLinks', k: 'Late7Qm2Xa', d: { id: 'Late7Qm2Xa', vehicleId: 'v3', customerId: 'c3', createdAt: '2026-12-01T00:00:00Z', offAt: '2026-12-31T10:00:00Z' } }], { server: true });
    await device('/api/client/page', { id: 'Late7Qm2Xa', page, media: [] });
    assert.equal((await fetch(`${base}/api/c/Late7Qm2Xa`)).status, 410);
  });

  it('a big page goes packed (gzip) to a page that takes it', async () => {
    const BIG = 'Big7Qm2XaB';
    const big = { ...page, brief: 'x'.repeat(20000) };
    await device('/api/client/page', { id: BIG, page: big, media: [] });
    const raw = await new Promise((resolve) => http.get(`${base}/api/c/${BIG}`, { headers: { 'Accept-Encoding': 'gzip' } }, (r) => { const parts = []; r.on('data', (c) => parts.push(c)); r.on('end', () => resolve({ enc: r.headers['content-encoding'], body: Buffer.concat(parts) })); }));
    assert.equal(raw.enc, 'gzip');
    assert.ok(raw.body.length < 2000, 'packed small');
    assert.deepEqual(JSON.parse(zlib.gunzipSync(raw.body).toString()), big);
  });

  it('a short link reads; links guessed one after another are not answered', async () => {
    const SHORT = 'k7Qm2Xa9rT';
    await device('/api/client/page', { id: SHORT, page, media: [] });
    assert.equal((await fetch(`${base}/api/c/${SHORT}`)).status, 200);
    let last = 404;
    for (let i = 0; i < 31 && last === 404; i++) last = (await fetch(`${base}/api/c/guess${String(i).padStart(5, 'x')}`)).status;
    assert.equal(last, 429);
    assert.equal((await fetch(`${base}/api/c/${SHORT}`)).status, 429, 'the guesser is not answered for a while');
    for (let i = 0; i < 500; i++) assert.match(randomCode(10), /^[2-9a-km-zA-HJ-NP-Z]{10}$/);
  });

  it('the owner rates a visit: a note in the job’s history, the garage told at once', async () => {
    const RATED = 'Rate7Qm2Xa';
    await device('/api/client/page', { id: RATED, page: { ...page, car: { title: 'Toyota Camry' }, visits: [{ id: 'job-1', state: 'done' }, { id: 'job-2', state: 'work' }] }, media: [] });
    const rate = (b) => fetch(`${base}/api/c/${RATED}/rate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
    assert.equal((await rate({ visit: 'job-1', stars: 5, text: '  Very   good, thank you ' })).status, 200);
    const note = store.record('notes', 'rate:job-1');
    assert.equal(note.orderId, 'job-1');
    assert.deepEqual(note.rating, { stars: 5, text: 'Very good, thank you' });
    assert.match(note.text, /^★★★★★ — «Very good, thank you»$/);
    assert.ok(changed.length >= 1, 'the devices are told');
    assert.equal(told.at(-1).url, '#/orders/job-1?tab=notes');
    assert.match(told.at(-1).title, /Toyota Camry/);
    // (this address guessed links in the test before — the page read as it is kept)
    assert.equal(store.pageGet(RATED).data.visits[0].rating, 5);
    // Again — the same note.
    await rate({ visit: 'job-1', stars: 4 });
    assert.equal(store.record('notes', 'rate:job-1').rating.stars, 4);
    assert.equal((await rate({ visit: 'job-2', stars: 5 })).status, 400, 'not done yet');
    assert.equal((await rate({ visit: 'nope', stars: 5 })).status, 400);
    assert.equal((await rate({ visit: 'job-1', stars: 9 })).status, 400);
  });

  it('knows money in words', () => {
    for (const s of ['450 AED', 'AED 1,250', '12.5 dhs', '300 درهم', '300 дирхам', '$40']) assert.ok(saysMoney(s), s);
    for (const s of ['Replaced on 02/12 at 84 500 km', 'Model 2021', 'Pads 2 mm']) assert.ok(!saysMoney(s), s);
  });
});

// A page id as the app makes it: 16 random bytes.
assert.match(crypto.randomBytes(16).toString('base64url'), /^[\w-]{22}$/);
