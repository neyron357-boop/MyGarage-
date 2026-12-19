import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createAi } from '../src/ai.mjs';
import { allowedNumbers, appMade, closeness, createMyReply, lastWord, numbersOk, OTHERS_MAX, pairsOf, photosToSee, pickExamples, talkOf } from '../src/myReply.mjs';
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
    // v1.80 (note #60): it understands first — where things stand, what waits, whether a message is needed
    assert.deepEqual(asked[0].schema.required, ['situation', 'waiting', 'need', 'why', 'variants', 'lang']);
    assert.match(asked[0].text, /FIRST UNDERSTAND, THEN WRITE/);
    assert.match(asked[0].text, /Never repeat or re-word what M already said/);
    assert.equal(JSON.parse(JSON.stringify(asked[0])).url.includes('lite'), false);
    await assert.rejects(ai.mine({ talk: [] }), /nothing to answer/);
  });

  it('v1.80: he has said it all and nothing is new — no message, and why (in his language); «anyway» — the variants', async () => {
    const asked = [];
    const f = async (url, init) => {
      const body = JSON.parse(init.body);
      asked.push({ url, text: body.contents[0].parts[0].text, thinking: body.generationConfig.thinkingConfig?.thinkingLevel });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ situation: 'A driver asks about the Mercedes; M said it will be finished today once the parts come.', waiting: '', need: 'none', why: 'Вы уже сказали: закончим сегодня, когда придут детали', variants: [{ messages: ['Inshalah today finish'] }], lang: 'en' }) }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const talk = ['15/12 08:01 T: Good morning bro', '15/12 08:02 T: Today finish Mercedes', '15/12 09:10 M: Good morning', '15/12 09:11 M: parts today coming', '15/12 09:11 M: will finish today once we received parts'];
    const q = { kind: "a company customer's driver", who: 'Sample Driver', facts: ['Job №500: Mercedes C200', 'Its lines: BRAKE PADS — agreed (the part is ordered 15/12 08:30, expected 15/12)'], talk, own: [], others: [], now: '15/12 10:00', last: 'his last message 15/12 09:11, 49 min ago; nothing from them since' };
    const r = await ai.mine(q);
    assert.equal(r.need, 'none');
    assert.equal(r.why, 'Вы уже сказали: закончим сегодня, когда придут детали');
    assert.deepEqual(r.variants, []);
    assert.equal(asked[0].thinking, 'medium');
    assert.match(asked[0].text, /his last message 15\/12 09:11, 49 min ago; nothing from them since/);
    assert.match(asked[0].text, /in Russian/);
    const anyway = await ai.mine({ ...q, force: true });
    assert.deepEqual(anyway.variants, [{ messages: ['Inshalah today finish'] }]);
    assert.match(asked[1].text, /M asks for a message now even so/);
  });

  it('v1.80: who spoke last, how long ago', () => {
    const at = Date.parse('2026-12-15T06:00:00Z');
    const m = (min, me) => ({ id: String(min), t: at - min * 60_000, me, type: 'chat', text: 'x' });
    assert.equal(lastWord([m(120, false), m(49, true), m(48, true)], at), 'his last message 15/12 09:12, 48 min ago; nothing from them since (their last: 15/12 08:00, 2 h ago)');
    assert.equal(lastWord([m(200, true), m(30, false), m(10, false)], at), 'they wrote last: 15/12 09:50, 10 min ago — 2 message(s) of theirs since his last (15/12 06:40)');
    assert.equal(lastWord([], at), '');
  });
});

