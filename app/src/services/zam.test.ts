import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { addDays, dubaiDate, nowIso, runAt, shiftDay } from '../domain/dates';
import { WORTH } from '../domain/zam';
import { tFor } from '../i18n';
import { setAiTransport } from './ai';
import { loadDay } from './day';
import { addItem, sendVersion } from './estimate';
import { seeNews, seeNewsOf, setNewsTransport, tellNews, tidyNews, unseeNews, unseenNews } from './news';
import { makePlan } from './notify';
import { checkIn } from './orders';
import { addReminder } from './reminders';
import { ensureSeed } from './seed';
import { quoteReminderOf } from '../features/job/jobDocs';
import { askWords, digestOf, factsOf, markTold, ownWords, peopleOf, refreshZam, resetZam, untold, upNext, wordsOf, zamNow } from './zam';

/*
 * v1.82 — «Зам» with the garage's data: the news kept until looked at (a customer's words never), the stories' own words, the AI
 * asked once for what has several things in it — facts only, its numbers checked —, what was said not said again the same day, and
 * the morning's word on the phone. Every name, number and message is made up.
 */

const P = '971501112233@c.us';
const kept = new Map<string, string>();
let asked: { lang: string; when: string; stories: string[] }[];
let answer: (facts: string, i: number) => unknown;

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  kept.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
  setNewsTransport(async () => undefined);
  resetZam();
  asked = [];
  answer = (_, i) => ({ key: `s${i + 1}`, head: 'Дамир ждёт фото', say: 'Отправьте фото бампера и спросите цену.', weight: 4 });
  setAiTransport(async (path, body) => {
    if (path !== 'zam') throw new Error(`no ai: ${path}`);
    const q = body as (typeof asked)[number];
    asked.push(q);
    return { stories: q.stories.map(answer) };
  });
});
afterEach(() => {
  setAiTransport(undefined);
  setNewsTransport(undefined);
  vi.unstubAllGlobals();
});

const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const todos = (texts: string[], over: object = {}) =>
  db.todos.bulkAdd(texts.map((text, i) => ({ id: `t${i}`, text, kind: 'ask' as const, from: { chat: P, name: 'Damir', msg: `m${i}`, t: Date.now() - 600_000, who: 'Damir' }, createdAt: at(-10), seenAt: at(-5), ...over })));
const job = async (number = '67445') => checkIn({ plate: { emirate: 'DXB', code: 'R', number }, make: 'Renault', model: 'Kwid', name: 'Made Up', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });

describe('v1.82: the news kept until looked at', () => {
  it('kept once, by its job; the customer’s words are not; its job opened — known; taken back — new again', async () => {
    const o = await job();
    expect(await tellNews('answer', { key: 'answer:1', title: '✅ Made Up согласен', body: '“yes go ahead” · 1 250 AED', kept: '1 250 AED', url: `#/orders/${o.id}` })).toBe(true);
    expect(await tellNews('answer', { key: 'answer:1', title: 'again' })).toBe(false);
    const [n] = await unseenNews();
    expect([n.id, n.kind, n.body, n.orderId]).toEqual(['answer:1', 'answer', '1 250 AED', o.id]);
    expect(JSON.stringify(await db.news.toArray())).not.toContain('go ahead');
    await seeNewsOf(o.id);
    expect(await unseenNews()).toEqual([]);
    expect(await seeNews(['answer:1'])).toEqual([]);
    await unseeNews(['answer:1']);
    expect(await unseenNews()).toHaveLength(1);
  });
  it('not looked at for three days — let go', async () => {
    await db.news.bulkAdd([{ id: 'old', kind: 'prices', title: 'x', at: addDays(nowIso(), -4) }, { id: 'new', kind: 'prices', title: 'y', at: nowIso() }]);
    expect((await unseenNews()).map((n) => n.id)).toEqual(['new']);
    await tidyNews();
    expect(await db.news.count()).toBe(1);
  });
  it('the news and the job’s things — one story; seen — it leaves', async () => {
    const o = await job();
    await tellNews('prices', { key: 'prices:1', title: '💰 Цены от Made Up Parts', body: '3 строки', url: `#/orders/${o.id}` });
    await refreshZam();
    const s = zamNow().stories.find((x) => x.key === `o:${o.id}`)!;
    expect([s.lead, s.news.length]).toEqual(['prices', 1]);
    expect(ownWords(s, zamNow().day!, tFor('ru'), 'ru').head).toBe('Цены от Made Up Parts');
    await seeNewsOf(o.id);
    await refreshZam();
    expect(zamNow().stories.some((x) => x.news.length)).toBe(false);
  });
});

