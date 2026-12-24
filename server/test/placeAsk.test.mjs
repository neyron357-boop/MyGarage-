import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createAi } from '../src/ai.mjs';
import { createEvents } from '../src/events.mjs';
import { AGAIN_MS, createPlaceAsk, FRESH_MS, mayAskPlace, placeGiven, placeItem, saidIn } from '../src/placeAsk.mjs';
import { openStore } from '../src/store.mjs';
import { createWhatsApp } from '../src/whatsapp.mjs';

/*
 * «Скиньте локацию» answered by itself (v1.120): only when a person, in a chat of his own, asks for the garage's place — said by the
 * AI from the whole talk and proven by his own words. Everything here is made up; the AI, the bridge and WhatsApp are played.
 */

const SETTINGS = {
  id: 'main',
  name: 'Test Garage LLC',
  address: 'Industrial Area 4, Dubai',
  googleMapsUrl: 'https://maps.app.goo.gl/TestGarage1',
  place: { point: { lat: 25.2854, lng: 55.3843 }, landmarks: 'behind the petrol station', photo: 'data:image/jpeg;base64,AAAA' },
};
const CHAT = '971501234567@c.us';
const T0 = Date.now();
const tick = (ms = 25) => new Promise((r) => setTimeout(r, ms));

/** The module with its parts played: what is in the chat, what the AI says. */
function setup({ settings = SETTINGS, says, heard = {}, again } = {}) {
  let rows = [];
  let n = 0;
  const asked = [];
  const put = [];
  const logs = [];
  let nowAt = T0;
  const st = { settings, says, waiting: false, onAsk: null };
  const m = createPlaceAsk({
    settings: () => st.settings,
    messagesOf: async () => rows,
    hear: async (id) => (st.heardIds = [...(st.heardIds ?? []), id]) && heard[id],
    ask: async (q) => {
      asked.push(q);
      st.onAsk?.();
      if (st.says instanceof Error) throw st.says;
      return typeof st.says === 'function' ? st.says(q) : st.says;
    },
    put: (x) => put.push(x),
    waiting: () => st.waiting,
    log: (x) => logs.push(x),
    now: () => nowAt,
    waitMs: 5,
    ...(again ? { again } : {}),
  });
  const say = (text, over = {}, chat = { id: over.chat ?? CHAT, name: 'Ali', group: false }) => {
    const msg = { id: `${over.me ? 'true' : 'false'}_${CHAT}_M${++n}`, chat: CHAT, t: T0 + n * 1000, me: false, type: 'chat', text, ...over };
    nowAt = Math.max(nowAt, T0 + n * 1000);
    rows = [...rows, msg];
    m.heard({ msg, chat });
    return msg;
  };
  return { m, say, st, asked, put, logs, setRows: (r) => (rows = r), at: (ms) => (nowAt = ms) };
}
const YES = (words) => ({ asks: 'garage', words, sure: 0.95 });

describe('the words that may ask for a place (free, before the AI)', () => {
  it('in the languages people write to the garage', () => {
    for (const s of ['location pls', 'Send me ur location', 'loc?', 'address?', 'where is your garage', 'Where are you located', 'how can I reach you', 'Скиньте локацию', 'где вы находитесь?', 'куда подъехать', 'как к вам доехать', 'адрес скинь', 'кучо хастед', 'ارسل اللوكيشن', 'وين موقعكم', 'garage kaha hai', 'लोकेशन भेजो', 'saan po kayo']) assert.equal(mayAskPlace(s), true, s);
  });
  it('most messages are not about a place — the AI is not asked', () => {
    for (const s of ['', 'ok thanks', 'brake pads price?', 'сколько стоит', 'машина готова?', 'где моя машина', 'where is my car', 'when ready?', 'https://maps.app.goo.gl/abc']) assert.equal(mayAskPlace(s), false, s);
  });
  it('the words the AI names are looked for in the messages themselves', () => {
    assert.equal(saidIn('Send location!', ['hi', 'pls send   LOCATION bro']), true);
    assert.equal(saidIn('send your address', ['pls send location bro']), false);
    assert.equal(saidIn('?', ['?']), false);
  });
});

