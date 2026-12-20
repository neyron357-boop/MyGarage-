import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApi, createPairing } from '../src/api.mjs';
import { loadConfig } from '../src/config.mjs';
import { createEvents } from '../src/events.mjs';
import { cleanSession, diagId } from '../src/scanner.mjs';
import { openStore } from '../src/store.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-scanner-'));
const config = loadConfig({ DATA_DIR: dir, ALLOWED_ORIGINS: 'https://app.example' });
const store = openStore(dir, { keepBackups: 2 });
const pairing = createPairing();
const events = createEvents({ pingMs: 200, holdMs: 300 });
let base = '';
let server;

before(async () => {
  server = createServer(createApi({ store, config, pairing, log: () => {}, onSeen: () => {}, events }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  events.closeAll();
  server.close();
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const call = (p, { token, method = 'GET', body } = {}) =>
  fetch(base + p, {
    method,
    headers: { 'X-Sync': '2', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });

async function pair(name) {
  const { code } = pairing.issue();
  const r = await call('/api/pair', { method: 'POST', body: { code, name, install: `install-${crypto.randomUUID()}` } });
  assert.equal(r.status, 200);
  return (await r.json()).token;
}

// Made-up session (never a real car or scanner).
const session = (vid, codes = ['P0300'], at = '2026-12-01 09:15:00AM') => {
  const body = { vid, codes, at };
  return {
    key: `000111222333:${vid}:${at}`,
    hash: crypto.createHash('sha256').update(JSON.stringify(body)).digest('hex'),
    scanner: 'LAUNCH test',
    sn: '000111222333',
    vid,
    startedRaw: at,
    startedAt: '2026-12-01T09:15:00+04:00',
    zone: 'Asia/Dubai',
    vin: 'JTDBR32E720000001',
    vehicle: { make: 'TOYOTA', model: null, year: '2002.08-', mileage: '123456', vin: ' jtdbr32e720000001 ' },
    vinInfo: { id: 5, vin: 'JTDBR32E720000001', model: 'COROLLA', year: '2002', carBrand: 'Toyota' },
    systems: [{ id: 10, index: 1, nameId: 'f1', uid: 'u1', name: 'Engine' }],
    dtcs: codes.map((c, i) => ({ id: 100 + i, systemId: i === 0 ? 10 : 999, code: c, description: 'Misfire', status: '0', at, show: 1, unknownSystem: i !== 0 })),
  };
};

describe('LAUNCH scanner (v1.102)', () => {
  let scanner;
  let phone;

  it('pairs like a device and checks its key', async () => {
    scanner = await pair('LAUNCH P8-01');
    phone = await pair('iPhone');
    assert.equal((await call('/api/scanners/status')).status, 401);
    const s = await (await call('/api/scanners/status', { token: scanner })).json();
    assert.equal(s.device, 'LAUNCH P8-01');
  });

  it('stores each session once, answers each one, and other devices get it by sync', async () => {
    const a = session(1);
    const b = session(2, ['C1104', 'U0100']);
    const r = await call('/api/diagnostics/batch', { token: scanner, method: 'POST', body: { items: [a, b, { key: 'bad' }] } });
    assert.equal(r.status, 200);
    const { acks } = await r.json();
    assert.deepEqual(acks.map((x) => [x.ok, x.state ?? x.error]), [[true, 'stored'], [true, 'stored'], [false, 'bad key']]);
    const pull = await (await call('/api/sync/pull?since=0', { token: phone })).json();
    const got = pull.changes.filter((c) => c.t === 'scanDiags');
    assert.equal(got.length, 2);
    const rec = got.find((c) => c.k === diagId(b.key)).d;
    assert.equal(rec.dtcs.length, 2);
    assert.equal(rec.dtcs[1].unknownSystem, true); // a code without its unit row is kept
    assert.equal(rec.vehicle.year, '2002.08-'); // the raw year, as LAUNCH wrote it
    assert.equal(rec.scannerName, 'LAUNCH P8-01');
  });

  it('is idempotent: the same content again writes nothing; changed content replaces it', async () => {
    const before = store.lastRev();
    const again = await (await call('/api/diagnostics/batch', { token: scanner, method: 'POST', body: { items: [session(1)] } })).json();
    assert.equal(again.acks[0].state, 'same');
    assert.equal(store.lastRev(), before);
    const more = session(1, ['P0300', 'P0171']);
    const upd = await (await call('/api/diagnostics/batch', { token: scanner, method: 'POST', body: { items: [more] } })).json();
    assert.equal(upd.acks[0].state, 'updated');
    const rec = store.record('scanDiags', diagId(more.key));
    assert.equal(rec.dtcs.length, 2);
    assert.equal(rec.updates, 1);
  });

  it('refuses bad input and too big a batch', async () => {
    assert.equal(cleanSession({ ...session(3), vin: 'I0O' }).error, 'bad vin');
    assert.equal(cleanSession({ ...session(3), hash: 'x' }).error, 'bad hash');
    const many = Array.from({ length: 51 }, (_, i) => session(100 + i));
    assert.equal((await call('/api/diagnostics/batch', { token: scanner, method: 'POST', body: { items: many } })).status, 413);
    assert.equal((await call('/api/diagnostics/batch', { token: scanner, method: 'POST', body: { items: [] } })).status, 400);
  });

  it('heartbeat is visible to the devices; a revoked scanner is refused', async () => {
    assert.equal((await call('/api/scanners/heartbeat', { token: scanner, method: 'POST', body: { pending: 3, mode: 'REALTIME' } })).status, 200);
    const pull = await (await call('/api/sync/pull?since=0', { token: phone })).json();
    assert.equal(pull.changes.find((c) => c.t === 'scanners').d.pending, 3);
    const id = store.deviceOf(scanner).id;
    store.revoke(id);
    assert.equal((await call('/api/diagnostics/batch', { token: scanner, method: 'POST', body: { items: [session(9)] } })).status, 401);
  });
});
