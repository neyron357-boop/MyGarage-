import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createAccounts, refuse } from '../src/cloud/accounts.mjs';
import { createBodies } from '../src/cloud/bodies.mjs';
import { openControl } from '../src/cloud/control.mjs';
import { garageDir } from '../src/cloud/garages.mjs';
import { wideOf } from '../src/cloud/limits.mjs';
import { createPasswords } from '../src/cloud/passwords.mjs';
import { routeOf } from '../src/cloud/policy.mjs';
import { createTurns } from '../src/cloud/turns.mjs';
import { createOwner } from '../src/owner.mjs';
import { openStore } from '../src/store.mjs';
import { cleanDir, held, jpeg, PASSWORD, raw, shaOf, sleep, startCloud, tmpDir } from '../test-help/cloud.mjs';

/* What two checks of the commercial server found: each fault once more, as it was made then. */

const run = promisify(execFile);
const AT = '2026-11-25T08:00:00.000Z';
const CLI = fileURLToPath(new URL('../src/cloud/cli.mjs', import.meta.url));
const MAIN = fileURLToPath(new URL('../src/cloud/main.mjs', import.meta.url));
const NODE = ['--disable-warning=ExperimentalWarning'];
const order = (k, n) => ({ t: 'orders', k, d: { id: k, number: n, stage: 'in_progress', createdAt: AT } });
const note = (k, more = {}) => ({ t: 'notes', k, d: { id: k, orderId: 'o1', kind: 'text', text: k, createdAt: AT, ...more } });

async function within(fn, over) {
  const dir = tmpDir();
  const open = [];
  const start = async (o = over) => {
    const s = await startCloud(dir, o);
    open.push(s);
    return s;
  };
  try {
    await fn(start, dir);
  } finally {
    for (const s of open) await s.stop();
    cleanDir(dir);
  }
}
const cli = (dir, ...a) => execFileSync(process.execPath, [...NODE, CLI, ...a], { env: { ...process.env, DATA_DIR: dir }, stdio: ['ignore', 'pipe', 'pipe'] }).toString();