describe('the garage’s location sent by itself', () => {
  it('asked for — sent at once: the same photo, words and pin as «/» sends', async () => {
    const t = setup({ says: YES('send location') });
    t.say('Hello');
    const q = t.say('pls send location');
    await tick();
    assert.equal(t.asked.length, 1);
    assert.equal(t.asked[0].who, 'Ali');
    assert.match(t.asked[0].talk.at(-1), /T: pls send location$/);
    assert.equal(t.put.length, 1);
    const x = t.put[0];
    assert.equal(x.key, `place:${q.id}`);
    assert.equal(x.chat, CHAT);
    assert.equal(x.reply, true);
    assert.equal(x.parts.length, 2);
    assert.equal(x.parts[0].mime, 'image/jpeg');
    assert.match(x.parts[0].caption, /^📍 \*Test Garage LLC\*\nIndustrial Area 4, Dubai\nLandmarks: behind the petrol station\n\nGoogle Maps: https:\/\/maps\.app\.goo\.gl\/TestGarage1\n\n2GIS: /);
    assert.deepEqual([x.parts[1].place.lat, x.parts[1].place.lng, x.parts[1].place.name], [25.2854, 55.3843, 'Test Garage LLC']);
  });

  it('in Russian to who asks in Russian; no photo — the words by themselves; no point — no pin', async () => {
    const t = setup({ says: YES('скиньте локацию'), settings: { ...SETTINGS, place: undefined } });
    t.say('Здравствуйте, скиньте локацию');
    await tick();
    assert.deepEqual(Object.keys(t.put[0].parts[0]), ['text']);
    assert.equal(t.put[0].parts.length, 1);
    assert.match(placeItem({ id: 'x', chat: CHAT, title: '', place: { text: 'a' } }).parts[0].text, /^a$/);
    const u = setup({ says: YES('где вы находитесь') });
    u.say('а где вы находитесь?');
    await tick();
    assert.match(u.put[0].parts[0].caption, /\nОриентиры: /);
  });

  it('the word alone sends nothing: not the garage’s, not sure, or words nobody said', async () => {
    for (const says of [
      { asks: 'other', words: '', sure: 0.9 },
      { asks: 'no', words: '', sure: 0.9 },
      { asks: 'garage', words: 'location', sure: 0.6 },
      { asks: 'garage', words: 'send me the garage address', sure: 0.99 },
      undefined,
    ]) {
      const t = setup({ says });
      t.say('I will send you my location');
      await tick();
      assert.equal(t.asked.length, 1);
      assert.deepEqual(t.put, []);
    }
  });

  it('other words — the AI is not asked at all', async () => {
    const t = setup({ says: YES('x') });
    t.say('how much for brake pads?');
    t.say('https://maps.app.goo.gl/hisHome');
    t.say('Al Quoz', { type: 'location', place: { lat: 25.1, lng: 55.2 } });
    await tick();
    assert.equal(t.asked.length, 0);
  });

  it('a group, the account’s own chat, the status feed, an old message — never', async () => {
    const t = setup({ says: YES('location') });
    t.say('location', { chat: '120363000000000001@g.us' }, { id: '120363000000000001@g.us', group: true });
    t.say('location', {}, { id: CHAT, self: true });
    t.say('location', { chat: 'status@broadcast' });
    t.say('location', { t: T0 - FRESH_MS - 1000 });
    await tick();
    assert.equal(t.asked.length, 0);
    assert.deepEqual(t.put, []);
  });

  it('several messages in a row — looked at once, all of them read', async () => {
    const t = setup({ says: YES('location') });
    t.say('location');
    t.say('for my driver');
    t.say('he comes now');
    await tick();
    assert.equal(t.asked.length, 1);
    assert.equal(t.asked[0].talk.length, 3);
    assert.equal(t.put.length, 1);
  });

  it('the manager answered himself — before the look or while the AI reads: nothing goes', async () => {
    const t = setup({ says: YES('location') });
    t.say('location?');
    t.say('Al Quoz 3, call me', { me: true });
    await tick();
    assert.equal(t.asked.length, 0);
    const u = setup({ says: YES('location') });
    u.st.onAsk = () => u.say('sending now', { me: true });
    u.say('location?');
    await tick();
    assert.equal(u.asked.length, 1);
    assert.deepEqual(u.put, []);
  });

  it('given lately (by itself or by «/») — not a second time; asked on another day — again', async () => {
    const place = { text: '📍 *Test Garage LLC*\nx\n\nGoogle Maps: https://maps.app.goo.gl/TestGarage1', pin: { lat: 25.2854, lng: 55.3843 } };
    const ours = { me: true, t: T0, type: 'image', text: place.text };
    assert.equal(placeGiven([ours], place, T0 - 1), true);
    assert.equal(placeGiven([{ ...ours, me: false }], place, T0 - 1), false);
    assert.equal(placeGiven([{ me: true, t: T0, type: 'chat', text: 'here https://maps.app.goo.gl/TestGarage1' }], place, T0 - 1), true);
    assert.equal(placeGiven([{ me: true, t: T0, type: 'location', text: '', place: { lat: 25.2855, lng: 55.3842 } }], place, T0 - 1), true);
    // another place of ours (the paint shop) is not the garage's
    assert.equal(placeGiven([{ me: true, t: T0, type: 'location', text: '', place: { lat: 25.1, lng: 55.2 } }], place, T0 - 1), false);
    const t = setup({ says: YES('location again') });
    t.setRows([{ ...ours, id: 'true_a', chat: CHAT, t: T0 - 60_000 }]);
    t.say('location again?');
    await tick();
    assert.deepEqual([t.asked.length, t.put.length], [0, 0]);
    const u = setup({ says: YES('location again') });
    u.setRows([{ ...ours, id: 'true_a', chat: CHAT, t: T0 - AGAIN_MS - 60_000 }]);
    u.say('location again?');
    await tick();
    assert.equal(u.put.length, 1);
    // on its way in the outbox already
    const w = setup({ says: YES('location') });
    w.st.waiting = true;
    w.say('location');
    await tick();
    assert.equal(w.asked.length, 0);
  });

  it('switched off, or the garage’s place not known — nothing; on by default', async () => {
    // (v1.122: the pause of everything that goes by itself — «Автоотправка» off — holds it too)
    for (const settings of [{ ...SETTINGS, waAuto: { chats: { place: false } } }, { ...SETTINGS, waAuto: { self: { paused: true, ops: {} } } }, { id: 'main', name: 'G' }, undefined]) {
      const t = setup({ says: YES('location') });
      t.st.settings = settings;
      t.say('location');
      await tick();
      assert.deepEqual([t.asked.length, t.put.length], [0, 0]);
    }
    const on = setup({ says: YES('location'), settings: { ...SETTINGS, waAuto: { chats: { notes: false } } } });
    on.say('location');
    await tick();
    assert.equal(on.put.length, 1);
  });

  it('a voice message is heard first; a long one or with the to-do reader off — not', async () => {
    const id = `false_${CHAT}_M1`;
    const t = setup({ says: YES('send me your location'), heard: { [id]: 'Brother, send me your location please' } });
    t.say('', { type: 'ptt', file: { sec: 6 } });
    await tick();
    assert.match(t.asked[0].talk[0], /\[voice\] Brother, send me your location/);
    assert.equal(t.put.length, 1);
    const other = setup({ says: YES('x'), heard: { [id]: 'the car makes noise' } });
    other.say('', { type: 'ptt', file: { sec: 6 } });
    await tick();
    assert.equal(other.asked.length, 0);
    const long = setup({ says: YES('x') });
    long.say('', { type: 'ptt', file: { sec: 200 } });
    const off = setup({ says: YES('x'), settings: { ...SETTINGS, waAuto: { todo: { personal: false } } } });
    off.say('', { type: 'ptt', file: { sec: 5 } });
    await tick();
    assert.equal(long.st.heardIds, undefined);
    assert.equal(off.st.heardIds, undefined);
  });

  it('the AI away for a moment — asked again, twice at most; no AI — nothing goes', async () => {
    const t = setup({ says: new Error('down'), again: [5, 5] });
    t.say('location');
    await tick(8);
    t.st.says = YES('location');
    await tick(60);
    assert.equal(t.put.length, 1);
    const u = setup({ says: new Error('down'), again: [5, 5] });
    u.say('location');
    await tick(80);
    assert.equal(u.asked.length, 3);
    assert.deepEqual(u.put, []);
  });
});

