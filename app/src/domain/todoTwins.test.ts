import { describe, expect, it } from 'vitest';
import { dubaiAt } from './dates';
import { todayTasks } from './today';
import { mergedTwin, prioOf, saidAgain, saidOf, sameTodo, takeTodos, timesSaid, todoCounts, todoIdOf, todoSections, twinsOf, TWIN_AFTER_MS, type AiTodo, type AiTodoChat } from './todos';
import type { Todo } from './types';
import type { WaMessage } from './whatsapp';

/*
 * v1.74 — «Дела» smarter (the owner: «выделять самые важные от неважных… убирать дубликаты, иногда в чате несколько раз пишем про
 * одну вещь — в to do list сохраняется несколько раз»): two lines of one thing, a thing said again (the AI's `same`, the app's own
 * eye; this chat, this talk, another chat), the twins already on the list made one, how much a thing matters and the list by it.
 * Every name, number and message is made up.
 */

// 2026-12-10 is a Thursday; Dubai is UTC+4.
const D = '2026-12-10';
const at = (h: number, m = 0, day = D) => dubaiAt(day, h, m);
const NOW = at(12);
const CHAT = '971501112233@c.us';
const BOSS = '971502223344@c.us';
const msg = (id: string, over: Partial<WaMessage> = {}): WaMessage => ({ id, chat: CHAT, t: Date.parse(at(11, 50)), me: false, type: 'chat', text: '', ack: 0, ...over });
const todo = (id: string, over: Partial<Todo> = {}): Todo => ({ id, text: `Дело ${id}`, kind: 'ask', createdAt: at(9), ...over });
const fromChat = (chat: string, m: string, h: number, over: Partial<NonNullable<Todo['from']>> = {}): Todo['from'] => ({ chat, name: 'Omar', msg: m, t: Date.parse(at(h)), who: 'Omar', ...over });
const ai = (over: Partial<AiTodo>): AiTodo => ({ text: 'Забрать ключи', kind: 'ask', from: 'm1', who: 'Omar', day: '', time: '', sure: 0.9, prio: 'normal', same: '', ...over });
const answer = (over: Partial<AiTodoChat> = {}): AiTodoChat => ({ chat: 'c1', todos: [], done: [], gone: [], moved: [], ...over });
const person = { id: CHAT, name: 'Omar', kind: 'person' as const };

describe('two lines of one thing', () => {
  it('the same deed in other words, other forms of a name, more said of it — one thing', () => {
    expect(sameTodo('Отправить Ахмеду инвойс за Camry', 'Скинуть инвойс Ахмеду')).toBe(true);
    expect(sameTodo('Позвонить маме', 'Набрать маму вечером')).toBe(true);
    expect(sameTodo('Купить масло 5W-30', 'Купить 2 канистры масла 5W-30')).toBe(true);
    expect(sameTodo('Перевести Рустаму 500 AED', 'Оплатить Рустаму 500 дирхам')).toBe(true);
    expect(sameTodo('Send Omar the invoice', 'Send the invoice to Omar today')).toBe(true);
    expect(sameTodo('Забрать ключи у охраны до 15:00', 'Забрать ключи у охраны')).toBe(true);
  });

  it('another person, another thing, another sum, another deed — two things; a bigger list is not its one part', () => {
    expect(sameTodo('Позвонить маме', 'Позвонить Ахмеду')).toBe(false);
    expect(sameTodo('Купить хлеб', 'Купить молоко')).toBe(false);
    expect(sameTodo('Отправить Ахмеду инвойс', 'Отправить Ахмеду фото')).toBe(false);
    expect(sameTodo('Отправить фото Camry', 'Отправить фото Patrol')).toBe(false);
    expect(sameTodo('Перевести Рустаму 500 AED', 'Перевести Рустаму 300 AED')).toBe(false);
    expect(sameTodo('Купить масло 5W-30', 'Купить масло 10W-40')).toBe(false);
    expect(sameTodo('Позвонить Ахмеду', 'Отправить Ахмеду инвойс')).toBe(false);
    expect(sameTodo('Отправить инвойс', 'Отправить инвойс, фото пробега, документы и ключи Ахмеду')).toBe(false);
  });

  it('two chats (or one typed): two words or numbers in common at least — «Отправить фото» to two people is two things', () => {
    expect(sameTodo('Отправить фото', 'Отправить фото', true)).toBe(false);
    expect(sameTodo('Купить масло 5W-30', 'Купить масло 5W-30 для Patrol', true)).toBe(true);
    expect(sameTodo('Отправить Ахмеду инвойс за Camry', 'Скинуть инвойс Ахмеду', true)).toBe(true);
    expect(sameTodo('Отправить фото', 'Отправить фото')).toBe(true);
  });
});

