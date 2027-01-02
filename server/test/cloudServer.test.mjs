import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { loadCloudConfig } from '../src/cloud/config.mjs';
import { GARAGE_ID, lockDataDir, MIGRATIONS, openControl } from '../src/cloud/control.mjs';
import { garageDir, scope } from '../src/cloud/garages.mjs';
import { cleanDir, jpeg, PASSWORD, startCloud, tmpDir } from '../test-help/cloud.mjs';

/* The server as a process: started again, a garage of it broken, suspended, copied; its settings and its command line. */

const run = promisify(execFile);
const AT = '2026-11-25T08:00:00.000Z';
const order = (n = 501) => ({ t: 'orders', k: 'o1', d: { id: 'o1', number: n, stage: 'in_progress', createdAt: AT } });
const CLI = fileURLToPath(new URL('../src/cloud/cli.mjs', import.meta.url));
const MAIN = fileURLToPath(new URL('../src/cloud/main.mjs', import.meta.url));
const NODE = ['--disable-warning=ExperimentalWarning'];

/** A cloud in a folder of its own for the length of a test. */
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
const until = async (ok, ms = 5000) => {
  for (const end = Date.now() + ms; Date.now() < end; ) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.fail('not in time');
};

describe('the server started again', () => {
  it('everybody stays signed in, every link and record is there', () =>
    within(async (start) => {
      let s = await start();
      const a = await s.signUp('owner.a');
      const b = await s.signUp('owner.b');
      const m = await s.member(a, 'mechanic', 'mech.a');
      await s.push(a, order(), { t: 'employees', k: 'e1', d: { id: 'e1', name: 'Timur', role: 'mechanic', active: true } });
      await s.push(b, order());
      await s.call('/api/media/p1/blob', { token: a.token, body: jpeg(5) });
      await s.ok('/api/client/page', { token: a.token, body: { id: 'pageLink01', page: { car: {} }, media: [] } });
      const own = await s.ok('/api/owner', { token: a.token, body: { do: 'make' } });
      const ml = await s.ok('/api/parts', { token: a.token, body: { do: 'myLink', employee: 'e1', op: 'operation-1' } });
      const { code } = await s.ok('/api/account/invite', { token: a.token, body: { role: 'admin' } });
      await s.stop();

      s = await start();
      for (const who of [a, b, m]) assert.equal((await s.ok('/api/status', { token: who.token })).byTable.orders, 1);
      assert.equal((await s.call(`/api/media/p1/blob?d=${a.deviceId}&k=${a.mediaKey}`)).status, 200);
      const pages = async () => {
        assert.equal((await s.ask('/api/c/pageLink01')).status, 200);
        assert.equal((await s.ask('/api/o', { body: { k: own.link.key, v: 'copy-0001', do: 'feed' } })).status, 200);
        assert.equal((await s.ask('/api/m', { body: { k: ml.link.key, do: 'view' } })).need, 'newpin');
      };
      await pages();
      assert.equal((await s.ok('/api/pair', { body: { code, name: 'PC' } })).role, 'admin');
      await s.ok('/api/account/login', { body: { login: 'owner.b', password: PASSWORD } });
      await s.stop();

      // The links' list lost (the control base brought back from an older copy): put together anew from the garages' own.
      const control = openControl(s.config.dataDir);
      control.tx(() => control.garages());
      control.close();
      const db = new DatabaseSync(path.join(s.config.dataDir, 'control', 'control.db'));
      db.exec('DELETE FROM links');
      db.exec(`DELETE FROM devices WHERE id = '${b.deviceId}'`);
      db.close();
      s = await start();
      await pages();
      assert.equal((await s.ask('/api/status', { token: b.token })).status, 401);
      assert.equal(s.cloud.garages.get(b.garage.id).store.devices().find((d) => d.id === b.deviceId).revoked, 1, 'a device nobody knows is cut off in its garage too');
    }));

  it('a garage and its people go through the steps of the control base without a loss, twice too', () =>
    within(async (_start, dir) => {
      let c = openControl(dir);
      const g = c.addGarage('Example', 'KZ');
      const u = c.addUser({ name: 'N', login: 'n.n', pass: 'x' });
      c.addMember(g, u, 'owner');
      c.addDevice({ id: 'd1', tokenHash: 'h1', garage: g, user: u, role: 'owner' });
      c.claimLink('c', 'l1', g);
      const whole = () => JSON.stringify([c.garages(), c.members(g), c.devicesOf(g), c.byLink('c', 'x')]);
      const was = whole();
      assert.equal(c.version(), MIGRATIONS.length);
      c.close();
      // The number lost: the steps run over what is there.
      const db = new DatabaseSync(path.join(dir, 'control', 'control.db'));
      db.exec('PRAGMA user_version = 0');
      db.close();
      c = openControl(dir);
      assert.equal(c.version(), MIGRATIONS.length);
      assert.equal(whole(), was);
      c.close();
      // A step to come; one that breaks off leaves the base as it was.
      assert.throws(() => openControl(dir, { migrations: [...MIGRATIONS, 'CREATE TABLE later (x); INSERT INTO nowhere VALUES (1);'] }));
      c = openControl(dir, { migrations: [...MIGRATIONS, 'CREATE TABLE IF NOT EXISTS later (x);'] });
      assert.equal(c.version(), MIGRATIONS.length + 1);
      assert.equal(whole(), was);
      c.close();
      assert.throws(() => openControl(dir), /newer/, 'an older server does not touch a newer base');
    }));
});

