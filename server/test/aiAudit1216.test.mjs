import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { CACHE_KEYS, createAi, MODELS, priceOf, thinkingFor, TTS_MODELS, usualSeconds, withAsker } from '../src/ai.mjs';
import { openStore } from '../src/store.mjs';

/*
 * v1.86 — the AI audit of 16/12, packages 1–4: the models of today (Н1–Н3), an answer cut short asked again (Н5), each model's
 * counts (Н9), a model passed over by why it failed (С7), a question stopped when its device went away (С8), a voice message heard
 * once for every reader and only what it needs (Т1, Т2), claims let go and tried again (Н6, Н7), the answers of questions asked no
 * more let go (Т5).
 */

const dirs = [];
after(() => dirs.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
/** A folder of its own: the day's counts of one AI are not another's. */
const fresh = () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-ai1216-'));
  dirs.push(d);
  return d;
};
const KEY = { GEMINI_API_KEY: 'AQ.k-1234567890123456' };
const USAGE = { promptTokenCount: 1000, candidatesTokenCount: 100, thoughtsTokenCount: 50 };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const answer = (obj, extra = {}) => json({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] }, finishReason: 'STOP', ...extra }], usageMetadata: USAGE });
const modelOf = (url) => /models\/([^:]+)/.exec(url)?.[1];

function fake(routes) {
  const seen = [];
  const f = async (url, init = {}) => {
    seen.push({ url: String(url), model: modelOf(String(url)), body: init.body ? JSON.parse(init.body) : undefined });
    for (const [re, fn] of routes) if (re.test(String(url))) return fn(String(url), init);
    return new Response('no', { status: 404 });
  };
  return { f, seen };
}
const NAME = { fixed: 'BRAKE PADS', english: 'BRAKE PADS', isPart: true, confidence: 0.9 };

describe('v1.86: the models of today (Н1–Н3)', () => {
  it('3.6-flash instead of 3.5-flash; the TTS model Google stops on 18/12 — gone; «minimal» kept where the model takes it', () => {
    assert.ok(MODELS.includes('gemini-3.6-flash'));
    assert.ok(!MODELS.includes('gemini-3.5-flash'));
    assert.ok(!TTS_MODELS.includes('gemini-3.1-flash-tts-preview'));
    assert.equal(thinkingFor('gemini-3.6-flash', 'minimal'), 'minimal');
    assert.equal(thinkingFor('gemini-3.5-flash-lite', 'minimal'), 'minimal');
    assert.equal(thinkingFor('gemini-3.8-flash', 'minimal'), 'low');
    assert.equal(thinkingFor('gemini-3.8-flash', 'medium'), 'medium');
  });

  it('no temperature in the question (deprecated by Google)', async () => {
    const { f, seen } = fake([[/generateContent/, () => answer(NAME)]]);
    const ai = createAi({ dataDir: fresh(), env: KEY, fetchImpl: f });
    await ai.partName({ name: 'brake pad', make: 'Toyota' });
    const cfg = seen.find((s) => s.body?.generationConfig).body.generationConfig;
    assert.equal('temperature' in cfg, false);
    assert.ok(cfg.thinkingConfig.thinkingLevel);
  });
});

describe('v1.86: an answer cut short is asked again with more room (Н5)', () => {
  it('MAX_TOKENS — the same model asked once more with four times the room; its tokens counted both times', async () => {
    let n = 0;
    const { f, seen } = fake([
      [/generateContent/, () => (n++ === 0 ? json({ candidates: [{ content: { parts: [{ text: '{"fixed": "BRAKE' }] }, finishReason: 'MAX_TOKENS' }], usageMetadata: USAGE }) : answer(NAME))],
    ]);
    const ai = createAi({ dataDir: fresh(), env: KEY, fetchImpl: f });
    const r = await ai.partName({ name: 'brake pad 2', make: 'Toyota' });
    assert.equal(r.english, 'BRAKE PADS');
    const asked = seen.filter((s) => s.body?.generationConfig);
    assert.equal(asked.length, 2);
    assert.equal(asked[1].body.generationConfig.maxOutputTokens, asked[0].body.generationConfig.maxOutputTokens * 4);
    const m = ai.status().usage.today.models[asked[0].model];
    assert.equal(m.fail.cut, 1);
    assert.equal(m.ok, 1);
    assert.equal(m.in, 2000);
  });
});

