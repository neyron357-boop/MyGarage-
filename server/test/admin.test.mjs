import assert from 'node:assert/strict';
import http, { createServer } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createAdmin } from '../src/admin.mjs';
import { fileHead } from '../src/fileType.mjs';

/* v1.143.5 (the audit Б-09, Б-05): the server's own page takes no command from another site; a file never leaves as a page. */

const done = [];
const log = [];
let server;
let port = 0;
before(async () => {
  const store = { devices: () => [], mainDevice: () => null, metaGet: () => '', metaSet: () => {}, counts: () => ({}), revoke: (id) => done.push(`revoke ${id}`), push: () => (done.push('records'), 7), renumber: () => (done.push('renumber'), { rev: 1 }) };
  const admin = createAdmin({
    store,
    config: { dataDir: 'x', adminHost: '127.0.0.1', tunnelExe: 'x' },
    pairing: { current: () => ({ code: '123456' }), issue: () => (done.push('code'), { code: '654321' }) },
    publicUrl: () => '',
    tunnel: { available: () => true, on: () => false, url: () => '', start: () => done.push('tunnel'), stop: () => done.push('tunnel off') },
    ai: { status: () => ({}), setKey: () => done.push('key') },
    wa: { status: () => ({}), admin: async (w) => done.push(`wa ${w}`) },
    mirror: { status: () => ({}), setOneDrive: () => done.push('mirror') },
    mechanics: { headPinDrop: () => done.push('pin') },
    log: (m) => log.push(m),
  });
  server = createServer(admin);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(() => server.close());

/** Asked exactly so (fetch does not let the Host and the Origin be said). */
const ask = (method, path, headers = {}, body = '') =>
  new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path, headers: { Host: `localhost:${port}`, ...headers } }, (res) => {
      let text = '';
      res.on('data', (c) => (text += c));
      res.on('end', () => resolve({ status: res.statusCode, text, headers: res.headers }));
    });
    r.on('error', reject);
    r.end(body);
  });

const KEY = JSON.stringify({ key: 'A'.repeat(30) });
const COMMANDS = [['/code'], ['/mirror?onedrive=1'], ['/tunnel?on=1'], ['/renumber', '{}'], ['/records', '{"changes":[]}'], ['/parts-pin'], ['/ai-key', KEY], ['/wa/logout'], ['/revoke?id=d1']];

describe('this computer’s page', () => {
  it('takes no command from another site', async () => {
    const own = { 'X-MyGarage-Page': '1', 'Content-Type': 'application/json' };
    for (const [path, body] of COMMANDS) {
      const from = [
        // a form of a site open here
        { Origin: 'https://evil.example', 'Content-Type': 'text/plain', 'Sec-Fetch-Site': 'cross-site' },
        // an old browser that says nothing of where it comes from
        { 'Content-Type': 'application/x-www-form-urlencoded' },
        { 'Content-Type': 'text/plain' },
        // a sandboxed frame, another port of this computer (the app itself, a file opened from a chat)
        { ...own, Origin: 'null' },
        { ...own, Origin: 'http://127.0.0.1:8787' },
        { ...own, 'Sec-Fetch-Site': 'same-site' },
        // a site that calls itself this computer
        { ...own, Host: `evil.example:${port}`, Origin: `http://evil.example:${port}`, 'Sec-Fetch-Site': 'same-origin' },
      ];
      for (const h of from) assert.equal((await ask('POST', path, h, body)).status, 403, `${path} ${JSON.stringify(h)}`);
    }
    assert.deepEqual(done, []);
    assert.ok(log.length && log.every((l) => /refused/.test(l)));
  });

  it('tells its code to no other name', async () => {
    assert.equal((await ask('GET', '/status.json', { Host: `evil.example:${port}` })).status, 403);
    assert.equal((await ask('GET', '/', { Host: 'localhost.evil.example' })).status, 403);
    for (const Host of [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`]) assert.equal((await ask('GET', '/status.json', { Host })).status, 200, Host);
    const page = await ask('GET', '/');
    assert.equal(page.headers['x-frame-options'], 'DENY');
    assert.equal((page.text.match(/method: 'POST'/g) || []).length, 1, 'every command of the page goes with its mark');
  });

  it('does what the page itself and a script on this computer ask; the journal says what, never a key', async () => {
    for (const [path, body] of COMMANDS) {
      const r = await ask('POST', path, { 'X-MyGarage-Page': '1', Origin: `http://localhost:${port}`, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }, body);
      assert.ok(r.status < 300, `${path} ${r.status}`);
    }
    assert.deepEqual(done, ['code', 'mirror', 'tunnel', 'renumber', 'records', 'pin', 'key', 'wa logout', 'revoke d1']);
    assert.equal((await ask('POST', '/records', { 'Content-Type': 'application/json' }, '{"changes":[]}')).status, 200);
    assert.ok(log.some((l) => /page: \/ai-key$/.test(l)));
    assert.ok(!log.some((l) => /AAAA|654321/.test(l)));
  });
});

describe('a file’s type on its way out (fileType.mjs)', () => {
  it('pictures, films, sounds and PDFs as they are', () => {
    for (const t of ['image/jpeg', 'image/png', 'video/mp4', 'audio/ogg; codecs=opus', 'application/pdf']) assert.deepEqual(fileHead(t), { 'Content-Type': t });
  });
  it('anything a browser could run — a file to save', () => {
    for (const t of ['text/html', 'image/svg+xml', 'application/xhtml+xml', 'text/xml', 'text/plain', 'application/pdf+html'])
      assert.deepEqual(fileHead(t), { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment', 'X-Content-Type-Options': 'nosniff' }, t);
    assert.deepEqual(fileHead(''), { 'Content-Type': 'application/octet-stream', 'Content-Disposition': 'attachment' });
  });
});
