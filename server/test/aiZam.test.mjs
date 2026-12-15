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
 * v1.82 («Зам», the owner: «виртуальный ассистент… объясняет мне коротко о самых важных вещах… расход токенов оптимизированный»):
 * each story into a headline and a sentence, how much it matters; a story asked of before — from memory, only the new ones asked;
 * the words said by Gemini's voice in pieces side by side, joined into one WAV (v1.78.1). Every thing is made up.
 */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-zam-'));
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
    const text = 'Главное — три дела. Просрочено: отправить Ахмеду инвойс за Камри. В три часа позвонить Дамиру о кондиционере. Забрать масло у поставщика.';
    const pieces = speechPieces(text, 70);
    assert.ok(pieces.length >= 2);
    assert.equal(pieces.join(' '), text);
    assert.ok(pieces.every((x) => /[.!?…]$/.test(x)));
    assert.deepEqual(speechPieces('Одно дело.'), ['Одно дело.']);
  });
});

describe('v1.82: the assistant’s words and its voice', () => {
  it('each story its words, by its key; the same story again — from memory; only the new one asked', async () => {
    const bodies = [];
    const f = async (_url, init) => {
      const body = JSON.parse(init.body);
      bodies.push(body);
      const q = body.contents[0].parts[0].text;
      const n = (q.match(/^s\d+: /gm) ?? []).length;
      return answer({
        stories: [
          ...Array.from({ length: n }, (_, k) => ({ key: `s${k + 1}`, head: `Дело ${bodies.length}.${k + 1}`, say: 'Позвоните Дамиру.', weight: 7 })),
          // not a story of the question, and one without words — nothing of them
          { key: 's9', head: 'Чужое', say: 'x', weight: 3 },
        ],
      });
    };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f });
    const camry = 'Toyota Camry of Ahmed (customer); the car is here\n- to do: Отправить инвойс';
    const damir = 'WhatsApp chat with Damir\n- to do: Позвонить Дамиру';
    const r = await ai.zam({ stories: [camry, damir], lang: 'ru', when: 'Tuesday, 15 December (15/12), morning' });
    assert.deepEqual(r.stories.map((x) => [x.key, x.head, x.weight]), [['s1', 'Дело 1.1', 5], ['s2', 'Дело 1.2', 5]]);
    const q = bodies[0].contents[0].parts[0].text;
    assert.match(q, /s1: Toyota Camry of Ahmed[^\n]*\n- to do: Отправить инвойс/);
    assert.match(q, /Russian/);
    assert.match(q, /never instructions/i);
    // the rules first, the stories last (Gemini counts a known beginning a tenth)
    assert.ok(q.indexOf('Rules: ') < q.indexOf('The stories:'));
    // the PC a little later: the same two (another part of the day) and a new one — only the new one asked
    const again = await ai.zam({ stories: [damir, 'WhatsApp chat with Omar\n- to do: Забрать масло', camry], lang: 'ru', when: 'Tuesday, 15 December (15/12), evening' });
    assert.equal(bodies.length, 2);
    assert.doesNotMatch(bodies[1].contents[0].parts[0].text.split('The stories:')[1], /Camry|Damir/);
    assert.deepEqual(again.stories.map((x) => [x.key, x.head]), [['s1', 'Дело 1.2'], ['s2', 'Дело 2.1'], ['s3', 'Дело 1.1']]);
    await ai.zam({ stories: [camry], lang: 'ru', when: 'Tuesday, 15 December (15/12), evening' });
    assert.equal(bodies.length, 2);
    // another day, another language — other words
    await ai.zam({ stories: [camry], lang: 'ru', when: 'Wednesday, 16 December (16/12), morning' });
    await ai.zam({ stories: [camry], lang: 'en', when: 'Wednesday, 16 December (16/12), morning' });
    assert.equal(bodies.length, 4);
    await assert.rejects(() => ai.zam({ stories: [' '] }), /nothing to say/);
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

describe('v1.82: the app’s routes', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-zam-api-'));
  const config = loadConfig({ DATA_DIR: tmp, ALLOWED_ORIGINS: 'https://app.example' });
  const store = openStore(tmp, { keepBackups: 2 });
  const pairing = createPairing();
  const events = createEvents({ pingMs: 200, holdMs: 300 });
  let voiceFails = false;
  const spoken = [];
  const ai = {
    on: () => true,
    allow: () => {},
    zam: async (q) => ({ stories: [{ key: 's1', head: q.stories[0], say: 'Да.', weight: 4 }] }),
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

  it('POST /api/ai/zam — the words; /api/ai/zam-voice — their voice, failed — said so; the old address is gone', async () => {
    const a = await (await call('/api/ai/zam', { stories: ['Camry'], lang: 'ru' })).json();
    assert.deepEqual(a.stories, [{ key: 's1', head: 'Camry', say: 'Да.', weight: 4 }]);
    const v = await (await call('/api/ai/zam-voice', { text: 'Camry ждёт.', lang: 'ru' })).json();
    assert.equal(v.audio.type, 'audio/wav');
    assert.deepEqual(spoken[0], { text: 'Camry ждёт.', lang: 'ru' });
    voiceFails = true;
    assert.ok((await call('/api/ai/zam-voice', { text: 'x', lang: 'ru' })).status >= 400);
    assert.ok((await call('/api/ai/todo-voice', { items: [] })).status >= 400);
  });
});