describe('v1.82: its words', () => {
  it('the AI is asked once, of the stories of several things only — facts, no chat’s id, no number of a phone; its words are kept', async () => {
    await todos(['Отправить фото бампера', 'Спросить цену фары']);
    await addReminder({ text: 'Оплатить аренду', at: at(-5) });
    await refreshZam();
    expect(zamNow().deck.map((s) => s.lead)).toEqual(['reminder', 'todo']);
    await askWords();
    await askWords();
    expect(asked).toHaveLength(1);
    expect(asked[0].stories).toHaveLength(1);
    expect(asked[0].stories[0]).toContain('WhatsApp chat with Damir');
    expect(asked[0].stories[0]).toContain('to do: Отправить фото бампера');
    expect(JSON.stringify(asked)).not.toMatch(/@c\.us|971501112233/);
    const [r, s] = zamNow().deck;
    expect(wordsOf(s, zamNow().day!, 'ru')).toEqual({ head: 'Дамир ждёт фото', say: 'Отправьте фото бампера и спросите цену.', ai: true });
    expect(wordsOf(r, zamNow().day!, 'ru')).toEqual({ head: 'Оплатить аренду', say: 'Вы просили напомнить.' });
    // the app opened again: nothing asked anew
    resetZam();
    await refreshZam();
    await askWords();
    expect(asked).toHaveLength(1);
    // something new said in the chat — its words made again
    await db.todos.add({ id: 't9', text: 'Скинуть адрес', kind: 'ask', from: { chat: P, name: 'Damir', msg: 'm9', t: Date.now(), who: 'Damir' }, createdAt: nowIso() });
    await refreshZam();
    await askWords();
    expect(asked).toHaveLength(2);
  });
  it('a number it made up, or no answer — the app’s own words, and it is not asked again at once', async () => {
    await todos(['Отправить фото бампера', 'Спросить цену фары']);
    answer = (_, i) => ({ key: `s${i + 1}`, head: 'Дамир ждёт 950 AED', say: 'Заплатите сегодня.' });
    await refreshZam();
    await askWords();
    await askWords();
    expect(asked).toHaveLength(1);
    const w = wordsOf(zamNow().deck[0], zamNow().day!, 'ru');
    expect([w.ai, w.head]).toEqual([undefined, 'Отправить фото бампера']);
    expect(w.say).toContain('Damir');
  });
  it('the facts of a job: the car, whose, where it stands, its times — and the words of every kind of thing in both languages', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS', qty: 1, unitPriceFils: 10000 });
    await sendVersion(o.id, { via: 'whatsapp' });
    await db.orders.update(o.id, { promisedReadyAt: at(-30) });
    await refreshZam();
    const day = zamNow().day!;
    const s = zamNow().stories.find((x) => x.orderId === o.id)!;
    const facts = factsOf(s, day);
    expect(facts.split('\n')[0]).toBe('Renault Kwid of Made Up (customer); the car is here, the quote was sent and waits for the customer');
    expect(facts).toMatch(/promised to the customer for \d\d\/\d\d \d\d:\d\d — the time has passed/);
    for (const lang of ['ru', 'en'] as const) {
      const w = ownWords(s, day, tFor(lang), lang);
      expect(`${w.head} ${w.say}`).not.toMatch(/zam\.|undefined|\{\{/);
    }
  });
  it('v1.154.1: silent on a quote, and the job has something new since — a new quote is due, not a reminder of the old sum', async () => {
    const o = await job();
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS', qty: 1, unitPriceFils: 10000 });
    await runAt(at(-72 * 60), () => sendVersion(o.id, { via: 'whatsapp' }));
    const said = async () => {
      await refreshZam();
      const day = zamNow().day!;
      const s = zamNow().stories.find((x) => x.orderId === o.id)!;
      return { words: ownWords(s, day, tFor('en'), 'en').say, facts: factsOf(s, day), ask: quoteReminderOf(day.byOrder.get(o.id)!) };
    };
    const before = await said();
    expect(before.words).toMatch(/Remind the customer/);
    expect(before.facts).not.toMatch(/new quote/);
    expect(before.ask?.text).toMatch(/105\.00/);
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE DISCS', qty: 1, unitPriceFils: 20000 });
    const after = await said();
    expect(after.words).toMatch(/Send a new quote/);
    expect(after.words).not.toMatch(/Remind/);
    expect(after.facts).toMatch(/a new quote is to be sent/);
    expect(after.ask).toBeUndefined();
  });
});

describe('v1.82: what is said by itself', () => {
  it('said once a day: looked at — not told again, the number in the corner goes; a thing changed — new again', async () => {
    await todos(['Отправить фото бампера']);
    await refreshZam();
    expect([zamNow().fresh, untold().length]).toEqual([1, 1]);
    markTold(zamNow().deck);
    expect([zamNow().fresh, untold().length]).toEqual([0, 0]);
    await refreshZam();
    expect(zamNow().fresh).toBe(0);
    await db.todos.update('t0', { prio: 'high' });
    await refreshZam();
    expect(zamNow().fresh).toBe(1);
  });
  it('the morning’s word on the phone: the few that matter, in the plan for the days ahead; a quiet day — none', async () => {
    expect(digestOf(await loadDay(), await peopleOf(await loadDay()), nowIso(), 'ru')).toBeUndefined();
    await todos(['Отправить фото бампера', 'Спросить цену фары'], { prio: 'high' });
    await addReminder({ text: 'Оплатить аренду', at: at(-5) });
    const day = await loadDay();
    const said = digestOf(day, await peopleOf(day), nowIso(), 'ru')!;
    expect(said).toEqual({ body: '• Оплатить аренду\n• Отправить фото бампера', n: 2 });
    const plan = await makePlan(undefined, 'ru');
    const tomorrow = `${shiftDay(dubaiDate(nowIso()), 1)} ${plan.digest!.at}`;
    expect(plan.digest!.says![tomorrow]).toEqual(said);
  });
  it('the next thing with a time ahead that is not among them', async () => {
    const o = await job();
    await db.orders.update(o.id, { promisedReadyAt: at(60 * 20) });
    await addReminder({ text: 'Later', at: at(60 * 30) });
    await refreshZam();
    const { day, deck } = zamNow();
    const next = upNext(day!, deck.filter((s) => s.score < WORTH), tFor('en'), 'en')!;
    expect(next.what).toContain('Renault Kwid');
  });
});
