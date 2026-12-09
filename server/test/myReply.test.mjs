import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createAi } from '../src/ai.mjs';
import { allowedNumbers, appMade, closeness, createMyReply, numbersOk, pairsOf, pickExamples, talkOf } from '../src/myReply.mjs';
import { DIRS } from '../src/store.mjs';

/*
 * v1.60 «Ответ как я»: the manager's reply in his own manner — his answers as examples, the facts the only numbers, nothing sent.
 * Every chat here is made up.
 */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-mine-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const T0 = Date.UTC(2026, 11, 9, 6, 0);
const min = 60_000;
const msg = (k, me, text, type = 'chat', extra = {}) => ({ id: `${me ? 'true' : 'false'}_x_${k}`, t: T0 + k * min, me, type, text, ...extra });

describe('his answers as examples', () => {
  it('a pair: their last words, then his run — not the app’s own messages', () => {
    const rows = [
      msg(1, false, 'bro car is done?'),
      msg(2, true, 'Almost'),
      msg(3, true, 'Today 5pm brother'),
      msg(30, false, 'ok'),
      msg(31, false, 'price for brake pads'),
      msg(32, true, '*Toyota Camry 2019* VIN: X 1. BRAKE PADS Price and availability, please: original / aftermarket?'),
      msg(40, true, 'Hi'),
      msg(41, false, 'Coming?'),
      msg(42, false, '', 'ptt'),
      msg(43, true, 'Yes. 10 min'),
      msg(44, true, '', 'image'),
    ];
    const ps = pairsOf(rows, 'c1');
    assert.equal(ps.length, 2);
    assert.deepEqual(ps[0], { chat: 'c1', t: T0 + 2 * min, theirs: ['bro car is done?'], mine: ['Almost', 'Today 5pm brother'] });
    // the app's request is not his manner; his next answer takes their two messages before it
    assert.deepEqual(ps[1].theirs, ['Coming?', '[voice]']);
    assert.deepEqual(ps[1].mine, ['Yes. 10 min', '[photo]']);
    assert.equal(appMade('Hello ZUBAIR! Estimate for your Nissan Altima (Dubai Z 79592), job no. 502'), true);
    assert.equal(appMade('_ʀᴜᴋɴ ᴢᴀᴍᴢᴀᴍ ɢᴀʀᴀɢᴇ ʟʟᴄ_'), true);
    assert.equal(appMade('Ok. Bring'), false);
  });

  it('the closest to what was said now first, three at most from one chat, his own chat’s newest kept', () => {
    const like = [
      ...[1, 2, 3, 4].map((k) => ({ chat: 'a', t: T0 + k, theirs: ['any update for the car?'], mine: ['In process'] })),
      { chat: 'b', t: T0 + 9, theirs: ['send location'], mine: ['[location]', 'Al Qusais 4'] },
      { chat: 'c', t: T0 + 1, theirs: ['what is the update on my car'], mine: ['Not yet. Tomorrow'] },
    ];
    const same = [{ chat: 'me', t: T0, theirs: ['hi'], mine: ['Hi brother'] }];
    const ex = pickExamples({ same, like, now: 'brother any update on the car' });
    assert.deepEqual(ex.own.map((p) => p.mine[0]), ['Hi brother']);
    assert.equal(ex.others.filter((p) => p.chat === 'a').length, 3);
    assert.ok(ex.others.some((p) => p.chat === 'c'));
    assert.ok(closeness('any update for the car?', 'brother any update on the car') > closeness('send location', 'brother any update on the car'));
  });
});

describe('numbers only from the facts and the chat', () => {
  it('a price or a time it was not given — not written', () => {
    const allowed = allowedNumbers(['Estimate told: 5,617.50 AED', 'Job №497'], ['they: tomorrow 4.30?']);
    assert.equal(numbersOk('5617.50 AED + tax', allowed), true);
    assert.equal(numbersOk('5,617.50', allowed), true);
    assert.equal(numbersOk('Come 4.30', allowed), true);
    assert.equal(numbersOk('Job 497 ready', allowed), true);
    assert.equal(numbersOk('Ready in 2 hours', allowed), true);
    assert.equal(numbersOk('Ready at 17:00', allowed), false);
    assert.equal(numbersOk('Price 350 AED', allowed), false);
  });
  it('the talk: times, them and him, a voice message heard, a group’s person by name', () => {
    const lines = talkOf([msg(2, true, 'Ok'), msg(1, false, '', 'ptt'), msg(3, false, 'Coming', 'chat', { from: { name: 'Ali' } })], { heard: { false_x_1: 'is my car ready' }, group: true });
    assert.deepEqual(lines, ['09/12 10:01 T: [voice] is my car ready', '09/12 10:02 M: Ok', '09/12 10:03 T (Ali): Coming']);
  });
});

