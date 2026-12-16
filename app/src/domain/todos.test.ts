import { describe, expect, it } from 'vitest';
import { dubaiAt } from './dates';
import { buildPlan, DEFAULT_NOTIFY, type PlanWords } from './notify';
import { todayTasks } from './today';
import { signed } from './signature';
import { appSigned, asksPartsPrice, cleanTodoText, dueOf, isLate, NOISY_DAYS, noisyChats, takeTodos, TODO_MAX, TODO_TEXT_MAX, todoCounts, todoIdOf, todoLine, todoSections, worthTodo, type AiTodo, type AiTodoChat } from './todos';
import type { Todo } from './types';
import type { WaMessage } from './whatsapp';

/*
 * v1.64 — the day's things to do from WhatsApp: which talk is worth the AI's look, each message as its line, what of the AI's
 * answer is taken, the day and time it is due, the list as the screen shows it, «Сегодня» and the phone's notification. Every
 * name, number and message is made up.
 */

// 2026-12-10 is a Thursday; Dubai is UTC+4.
const D = '2026-12-10';
const at = (h: number, m = 0, day = D) => dubaiAt(day, h, m);
const NOW = at(12);
const CHAT = '971501112233@c.us';
const msg = (id: string, over: Partial<WaMessage> = {}): WaMessage => ({ id, chat: CHAT, t: Date.parse(at(11, 50)), me: false, type: 'chat', text: '', ack: 0, ...over });
const todo = (id: string, over: Partial<Todo> = {}): Todo => ({ id, text: `Дело ${id}`, kind: 'ask', createdAt: at(9), ...over });
const ai = (over: Partial<AiTodo>): AiTodo => ({ text: 'Забрать ключи', kind: 'ask', from: 'm1', who: 'Omar', day: '', time: '', sure: 0.9, ...over });
const answer = (over: Partial<AiTodoChat> = {}): AiTodoChat => ({ chat: 'c1', todos: [], done: [], gone: [], moved: [], ...over });

describe('what talk is worth the AI’s look', () => {
  it('words that ask or promise — yes, however short («Call me»); a voice, a caption — yes; thanks, «ok», a sticker, a photo alone — no', () => {
    expect(worthTodo([{ type: 'chat', text: 'ok' }, { type: 'chat', text: 'Спасибо 👍' }, { type: 'chat', text: 'شكرا' }])).toBe(false);
    expect(worthTodo([{ type: 'sticker', text: '' }, { type: 'image', text: '' }, { type: 'revoked', text: '' }])).toBe(false);
    expect(worthTodo([{ type: 'chat', text: 'Call me' }])).toBe(true);
    expect(worthTodo([{ type: 'chat', text: 'купи хлеб' }])).toBe(true);
    expect(worthTodo([{ type: 'ptt', text: '' }])).toBe(true);
    expect(worthTodo([{ type: 'image', text: 'привези такой же' }])).toBe(true);
    expect(worthTodo([{ type: 'document', text: 'pay this today' }])).toBe(true);
  });

  it('a message as its line: id, time (a day when not today), who — «Me» for the manager, forwarded, what it answers, a voice as written down', () => {
    const voice = new Map([['v', 'забери масло у Ахмеда']]);
    expect(todoLine(msg('a', { text: 'Pick the  car\nat 5' }), 'm1', voice, 'Omar', D)).toBe('[m1] 11:50 Omar: Pick the car at 5');
    expect(todoLine(msg('b', { me: true, text: 'завтра скину' }), 'm2', voice, 'Omar', D)).toBe('[m2] 11:50 Me: завтра скину');
    expect(todoLine(msg('c', { t: Date.parse(at(18, 5, '2026-12-09')), text: 'ok', fwd: true }), undefined, voice, 'Omar', D)).toBe('09/12 18:05 Omar (forwarded): ok');
    expect(todoLine(msg('d', { text: 'yes please', quote: { type: 'chat', text: 'Скинуть счёт?', me: true } }), 'm3', voice, 'Omar', D)).toBe('[m3] 11:50 Omar (replying to Me: «Скинуть счёт?»): yes please');
    expect(todoLine(msg('v', { type: 'ptt' }), 'm4', voice, 'Omar', D)).toBe('[m4] 11:50 Omar: (voice) забери масло у Ахмеда');
    expect(todoLine(msg('p', { type: 'image', text: 'вот такой' }), 'm5', voice, 'Omar', D)).toBe('[m5] 11:50 Omar: [photo] вот такой');
    // a group: who wrote it, by their name
    expect(todoLine(msg('g', { text: 'Fix it', from: { id: 'x', name: 'Karim' } }), 'm6', voice, '', D)).toBe('[m6] 11:50 Karim: Fix it');
  });
});

