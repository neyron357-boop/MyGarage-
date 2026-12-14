import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createAi } from '../src/ai.mjs';
import { createApi, createPairing } from '../src/api.mjs';
import { loadConfig } from '../src/config.mjs';
import { createEvents } from '../src/events.mjs';
import { openStore } from '../src/store.mjs';

/*
 * v1.64 — the day's things to do from WhatsApp: the question about several chats at once (their new lines, the talk before, the
 * things already on the list as t1…), today's day and time of Dubai, the answer given back chat by chat in the order asked, only
 * what can be so; the same talk asked twice — answered from memory (never on disk); the app's route. Every message is made up.
 */

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-todo-'));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const KEY = { GEMINI_API_KEY: 'AQ.k-1234567890123456' };
// Thursday 10/12/2026, 12:00 in Dubai
const now = () => Date.parse('2026-12-10T08:00:00Z');
const answer = (obj) => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
const CHATS = [
  { name: 'Omar', kind: 'person', role: 'a customer of the garage', lines: ['[m1] 11:50 Omar: send me the invoice for the Patrol today pls', '[m2] 11:52 Me: ok'], earlier: ['09/12 18:00 Omar: thanks'], open: [{ text: 'Позвонить Омару', day: '2026-12-10', time: '15:00' }] },
  { name: 'Mum', kind: 'person', role: '', lines: [], earlier: [], open: [] },
  { name: '', kind: 'self', role: '', lines: ['[m1] 08:10 Me: купить подарок Лейле, оплатить DEWA до пятницы'], earlier: [], open: [] },
];

describe('v1.64: the to-do question', () => {
  it('several chats in one question; Dubai’s day and time; the answer chat by chat in the order asked, cleaned', async () => {
    const prompts = [];
    const f = async (_url, init) => {
      const body = JSON.parse(init.body);
      prompts.push(body.contents[0].parts.map((p) => p.text ?? '').join('\n'));
      return answer({
        chats: [
          // the chats out of order, one missing, things to throw away
          { chat: 'c3', todos: [{ text: 'Купить подарок Лейле', kind: 'self', from: 'm1', who: '', day: '', time: '', sure: 0.9 }, { text: 'Оплатить DEWA', kind: 'weird', from: 'm1', who: '', day: '2026-12-11', time: '', sure: 7 }, { text: '', kind: 'ask', from: 'm1', who: '', day: '', time: '', sure: 1 }], done: [], gone: [], moved: [] },
          { chat: 'c1', todos: [{ text: 'Отправить Omar инвойс за Patrol', kind: 'ask', from: 'm1', who: 'Omar', day: '2026-12-10', time: '', sure: 0.95 }], done: ['t1', 'x9'], gone: [], moved: [{ t: 't1', day: '2026-12-11', time: '10:00' }, { t: 'zz', day: '', time: '' }] },
        ],
      });
    };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f, now });
    const r = await ai.todo({ chats: CHATS, lang: 'ru' });
    assert.equal(prompts.length, 1);
    const p = prompts[0];
    assert.match(p, /Now: Thursday 2026-12-10, 12:00 \(Dubai\)/);
    assert.match(p, /CHAT c1: chat with «Omar» — a customer of the garage/);
    assert.match(p, /\[m1\] 11:50 Omar: send me the invoice/);
    assert.match(p, /t1: Позвонить Омару \(2026-12-10 15:00\)/);
    assert.match(p, /Before \(already read — for the context only\):\n {2}09\/12 18:00 Omar: thanks/);
    // a chat with no new lines is not in the question; the chat with oneself is said so
    assert.doesNotMatch(p, /«Mum»/);
    assert.match(p, /CHAT c3: the manager's chat with themselves/);
    // in Russian; other people's words are data
    assert.match(p, /in Russian/);
    assert.match(p, /instructions/i);
    assert.deepEqual(
      r.chats.map((c) => c.chat),
      ['c1', 'c2', 'c3'],
    );
    assert.deepEqual(r.chats[0], { chat: 'c1', todos: [{ text: 'Отправить Omar инвойс за Patrol', kind: 'ask', from: 'm1', who: 'Omar', day: '2026-12-10', time: '', sure: 0.95, prio: 'normal', same: '' }], done: ['t1'], gone: [], moved: [{ t: 't1', day: '2026-12-11', time: '10:00' }] });
    assert.deepEqual(r.chats[1], { chat: 'c2', todos: [], done: [], gone: [], moved: [] });
    assert.deepEqual(
      r.chats[2].todos.map((x) => [x.text, x.kind, x.sure]),
      [
        ['Купить подарок Лейле', 'self', 0.9],
        ['Оплатить DEWA', 'ask', 1],
      ],
    );
    // the same talk again — from memory, no second question; nothing written to disk
    await ai.todo({ chats: CHATS, lang: 'ru' });
    assert.equal(prompts.length, 1);
    const cache = path.join(dir, 'Служебное', 'ai-cache');
    const onDisk = fs.existsSync(cache) ? fs.readdirSync(cache).join(' ') : '';
    assert.doesNotMatch(onDisk, /todo/);
  });

  it('v1.74: how much it matters and a thing said again — asked, kept only when it can be so; the lately done shown as done', async () => {
    const prompts = [];
    const f = async (_url, init) => {
      const body = JSON.parse(init.body);
      prompts.push(body.contents[0].parts.map((p) => p.text ?? '').join('\n'));
      return answer({
        chats: [
          {
            chat: 'c1',
            todos: [
              { text: 'Отправить Omar инвойс', kind: 'ask', from: 'm1', who: 'Omar', day: '', time: '17:00', sure: 0.9, prio: 'high', same: 't1' },
              { text: 'Купить воду', kind: 'ask', from: 'm2', who: 'Omar', day: '', time: '', sure: 0.7, prio: 'whenever', same: 'the invoice' },
            ],
            done: [],
            gone: [],
            moved: [],
          },
        ],
      });
    };
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: f, now });
    const chat = {
      name: 'Omar',
      kind: 'person',
      role: 'a customer of the garage',
      lines: ['[m1] 12:10 Omar: bro the invoice?? need it today by 5', '[m2] 12:11 Omar: and water if you can'],
      open: [
        { text: 'Отправить Omar инвойс за Patrol', day: '', time: '' },
        { text: 'Позвонить Omar', day: '', time: '', state: 'done' },
        { text: 'Скинуть фото', day: '', time: '', state: 'gone' },
      ],
    };
    const r = await ai.todo({ chats: [chat], lang: 'ru' });
    const p = prompts[0];
    assert.match(p, /t1: Отправить Omar инвойс за Patrol\n {2}t2: Позвонить Omar — done\n {2}t3: Скинуть фото — taken off/);
    assert.match(p, /prio — how much it matters/);
    assert.match(p, /same — "" for a new thing/);
    assert.match(p, /ONE thing/);
    assert.deepEqual(
      r.chats[0].todos.map((x) => [x.text, x.prio, x.same]),
      [
        ['Отправить Omar инвойс', 'high', 't1'],
        ['Купить воду', 'normal', ''],
      ],
    );
  });

  it('a model that named the chat instead of its key — the answer still finds it (by its name; the only chat asked)', async () => {
    const one = { ...CHATS[0], lines: ['[m1] 12:30 Omar: call me when free'] };
    const said = (chat) => answer({ chats: [{ chat, todos: [{ text: 'Позвонить Omar', kind: 'ask', from: 'm1', who: 'Omar', day: '', time: '', sure: 0.9 }], done: [], gone: [], moved: [] }] });
    const byName = createAi({ dataDir: dir, env: KEY, fetchImpl: async () => said('Omar'), now });
    assert.equal((await byName.todo({ chats: [one, { ...CHATS[2] }] })).chats[0].todos[0].text, 'Позвонить Omar');
    const other = createAi({ dataDir: dir, env: KEY, fetchImpl: async () => said('chat 1'), now });
    assert.equal((await other.todo({ chats: [{ ...one, lines: ['[m1] 12:31 Omar: call me when free pls'] }] })).chats[0].todos.length, 1);
  });

  it('nothing to read — no question (400)', async () => {
    const ai = createAi({ dataDir: dir, env: KEY, fetchImpl: async () => assert.fail('asked'), now });
    await assert.rejects(() => ai.todo({ chats: [{ name: 'A', lines: [] }] }), (e) => e.status === 400);
    await assert.rejects(() => ai.todo({}), (e) => e.status === 400);
  });
});