describe('a mechanic and what is not his', () => {
  const dir = tmpDir();
  let s;
  let owner;
  let mech;
  const receipt = jpeg(7, 900);
  const media = (id, slot, bytes, more = {}) => ({ t: 'media', k: id, d: { id, ownerType: 'order', ownerId: 'o1', slot, kind: 'photo', mime: 'image/jpeg', size: bytes.length, sha256: shaOf(bytes), locked: false, createdAt: AT, ...more } });
  const view = async (who) => new Map((await s.pull(who)).changes.map((c) => [c.k, c.d]));
  before(async () => {
    s = await startCloud(dir);
    owner = await s.signUp('owner.one');
    await s.ok('/api/sync/replace', { token: owner.token, body: { keys: {}, counters: [] } });
    mech = await s.member(owner, 'mechanic', 'mech.one');
    await s.push(owner, order('o1', 501), media('receipt-1', 'receipt', receipt, { ownerType: 'expense', ownerId: 'e1' }), media('ph1', 'front', jpeg(1)));
    await s.call('/api/media/receipt-1/blob', { token: owner.token, body: receipt });
    await s.call('/api/media/ph1/blob', { token: owner.token, body: jpeg(1) });
  });
  after(async () => {
    await s.stop();
    cleanDir(dir);
  });

  it('an address two readers would read differently is no address; a device only named in it opens nothing', async () => {
    assert.equal(routeOf('/api/media/a/blob?x=1#&k=1'), null);
    const at = '/api/media/receipt-1/blob';
    const auth = { Authorization: `Bearer ${mech.token}` };
    for (const q of [`${at}?x=1#&k=1&d=${owner.deviceId}`, `${at}#?k=1&d=${owner.deviceId}`]) {
      assert.equal((await raw(s.base, { path: q, headers: auth })).status, 404, q);
      assert.equal((await raw(s.base, { path: '/api/via', headers: { ...auth, 'X-Path': q } })).status, 400, q);
    }
    for (const q of [`${at}?k=1&d=${owner.deviceId}`, `${at}?k=${mech.mediaKey}&d=${owner.deviceId}`, `${at}?k=&d=${owner.deviceId}&k=${owner.mediaKey}`]) {
      assert.equal((await raw(s.base, { path: q, headers: auth })).status, 401, q);
      assert.equal((await raw(s.base, { path: '/api/via', headers: { ...auth, 'X-Path': q } })).status, 401, q);
    }
    assert.equal((await raw(s.base, { path: `${at}?k=${owner.mediaKey}&d=${owner.deviceId}` })).status, 200);
  });

  it('is told neither the ids of what he may not see nor which device is the main one', async () => {
    const r = await s.pull(mech);
    assert.ok(!r.text.includes('receipt-1'));
    for (const x of [r, await s.ok('/api/status', { token: mech.token }), mech]) assert.ok(!JSON.stringify(x.main).includes(owner.deviceId));
    // What he had and is his no more leaves his device: another kind now, deleted, gone with the data replaced.
    await s.push(owner, note('n1'), note('n2'), note('n3'));
    assert.ok((await view(mech)).get('n1'));
    await s.push(owner, note('n1', { said: { by: 'supplier' } }), { t: 'notes', k: 'n2', d: null });
    let v = await view(mech);
    assert.equal(v.get('n1'), null);
    assert.equal(v.get('n2'), null);
    await s.push(owner, note('hidden-1', { said: { by: 'supplier' } }));
    await s.push(owner, { t: 'notes', k: 'hidden-1', d: null });
    await s.ok('/api/sync/replace', { token: owner.token, body: { keys: { orders: ['o1'], media: ['receipt-1', 'ph1'] }, counters: [] } });
    v = await view(mech);
    assert.equal(v.get('n3'), null);
    assert.ok(v.has('n3') && !v.has('hidden-1'));
  });

  it('puts no small picture to somebody else’s photo; to his own he does', async () => {
    for (const size of ['thumb', 'card']) assert.equal((await s.call(`/api/media/ph1/${size}`, { token: mech.token, body: jpeg(9) })).status, 403, size);
    assert.equal((await s.call('/api/media/ph1/blob', { token: mech.token, body: jpeg(1) })).status, 200, 'the same bytes again');
    await s.push(mech, note('mine-1', { kind: 'photo', mediaId: 'pm1' }), media('pm1', 'photo', jpeg(3), { ownerType: 'note', ownerId: 'mine-1' }));
    for (const [size, b] of [['blob', jpeg(3)], ['thumb', jpeg(4)]]) assert.equal((await s.call(`/api/media/pm1/${size}`, { token: mech.token, body: b })).status, 200, size);
  });

  it('puts his own note right: the sum and the phone in it stay', async () => {
    const stored = () => s.cloud.garages.get(owner.garage.id).store.record('notes', 'mine-2').text;
    await s.push(mech, note('mine-2', { text: 'Shop asks 300 AED for pds, call 0501234567' }));
    const see = (await view(mech)).get('mine-2');
    assert.equal(see.text, 'Shop asks ••• for pds, call •••');
    await s.push(mech, { t: 'notes', k: 'mine-2', d: { ...see, text: 'The shop asks ••• for pads, call ••• ok' } });
    assert.equal(stored(), 'The shop asks 300 AED for pads, call 0501234567 ok');
    // One blot taken out: which — cannot be told; the text stays, his device has it again.
    const { rev } = await s.push(mech, { t: 'notes', k: 'mine-2', d: { ...see, text: 'call •••' } });
    assert.equal(stored(), 'The shop asks 300 AED for pads, call 0501234567 ok');
    assert.equal((await s.pull(mech, rev - 1)).changes.find((c) => c.k === 'mine-2').d.text, 'The shop asks ••• for pads, call ••• ok');
    await s.push(mech, { t: 'notes', k: 'mine-2', d: { ...see, text: 'pads done' } });
    assert.equal(stored(), 'pads done');
  });

  it('a customer’s words of WhatsApp, written down by the app, are not shown to him', async () => {
    await s.push(owner, note('wa-1', { text: 'WhatsApp: my friend said it is cheaper' }));
    await s.push(mech, note('wa-2', { text: 'WhatsApp: asked the boss' }));
    const v = await view(mech);
    assert.ok(!v.has('wa-1'));
    assert.ok(v.get('wa-2'), 'what he wrote himself is his');
  });

  it('a fault of the server’s own is said without its words; a body that is no object — 400', async () => {
    for (const [who, p] of [[mech, '/api/sync/push'], [mech, '/api/scanners/heartbeat'], [owner, '/api/push/subscribe'], [owner, '/api/client/page']]) for (const body of ['null', ' [1]', '5', '"x"']) {
      const r = await raw(s.base, { path: p, method: 'POST', headers: { 'X-Sync': '2', Authorization: `Bearer ${who.token}` }, body });
      assert.equal(r.status, 400, `${p} ${body}`);
      assert.equal(JSON.parse(r.body).code, 'bad_json');
    }
    const g = s.cloud.garages.get(owner.garage.id);
    const was = g.push.publicKey;
    g.push.publicKey = () => {
      throw new Error('unable to open /data/secret/garage.db');
    };
    try {
      const r = await s.ask('/api/push/key', { token: owner.token });
      assert.equal(r.status, 500);
      assert.deepEqual(JSON.parse(r.text), { ok: false, code: 'error', error: 'error' });
      assert.ok(s.logs.some((l) => l.includes('unable to open')), 'the log has them');
    } finally {
      g.push.publicKey = was;
    }
  });
});

