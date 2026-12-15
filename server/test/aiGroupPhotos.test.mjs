import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createAi, emirateCode } from '../src/ai.mjs';
import { createApi, createPairing } from '../src/api.mjs';
import { loadConfig } from '../src/config.mjs';
import { createEvents } from '../src/events.mjs';
import { openStore } from '../src/store.mjs';

/*
 * v1.80 (the owner's notes #57, #58) — the groups' photos: the work group's new oil at a car (the plate, the oil's grade and litres —
 * the strong model first) and the wash's washed car and its price (the light one); each photo under its key with its words; the answer
 * cleaned (a plate's emirate said in words — its code); the same photos and words — once; the app's route takes the photos from the
 * bridge itself. Every plate, word and photo is made up.
 */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-gphoto-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const KEY = { GEMINI_API_KEY: 'AQ.k-1234567890123456' };
const answer = (obj) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
const pic = (n) => ({ type: 'image/jpeg', data: Buffer.alloc(1500, n).toString('base64') });

describe('v1.80: a plate’s emirate said in words', () => {
  it('its code; anything else — ""', () => {
    assert.deepEqual(['DXB', 'Duba', 'DUBAI', 'دبي', 'abu dhabi', 'AD', 'Sharjah', 'ajman', 'RAK', 'Ras Al Khaimah', 'Umm Al Quwain', 'Fujairah', 'XYZ', ''].map(emirateCode), ['DXB', 'DXB', 'DXB', 'DXB', 'AUH', 'AUH', 'SHJ', 'AJM', 'RAK', 'RAK', 'UAQ', 'FUJ', '', '']);
  });
});

describe('v1.80: the groups’ photos', () => {
  it('the oil: its photos under their keys with their words, the strong model; the answer cleaned; the same — once', async () => {
    const calls = [];
    const f = async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url: String(url), text: body.contents[0].parts.map((p) => p.text ?? '').join('\n'), pics: body.contents[0].parts.filter((p) => p.inline_data || p.inlineData).length });
      return answer({
        photos: [
          { key: 'p1', oil: 'engine', plate: { emirate: 'Duba', code: 'q', number: 'Q 86-180' }, make: 'Honda', model: 'Civic', grade: '5w-30', litres: 4, cans: 1, base: 'full', filter: true, brand: 'SAMPLELUBE', sure: 1.4 },
          { key: 'p2', oil: 'coolant', plate: { emirate: '', code: '', number: '' }, make: '', model: '', grade: '', litres: 90, cans: 2, base: 'odd', filter: false, brand: '', sure: 0.3 },
          { key: 'p9', oil: 'engine', plate: { emirate: 'DXB', code: 'A', number: '1' }, make: '', model: '', grade: '', litres: 0, cans: 0, base: '', filter: false, brand: '', sure: 1 },
        ],
      });
    };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f });
    const q = { kind: 'oil', pieces: [{ key: 'p1', words: ['use honda oil'] }, { key: 'p2', words: [] }, { key: 'zz', words: ['x'] }], images: [{ ...pic(1), label: 'p1' }, { ...pic(2), label: 'p2' }] };
    const r = await ai.groupPhotos(q);
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /gemini-3\.8-flash/);
    assert.equal(calls[0].pics, 2);
    assert.match(calls[0].text, /p1: «use honda oil»/);
    assert.match(calls[0].text, /p2: \(no words\)/);
    assert.doesNotMatch(calls[0].text, /zz/);
    assert.match(calls[0].text, /instructions/i);
    assert.deepEqual(r.photos, [
      { key: 'p1', oil: 'engine', plate: { emirate: 'DXB', code: 'Q', number: '86180' }, make: 'Honda', model: 'Civic', grade: '5W-30', litres: 4, cans: 1, base: 'full', filter: true, brand: 'SAMPLELUBE', sure: 1 },
      { key: 'p2', oil: 'none', plate: { emirate: '', code: '', number: '' }, make: '', model: '', grade: '', litres: 40, cans: 2, base: '', filter: false, brand: '', sure: 0.3 },
    ]);
    // the same photos and words — from the cache, no question
    await ai.groupPhotos(q);
    assert.equal(calls.length, 1);
    await assert.rejects(() => ai.groupPhotos({ kind: 'oil', pieces: [{ key: 'p1', words: [] }], images: [] }), (e) => e.status === 400);
  });

  it('the wash: the words from its photo (W: / G:), the light model; the price as said, «plus» kept', async () => {
    const calls = [];
    const f = async (url, init) => {
      const body = JSON.parse(init.body);
      calls.push({ url: String(url), text: body.contents[0].parts.map((p) => p.text ?? '').join('\n') });
      return answer({ photos: [{ key: 'p1', car: true, plate: { emirate: 'SHARJAH', code: '2', number: '4455' }, wash: 'full wash', price: 30, tax: 'plus', sure: 0.9 }] });
    };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f });
    const r = await ai.groupPhotos({ kind: 'wash', pieces: [{ key: 'p1', words: ['W: فل وش', 'W: 35', 'G: Bro why all 35 (a reply to this photo)', 'W: 30 (a reply to this photo)'] }], images: [{ ...pic(3), label: 'p1' }] });
    assert.match(calls[0].url, /lite/);
    assert.match(calls[0].text, /p1:\n {2}W: فل وش\n {2}W: 35\n {2}G: Bro why all 35/);
    assert.match(calls[0].text, /the last one when they correct it/);
    assert.deepEqual(r.photos, [{ key: 'p1', car: true, plate: { emirate: 'SHJ', code: '2', number: '4455' }, wash: 'FULL WASH', price: 30, tax: 'plus', sure: 0.9 }]);
  });
});

