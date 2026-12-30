import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createOutage, worthSaying } from '../src/outage.mjs';
import { cleanPlan, createPush } from '../src/push.mjs';
import { openStore } from '../src/store.mjs';

const at = (hhmm, day = '2027-01-04') => Date.parse(`${day}T${hhmm}:00+04:00`);
const MIN = 60_000;

/** A garage whose server may be stopped and started again over the same base. */
function garage({ plan = cleanPlan({ from: 480, to: 1260, days: [0, 1, 2, 3, 4, 5, 6] }), notify } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-outage-'));
  const store = openStore(dir, { keepBackups: 1 });
  if (notify) store.push(null, [{ t: 'settings', k: 'main', d: { id: 'main', notify } }], { server: true });
  const g = { clock: at('10:00'), way: true, wa: { on: true, phase: 'ready' }, said: [], net: true, tries: 0, store, one: null };
  g.boot = () => (g.one = createOutage({ store, push: { plan: () => plan, news: async (_d, n) => (g.net ? (g.said.push(n), { ok: true, sent: true }) : (g.tries++, { ok: true, sent: false })) }, reachable: () => g.way, whatsapp: () => g.wa, now: () => g.clock }));
  /** The server works till this time, looking every half a minute. */
  g.till = async (hhmm, day) => {
    for (const end = at(hhmm, day); g.clock < end; g.clock += 30_000) {
      g.one.tick();
      await new Promise((r) => setImmediate(r));
    }
    g.one.tick();
    await new Promise((r) => setImmediate(r));
  };
  g.close = () => (store.close(), fs.rmSync(dir, { recursive: true, force: true }));
  g.boot();
  return g;
}

