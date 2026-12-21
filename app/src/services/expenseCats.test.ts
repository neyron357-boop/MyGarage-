import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db } from '../db/db';
import { dubaiDate } from '../domain/dates';
import { onAiNotice, setAiTransport, type AiNotice } from './ai';
import { setClaimTransport } from './claim';
import { otherCategoryId, sortExpenses } from './expenseCats';
import { updateExpense } from './ledger';
import { addExpense } from './money';
import { ensureSeed } from './seed';

/* v1.107 — an expense with no category sorted by the garage's AI (services/expenseCats.ts). */
let said: AiNotice[] = [];
let off = () => undefined as void;
let asked: { cats: { en: string; examples: string[] }[]; expenses: { what: string }[] }[] = [];
let released: string[] = [];
type Ask = (typeof asked)[number];
let answer: unknown | ((q: Ask) => unknown) = {};
beforeEach(async () => {
  await db.delete();
  await db.open();
  await ensureSeed('ru');
  said = [];
  asked = [];
  released = [];
  answer = {};
  off = onAiNotice((n) => void said.push(n));
  setAiTransport((path, body) => {
    expect(path).toBe('expense-cats');
    asked.push(body as (typeof asked)[number]);
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(typeof answer === 'function' ? answer(body) : answer);
  });
  setClaimTransport(async () => true, (key) => void released.push(key));
});
afterEach(() => {
  off();
  setAiTransport(undefined);
  setClaimTransport(undefined);
});
// (over «Прочее»'s month limit when it waits — it is not asked about)
const spend = async (note: string, categoryId: string, catAi?: 'wait' | 'off') => addExpense({ date: dubaiDate(), categoryId, amountFils: catAi === 'wait' ? 90_000 : 1_000, overLimitComment: catAi === 'off' ? 'x' : undefined, vatFils: 0, method: 'card', note, catAi });
const code = async (id: string) => (await db.expenseCategories.get((await db.expenses.get(id))!.categoryId))?.code;

describe('expenses with no category', () => {
  it('saved in «Прочее» (its limit not asked about), sorted: into one there is, into a new one; «Отменить» — all back, the new one gone', async () => {
    const other = (await otherCategoryId())!;
    const parts = (await db.expenseCategories.where('code').equals('parts').first())!;
    await spend('brake pads', parts.id);
    const a = await spend('oil filter', other, 'wait');
    const b = await spend('visa renewal', other, 'wait');
    const c = await spend('tea', other, 'off');
    answer = (q: Ask) => ({
      lines: q.expenses.map((e, k) => (e.what === 'visa renewal' ? { i: k + 1, cat: 0, newEn: 'Visas', newRu: 'Визы', sure: 0.9 } : { i: k + 1, cat: q.cats.findIndex((c) => c.en === 'Parts') + 1, newEn: '', newRu: '', sure: 0.9 })),
    });
    expect(await sortExpenses()).toBe(2);
    expect(asked).toHaveLength(1);
    expect(asked[0].cats.find((x) => x.en === 'Parts')?.examples).toEqual(['brake pads']);
    expect(asked[0].cats.some((x) => /Salaries|Debts|Incidents|Other/.test(x.en))).toBe(false);
    expect(await code(a.id)).toBe('parts');
    expect(await code(b.id)).toBe('ai_visa');
    expect(await code(c.id)).toBe('other');
    expect(await db.expenseCategories.get('cat:ai:visa')).toMatchObject({ nameRu: 'Визы', nameEn: 'Visas', active: true, ai: true });
    const n = said[0];
    if (n?.kind !== 'expenseCats') throw new Error('no card');
    expect(n.made).toEqual([{ ru: 'Визы', en: 'Visas' }]);
    expect(n.moves).toHaveLength(2);
    // not asked again
    expect(await sortExpenses()).toBe(0);
    expect(asked).toHaveLength(1);
    // one moved by hand meanwhile stays there
    await updateExpense(a.id, { categoryId: (await db.expenseCategories.where('code').equals('tools').first())!.id });
    await n.undo();
    expect(await code(b.id)).toBe('other');
    expect((await db.expenses.get(b.id))?.catAi).toBe('off');
    expect(await code(a.id)).toBe('tools');
    expect(await db.expenseCategories.get('cat:ai:visa')).toBeUndefined();
  });

  it('the AI silent — it stays in «Прочее», waiting, the work let go; it knows no better — «Прочее», not asked again', async () => {
    const other = (await otherCategoryId())!;
    const a = await spend('something', other, 'wait');
    answer = new Error('away');
    expect(await sortExpenses()).toBe(0);
    expect(released).toEqual([`expcat:${a.id}`]);
    expect((await db.expenses.get(a.id))?.catAi).toBe('wait');
    answer = { lines: [{ i: 1, cat: 0, newEn: '', newRu: '', sure: 0 }] };
    expect(await sortExpenses()).toBe(0);
    expect((await db.expenses.get(a.id))?.catAi).toBe('off');
    expect(await sortExpenses()).toBe(0);
    expect(asked).toHaveLength(2);
    expect(said).toHaveLength(0);
  });
});