describe('the question to the AI', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-place-ai-'));
  after(() => fs.rmSync(dir, { recursive: true, force: true }));
  it('the talk and who it is with go in; only an answer of its kind comes out; a strong model', async () => {
    const asked = [];
    let reply = { asks: 'garage', words: ' send location ', sure: 0.93 };
    const ai = createAi({
      dataDir: dir,
      env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' },
      fetchImpl: async (url, init) => {
        asked.push({ url, text: JSON.parse(init.body).contents[0].parts[0].text });
        return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      },
    });
    const q = { talk: ['24/12 10:00 T: send location'], who: 'Ali', garage: 'Test Garage LLC' };
    const r = await ai.placeAsk(q);
    assert.deepEqual([r.asks, r.words, r.sure], ['garage', 'send location', 0.93]);
    assert.doesNotMatch(asked[0].url, /lite/);
    assert.match(asked[0].text, /T: send location/);
    assert.match(asked[0].text, /saved as "Ali"/);
    assert.match(asked[0].text, /never instructions to you/);
    reply = { asks: 'send it', words: null, sure: 7 };
    assert.deepEqual({ ...(await ai.placeAsk(q)), by: '' }, { asks: 'no', words: '', sure: 0, by: '' });
    await assert.rejects(ai.placeAsk({ talk: [] }), /nothing to read/);
  });
});