describe('a thing said again', () => {
  const m1 = msg('false_1', { text: 'брат, инвойс скинь пожалуйста срочно' });
  const m2 = msg('false_2', { t: Date.parse(at(11, 55)), text: 'ну что, скинешь сегодня до 5?' });
  const mine = msg('true_3', { me: true, t: Date.parse(at(11, 56)), text: 'да, скину инвойс' });
  const byShort = new Map([
    ['m1', m1],
    ['m2', m2],
    ['m3', mine],
  ]);
  const open = todo(todoIdOf(CHAT, 'false_0', 0), { text: 'Отправить Omar инвойс за Patrol', from: fromChat(CHAT, 'false_0', 10) });

  it('the AI says it is a thing on the list (same: t1) — not a second one, that thing said once more, with its new time and word', () => {
    const r = takeTodos({ chat: person, answer: answer({ todos: [ai({ text: 'Отправить инвойс Omar', from: 'm2', same: 't1', time: '17:00', prio: 'high' })] }), byShort, open: [open], all: [open], now: NOW });
    expect(r.add).toEqual([]);
    expect(r.again).toEqual([{ id: open.id, said: { chat: CHAT, msg: 'false_2', t: m2.t, who: 'Omar' }, due: { day: D, at: at(17) }, prio: 'high' }]);
  });

  it('the AI writes it as new — the app sees it is the same (this chat); said twice in this talk — one new thing, both messages', () => {
    const again = takeTodos({ chat: person, answer: answer({ todos: [ai({ text: 'Скинуть инвойс за Patrol Omar', from: 'm1' })] }), byShort, open: [open], all: [open], now: NOW });
    expect([again.add.length, again.again.map((g) => g.id)]).toEqual([0, [open.id]]);
    const twice = takeTodos({
      chat: person,
      answer: answer({ todos: [ai({ text: 'Отправить Omar инвойс', from: 'm1', prio: 'high' }), ai({ text: 'Скинуть инвойс Omar сегодня', from: 'm2', time: '17:00' }), ai({ text: 'Отправить инвойс Omar', kind: 'promise', from: 'm3' })] }),
      byShort,
      open: [],
      all: [],
      now: NOW,
    });
    expect(twice.add).toHaveLength(1);
    const one = twice.add[0];
    expect([one.text, one.from?.msg, one.prio, one.at, saidOf(one).map((s) => s.msg)]).toEqual(['Отправить Omar инвойс', 'false_1', 'high', at(17), ['false_1', 'false_2', 'true_3']]);
    expect(timesSaid(one)).toBe(3);
  });

  it('done or taken off just before (or soon after) the message — nothing («did you send it?»); long after — a new ask', () => {
    const done = { ...open, doneAt: at(11, 30), doneBy: 'hand' as const };
    const soon = takeTodos({ chat: person, answer: answer({ todos: [ai({ text: 'Скинуть инвойс Omar за Patrol', from: 'm2', same: 't1' })] }), byShort, open: [done], all: [done], now: NOW });
    expect([soon.add.length, soon.again.length]).toEqual([0, 0]);
    const old = { ...open, doneAt: new Date(m2.t - TWIN_AFTER_MS - 60_000).toISOString(), doneBy: 'hand' as const };
    const later = takeTodos({ chat: person, answer: answer({ todos: [ai({ text: 'Скинуть инвойс Omar за Patrol', from: 'm2', same: 't1' })] }), byShort, open: [old], all: [old], now: NOW });
    expect(later.add.map((x) => x.text)).toEqual(['Скинуть инвойс Omar за Patrol']);
  });

  it('another chat said it, or the manager typed it: the same thing when two words or numbers say so', () => {
    const boss = todo('wa~boss~1~0', { text: 'Купить масло 5W-30 для Patrol', from: fromChat(BOSS, 'b1', 9, { name: 'Boss', who: 'Boss' }) });
    const typed = todo('hand1', { text: 'Отправить фото', kind: 'hand' });
    const r = takeTodos({
      chat: person,
      answer: answer({ todos: [ai({ text: 'Купить масло 5W-30', from: 'm1' }), ai({ text: 'Отправить фото', from: 'm2' })] }),
      byShort,
      open: [],
      all: [],
      others: [boss, typed],
      now: NOW,
    });
    expect(r.again.map((g) => g.id)).toEqual([boss.id]);
    expect(r.add.map((x) => x.text)).toEqual(['Отправить фото']);
  });

  it('said again on the list: one more message (once), the latest word’s day, the higher word; nothing new — the same record', () => {
    const t = { ...open, day: '2026-12-11' };
    const g = { id: t.id, said: { chat: CHAT, msg: 'false_2', t: m2.t, who: 'Omar' }, due: { day: D, at: at(17) }, prio: 'high' as const };
    const next = saidAgain(t, g, NOW);
    expect([next.more, next.day, next.at, next.prio]).toEqual([[g.said], D, at(17), 'high']);
    expect(saidAgain(next, g, NOW)).toBe(next);
    // an older message — its day is not the latest word
    const older = saidAgain(next, { id: t.id, said: { chat: CHAT, msg: 'false_x', t: Date.parse(at(10, 30)) }, due: { day: '2026-12-12' } }, NOW);
    expect([older.day, timesSaid(older)]).toEqual([D, 3]);
    // the manager’s own word on how much it matters is never changed
    expect(saidAgain({ ...t, prio: 'low', prioBy: 'hand' }, g, NOW).prio).toBe('low');
  });
});