describe('one garage broken', () => {
  it('its base is spoilt: it alone answers 503, its people still sign out; the others work', () =>
    within(async (start, dir) => {
      let s = await start();
      const a = await s.signUp('owner.a');
      const b = await s.signUp('owner.b');
      const second = await s.member(a, 'owner', 'second.a');
      await s.push(b, order());
      await s.stop();
      const file = path.join(garageDir(dir, a.garage.id), 'Служебное', 'garage.db');
      const good = fs.readFileSync(file);
      for (const x of ['-wal', '-shm']) fs.rmSync(file + x, { force: true });
      fs.writeFileSync(file, Buffer.alloc(good.length, 7));
      let t = 0;
      s = await start({ now: () => Date.now() + t });
      assert.equal((await s.ok('/api/ready')).ok, true);
      assert.equal((await s.ok('/api/status', { token: b.token })).byTable.orders, 1);
      const r = await s.ask('/api/status', { token: a.token });
      assert.equal(r.status, 503);
      assert.equal(r.code, 'unavailable');
      assert.ok(!r.text.includes(dir), 'nothing of the inside is said');
      assert.equal((await s.ok('/api/account/me', { token: second.token })).role, 'owner');
      await s.ok('/api/account/members/revoke', { token: a.token, body: { user: second.user.id } });
      assert.equal((await s.ask('/api/status', { token: second.token })).status, 401);
      // Put right: opened at the next try.
      fs.writeFileSync(file, good);
      t += 2 * 60_000;
      assert.equal((await s.ask('/api/status', { token: a.token })).status, 200);
      assert.equal(s.cloud.garages.get(a.garage.id).store.devices().filter((d) => !d.revoked).length, 1, 'whom it did not hear of being let go — cut off now');
    }));

  it('its folder is gone: it is not begun anew as an empty one', () =>
    within(async (start, dir) => {
      let s = await start();
      const a = await s.signUp('owner.a');
      await s.stop();
      fs.renameSync(garageDir(dir, a.garage.id), path.join(dir, 'elsewhere'));
      s = await start();
      assert.equal((await s.ask('/api/account/login', { body: { login: 'owner.a', password: PASSWORD } })).code, 'unavailable');
      assert.ok(!fs.existsSync(garageDir(dir, a.garage.id)));
    }));

  it('a fall in its background work closes it alone; it is opened again', () =>
    within(async (start) => {
      let t = 0;
      const s = await start({ now: () => Date.now() + t });
      const a = await s.signUp('owner.a');
      const b = await s.signUp('owner.b');
      // Whose work it is, is known where it falls: every timer of a garage is begun in its scope.
      const whose = await new Promise((done) => scope.run({ garage: a.garage.id }, () => setTimeout(() => done(scope.getStore().garage), 1)));
      assert.equal(whose, a.garage.id);
      s.cloud.garages.fell(a.garage.id, new Error('fell'));
      s.cloud.garages.fell(a.garage.id, new Error('and once more, late'));
      assert.equal((await s.ask('/api/status', { token: a.token })).status, 503);
      assert.equal((await s.ask('/api/status', { token: b.token })).status, 200);
      t += 2 * 60_000;
      await s.cloud.garages.openAll();
      assert.equal((await s.ask('/api/status', { token: a.token })).status, 200);
    }));

  it('an error thrown in a timer of its own: the process goes on without it; one of nobody’s ends the server', async () => {
    const dir = tmpDir();
    const script = `
      import { createCloud, watchFalls } from ${JSON.stringify(new URL('../src/cloud/server.mjs', import.meta.url).href)};
      import { loadCloudConfig } from ${JSON.stringify(new URL('../src/cloud/config.mjs', import.meta.url).href)};
      const cloud = createCloud({ config: loadCloudConfig({ DATA_DIR: ${JSON.stringify(dir)}, PORT: '0' }), openOne: (id, make) => {
        if (id === process.env.BAD) setTimeout(() => { throw new Error('fell'); }, 5);
        return make(id);
      } });
      watchFalls(cloud, () => {});
      const [x, y] = [cloud.control.addGarage('x', 'KZ'), cloud.control.addGarage('y', 'KZ')];
      process.env.BAD = x;
      await cloud.start();
      await new Promise((r) => setTimeout(r, 100));
      console.log(!!cloud.garages.peek(x), !!cloud.garages.peek(y));
      setTimeout(() => { throw new Error('of nobody'); }, 1);
      setTimeout(() => console.log('still here'), 2000);
    `;
    try {
      await assert.rejects(run(process.execPath, [...NODE, '--input-type=module', '-e', script]), (e) => e.code === 1 && e.stdout.trim() === 'false true');
    } finally {
      cleanDir(dir);
    }
  });

  it('a garage that cannot be made leaves nothing behind', () =>
    within(async (start) => {
      const s = await start({
        openOne() {
          throw new Error('no room on the disk');
        },
      });
      assert.equal((await s.ask('/api/account/register', { body: { garageName: 'G', country: 'KZ', name: 'N', login: 'somebody', password: PASSWORD } })).status, 503);
      assert.equal(s.cloud.control.garages().length, 0);
      assert.equal(s.cloud.control.userByLogin('somebody'), undefined);
    }));
});