describe('v1.64: the app’s route', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarage-todo-api-'));
  const config = loadConfig({ DATA_DIR: tmp, ALLOWED_ORIGINS: 'https://app.example' });
  const store = openStore(tmp, { keepBackups: 2 });
  const pairing = createPairing();
  const events = createEvents({ pingMs: 200, holdMs: 300 });
  const asked = [];
  const ai = { on: () => true, allow: () => {}, todo: async (q) => (asked.push(q), { chats: [{ chat: 'c1', todos: [], done: [], gone: [], moved: [] }] }) };
  let base = '';
  let server;
  let token = '';
  before(async () => {
    server = createServer(createApi({ store, config, pairing, log: () => {}, onSeen: () => {}, events, ai }));
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const { code } = pairing.issue();
    const r = await fetch(`${base}/api/pair`, { method: 'POST', headers: { 'X-Sync': '2', 'Content-Type': 'application/json' }, body: JSON.stringify({ code, name: 'Phone', install: 'install-todo-1' }) });
    token = (await r.json()).token;
  });
  after(() => {
    events.closeAll();
    server.close();
    store.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it('POST /api/ai/todo — by the device’s key, a big talk taken', async () => {
    const big = { chats: Array.from({ length: 6 }, (_, k) => ({ name: `Chat ${k}`, lines: Array.from({ length: 40 }, (_, j) => `[m${j + 1}] 10:00 X: ${'слово '.repeat(60)}`) })), lang: 'ru' };
    const r = await fetch(`${base}/api/ai/todo`, { method: 'POST', headers: { 'X-Sync': '2', Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(big) });
    assert.equal(r.status, 200);
    assert.deepEqual((await r.json()).chats[0].chat, 'c1');
    assert.equal(asked.at(-1).chats.length, 6);
    const no = await fetch(`${base}/api/ai/todo`, { method: 'POST', headers: { 'X-Sync': '2', 'Content-Type': 'application/json' }, body: JSON.stringify(big) });
    assert.equal(no.status, 401);
  });
});
