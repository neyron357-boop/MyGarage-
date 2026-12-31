import { describe, expect, it } from 'vitest';
import { catByStats, catBySum, catFaces, catInline, catPicture, catStats, expenseCatName, guessCat, MAX_AI_CATS, sumStats, takeCats, tellingWords } from './expenseCats';
import type { ExpenseCategory } from './types';

/* v1.107 — the owner 22/12: «дай ИИ автоматически создавать категории расходов исходя из статистики и описания». */
const cat = (id: string, nameEn: string, patch: Partial<ExpenseCategory> = {}): ExpenseCategory => ({ id, code: id, nameEn, nameRu: nameEn, monthlyLimitFils: 0, active: true, ...patch });
const cats = [cat('parts', 'Parts', { nameRu: 'Запчасти' }), cat('serv', 'Service for customer'), cat('staff', 'For staff'), cat('salaries', 'Salaries'), cat('debts', 'Debts'), cat('other', 'Other', { nameRu: 'Прочее' }), cat('ads', 'Marketing', { active: false, nameRu: 'Реклама' })];
const e = (note: string, categoryId: string, vendor?: string) => ({ note, categoryId, vendor });
const past = [
  e('recovery', 'serv'), e('Recovery Sharjah', 'serv'), e('petrol', 'serv'), e('Petrol for customer car', 'serv'),
  e('brake pads Hiace', 'parts'), e('oil filter Hiace', 'parts'), e('radiator Hiace', 'parts'),
  e('dinner', 'staff'), e('Dinner mechanics', 'staff'), e('Ahmed salary', 'salaries'), e('Ahmed', 'salaries'), e('tea', 'other'), e('tea', 'other'),
  e('', 'parts', 'Noor Parts'), e('', 'parts', 'NOOR PARTS'),
];

describe('a category by what the garage’s expenses always had', () => {
  const s = catStats(past, cats);
  const by = (note: string, vendor?: string) => catByStats(s, { note, vendor });
  it('the same words — the same category; a word that always goes there', () => {
    expect(by('Recovery')).toBe('serv');
    expect(by('PETROL customer')).toBe('serv');
    expect(by('dinner')).toBe('staff');
    expect(by('dinners')).toBe('staff');
    expect(by('', 'Noor parts')).toBe('parts');
  });
  it('not sure — none: words it has not seen, more unknown than known, those that went two ways', () => {
    expect(by('visa renewal')).toBeUndefined();
    expect(by('recovery visa renewal office')).toBeUndefined();
    expect(by('petrol dinner')).toBeUndefined();
    expect(by('')).toBeUndefined();
  });
  it('a car’s name says nothing of what was bought; «Прочее», a salary, a debt are never picked', () => {
    expect(tellingWords({ note: 'Petrol for Toyota Hiace 12345' })).toEqual(['petrol']);
    expect(by('Hiace')).toBeUndefined();
    expect(by('Ahmed')).toBeUndefined();
    expect(by('tea')).toBeUndefined();
  });
  it('an expense cancelled teaches nothing', () => {
    expect(catByStats(catStats([{ ...e('paint', 'serv'), voidedAt: 'x' }], cats), { note: 'paint' })).toBeUndefined();
  });
});

