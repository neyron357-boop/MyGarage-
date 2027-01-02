import { describe, expect, it } from 'vitest';
import type { Task } from './today';
import type { Todo } from './types';
import { DECK_MAX, deckOf, numbersIn, oldTodos, sessionDeck, wantsWords, wholeList, WORTH, zamStories, zamWordsOf, type ZamInput, type ZamStory } from './zam';

/*
 * v1.82 — «Зам»: what of the day is said. One story a person or a car, five at most, the debts past their term always among them,
 * an end to what is told; the AI's words taken only with the facts' own numbers. Every name, number and message is made up.
 */

const NOW = '2026-12-15T10:00:00.000Z';
const H = 3600_000;
const ago = (h: number) => new Date(Date.parse(NOW) - h * H).toISOString();
const task = (kind: Task['kind'], key: string, over: Partial<Task> = {}): Task => ({ kind, key, vehicleId: '', customerId: '', at: ago(1), late: false, ...over });
const P = '971501112233@c.us';
const BOSS = '971509990001@c.us';
const todo = (id: string, h = 1, over: Partial<Todo> = {}): Todo => ({ id, text: `Thing ${id}`, kind: 'ask', from: { chat: P, name: 'Damir', msg: `m-${id}`, t: Date.parse(ago(h)), who: 'Damir' }, createdAt: ago(h), ...over });
const ofTodo = (x: Todo, over: Partial<Task> = {}): Task => task('todo', `todo:${x.id}`, { todoId: x.id, text: x.text, at: x.createdAt, ...(x.from ? { chat: x.from.chat, who: x.from.who } : {}), ...over });
const keys = (list: ZamStory[]) => list.map((s) => s.key);
const stories = (input: Partial<ZamInput>) => zamStories({ tasks: [], now: NOW, ...input });

