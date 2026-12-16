import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { todoIdOf } from '../domain/todos';
import { setAiTransport } from './ai';
import { pendingAiTrust } from './aiTrust';
import { todoThroughOf } from './chatStudy';
import { setClaimTransport } from './claim';
import { ensureSeed } from './seed';
import { addTodo, allTodos, doneTodo, dropTodo, mergeTodoTwins, restoreTodo, setTodoPrio, tidyTodos, updateTodo } from './todos';
import { readTodoChats, sweepTodos } from './todoWatch';
import type { Todo } from '../domain/types';
import { saveWaAuto } from './waAuto';
import { loadChats, refreshWa, setWaTransport, type WaCallInit } from './whatsapp';

/*
 * v1.64 — the day's things to do read off WhatsApp: a quiet chat's new talk (a voice written down) asked of the AI (played here);
 * the things taken; read once, from where it was read; nothing asked when nothing is said; a later word makes a thing done or
 * moves it; the settings; nothing lost when the AI is away; another device's claim. Every name, number and message is made up.
 */

const P = '971501112233@c.us';
const G = '120363000000000088@g.us';
const MUTED = '120363000000000099@g.us';
const SELF = '971500000001@c.us';
type M = { id: string; chat: string; t: number; me: boolean; type: string; text: string; ack: number; from?: { id: string; name?: string }; file?: { sec?: number; here: boolean } };
type Ask = { name: string; kind: string; role: string; lines: string[]; earlier: string[]; open: { text: string; day: string; time: string }[] };
let msgs: Record<string, M[]>;
let says: ((chats: Ask[]) => unknown) | undefined;
let asked: Ask[][];
let claims: Set<string>;
let others: Set<string>;
let voiceAsks: unknown[];
const at = (minAgo: number) => Date.now() - minAgo * 60_000;

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  msgs = {};
  asked = [];
  says = undefined;
  claims = new Set();
  others = new Set();
  voiceAsks = [];
  setWaTransport(
    async (path: string, init: WaCallInit) => {
      if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: SELF, phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 0, unread: 0 };
      if (path === 'chats') {
        const last = (id: string) => msgs[id]?.at(-1)?.t ?? at(60 * 72);
        return {
          chats: [
            { id: P, name: 'Omar', group: false, phone: '971501112233', unread: 0, t: last(P), archived: false, pinned: false, muted: false, self: false, last: null },
            { id: G, name: 'Family', group: true, phone: '', unread: 0, t: last(G), archived: false, pinned: false, muted: false, self: false, last: null },
            { id: MUTED, name: 'Ads', group: true, phone: '', unread: 0, t: last(MUTED), archived: false, pinned: false, muted: true, self: false, last: null },
            { id: SELF, name: 'Me', group: false, phone: '971500000001', unread: 0, t: last(SELF), archived: false, pinned: false, muted: false, self: true, last: null },
          ],
          total: 4,
          unread: 0,
        };
      }
      if (path === 'messages') return { messages: msgs[init.query!.chat as string] ?? [] };
      throw new Error(`not played: ${path}`);
    },
    () => '',
  );
  setAiTransport(async (path, body) => {
    if (path === 'voice') {
      voiceAsks.push(body);
      return { text: 'и масло возьми на обратном пути', english: '', from: 'ru' };
    }
    if (path === 'todo' && says) {
      const chats = (body as { chats: Ask[] }).chats;
      asked.push(chats);
      return says(chats);
    }
    throw new Error('no ai');
  });
  setClaimTransport(async (key) => (others.has(key) ? false : (claims.add(key), true)));
  await refreshWa();
});
afterEach(() => {
  setAiTransport(undefined);
  setClaimTransport(undefined);
});

