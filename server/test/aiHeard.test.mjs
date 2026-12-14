import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createAi } from '../src/ai.mjs';
import { createApi, createPairing } from '../src/api.mjs';
import { loadConfig } from '../src/config.mjs';
import { createEvents } from '../src/events.mjs';
import { openStore } from '../src/store.mjs';

/*
 * v1.78 (the owner's note #55) — the talk recorded while a job's lines were added, written down by the garage's AI: the recording sent
 * as m4a (an iPhone's mp4), the answer in the manager's language, «no words» when nothing is written; the same recording asked twice —
 * from memory (never on disk); the app's route by the note's media id: its file read here, not on the server yet — 404, not a
 * recording — 400. Every sound and word is made up.
 */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-heard-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const KEY = { GEMINI_API_KEY: 'AQ.k-1234567890123456' };
const answer = (obj) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
const AUDIO = { type: 'audio/mp4', data: Buffer.alloc(900, 7).toString('base64') };

describe('v1.78: the lines recording question', () => {
  it('the recording as m4a, the words in the manager’s language; asked again — from memory', async () => {
    const bodies = [];
    const f = async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      return answer({ speech: 'words', text: '— Колодки передние. — И масло.', brief: 'Передние колодки\nМасло', translated: '', from: 'ru' });
    };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f });
    const r = await ai.heard({ audio: AUDIO, to: 'ru', key: 'n1:abc' });
    assert.deepEqual([r.speech, r.text, r.brief, r.from], ['words', '— Колодки передние. — И масло.', 'Передние колодки\nМасло', 'ru']);
    assert.equal(bodies.length, 1);
    const parts = bodies[0].contents[0].parts;
    assert.equal(parts.find((p) => p.inline_data)?.inline_data.mime_type, 'audio/m4a');
    const words = parts.map((p) => p.text ?? '').join('\n');
    assert.match(words, /Russian/);
    assert.match(words, /none/);
    await ai.heard({ audio: AUDIO, to: 'ru', key: 'n1:abc' });
    assert.equal(bodies.length, 1);
  });

  it('«words» with nothing written — unclear; no speech — nothing kept of it; not a recording — refused', async () => {
    let said = { speech: 'words', text: ' … ', brief: 'x', translated: '', from: '' };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: async () => answer(said) });
    const a = await ai.heard({ audio: AUDIO, key: 'n2' });
    assert.deepEqual([a.speech, a.text, a.brief], ['unclear', '', '']);
    said = { speech: 'none', text: 'шум', brief: 'шум', translated: 'noise', from: '' };
    const b = await ai.heard({ audio: AUDIO, key: 'n3' });
    assert.deepEqual([b.speech, b.text, b.brief, b.translated], ['none', '', '', '']);
    await assert.rejects(() => ai.heard({ audio: { type: 'image/jpeg', data: AUDIO.data }, key: 'n4' }), /no voice/);
  });
});

describe('v1.78: the app’s route', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-heard-api-'));
  const config = loadConfig({ DATA_DIR: tmp, ALLOWED_ORIGINS: 'https://app.example' });
  const store = openStore(tmp, { keepBackups: 2 });
  const pairing = createPairing();
  const events = createEvents({ pingMs: 200, holdMs: 300 });
  const asked = [];
  const ai = { on: () => true, allow: () => {}, heard: async (q) => (asked.push(q), { speech: 'words', text: 'ok', brief: '', translated: '', from: 'ru' }) };
  let base = '';
  let server;
  let token = '';
  const call = (p, { method = 'GET', body, headers = {} } = {}) =>
    fetch(base + p, {
      method,
      headers: { 'X-Sync': '2', Authorization: `Bearer ${token}`, ...(body && !(body instanceof Uint8Array) ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body instanceof Uint8Array ? body : body ? JSON.stringify(body) : undefined,
    });
  before(async () => {
    server = createServer(createApi({ store, config, pairing, log: () => {}, onSeen: () => {}, events, ai }));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const { code } = pairing.issue();
    const r = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'X-Sync': '2', 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name: 'Phone', install: 'install-heard-1' }) });
    token = (await r.json()).token;
  });
  after(() => {
    events.closeAll();
    server.close();
    store.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('POST /api/ai/heard — the note’s recording read here and asked; not here yet — 404; a photo — 400', async () => {
    assert.equal((await call('/api/ai/heard', { method: 'POST', body: { id: 'voice-1', to: 'ru' } })).status, 404);
    await call('/api/sync/push', { method: 'POST', body: { changes: [{ t: 'media', k: 'voice-1', d: { id: 'voice-1', kind: 'voice', mime: 'audio/mp4', createdAt: '2026-12-14T10:00:00.000Z' } }] } });
    const bytes = new Uint8Array(400).fill(9);
    assert.equal((await call('/api/media/voice-1/blob', { method: 'PUT', body: bytes, headers: { 'Content-Type': 'audio/mp4', 'X-Size': '400' } })).status, 200);
    const r = await call('/api/ai/heard', { method: 'POST', body: { id: 'voice-1', to: 'en' } });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).speech, 'words');
    assert.equal(asked.length, 1);
    assert.equal(asked[0].audio.type, 'audio/mp4');
    assert.equal(Buffer.from(asked[0].audio.data, 'base64').length, 400);
    assert.equal(asked[0].to, 'en');
    assert.match(asked[0].key, /^voice-1:/);
    await call('/api/sync/push', { method: 'POST', body: { changes: [{ t: 'media', k: 'photo-1', d: { id: 'photo-1', kind: 'photo', mime: 'image/jpeg', createdAt: '2026-12-14T10:00:00.000Z' } }] } });
    await call('/api/media/photo-1/blob', { method: 'PUT', body: new Uint8Array([255, 216, 255, 1]), headers: { 'Content-Type': 'image/jpeg', 'X-Size': '4' } });
    assert.equal((await call('/api/ai/heard', { method: 'POST', body: { id: 'photo-1' } })).status, 400);
    assert.equal((await call('/api/ai/heard', { method: 'POST', body: { id: '../etc' } })).status, 404);
    assert.equal(asked.length, 1);
  });
});