describe('v1.86: each model counted, passed over by why it failed (Н9, С7)', () => {
  it('a timeout or the network — a minute; Google’s limit — ten; the page sees the counts, the usual time and the price', async () => {
    let t = Date.parse('2026-12-16T08:00:00Z');
    let lite = 'net';
    const { f, seen } = fake([
      [/gemini-3\.5-flash-lite:/, () => {
        if (lite === 'net') throw new TypeError('fetch failed');
        if (lite === 'quota') return json({ error: { message: 'Resource has been exhausted (e.g. check quota).' } }, 429);
        return answer(NAME);
      }],
      [/gemini-3\.1-flash-lite:/, () => answer(NAME)],
    ]);
    const ai = createAi({ dataDir: fresh(), env: KEY, fetchImpl: f, now: () => t });
    await ai.partName({ name: 'p1', make: 'Kia' });
    assert.deepEqual(seen.map((s) => s.model), ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']);
    // within the minute — passed over
    lite = 'ok';
    t += 30_000;
    await ai.partName({ name: 'p2', make: 'Kia' });
    assert.equal(seen.at(-1).model, 'gemini-3.1-flash-lite');
    // after it — asked again
    t += 31_000;
    await ai.partName({ name: 'p3', make: 'Kia' });
    assert.equal(seen.at(-1).model, 'gemini-3.5-flash-lite');
    // Google's limit: ten minutes
    lite = 'quota';
    await ai.partName({ name: 'p4', make: 'Kia' });
    lite = 'ok';
    t += 5 * 60_000;
    await ai.partName({ name: 'p5', make: 'Kia' });
    assert.equal(seen.at(-1).model, 'gemini-3.1-flash-lite');
    assert.ok(ai.status().cool['gemini-3.5-flash-lite']);
    t += 6 * 60_000;
    await ai.partName({ name: 'p6', make: 'Kia' });
    assert.equal(seen.at(-1).model, 'gemini-3.5-flash-lite');
    const m = ai.status().usage.today.models['gemini-3.5-flash-lite'];
    assert.deepEqual([m.n, m.ok, m.fail.net, m.fail.quota, m.cool], [4, 2, 1, 1, 2]);
    assert.ok(m.usual >= 1);
    assert.ok(m.usd > 0);
    assert.equal(ai.status().usage.month.models['gemini-3.1-flash-lite'].ok, 4);
  });

  it('the price of an answer: text, audio, cached input and thinking at the model’s rates; dearer from 2027', () => {
    const u = { promptTokenCount: 1_000_000, candidatesTokenCount: 500_000, thoughtsTokenCount: 500_000, promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 400_000 }] };
    assert.equal(priceOf('gemini-3.1-flash-lite', u).toFixed(2), (0.6 * 0.25 + 0.4 * 0.5 + 1 * 1.5).toFixed(2));
    assert.equal(priceOf('gemini-3.8-flash', u, '2026-12-31').toFixed(2), (0.75 + 3.75).toFixed(2));
    assert.equal(priceOf('gemini-3.8-flash', u, '2027-01-02').toFixed(2), (1.5 + 7.5).toFixed(2));
    assert.equal(priceOf('no-such-model', u), 0);
    assert.equal(usualSeconds([0, 3, 1]), 2);
    assert.equal(usualSeconds([]), 0);
  });
});