describe('the day and time a thing is due', () => {
  const t = Date.parse(at(11, 50));
  it('a day; a time alone — the day of its message, the next one when already gone by then; both', () => {
    expect(dueOf('2026-12-11', '', t, NOW)).toEqual({ day: '2026-12-11' });
    expect(dueOf('', '15:00', t, NOW)).toEqual({ day: D, at: at(15) });
    expect(dueOf('', '9:30', t, NOW)).toEqual({ day: '2026-12-11', at: at(9, 30, '2026-12-11') });
    expect(dueOf('2026-12-12', '08:00', t, NOW)).toEqual({ day: '2026-12-12', at: at(8, 0, '2026-12-12') });
  });
  it('nothing that cannot be so: a day before the message, too far ahead, a broken day or time', () => {
    expect(dueOf('2026-12-01', '', t, NOW)).toEqual({});
    expect(dueOf('2027-06-01', '', t, NOW)).toEqual({});
    expect(dueOf('2026-13-40', '25:00', t, NOW)).toEqual({});
    expect(dueOf('', '', t, NOW)).toEqual({});
    // a day misread — the time still holds, on the message's day
    expect(dueOf('2025-12-12', '16:00', t, NOW)).toEqual({ day: D, at: at(16) });
  });
});

describe('the words kept', () => {
  it('one line, no list mark or quotes, the first letter big; too long — cut at a word', () => {
    expect(cleanTodoText('- «купить масло 5W30».')).toBe('Купить масло 5W30');
    expect(cleanTodoText('  1) call   Omar ')).toBe('Call Omar');
    const long = cleanTodoText('позвонить '.repeat(30));
    expect(long.length).toBeLessThanOrEqual(TODO_TEXT_MAX);
    expect(long.endsWith('…')).toBe(true);
    expect(cleanTodoText('  "" ')).toBe('');
  });
});