const omarTalk = () => {
  msgs[P] = [
    { id: 'false_p_1', chat: P, t: at(20), me: false, type: 'chat', text: 'Брат, забери сегодня ключи у охраны до 15:00', ack: 0 },
    { id: 'true_p_2', chat: P, t: at(19), me: true, type: 'chat', text: 'ок, заберу, и завтра скину фото', ack: 3 },
    { id: 'false_p_3', chat: P, t: at(18), me: false, type: 'ptt', text: '', ack: 0, file: { sec: 7, here: true } },
    { id: 'false_p_4', chat: P, t: at(17), me: false, type: 'sticker', text: '', ack: 0 },
  ];
};
// (the AI answers chat by chat, in the order asked)
const wrap = (f: (chats: Ask[]) => unknown[]) => (says = (chats) => ({ chats: f(chats) }));
const omarSays = () =>
  wrap(() => [
    {
      chat: 'c1',
      todos: [
        { text: 'Забрать ключи у охраны', kind: 'ask', from: 'm1', who: 'Omar', day: '', time: '15:00', sure: 0.92 },
        { text: 'Скинуть Omar фото', kind: 'promise', from: 'm2', who: 'Me', day: '', time: '', sure: 0.8 },
        { text: 'Купить масло', kind: 'ask', from: 'm3', who: 'Omar', day: '', time: '', sure: 0.75 },
      ],
      done: [],
      gone: [],
      moved: [],
    },
  ]);