describe('v1.82: the day put together into stories', () => {
  it('several things of one chat — one story; the boss’s weighs more', () => {
    const a = [todo('1'), todo('2'), todo('3')];
    const b = todo('4', 1, { from: { chat: BOSS, name: 'Boss', msg: 'm4', t: Date.parse(ago(1)), who: 'Boss' } });
    const list = stories({ tasks: [...a, b].map((x) => ofTodo(x)), todos: [...a, b], boss: BOSS });
    expect(keys(list)).toEqual([`w:${BOSS}`, `w:${P}`]);
    expect(list[1].tasks).toHaveLength(3);
    expect(list[1].who).toBe('Damir');
  });

  it('a customer with one car here: their chat, the quote not answered, the news — one story of the job; two cars — the chat by itself', () => {
    const x = todo('1');
    const tasks = [ofTodo(x), task('answer', 'answer:o1', { orderId: 'o1', vehicleId: 'v1', customerId: 'c1', late: true }), task('reply', 'reply:1', { chat: P, customerId: 'c1', who: 'Ahmed', text: 'is it ready?' })];
    const news = [{ key: 'n1', kind: 'prices' as const, title: 'Prices', orderId: 'o1', at: ago(1) }];
    const one = stories({ tasks, news, todos: [x], jobs: [{ orderId: 'o1', customerId: 'c1', vehicleId: 'v1' }], customerOfChat: new Map([[P, 'c1']]) });
    expect(keys(one)).toEqual(['o:o1']);
    expect([one[0].lead, one[0].tasks.length, one[0].news.length, one[0].vehicleId]).toEqual(['reply', 3, 1, 'v1']);
    const two = stories({ tasks, todos: [x], jobs: [{ orderId: 'o1', customerId: 'c1', vehicleId: 'v1' }, { orderId: 'o2', customerId: 'c1', vehicleId: 'v2' }], customerOfChat: new Map([[P, 'c1']]) });
    expect(keys(two).sort()).toEqual(['o:o1', `w:${P}`]);
  });

  it('all the debts — one story with their sum; the messages to customers — one; the statements — one', () => {
    const list = stories({
      tasks: [
        task('debt', 'debt:1', { amountFils: 300_00, late: true, customerId: 'c1' }),
        task('debt', 'debt:2', { amountFils: 1200_00, late: true, customerId: 'c2' }),
        task('followUp', 'f1', { orderId: 'o8' }),
        task('service', 's1', { vehicleId: 'v9' }),
        task('statement', 'st1', { customerId: 'c3' }),
        task('statement', 'st2', { customerId: 'c4' }),
      ],
    });
    // (v1.169: the cars to ask about — a story of their own, not among the messages to customers)
    expect(keys(list)).toEqual(['debts', 'statements', 'after', 'calls']);
    expect(list[0].sumFils).toBe(1500_00);
    expect(list.slice(1).map((s) => s.tasks.length)).toEqual([2, 1, 1]);
  });

  it('its print holds while the same is said, and changes with what is said — not with the time', () => {
    const x = todo('1');
    const at = (now: string, over: Partial<Task> = {}) => zamStories({ tasks: [ofTodo(x, over)], todos: [x], now })[0].print;
    expect(at(NOW)).toBe(at('2026-12-15T15:00:00.000Z'));
    expect(at(NOW)).not.toBe(at(NOW, { text: 'Another thing' }));
    expect(at(NOW)).not.toBe(at(NOW, { late: true }));
  });

  it('what nobody has spoken of for days waits behind what is of today; the manager’s own word holds it', () => {
    const weigh = (x: Todo) => stories({ tasks: [ofTodo(x)], todos: [x] })[0].score;
    expect(weigh(todo('1', 120))).toBeLessThan(WORTH);
    expect(weigh(todo('1', 1))).toBeGreaterThanOrEqual(WORTH);
    expect(weigh(todo('1', 120, { prioBy: 'hand' }))).toBe(weigh(todo('1', 1)));
  });

  it('the AI’s word moves a thing to do a little, never a customer waiting or a reminder', () => {
    const x = todo('1');
    const said = (w: number, tasks: Task[]) => zamStories({ tasks, todos: [x], now: NOW, weight: () => w })[0].score;
    expect(said(5, [ofTodo(x)]) - said(3, [ofTodo(x)])).toBe(14);
    expect(said(1, [task('reminder', 'r1', { reminderId: 'r1' })])).toBe(said(5, [task('reminder', 'r1', { reminderId: 'r1' })]));
    expect(said(1, [task('reply', 'reply:1', { chat: P })])).toBe(said(5, [task('reply', 'reply:1', { chat: P })]));
  });
});

