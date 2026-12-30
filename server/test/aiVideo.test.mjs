import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createAi, TTS_MODELS } from '../src/ai.mjs';

/* The owner's video (v1.142): the gist of each money, the voice of the whole story. Google is played here; everything is invented. */

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mg-video-'));
const ok = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

test('the gist comes back in the steps’ order, a missing one empty; the same day is not asked twice', async () => {
  let n = 0;
  const ai = createAi({
    dataDir: dir(),
    env: { GEMINI_API_KEY: 'k' },
    fetchImpl: async () => {
      n++;
      return ok({ candidates: [{ content: { parts: [{ text: JSON.stringify({ steps: [{ key: 's2', title: 'Fuel', say: 'Fuel, 60 dirhams.' }, { key: 's1', title: 'Front brakes', say: 'We paid 435 dirhams.' }] }) }] }, finishReason: 'STOP' }], usageMetadata: {} });
    },
  });
  const steps = ['MONEY OUT: 435 dirhams', 'MONEY OUT: 60 dirhams', 'MONEY IN: 90 dirhams'];
  const r = await ai.dayVideo({ steps });
  assert.deepEqual(r.steps.map((s) => s.title), ['Front brakes', 'Fuel', '']);
  await ai.dayVideo({ steps });
  assert.equal(n, 1);
  assert.deepEqual(await ai.dayVideo({}), { steps: [] });
});

test('the story is said in one request; asked again while it is made or after — the same sound', async () => {
  const asked = [];
  const ai = createAi({
    dataDir: dir(),
    env: { GEMINI_API_KEY: 'k' },
    fetchImpl: async (url, init) => {
      asked.push({ url: String(url), text: JSON.parse(init.body).contents[0].parts[0].text });
      return ok({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: Buffer.alloc(4800).toString('base64') } }] } }], usageMetadata: {} });
    },
  });
  const lines = ['Monday.', 'We paid 435 dirhams.', '  '];
  const [a, b] = await Promise.all([ai.storyVoice({ lines }), ai.storyVoice({ lines })]);
  assert.equal(a.data, b.data);
  assert.equal(Buffer.from(a.data, 'base64').toString('latin1', 0, 4), 'RIFF');
  assert.equal(asked.length, 1);
  assert.ok(asked[0].url.includes(TTS_MODELS[0]));
  assert.equal(asked[0].text, 'Monday.\n\nWe paid 435 dirhams.');
  await assert.rejects(ai.storyVoice({ lines: [] }), (e) => e.status === 400);
});

test('no key — no voice, said at once', async () => {
  const ai = createAi({ dataDir: dir(), env: {}, fetchImpl: async () => assert.fail('asked') });
  await assert.rejects(ai.storyVoice({ lines: ['a'] }), (e) => e.status === 503);
});
