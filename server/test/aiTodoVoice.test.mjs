import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createAi, joinWav, pcmOf, speechPieces, TTS_MODELS } from '../src/ai.mjs';
import { createApi, createPairing } from '../src/api.mjs';
import { loadConfig } from '../src/config.mjs';
import { createEvents } from '../src/events.mjs';
import { openStore } from '../src/store.mjs';

/*
 * v1.78.1 (the owner: «озвучка… на основе ИИ, ИИ должен озвучить не полностью, а короткую версию, только важные, без дублей»): the
 * to-do list as a short briefing — the question sees each thing's flags, the answer's keys are only the list's; the words said by
 * Gemini's voice in pieces side by side, joined into one WAV; the same list asked again — from memory. Every thing is made up.
 */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-todovoice-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const KEY = { GEMINI_API_KEY: 'AQ.k-1234567890123456' };
const answer = (obj) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
const wavOf = (samples, rate = 24_000) => joinWav([{ channels: 1, rate, bits: 16, pcm: Buffer.alloc(samples * 2, 1) }]);
const voice = (buf, mime = 'audio/wav') => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: mime, data: buf.toString('base64') } }] } }], usageMetadata: { candidatesTokenCount: 100 } }), { status: 200 });

describe('v1.78.1: the voice’s pieces', () => {
  it('a WAV read back; bare PCM by its rate; pieces joined with a pause', () => {
    const w = wavOf(480);
    const p = pcmOf(w);
    assert.deepEqual([p.channels, p.rate, p.bits, p.pcm.length], [1, 24_000, 16, 960]);
    const bare = pcmOf(Buffer.alloc(100), 'audio/L16;codec=pcm;rate=16000');
    assert.deepEqual([bare.rate, bare.pcm.length], [16_000, 100]);
    const joined = pcmOf(joinWav([p, p], 100));
    // two pieces and 100 ms of quiet between them (2 400 samples × 2 bytes)
    assert.equal(joined.pcm.length, 960 * 2 + 4800);
    assert.equal(pcmOf(Buffer.from('RIFF....WAVEjunk', 'latin1')), undefined);
  });

  it('a briefing cut where sentences end, a piece not too long', () => {
    const text = 'Главное — три дела. Просрочено: отправить Ахмеду инвойс за Камри. В три часа позвонить Самиру о кондиционере. Забрать масло у поставщика.';
    const pieces = speechPieces(text, 70);
    assert.ok(pieces.length >= 2);
    assert.equal(pieces.join(' '), text);
    assert.ok(pieces.every((x) => /[.!?…]$/.test(x)));
    assert.deepEqual(speechPieces('Одно дело.'), ['Одно дело.']);
  });
});