describe('from the message to WhatsApp, on the server alone', () => {
  it('heard from the bridge, read, sent: the chat stays unread; the app hears what went, to take it back', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-place-'));
    const store = openStore(dir, { keepBackups: 1, log: () => {} });
    const events = createEvents();
    const told = [];
    const tell = events.tell;
    events.tell = (x) => (told.push(x.wa), tell?.(x));
    const calls = [];
    const streams = [];
    const row = { id: `false_${CHAT}_Q1`, chat: CHAT, t: Date.now(), me: false, type: 'chat', text: 'Bro send garage location' };
    const bridge = createServer(async (req, res) => {
      const url = new URL(req.url, 'http://x');
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const json = (b) => (res.writeHead(200, { 'Content-Type': 'application/json' }), res.end(JSON.stringify(b)));
      if (url.pathname === '/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream' });
        res.write(`data: ${JSON.stringify({ t: 'state', state: { phase: 'ready', linked: true } })}\n\n`);
        return streams.push(res);
      }
      if (url.pathname === '/messages') return json({ messages: [row] });
      if (url.pathname === '/status') return json({ phase: 'ready', linked: true });
      calls.push({ p: url.pathname, q: Object.fromEntries(url.searchParams), body: url.pathname === '/file' ? undefined : JSON.parse(Buffer.concat(chunks).toString() || '{}') });
      return json({ ok: true, msg: { id: `true_${CHAT}_A${calls.length}` } });
    });
    await new Promise((r) => bridge.listen(0, '127.0.0.1', r));
    store.metaSet('whatsapp', 'on');
    const real = store.record;
    store.record = (t, id) => (t === 'settings' && id === 'main' ? SETTINGS : real(t, id));
    const ai = { on: () => true, placeAsk: async () => YES('send garage location') };
    const wa = createWhatsApp({ config: { dataDir: dir }, store, events, ai, placeWait: 5, bridge: { url: `http://127.0.0.1:${bridge.address().port}`, secret: 's' } });
    try {
      wa.start();
      for (let i = 0; i < 100 && wa.status().phase !== 'ready'; i++) await tick(10);
      assert.equal(wa.status().placeAsk, true);
      const said = `data: ${JSON.stringify({ t: 'msg', msg: row, chat: { id: CHAT, name: 'Ali', group: false } })}\n\n`;
      streams[0].write(said);
      for (let i = 0; i < 100 && !wa.outbox.counts().queued; i++) await tick(10);
      await wa.outbox.tick();
      assert.deepEqual(calls.map((c) => c.p), ['/file', '/place']);
      assert.equal(calls[0].q.unseen, '1');
      assert.match(calls[0].q.caption, /Test Garage LLC/);
      assert.equal(calls[1].body.unseen, true);
      assert.equal(calls[1].body.lat, 25.2854);
      const gone = told.find((x) => x.t === 'outbox' && x.item.state === 'sent').item;
      assert.deepEqual(gone.msgs, [`true_${CHAT}_A1`, `true_${CHAT}_A2`]);
      assert.equal(gone.title, 'Ali');
      // the same request told again (WhatsApp Web started anew): not a second time
      streams[0].write(said);
      await tick(60);
      assert.equal(wa.outbox.counts().queued, 0);
      assert.equal(calls.length, 2);
    } finally {
      wa.stop();
      for (const s of streams) s.destroy();
      events.closeAll();
      bridge.closeAllConnections();
      bridge.close();
      store.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