/* v1.147 — the owner 31/12: «Номер 13 вариант 2» — «угадывает по одной сумме, без слов. 60.00 обычно уходит на топливо, строка так и говорит». */
describe('a category by the sum alone', () => {
  const p = (aed: number, day: number, categoryId: string, patch: Record<string, unknown> = {}) => ({ amountFils: aed * 100, date: `2026-12-${String(day).padStart(2, '0')}`, categoryId, note: '', ...patch });
  const of = (list: ReturnType<typeof p>[], aed: number) => catBySum(sumStats(list, cats, '2026-07-01'), aed * 100);
  it('the very same sum on three days and more, all for one thing', () => {
    expect(of([p(60, 1, 'serv'), p(60, 4, 'serv'), p(60, 9, 'serv')], 60)).toBe('serv');
  });
  it('little seen, or on one day — nothing', () => {
    expect(of([p(60, 1, 'serv'), p(60, 4, 'serv')], 60)).toBeUndefined();
    expect(of([p(60, 1, 'serv'), p(60, 1, 'serv'), p(60, 1, 'serv')], 60)).toBeUndefined();
    expect(of([p(60, 1, 'serv'), p(60, 4, 'serv'), p(60, 9, 'serv')], 61)).toBeUndefined();
    expect(catBySum(undefined, 6000)).toBeUndefined();
    expect(of([], 0)).toBeUndefined();
  });
  it('went two ways — nothing, whatever the other one was: an advance, «Прочее», one switched off', () => {
    const three = [p(60, 1, 'serv'), p(60, 4, 'serv'), p(60, 9, 'serv')];
    for (const id of ['parts', 'salaries', 'other', 'ads']) expect(of([...three, p(60, 12, id)], 60)).toBeUndefined();
    for (const id of ['salaries', 'debts', 'other', 'ads']) expect(of([p(60, 1, id), p(60, 4, id), p(60, 9, id)], 60)).toBeUndefined();
    // (one slip among many does not take it away)
    expect(of([...Array.from({ length: 9 }, (_, i) => p(60, i + 1, 'serv')), p(60, 20, 'parts')], 60)).toBe('serv');
  });
  it('cancelled, a part of a purchase, waiting for the AI, long ago — tell nothing', () => {
    const three = (patch: Record<string, unknown>) => [p(60, 1, 'serv'), p(60, 4, 'serv'), p(60, 9, 'serv', patch)];
    expect(of(three({ voidedAt: 'x' }), 60)).toBeUndefined();
    expect(of(three({ splitId: 's' }), 60)).toBeUndefined();
    expect(of(three({ catAi: 'wait' }), 60)).toBeUndefined();
    expect(of(three({ date: '2026-01-09' }), 60)).toBeUndefined();
  });
  it('what is said is stronger than the sum — and why it is offered', () => {
    const words = catStats(past, cats);
    const sums = sumStats([p(60, 1, 'serv'), p(60, 4, 'serv'), p(60, 9, 'serv')], cats, '2026-07-01');
    const by = (note: string, vendor = '', aed = 60) => guessCat(words, sums, { note, vendor }, aed * 100);
    expect(by('')).toEqual({ id: 'serv', by: 'sum' });
    expect(by('dinner')).toEqual({ id: 'staff', by: 'note' });
    expect(by('', 'Noor Parts')).toEqual({ id: 'parts', by: 'vendor' });
    // (new words: the AI's to sort, not the sum's)
    expect(by('visa renewal')).toBeUndefined();
    expect(by('', 'New Shop')).toBeUndefined();
    expect(by('', '', 75)).toBeUndefined();
  });
});

it('v1.147: a category drawn — the app’s by the code, the garage’s by the name; its name inside a sentence', () => {
  const pic = (nameRu: string, nameEn = '', code = 'c_1') => catPicture({ code, nameRu, nameEn });
  expect(pic('Запчасти', 'Parts', 'parts')).toBe('parts');
  expect(pic('Топливо', 'Fuel')).toBe('fuel');
  expect(pic('Доставка и эвакуатор', 'Delivery and recovery')).toBe('road');
  expect(pic('Вода и кофе', 'Water and coffee')).toBe('drink');
  expect(pic('Документы и печать')).toBe('paper');
  expect(pic('', 'Work clothes')).toBe('clothes');
  expect(pic('Для завода', 'For staff')).toBe('none');
  expect(catInline('Топливо')).toBe('топливо');
  expect(catInline('VIN docs')).toBe('VIN docs');
});