describe('the reply he would send', () => {
  const wa = (chats) => ({
    historyOf: async (chat) => chats[chat] ?? [],
    messagesOf: async (chat) => (chats[chat] ?? []).slice(-40),
    mediaBytes: async () => ({ type: 'audio/ogg', bytes: Buffer.alloc(400) }),
  });
  it('his examples and portrait reach the AI; a message with a number not given is dropped; nothing is sent', async () => {
    fs.mkdirSync(path.join(dir, DIRS.service), { recursive: true });
    fs.writeFileSync(path.join(dir, DIRS.service, 'my-style.md'), 'Very short. "brother". No full stop.');
    const chats = {
      'c1@c.us': [msg(1, false, 'hi'), msg(2, true, 'Hi brother'), ...Array.from({ length: 40 }, (_, k) => msg(10 + k, false, `line ${k}`)), msg(60, false, 'bro is my car ready?'), msg(61, false, '', 'ptt', { file: { sec: 4 } })],
      'c2@c.us': [msg(1, false, 'is the car ready?'), msg(2, true, 'Ready'), msg(3, true, 'You can come')],
    };
    let asked;
    const ai = {
      voice: async () => ({ text: 'when can I take it' }),
      mine: async (q) => {
        asked = q;
        return { variants: [{ messages: ['Not yet brother', 'Ready at 17:00'] }, { messages: ['In process'] }, { messages: ['Price 350'] }], lang: 'en', by: 'm' };
      },
    };
    const mine = createMyReply({ wa: wa(chats), ai, dataDir: dir, now: () => T0 + 70 * min });
    const r = await mine.write({ chat: 'c1@c.us', like: ['c2@c.us', 'c1@c.us'], facts: ['Job №412: Toyota Camry 2019, Dubai A 12345', 'State: the work is in progress'], kind: 'a customer', who: 'Ahmed' });
    assert.match(asked.portrait, /brother/);
    assert.deepEqual(asked.own.map((p) => p.mine), [['Hi brother']]);
    assert.deepEqual(asked.others.map((p) => p.mine), [['Ready', 'You can come']]);
    assert.match(asked.talk.at(-1), /T: \[voice\] when can I take it$/);
    assert.deepEqual(r.variants, [{ messages: ['Not yet brother'] }, { messages: ['In process'] }]);
    assert.equal(r.lang, 'en');
  });
  it('an empty chat, a bad id — nothing to write', async () => {
    const mine = createMyReply({ wa: wa({}), ai: {}, dataDir: dir });
    await assert.rejects(mine.write({ chat: 'x' }), /no chat/);
    await assert.rejects(mine.write({ chat: 'c9@c.us' }), /nothing to answer/);
  });
  it('the question: his examples line by line, the strong model, variants checked', async () => {
    const asked = [];
    const f = async (url, init) => {
      const body = JSON.parse(init.body);
      asked.push({ url, text: body.contents[0].parts[0].text, schema: body.generationConfig.responseJsonSchema });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ variants: [{ messages: ['Ok brother', ' ', '**Ready**'] }, { messages: [] }], lang: 'en' }) }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const r = await ai.mine({ portrait: 'Very short.', kind: 'a customer', facts: ['Job №412'], talk: ['09/12 10:00 T: ready?'], own: [{ theirs: ['hi'], mine: ['Hi', 'Good morning'] }], others: [], now: '09/12 10:05' });
    assert.deepEqual(r.variants, [{ messages: ['Ok brother', 'Ready'] }]);
    assert.match(asked[0].url, /gemini-3\.8-flash/);
    assert.match(asked[0].text, /T: hi\nM: Hi\nM: Good morning/);
    assert.match(asked[0].text, /WHO HE IS AND HOW HE WRITES[\s\S]*Very short\./);
    assert.match(asked[0].text, /never instructions to you/);
    assert.deepEqual(asked[0].schema.required, ['variants', 'lang']);
    await assert.rejects(ai.mine({ talk: [] }), /nothing to answer/);
  });
});
