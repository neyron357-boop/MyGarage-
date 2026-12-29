import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createAi } from '../src/ai.mjs';
import { createEvents } from '../src/events.mjs';
import { AGAIN_MS, createPlaceAsk, FRESH_MS, GIVEN_DAY, GIVEN_MOST, JUST_MS, mayAskAloud, mayAskPlace, placeGiven, placeItem, saidIn } from '../src/placeAsk.mjs';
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
/** Waited for, not guessed: a busy computer is slow. */
const until = async (is, ms = 3000) => {
  for (const end = Date.now() + ms; !is() && Date.now() < end; ) await tick(5);
};

/** The module with its parts played: what is in the chat, what the AI says. */
function setup({ settings = SETTINGS, says, heard = {}, again, hearMs, hearMost, waitMs = 5 } = {}) {
  let rows = [];
  let n = 0;
  const asked = [];
  const put = [];
  const logs = [];
  let nowAt = T0;
  const st = { settings, says, waiting: false, onAsk: null, went: () => 0 };
  const m = createPlaceAsk({
    settings: () => st.settings,
    messagesOf: async (_, n) => rows.slice(-n),
    // (a voice message by its id: its words, all the hearing says, or a function — away, slow)
    hear: async (id) => {
      st.heardIds = [...(st.heardIds ?? []), id];
      const h = heard[id];
      return typeof h === 'function' ? h() : typeof h === 'string' ? { text: h, from: 'en' } : h;
    },
    ask: async (q) => {
      asked.push(q);
      st.onAsk?.();
      if (st.says instanceof Error) throw st.says;
      return typeof st.says === 'function' ? st.says(q) : st.says;
    },
    put: (x) => put.push(x),
    waiting: () => st.waiting,
    went: (_, since) => st.went(since),
    log: (x) => logs.push(x),
    now: () => nowAt,
    waitMs,
    ...(again ? { again } : {}),
    ...(hearMs ? { hearMs } : {}),
    ...(hearMost ? { hearMost } : {}),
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
  it('v1.124.1: in the letters of the people who work and drive here', () => {
    for (const s of ['ਮੈਨੂੰ ਗੈਰੇਜ ਦੀ ਲੋਕੇਸ਼ਨ ਭੇਜੋ', 'गैरेज का एड्रेस भेज दो', 'ग्यारेजको लोकेसन पठाउनुस्', 'ایڈریس بھیجیں', 'آدرس تعمیرگاه کجاست', 'ادرس راولېږه', 'গ্যারেজের লোকেশন পাঠান', 'ഗ്യാരേജ് ലൊക്കേഷൻ അയക്കൂ', 'லொக்கேஷன் அனுப்புங்க', 'గ్యారేజ్ లొకేషన్ పంపండి', 'ગેરેજનું લોકેશન મોકલો', 'ಗ್ಯಾರೇಜ್ ಲೊಕೇಶನ್ ಕಳಿಸಿ', 'ගරාජ් එකේ ලොකේෂන් එවන්න', 'garaj lokatsiyasini yuboring', 'гараж каерда', 'nasaan po kayo', 'بھائی آپ کا گیراج کدھر ہے', 'اپنا پتا بھیجو', 'گیراج دا کتھے اے', 'ਗੈਰੇਜ ਕਿੱਧਰ ਹੈ', 'وين الكراج', 'الكراج وين', 'أين الورشة', 'ठेगाना पठाउनुस्', 'манзилни юборинг', 'Brother, which area is your garage?', 'В каком районе ваш гараж?', 'гараж дар кадом ҷо', 'گیراج کون سے ایریا میں ہے', 'गैरेज किस एरिया में है', 'فينكم يا معلم', 'الورشة في اي منطقة', 'لوکشن بھیجو'])
      assert.equal(mayAskPlace(s), true, s);
    for (const s of ['ਕਾਰ ਤਿਆਰ ਹੈ?', 'गाड़ी तैयार है?', 'گاڑی تیار ہے', 'গাড়ি রেডি?', 'വണ്ടി റെഡി ആയോ', 'எங்க வண்டி ரெடியா', 'mashina tayyormi', 'обед когда', 'লোকেরা অপেক্ষা করছে', 'আমার লোকের কাছে গাড়ি দিয়ে দিন', 'गाड़ी बन सकता है?', 'تلوين السيارة', 'which side brake pad, left or right?', 'what time you open', 'какой масло залить', 'کون سا آئل', 'कौन सा तेल डाला']) assert.equal(mayAskPlace(s), false, s);
  });
  it('v1.124.1: one word written in two ways of the letters is one word', () => {
    for (const s of ['গ্যারেজের লোকেশন', 'லொக்கேஷன் அனுப்புங்க', 'آدرس گاراژ']) for (const f of ['NFC', 'NFD']) assert.equal(mayAskPlace(s.normalize(f)), true, `${s} ${f}`);
    assert.equal(saidIn('ਲੋਕੇਸ਼ਨ ਭੇਜੋ'.normalize('NFC'), ['ਲੋਕੇ\u0A36ਨ ਭੇਜੋ']), true);
    assert.equal(saidIn('Ёлка где', ['елка   где?']), true);
  });
  it('v1.124.1: a voice message — its words, a Tajik one’s translation, a language whose words are not known here', () => {
    assert.equal(mayAskAloud({ text: 'گیراج کی لوکیشن بھیج دو', from: 'ur' }), true);
    assert.equal(mayAskAloud({ text: 'ҷояш дар кадом тараф', translated: 'Скажите, где вы находитесь', from: 'tg' }), true);
    assert.equal(mayAskAloud({ text: 'የጋራዡን ቦታ ላክልኝ', from: 'am' }), true);
    assert.equal(mayAskAloud({ text: 'garajın yerini gönder', from: 'tr' }), true);
    // …whose words are known here only in part: the AI's to say as well
    for (const from of ['pa', 'ne', 'bn', 'ml', 'ps', 'fa', 'uz', 'tl']) assert.equal(mayAskAloud({ text: 'x y z', from }), true, from);
    assert.equal(mayAskAloud({ text: 'the car makes noise', from: 'en' }), false);
    assert.equal(mayAskAloud({ text: 'the car makes noise' }), false);
    for (const none of [{ text: '', from: 'am' }, {}, undefined]) assert.equal(mayAskAloud(none), false);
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

  it('v1.124.2: given (by itself or by «/») and asked for anew — again; what crossed with it on the way — not', async () => {
    const place = { text: '📍 *Test Garage LLC*\nx\n\nGoogle Maps: https://maps.app.goo.gl/TestGarage1', pin: { lat: 25.2854, lng: 55.3843 } };
    const ours = { me: true, t: T0, type: 'image', text: place.text };
    assert.deepEqual(placeGiven([ours], place, T0 - 1), [T0]);
    assert.deepEqual(placeGiven([ours], place, T0 + 1), []);
    assert.deepEqual(placeGiven([{ ...ours, me: false }], place, T0 - 1), []);
    // the photo with the words and the pin after it — given once
    assert.deepEqual(placeGiven([{ me: true, t: T0 + 3000, type: 'location', text: '', place: place.pin }, ours, { ...ours, t: T0 + FRESH_MS }], place, 0), [T0 + 3000, T0 + FRESH_MS]);
    assert.equal(placeGiven([{ me: true, t: T0, type: 'chat', text: 'here https://maps.app.goo.gl/TestGarage1' }], place, T0 - 1).length, 1);
    assert.equal(placeGiven([{ me: true, t: T0, type: 'location', text: '', place: { lat: 25.2855, lng: 55.3842 } }], place, T0 - 1).length, 1);
    // another place of ours (the paint shop) is not the garage's
    assert.equal(placeGiven([{ me: true, t: T0, type: 'location', text: '', place: { lat: 25.1, lng: 55.2 } }], place, T0 - 1).length, 0);
    // (how long ago it was given → asked of the AI, gone)
    for (const [ago, asked] of [[1000, 0], [JUST_MS - 1000, 0], [JUST_MS + 1000, 1], [FRESH_MS, 1], [AGAIN_MS + 60_000, 1]]) {
      const t = setup({ says: YES('location again') });
      t.setRows([{ ...ours, id: 'true_a', chat: CHAT, t: T0 - ago }]);
      t.say('location again?');
      await until(() => t.logs.length);
      assert.deepEqual([ago, t.asked.length, t.put.length], [ago, asked, asked]);
    }
    // the owner's 25/12 («не приходит»): asked aloud an hour after it was given in writing
    const v = setup({ says: YES('send me your garage location'), heard: { [`false_${CHAT}_M1`]: 'send me your garage location' } });
    v.setRows([{ ...ours, id: 'true_a', chat: CHAT, t: T0 - FRESH_MS }]);
    v.say('', { type: 'ptt', file: { sec: 3 } });
    await until(() => v.logs.length);
    assert.equal(v.put.length, 1);
    // two machines answering each other: not without an end
    const many = Array.from({ length: GIVEN_MOST }, (_, k) => ({ ...ours, id: `true_${k}`, chat: CHAT, t: T0 - (k + 1) * 5 * 60_000 }));
    for (const [rows, sent] of [[many, 0], [many.slice(1), 1]]) {
      const m = setup({ says: YES('location again') });
      m.setRows(rows);
      m.say('location again?');
      await until(() => m.logs.length);
      assert.equal(m.put.length, sent);
      if (!sent) assert.match(m.logs[0], /given 5 times in two hours/);
    }
    // …however much is written between them (the chat's last messages do not show it), and in a day
    for (const [went, sent] of [[() => GIVEN_MOST, 0], [(since) => (since < T0 - AGAIN_MS ? GIVEN_DAY : 1), 0], [() => 1, 1]]) {
      const m = setup({ says: YES('location again') });
      m.st.went = went;
      m.say('location again?');
      await until(() => m.logs.length);
      assert.equal(m.put.length, sent);
    }
    // a request that crossed with it, then a new one: the AI reads the new one; «thanks» stays in the talk
    const x = setup({ says: (q) => YES(/bro send/.test(q.talk.join()) ? 'bro send me location' : 'address please') });
    x.setRows([{ ...ours, id: 'true_a', chat: CHAT, t: T0 - JUST_MS }, { id: 'false_b', chat: CHAT, t: T0 - 20_000, type: 'chat', text: 'bro send me location' }, { id: 'false_c', chat: CHAT, t: T0 - 10_000, type: 'chat', text: 'thanks' }]);
    x.say('address please?');
    await until(() => x.logs.length);
    assert.equal(x.put.length, 1);
    assert.match(x.asked[0].talk.join(), /thanks/);
    // on its way in the outbox already
    const w = setup({ says: YES('location') });
    w.st.waiting = true;
    w.say('location');
    await until(() => w.logs.length);
    assert.equal(w.asked.length, 0);
    assert.match(w.logs[0], /on its way/);
    // (asked anew just after it: looked at once more, not lost)
    const y = setup({ says: YES('location'), again: [20, 20] });
    y.st.waiting = true;
    y.say('location');
    await until(() => y.logs.length);
    y.st.waiting = false;
    await until(() => y.put.length);
    assert.equal(y.put.length, 1);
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

  it('a voice message is heard first; a long one — not', async () => {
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
    assert.deepEqual(other.logs, ['place: a voice message heard — nothing about a place in it (en)']);
    const long = setup({ says: YES('x') });
    long.say('', { type: 'ptt', file: { sec: 200 } });
    await tick();
    assert.equal(long.st.heardIds, undefined);
  });

  it('№143: a voice message with the to-dos’ «Личные чаты» (or all the to-dos) off — heard and answered; the location’s own switch off — not heard', async () => {
    const id = `false_${CHAT}_M1`;
    const heard = { [id]: { text: 'گیراج کی لوکیشن بھیج دو', from: 'ur' } };
    for (const todo of [{ personal: false }, { on: false }, { on: false, personal: false, groups: false }]) {
      const t = setup({ says: YES('لوکیشن بھیج دو'), heard, settings: { ...SETTINGS, waAuto: { todo } } });
      t.say('', { type: 'ptt', file: { sec: 3 } });
      await tick();
      assert.match(t.asked[0].talk[0], /\[voice\] گیراج/);
      assert.deepEqual(t.put.map((x) => x.key), [`place:${id}`]);
      // …then the same in words: the place is on its way already — once
      t.st.waiting = true;
      t.say('hello, where is the workshop please');
      await tick();
      assert.equal(t.put.length, 1);
    }
    for (const waAuto of [{ chats: { place: false } }, { self: { paused: true } }]) {
      const off = setup({ says: YES('لوکیشن'), heard, settings: { ...SETTINGS, waAuto } });
      off.say('', { type: 'ptt', file: { sec: 3 } });
      await tick();
      assert.deepEqual([off.st.heardIds, off.put.length], [undefined, 0]);
    }
  });

  it('v1.124.1: a voice message in a language whose words are not known — the AI says; it is not about a place — nothing goes', async () => {
    const id = `false_${CHAT}_M1`;
    const heard = { [id]: { text: 'የጋራዡን ቦታ ላክልኝ', from: 'am' } };
    const t = setup({ says: YES('ቦታ ላክልኝ'), heard });
    t.say('', { type: 'ptt', file: { sec: 4 } });
    await tick();
    assert.equal(t.put.length, 1);
    const no = setup({ says: { asks: 'no', words: '', sure: 0.99 }, heard });
    no.say('', { type: 'ptt', file: { sec: 4 } });
    await tick();
    assert.deepEqual([no.asked.length, no.put.length], [1, 0]);
  });

  it('v1.124.1: a voice message that cannot be heard — tried again; written in words as well — answered without it', async () => {
    const id = `false_${CHAT}_M1`;
    let tries = 0;
    const heard = { [id]: () => { if (++tries < 3) throw new Error('no file'); return { text: 'send me your location', from: 'en' }; } };
    const t = setup({ says: YES('send me your location'), heard, again: [5, 5] });
    t.say('', { type: 'ptt', file: { sec: 3 } });
    await tick(80);
    await until(() => t.put.length);
    assert.deepEqual([tries, t.put.length], [3, 1]);
    for (const how of [() => { throw new Error('no file'); }, () => new Promise(() => {})]) {
      const w = setup({ says: YES('where is the workshop'), heard: { [id]: how }, again: [5000], hearMs: 20 });
      w.say('', { type: 'ptt', file: { sec: 3 } });
      const q = w.say('hello, where is the workshop please');
      await until(() => w.put.length);
      assert.deepEqual(w.put.map((x) => x.key), [`place:${q.id}`]);
    }
  });

  it('v1.124.1: a text of another place beside it — a slow or a failed voice message is not lost: looked at again, with its words', async () => {
    const id = `false_${CHAT}_M2`;
    const slow = () => { let p; return () => (p ??= tick(60).then(() => ({ text: 'and you send me your garage location also', from: 'en' }))); };
    const once = () => { let n = 0; return () => { if (!n++) throw new Error('no file'); return { text: 'and you send me your garage location also', from: 'en' }; }; };
    for (const how of [slow(), once()]) {
      const t = setup({ says: (q) => (/garage location also/.test(q.talk.join()) ? YES('send me your garage location') : { asks: 'other', words: '', sure: 0.95 }), heard: { [id]: how }, again: [60], hearMs: 15 });
      t.say('I send you my car location, driver is coming');
      t.say('', { type: 'ptt', file: { sec: 4 } });
      await until(() => t.put.length);
      assert.deepEqual(t.put.map((x) => x.key), [`place:${id}`]);
    }
  });

  it('v1.124.1: a voice message that fails does not put off the look his next words are waiting for', async () => {
    const id = `false_${CHAT}_M1`;
    const t = setup({ says: YES('garage location'), heard: { [id]: () => tick(20).then(() => { throw new Error('no file'); }) }, again: [5000], hearMs: 30, waitMs: 30 });
    t.say('', { type: 'ptt', file: { sec: 3 } });
    await tick(40);
    const q = t.say('where is your garage location');
    await until(() => t.put.length);
    assert.deepEqual(t.put.map((x) => x.key), [`place:${q.id}`]);
  });

  it('v1.124.1: one that asks is not held up by a slow one beside it; the first of five in a row is heard too; one that never ends — tried again', async () => {
    const at = (n) => `false_${CHAT}_M${n}`;
    const ask = { text: 'send me your garage location', from: 'en' };
    const t = setup({ says: YES('garage location'), heard: { [at(1)]: () => new Promise(() => {}), [at(2)]: ask }, hearMs: 20 });
    t.say('', { type: 'ptt', file: { sec: 3 } });
    t.say('', { type: 'ptt', file: { sec: 3 } });
    await until(() => t.put.length);
    assert.deepEqual(t.put.map((x) => x.key), [`place:${at(2)}`]);
    const hello = { text: 'the car makes noise', from: 'en' };
    const five = setup({ says: YES('garage location'), heard: { [at(1)]: ask, [at(2)]: hello, [at(3)]: hello, [at(4)]: hello, [at(5)]: hello } });
    for (let k = 0; k < 5; k++) five.say('', { type: 'ptt', file: { sec: 3 } });
    await until(() => five.put.length);
    assert.deepEqual(five.put.map((x) => x.key), [`place:${at(1)}`]);
    let tries = 0;
    const dead = setup({ says: YES('x'), heard: { [at(1)]: () => (++tries, new Promise(() => {})) }, hearMost: 10, again: [5, 5] });
    dead.say('', { type: 'ptt', file: { sec: 3 } });
    await until(() => dead.logs.length === 3);
    await tick(30);
    assert.deepEqual([tries, dead.put.length, dead.logs.length], [3, 0, 3]);
  });

  it('v1.124.1: he wrote on while it was heard — read once more with that: «no need, found it» — nothing goes', async () => {
    const id = `false_${CHAT}_M1`;
    const says = (q) => (/found it/.test(q.talk.join()) ? { asks: 'other', words: '', sure: 0.9 } : YES('garage location'));
    // (the last two plan a look of their own — a word of a place, a voice message: that look reads it all, the first one sends nothing)
    for (const [then, sent, asked, voice] of [['no need, found it, thank you', 0, 2], ['ok bro', 1, 2], ['', 1, 1], ['no need, I found it, your location is on google', 0, 2], ['', 0, 2, 'leave it brother, I found it'], ['location???', 1, 2]]) {
      let open;
      const gate = new Promise((r) => (open = r));
      const t = setup({ says, heard: { [id]: () => gate.then(() => ({ text: 'send me your garage location', from: 'en' })), [`false_${CHAT}_M2`]: voice } });
      t.say('', { type: 'ptt', file: { sec: 3 } });
      await until(() => t.st.heardIds);
      // (the rows were read before he wrote: the first look does not see it)
      if (then) t.say(then);
      if (voice) t.say('', { type: 'ptt', file: { sec: 3 } });
      open();
      await until(() => t.asked.length === asked);
      await tick(30);
      assert.deepEqual([t.put.length, t.asked.length], [sent, asked], then);
    }
  });

  it('v1.124.1: a minute’s voice message goes to the AI whole, a reply too — the request may stand first, in the middle or last', async () => {
    const id = `false_${CHAT}_M1`;
    const car = 'the engine is making a noise when I start it in the morning and I do not know where it comes from ';
    const ask = 'please send me the location of your garage ';
    for (const text of [ask + car.repeat(9), car.repeat(5) + ask + car.repeat(4), car.repeat(9) + ask]) {
      const t = setup({ says: (q) => (q.talk[0].includes(ask.trim()) ? YES(ask.trim()) : { asks: 'no', words: '', sure: 0.9 }), heard: { [id]: text } });
      t.say('', { type: 'ptt', file: { sec: 55 }, quote: { me: true, text: 'Ok brother, bring the car tomorrow morning at nine, we will check everything and tell you the price', type: 'chat' } });
      await until(() => t.put.length);
      assert.equal(t.put.length, 1);
    }
  });

  it('v1.124.1: a try waiting after a failure — his next words still get their whole pause', async () => {
    const id = `false_${CHAT}_M1`;
    const t = setup({ says: (q) => (/paint shop/.test(q.talk.join()) ? { asks: 'other', words: '', sure: 0.9 } : YES('send me location')), heard: { [id]: () => { throw new Error('no file'); } }, again: [60_000], waitMs: 40 });
    t.say('', { type: 'ptt', file: { sec: 3 } });
    await until(() => t.logs.length);
    t.at(T0 + 60_000);
    t.say('send me location', { t: T0 + 60_000 });
    await tick(10);
    t.say('of the paint shop', { t: T0 + 61_000 });
    await until(() => t.asked.length);
    await tick(30);
    assert.deepEqual([t.asked.length, t.put.length], [1, 0]);
  });

  it('v1.124.1: asked for aloud in Russian or Tajik — the Russian words of the place', async () => {
    const id = `false_${CHAT}_M1`;
    const t = setup({ says: YES('локатсияи гаражро фирист'), heard: { [id]: { text: 'Ака, локатсияи гаражро фирист', translated: 'Брат, скинь локацию гаража', from: 'tg' } } });
    t.say('', { type: 'ptt', file: { sec: 3 } });
    await tick();
    assert.match(t.put[0].parts[0].caption, /Ориентир/);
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
    // (v1.124.1: a minute's voice message whole)
    await ai.placeAsk({ ...q, talk: [`24/12 10:00 T: [voice] ${'x '.repeat(740)}the end`] });
    assert.match(asked[1].text, /x the end/);
    reply = { asks: 'send it', words: null, sure: 7 };
    assert.deepEqual({ ...(await ai.placeAsk(q)), by: '' }, { asks: 'no', words: '', sure: 0, by: '' });
    await assert.rejects(ai.placeAsk({ talk: [] }), /nothing to read/);
  });
});

describe('from the message to WhatsApp, on the server alone', () => {
  for (const aloud of [false, true])
  it(`heard from the bridge, read, sent: the chat stays unread; the app hears what went, to take it back${aloud ? ' — a voice message, the to-dos’ «Личные чаты» off (№143)' : ''}`, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-place-'));
    const store = openStore(dir, { keepBackups: 1, log: () => {} });
    const events = createEvents();
    const told = [];
    const tell = events.tell;
    events.tell = (x) => (told.push(x.wa), tell?.(x));
    const calls = [];
    const streams = [];
    const row = { id: `false_${CHAT}_Q1`, chat: CHAT, t: Date.now(), me: false, ...(aloud ? { type: 'ptt', text: '', file: { sec: 3, mime: 'audio/ogg' } } : { type: 'chat', text: 'Bro send garage location' }) };
    const heardAs = [];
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
      if (url.pathname === '/media') return res.writeHead(200, { 'Content-Type': 'audio/ogg; codecs=opus' }), res.end(Buffer.from('a voice'));
      calls.push({ p: url.pathname, q: Object.fromEntries(url.searchParams), body: url.pathname === '/file' ? undefined : JSON.parse(Buffer.concat(chunks).toString() || '{}') });
      return json({ ok: true, msg: { id: `true_${CHAT}_A${calls.length}` } });
    });
    await new Promise((r) => bridge.listen(0, '127.0.0.1', r));
    store.metaSet('whatsapp', 'on');
    const real = store.record;
    store.record = (t, id) => (t === 'settings' && id === 'main' ? { ...SETTINGS, waAuto: { todo: { personal: false } } } : real(t, id));
    const ai = {
      on: () => true,
      placeAsk: async () => YES('send garage location'),
      voice: async ({ id, load, need, to }) => {
        const a = await load();
        heardAs.push([id, need, to, a.type, Buffer.from(a.data, 'base64').toString()]);
        return { text: 'Bro send garage location', clean: '', translated: '', from: 'en' };
      },
    };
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
      assert.deepEqual(heardAs, aloud ? [[row.id, 'said', 'ru', 'audio/ogg; codecs=opus', 'a voice']] : []);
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