describe('what was begun before', () => {
  it('a person let go or a device cut off finishes nothing of the accounts', () =>
    within(async (start) => {
      const s = await start();
      const a = await s.signUp('owner.a');
      const second = await s.member(a, 'owner', 'second.a');
      const admin = await s.member(a, 'admin', 'admin.a');
      const late = [
        held(s.base, '/api/account/invite', { token: second.token, body: { role: 'owner' } }),
        held(s.base, '/api/account/members/role', { token: second.token, body: { user: a.user.id, role: 'mechanic' } }),
        held(s.base, '/api/account/members/revoke', { token: second.token, body: { user: admin.user.id } }),
        held(s.base, '/api/account/device-code', { token: admin.token }),
        held(s.base, '/api/account/password', { token: admin.token, body: { old: PASSWORD, password: 'the thief’s own 1' } }),
      ];
      await sleep(100);
      await s.ok('/api/account/members/revoke', { token: a.token, body: { user: second.user.id } });
      await s.ok('/api/account/devices/revoke', { token: a.token, body: { device: admin.deviceId } });
      for (const h of late) assert.equal((await h.finish()).status, 401);
      assert.equal((await s.ok('/api/account/me', { token: a.token })).role, 'owner');
      assert.equal((await s.ok('/api/account/login', { body: { login: 'admin.a', password: PASSWORD } })).role, 'admin');
    }));

  it('a sign-in by the old password while it is being changed, a password changed by a device cut off meanwhile', () =>
    within(async (start) => {
      // (each password is counted only when it is let go on)
      const real = createPasswords({ N: 1024 });
      let gate;
      const passwords = {
        hash: async (...a) => {
          const h = await real.hash(...a);
          if (gate?.at === 'hash') await gate.wait;
          return h;
        },
        verify: async (...a) => {
          const v = await real.verify(...a);
          if (gate?.at === 'verify') await gate.wait;
          return v;
        },
      };
      const shut = (at) => {
        let go;
        const g = { at, wait: new Promise((r) => (go = r)) };
        gate = g;
        return () => {
          if (gate === g) gate = undefined;
          go();
        };
      };
      const s = await start({ accounts: (o) => createAccounts({ ...o, passwords, limits: { address: { max: 1000 }, pair: { max: 1000 }, signup: { max: 1000 } } }) });
      const a = await s.signUp('owner.a');
      const b = await s.signUp('owner.b');
      const { code } = await s.ok('/api/account/invite', { token: b.token, body: { role: 'mechanic' } });
      let go = shut('verify');
      const old = [
        s.ask('/api/account/login', { body: { login: 'owner.a', password: PASSWORD } }),
        s.ask('/api/account/join', { body: { code, login: 'owner.a', password: PASSWORD, name: 'x' } }),
        s.ask('/api/account/register', { body: { garageName: 'G', country: 'KZ', name: 'N', login: 'owner.a', password: PASSWORD } }),
      ];
      await sleep(100);
      gate = undefined;
      await s.ok('/api/account/password', { token: a.token, body: { old: PASSWORD, password: 'a new one 22' } });
      go();
      for (const r of await Promise.all(old)) assert.equal(r.code, 'wrong_login');
      assert.equal(s.cloud.control.devicesOfUser(a.user.id).length, 1);

      const thief = await s.ok('/api/account/login', { body: { login: 'owner.a', password: 'a new one 22' } });
      go = shut('hash');
      const late = s.ask('/api/account/password', { token: thief.token, body: { old: 'a new one 22', password: 'not his now 3' } });
      await sleep(100);
      await s.ok('/api/account/devices/revoke', { token: a.token, body: { device: thief.deviceId } });
      go();
      assert.equal((await late).status, 401);
      assert.equal((await s.ask('/api/status', { token: a.token })).status, 200);
      await s.ok('/api/account/login', { body: { login: 'owner.a', password: 'a new one 22' } });
    }));

  it('a write whose garage is suspended before its body is whole is not written', () =>
    within(async (start) => {
      const s = await start();
      const a = await s.signUp('owner.a');
      const late = held(s.base, '/api/sync/push', { token: a.token, body: { changes: [order('late', 500)] } });
      const url = new URL(s.base);
      const { request } = await import('node:http');
      const file = new Promise((done) => {
        const r = request({ host: url.hostname, port: url.port, path: '/api/media/late/blob', method: 'PUT', headers: { Authorization: `Bearer ${a.token}`, 'Content-Type': 'image/jpeg', 'Content-Length': 400 } }, (res) => {
          res.resume();
          done(res.statusCode);
        });
        r.write(jpeg(1).subarray(0, 100));
        setTimeout(() => r.end(jpeg(1).subarray(100)), 250);
      });
      await sleep(100);
      s.cloud.control.setState('suspended', a.garage.id);
      const r = await late.finish();
      assert.equal(r.status, 403);
      assert.equal(r.code, 'suspended');
      assert.equal(await file, 403);
      const { store } = s.cloud.garages.get(a.garage.id);
      assert.equal(store.record('orders', 'late'), undefined);
      assert.equal(store.file('late', 'blob'), undefined);
    }));
});