describe('v1.82: the few that are said', () => {
  const reminder = (i: number) => task('reminder', `r${i}`, { reminderId: `r${i}`, at: ago(i) });
  it('five at most, the heaviest; debts past their term take the last place on a busy day', () => {
    const busy = Array.from({ length: 8 }, (_, i) => reminder(i));
    const debt = task('debt', 'debt:1', { amountFils: 100_00, late: true, customerId: 'c1' });
    const deck = deckOf(stories({ tasks: [...busy, debt] }));
    expect(deck).toHaveLength(DECK_MAX);
    expect(deck.at(-1)!.key).toBe('debts');
    // not late — its turn by its weight only
    expect(keys(deckOf(stories({ tasks: [...busy, { ...debt, late: false }] })))).not.toContain('debts');
    expect(wholeList(stories({ tasks: [...busy, debt] }), [], keys(deck)).wait).toHaveLength(4);
  });
  it('v1.169, №15: the cars that left and nobody asked about are said on the busiest day too — beside the debts, after the heaviest', () => {
    const busy = Array.from({ length: 8 }, (_, i) => reminder(i));
    const left = ['a', 'b'].map((k) => task('followUp', `f${k}`, { orderId: k, vehicleId: `v${k}`, customerId: `c${k}` }));
    const debt = task('debt', 'debt:1', { amountFils: 100_00, late: true, customerId: 'c1' });
    const deck = deckOf(stories({ tasks: [...busy, ...left, debt] }));
    expect(deck).toHaveLength(DECK_MAX);
    expect(keys(deck).slice(3)).toEqual(['debts', 'after']);
    expect(deck.at(-1)!.tasks).toHaveLength(2);
    expect(wantsWords(deck.at(-1)!)).toBe(false);
    expect(keys(deckOf(stories({ tasks: left })))).toEqual(['after']);
  });

  it('v1.169: several light things weigh no less than one of them (the messages to customers were never said)', () => {
    const one = stories({ tasks: [task('service', 's1')] })[0].score;
    expect(stories({ tasks: [task('service', 's1'), task('service', 's2'), task('mulkiya', 'm1')] })[0].score).toBe(one);
    expect(keys(deckOf(stories({ tasks: [task('service', 's1'), task('service', 's2')] })))).toEqual(['calls']);
  });

  it('a quiet day: a light one is said when there is little else — nothing heavy, three at most', () => {
    const light = Array.from({ length: 5 }, (_, i) => task('outsource', `x${i}`, { orderId: `o${i}`, late: false }));
    expect(deckOf(stories({ tasks: light })).length).toBe(5);
    const faint = ['a', 'b', 'c', 'd'].map((k) => todo(k, 60, { from: undefined }));
    const deck = deckOf(stories({ tasks: faint.map((x) => ofTodo(x)), todos: faint }));
    expect(deck).toHaveLength(3);
    expect(deck.every((s) => s.score < WORTH)).toBe(true);
    expect(deckOf([])).toEqual([]);
  });

  it('told from the opening to the end: what is done leaves and nothing takes its place; an urgent one joins after the one being read; «Отменить» — back where it stood', () => {
    const tasks = [1, 2, 3, 4, 5, 6].map((i) => task('outsource', `x${i}`, { orderId: `o${i}`, at: ago(10 - i) }));
    const all = stories({ tasks });
    const open = sessionDeck(undefined, all);
    expect(keys(open.deck)).toEqual(['o:o1', 'o:o2', 'o:o3', 'o:o4', 'o:o5']);
    const without = sessionDeck(open.order, stories({ tasks: tasks.filter((x) => x.key !== 'x2') }), 'o:o3');
    expect([keys(without.deck), without.done]).toEqual([['o:o1', 'o:o3', 'o:o4', 'o:o5'], 1]);
    const back = sessionDeck(without.order, all, 'o:o3');
    expect([keys(back.deck), back.done]).toEqual([keys(open.deck), 0]);
    const urgent = sessionDeck(back.order, stories({ tasks: [...tasks, task('reply', 'reply:1', { chat: P })] }), 'o:o3');
    expect(keys(urgent.deck)).toEqual(['o:o1', 'o:o2', 'o:o3', `w:${P}`, 'o:o4', 'o:o5']);
  });
});