describe('v1.64: the day’s things to do read off WhatsApp', () => {
  it('a quiet chat’s talk — things on the list (asked, promised; a voice written down); what the AI saw; read once, from there', async () => {
    omarTalk();
    omarSays();
    expect(await readTodoChats([P])).toBe(3);
    // what the AI saw: the chat as a person, not of the garage; each message its line — the voice written down, «Me» for the manager
    expect(asked[0]).toHaveLength(1);
    expect(asked[0][0]).toMatchObject({ name: 'Omar', kind: 'person', role: '', earlier: [], open: [] });
    // (Just after midnight what was said before it carries its day: «15/12 23:45».)
    expect(asked[0][0].lines[0]).toMatch(/^\[m1\] (\d\d\/\d\d )?\d\d:\d\d Omar: Брат, забери сегодня ключи/);
    expect(asked[0][0].lines[1]).toMatch(/^\[m2\] (\d\d\/\d\d )?\d\d:\d\d Me: ок, заберу/);
    expect(asked[0][0].lines[2]).toMatch(/^\[m3\] (\d\d\/\d\d )?\d\d:\d\d Omar: \(voice\) и масло возьми/);
    expect(asked[0][0].lines[3]).toMatch(/\[m4\] .*\[sticker\]$/);
    const list = (await allTodos()).sort((a, b) => a.id.localeCompare(b.id));
    expect(list.map((x) => [x.id, x.text, x.kind, !!x.at, x.from?.msg, x.from?.mine ?? false])).toEqual([
      [todoIdOf(P, 'false_p_1', 0), 'Забрать ключи у охраны', 'ask', true, 'false_p_1', false],
      [todoIdOf(P, 'false_p_3', 2), 'Купить масло', 'ask', false, 'false_p_3', false],
      [todoIdOf(P, 'true_p_2', 1), 'Скинуть Omar фото', 'promise', false, 'true_p_2', true],
    ]);
    // read up to its last message: nothing new — nothing asked again
    expect(await todoThroughOf(P)).toBe(msgs[P][3].t);
    expect(await readTodoChats([P], { now: true })).toBe(0);
    expect(asked).toHaveLength(1);
  });

  it('a later word: the list’s thing done, another moved — the AI sees the open ones as t1…; the earlier talk as context', async () => {
    omarTalk();
    omarSays();
    await readTodoChats([P]);
    msgs[P].push({ id: 'false_p_5', chat: P, t: at(3), me: false, type: 'chat', text: 'ключи уже не надо, охрана сама принесла. фото лучше в пятницу', ack: 0 });
    // (WhatsApp's list knows the new message — the event says it in the app)
    await loadChats(true);
    const friday = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
    wrap(() => [{ chat: 'c1', todos: [], done: [], gone: ['t1'], moved: [{ t: 't2', day: friday, time: '' }] }]);
    expect(await readTodoChats([P], { now: true })).toBe(0);
    // the open ones in the order their messages came; the talk read before — context; only the new message a line
    expect(asked[1][0].open.map((o) => o.text)).toEqual(['Забрать ключи у охраны', 'Скинуть Omar фото', 'Купить масло']);
    expect(asked[1][0].open[0].time).toMatch(/^15:00$/);
    expect(asked[1][0].earlier.length).toBeGreaterThan(0);
    expect(asked[1][0].lines).toHaveLength(1);
    const by = new Map((await allTodos()).map((x) => [x.from?.msg, x]));
    expect(by.get('false_p_1')).toMatchObject({ goneBy: 'ai' });
    expect(by.get('true_p_2')).toMatchObject({ day: friday });
    expect(by.get('false_p_3')!.goneAt ?? by.get('false_p_3')!.doneAt).toBeUndefined();
  });

  it('nothing said («ok», a sticker) — the AI not asked, read up to there; still talking — waits (unless «now»)', async () => {
    msgs[P] = [
      { id: 'false_p_1', chat: P, t: at(10), me: false, type: 'chat', text: 'ok 👍', ack: 0 },
      { id: 'false_p_2', chat: P, t: at(9), me: false, type: 'sticker', text: '', ack: 0 },
    ];
    wrap(() => []);
    expect(await readTodoChats([P])).toBe(0);
    expect(asked).toHaveLength(0);
    expect(await todoThroughOf(P)).toBe(msgs[P][1].t);
    // a message a few seconds old: the talk goes on — not now
    msgs[P].push({ id: 'false_p_3', chat: P, t: Date.now() - 5_000, me: false, type: 'chat', text: 'купи хлеб по дороге', ack: 0 });
    await loadChats(true);
    wrap(() => [{ chat: 'c1', todos: [{ text: 'Купить хлеб', kind: 'ask', from: 'm1', who: 'Omar', day: '', time: '', sure: 0.9 }], done: [], gone: [], moved: [] }]);
    expect(await readTodoChats([P])).toBe(0);
    expect(asked).toHaveLength(0);
    expect(await readTodoChats([P], { now: true })).toBe(1);
  });

  it('the AI away — nothing read through, asked again later; another device’s claim — not this one', async () => {
    omarTalk();
    expect(await readTodoChats([P])).toBe(0);
    expect(await todoThroughOf(P)).toBeUndefined();
    omarSays();
    // another device took this talk
    for (const k of claims) others.add(k);
    claims.clear();
    expect(await readTodoChats([P])).toBe(0);
    expect(asked).toHaveLength(0);
    others.clear();
    expect(await readTodoChats([P])).toBe(3);
  });

  it('the settings: off — nothing; personal chats off — the chat with oneself still; groups off; a muted group never', async () => {
    const ping = (id: string, text: string) => (msgs[id] = [{ id: `false_${id}_1`, chat: id, t: at(5), me: id === SELF, type: 'chat', text, ack: 0, from: { id: 'x', name: 'Mum' } }]);
    ping(P, 'позвони мне вечером');
    ping(G, 'купи торт на субботу');
    ping(MUTED, 'скидка 50% только сегодня');
    ping(SELF, 'оплатить интернет до пятницы');
    wrap((c) => c.map((x) => ({ chat: 'c', todos: [{ text: `Дело: ${x.name}`, kind: 'ask', from: 'm1', who: '', day: '', time: '', sure: 0.9 }], done: [], gone: [], moved: [] })));
    await saveWaAuto('todo', { on: false, personal: true, groups: true });
    expect(await readTodoChats([P, G, MUTED, SELF])).toBe(0);
    await saveWaAuto('todo', { on: true, personal: false, groups: false });
    expect(await readTodoChats([P, G, MUTED, SELF])).toBe(1);
    expect(asked.flat().map((c) => [c.name, c.kind])).toEqual([['Me', 'self']]);
    await saveWaAuto('todo', { on: true, personal: true, groups: true });
    expect(await readTodoChats([P, G, MUTED])).toBe(2);
    expect(asked.at(-1)!.map((c) => [c.name, c.kind])).toEqual([
      ['Omar', 'person'],
      ['Family', 'group'],
    ]);
    // in one question; the self chat's thing is «self»
    expect((await allTodos()).find((x) => x.from?.chat === SELF)!.kind).toBe('self');
    expect((await allTodos()).find((x) => x.from?.chat === G)!.from).toMatchObject({ group: true });
  });

  it('the chats that spoke while no app was open — looked through together, newest first; old talk — not', async () => {
    omarTalk();
    msgs[G] = [{ id: 'false_g_1', chat: G, t: at(30), me: false, type: 'chat', text: 'не забудь купить торт', ack: 0, from: { id: 'x', name: 'Mum' } }];
    msgs[MUTED] = [];
    msgs[SELF] = [{ id: 'true_s_1', chat: SELF, t: at(60 * 24 * 5), me: true, type: 'chat', text: 'старое дело', ack: 3 }];
    wrap((c) => c.map((x) => ({ chat: 'c', todos: [{ text: `Дело ${x.name}`, kind: 'ask', from: 'm1', who: '', day: '', time: '', sure: 0.9 }], done: [], gone: [], moved: [] })));
    expect(await sweepTodos({ now: true })).toBe(2);
    expect(asked).toHaveLength(1);
    expect(asked[0].map((c) => c.name)).toEqual(['Omar', 'Family']);
  });
});