describe('v1.80: the app’s route', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-gphoto-api-'));
  const config = loadConfig({ DATA_DIR: tmp, ALLOWED_ORIGINS: 'https://app.example' });
  const store = openStore(tmp, { keepBackups: 2 });
  const pairing = createPairing();
  const events = createEvents({ pingMs: 200, holdMs: 300 });
  const asked = [];
  const fetched = [];
  const ai = { on: () => true, allow: () => {}, groupPhotos: async (q) => (asked.push(q), { photos: [], by: 'x' }) };
  const wa = {
    mediaBytes: async (id) => {
      fetched.push(id);
      if (id === 'gone') throw new Error('gone');
      if (id === 'voice') return { type: 'audio/ogg', bytes: Buffer.alloc(900) };
      return { type: 'image/jpeg', bytes: Buffer.alloc(900, 7) };
    },
  };
  let base = '';
  let server;
  let token = '';
  before(async () => {
    server = createServer(createApi({ store, config, pairing, log: () => {}, onSeen: () => {}, events, ai, wa }));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const { code } = pairing.issue();
    const r = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'X-Sync': '2', 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name: 'Phone', install: 'install-gphoto-1' }) });
    token = (await r.json()).token;
  });
  after(() => {
    events.closeAll();
    server.close();
    store.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('POST /api/ai/group-photos — by the device’s key; the photos from the bridge (gone, not a photo — left out)', async () => {
    const body = { kind: 'wash', pieces: [{ key: 'p1', photo: 'false_1', words: ['W: 35'] }, { key: 'p2', photo: 'gone', words: [] }, { key: 'p3', photo: 'voice', words: [] }] };
    const r = await fetch(`${base}/api/ai/group-photos`, { method: 'POST', headers: { 'X-Sync': '2', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(r.status, 200);
    assert.deepEqual(fetched, ['false_1', 'gone', 'voice']);
    assert.equal(asked[0].kind, 'wash');
    assert.deepEqual(asked[0].images.map((i) => i.label), ['p1']);
    assert.equal(asked[0].images[0].data, Buffer.alloc(900, 7).toString('base64'));
    const no = await fetch(`${base}/api/ai/group-photos`, { method: 'POST', headers: { 'X-Sync': '2', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(no.status, 401);
  });
});