describe('v1.108: «Все дела» — a row a person or a car, what is told now first, the rest under it', () => {
  const D = 'c2@c.us';
  const now1 = todo('1');
  const now2 = todo('2', 2);
  const other = todo('3', 3, { from: { chat: D, name: 'Omar', msg: 'm-3', t: Date.parse(ago(3)), who: 'Omar' } });
  const ahead = todo('4', 4, { day: '2026-12-20' });
  const far = todo('5', 5, { day: '2026-12-22', from: { chat: 'c3@c.us', name: 'Lena', msg: 'm-5', t: Date.parse(ago(5)), who: 'Lena' } });
  const day = stories({ tasks: [ofTodo(now1), ofTodo(now2), ofTodo(other)], todos: [now1, now2, other] });
  const later = stories({ tasks: [ofTodo(ahead, { at: '2026-12-20T00:00:00.000Z' }), ofTodo(far, { at: '2026-12-22T00:00:00.000Z' })], todos: [ahead, far] });

  it('what is of another day stands in the same person’s row; a person with only that — last, by its day', () => {
    const list = wholeList(day, later, [`w:${P}`]);
    expect(keys(list.now)).toEqual([`w:${P}`]);
    // …beside today's, not among them: «Готово», «Потом», «Напомнить» of the row are about today's only
    expect([list.now[0].tasks.map((x) => x.todoId), list.now[0].ahead!.map((x) => x.todoId)]).toEqual([['2', '1'], ['4']]);
    expect(list.wait[0].ahead).toBeUndefined();
    expect(keys(list.wait)).toEqual([`w:${D}`, 'w:c3@c.us']);
  });
  it('every thing of the day is in it once', () => {
    const list = wholeList(day, later, keys(deckOf(day)));
    const all = [...list.now, ...list.wait].flatMap((s) => [...s.tasks, ...(s.ahead ?? [])].map((x) => x.todoId));
    expect([...all].sort()).toEqual(['1', '2', '3', '4', '5']);
  });
  it('the order of the telling is kept; one dealt with is simply not there', () => {
    expect(keys(wholeList(day, [], [`w:${D}`, 'o:gone', `w:${P}`]).now)).toEqual([`w:${D}`, `w:${P}`]);
    expect(wholeList([], later, [`w:${P}`]).now).toEqual([]);
  });
});

describe('v1.82: the AI is asked of little, and believed only with the facts’ numbers', () => {
  it('a story of one thing has the app’s own words; several things or a customer’s words — the AI', () => {
    const a = todo('1');
    const b = todo('2');
    const one = (tasks: Task[]) => wantsWords(stories({ tasks, todos: [a, b] })[0]);
    expect(one([ofTodo(a)])).toBe(false);
    expect(one([ofTodo(a), ofTodo(b)])).toBe(true);
    expect(one([task('reply', 'reply:1', { chat: P, text: 'when?' })])).toBe(true);
    expect(one([task('reply', 'reply:1', { chat: P })])).toBe(false);
    expect(one([task('debt', 'd1', { late: true }), task('debt', 'd2', { late: true })])).toBe(false);
  });
  it('a sum or a time that is not in the facts — its words are not taken', () => {
    const facts = 'WhatsApp chat with Damir\n- to do: pay 1,250 AED (due 15/12 17:00)';
    expect(zamWordsOf({ head: 'damir ждёт 1 250 AED.', say: 'Заплатите до 17:00, 2 дела.', weight: 5 }, facts)).toEqual({ head: 'Damir ждёт 1 250 AED', say: 'Заплатите до 17:00, 2 дела.', weight: 5 });
    expect(zamWordsOf({ head: 'Damir ждёт 1 350 AED', say: 'Заплатите сегодня.' }, facts)).toBeUndefined();
    expect(zamWordsOf({ head: 'Damir', say: 'Заплатите до 18:30.' }, facts)).toBeUndefined();
    expect(zamWordsOf({ head: '', say: 'x' }, facts)).toBeUndefined();
    expect(zamWordsOf(undefined, facts)).toBeUndefined();
    expect(zamWordsOf({ head: 'Damir', say: 'Ok then', weight: 9 }, facts)?.weight).toBeUndefined();
    expect(numbersIn('1 250.00 · 17:05 · 3,200')).toEqual(['1250', '17', '5', '3200']);
  });
  it('the old ones: the AI’s own finds nobody has spoken of for three days — not the manager’s, not those with a day ahead', () => {
    const list = [todo('old', 80), todo('new', 5), todo('again', 200, { more: [{ chat: P, msg: 'm9', t: Date.parse(ago(4)), who: 'Damir' } as never] }), todo('hand', 200, { kind: 'hand' }), todo('mine', 200, { prioBy: 'hand' }), todo('ahead', 200, { day: '2026-12-18' }), todo('was', 200, { day: '2026-12-01' }), todo('done', 200, { doneAt: ago(1) })];
    expect(oldTodos(list, NOW).map((x) => x.id)).toEqual(['old', 'was']);
  });
});
