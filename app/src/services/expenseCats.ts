import { db } from '../db/db';
import { muteLocalWrites } from '../db/syncHooks';
import { dubaiDate, nowIso, shiftDay } from '../domain/dates';
import { catFaces, catStats, OTHER_CODE, saysSomething, SUM_BACK_DAYS, sumStats, takeCats, type CatStats, type CatWord, expenseCatName, type SumStats } from '../domain/expenseCats';
import type { Expense, ExpenseCategory } from '../domain/types';
import { aiOn, askAi, notifyAi } from './ai';
import { claimWork, LEASE_MS, releaseClaim } from './claim';
import { oneAtATime } from './serial';

/*
 * The expenses' categories by themselves (v1.107, the owner: «дай ИИ автоматически создавать категории расходов исходя из статистики и
 * описания»; the rules — domain/expenseCats.ts). An expense saved with no category picked stands in «Прочее» and waits
 * (`Expense.catAi` 'wait'); so do the ones put in «Прочее» before that, this month's and the last's. The garage's AI gets them with
 * the categories there are and what the garage usually puts in each, and sorts them — making a category when none fits. What it did is
 * a card with «Отменить» (back to «Прочее», the category it made gone when nothing else is in it). One device does it
 * (`claimWork`), three tries; no AI — they stay in «Прочее».
 */

const TRIES = 3;
const PER_ASK = 20;

/** What the garage's expenses say of its categories, by their words and by their sums — for the expense sheet (a category offered as it is typed). */
export async function loadCatStats(): Promise<{ words: CatStats; sums: SumStats }> {
  const [expenses, cats] = await Promise.all([db.expenses.toArray(), db.expenseCategories.toArray()]);
  return { words: catStats(expenses, cats), sums: sumStats(expenses, cats, shiftDay(dubaiDate(), -SUM_BACK_DAYS)) };
}

const otherOf = (cats: ExpenseCategory[]) => cats.find((c) => c.code === OTHER_CODE);
/** «Прочее»'s id: where an expense the AI is to sort is saved. */
export async function otherCategoryId(): Promise<string | undefined> {
  return otherOf(await db.expenseCategories.toArray())?.id;
}

/** Still in «Прочее» and nobody's word on it yet: waiting for the AI, or from before v1.107 — of this month and the last. */
async function toSort(cats: ExpenseCategory[]): Promise<Expense[]> {
  const other = otherOf(cats);
  if (!other) return [];
  const today = dubaiDate();
  const [y, m] = today.split('-').map(Number);
  const from = `${m === 1 ? y - 1 : y}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}-01`;
  const list = await db.expenses.where('categoryId').equals(other.id).toArray();
  return list.filter((e) => !e.voidedAt && (e.catAi === 'wait' || (!e.catAi && e.date >= from)) && saysSomething(e)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** The waiting expenses sorted. How many got a category. */
export function sortExpenses(): Promise<number> {
  return oneAtATime('expense-cats', async () => {
    if (!aiOn()) return 0;
    const cats = await db.expenseCategories.toArray();
    const mine: Expense[] = [];
    for (const e of (await toSort(cats)).slice(0, PER_ASK)) if ((await claimWork(`expcat:${e.id}`, { max: TRIES, lease: LEASE_MS })) === 'mine') mine.push(e);
    if (!mine.length) return 0;
    const all = await db.expenses.toArray();
    const faces = catFaces(cats, all);
    let words: CatWord[];
    try {
      const r = await askAi<{ lines?: CatWord[] }>(
        'expense-cats',
        { cats: faces.map((f) => ({ en: f.en, ru: f.ru, examples: f.examples })), expenses: mine.map((e) => ({ what: (e.note ?? '').slice(0, 160), seller: (e.vendor ?? '').slice(0, 60) })) },
        'expense-cats',
        60_000,
      );
      words = Array.isArray(r?.lines) ? r.lines : [];
    } catch {
      // the AI silent: any device's next pass
      for (const e of mine) await releaseClaim(`expcat:${e.id}`, true);
      return 0;
    }
    const picks = takeCats(words, mine.length, faces, cats);
    const at = nowIso();
    const moved: { id: string; what: string; amountFils: number; to: string }[] = [];
    const made: ExpenseCategory[] = [];
    const other = otherOf(cats)!.id;
    // (not the manager's change and not news: one that waited had no category yet)
    await muteLocalWrites(() =>
      db.transaction('rw', db.expenses, db.expenseCategories, async () => {
        for (const [k, e] of mine.entries()) {
          const now = await db.expenses.get(e.id);
          // (moved by hand meanwhile, or deleted)
          if (!now || now.categoryId !== other || (now.catAi && now.catAi !== 'wait')) continue;
          const pick = picks.get(k + 1);
          if (!pick) {
            await db.expenses.update(e.id, { catAi: 'off' });
            continue;
          }
          let to: string;
          if ('make' in pick) {
            to = pick.make.id;
            if (!(await db.expenseCategories.get(to))) {
              const c: ExpenseCategory = { ...pick.make, monthlyLimitFils: 0, active: true, ai: true };
              await db.expenseCategories.put(c);
              made.push(c);
            }
          } else to = pick.id;
          await db.expenses.update(e.id, { categoryId: to, catAi: { at } });
          moved.push({ id: e.id, what: (e.note || e.vendor || '').trim(), amountFils: e.amountFils, to });
        }
      }),
    );
    if (!moved.length) return 0;
    const names = new Map((await db.expenseCategories.toArray()).map((c) => [c.id, c]));
    const named = (c: ExpenseCategory | undefined) => ({ ru: c ? expenseCatName(c, 'ru') : '', en: c ? expenseCatName(c, 'en') : '' });
    notifyAi({
      kind: 'expenseCats',
      moves: moved.map((m) => ({ expenseId: m.id, what: m.what, amountFils: m.amountFils, cat: named(names.get(m.to)) })),
      made: made.map(named),
      undo: () => undoSorted(moved, made, other),
    });
    return moved.length;
  });
}

/** Back to «Прочее» — those still where the AI put them; a category it made and nothing else is in — gone. */
async function undoSorted(moved: { id: string; to: string }[], made: ExpenseCategory[], other: string): Promise<void> {
  await db.transaction('rw', db.expenses, db.expenseCategories, async () => {
    for (const m of moved) {
      const now = await db.expenses.get(m.id);
      if (now?.categoryId === m.to) await db.expenses.update(m.id, { categoryId: other, catAi: 'off' });
    }
    for (const c of made) if (!(await db.expenses.where('categoryId').equals(c.id).count())) await db.expenseCategories.delete(c.id);
  });
}

/** The category of an expense that waits for the AI, settled — or the time is up (the boss is told the right one). */
export async function catSettled(expenseId: string, ms = 15_000): Promise<void> {
  const till = Date.now() + ms;
  while (Date.now() < till) {
    const e = await db.expenses.get(expenseId);
    if (!e || e.catAi !== 'wait') return;
    if (!aiOn()) return;
    await new Promise((r) => setTimeout(r, 400));
  }
}

/** An expense just saved without a category: sorted at once. */
export const sortSoon = (): void => void setTimeout(() => void sortExpenses().catch(() => 0), 50);

let started = false;
/** The rest — now and then on any open device. */
export function startExpenseCats(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  setTimeout(() => void sortExpenses().catch(() => 0), 75_000);
  setInterval(() => document.visibilityState === 'visible' && void sortExpenses().catch(() => 0), 20 * 60_000);
}