describe('the AI’s word, checked', () => {
  const faces = catFaces(cats, past);
  it('it sees the categories that are offered, with what the garage puts there', () => {
    expect(faces.map((f) => f.id)).toEqual(['parts', 'serv', 'staff']);
    expect(faces[1].examples).toEqual(['recovery', 'Recovery Sharjah', 'petrol', 'Petrol for customer car']);
  });
  it('one there is — when sure; a new one — its own id, once for all its expenses', () => {
    const got = takeCats([{ i: 1, cat: 2, sure: 0.9 }, { i: 2, cat: 2, sure: 0.5 }, { i: 3, cat: 0, newEn: 'visas and permits', newRu: 'Визы и разрешения', sure: 0.9 }, { i: 4, cat: 0, newEn: 'Visas and permits', newRu: 'Визы и разрешения', sure: 0.8 }, { i: 9, cat: 1, sure: 1 }], 4, faces, cats);
    expect(got.get(1)).toEqual({ id: 'serv' });
    expect(got.has(2)).toBe(false);
    expect(got.get(3)).toEqual({ make: { id: 'cat:ai:permit-visa', code: 'ai_permit-visa', nameEn: 'Visas and permits', nameRu: 'Визы и разрешения' } });
    expect(got.get(4)).toBe(got.get(3));
    expect(got.has(9)).toBe(false);
  });
  it('a name there is in other words — that one; one switched off, «Прочее», salaries — nothing; not sure, too long, no words — nothing', () => {
    const one = (w: { newEn?: string; newRu?: string; sure?: number }) => takeCats([{ i: 1, cat: 0, sure: 0.95, ...w }], 1, faces, cats).get(1);
    expect(one({ newEn: 'Staff', newRu: 'Персонал' })).toEqual({ id: 'staff' });
    expect(one({ newEn: 'Marketing', newRu: 'Реклама' })).toBeUndefined();
    expect(one({ newEn: 'Other', newRu: 'Прочее' })).toBeUndefined();
    expect(one({ newEn: 'Salaries', newRu: 'Зарплаты' })).toBeUndefined();
    expect(one({ newEn: 'Fuel', newRu: 'Топливо', sure: 0.7 })).toBeUndefined();
    expect(one({ newEn: 'A very long name of a category for one thing', newRu: 'x' })).toBeUndefined();
    expect(one({ newEn: '', newRu: 'Топливо' })).toBeUndefined();
    expect(one({ newEn: 'Fuel', newRu: '' })).toMatchObject({ make: { nameEn: 'Fuel', nameRu: 'Fuel' } });
  });
  it('no more than so many of its own', () => {
    const many = [...cats, ...Array.from({ length: MAX_AI_CATS }, (_, k) => cat(`cat:ai:${k}`, `Kind ${'abcdefghijkl'[k]}xx`, { ai: true }))];
    expect(takeCats([{ i: 1, cat: 0, newEn: 'Fuel', newRu: 'Топливо', sure: 1 }], 1, faces, many).size).toBe(0);
  });
});

it('v1.140: a category’s name — in the language asked, else the one it has', () => {
  expect(expenseCatName({ nameRu: 'Запчасти', nameEn: 'Parts' }, 'ru')).toBe('Запчасти');
  expect(expenseCatName({ nameRu: 'Запчасти', nameEn: 'Parts' }, 'en')).toBe('Parts');
  expect(expenseCatName({ nameRu: '', nameEn: 'Parking' }, 'ru')).toBe('Parking');
  expect(expenseCatName({ nameRu: 'Парковка', nameEn: '' }, 'en')).toBe('Парковка');
});

it('v1.140: no screen or paper picks a category’s name by itself — a name in one language only would be empty', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? files(`${dir}/${d.name}`) : /\.tsx?$/.test(d.name) && !/\.test\./.test(d.name) ? [`${dir}/${d.name}`] : []));
  const bad = files('src').filter((f) => /=== 'ru' \? \w+\??\.nameRu : \w+\??\.nameEn(?!\) \|\| )/.test(readFileSync(f, 'utf8')));
  expect(bad).toEqual([]);
});
