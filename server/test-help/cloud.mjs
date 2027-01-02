import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createAccounts } from '../src/cloud/accounts.mjs';
import { loadCloudConfig } from '../src/cloud/config.mjs';
import { createPasswords } from '../src/cloud/passwords.mjs';
import { createCloud } from '../src/cloud/server.mjs';

/* The commercial server for the tests: a folder of its own, this computer only, invented people. */

export const ORIGIN = 'https://app.example';
export const PASSWORD = 'long enough 1';
export const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'cloud-'));
export const cleanDir = (dir) => fs.rmSync(dir, { recursive: true, force: true });

export async function startCloud(dir, { env = {}, ...over } = {}) {
  const config = loadCloudConfig({ DATA_DIR: dir, PORT: '0', ALLOWED_ORIGINS: ORIGIN, SIGNUP: 'open', ...env });
  const logs = [];
  const quick = createPasswords({ N: 1024 });
  const wide = { signup: { max: 1000 }, address: { max: 1000 } };
  const cloud = createCloud({
    config,
    log: (m) => logs.push(m),
    fetchImpl: async () => new Response('', { status: 201 }),
    accounts: (o) => createAccounts({ ...o, passwords: quick, limits: { ...wide, ...o.limits } }),
    ...over,
  });
  const port = await cloud.start();
  const base = `http://127.0.0.1:${port}`;

  async function call(p, { token, method, body, headers = {}, via = false } = {}) {
    const raw = body instanceof Uint8Array;
    const r = await fetch(base + (via ? '/api/via' : p), {
      method: method ?? (body === undefined ? 'GET' : raw ? 'PUT' : 'POST'),
      headers: { 'X-Sync': '2', ...(via ? { 'X-Path': p } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': raw ? 'image/jpeg' : 'application/json' }), ...headers },
      body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
    });
    return r;
  }
  /** An answer as it is: its status and its json. */
  async function ask(p, o) {
    const r = await call(p, o);
    const t = await r.text();
    let j;
    try {
      j = JSON.parse(t);
    } catch {
      j = undefined;
    }
    return { status: r.status, headers: r.headers, text: t, ...(j && typeof j === 'object' ? j : {}) };
  }
  async function ok(p, o) {
    const r = await ask(p, o);
    assert.equal(r.status, 200, `${p}: ${r.status} ${r.text.slice(0, 200)}`);
    return r;
  }
  const install = () => `install-${crypto.randomBytes(8).toString('hex')}`;
  const signUp = (login, more = {}) => ok('/api/account/register', { body: { garageName: `Garage of ${login}`, country: 'KZ', name: `Person ${login}`, login, password: PASSWORD, device: 'Phone', install: install(), ...more } });
  /** A person asked into the garage of `by`, signed in on a device of his. */
  async function member(by, role, login, more = {}) {
    const { code } = await ok('/api/account/invite', { token: by.token, body: { role } });
    return ok('/api/account/join', { body: { code, login, password: PASSWORD, name: `Person ${login}`, device: 'Phone', install: install(), ...more } });
  }
  const push = (who, ...changes) => ask('/api/sync/push', { token: who.token, body: { changes } });
  async function pull(who, since = 0) {
    const r = await ok(`/api/sync/pull?since=${since}`, { token: who.token });
    return r;
  }
  return { cloud, config, logs, base, call, ask, ok, install, signUp, member, push, pull, stop: () => cloud.stop(500) };
}

export const jpeg = (fill, size = 400) => {
  const b = Buffer.alloc(size, fill);
  b[0] = 0xff;
  b[1] = 0xd8;
  return new Uint8Array(b);
};
export const shaOf = (b) => crypto.createHash('sha256').update(b).digest('hex');

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** A request with its address exactly as it is given (fetch drops what follows «#»). */
export function raw(base, { path: p, method = 'GET', headers = {}, body }) {
  const u = new URL(base);
  return new Promise((ok, no) => {
    const r = http.request({ host: u.hostname, port: u.port, path: p, method, headers }, (res) => {
      const c = [];
      res.on('data', (d) => c.push(d));
      res.on('end', () => ok({ status: res.statusCode, body: Buffer.concat(c) }));
    });
    r.on('error', no);
    r.end(body);
  });
}
/** A question whose body has begun and waits: `finish()` sends the rest. `size` — how much its header promises. */
export function held(base, p, { token, body, size, sent = 1, headers = {} } = {}) {
  const u = new URL(base);
  const s = Buffer.from(JSON.stringify(body ?? {}));
  const r = http.request({ host: u.hostname, port: u.port, path: p, method: 'POST', headers: { 'X-Sync': '2', ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json', 'Content-Length': size ?? s.length, ...headers } });
  const done = new Promise((ok) => {
    r.on('response', (res) => {
      let t = '';
      res.on('data', (d) => (t += d));
      res.on('end', () => ok({ status: res.statusCode, text: t, ...(/^\{/.test(t) ? JSON.parse(t) : {}) }));
    });
    r.on('error', () => ok({ status: 0, text: '' }));
  });
  r.write(size ? Buffer.concat([s.subarray(0, -1), Buffer.alloc(sent, 0x20)]) : s.subarray(0, sent));
  return {
    done,
    drop: () => r.destroy(),
    finish() {
      r.end(s.subarray(sent));
      return done;
    },
  };
}