describe('the memory and the time of others', () => {
  it('a stranger without a link sends no large body, and shuts no page of anybody’s', () =>
    within(async (start) => {
      const s = await start({ limits: { links: { max: 1000 } } });
      const b = await s.signUp('owner.b');
      const own = await s.ok('/api/owner', { token: b.token, body: { do: 'make' } });
      const size = 13 * 1024 * 1024;
      const big = Array.from({ length: 12 }, () => held(s.base, '/api/m', { body: { k: 'x'.repeat(16), do: 'proof' }, size, sent: 200_000 }));
      for (const h of big) {
        const r = await h.done;
        assert.ok(r.status === 404 || r.status === 503, String(r.status));
        h.drop();
      }
      // (the first words alone, without end: counted by the address, and by each way in apart)
      const many = Array.from({ length: 30 }, () => held(s.base, '/api/m', { size, sent: 60_000 }));
      await sleep(300);
      assert.equal((await s.ask('/api/o', { body: { k: own.link.key, v: 'copy-0001', do: 'feed' } })).status, 200);
      assert.equal((await s.ask('/api/account/me', { token: b.token })).status, 200);
      for (const h of many) h.drop();
    }));

  it('a mechanic’s photo by his link is taken whole', () =>
    within(async (start) => {
      const s = await start();
      const a = await s.signUp('owner.a');
      await s.push(a, { t: 'employees', k: 'e1', d: { id: 'e1', name: 'Timur', role: 'mechanic', active: true } });
      const { link } = await s.ok('/api/parts', { token: a.token, body: { do: 'myLink', employee: 'e1', op: 'operation-1' } });
      const r = await s.ask('/api/m', { body: { k: link.key, do: 'view', data: 'x'.repeat(3_000_000) } });
      assert.equal(r.status, 200);
      // (the key not where the page puts it: nobody knows whose it is)
      assert.equal((await s.ask('/api/m', { body: { do: 'view', data: 'x'.repeat(300_000), k: link.key } })).code, 'no_link');
    }));

  it('one device holds only so much at a time, a mechanic’s — far less; the others go on', () =>
    within(async (start) => {
      const s = await start();
      const a = await s.signUp('owner.a');
      const m = await s.member(a, 'mechanic', 'mech.a');
      const b = await s.signUp('owner.b');
      const MB = 1024 * 1024;
      assert.equal((await held(s.base, '/api/sync/push', { token: m.token, size: 64 * MB, sent: 1000 }).done).status, 413);
      const his = Array.from({ length: 5 }, () => held(s.base, '/api/sync/push', { token: m.token, size: 4 * MB, sent: 1000 }));
      const first = await Promise.race(his.map((h) => h.done));
      assert.equal(first.status, 503);
      assert.equal(first.code, 'busy');
      const mine = Array.from({ length: 2 }, () => held(s.base, '/api/sync/push', { token: a.token, size: 30 * MB, sent: 1000 }));
      assert.equal((await Promise.race(mine.map((h) => h.done))).code, 'busy');
      assert.equal((await s.push(b, order('o1', 500))).status, 200);
      for (const h of [...his, ...mine]) h.drop();
      await sleep(100);
      assert.equal((await s.push(a, order('o1', 500))).status, 200, 'let go — there is room again');
      assert.equal((await s.push(m, note('n1'))).status, 200);
    }));

  it('a body that stands still or only drips is cut off', async () => {
    const { createServer } = await import('node:http');
    for (const o of [{ stallMs: 60 }, { stallMs: 10_000, graceMs: 60, perSecond: 1_000_000 }]) {
      const bodies = createBodies({ refuse, everyMs: 20, ...o });
      let said;
      const server = createServer((req) => void bodies.read(req, { max: 1e6, admit: () => [['data', 'g']] }).then(() => (said = 'read'), () => (said = 'cut')));
      await new Promise((r) => server.listen(0, '127.0.0.1', r));
      const h = held(`http://127.0.0.1:${server.address().port}`, '/', { size: 1000, sent: 10 });
      assert.equal((await h.done).status, 0);
      assert.equal(said, 'cut');
      assert.equal(bodies.held('data'), 0, 'nothing of it is counted any more');
      server.close();
    }
  });

  it('signing in by too many at once: a word for a program', () =>
    within(async (start) => {
      const s = await start({ accounts: (o) => createAccounts({ ...o, passwords: createPasswords({ N: 1024, lanes: 1, queue: 1 }), limits: { address: { max: 1000 } } }) });
      const r = await Promise.all(Array.from({ length: 12 }, (_, i) => s.ask('/api/account/login', { body: { login: `nobody.${i}`, password: 'wrong wrong' } })));
      const no = r.filter((x) => x.status === 503);
      assert.ok(no.length);
      for (const x of no) assert.equal(x.code, 'busy');
      assert.ok(Number(no[0].headers.get('retry-after')) > 0);
    }));

  it('wrong passwords from everywhere never shut a login; one large network is one', () =>
    within(
      async (start) => {
        const s = await start();
        const install = s.install();
        await s.signUp('owner.b', { install });
        const login = (from, password, more = {}) => s.ask('/api/account/login', { headers: { 'X-Forwarded-For': from }, body: { login: 'owner.b', password, ...more } });
        const tries = [];
        for (let a = 0; a < 20; a++) for (let i = 0; i < 2; i++) tries.push((await login(`2001:db8:0:${a + 1}::1`, 'wrong wrong')).status);
        assert.equal(tries.filter((x) => x === 401).length, 10, 'twenty /64 of one /48: ten tries, as one address');
        for (let a = 0; a < 12; a++) for (let i = 0; i < 10; i++) await login(`198.51.100.${a + 1}`, 'wrong wrong');
        assert.equal((await login('198.51.100.90', 'wrong wrong')).status, 401);
        assert.equal((await login('198.51.100.90', 'wrong wrong')).status, 401);
        assert.equal((await login('198.51.100.90', 'wrong wrong')).status, 401);
        assert.equal((await login('198.51.100.90', 'wrong wrong')).status, 429, 'a new place has three tries now, not ten');
        assert.equal((await login('203.0.113.9', PASSWORD)).status, 200, 'the right one from a new place');
        for (let i = 0; i < 5; i++) assert.equal((await login('203.0.113.10', 'wrong wrong', { install })).status, 401);
        assert.equal((await login('203.0.113.10', PASSWORD, { install })).status, 200, 'his own phone — as ever');
        assert.equal(wideOf('2001:db8:1:2::/64'), '2001:db8:1::/48');
        assert.equal(wideOf('10.0.0.1'), '10.0.0.1');
      },
      { env: { TRUST_PROXY: '1' } },
    ));
});