describe('v1.98 (the owner’s note #94: «предлагает ответы не под контексту и очень не логичные… умнее… расходы токенов… ускорить»)', () => {
  it('the talk says what was forwarded, what a message answers, which photo the AI sees', () => {
    const lines = talkOf(
      [
        msg(1, true, 'Price 300 + tax'),
        msg(2, false, 'ok do it', 'chat', { quote: { type: 'chat', text: 'Price 300 + tax', me: true } }),
        msg(3, false, '', 'image', { fwd: true, file: { here: true } }),
        msg(4, false, 'this car', 'image', { file: { here: true } }),
      ],
      { pics: { false_x_3: 'p1' } },
    );
    assert.deepEqual(lines, ['09/12 10:01 M: Price 300 + tax', '09/12 10:02 T: (↪ M: "Price 300 + tax") ok do it', '09/12 10:03 T: [fwd] [photo p1]', '09/12 10:04 T: [photo] this car']);
  });
  it('their newest photos near the end — three at most, not his, not one only the phone has', () => {
    const rows = [
      msg(1, false, '', 'image', { file: { here: true } }),
      ...Array.from({ length: 16 }, (_, k) => msg(2 + k, false, `line ${k}`)),
      msg(20, false, '', 'image', { file: { here: true } }),
      msg(21, true, '', 'image', { file: { here: true } }),
      msg(22, false, '', 'image', { file: { here: false } }),
      msg(23, false, '', 'image', { file: { here: true } }),
      msg(24, false, '', 'image', {}),
      msg(25, false, '', 'image', { file: { here: true } }),
    ];
    assert.deepEqual(photosToSee(rows).map((m) => m.id), ['false_x_23', 'false_x_24', 'false_x_25']);
    assert.deepEqual(photosToSee(rows.slice(0, 17)).map((m) => m.id), []);
  });
  it('16 examples from other chats at most', () => {
    const like = Array.from({ length: 40 }, (_, k) => ({ chat: `c${k}`, t: T0 + k, theirs: ['ok?'], mine: ['Ok'] }));
    assert.equal(OTHERS_MAX, 16);
    assert.equal(pickExamples({ like, now: 'ok?' }).others.length, 16);
  });
  it('the boss forwards a car’s card: the AI gets the photo under its label; heard, looked at and read at once', async () => {
    const chats = { 'b1@c.us': [msg(1, true, 'Ok'), msg(5, false, '', 'image', { fwd: true, file: { here: true } }), msg(6, false, '', 'ptt', { file: { sec: 5 } })] };
    const order = [];
    let asked;
    const ai = {
      voice: async () => {
        order.push('voice');
        await new Promise((r) => setTimeout(r, 30));
        order.push('voice done');
        return { text: 'oil change' };
      },
      mine: async (q) => {
        asked = q;
        return { variants: [{ messages: ['Ok'] }], lang: 'en', need: 'reply', by: 'm' };
      },
    };
    const wa = {
      historyOf: async (c) => {
        order.push(`history ${c}`);
        return chats[c] ?? [];
      },
      messagesOf: async (c) => chats[c] ?? [],
      mediaBytes: async (id) => {
        order.push(`media ${id}`);
        return id === 'false_x_5' ? { type: 'image/jpeg', bytes: Buffer.alloc(3000, 7) } : { type: 'audio/ogg', bytes: Buffer.alloc(400) };
      },
    };
    const mine = createMyReply({ wa, ai, dataDir: dir, now: () => T0 + 10 * min });
    const r = await mine.write({ chat: 'b1@c.us', like: ['x1@c.us'], facts: ["Job №901: Hyundai Tucson 2021 — made by the app from this chat's messages 09/12 10:05"], kind: 'the owner of the garage' });
    assert.deepEqual(asked.photos.map((p) => [p.label, p.type, p.data.length]), [['p1', 'image/jpeg', 4000]]);
    assert.match(asked.talk.join('\n'), /T: \[fwd\] \[photo p1\]\n.*T: \[voice\] oil change$/);
    assert.equal(r.photos, 1);
    // the voice heard while the chats were read (not before them)
    assert.ok(order.indexOf('history b1@c.us') < order.indexOf('voice done'), order.join(', '));
  });
  it('the question: the photo at low resolution, labelled; on the talk, not the board; the examples — his manner, not their content', async () => {
    const asked = [];
    const f = async (url, init) => {
      const body = JSON.parse(init.body);
      asked.push({ text: body.contents[0].parts[0].text, parts: body.contents[0].parts, res: body.generationConfig.mediaResolution });
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ situation: 's', waiting: 'the card', need: 'reply', why: '', variants: [{ messages: ['Ok'] }], lang: 'en' }) }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    };
    const ai = createAi({ dataDir: dir, env: { GEMINI_API_KEY: 'AQ.k-1234567890123456' }, fetchImpl: f });
    const q = { kind: 'the owner of the garage', facts: ["Job №901: Hyundai Tucson 2021 — made by the app from this chat's messages 19/12 13:04", 'Job №902: GMC Yukon 2016 — the car is here, the parts and work are being priced'], talk: ['19/12 13:03 T: [fwd] [photo p1]'], own: [], others: [{ theirs: ['labour for gmc?'], mine: ['And labour for gmc how much ?'] }], now: '19/12 13:10' };
    await ai.mine({ ...q, photos: [{ label: 'p1', type: 'image/jpeg', data: 'z'.repeat(5000) }, { label: 'bad', type: 'image/jpeg', data: 'z'.repeat(5000) }, { label: 'p3', type: 'application/pdf', data: 'z'.repeat(5000) }] });
    assert.equal(asked[0].res, 'MEDIA_RESOLUTION_LOW');
    assert.deepEqual(asked[0].parts.slice(1).map((p) => p.text ?? p.inline_data?.mime_type), ['Photo p1:', 'image/jpeg']);
    assert.match(asked[0].text, /Stay on what this talk is about now/);
    assert.match(asked[0].text, /never WHAT to write now/);
    assert.match(asked[0].text, /"\[photo p1\]" — their photo, attached below as "Photo p1"/);
    assert.match(asked[0].text, /a job "made by the app from this chat" is the car these messages are about/);
    // no photo — no word of photos, no resolution asked; the same question with another photo — asked again
    await ai.mine(q);
    assert.equal(asked[1].res, undefined);
    assert.doesNotMatch(asked[1].text, /Photo p1/);
    await ai.mine({ ...q, photos: [{ label: 'p1', type: 'image/jpeg', data: 'y'.repeat(5000) }] });
    assert.equal(asked.length, 3);
  });
});