describe('a failure said once, when it is over (v1.136)', () => {
  it('the server was off: one piece of news with the time it was away — kept for the devices, pushed; a restart of minutes — nothing', async () => {
    const g = garage();
    await g.till('10:30');
    g.clock = at('10:33');
    g.boot();
    await g.till('11:00');
    assert.deepEqual(g.said, []);
    g.clock = at('13:20');
    g.boot();
    await g.till('13:40');
    assert.deepEqual(g.said, [{ key: `server:back:${at('11:00')}`, title: '🔌 Связь с сервером вернулась', body: 'Не было 11:00–13:20', url: '#/' }]);
    assert.equal(g.store.record('news', `server:back:${at('11:00')}`).kind, 'server');
    g.close();
  });

  it('off through the night — nothing; off since the evening till noon — said, with the days', async () => {
    const g = garage();
    await g.till('21:30');
    g.clock = at('07:50', '2027-01-05');
    g.boot();
    await g.till('09:00', '2027-01-05');
    assert.deepEqual(g.said, []);
    g.clock = at('12:00', '2027-01-06');
    g.boot();
    await g.till('12:10', '2027-01-06');
    assert.deepEqual(g.said.map((n) => n.body), ['Не было 05/01 09:00–06/01 12:00']);
    g.close();
  });

  it('no internet: the way in and WhatsApp away together — one notification; what is back waits for the rest five minutes, no longer', async () => {
    const g = garage();
    await g.till('10:10');
    g.way = false;
    g.wa = { on: true, phase: 'offline' };
    await g.till('10:50');
    g.way = true;
    await g.till('10:52');
    assert.deepEqual(g.said, []);
    g.wa = { on: true, phase: 'ready' };
    await g.till('10:53');
    assert.deepEqual(g.said.map((n) => [n.title, n.body]), [['🔌 Связь с сервером вернулась', 'Не было 10:10–10:52']]);
    g.said.length = 0;
    // WhatsApp stays away: the way in is said five minutes later, WhatsApp — when it is back
    g.way = false;
    g.wa = { on: true, phase: 'offline' };
    await g.till('11:20');
    g.way = true;
    await g.till('11:30');
    assert.equal(g.said.length, 1);
    g.wa = { on: true, phase: 'ready' };
    await g.till('11:40');
    assert.deepEqual(g.said.map((n) => n.title), ['🔌 Связь с сервером вернулась', '🔌 WhatsApp снова на связи']);
    g.close();
  });

  it('WhatsApp unlinked: said while it waits for a hand, once — and not again when it is back; turned off by hand — nothing; never linked — nothing', async () => {
    const g = garage();
    await g.till('10:10');
    g.wa = { on: true, phase: 'qr' };
    await g.till('10:19');
    assert.deepEqual(g.said, []);
    await g.till('12:00');
    assert.deepEqual(g.said.map((n) => [n.title, n.body, n.url]), [['⚠️ WhatsApp отключился — привяжите снова', 'С 10:10', '#/whatsapp']]);
    g.wa = { on: true, phase: 'ready' };
    await g.till('12:30');
    g.wa = { on: false, phase: 'off' };
    await g.till('13:30');
    assert.equal(g.said.length, 1);
    g.close();
    const n = garage();
    n.wa = { on: true, phase: 'qr' };
    await n.till('12:00');
    assert.deepEqual(n.said, []);
    n.close();
  });

  it('the server goes off while the way in is away: one span, from its beginning', async () => {
    const g = garage();
    await g.till('10:10');
    g.way = false;
    await g.till('10:30');
    g.clock = at('11:00');
    g.boot();
    await g.till('11:05');
    g.way = undefined; // started again, not asked yet
    await g.till('11:06');
    g.way = true;
    await g.till('11:10');
    assert.deepEqual(g.said.map((n) => n.body), ['Не было 10:10–11:06']);
    g.close();
  });

  it('the app’s own words; the kind turned off — nothing; the notifications off — kept, not pushed', async () => {
    const g = garage({ plan: cleanPlan({ from: 0, to: 1440, words: { back: 'Server back', gone: 'Away {from}–{to}' } }) });
    await g.till('10:10');
    g.clock = at('11:00');
    await g.till('11:05');
    assert.deepEqual(g.said.map((n) => [n.title, n.body]), [['Server back', 'Away 10:10–11:00']]);
    g.close();
    for (const [notify, rows] of [[{ on: true, news: { server: false } }, 0], [{ on: false }, 1]]) {
      const q = garage({ notify });
      await q.till('10:10');
      q.clock = at('11:00');
      await q.till('11:05');
      assert.deepEqual(q.said, []);
      assert.equal(q.store.record('news', `server:back:${at('10:10')}`) ? 1 : 0, rows);
      q.close();
    }
  });

  it('nobody took it (the computer woke, its network not yet) — said again until someone does; not told while the way in is not asked anew', async () => {
    const g = garage();
    await g.till('10:10');
    g.net = false;
    g.clock = at('12:00');
    await g.till('12:02');
    assert.equal(g.tries, 0);
    await g.till('12:06');
    assert.ok(g.tries > 1);
    g.net = true;
    await g.till('12:10');
    assert.deepEqual(g.said.map((n) => n.body), ['Не было 10:10–12:00']);
    g.close();
  });

  it('the bridge between two runs is not «unlinked»; the tunnel turned off while it was away does not silence the rest', async () => {
    const g = garage();
    await g.till('10:05');
    g.wa = { on: true, phase: 'offline', told: true };
    await g.till('10:30');
    g.wa = { on: true, phase: 'off', told: false };
    await g.till('10:32');
    g.wa = { on: true, phase: 'ready', told: true };
    await g.till('10:40');
    assert.deepEqual(g.said.map((n) => n.title), ['🔌 WhatsApp снова на связи']);
    g.said.length = 0;
    g.way = false;
    await g.till('11:00');
    g.way = null;
    await g.till('11:10');
    g.clock = at('12:30');
    await g.till('12:40');
    assert.deepEqual(g.said.map((n) => n.body), ['Не было 11:10–12:30']);
    g.close();
  });

  it('with the real notifications: the way in and WhatsApp lost at one look — two pieces of news; stopped in the middle of a sending — told by the next start', async () => {
    const g = garage();
    const phone = g.store.addDevice('iPhone', 'install-outage');
    const real = (fetchImpl) => {
      const push = createPush({ store: g.store, now: () => g.clock, fetchImpl });
      g.one = createOutage({ store: g.store, push, reachable: () => g.way, whatsapp: () => g.wa, now: () => g.clock });
      return push;
    };
    let posted = 0;
    const took = async () => (posted++, new Response(null, { status: 201 }));
    const p = real(took);
    const ec = crypto.createECDH('prime256v1');
    ec.generateKeys();
    p.subscribe(phone.id, { endpoint: 'https://web.push.apple.com/QOutage', keys: { p256dh: ec.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') } });
    p.setPlan({ from: 480, to: 1260, days: [0, 1, 2, 3, 4, 5, 6], groups: [] });
    await g.till('10:10');
    g.way = false;
    g.wa = { on: true, phase: 'offline', told: true };
    await g.till('10:40');
    g.way = true;
    await g.till('10:50');
    assert.equal(posted, 1);
    g.wa = { on: true, phase: 'ready', told: true };
    await g.till('11:00');
    assert.equal(posted, 2);
    // the network hangs, and the server is stopped with the sending under way
    g.clock = at('13:00');
    real(() => new Promise(() => {}));
    await g.till('13:06');
    real(took);
    await g.till('13:10');
    assert.equal(posted, 3);
    g.close();
  });

  it('only the manager’s hours count', () => {
    const plan = cleanPlan({ from: 480, to: 1260, days: [1, 2, 3, 4, 5, 6] });
    assert.equal(worthSaying(plan, at('20:55'), at('08:04', '2027-01-05')), false);
    assert.equal(worthSaying(plan, at('20:55'), at('08:08', '2027-01-05')), true);
    assert.equal(worthSaying(plan, at('09:00', '2027-01-03'), at('18:00', '2027-01-03')), false, 'a Sunday off');
    assert.equal(worthSaying(null, at('03:00'), at('03:09')), false);
    assert.equal(worthSaying(null, at('03:00'), at('03:09') + MIN), true);
  });
});