describe('v1.86: the device went away — its question stopped (С8)', () => {
  it('no model asked or passed over; a device waiting for the same answer asks it itself', async () => {
    let release;
    const held = new Promise((r) => (release = r));
    const { f, seen } = fake([[/generateContent/, async (_u, init) => {
      await Promise.race([held, new Promise((_, no) => init.signal?.addEventListener('abort', () => no(Object.assign(new Error('aborted'), { name: 'AbortError' }))))]);
      return answer(NAME);
    }]]);
    const ai = createAi({ dataDir: fresh(), env: KEY, fetchImpl: f });
    // gone before it asked — nothing asked at all
    const left = new AbortController();
    left.abort();
    await assert.rejects(withAsker(left.signal, () => ai.partName({ name: 'gone 1', make: 'Kia' })), (e) => e.gone === true);
    assert.equal(seen.length, 0);
    // gone while asking: stopped; the other device waiting for the same answer asks again and gets it
    const a = new AbortController();
    const first = withAsker(a.signal, () => ai.partName({ name: 'gone 2', make: 'Kia' }));
    const second = withAsker(new AbortController().signal, () => ai.partName({ name: 'gone 2', make: 'Kia' }));
    await new Promise((r) => setTimeout(r, 20));
    a.abort();
    await assert.rejects(first, (e) => e.gone === true);
    release();
    assert.equal((await second).english, 'BRAKE PADS');
    assert.deepEqual(ai.status().cool, {});
    assert.equal(ai.status().usage.today.models['gemini-3.5-flash-lite'].lost, 1);
    assert.equal(ai.status().why, '');
  });

  it('longer than the device waits (`?wait=`) — stopped with 504; the model not passed over', async () => {
    const { f } = fake([[/generateContent/, (_u, init) => new Promise((_, no) => init.signal?.addEventListener('abort', () => no(Object.assign(new Error('aborted'), { name: 'AbortError' }))))]]);
    const ai = createAi({ dataDir: fresh(), env: KEY, fetchImpl: f });
    await assert.rejects(withAsker(AbortSignal.timeout(40), () => ai.partName({ name: 'slow one', make: 'Kia' })), (e) => e.status === 504 && e.gone === true);
    assert.deepEqual(ai.status().cool, {});
    assert.equal(ai.status().why, '');
  });
});

