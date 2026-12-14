import { afterEach, describe, expect, it } from 'vitest';
import { setAiTransport } from './ai';
import { todoBrief } from './todoBrief';
import { dubaiAt } from '../domain/dates';
import { briefItems, briefPicks, briefWhen, localBrief } from '../domain/todoBrief';
import type { Todo } from '../domain/types';

/*
 * v1.78.1 (the owner: «где озвучка — должно работать на основе ИИ, ИИ должен озвучить не полностью, а короткую версию, только
 * важные, без дублей»): what the briefing is made of — the late, the important, today's; «Не срочно», done and a later day out (an
 * important one of a later day in); the same thing written twice — one line with both ids; what the garage's AI is sent (no ids, no
 * chats); the AI's keys back to the to-dos; without the AI — the short one. Every name and message is made up.
 */

// 2026-12-10 is a Thursday; Dubai is UTC+4.
const D = '2026-12-10';
const at = (h: number, m = 0, day = D) => dubaiAt(day, h, m);
const NOW = at(12);
const todo = (id: string, over: Partial<Todo> = {}): Todo => ({ id, text: `Дело ${id}`, kind: 'ask', createdAt: at(9), ...over });
const from = (chat: string, who = 'Omar') => ({ chat, name: who, msg: `m-${chat}`, t: Date.parse(at(9)), who });

afterEach(() => setAiTransport(undefined));

describe('what the briefing is made of', () => {
  it('the late, the important, today’s; not «Не срочно», not done, not taken off, not a later day unless important', () => {
    const list = [
      todo('late', { text: 'Отправить Ахмеду инвойс за Camry', day: '2026-12-09' }),
      todo('top', { text: 'Забрать масло у Рашида', prio: 'high' }),
      todo('today', { text: 'Позвонить Самиру', at: at(15) }),
      todo('low', { text: 'Купить воду в офис', prio: 'low' }),
      todo('done', { text: 'Помыть Patrol', doneAt: at(10) }),
      todo('gone', { text: 'Заказать фильтр', goneAt: at(10) }),
      todo('later', { text: 'Поздравить Лейлу', day: '2026-12-12' }),
      todo('laterHigh', { text: 'Продлить страховку мастерской', day: '2026-12-12', prio: 'high' }),
    ];
    expect(briefPicks(list, NOW).map((p) => p.todo.id)).toEqual(['late', 'top', 'today', 'laterHigh']);
  });

  it('the same thing written in two chats — one line, both lit; another thing — its own', () => {
    const list = [
      todo('a', { text: 'Отправить Ахмеду инвойс за Camry', from: from('1@c.us', 'Ahmed') }),
      todo('b', { text: 'Скинуть инвойс Ахмеду за Camry', from: from('2@c.us', 'Boss') }),
      todo('c', { text: 'Позвонить маме' }),
    ];
    const picks = briefPicks(list, NOW);
    expect(picks.map((p) => p.ids)).toEqual([['a', 'b'], ['c']]);
    expect(briefItems(picks, NOW)[0].times).toBe(2);
  });

  it('the lines for the AI: words, flags, when, who — no ids, no chats', () => {
    const picks = briefPicks([todo('late', { text: 'Отправить инвойс', at: at(10, 0, '2026-12-09'), prio: 'high', from: from('1@c.us', 'Ahmed') }), todo('t', { text: 'Позвонить Самиру', at: at(15) })], NOW);
    const items = briefItems(picks, NOW);
    expect(items[0]).toEqual({ text: 'Отправить инвойс', late: true, prio: 'high', when: 'was due yesterday 10:00', from: 'Ahmed', times: 1 });
    expect(items[1]).toMatchObject({ late: false, prio: undefined, when: 'today 15:00', from: '' });
    expect(JSON.stringify(items)).not.toMatch(/@c\.us|"id"/);
    expect(briefWhen({ day: '2026-12-11' }, NOW)).toBe('tomorrow');
    expect(briefWhen({ day: '2026-12-19' }, NOW)).toBe('19/12');
    expect(briefWhen({}, NOW)).toBe('');
  });

  it('without the AI — the late and the important first, then a time; five at most, the rest counted', () => {
    const list = [
      todo('n1', { text: 'Дело один' }),
      todo('n2', { text: 'Дело два' }),
      todo('time', { text: 'Позвонить Самиру', at: at(15) }),
      todo('hi', { text: 'Забрать масло у Рашида', prio: 'high' }),
      todo('late', { text: 'Отправить инвойс', day: '2026-12-09' }),
      todo('n3', { text: 'Дело три' }),
      todo('n4', { text: 'Дело четыре' }),
    ];
    const { said, left } = localBrief(briefPicks(list, NOW), NOW);
    expect(said.map((p) => p.todo.id).slice(0, 3)).toEqual(['late', 'hi', 'time']);
    expect([said.length, left]).toEqual([5, 2]);
  });
});

describe('the garage’s AI says it', () => {
  it('its keys back to the to-dos (a thing written twice — both); its voice — a WAV to play', async () => {
    const asked: unknown[] = [];
    setAiTransport(async (path, body) => {
      asked.push({ path, body });
      return { speech: 'Главное — два дела.', said: ['t2', 't1', 't9'], left: 1, audio: { type: 'audio/wav', data: btoa('RIFF0000WAVE') } };
    });
    const picks = briefPicks([todo('a', { text: 'Отправить Ахмеду инвойс за Camry', from: from('1@c.us') }), todo('b', { text: 'Скинуть инвойс Ахмеду за Camry', from: from('2@c.us') }), todo('c', { text: 'Позвонить маме' })], NOW);
    const b = await todoBrief(picks, NOW, 'ru');
    expect(b.speech).toBe('Главное — два дела.');
    expect(b.ids).toEqual(['c', 'a', 'b']);
    expect(b.left).toBe(1);
    expect(b.audio?.type).toBe('audio/wav');
    expect(b.audio?.size).toBe(12);
    expect(asked[0]).toMatchObject({ path: 'todo-voice', body: { lang: 'ru', voice: true } });
  });

  it('no voice — the words alone; no words — an error (the screen says the short one)', async () => {
    setAiTransport(async () => ({ speech: 'Срочного ничего нет.', said: [], left: 0 }));
    const b = await todoBrief(briefPicks([todo('a')], NOW), NOW, 'ru');
    expect([b.speech, b.audio]).toEqual(['Срочного ничего нет.', undefined]);
    setAiTransport(async () => ({ speech: ' ', said: ['t1'] }));
    await expect(todoBrief(briefPicks([todo('a')], NOW), NOW, 'ru')).rejects.toThrow();
  });
});