describe('what of the AI’s answer is taken', () => {
  const m1 = msg('false_1', { text: 'Забери ключи у охраны до трёх' });
  const m2 = msg('true_2', { me: true, text: 'ок, завтра скину фото' });
  const byShort = new Map([
    ['m1', m1],
    ['m2', m2],
  ]);
  const person = { id: CHAT, name: 'Omar', kind: 'person' as const };

  it('a thing tied to a new message, sure enough, not said twice; asked of him — «ask», promised by him — «promise»; the same id on every device', () => {
    const r = takeTodos({
      chat: person,
      answer: answer({
        todos: [
          ai({ text: 'Забрать ключи у охраны', from: 'm1', time: '15:00' }),
          ai({ text: 'Позвонить в банк', sure: 0.4 }),
          ai({ text: 'Чужое', from: 'm9' }),
          ai({ text: 'забрать ключи у охраны!', from: 'm2' }),
          ai({ text: 'Скинуть Omar фото', kind: 'promise', from: 'm2', who: 'Me', day: '2026-12-11' }),
          ai({ text: 'ok', from: 'm1' }),
        ],
      }),
      byShort,
      open: [],
      all: [],
      now: NOW,
    });
    expect(r.add.map((x) => [x.id, x.text, x.kind, x.day, x.at])).toEqual([
      [todoIdOf(CHAT, 'false_1', 0), 'Забрать ключи у охраны', 'ask', D, at(15)],
      [todoIdOf(CHAT, 'true_2', 4), 'Скинуть Omar фото', 'promise', '2026-12-11', undefined],
    ]);
    expect(r.add[0].from).toEqual({ chat: CHAT, name: 'Omar', msg: 'false_1', t: m1.t, who: 'Omar' });
    expect(r.add[1].from).toEqual({ chat: CHAT, name: 'Omar', msg: 'true_2', t: m2.t, mine: true });
    expect(r.add[0].sure).toBe(0.9);
  });

  it('already on the list (open, done or taken off) — not again; in the chat with oneself — «self»; in a group — marked so', () => {
    const was = todo(todoIdOf(CHAT, 'false_1', 0), { text: 'Забрать ключи у охраны', goneAt: at(11) });
    const again = takeTodos({ chat: person, answer: answer({ todos: [ai({ text: 'Забрать ключи у охраны' })] }), byShort, open: [], all: [was], now: NOW });
    expect(again.add).toEqual([]);
    const self = takeTodos({ chat: { id: 'me@c.us', name: '', kind: 'self' }, answer: answer({ todos: [ai({ text: 'Купить подарок', kind: 'ask' })] }), byShort, open: [], all: [], now: NOW });
    expect(self.add[0].kind).toBe('self');
    const group = takeTodos({ chat: { id: 'g@g.us', name: 'Garage team', kind: 'group' }, answer: answer({ todos: [ai({ text: 'Проверить ось' })] }), byShort, open: [], all: [], now: NOW });
    expect(group.add[0].from).toMatchObject({ group: true, name: 'Garage team' });
  });

  it('at most TODO_MAX new from one talk; no answer — nothing', () => {
    const many = takeTodos({ chat: person, answer: answer({ todos: Array.from({ length: 12 }, (_, k) => ai({ text: `Дело номер ${k + 1}` })) }), byShort, open: [], all: [], now: NOW });
    expect(many.add).toHaveLength(TODO_MAX);
    expect(takeTodos({ chat: person, answer: undefined, byShort, open: [], all: [], now: NOW })).toEqual({ add: [], again: [], done: [], gone: [], moved: [] });
  });

  it('the list’s things (t1…) a later word made done, called off, moved — only open ones, each once, done first', () => {
    const open = [todo('a', { day: D }), todo('b'), todo('c', { day: D })];
    const r = takeTodos({
      chat: person,
      answer: answer({
        done: ['t1', 't9', 'x'],
        gone: ['t1', 't2', 't2'],
        moved: [
          { t: 't3', day: '2026-12-12', time: '09:00' },
          { t: 't2', day: '2026-12-13', time: '' },
          { t: 't3', day: '1999-01-01', time: '' },
        ],
      }),
      byShort,
      open,
      all: open,
      now: NOW,
    });
    expect(r.done).toEqual(['a']);
    expect(r.gone).toEqual(['b']);
    expect(r.moved).toEqual([{ id: 'c', day: '2026-12-12', at: at(9, 0, '2026-12-12') }]);
  });
});

describe('the list', () => {
  const list: Todo[] = [
    todo('lateTime', { day: D, at: at(10) }),
    todo('lateDay', { day: '2026-12-09' }),
    todo('timed', { day: D, at: at(15) }),
    todo('timedSoon', { day: D, at: at(13) }),
    todo('dayOnly', { day: D }),
    todo('older', { from: { chat: CHAT, name: 'Omar', msg: 'x', t: Date.parse(at(8)) } }),
    todo('newer', { from: { chat: CHAT, name: 'Omar', msg: 'y', t: Date.parse(at(11)) } }),
    todo('farLater', { day: '2026-12-14' }),
    todo('tomorrow', { day: '2026-12-11' }),
    todo('doneNow', { doneAt: at(11, 30) }),
    todo('doneFirst', { doneAt: at(9) }),
    todo('doneYesterday', { doneAt: at(17, 0, '2026-12-09') }),
    todo('gone', { goneAt: at(10) }),
  ];

  it('late (the oldest first), today (a time, a day, then the newest), later (the soonest), done today (the last first); taken off — nowhere', () => {
    expect(todoSections(list, NOW).map((s) => [s.key, s.list.map((x) => x.id)])).toEqual([
      ['late', ['lateDay', 'lateTime']],
      ['today', ['timedSoon', 'timed', 'dayOnly', 'newer', 'older']],
      ['later', ['tomorrow', 'farLater']],
      ['done', ['doneNow', 'doneFirst']],
    ]);
    expect(todoSections([], NOW)).toEqual([]);
  });

  it('how many to do today and how many new; late — its time or its day gone', () => {
    const counts = todoCounts([...list, todo('fresh', { kind: 'ask' }), todo('seen', { seenAt: at(9) }), todo('mine', { kind: 'hand' })], NOW);
    // due: lateTime, lateDay, timed, timedSoon, dayOnly, older, newer, fresh, seen, mine; top: the two late; fresh: open, not «hand», not seen
    expect(counts).toEqual({ due: 10, top: 2, fresh: 10 });
    expect([isLate({ at: at(11) }, NOW), isLate({ at: at(13) }, NOW), isLate({ day: '2026-12-09' }, NOW), isLate({ day: D }, NOW), isLate({}, NOW)]).toEqual([true, false, true, false, false]);
  });
});