describe('v1.86: a voice message heard once, only what the reader needs (Т1, Т2)', () => {
  const data = Buffer.alloc(800, 3).toString('base64');
  const SAID = { text: 'колодки пришли, завтра ставим', from: 'ru', russian: '' };
  const FULL = { text: 'колодки пришли, завтра ставим', clean: 'Колодки пришли. Завтра ставим.', english: 'The pads came; we fit them tomorrow.', russian: '', from: 'ru', brief: 'Колодки пришли, ставим завтра' };

  it('«said» asks for the words only; the same message for another reader — no sound fetched, no question', async () => {
    const { f, seen } = fake([[/generateContent/, (_u, init) => answer(JSON.parse(init.body).generationConfig.responseJsonSchema.required.includes('clean') ? FULL : SAID)]]);
    const ai = createAi({ dataDir: fresh(), env: KEY, fetchImpl: f });
    let loads = 0;
    const load = async () => (loads++, { type: 'audio/ogg', data });
    const r = await ai.voice({ id: 'msg-1', load, need: 'said' });
    assert.equal(r.text, SAID.text);
    const q = seen[0].body;
    assert.deepEqual(q.generationConfig.responseJsonSchema.required, ['text', 'from', 'russian']);
    assert.doesNotMatch(q.contents[0].parts[0].text, /"brief"|"clean"/);
    assert.equal(q.generationConfig.maxOutputTokens, 4096);
    // another reader of the same message (to-dos, notes, «Ответ как я»): from memory — the sound not fetched again
    const again = await ai.voice({ id: 'msg-1', load, need: 'said' });
    assert.equal(again.text, SAID.text);
    assert.deepEqual([loads, seen.length], [1, 1]);
    // a tap on «Текст»: the six texts — asked; then every reader is served by it
    const full = await ai.voice({ id: 'msg-1', load, need: 'full' });
    assert.equal(full.brief, FULL.brief);
    assert.equal(seen.length, 2);
    const en = await ai.voice({ id: 'msg-1', load, need: 'english' });
    assert.equal(en.english, FULL.english);
    assert.equal(seen.length, 2);
    // an app before v1.86 (no need, no id) — the six texts, by the sound's hash
    const old = await ai.voice({ audio: { type: 'audio/ogg', data } });
    assert.equal(old.clean, FULL.clean);
    assert.equal(ai.status().usage.today.saved >= 2, true);
  });

  it('«english» for a request or a supplier’s prices; a Tajik voice’s Russian only when it is Tajik', async () => {
    const TG = { text: 'колодка сад-у ҳаштод', from: 'tg', russian: 'колодки — 180', english: 'pads — 180' };
    const { f, seen } = fake([[/gemini-3\.5-flash-lite:/, (_u, init) => {
      const req = JSON.parse(init.body).generationConfig.responseJsonSchema.required;
      return answer(req.includes('english') ? { text: TG.text, english: TG.english, from: 'tg' } : { text: TG.text, from: 'tg', russian: TG.russian });
    }], [/gemini-3\.(8|6)-flash:/, () => json({ error: { message: 'busy' } }, 503)]]);
    const ai = createAi({ dataDir: fresh(), env: KEY, fetchImpl: f });
    const load = async () => ({ type: 'audio/ogg', data });
    const en = await ai.voice({ id: 'msg-tg', load, need: 'english' });
    assert.equal(en.english, TG.english);
    assert.deepEqual(seen.filter((s) => s.model === 'gemini-3.5-flash-lite')[0].body.generationConfig.responseJsonSchema.required, ['text', 'english', 'from']);
    // Tajik heard: «said» in Russian needs the Russian — not in the English answer: asked
    const said = await ai.voice({ id: 'msg-tg', load, need: 'said', to: 'ru' });
    assert.equal(said.translated, TG.russian);
    // …but in English it is the English one: from memory
    const before = seen.length;
    const saidEn = await ai.voice({ id: 'msg-tg', load, need: 'said', to: 'en' });
    assert.equal(saidEn.translated, TG.english);
    assert.equal(seen.length, before);
  });

  it('no sound and no way to fetch it — 400', async () => {
    const ai = createAi({ dataDir: fresh(), env: KEY, fetchImpl: async () => answer(SAID) });
    await assert.rejects(ai.voice({ id: 'msg-x', need: 'said' }), /no voice/);
  });
});