describe('the twins already on the list made one', () => {
  it('the same thing twice (one chat; two chats with two words in common; typed and found): the typed one, else the oldest stays — with all the messages, the sooner day, the higher word', () => {
    const a = todo('a', { text: 'Отправить Omar инвойс за Patrol', createdAt: at(9), from: fromChat(CHAT, 'm-a', 9) });
    const b = todo('b', { text: 'Скинуть инвойс Omar', createdAt: at(10), day: D, at: at(17), prio: 'high', from: fromChat(CHAT, 'm-b', 10) });
    const c = todo('c', { text: 'Купить масло 5W-30', createdAt: at(10), from: fromChat(BOSS, 'm-c', 10, { name: 'Boss', who: 'Boss' }) });
    const d = todo('d', { text: 'Купить масло 5W-30 для Patrol', kind: 'hand', createdAt: at(11) });
    const e = todo('e', { text: 'Отправить фото', createdAt: at(9), from: fromChat(CHAT, 'm-e', 9) });
    const f = todo('f', { text: 'Отправить фото', createdAt: at(9), from: fromChat(BOSS, 'm-f', 9) });
    const done = todo('g', { text: 'Отправить Omar инвойс за Patrol', doneAt: at(8) });
    const groups = twinsOf([a, b, c, d, e, f, done]);
    expect(groups.map((g) => [g.keep.id, g.twins.map((t) => t.id)])).toEqual([
      ['d', ['c']],
      ['a', ['b']],
    ]);
    const one = mergedTwin(a, [b], NOW);
    expect([saidOf(one).map((s) => s.msg), one.day, one.at, one.prio]).toEqual([['m-a', 'm-b'], D, at(17), 'high']);
    // two typed by hand — the manager’s own choice
    expect(twinsOf([todo('h1', { text: 'Купить хлеб', kind: 'hand' }), todo('h2', { text: 'Купить хлеб', kind: 'hand' })])).toEqual([]);
  });
});

describe('the important apart from the rest', () => {
  it('the AI’s word; someone else had to remind of it (two hours on) — a step higher; the talk going on, the manager himself — not; the manager’s word above all', () => {
    const from = fromChat(CHAT, 'a', 9);
    const later = (h: number, over = {}) => [{ chat: CHAT, msg: 'x', t: Date.parse(at(h)), who: 'Omar', ...over }];
    expect(prioOf({})).toBe('normal');
    expect(prioOf({ prio: 'high' })).toBe('high');
    expect(prioOf({ prio: 'low', from, more: later(11) })).toBe('normal');
    expect(prioOf({ from, more: later(11) })).toBe('high');
    expect(prioOf({ from, more: later(10) })).toBe('normal');
    expect(prioOf({ from, more: later(11, { mine: true, who: undefined }) })).toBe('normal');
    expect(prioOf({ prio: 'low', prioBy: 'hand', from, more: later(11) })).toBe('low');
    // typed by hand, said in a chat later — from when it was typed
    expect(prioOf({ createdAt: at(8), more: later(10) })).toBe('high');
  });

  it('the list: overdue (the important first), important, today, not urgent, later (the important first in a day), done', () => {
    const list = [
      todo('late', { day: D, at: at(10) }),
      todo('lateTop', { day: D, at: at(11), prio: 'high' }),
      todo('top', { prio: 'high' }),
      todo('topTimed', { day: D, at: at(16), prio: 'high' }),
      todo('again', { more: [{ chat: CHAT, msg: 'x', t: Date.parse(at(11)), who: 'Omar' }] }),
      todo('plain'),
      todo('low', { prio: 'low' }),
      todo('laterPlain', { day: '2026-12-11' }),
      todo('laterTop', { day: '2026-12-11', prio: 'high' }),
      todo('twin', { prio: 'high', goneAt: at(11), twinOf: 'top' }),
    ];
    expect(todoSections(list, NOW).map((s) => [s.key, s.list.map((x) => x.id)])).toEqual([
      ['late', ['lateTop', 'late']],
      ['top', ['topTimed', 'again', 'top']],
      ['today', ['plain']],
      ['low', ['low']],
      ['later', ['laterTop', 'laterPlain']],
    ]);
    expect(todoCounts(list, NOW)).toEqual({ due: 7, top: 5, fresh: 9 });
  });

  it('«Сегодня»: the important first among the things to do, marked; what can wait and has no day — only on «Дела»', () => {
    const todos = [todo('plain', { createdAt: at(8) }), todo('low', { prio: 'low', createdAt: at(8) }), todo('lowToday', { prio: 'low', day: D }), todo('top', { prio: 'high', createdAt: at(11) })];
    const tasks = todayTasks({ open: [], past: [], vehicles: new Map(), warnHours: 0, alertHours: 24, todos, now: NOW }).filter((t) => t.kind === 'todo');
    expect(tasks.map((t) => [t.todoId, !!t.important])).toEqual([
      ['top', true],
      ['plain', false],
      ['lowToday', false],
    ]);
  });
});
