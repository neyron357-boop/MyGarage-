import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApi, createPairing } from '../src/api.mjs';
import { loadConfig } from '../src/config.mjs';
import { createEvents } from '../src/events.mjs';
import { openStore } from '../src/store.mjs';

/*
 * v1.14: a talk's photos reach the AI — the work group's (v1.12) and a customer's chat: the app gives each as `{ id, label }`
 * (its message, its short id in the lines); until v1.14 the object was taken for an id and no photo was ever fetched.
 */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-talk-'));
const config = loadConfig({ DATA_DIR: dir, ALLOWED_ORIGINS: 'https://app.example' });
const store = openStore(dir, { keepBackups: 2 });
const pairing = createPairing();
const events = createEvents({ pingMs: 200, holdMs: 300 });
const fetched = [];
const asked = [];
const wa = {
  mediaBytes: async (id) => {
    fetched.push(id);
    if (id === 'gone') throw new Error('gone');
    return { type: 'image/jpeg', bytes: Buffer.alloc(900, id.length) };
  },
};
const ai = {
  on: () => true,
  allow: () => {},
  group: async (q) => (asked.push(['group', q]), { topics: [] }),
  client: async (q) => (asked.push(['client', q]), { topics: [] }),
};
let base = '';
let server;
let token = '';

before(async () => {
  server = createServer(createApi({ store, config, pairing, log: () => {}, onSeen: () => {}, events, ai, wa }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  const { code } = pairing.issue();
  const r = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'X-Sync': '2', 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name: 'Phone', install: 'install-talk-1' }) });
  token = (await r.json()).token;
});
after(() => {
  events.closeAll();
  server.close();
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const post = (p, body) => fetch(base + p, { method: 'POST', headers: { 'X-Sync': '2', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

describe('v1.14: a talk’s photos to the AI', () => {
  it('a customer’s chat: each photo fetched by its message, labelled with its short id; one gone — the rest go', async () => {
    const r = await post('/api/ai/client', { jobs: [{ n: '412', car: 'Nissan Patrol' }], lines: ['[m1] 10:02 Omar: [photo] here'], earlier: [], lang: 'ru', who: 'Omar', photos: [{ id: 'false_971500000002@c.us_A1', label: 'm1' }, { id: 'gone', label: 'm2' }] });
    assert.equal(r.status, 200);
    assert.deepEqual(fetched.slice(-2), ['false_971500000002@c.us_A1', 'gone']);
    const [kind, q] = asked.at(-1);
    assert.equal(kind, 'client');
    assert.equal(q.who, 'Omar');
    assert.deepEqual(q.images.map((i) => [i.type, i.label]), [['image/jpeg', 'm1']]);
  });

  it('the work group too (a bare id still taken)', async () => {
    await post('/api/ai/group', { jobs: [], lines: ['[m1] 10:02 Ali: [photo]'], earlier: [], lang: 'ru', photos: [{ id: 'false_g_2', label: 'm1' }, 'false_g_3'] });
    const [kind, q] = asked.at(-1);
    assert.equal(kind, 'group');
    assert.deepEqual(q.images.map((i) => i.label), ['m1', '']);
    assert.deepEqual(fetched.slice(-2), ['false_g_2', 'false_g_3']);
  });
});
