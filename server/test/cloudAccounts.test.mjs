import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { countryOf, loginOf } from '../src/cloud/accounts.mjs';
import { addressOf, createLimiter } from '../src/cloud/limits.mjs';
import { createPasswords } from '../src/cloud/passwords.mjs';
import { cleanDir, jpeg, PASSWORD, startCloud, tmpDir } from '../test-help/cloud.mjs';

/* People of a garage: made, signed in, asked in, given a role, let go. */

const dir = tmpDir();
let s;
let t0 = 0;
const now = () => Date.now() + t0;
before(async () => {
  s = await startCloud(dir, { now });
});
after(async () => {
  await s.stop();
  cleanDir(dir);
});

describe('accounts', () => {
  let owner;

  it('a garage made: its owner and his device; the answer is a pairing’s too', async () => {
    owner = await s.signUp('Aruzhan@Example.com', { country: 'kz' });
    assert.equal(owner.api, 1);
    assert.equal(owner.role, 'owner');
    assert.equal(owner.garage.country, 'KZ');
    assert.equal(owner.user.login, 'aruzhan@example.com');
    for (const k of ['token', 'deviceId', 'mediaKey', 'rejoined', 'main', 'records', 'byTable']) assert.ok(k in owner, k);
    const me = await s.ok('/api/account/me', { token: owner.token });
    assert.equal(me.device.name, 'Phone');
    assert.deepEqual(me.garages.map((g) => g.role), ['owner']);
    assert.equal(me.token, undefined);
  });

  it('what is wrong is refused with a word for it', async () => {
    const good = { garageName: 'G', country: 'AE', name: 'N', login: 'somebody', password: PASSWORD };
    for (const [change, code] of [
      [{ garageName: ' ' }, 'bad_garage'], [{ country: 'Kazakhstan' }, 'bad_country'], [{ country: 'ZZ' }, 'bad_country'], [{ country: 'QX' }, 'bad_country'], [{ login: 'a b' }, 'bad_login'],
      [{ password: 'short' }, 'weak_password'], [{ password: 'aaaaaaaaaaaa' }, 'weak_password'], [{ login: 'longlogin', password: 'longlogin' }, 'weak_password'], [{ name: '' }, 'bad_name'], [{ login: 'aruzhan@example.com', password: 'another one 2' }, 'login_taken'],
    ]) {
      const r = await s.ask('/api/account/register', { body: { ...good, ...change } });
      assert.equal(r.code, code, JSON.stringify(change));
      assert.equal(r.ok, false);
    }
    assert.equal(s.cloud.control.garages().length, 1, 'nothing is left of them');
    assert.equal((await s.ask('/api/account/register', { method: 'POST', body: new Uint8Array(20_000) })).status, 413);
    assert.equal((await s.ask('/api/account/login', { method: 'POST', body: new Uint8Array([1, 2]) })).code, 'bad_json');
    assert.equal((await s.ask('/api/account/login', { body: ['x'] })).code, 'bad_json');
    for (const p of ['constructor', '__proto__', 'nothing', 'members/nothing']) assert.equal((await s.ask(`/api/account/${p}`, { token: owner.token, body: {} })).status, 404, p);
  });

  it('a login not there and a wrong password are answered alike', async () => {
    const no = await s.ask('/api/account/login', { body: { login: 'nobody', password: PASSWORD } });
    const wrong = await s.ask('/api/account/login', { body: { login: 'aruzhan@example.com', password: 'wrong wrong' } });
    assert.equal(no.status, 401);
    assert.equal(no.text, wrong.text);
    // …and both counted in full: nobody's password costs the same.
    const p = createPasswords({ N: 16_384 });
    const kept = await p.hash('right one');
    const time = async (k) => {
      const t = process.hrtime.bigint();
      assert.equal(await p.verify('wrong', k), false);
      return Number(process.hrtime.bigint() - t) / 1e6;
    };
    await time(kept);
    const a = Math.min(await time(kept), await time(kept), await time(kept));
    const b = Math.min(await time(undefined), await time(undefined), await time(undefined));
    assert.ok(a / b < 3 && b / a < 3, `${a} ms, ${b} ms`);
    assert.equal(await p.verify('right one', kept), true);
    assert.notEqual(await p.hash('right one'), kept, 'a salt of its own each time');
    assert.ok(!JSON.stringify(s.cloud.control.userByLogin('aruzhan@example.com')).includes(PASSWORD));
  });

  it('roles: whom an owner, an admin, a mechanic may ask in, see and let go', async () => {
    const admin = await s.member(owner, 'admin', 'admin.one');
    const mech = await s.member(admin, 'mechanic', 'mech.one');
    for (const [who, role, status] of [[admin, 'owner', 403], [admin, 'admin', 403], [admin, 'mechanic', 200], [mech, 'mechanic', 403], [owner, 'boss', 400], [owner, 'owner', 200]]) {
      assert.equal((await s.ask('/api/account/invite', { token: who.token, body: { role } })).status, status, `${who.role} → ${role}`);
    }
    const list = await s.ok('/api/account/members', { token: owner.token });
    assert.deepEqual(list.members.map((m) => m.role).sort(), ['admin', 'mechanic', 'owner']);
    assert.ok((await s.ok('/api/account/members', { token: admin.token })).members.every((m) => !('login' in m)), 'logins — the owner alone sees');
    assert.equal((await s.ask('/api/account/members', { token: mech.token })).status, 403);

    for (const who of [admin, mech]) assert.equal((await s.ask('/api/account/members/role', { token: who.token, body: { user: who.user.id, role: 'owner' } })).status, 403);
    assert.equal((await s.ask('/api/account/members/revoke', { token: admin.token, body: { user: owner.user.id } })).status, 403);
    assert.equal((await s.ask('/api/account/members/revoke', { token: mech.token, body: { user: admin.user.id } })).status, 404);

    const seen = async (who) => (await s.ok('/api/account/devices', { token: who.token })).devices.map((d) => d.user);
    assert.equal((await seen(owner)).length, 3);
    assert.ok(!(await seen(admin)).includes(owner.user.id));
    assert.deepEqual(await seen(mech), [mech.user.id]);
    assert.equal((await s.ask('/api/account/devices/revoke', { token: admin.token, body: { device: owner.deviceId } })).status, 404);
    assert.equal((await s.ask('/api/account/devices/revoke', { token: mech.token, body: { device: admin.deviceId } })).status, 404);
    // Another garage's people and devices are not there at all.
    const far = await s.signUp('far.owner');
    assert.equal((await s.ask('/api/account/devices/revoke', { token: far.token, body: { device: mech.deviceId } })).code, 'no_device');
    assert.equal((await s.ask('/api/account/members/revoke', { token: far.token, body: { user: mech.user.id } })).code, 'no_member');
    assert.equal((await s.ask('/api/account/members/role', { token: far.token, body: { user: mech.user.id, role: 'admin' } })).code, 'no_member');
    assert.equal((await s.ask('/api/status', { token: mech.token })).status, 200);
  });

  it('the last owner is neither let go nor lowered', async () => {
    const me = owner.user.id;
    assert.equal((await s.ask('/api/account/members/revoke', { token: owner.token, body: { user: me } })).code, 'last_owner');
    assert.equal((await s.ask('/api/account/members/role', { token: owner.token, body: { user: me, role: 'admin' } })).code, 'last_owner');
    const second = await s.member(owner, 'owner', 'second.owner');
    const r = await Promise.all([second.user.id, me].map((user, i) => s.ask('/api/account/members/role', { token: [owner, second][i].token, body: { user, role: 'admin' } })));
    assert.deepEqual(r.map((x) => x.status).sort(), [200, 401], 'the one lowered first has no key any more');
    assert.equal(s.cloud.control.owners(owner.garage.id), 1);
    // (put back for what follows)
    const stays = r[0].status === 200 ? owner : second;
    if (stays === second) owner = second;
  });

  it('a person let go: his streams, asks, pictures, notifications end at once', async () => {
    const mate = await s.member(owner, 'admin', 'leaving.admin');
    await s.push(owner, { t: 'orders', k: 'o1', d: { id: 'o1', number: 700, stage: 'in_progress' } });
    await s.call('/api/media/m1/blob', { token: owner.token, body: jpeg(7) });
    const ecdh = crypto.createECDH('prime256v1');
    ecdh.generateKeys();
    await s.ok('/api/push/subscribe', { token: mate.token, body: { subscription: { endpoint: 'https://fcm.googleapis.com/x', keys: { p256dh: ecdh.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') } } } });
    const picture = `/api/media/m1/blob?d=${mate.deviceId}&k=${mate.mediaKey}`;
    assert.equal((await s.call(picture)).status, 200);
    const ended = new Promise((done) => {
      http.get(`${s.base}/api/sync/events`, { headers: { Authorization: `Bearer ${mate.token}` } }, (res) => {
        res.resume();
        res.on('close', done);
      });
    });
    const first = await s.ok('/api/sync/poll', { token: mate.token });
    const poll = s.ask(`/api/sync/poll?after=${first.seq}&boot=${first.boot}`, { token: mate.token });
    // A file of his still on its way.
    const sending = new Promise((done) => {
      const req = http.request(`${s.base}/api/media/late/blob`, { method: 'PUT', headers: { Authorization: `Bearer ${mate.token}`, 'Content-Type': 'image/jpeg', 'Content-Length': 1000 } });
      req.on('error', () => done('broken off'));
      req.on('response', (r) => done(r.statusCode));
      req.write(Buffer.alloc(100));
    });
    await new Promise((r) => setTimeout(r, 100));
    const { code } = await s.ok('/api/account/invite', { token: mate.token, body: { role: 'mechanic' } });
    await s.ok('/api/account/members/revoke', { token: owner.token, body: { user: mate.user.id } });
    await ended;
    assert.deepEqual((await poll).events, []);
    assert.equal(await sending, 'broken off');
    for (const p of ['/api/status', '/api/sync/pull', '/api/account/me']) assert.equal((await s.ask(p, { token: mate.token })).status, 401);
    assert.equal((await s.call(picture)).status, 401);
    assert.equal((await s.ok('/api/push/news', { token: owner.token, body: { key: 'n', title: 'news' } })).sent, false);
    assert.equal((await s.ask('/api/account/join', { body: { code, login: 'late.guest', password: PASSWORD, name: 'L' } })).code, 'wrong_code', 'what he had given out is over');
    assert.equal((await s.ask('/api/account/login', { body: { login: 'leaving.admin', password: PASSWORD } })).code, 'no_garage');
  });

  it('a device cut off, a sign-out, a password changed', async () => {
    const login = (install) => s.ok('/api/account/login', { body: { login: 'far.owner', password: PASSWORD, device: 'PC', install } });
    const [x, y, z] = [await login(s.install()), await login(s.install()), await login(s.install())];
    await s.ok('/api/account/devices/revoke', { token: x.token, body: { device: y.deviceId } });
    assert.equal((await s.ask('/api/status', { token: y.token })).status, 401);
    await s.ok('/api/account/logout', { token: z.token, body: {} });
    assert.equal((await s.ask('/api/status', { token: z.token })).status, 401);
    const w = await login(s.install());
    await s.ok('/api/forget', { token: w.token, body: {} });
    assert.equal((await s.ask('/api/account/me', { token: w.token })).status, 401);

    const v = await login(s.install());
    assert.equal((await s.ask('/api/account/password', { token: x.token, body: { old: 'not it at all', password: 'a new one 22' } })).code, 'wrong_password');
    await s.ok('/api/account/password', { token: x.token, body: { old: PASSWORD, password: 'a new one 22' } });
    assert.equal((await s.ask('/api/status', { token: v.token })).status, 401, 'the others are cut off');
    assert.equal((await s.ask('/api/status', { token: x.token })).status, 200, 'this one stays');
    assert.equal((await s.ask('/api/account/login', { body: { login: 'far.owner', password: PASSWORD } })).status, 401);
    await s.ok('/api/account/login', { body: { login: 'far.owner', password: 'a new one 22' } });
  });

  it('a role changed: the devices of before are cut off, the same app signs in as another device', async () => {
    const install = s.install();
    const p = await s.member(owner, 'admin', 'to.mechanic', { install });
    assert.equal((await s.ok('/api/account/members/role', { token: owner.token, body: { user: p.user.id, role: 'mechanic' } })).changed, true);
    assert.equal((await s.ask('/api/sync/pull', { token: p.token })).status, 401);
    const again = await s.ok('/api/account/login', { body: { login: 'to.mechanic', password: PASSWORD, install } });
    assert.equal(again.role, 'mechanic');
    assert.equal(again.rejoined, false, 'not «the same device»: its copy of before is not put together with the server’s');
    assert.notEqual(again.deviceId, p.deviceId);
  });

  it('one phone, another person of the same garage: the device before is cut off', async () => {
    const install = s.install();
    const first = await s.member(owner, 'admin', 'shared.admin', { install });
    const then = await s.member(owner, 'mechanic', 'shared.mech', { install });
    assert.equal(then.rejoined, false);
    assert.equal((await s.ask('/api/status', { token: first.token })).status, 401);
  });

  it('a person of two garages chooses, and gets that one alone', async () => {
    const other = await s.signUp('two.owner');
    const both = await s.member(other, 'mechanic', 'to.mechanic');
    assert.equal(both.garage.id, other.garage.id);
    const r = await s.ok('/api/account/login', { body: { login: 'to.mechanic', password: PASSWORD } });
    assert.equal(r.token, undefined);
    assert.equal(r.choose.length, 2);
    for (const g of r.choose) assert.equal((await s.ok('/api/account/login', { body: { login: 'to.mechanic', password: PASSWORD, garage: g.id } })).garage.id, g.id);
    const far = s.cloud.control.garages().find((g) => !r.choose.some((c) => c.id === g.id));
    const not = await s.ask('/api/account/login', { body: { login: 'to.mechanic', password: PASSWORD, garage: far.id } });
    const none = await s.ask('/api/account/login', { body: { login: 'to.mechanic', password: PASSWORD, garage: `g${'0'.repeat(24)}` } });
    assert.equal(not.status, 403);
    assert.equal(not.text, none.text);
  });

  it('codes: once, a quarter of an hour, a few wrong ones', async () => {
    const invite = async (role = 'mechanic') => (await s.ok('/api/account/invite', { token: owner.token, body: { role, name: 'Timur' } })).code;
    const code = await invite();
    assert.match(code, /^\d{12}$/);
    assert.equal((await s.ask('/api/pair', { body: { code }, headers: { 'X-Sync': '' } })).status, 426);
    // The app's own way in, the code typed with spaces.
    const p = await s.ok('/api/pair', { body: { code: code.replace(/(\d{4})/g, '$1 '), name: 'Tablet', install: s.install() } });
    for (const k of ['token', 'deviceId', 'mediaKey', 'rejoined', 'main', 'records', 'byTable', 'rev']) assert.ok(k in p, k);
    assert.equal(p.role, 'mechanic');
    assert.equal((await s.ok('/api/account/me', { token: p.token })).user.name, 'Timur');
    assert.equal((await s.ask('/api/pair', { body: { code, name: 'x' } })).code, 'wrong_code', 'used');
    // He gives himself a login.
    await s.ok('/api/account/password', { token: p.token, body: { login: 'timur', password: PASSWORD } });
    await s.ok('/api/account/login', { body: { login: 'timur', password: PASSWORD } });

    // Two at once with one code: one of them.
    const twice = await invite();
    const both = await Promise.all([1, 2].map(() => s.ask('/api/pair', { body: { code: twice, name: 'x' } })));
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 403]);

    const old = await invite();
    t0 += 16 * 60_000;
    assert.equal((await s.ask('/api/pair', { body: { code: old, name: 'x' } })).code, 'wrong_code', 'too late');

    // One more device of his own.
    const mine = await s.ok('/api/account/device-code', { token: owner.token, body: {} });
    const d = await s.ok('/api/pair', { body: { code: mine.code, name: 'PC', install: s.install() } });
    assert.equal(d.role, 'owner');
    assert.equal((await s.ok('/api/account/me', { token: d.token })).user.id, owner.user.id);
    assert.equal((await s.ask('/api/account/join', { body: { code: (await s.ok('/api/account/device-code', { token: owner.token, body: {} })).code, login: 'sly.one', password: PASSWORD, name: 'S' } })).code, 'wrong_code', 'a device’s code asks nobody in');

    t0 += 11 * 60_000;
    const live = await invite();
    for (let i = 0; i < 10; i++) assert.equal((await s.ask('/api/pair', { body: { code: '000000000000' } })).status, 403);
    const held = await s.ask('/api/pair', { body: { code: live } });
    assert.equal(held.status, 429);
    assert.ok(Number(held.headers.get('retry-after')) > 0);
    t0 += 11 * 60_000;
  });

  it('wrong passwords: counted by the address and the login; the right one waits too', async () => {
    const login = (password) => s.ask('/api/account/login', { body: { login: 'two.owner', password } });
    for (let i = 0; i < 10; i++) assert.equal((await login('wrong wrong')).status, 401);
    assert.equal((await login(PASSWORD)).status, 429);
    assert.equal((await s.ask('/api/account/login', { body: { login: 'aruzhan@example.com', password: PASSWORD } })).status, 200, 'the others sign in');
    t0 += 16 * 60_000;
    assert.equal((await login(PASSWORD)).status, 200);
  });

  it('links guessed one after another are not answered', async () => {
    for (let i = 0; i < 30; i++) assert.equal((await s.ask(`/api/c/guess-${i}-0000`)).status, 404);
    assert.equal((await s.ask('/api/c/guess-31-0000')).status, 429);
    assert.equal((await s.ask('/api/m', { body: { k: 'x' } })).status, 429);
    t0 += 11 * 60_000;
  });

  it('the journal: who did what, by ids alone', () => {
    const j = s.cloud.control.journal(owner.garage.id, 1000);
    for (const act of ['garage_made', 'invited', 'member_joined', 'role_changed', 'member_revoked', 'device_added']) assert.ok(j.some((r) => r.act === act), act);
    for (const w of ['Person', 'Timur', 'example.com', 'Phone', owner.token, PASSWORD]) assert.ok(!JSON.stringify(j).includes(w), w);
  });
});

describe('signing up is off unless it is said', () => {
  it('no garage is made from outside; one is made by the command line’s code', async () => {
    const d2 = tmpDir();
    const c = await startCloud(d2, { env: { SIGNUP: '' } });
    try {
      assert.equal((await c.ask('/api/account/register', { body: { garageName: 'G', country: 'KZ', name: 'N', login: 'somebody', password: PASSWORD } })).code, 'signup_off');
      assert.equal(c.cloud.control.garages().length, 0);
    } finally {
      await c.stop();
      cleanDir(d2);
    }
  });
  it('new garages from one address are counted', async () => {
    const d2 = tmpDir();
    const c = await startCloud(d2, { limits: { signup: { max: 2 } } });
    try {
      await c.signUp('first.one');
      await c.signUp('second.one');
      assert.equal((await c.ask('/api/account/register', { body: { garageName: 'G', country: 'KZ', name: 'N', login: 'third.one', password: PASSWORD } })).status, 429);
    } finally {
      await c.stop();
      cleanDir(d2);
    }
  });
});

describe('the small parts', () => {
  it('a limit keeps a fixed number of keys', () => {
    let t = 0;
    const l = createLimiter({ max: 2, windowMs: 1000, keys: 100, now: () => t });
    for (let i = 0; i < 5000; i++) l.hit(`k${i}`);
    assert.equal(l.size(), 100);
    l.hit('x');
    assert.equal(l.wait('x'), 0);
    l.hit('x');
    assert.equal(l.wait('x'), 1);
    t = 1000;
    assert.equal(l.wait('x'), 0);
  });

  it('the address: a proxy’s word only when it is ours, an IPv6 home as one', () => {
    const req = (ip, xff) => ({ socket: { remoteAddress: ip }, headers: xff ? { 'x-forwarded-for': xff } : {} });
    assert.equal(addressOf(req('::ffff:10.0.0.1', '1.2.3.4')), '10.0.0.1');
    assert.equal(addressOf(req('10.0.0.1', '9.9.9.9, 1.2.3.4'), 1), '1.2.3.4', 'what the client wrote himself is not read');
    assert.equal(addressOf(req('10.0.0.1', '9.9.9.9, 1.2.3.4, 10.0.0.2'), 2), '1.2.3.4');
    assert.equal(addressOf(req('10.0.0.1', 'garbage'), 1), '10.0.0.1');
    assert.equal(addressOf(req('2001:db8:1:2:aaaa::1')), addressOf(req('2001:db8:1:2::ffff')));
    assert.notEqual(addressOf(req('2001:db8:1:2::1')), addressOf(req('2001:db8:1:3::1')));
  });

  it('a login and a country as they are kept', () => {
    assert.equal(loginOf('  Иван.Петров '), 'иван.петров');
    assert.equal(loginOf('ab'), '');
    assert.equal(loginOf('a\u0000bcd'), '');
    assert.equal(loginOf({}), '');
    assert.equal(countryOf('uz'), 'UZ');
    assert.equal(countryOf('USA'), '');
  });

  it('signing in never takes the whole server: past the queue it is said to come later', async () => {
    const p = createPasswords({ N: 1024, lanes: 1, queue: 2 });
    const r = await Promise.allSettled([1, 2, 3, 4, 5].map(() => p.hash('x')));
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 3);
    assert.equal(r.find((x) => x.status === 'rejected').reason.status, 503);
    await p.hash('and then again');
  });
});
