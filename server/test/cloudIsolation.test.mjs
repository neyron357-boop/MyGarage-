import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { cleanDir, jpeg, PASSWORD, startCloud, tmpDir } from '../test-help/cloud.mjs';

/* Two garages of one server with the same ids, numbers and files: neither sees the other by any address of the API. */

const dir = tmpDir();
let s;
let a;
let b;
const rec = (who, text) => [
  { t: 'settings', k: 'main', d: { id: 'main', name: `Workshop ${who}` } },
  { t: 'orders', k: 'o1', d: { id: 'o1', number: 501, stage: 'in_progress', complaint: text, vehicleId: 'v1', customerId: 'c1', mechanicIds: ['e1'], createdAt: '2026-11-25T08:00:00.000Z' } },
  { t: 'vehicles', k: 'v1', d: { id: 'v1', make: 'Nissan', model: `Model ${who}`, customerId: 'c1' } },
  { t: 'employees', k: 'e1', d: { id: 'e1', name: `Mechanic ${who}`, role: 'mechanic', active: true } },
  { t: 'items', k: 'i1', d: { id: 'i1', orderId: 'o1', kind: 'part', titleEn: `PART ${who}`, qty: 1, createdAt: '2026-11-25T08:00:00.000Z' } },
  { t: 'media', k: 'photo1', d: { id: 'photo1', ownerType: 'order', ownerId: 'o1', slot: 'photo', kind: 'photo', mime: 'image/jpeg', createdAt: '2026-11-25T08:00:00.000Z' } },
];

before(async () => {
  s = await startCloud(dir);
  a = await s.signUp('owner.a');
  b = await s.signUp('owner.b');
  for (const [g, who] of [[a, 'AAA'], [b, 'BBB']]) {
    g.two = await s.ok('/api/account/login', { body: { login: g === a ? 'owner.a' : 'owner.b', password: PASSWORD, device: 'PC', install: s.install() } });
    assert.equal((await s.push(g, ...rec(who, `complaint ${who}`))).status, 200);
    assert.equal((await s.call('/api/media/photo1/blob', { token: g.token, body: jpeg(who.charCodeAt(0)) })).status, 200);
  }
});
after(async () => {
  await s.stop();
  cleanDir(dir);
});