describe('a garage suspended', () => {
  it('is read whole and written nothing, until it is active again', () =>
    within(async (start) => {
      const s = await start();
      const a = await s.signUp('owner.a');
      const m = await s.member(a, 'mechanic', 'mech.a');
      await s.push(a, order(), { t: 'employees', k: 'e1', d: { id: 'e1', name: 'Timur', role: 'mechanic', active: true } });
      await s.call('/api/media/p1/blob', { token: a.token, body: jpeg(5) });
      await s.ok('/api/client/page', { token: a.token, body: { id: 'pageLink01', page: { car: {}, visits: [{ id: 'o1', state: 'done' }] }, media: [] } });
      const own = await s.ok('/api/owner', { token: a.token, body: { do: 'make' } });
      const ml = await s.ok('/api/parts', { token: a.token, body: { do: 'myLink', employee: 'e1', op: 'operation-1' } });
      const { code } = await s.ok('/api/account/invite', { token: a.token, body: { role: 'mechanic' } });
      s.cloud.control.setState('suspended', a.garage.id);

      for (const [p, o] of [
        ['/api/status'], ['/api/sync/pull?since=0'], ['/api/sync/poll'], ['/api/media/p1/blob'], ['/api/owner'], ['/api/client/info'], ['/api/account/me'], ['/api/account/members'], ['/api/account/devices'],
        ['/api/parts', { body: { do: 'state' } }], ['/api/o', { body: { k: own.link.key, v: 'copy-0001', do: 'feed' } }], ['/api/m', { body: { k: ml.link.key, do: 'view' } }], ['/api/c/pageLink01'],
      ]) assert.equal((await s.ask(p, { token: a.token, ...o })).status, 200, p);
      for (const [p, o] of [
        ['/api/sync/push', { body: { changes: [order(1)] } }], ['/api/sync/replace', { body: { keys: {} } }], ['/api/sync/numbers', { body: {} }], ['/api/claim', { body: { key: 'x' } }], ['/api/media/p2/blob', { body: jpeg(1) }], ['/api/push/plan', { body: {} }],
        ['/api/client/page', { body: { id: 'pageLink02', page: {} } }], ['/api/owner', { body: { do: 'make', again: true } }], ['/api/parts', { body: { do: 'myLink', employee: 'e1', op: 'operation-2' } }],
        ['/api/account/invite', { body: { role: 'mechanic' } }], ['/api/account/device-code', { body: {} }], ['/api/account/members/role', { body: { user: m.user.id, role: 'admin' } }],
        ['/api/c/pageLink01/rate', { body: { visit: 'o1', stars: 5 } }], ['/api/m', { body: { k: ml.link.key, do: 'newpin', pin: '4827' } }], ['/api/o', { body: { k: own.link.key, v: 'copy-0001', do: 'set', mode: 'off' } }], ['/api/pair', { body: { code } }], ['/api/account/join', { body: { code, login: 'x.x', password: PASSWORD, name: 'X' } }],
      ]) for (const via of p.startsWith('/api/c/') || p === '/api/m' || p === '/api/o' ? [false] : [false, true]) {
        const r = await s.ask(p, { token: a.token, ...o, via });
        assert.equal(r.status, 403, p);
        assert.equal(r.code, 'suspended', p);
      }
      assert.equal((await s.push(m, order(2))).code, 'suspended');
      const pc = await s.ok('/api/account/login', { body: { login: 'owner.a', password: PASSWORD } });
      assert.match((await s.pull(pc)).text, /501/, 'a new device takes the data out');
      await s.ok('/api/forget', { token: pc.token, body: {} });
      s.cloud.control.setState('active', a.garage.id);
      assert.equal((await s.push(a, order())).status, 200);
      assert.equal((await s.ok('/api/pair', { body: { code } })).role, 'mechanic');
    }));
});