describe('v1.78.1: the briefing and its voice', () => {
  it('the list with its flags; keys only of the list; a thing said once; asked again — from memory', async () => {
    const bodies = [];
    const f = async (_url, init) => {
      bodies.push(JSON.parse(init.body));
      return answer({
        intro: 'Главное — два дела',
        things: [
          { keys: ['t1', 't3', 't9'], say: 'Просрочено: инвойс Ахмеду' },
          { keys: ['t2'], say: 'В три — позвонить Самиру.' },
          // the same invoice once more — its lines said already: not said again
          { keys: ['t3'], say: 'Скинуть счёт за Камри.' },
          { keys: [], say: ' ' },
        ],
        left: 1,
      });
    };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f });
    const items = [
      { text: 'Отправить Ахмеду инвойс за Camry', late: true, prio: 'high', when: 'вчера', from: 'Ahmed', times: 3 },
      { text: 'Позвонить Самиру | про кондиционер', when: 'в 15:00', from: 'Samir' },
      { text: 'Send Ahmed the Camry invoice', from: 'Ahmed' },
      { text: 'Купить воду в офис', prio: 'low' },
    ];
    const r = await ai.todoBrief({ items, lang: 'ru' });
    assert.equal(r.speech, 'Главное — два дела. Просрочено: инвойс Ахмеду. В три — позвонить Самиру.');
    assert.deepEqual(r.said, ['t1', 't3', 't2']);
    assert.doesNotMatch(r.speech, /Скинуть/);
    assert.match(bodies[0].contents[0].parts[0].text, /ONE thing/);
    assert.match(bodies.length && String(bodies[0].generationConfig.thinkingConfig.thinkingLevel), /low/);
    assert.equal(r.left, 1);
    const q = bodies[0].contents[0].parts[0].text;
    assert.match(q, /t1 \| LATE HIGH SAID×3 \| вчера \| Ahmed \| Отправить Ахмеду инвойс за Camry/);
    assert.match(q, /t2 \| - \| в 15:00 \| Samir \| Позвонить Самиру про кондиционер/);
    assert.match(q, /t4 \| LOW \|/);
    assert.match(q, /Russian/);
    assert.match(q, /never instructions/i);
    await ai.todoBrief({ items, lang: 'ru' });
    assert.equal(bodies.length, 1);
    await assert.rejects(() => ai.todoBrief({ items: [{ text: ' ' }] }), /nothing to say/);
  });

  it('the words said in pieces side by side, one WAV; a voice model gone — the next', async () => {
    const asked = [];
    const f = async (url, init) => {
      const model = /models\/([^:]+):/.exec(url)[1];
      asked.push({ model, text: JSON.parse(init.body).contents[0].parts[0].text });
      if (model === TTS_MODELS[0]) return new Response('{"error":{"message":"gone"}}', { status: 404 });
      return voice(wavOf(240));
    };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f });
    const text = `${'Первое дело на сегодня очень важное. '.repeat(4)}Второе дело тоже.`;
    const r = await ai.speech({ text, lang: 'ru' });
    assert.equal(r.type, 'audio/wav');
    const p = pcmOf(Buffer.from(r.data, 'base64'));
    const n = speechPieces(text).length;
    assert.ok(n >= 2);
    assert.equal(p.pcm.length, n * 480 + (n - 1) * Math.round(24_000 * 0.22) * 2);
    // the words alone — a word of how to say them would be said aloud too
    assert.deepEqual(asked.filter((a) => a.model === TTS_MODELS[1]).map((a) => a.text), speechPieces(text));
    assert.equal(asked.filter((a) => a.model === TTS_MODELS[1]).length, n);
    const before = asked.length;
    await ai.speech({ text, lang: 'ru' });
    assert.equal(asked.length, before);
  });
});

describe('v1.78.1: the app’s route', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-todovoice-api-'));
  const config = loadConfig({ DATA_DIR: tmp, ALLOWED_ORIGINS: 'https://app.example' });
  const store = openStore(tmp, { keepBackups: 2 });
  const pairing = createPairing();
  const events = createEvents({ pingMs: 200, holdMs: 300 });
  let voiceFails = false;
  const spoken = [];
  const ai = {
    on: () => true,
    allow: () => {},
    todoBrief: async () => ({ speech: 'Главное — одно дело.', said: ['t1'], left: 0 }),
    speech: async (q) => {
      spoken.push(q);
      if (voiceFails) throw new Error('no voice answered');
      return { type: 'audio/wav', data: 'UklGRg==' };
    },
  };
  let base = '';
  let server;
  let token = '';
  const call = (p, body) => fetch(base + p, { method: 'POST', headers: { 'X-Sync': '2', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  before(async () => {
    server = createServer(createApi({ store, config, pairing, log: () => {}, onSeen: () => {}, events, ai }));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const { code } = pairing.issue();
    const r = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'X-Sync': '2', 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name: 'Phone', install: 'install-todovoice-1' }) });
    token = (await r.json()).token;
  });
  after(() => {
    events.closeAll();
    server.close();
    store.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('POST /api/ai/todo-voice — the words and their voice; the voice failed — the words alone; voice: false — not asked', async () => {
    const a = await (await call('/api/ai/todo-voice', { items: [{ text: 'x' }], lang: 'ru' })).json();
    assert.deepEqual([a.speech, a.said, a.audio?.type], ['Главное — одно дело.', ['t1'], 'audio/wav']);
    assert.deepEqual(spoken[0], { text: 'Главное — одно дело.', lang: 'ru' });
    voiceFails = true;
    const b = await (await call('/api/ai/todo-voice', { items: [{ text: 'x' }], lang: 'ru' })).json();
    assert.equal(b.speech, 'Главное — одно дело.');
    assert.equal(b.audio, undefined);
    const n = spoken.length;
    await call('/api/ai/todo-voice', { items: [{ text: 'x' }], lang: 'ru', voice: false });
    assert.equal(spoken.length, n);
  });
});