describe('«Сегодня» and the phone', () => {
  const words: PlanWords = {
    title: (k) => `T:${k}`,
    label: (t) => t.text ?? '',
    url: (t) => (t.kind === 'todo' ? '#/todo' : '#/?today=1'),
    listUrl: '#/?today=1',
    digest: 'Сегодня',
    again: 'Ещё',
    units: { m: 'мин', h: 'ч', d: 'д' },
    soloTitle: (t) => `⏰ ${t.text}`,
  };
  const todos = [
    todo('t1', { text: 'Позвонить Omar', day: D, at: at(15), from: { chat: CHAT, name: 'Omar', msg: 'm', t: Date.parse(at(11)), who: 'Omar' } }),
    todo('t2', { text: 'Купить масло' }),
    todo('t3', { text: 'Завтрашнее', day: '2026-12-11' }),
    todo('t4', { text: 'Сделано', doneAt: at(11) }),
  ];
  const tasksAt = (now: string) => todayTasks({ open: [], past: [], vehicles: new Map(), warnHours: 0, alertHours: 24, todos, now });

  it('from its day on, until done: a time — its moment, late once gone; who said it', () => {
    const tasks = tasksAt(NOW).filter((t) => t.kind === 'todo').sort((a, b) => a.key.localeCompare(b.key));
    expect(tasks.map((t) => [t.key, t.late, !!t.timed])).toEqual([
      ['todo:t1', false, true],
      ['todo:t2', false, false],
    ]);
    expect(tasks[0]).toMatchObject({ at: at(15), todoId: 't1', chat: CHAT, who: 'Omar', text: 'Позвонить Omar' });
    expect(tasksAt(at(16)).find((t) => t.key === 'todo:t1')!.late).toBe(true);
  });

  it('a thing with its time — its own notification at that time; the rest — a line of the plan of the day, opening «Дела»', () => {
    const p = buildPlan({ settings: DEFAULT_NOTIFY, now: NOW, tasksAt, words });
    const solo = p.groups.find((g) => g.key === 'todo:t1')!;
    expect([solo.solo, solo.title, solo.every, solo.members[0].start, solo.url]).toEqual([true, '⏰ Позвонить Omar', 0, at(15), '#/todo']);
    const rest = p.groups.find((g) => g.key === 'todo')!;
    // (the plan looks a week ahead: tomorrow's thing is tomorrow's line)
    expect([rest.plan, rest.url, rest.members.map((m) => m.id)]).toEqual([true, '#/todo', ['todo:t2', 'todo:t3']]);
  });
});

