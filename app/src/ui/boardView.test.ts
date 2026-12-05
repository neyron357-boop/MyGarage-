import { describe, expect, it } from 'vitest';
import { BOARD_TABS, DEFAULT_VIEW, normalizeBoardView } from './boardView';

describe('the board view on this device', () => {
  it('nothing stored, or nonsense: the board as it was', () => {
    expect(normalizeBoardView(undefined)).toEqual(DEFAULT_VIEW);
    expect(normalizeBoardView('x')).toEqual(DEFAULT_VIEW);
    expect(normalizeBoardView({ order: 5, hidden: 'look', size: 'huge' })).toEqual(DEFAULT_VIEW);
  });

  it('keeps the order the user dragged, «Все» first, every tab once', () => {
    const dragged = ['archive', 'debts', 'mech', 'me', 'client', 'supplier', 'away'];
    const v = normalizeBoardView({ order: [dragged[0], 'all', ...dragged.slice(1), 'debts', 'nope'], size: 'compact' });
    expect(v.order).toEqual(['all', ...dragged]);
    expect([...v.order].sort()).toEqual([...BOARD_TABS].sort());
    expect(v.size).toBe('compact');
  });

  it('a tab the stored order does not know goes after its neighbour', () => {
    // An order saved before «Поставщик» existed: it comes right after «Клиент».
    const v = normalizeBoardView({ order: ['all', 'me', 'client', 'mech', 'away', 'debts', 'archive'] });
    expect(v.order.indexOf('supplier')).toBe(v.order.indexOf('client') + 1);
  });

  it('«Все» and «Архив» are never hidden («Долги» may be)', () => {
    expect(normalizeBoardView({ order: [...BOARD_TABS], hidden: ['all', 'debts', 'archive', 'away', 'away', 'mech'] }).hidden).toEqual(['debts', 'away', 'mech']);
  });

  it('v1.52: a board kept before (the manager’s tabs and the steps) — afresh: every tab by whose move it is, «Долги» left out', () => {
    const before = normalizeBoardView({ order: ['all', 'inwork', 'waiting', 'requests', 'look', 'price', 'debts', 'archive'], hidden: ['look', 'debts'], size: 'large' });
    expect(before.order.filter((k) => !before.hidden.includes(k))).toEqual(['all', 'me', 'client', 'supplier', 'mech', 'away', 'archive']);
    const since = normalizeBoardView({ order: before.order, hidden: ['supplier'], size: 'large' });
    expect(since.hidden).toEqual(['supplier']);
    expect(DEFAULT_VIEW.order.filter((k) => !DEFAULT_VIEW.hidden.includes(k))).toEqual(['all', 'me', 'client', 'supplier', 'mech', 'away', 'archive']);
  });

  it('opens in rows (design/calm): «large» kept before v2 was the old default; chosen since, it stays', () => {
    expect(DEFAULT_VIEW.size).toBe('compact');
    expect(normalizeBoardView({ size: 'large' }).size).toBe('compact');
    expect(normalizeBoardView({ size: 'large', v: 2 }).size).toBe('large');
    expect(normalizeBoardView({ size: 'compact', v: 2 }).size).toBe('compact');
  });
});