describe('v1.64: the list by hand', () => {
  it('typed, changed, done, taken off — each back with «Отменить»; old done ones let go', async () => {
    const a = await addTodo('  купить   бумагу для принтера ', { day: '2026-12-11' });
    expect([a.text, a.kind, a.day, !!a.seenAt]).toEqual(['Купить бумагу для принтера', 'hand', '2026-12-11', true]);
    await expect(addTodo('   ')).rejects.toThrow();
    const before = await updateTodo(a.id, { text: 'Купить бумагу A4', due: {} });
    expect((await db.todos.get(a.id))!).toMatchObject({ text: 'Купить бумагу A4' });
    expect((await db.todos.get(a.id))!.day).toBeUndefined();
    await restoreTodo(before);
    expect((await db.todos.get(a.id))!).toMatchObject({ text: 'Купить бумагу для принтера', day: '2026-12-11' });
    const was = await doneTodo(a.id);
    expect((await db.todos.get(a.id))!).toMatchObject({ doneBy: 'hand' });
    await restoreTodo(was);
    expect((await db.todos.get(a.id))!.doneAt).toBeUndefined();
    const gone = await dropTodo(a.id);
    expect((await db.todos.get(a.id))!.goneAt).toBeTruthy();
    await restoreTodo(gone);
    expect((await db.todos.get(a.id))!.goneAt).toBeUndefined();
    await db.todos.put({ id: 'old', text: 'Старое', kind: 'hand', createdAt: '2026-09-01T08:00:00.000Z', doneAt: '2026-09-02T08:00:00.000Z' });
    expect(await tidyTodos('2026-12-10T08:00:00.000Z')).toBe(1);
    expect(await db.todos.get('old')).toBeUndefined();
  });
});