describe('copies', () => {
  it('each garage’s and the control base’s, one at a time; one that fails does not hold the others', () =>
    within(async (start, dir) => {
      const s = await start();
      const a = await s.signUp('owner.a');
      const b = await s.signUp('owner.b');
      await s.push(a, order());
      const g = s.cloud.garages.get(b.garage.id);
      g.backup = () => {
        throw new Error('no room');
      };
      let n = 0;
      while (s.cloud.garages.backupNext()) n++;
      assert.equal(n, 3);
      assert.equal(s.cloud.garages.backupNext(), false, 'once a day');
      const copy = (id) => fs.readdirSync(path.join(dir, 'garages', id, 'Резервные копии')).filter((f) => /^garage-.*\.db$/.test(f));
      assert.equal(copy(a.garage.id).length, 1);
      assert.equal(copy(b.garage.id).length, 0);
      const [c] = fs.readdirSync(path.join(dir, 'control', 'backups'));
      const db = new DatabaseSync(path.join(dir, 'control', 'backups', c), { readOnly: true });
      assert.equal(db.prepare('SELECT COUNT(*) AS n FROM garages').get().n, 2);
      db.close();
      // A copy is the whole garage: put in a new folder, it has the same records.
      const back = new DatabaseSync(path.join(dir, 'garages', a.garage.id, 'Резервные копии', copy(a.garage.id)[0]), { readOnly: true });
      assert.equal(back.prepare("SELECT COUNT(*) AS n FROM records WHERE tbl = 'orders'").get().n, 1);
      back.close();
    }));
});

