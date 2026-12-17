import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMyPhrases, phraseKey, phrasesOf } from '../src/myPhrases.mjs';

// Made-up chats (never the garage's): who wrote, when, the words.
const H = 3600_000;
const now = Date.UTC(2026, 11, 18, 10);
const talk = (pairs, start = now - 10 * 24 * H) => pairs.map(([me, text], i) => ({ id: `m${i}`, t: start + i * 60_000, me, type: 'chat', text }));

test('v1.93 — his frequent phrases: the same words in several chats, his newest way of writing them, what they answered', () => {
  const chats = new Map([
    ['111@c.us', talk([[false, 'Is my car ready?'], [true, 'Ok, will check and call you back'], [false, 'how much for brakes'], [true, 'Send me the car photo please']])],
    ['222@c.us', talk([[false, 'Car ready today?'], [true, 'ok will check and call you back!'], [true, 'The price is 1450 AED']])],
    ['333@c.us', talk([[false, 'ready?'], [true, 'Ok, will check and call you back'], [true, 'Send me the car photo please'], [true, 'https://maps.example/x'], [true, 'Estimate for your Toyota — job 401']])],
  ]);
  const got = phrasesOf(chats, { now });
  assert.equal(got[0].text, 'Ok, will check and call you back');
  assert.equal(got[0].n, 3);
  assert.equal(got[0].chats, 3);
  assert.ok(got[0].after.includes('ready'));
  assert.ok(got.some((p) => p.text === 'Send me the car photo please'));
  // a price once, a link, the app's own message — never a button
  assert.ok(!got.some((p) => /1450|https|Estimate/.test(p.text)));
});

test('v1.93 — one chat, twice: not yet a phrase; three times — it is', () => {
  const once = new Map([['1@c.us', talk([[true, 'Wait 5 min'], [true, 'wait 5 min']])]]);
  assert.equal(phrasesOf(once, { now }).length, 0);
  const three = new Map([['1@c.us', talk([[true, 'Wait 5 min'], [true, 'wait 5 min'], [true, 'Wait 5 min.']])]]);
  assert.equal(phrasesOf(three, { now })[0].text, 'Wait 5 min.');
  assert.equal(phraseKey('  Ок!! '), 'ок');
  assert.equal(phraseKey('Ёлки'), 'елки');
});

test('v1.93 — the folders read through the bridge, kept for hours', async () => {
  let asked = 0;
  const p = createMyPhrases({ historyOf: async (chat) => (asked++, talk([[true, `hello ${chat.slice(0, 1)}`], [true, 'Ok noted'], [true, 'ok noted']])), now: () => now });
  const a = await p.phrases({ folders: { customers: ['1@c.us', '2@c.us', 'bad id'], suppliers: [] } });
  assert.equal(asked, 2);
  assert.equal(a.folders.customers[0].text, 'ok noted');
  assert.deepEqual(a.folders.suppliers, []);
  await p.phrases({ folders: { customers: ['1@c.us'] } });
  assert.equal(asked, 2);
  await p.phrases({ folders: { customers: ['1@c.us'] }, fresh: true });
  assert.equal(asked, 3);
});