describe('v1.74: one thing once, the important apart', () => {
  it('said again in the chat — not a second thing: the same one, said once more, more important, with its new time; the AI is shown the lately done', async () => {
    omarTalk();
    omarSays();
    await readTodoChats([P]);
    const keys = (await allTodos()).find((x) => x.from?.msg === 'false_p_1')!;
    await doneTodo((await allTodos()).find((x) => x.from?.msg === 'true_p_2')!.id);
    msgs[P].push({ id: 'false_p_6', chat: P, t: at(2), me: false, type: 'chat', text: 'брат, ключи!! до 16 успеешь?', ack: 0 });
    await loadChats(true);
    // the AI writes it as a new thing — with `same`; and once more in other words without it
    wrap(() => [
      {
        chat: 'c1',
        todos: [
          { text: 'Забрать ключи у охраны до 16:00', kind: 'ask', from: 'm1', who: 'Omar', day: '', time: '16:00', sure: 0.9, prio: 'high', same: 't1' },
          { text: 'Забрать у охраны ключи', kind: 'ask', from: 'm1', who: 'Omar', day: '', time: '', sure: 0.9, prio: 'normal', same: '' },
        ],
        done: [],
        gone: [],
        moved: [],
      },
    ]);
    expect(await readTodoChats([P], { now: true })).toBe(0);
    // the open ones, then the one done lately — said so
    expect(asked[1][0].open.map((o) => [o.text, (o as { state?: string }).state ?? ''])).toEqual([
      ['Забрать ключи у охраны', ''],
      ['Купить масло', ''],
      ['Скинуть Omar фото', 'done'],
    ]);
    const list = (await allTodos()).filter((x) => !x.goneAt && !x.doneAt);
    expect(list).toHaveLength(2);
    const now = (await db.todos.get(keys.id))!;
    expect([now.more?.map((m) => m.msg), now.prio, now.at ? new Date(Date.parse(now.at) + 4 * 3600_000).toISOString().slice(11, 16) : '']).toEqual([['false_p_6'], 'high', '16:00']);
  });

  it('two chats in one question say the same thing — one on the list, both messages; the twins already there — made one at the start', async () => {
    msgs[P] = [{ id: 'false_p_1', chat: P, t: at(10), me: false, type: 'chat', text: 'купи масло 5W-30 для Patrol', ack: 0 }];
    msgs[G] = [{ id: 'false_g_1', chat: G, t: at(9), me: false, type: 'chat', text: 'масло 5w30 не забудь купить', ack: 0, from: { id: 'x', name: 'Mum' } }];
    wrap((c) => c.map((x, k) => ({ chat: `c${k + 1}`, todos: [{ text: x.kind === 'group' ? 'Купить масло 5W-30' : 'Купить масло 5W-30 для Patrol', kind: 'ask', from: 'm1', who: '', day: '', time: '', sure: 0.9 }], done: [], gone: [], moved: [] })));
    expect(await readTodoChats([P, G], { now: true })).toBe(1);
    const open = (await allTodos()).filter((x) => !x.goneAt);
    expect(open).toHaveLength(1);
    expect(open[0].more?.map((m) => m.chat)).toEqual([G]);

    // written twice before v1.74 (or by two devices at once): made one, the twin kept taken off
    const now = new Date().toISOString();
    await db.todos.bulkAdd([
      { id: 'w1', text: 'Отправить Ахмеду инвойс за Camry', kind: 'ask', from: { chat: P, name: 'Omar', msg: 'a', t: at(50) }, createdAt: now },
      { id: 'w2', text: 'Скинуть инвойс Ахмеду', kind: 'ask', prio: 'high', from: { chat: P, name: 'Omar', msg: 'b', t: at(40) }, createdAt: now },
    ]);
    expect(await mergeTodoTwins()).toBe(1);
    const w1 = (await db.todos.get('w1'))!;
    expect([w1.prio, w1.more?.map((m) => m.msg), (await db.todos.get('w2'))!.twinOf]).toEqual(['high', ['b'], 'w1']);
    expect(await mergeTodoTwins()).toBe(0);
  });

  it('how much it matters — by the manager, with «Отменить»; the AI’s word then not taken', async () => {
    const a = await addTodo('Разобрать полку');
    const was = await setTodoPrio(a.id, 'low');
    expect((await db.todos.get(a.id))!).toMatchObject({ prio: 'low', prioBy: 'hand' });
    await setTodoPrio(a.id, 'normal');
    expect((await db.todos.get(a.id))!.prio).toBeUndefined();
    await restoreTodo(was);
    expect((await db.todos.get(a.id))!.prioBy).toBeUndefined();
  });
});