describe('two garages of one server', () => {
  it('records: the same ids and numbers, each its own — read, written and deleted apart', async () => {
    for (const [g, mine, other] of [[a, 'AAA', 'BBB'], [b, 'BBB', 'AAA']]) {
      for (const via of [false, true]) {
        const r = await s.ok('/api/sync/pull?since=0', { token: g.two.token, via });
        assert.equal(r.changes.find((c) => c.t === 'orders').d.number, 501);
        assert.match(r.text, new RegExp(mine));
        assert.doesNotMatch(r.text, new RegExp(other));
      }
    }
    await s.push(a, { t: 'notes', k: 'n1', d: { id: 'n1', orderId: 'o1', text: 'of AAA' } });
    await s.push(b, { t: 'notes', k: 'n1', d: { id: 'n1', orderId: 'o1', text: 'of BBB' } });
    await s.push(b, { t: 'notes', k: 'n1', d: null });
    assert.equal((await s.pull(a.two)).changes.find((c) => c.t === 'notes').d.text, 'of AAA');
    assert.equal((await s.ok('/api/status', { token: a.token })).byTable.notes, 1);
    assert.equal((await s.ok('/api/status', { token: b.token })).byTable.notes, undefined);
  });

  it('files: by the key, by the address, a part, through /api/via — the garage’s own only', async () => {
    for (const [g, fill] of [[a, 65], [b, 66]]) {
      const ways = [
        s.call('/api/media/photo1/blob', { token: g.token }),
        s.call('/api/media/photo1/blob', { token: g.token, via: true }),
        s.call(`/api/media/photo1/blob?d=${g.deviceId}&k=${g.mediaKey}`),
        s.call('/api/media/photo1/blob', { token: g.token, headers: { Range: 'bytes=100-199' } }),
      ];
      for (const r of await Promise.all(ways)) {
        const bytes = Buffer.from(await r.arrayBuffer());
        assert.ok(r.status === 200 || r.status === 206, String(r.status));
        assert.equal(bytes.at(-1), fill);
        assert.ok(!bytes.subarray(2).includes(fill === 65 ? 66 : 65));
      }
    }
    // One garage's device with the other's key of pictures, and the reverse.
    assert.equal((await s.ask(`/api/media/photo1/blob?d=${a.deviceId}&k=${b.mediaKey}`)).status, 401);
    assert.equal((await s.ask(`/api/media/photo1/blob?d=${b.deviceId}&k=${a.mediaKey}`)).status, 401);
    await s.call('/api/media/onlyA/blob', { token: a.token, body: jpeg(1) });
    assert.equal((await s.ask('/api/media/onlyA/blob', { token: a.token })).status, 200);
    assert.equal((await s.ask('/api/media/onlyA/blob', { token: b.token })).status, 404);
  });

  it('a garage named by the client is not listened to', async () => {
    for (const headers of [{ 'X-Garage': a.garage.id }, { 'X-Path': `/api/${a.garage.id}/status` }, { Cookie: `garage=${a.garage.id}` }]) {
      assert.match((await s.ok(`/api/sync/pull?since=0&garage=${a.garage.id}`, { token: b.two.token, headers })).text, /BBB/);
    }
    assert.equal((await s.ask('/api/sync/push', { token: b.token, body: { garage: a.garage.id, changes: [{ t: 'orders', k: 'o1', d: { id: 'o1', number: 501, stage: 'in_progress', complaint: 'changed in BBB', vehicleId: 'v1', customerId: 'c1', mechanicIds: ['e1'] } }] } })).status, 200);
    assert.match((await s.pull(a.two)).text, /complaint AAA/);
  });

  it('what happens is heard in the garage alone: the stream, the poll, the numbers, the claims', async () => {
    const heard = [];
    const open = (g) =>
      new Promise((done) => {
        const req = http.get(`${s.base}/api/sync/events`, { headers: { Authorization: `Bearer ${g.two.token}` } }, (res) => {
          res.setEncoding('utf8');
          res.on('data', (d) => heard.push([g === a ? 'a' : 'b', d]));
          res.once('data', () => done(req));
        });
      });
    const streams = [await open(a), await open(b)];
    const firstA = await s.ok('/api/sync/poll', { token: a.two.token });
    const firstB = await s.ok('/api/sync/poll', { token: b.two.token });
    assert.notEqual(firstA.boot, firstB.boot);
    const waitB = s.ok(`/api/sync/poll?after=${firstB.seq}&boot=${firstB.boot}`, { token: b.two.token });
    const waitA = s.ok(`/api/sync/poll?after=${firstA.seq}&boot=${firstA.boot}`, { token: a.two.token });
    heard.length = 0;
    await s.push(a, { t: 'notes', k: 'n2', d: { id: 'n2', orderId: 'o1', text: 'x' } });
    assert.ok((await waitA).events.length);
    let quiet = true;
    void waitB.then(() => (quiet = false));
    await new Promise((r) => setTimeout(r, 200));
    assert.ok(quiet, 'the other garage heard nothing');
    assert.ok(heard.length && heard.every(([who]) => who === 'a'));
    await s.push(b, { t: 'notes', k: 'n2', d: { id: 'n2', orderId: 'o1', text: 'y' } });
    await waitB;
    for (const r of streams) r.destroy();

    assert.deepEqual((await s.ok('/api/sync/numbers', { token: a.token, body: {} })).numbers, (await s.ok('/api/sync/numbers', { token: b.token, body: {} })).numbers);
    for (const g of [a, b]) assert.equal((await s.ok('/api/claim', { token: g.token, body: { key: 'request:1' } })).mine, true);
    assert.equal((await s.ok('/api/claim', { token: a.two.token, body: { key: 'request:1' } })).mine, false);
  });

  it('a customer’s page: its link opens the one garage; an id taken by another is never overwritten', async () => {
    const page = (g, title) => s.ask('/api/client/page', { token: g.token, body: { id: 'pageLink01', page: { car: { title }, visits: [] }, media: ['photo1'] } });
    assert.equal((await page(a, 'Car of A')).status, 200);
    assert.equal((await page(b, 'Car of B')).status, 409);
    assert.equal((await page(a, 'Car of A again')).status, 200);
    const r = await s.ok('/api/c/pageLink01');
    assert.equal(r.car.title, 'Car of A again');
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    const f = Buffer.from(await (await s.call('/api/c/pageLink01/f/photo1/blob')).arrayBuffer());
    assert.equal(f.at(-1), 65);
    assert.equal((await s.ask('/api/c/pageLink02')).status, 404);
    assert.equal((await s.ask('/api/c/pageLink01/ask', { body: { q: 'when?' } })).status, 503);
    await s.ok('/api/client/off', { token: b.token, body: { id: 'pageLink01' } });
    assert.equal((await s.ask('/api/c/pageLink01')).status, 200, 'the other garage does not turn it off');
    await s.ok('/api/client/off', { token: a.token, body: { id: 'pageLink01' } });
    assert.equal((await s.ask('/api/c/pageLink01')).status, 410);
  });

  it('the owner’s link: each garage’s own money and page address', async () => {
    const keys = {};
    for (const [g, who] of [[a, 'AAA'], [b, 'BBB']]) {
      const made = await s.ok('/api/owner', { token: g.token, body: { do: 'make' } });
      assert.equal(made.page, 'https://app.example/owner/');
      keys[who] = made.link.key;
      const feed = await s.ok('/api/o', { body: { k: made.link.key, v: 'copy-0001', do: 'feed' } });
      assert.match(feed.text, new RegExp(`Workshop ${who}`));
      assert.doesNotMatch(feed.text, new RegExp(who === 'AAA' ? 'BBB' : 'AAA'));
    }
    assert.equal((await s.ok('/api/owner', { token: a.token })).link.key, keys.AAA);
    assert.equal((await s.ask('/api/o', { body: { k: 'x'.repeat(22), v: 'copy-0001', do: 'feed' } })).status, 404);
    await s.ok('/api/owner', { token: a.token, body: { do: 'off' } });
    assert.equal((await s.ask('/api/o', { body: { k: keys.AAA, v: 'copy-0001', do: 'feed' } })).status, 410);
    assert.equal((await s.ask('/api/o', { body: { k: keys.BBB, v: 'copy-0001', do: 'feed' } })).status, 200);
  });

  it('the mechanic’s link: the same employee and job ids, each garage’s own part', async () => {
    for (const [g, who] of [[a, 'AAA'], [b, 'BBB']]) {
      const made = await s.ok('/api/parts', { token: g.token, body: { do: 'ask', order: 'o1', employee: 'e1', op: 'operation-1' } });
      const first = await s.ok('/api/m', { body: { k: made.link.key, do: 'view' } });
      assert.equal(first.need, 'newpin');
      assert.equal(first.garage, `Workshop ${who}`);
      const { s: key } = await s.ok('/api/m', { body: { k: made.link.key, do: 'newpin', pin: '4827' } });
      const view = await s.ok('/api/m', { body: { k: made.link.key, s: key, do: 'view' } });
      assert.match(view.text, new RegExp(`PART ${who}`));
      g.visit = { k: made.link.key, s: key };
    }
    // One garage's visit with the other's link.
    assert.equal((await s.ok('/api/m', { body: { k: a.visit.k, s: b.visit.s, do: 'view' } })).need, 'pin');
    assert.equal((await s.ask('/api/m', { body: { k: 'x'.repeat(16), do: 'view' } })).code, 'no_link');
  });

  it('notifications: each garage its own key pair, plan and phones', async () => {
    const ka = await s.ok('/api/push/key', { token: a.token });
    const kb = await s.ok('/api/push/key', { token: b.token });
    assert.notEqual(ka.key, kb.key);
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.generateKeys();
    const subscription = { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: ecdh.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') } };
    await s.ok('/api/push/subscribe', { token: a.token, body: { subscription } });
    assert.equal((await s.ok('/api/push/news', { token: a.token, body: { key: 'k', title: 'news' } })).sent, true);
    assert.equal((await s.ok('/api/push/news', { token: b.token, body: { key: 'k', title: 'news' } })).sent, false);
  });

  it('the main device’s data replaces its own garage only', async () => {
    const before = (await s.pull(b.two)).changes.filter((c) => c.d).length;
    const r = await s.ok('/api/sync/replace', { token: a.token, body: { keys: { orders: ['o1'] }, counters: [] } });
    assert.ok(r.removed > 0);
    assert.equal((await s.ok('/api/status', { token: a.token })).main.id, a.deviceId);
    assert.equal((await s.ok('/api/status', { token: b.token })).main, null);
    assert.equal((await s.pull(b.two)).changes.filter((c) => c.d).length, before);
  });

  it('one app under two accounts: two devices, each in its garage', async () => {
    const install = s.install();
    const inA = await s.ok('/api/account/login', { body: { login: 'owner.a', password: PASSWORD, install } });
    const inB = await s.ok('/api/account/login', { body: { login: 'owner.b', password: PASSWORD, install } });
    assert.equal(inB.rejoined, false);
    assert.doesNotMatch((await s.pull(inB)).text, /AAA/);
    assert.doesNotMatch((await s.pull(inA)).text, /BBB/);
    const againA = await s.ok('/api/account/login', { body: { login: 'owner.a', password: PASSWORD, install } });
    assert.equal(againA.rejoined, true);
    assert.equal((await s.ask('/api/status', { token: inA.token })).status, 401, 'its key of before is over');
    assert.equal((await s.ask('/api/status', { token: inB.token })).status, 200);
  });

  it('what is not here answers cleanly; a stranger learns nothing', async () => {
    assert.equal((await s.ask('/api/ai/status', { token: a.token })).status, 503);
    assert.equal((await s.ask('/api/wa/chats', { token: a.token })).status, 404);
    for (const p of ['/api/status', '/api/sync/pull', '/api/wa/chats', `/api/${a.garage.id}`, '/api/account/me', '/api/nothing']) {
      const r = await s.ask(p);
      assert.equal(r.status, 401, p);
      assert.equal(r.error, 'not paired');
    }
    assert.equal((await s.ask('/api/status', { token: 'x'.repeat(43) })).status, 401);
  });

  it('an address of two readings is none; nothing is written outside a garage’s folder', async () => {
    const raw = (p, headers = {}) =>
      new Promise((done, no) => http.get({ host: '127.0.0.1', port: new URL(s.base).port, path: p, headers: { Authorization: `Bearer ${a.token}`, ...headers } }, (r) => (r.resume(), done(r.statusCode))).on('error', no));
    for (const p of ['/api/media/../../x/blob', '/api//sync/pull', '/api/media/..%2f..%2fx/blob', '//evil/api/status', '/api/./status', '/api/media/%2e%2e/blob']) assert.equal(await raw(p), 404, p);
    for (const p of ['/api/via', '/api/c/pageLink01', '/api/o', '/api/m', '/api/../x', 'http://x/api/status', '/api//status', '']) assert.equal(await raw('/api/via', { 'X-Path': p }), 400, p);
    const all = () => fs.readdirSync(dir, { recursive: true }).filter((f) => !f.startsWith(path.join('garages', a.garage.id))).sort();
    const before = all();
    for (const [i, createdAt] of ['../../.', '../../../../x', '..', 5].entries()) {
      await s.push(a, { t: 'media', k: `bad${i}`, d: { id: `bad${i}`, kind: 'photo', mime: 'image/jpeg', createdAt } });
      assert.equal((await s.call(`/api/media/bad${i}/blob`, { token: a.token, body: jpeg(3) })).status, 200);
      assert.equal((await s.call(`/api/media/bad${i}/blob`, { token: a.token })).status, 200);
      await s.push(a, { t: 'media', k: `pdf${i}`, d: { id: `pdf${i}`, kind: 'pdf', mime: 'application/pdf', name: '../../../x.pdf', ownerType: 'invoice', createdAt } });
      assert.equal((await s.call(`/api/media/pdf${i}/blob`, { token: a.token, body: jpeg(3), headers: { 'Content-Type': 'application/pdf' } })).status, 200);
    }
    assert.deepEqual(all(), before);
  });

  it('only the app’s own origin reads the answers; health and readiness are open', async () => {
    const pre = await s.call('/api/sync/push', { method: 'OPTIONS', headers: { Origin: 'https://app.example' } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), 'https://app.example');
    assert.equal((await s.call('/api/sync/push', { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } })).status, 403);
    const no = await s.call('/api/status', { headers: { Origin: 'https://evil.example' } });
    assert.equal(no.headers.get('access-control-allow-origin'), null);
    const lost = await s.call('/api/status', { headers: { Origin: 'https://app.example' } });
    assert.equal(lost.headers.get('access-control-allow-origin'), 'https://app.example', 'the app reads its refusal too');
    assert.equal((await s.ok('/api/health')).api, 1);
    assert.equal((await s.ok('/api/ready')).ok, true);
  });

  it('the log has no person’s words, names, keys', () => {
    const all = s.logs.join('\n');
    for (const w of ['AAA', 'BBB', 'Workshop', 'owner.a', 'Phone', a.token, b.token]) assert.ok(!all.includes(w), w);
  });
});