describe('a garage made, lost, brought back', () => {
  it('the same registration sent again is the same garage', () =>
    within(async (start) => {
      const s = await start();
      const words = { garageName: 'Example Auto', install: s.install() };
      const a = await s.signUp('owner.a', words);
      const again = await s.signUp('owner.a', words);
      assert.equal(again.garage.id, a.garage.id);
      assert.equal(again.rejoined, true);
      assert.equal((await s.ok('/api/account/me', { token: again.token })).garages.length, 1);
      assert.equal((await s.ask('/api/account/register', { body: { garageName: 'Example Auto', country: 'KZ', name: 'N', login: 'owner.a', password: 'not the one 1' } })).code, 'login_taken');
      assert.notEqual((await s.signUp('owner.a', { garageName: 'Second Auto' })).garage.id, a.garage.id, 'another name — another garage');
    }));

  it('owner-code on the garage’s main phone: the same person, the same main device', () =>
    within(async (start, dir) => {
      const s = await start();
      const install = s.install();
      const a = await s.signUp('owner.a', { install });
      await s.ok('/api/sync/replace', { token: a.token, body: { keys: {}, counters: [] } });
      const codeOf = (...more) => /: ([\d ]{16,})$/m.exec(cli(dir, 'owner-code', a.garage.id, ...more))[1];
      const back = await s.ok('/api/pair', { body: { code: codeOf(), name: 'Phone', install } });
      assert.equal(back.rejoined, true);
      assert.equal(back.main.id, back.deviceId);
      assert.equal((await s.ok('/api/account/me', { token: back.token })).user.id, a.user.id);
      assert.equal((await s.ask('/api/status', { token: a.token })).status, 401);
      const more = await s.ok('/api/pair', { body: { code: codeOf('--new'), name: 'Partner' } });
      assert.notEqual((await s.ok('/api/account/me', { token: more.token })).user.id, a.user.id);
      assert.throws(() => codeOf(), /several owners/);
      assert.match(codeOf('--user', a.user.id), /\d/);
    }));

  const backups = (dir, id) => path.join(garageDir(dir, id), 'Резервные копии');
  const base = (dir, id) => path.join(garageDir(dir, id), 'Служебное', 'garage.db');

  for (const how of ['by hand', 'by the command line'])
    it(`its base brought back from a copy ${how}: no change is passed by, the later photos are found, the devices are told`, () =>
      within(async (start, dir) => {
        let s = await start();
        const a = await s.signUp('owner.a');
        const pc = await s.ok('/api/account/login', { body: { login: 'owner.a', password: PASSWORD, install: s.install() } });
        const id = a.garage.id;
        await s.push(a, order('o1', 501), note('before'));
        while (s.cloud.garages.backupNext());
        await s.push(a, note('after-1'), note('after-2'), note('after-3'), note('after-4'));
        await s.call('/api/media/ph1/blob', { token: a.token, body: jpeg(5) });
        await s.call('/api/media/ph1/thumb', { token: a.token, body: jpeg(6) });
        const { cursor, epoch } = await s.pull(pc);
        assert.equal(epoch, 0);
        await s.stop();
        if (how === 'by hand') {
          for (const x of ['', '-wal', '-shm']) fs.rmSync(base(dir, id) + x, { force: true });
          fs.copyFileSync(path.join(backups(dir, id), fs.readdirSync(backups(dir, id))[0]), base(dir, id));
        } else {
          const said = cli(dir, 'restore', id);
          assert.match(said, /2 later files/);
          assert.ok(fs.readdirSync(path.dirname(base(dir, id))).some((f) => /^garage-before-.*\.db$/.test(f)), 'what was there is set aside');
        }
        s = await start();
        const st = await s.ok('/api/status', { token: a.token });
        assert.equal(st.epoch, 1);
        assert.ok(st.rev > cursor);
        await s.push(a, note('new'));
        const r = await s.pull(pc, cursor);
        assert.ok(r.changes.some((c) => c.k === 'new'), 'the other device hears of it from where it stood');
        assert.equal(r.epoch, 1);
        const photo = await s.call('/api/media/ph1/blob', { token: a.token });
        assert.equal(photo.status, 200);
        assert.equal(Buffer.from(await photo.arrayBuffer()).at(-1), 5);
        assert.equal((await s.call('/api/media/ph1/thumb', { token: a.token })).status, 200);
        // What a device holds and the server lacks goes up as copies: nothing newer is overridden.
        await s.ok('/api/sync/push', { token: pc.token, body: { changes: [{ ...note('after-1'), c: 1 }, { ...note('new', { text: 'old words' }), c: 1 }] } });
        const { store } = s.cloud.garages.get(id);
        assert.ok(store.record('notes', 'after-1'));
        assert.equal(store.record('notes', 'new').text, 'new');
        await s.stop();
        // Started again: it is not «brought back» once more, its numbers only go up.
        s = await start();
        const last = await s.ok('/api/status', { token: a.token });
        assert.equal(last.epoch, 1);
        assert.ok(last.rev >= st.rev);
      }));

  it('the command line brings nothing back beside a running server, nor from a copy that is not there', async () => {
    const dir = tmpDir();
    const env = { ...process.env, DATA_DIR: dir, PORT: '0' };
    try {
      const id = /garage: (\S+)/.exec(cli(dir, 'create-garage', '--name', 'Example', '--country', 'KZ'))[1];
      assert.throws(() => cli(dir, 'restore', id), /no whole copy/);
      assert.throws(() => cli(dir, 'restore', id, '--day', '../x'), /YYYY/);
      const { lockDataDir } = await import('../src/cloud/control.mjs');
      const unlock = lockDataDir(dir);
      assert.throws(() => cli(dir, 'restore', id), /another server/);
      assert.throws(() => cli(dir, 'restore-control'), /another server/);
      unlock();
      // The control base lost: the server does not begin an empty one in its place.
      fs.mkdirSync(garageDir(dir, id), { recursive: true });
      for (const x of ['', '-wal', '-shm']) fs.rmSync(path.join(dir, 'control', `control.db${x}`), { force: true });
      for (const again of [1, 2]) await assert.rejects(run(process.execPath, [...NODE, MAIN], { env }), (e) => e.code === 1 && /control base is not here/.test(e.stdout), String(again));
      assert.throws(() => cli(dir, 'list'), /control base is not here/);
      assert.ok(!fs.existsSync(path.join(dir, 'control', 'control.db')));
    } finally {
      cleanDir(dir);
    }
  });

  it('a lost or empty control base is not begun anew while there are garages; it is brought back from its copy', () =>
    within(async (start, dir) => {
      let s = await start();
      const a = await s.signUp('owner.a');
      await s.push(a, order('o1', 501));
      while (s.cloud.garages.backupNext());
      const rev = (await s.push(a, note('n1'))).rev;
      await s.stop();
      const file = path.join(dir, 'control', 'control.db');
      for (const x of ['', '-wal', '-shm']) fs.rmSync(file + x, { force: true });
      assert.throws(() => openControl(dir), /not here/);
      fs.writeFileSync(file, '');
      assert.throws(() => openControl(dir), /not here/);
      // (one with its tables made and nothing in it)
      const other = tmpDir();
      openControl(other).close();
      fs.copyFileSync(path.join(other, 'control', 'control.db'), file);
      cleanDir(other);
      assert.throws(() => openControl(dir), /not here/);
      assert.match(cli(dir, 'restore-control'), /1 garages/);
      s = await start();
      const st = await s.ok('/api/status', { token: a.token });
      assert.ok(st.rev > rev, 'how far the garage went since that copy is not known: its numbers go on with a gap');
      assert.equal(st.epoch, 1);
      await s.stop();
      // Said by hand — a new one is begun.
      for (const x of ['', '-wal', '-shm']) fs.rmSync(file + x, { force: true });
      openControl(dir, { fresh: true }).close();
    }));

  it('a server with no garages yet starts again, its copies are no reason not to', () =>
    within(async (start) => {
      let s = await start();
      while (s.cloud.garages.backupNext());
      await s.stop();
      s = await start();
      assert.equal(s.cloud.control.garages().length, 0);
    }));

  it('an empty file, or another garage’s base, in the place of its own: 503, not an empty garage', () =>
    within(async (start, dir) => {
      let s = await start();
      const a = await s.signUp('owner.a');
      const b = await s.signUp('owner.b');
      await s.push(a, order('o1', 501));
      await s.stop();
      const file = base(dir, a.garage.id);
      const db = new DatabaseSync(file);
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      db.close();
      const good = fs.readFileSync(file);
      const lost = async (why) => {
        s = await start();
        const r = await s.ask('/api/status', { token: a.token });
        assert.equal(r.status, 503, why);
        assert.equal((await s.ask('/api/account/login', { body: { login: 'owner.a', password: PASSWORD } })).code, 'unavailable', why);
        await s.stop();
      };
      for (const x of ['-wal', '-shm']) fs.rmSync(file + x, { force: true });
      fs.writeFileSync(file, '');
      fs.writeFileSync(path.join(path.dirname(file), 'garage-old.db'), 'x');
      await lost('0 bytes');
      await lost('and once more');
      fs.rmSync(file, { force: true });
      // A base of an empty garage, of nobody’s.
      const other = tmpDir();
      openStore(other).close();
      fs.copyFileSync(path.join(other, 'Служебное', 'garage.db'), file);
      cleanDir(other);
      await lost('a base just begun');
      for (const x of ['', '-wal', '-shm']) fs.rmSync(file + x, { force: true });
      fs.copyFileSync(base(dir, b.garage.id), file);
      await lost('another garage’s');
      for (const x of ['', '-wal', '-shm']) fs.rmSync(file + x, { force: true });
      fs.writeFileSync(file, good);
      s = await start();
      assert.equal((await s.ok('/api/status', { token: a.token })).byTable.orders, 1);
    }));

  it('the change numbers of a base never fall below where they were raised to, a refused batch or not', () => {
    const dir = tmpDir();
    const store = openStore(dir);
    try {
      store.raiseRev(1000);
      assert.equal(store.push('d', [note('n1')]), 1001);
      assert.throws(() => store.push('d', [note('n2'), { t: '!', k: 'x', d: {} }]));
      assert.equal(store.lastRev(), 1001);
      store.raiseRev(2000);
      assert.throws(() => store.push('d', [{ t: '!', k: 'x', d: {} }]));
      assert.equal(store.push('d', [note('n2')]), 2001);
    } finally {
      store.close();
      cleanDir(dir);
    }
  });
});