describe('v1.86 (the AI audit Т3, К1, Н6, Т1): fewer questions, nothing lost', () => {
  const each = (c: Ask[]) => c.map((x) => ({ chat: 'c', todos: [{ text: `Дело ${x.name}`, kind: 'ask', from: 'm1', who: '', day: '', time: '', sure: 0.9 }], done: [], gone: [], moved: [] }));

  it('the chats gone quiet in a pass — one question; a chat quiet a minute only — along, not alone; a voice — its words only', async () => {
    omarTalk();
    msgs[G] = [{ id: 'false_g_1', chat: G, t: at(1), me: false, type: 'chat', text: 'купи торт на субботу', ack: 0, from: { id: 'x', name: 'Mum' } }];
    wrap(each);
    // alone, a minute is no quiet: the talk may go on
    expect(await readTodoChats([G])).toBe(0);
    expect(asked).toHaveLength(0);
    expect(await readTodoChats([P], { along: [G] })).toBe(2);
    expect(asked).toHaveLength(1);
    expect(asked[0].map((c) => c.name)).toEqual(['Omar', 'Family']);
    // the voice message asked for its words (until v1.86 all six texts, Tajik re-heard)
    expect(voiceAsks).toEqual([{ id: 'false_p_3', to: 'ru', need: 'said' }]);
  });

  it('the AI away — the talk let go for any device (a try counted); tried enough by all of them — let go, read through', async () => {
    const released: [string, boolean][] = [];
    const spent = new Set<string>();
    setClaimTransport(
      async (key) => (spent.has(key) ? { mine: false, spent: true } : (claims.add(key), true)),
      (key, tried) => void released.push([key, tried]),
    );
    omarTalk();
    expect(await readTodoChats([P])).toBe(0);
    expect(released).toEqual([[[...claims][0], true]]);
    expect(await todoThroughOf(P)).toBeUndefined();
    // every device tried it: nobody asks again
    for (const k of claims) spent.add(k);
    omarSays();
    expect(await readTodoChats([P])).toBe(0);
    expect(asked).toHaveLength(0);
    expect(await todoThroughOf(P)).toBe(msgs[P][3].t);
  });

  it('a chat whose things he takes off one by one — its talk waits an hour; «Проверить сейчас» reads it at once', async () => {
    omarTalk();
    omarSays();
    expect(await readTodoChats([P])).toBe(3);
    // five of the AI's things of this chat before: four taken off by him, each alone, one done
    const iso = (min: number) => new Date(at(min)).toISOString();
    const old = (k: number, over: Partial<Todo>): Todo => ({ id: `old${k}`, text: `Старое ${k}`, kind: 'ask', from: { chat: P, name: 'Omar', msg: `false_old_${k}`, t: at(60 * 30) }, createdAt: iso(60 * 30), ...over });
    await db.todos.bulkPut([
      ...[1, 2, 3, 4].map((k) => old(k, { goneAt: iso(60 * 20 - k * 30), goneBy: 'hand' })),
      old(5, { doneAt: iso(60 * 10), doneBy: 'hand' }),
    ]);
    msgs[P].push({ id: 'false_p_5', chat: P, t: at(5), me: false, type: 'chat', text: 'и позвони вечером', ack: 0 });
    await loadChats(true);
    wrap(() => [{ chat: 'c1', todos: [{ text: 'Позвонить Omar вечером', kind: 'ask', from: 'm1', who: 'Omar', day: '', time: '', sure: 0.9 }], done: [], gone: [], moved: [] }]);
    expect(await readTodoChats([P])).toBe(0);
    expect(asked).toHaveLength(1);
    expect(await readTodoChats([P], { now: true })).toBe(1);
    expect(asked).toHaveLength(2);
  });

  it('his word on the AI: a thing written — no word yet; done by him — right; «Убрать старые» — no word; taken off alone — wrong', async () => {
    const todo = () => Object.values(pendingAiTrust()).reduce((n, d) => ({ taken: n.taken + (d.todo?.taken ?? 0), undone: n.undone + (d.todo?.undone ?? 0) }), { taken: 0, undone: 0 });
    const before = todo();
    omarTalk();
    omarSays();
    expect(await readTodoChats([P])).toBe(3);
    // written by the AI — not yet «taken» (until v1.86 counted then: the list was right by the AI's own word)
    expect(todo()).toEqual(before);
    const [a, b, c] = (await allTodos()).sort((x, y) => x.from!.msg.localeCompare(y.from!.msg));
    await doneTodo(a.id);
    await dropTodo(b.id, { stale: true });
    await dropTodo(c.id);
    expect(todo()).toEqual({ taken: before.taken + 1, undone: before.undone + 1 });
    expect((await db.todos.get(b.id))!.stale).toBe(true);
    expect((await db.todos.get(c.id))!.stale).toBeUndefined();
  });
});