describe('v1.78 — the app\'s own parts requests are no things to do (note #56: «задачи дублируются часто»)', () => {
  const request = signed('*Toyota Camry 2018*\nVIN JTNB11HK0J3000000\n1. FRONT SHOCK ABSORBER LEFT\n2. FRONT SHOCK ABSORBER RIGHT', 'Made Up Garage LLC');

  it('a message signed with the garage\'s name is the app\'s; the manager\'s own words are not', () => {
    expect(appSigned(request)).toBe(true);
    expect(appSigned('Привет, есть амортизаторы на Camry 2018?')).toBe(false);
    expect(appSigned('')).toBe(false);
    expect(appSigned(undefined)).toBe(false);
  });

  it('«find the price and availability» — a parts price asked; other things — not', () => {
    expect(asksPartsPrice('Find price and availability for front shock absorbers for Toyota Camry 2018')).toBe(true);
    expect(asksPartsPrice('Check price and availability for brake pads')).toBe(true);
    expect(asksPartsPrice('Check the availability and the price of the axle boots')).toBe(true);
    expect(asksPartsPrice('Узнать цену и наличие колодок')).toBe(true);
    expect(asksPartsPrice('Send 100 AED advance to the parts shop')).toBe(false);
    expect(asksPartsPrice('Check misfiring on the car')).toBe(false);
    expect(asksPartsPrice('Negotiate the price for the repair')).toBe(false);
  });

  it('a thing the AI tied to the app\'s signed request — not taken; tied to the supplier\'s word about money — taken', () => {
    const mine = msg('true_r', { me: true, text: request });
    const theirs = msg('false_s', { text: 'send 100 advance first please' });
    const byShort = new Map([
      ['m1', mine],
      ['m2', theirs],
    ]);
    const r = takeTodos({
      chat: { id: CHAT, name: 'Made Up Parts', kind: 'person' },
      answer: answer({ todos: [ai({ text: 'Find price and availability for front shock absorbers', kind: 'promise', from: 'm1', who: 'Me' }), ai({ text: 'Send 100 AED advance to Made Up Parts', from: 'm2' })] }),
      byShort,
      open: [],
      all: [],
      now: NOW,
    });
    expect(r.add.map((x) => x.text)).toEqual(['Send 100 AED advance to Made Up Parts']);
  });
});

describe('v1.86 (the AI audit К1): a chat whose things he takes off one by one — read less often', () => {
  const now = Date.parse(NOW);
  const from = (chat: string, t = 1) => ({ chat, name: 'X', msg: `m${t}`, t: now - 3600_000 });
  const ago = (min: number) => new Date(now - min * 60_000).toISOString();
  const off = (id: string, chat: string, min: number, over: Partial<Todo> = {}) => todo(id, { from: from(chat), createdAt: ago(min + 60), goneAt: ago(min), goneBy: 'hand', ...over });
  const did = (id: string, chat: string, min: number) => todo(id, { from: from(chat), createdAt: ago(min + 60), doneAt: ago(min), doneBy: 'hand' });

  it('five of his words on it, four in five taken off one by one — that chat; done by him, the AI’s own closing — not against it', () => {
    const noisy = [off('a1', 'A', 10), off('a2', 'A', 30), off('a3', 'A', 50), off('a4', 'A', 70), did('a5', 'A', 90)];
    const kept = [off('b1', 'B', 10), off('b2', 'B', 30), did('b3', 'B', 50), did('b4', 'B', 70), did('b5', 'B', 90)];
    const few = [off('c1', 'C', 10), off('c2', 'C', 30), off('c3', 'C', 50), off('c4', 'C', 70)];
    const aiClosed = [1, 2, 3, 4, 5, 6].map((k) => todo(`d${k}`, { from: from('D'), createdAt: ago(k * 20 + 60), goneAt: ago(k * 20), goneBy: 'ai' }));
    expect([...noisyChats([...noisy, ...kept, ...few, ...aiClosed], now)]).toEqual(['A']);
  });

  it('a list cleaned — «Убрать старые», four in one minute — is no word on them; typed by hand and older ones do not count', () => {
    const cleaned = [1, 2, 3, 4, 5].map((k) => off(`e${k}`, 'E', 15, { goneAt: new Date(now - 15 * 60_000 + k * 1000).toISOString() }));
    const stale = [1, 2, 3, 4, 5].map((k) => off(`f${k}`, 'F', k * 20, { stale: true }));
    const hand = [1, 2, 3, 4, 5].map((k) => off(`g${k}`, 'G', k * 20, { kind: 'hand' }));
    const old = [1, 2, 3, 4, 5].map((k) => off(`h${k}`, 'H', k * 20, { createdAt: new Date(now - (NOISY_DAYS + 1) * 86_400_000).toISOString() }));
    expect(noisyChats([...cleaned, ...stale, ...hand, ...old], now).size).toBe(0);
  });
});