describe('settings', () => {
  const dir = '/tmp/nothing-here';
  it('nothing points anywhere by itself', () => {
    assert.throws(() => loadCloudConfig({}), /ALLOWED_ORIGINS|DATA_DIR/);
    assert.throws(() => loadCloudConfig({ ALLOWED_ORIGINS: 'https://app.example' }), /DATA_DIR/);
    assert.throws(() => loadCloudConfig({ DATA_DIR: dir, HOST: '0.0.0.0' }), /ALLOWED_ORIGINS/);
    const dev = loadCloudConfig({ DATA_DIR: dir });
    assert.ok(dev.origins.every((o) => o.startsWith('http://localhost:')));
    assert.equal(dev.signup, 'off');
    assert.doesNotMatch(JSON.stringify(dev), /github\.io|ntfy/);
    for (const o of ['*', 'app.example', 'https://app.example/path', 'ftp://x']) assert.throws(() => loadCloudConfig({ DATA_DIR: dir, ALLOWED_ORIGINS: o }), /ALLOWED_ORIGINS/, o);
    for (const e of [{ SIGNUP: 'yes' }, { TRUST_PROXY: 'true' }, { PORT: '-1' }]) assert.throws(() => loadCloudConfig({ DATA_DIR: dir, ...e }));
    for (const f of fs.readdirSync(new URL('../src/cloud/', import.meta.url))) assert.doesNotMatch(fs.readFileSync(new URL(`../src/cloud/${f}`, import.meta.url), 'utf8'), /github\.io|ntfy\.sh/, f);
  });
  it('a garage’s folder — by an id of ours alone; a single garage’s folder is never taken', () => {
    for (const id of ['..', '../x', '', 'g1', `g${'0'.repeat(24)}/..`, `G${'0'.repeat(24)}`, undefined]) assert.throws(() => garageDir('/data', id), (e) => e.status === 404);
    const d = tmpDir();
    try {
      fs.mkdirSync(path.join(d, 'Служебное'));
      fs.writeFileSync(path.join(d, 'Служебное', 'garage.db'), 'x');
      assert.throws(() => loadCloudConfig({ DATA_DIR: d }), /single garage/);
    } finally {
      cleanDir(d);
    }
  });
  it('two servers never work on one folder', () => {
    const d = tmpDir();
    const unlock = lockDataDir(d);
    assert.throws(() => lockDataDir(d), /another server/);
    unlock();
    lockDataDir(d)();
    cleanDir(d);
  });
});

describe('the process itself', () => {
  it('the command line makes a garage beside the running server; its code opens it; a stop is a clean one', async () => {
    const dir = tmpDir();
    const env = { ...process.env, DATA_DIR: dir, PORT: '0', ALLOWED_ORIGINS: '', HOST: '' };
    const server = spawn(process.execPath, [...NODE, MAIN], { env, stdio: ['ignore', 'pipe', 'inherit'] });
    try {
      let out = '';
      server.stdout.on('data', (d) => (out += d));
      await until(() => /http:\/\/127\.0\.0\.1:\d+/.test(out), 15_000);
      const base = /http:\/\/127\.0\.0\.1:\d+/.exec(out)[0];
      const cli = async (...a) => (await run(process.execPath, [...NODE, CLI, ...a], { env })).stdout;
      await assert.rejects(cli('create-garage', '--name', 'X', '--country', 'Nowhere'));
      await assert.rejects(cli('suspend', '../..'));
      const made = await cli('create-garage', '--name', 'Example Auto', '--country', 'UZ');
      const id = /garage: (\S+)/.exec(made)[1];
      assert.match(id, GARAGE_ID);
      const code = /: ([\d ]{16,})$/m.exec(made)[1];
      const post = async (p, body, token) => {
        const r = await fetch(base + p, { method: 'POST', headers: { 'X-Sync': '2', 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
        return { status: r.status, ...(await r.json()) };
      };
      const own = await post('/api/account/join', { code, login: 'first.owner', password: PASSWORD, name: 'First' });
      assert.equal(own.role, 'owner');
      assert.equal(own.garage.country, 'UZ');
      assert.equal((await post('/api/sync/push', { changes: [order()] }, own.token)).status, 200);
      await cli('suspend', id);
      assert.equal((await post('/api/sync/push', { changes: [order()] }, own.token)).code, 'suspended');
      await cli('resume', id);
      assert.equal((await post('/api/sync/push', { changes: [order()] }, own.token)).status, 200);
      assert.match(await cli('list'), /active {2}UZ/);
      assert.match(await cli('journal', id), /member_joined/);
      // The second server on the folder does not start.
      await assert.rejects(run(process.execPath, [...NODE, MAIN], { env }), (e) => /another server/.test(e.stdout));
      const stream = fetch(`${base}/api/sync/events`, { headers: { Authorization: `Bearer ${own.token}` } }).then((r) => r.text());
      await new Promise((r) => setTimeout(r, 100));
      const ended = new Promise((r) => server.on('exit', r));
      server.kill('SIGTERM');
      assert.equal(await ended, 0);
      await stream;
      assert.ok(!out.includes(own.token) && !out.includes('First') && !out.includes('Example Auto'));
    } finally {
      server.kill('SIGKILL');
      cleanDir(dir);
    }
  });
});
