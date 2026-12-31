import { describe, expect, it } from 'vitest';
import { pageKey } from './context';
import { tasksMarkdown } from './report';
import type { FbUseRow } from './store';
import { fbStrings } from './strings';
import type { FbNote } from './types';
import { countUses } from './usage';

const row = (day: string, page: string, sig: string, n: number): FbUseRow => ({ id: `${day}|${page}|${sig}`, day, page, sig, n });
const rows = [row('2026-12-29', 'money', 'k:money.income', 4), row('2026-12-30', 'money', 'k:money.income', 3), row('2026-12-30', 'money', 'c:button.chip', 9), row('2026-12-28', 'board', 'k:money.income', 50)];
const uses = { page: 'money', items: [{ sig: 'k:money.report', description: 'Кнопка «Отчёт дня»' }, { sig: 'k:money.income', description: 'Кнопка «Приход»' }] };

describe('how often a place is tapped (v1.144)', () => {
  it('counts the place’s own controls on its own screen, the most used first, the unused said as 0', () => {
    const u = countUses(uses, rows);
    expect(u.items.map((x) => [x.description, x.n, x.days, x.last])).toEqual([
      ['Кнопка «Приход»', 7, 2, '2026-12-30'],
      ['Кнопка «Отчёт дня»', 0, 0, undefined],
    ]);
    expect(u.screen).toMatchObject({ n: 16, days: 2 });
    expect(u.since).toBe('2026-12-28');
    expect(u.most[0]).toEqual({ sig: 'c:button.chip', n: 9 });
  });

  it('nothing counted yet — said so, never as «not used»', () => {
    const s = fbStrings('ru');
    const note = { n: 5, kind: 'screen', ask: 'variants', comment: '', page: { name: 'Деньги', route: '#/money', url: '' }, marks: [] } as unknown as FbNote;
    const meta = { version: '1', at: '', iso: '' };
    expect(tasksMarkdown([{ note, used: countUses(uses, []) }], meta, s)).toContain('- **Касания:** ещё не посчитаны');
    const md = tasksMarkdown([{ note, used: countUses(uses, rows) }], meta, s);
    expect(md).toContain('Кнопка «Приход» — 7 · дней 2 · последнее 30/12/2026');
    expect(md).toContain('Кнопка «Отчёт дня» — 0');
  });

  it('a screen is counted by its kind: no id of a job or a customer', () => {
    expect(pageKey('/orders/14e9210a-f2b1')).toBe('job');
    expect(pageKey('/customers/14e9210a')).toBe('customer');
    expect(pageKey('/todo')).toBe('todo');
    expect(pageKey('/971500000001')).toBe('other');
  });
});