describe('v1.86: claims — let go when the AI did not answer, tried again, given up (Н6, Н7)', () => {
  it('its own table; the holder lets go; another device takes it; past its tries nobody; the old list in `meta` moved once', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-claims-'));
    try {
      let store = openStore(d, { keepBackups: 1 });
      store.metaSet('claims', JSON.stringify({ 'request:c1:m1': { device: 'dev-a', at: Date.now() - 1000 } }));
      store.close();
      store = openStore(d, { keepBackups: 1 });
      assert.equal(store.metaGet('claims'), undefined);
      assert.deepEqual(store.claim('request:c1:m1', 'dev-b'), { mine: false });
      assert.deepEqual(store.claim('request:c1:m1', 'dev-a'), { mine: true });
      // only its holder lets it go
      assert.equal(store.claimRelease('request:c1:m1', 'dev-b'), false);
      assert.equal(store.claimRelease('request:c1:m1', 'dev-a'), true);
      assert.deepEqual(store.claim('request:c1:m1', 'dev-b', { max: 2 }), { mine: true });
      assert.equal(store.claimRelease('request:c1:m1', 'dev-b'), true);
      assert.deepEqual(store.claim('request:c1:m1', 'dev-a', { max: 2 }), { mine: false, spent: true });
      // not there yet — let go without a try
      assert.deepEqual(store.claim('heard:n1', 'dev-a', { max: 1 }), { mine: true });
      assert.equal(store.claimRelease('heard:n1', 'dev-a', { tried: false }), true);
      assert.deepEqual(store.claim('heard:n1', 'dev-b', { max: 1 }), { mine: true });
      // held by a device that went quiet past the lease — another takes it, a try counted; its own device again — the lease anew
      const t0 = Date.now();
      assert.deepEqual(store.claim('todo:k1', 'dev-a', { max: 3, lease: 600_000, at: t0 }), { mine: true });
      assert.deepEqual(store.claim('todo:k1', 'dev-b', { max: 3, lease: 600_000, at: t0 + 300_000 }), { mine: false });
      assert.deepEqual(store.claim('todo:k1', 'dev-b', { max: 3, lease: 600_000, at: t0 + 700_000 }), { mine: true });
      assert.deepEqual(store.claim('todo:k1', 'dev-b', { max: 3, lease: 600_000, at: t0 + 1_000_000 }), { mine: true });
      assert.deepEqual(store.claim('todo:k1', 'dev-a', { max: 3, lease: 600_000, at: t0 + 1_400_000 }), { mine: false });
      assert.deepEqual(store.claim('todo:k1', 'dev-a', { max: 3, lease: 600_000, at: t0 + 1_700_000 }), { mine: true });
      assert.deepEqual(store.claim('todo:k1', 'dev-c', { max: 3, lease: 600_000, at: t0 + 2_400_000 }), { mine: false, spent: true });
      // older than 30 days — forgotten (cleared once an hour at most)
      const long = Date.now() + 31 * 86_400_000;
      assert.deepEqual(store.claim('other:1', 'dev-c', { at: long }), { mine: true });
      assert.deepEqual(store.claim('request:c1:m1', 'dev-c', { at: long + 1 }), { mine: true });
      store.close();
    } finally {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });
});

describe('v1.86: the answers of questions asked no more let go (Т5)', () => {
  it('every answer kept is under one of CACHE_KEYS; the store lets go of the rest', () => {
    const src = fs.readFileSync(new URL('../src/ai.mjs', import.meta.url), 'utf8');
    const keys = [...src.matchAll(/cached\(`([^`]*)/g)].map((m) => m[1]);
    assert.ok(keys.length > 15);
    for (const k of keys) {
      // a key's start, before its first «${…}» (a key chosen by a condition — each of its branches)
      const lead = k.split('${')[0];
      const branches = lead ? [lead] : [...k.matchAll(/'([a-z-]+(?::\d+)?:?)'/g)].map((m) => m[1]);
      assert.ok(branches.length, k);
      for (const b of branches) assert.ok(CACHE_KEYS.some((p) => b.startsWith(p) || p.startsWith(b)), `${k} — not in CACHE_KEYS`);
    }
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-deadcache-'));
    try {
      const store = openStore(d, { keepBackups: 1 });
      store.aiCachePut('vin:2:ABC', 'vin', Date.now(), { make: 'Toyota' });
      store.aiCachePut('find:brake|camry', 'find', Date.now(), { n: 'x'.repeat(100) });
      store.aiCachePut('name:1:old', 'name', Date.now(), { fixed: 'old' });
      store.aiCachePut('labour-price:1:suv:pads', 'labourPrice', Date.now(), { aed: 200 });
      const r = store.aiCacheDropDead(CACHE_KEYS);
      assert.equal(r.rows, 2);
      assert.deepEqual([store.aiCacheGet('vin:2:ABC')?.value?.make, store.aiCacheGet('labour-price:1:suv:pads')?.value?.aed, store.aiCacheGet('find:brake|camry'), store.aiCacheGet('name:1:old')], ['Toyota', 200, undefined, undefined]);
      assert.deepEqual(store.aiCacheDropDead([]), { rows: 0, bytes: 0 });
      store.close();
    } finally {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

});