describe('the owner’s money page among hundreds of garages', () => {
  const day = (n) => new Date(Date.parse(AT) + n * 60_000).toISOString();
  const expense = (id, x = {}) => [
    { t: 'expenses', k: id, d: { id, date: '2026-11-25', categoryId: 'cat1', amountFils: 12_600, vatFils: 600, method: 'cash', vendor: 'Example Parts', createdAt: day(0), ...x } },
    { t: 'cashMovements', k: `mv-${id}`, d: { id: `mv-${id}`, at: day(0), direction: 'out', amountFils: 12_600, reason: 'expense', expenseId: id } },
  ];

  it('is held only while it is open or a phone is told; what was written meanwhile is there, and is no news', async () => {
    const dir = tmpDir();
    const store = openStore(dir);
    let clock = Date.parse('2026-11-25T12:00:00.000Z');
    const sent = [];
    const turns = [];
    const push = { publicKey: () => 'k', deliver: async (_sub, m) => (sent.push(m), { ok: true }) };
    const owner = createOwner({ store, push, page: 'https://app.example/owner/', now: () => clock, every: 3_600_000, lazy: true, turn: (fn) => turns.push(fn) });
    try {
      owner.start();
      store.push('d', expense('e1'));
      const { link } = owner.manage({ do: 'make' });
      assert.ok(owner.held());
      owner.tick();
      assert.ok(owner.held(), 'just made — it may be opened now');
      clock += 3 * 60_000;
      owner.tick();
      assert.ok(!owner.held(), 'nobody opened it');
      store.push('d', expense('e2'));
      await sleep(20);
      owner.tick();
      assert.ok(!owner.held() && !turns.length, 'a write does not make it');
      const ask = (b) => owner.ask({ k: link.key, v: 'copy-0001', ...b });
      const feed = await ask({ do: 'feed' });
      assert.equal(Object.values(feed.ops).flat().length, 2);
      clock += 3 * 60_000;
      owner.tick();
      store.push('d', expense('e3'));
      // A phone takes the notifications from now on: of what is written from now on.
      const ecdh = (await import('node:crypto')).createECDH('prime256v1');
      ecdh.generateKeys();
      await ask({ do: 'sub', sub: { endpoint: 'https://web.push.apple.com/x', keys: { p256dh: ecdh.getPublicKey('base64url'), auth: Buffer.alloc(16, 1).toString('base64url') } } });
      const later = async (ms) => {
        clock += ms;
        owner.look();
        await owner.pump();
      };
      await later(60_000);
      await later(20 * 60_000);
      assert.equal(sent.length, 0);
      owner.tick();
      assert.ok(owner.held(), 'a phone waits for the news');
      store.push('d', expense('e4'));
      await later(1000);
      await later(20 * 60_000);
      assert.equal(sent.length, 1);
    } finally {
      owner.stop();
      assert.ok(!owner.held());
      store.close();
      cleanDir(dir);
    }
  });

  it('a garage of the server holds none after a page is closed', () =>
    within(async (start) => {
      const s = await start();
      const a = await s.signUp('owner.a');
      await s.push(a, ...expense('e1'));
      const { link } = await s.ok('/api/owner', { token: a.token, body: { do: 'make' } });
      assert.equal((await s.ask('/api/o', { body: { k: link.key, v: 'copy-0001', do: 'feed' } })).status, 200);
      // The server is stopped while the page waits for news: answered at once, not waited for.
      const { ver } = await s.ok('/api/o', { body: { k: link.key, v: 'copy-0001', do: 'feed' } });
      const waits = s.ask('/api/o', { body: { k: link.key, v: 'copy-0001', do: 'feed', ver, wait: 1 } });
      await sleep(100);
      const t = Date.now();
      await Promise.all([s.cloud.stop(10_000), waits]);
      assert.ok(Date.now() - t < 5000);
      const again = await start();
      assert.match((await again.ok('/api/o', { body: { k: link.key, v: 'copy-0001', do: 'feed' } })).text, /Example Parts/);
    }));

  it('heavy work goes a piece at a time, with a breath three times as long', async () => {
    const turns = createTurns({ least: 1 });
    const at = [];
    const busy = (ms) => {
      const t = performance.now();
      at.push(t);
      while (performance.now() - t < ms);
    };
    for (let i = 0; i < 3; i++) turns.add(() => busy(20));
    for (const end = Date.now() + 3000; at.length < 3 && Date.now() < end; ) await sleep(10);
    assert.equal(at.length, 3);
    for (const i of [1, 2]) assert.ok(at[i] - at[i - 1] >= 75, `${at[i] - at[i - 1]}`);
    turns.add(() => at.push(0));
    turns.stop();
    await sleep(100);
    assert.equal(at.length, 3, 'stopped: nothing more is begun');
  });
});
