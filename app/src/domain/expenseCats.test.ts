import { describe, expect, it } from 'vitest';
import { catByStats, catFaces, catStats, expenseCatName, MAX_AI_CATS, takeCats, tellingWords } from './expenseCats';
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
