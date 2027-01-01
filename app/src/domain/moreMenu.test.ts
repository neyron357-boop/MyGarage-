import { describe, expect, it } from 'vitest';
import { MORE_KEYS, MORE_TO, recentFrom, recentPut, sectionOf, type MoreKey, type RecentSections } from './moreMenu';

const none: RecentSections = { slots: [], last: 0 };
const opened = (...keys: MoreKey[]) => keys.reduce(recentPut, none);

describe('moreMenu: which section an address is', () => {
  it('every section by its own address', () => {
    for (const k of MORE_KEYS) {
      const [path, q] = MORE_TO[k].split('?');
      expect(sectionOf(path, q ? `?${q}` : '')).toBe(k);
    }
  });
  it('a section on another tab of its own is the section', () => {
    expect(sectionOf('/parts', '?tab=prices')).toBe('parts');
    expect(sectionOf('/settings', '?tab=data')).toBe('settings');
  });
  it('not a section: the bar’s tabs, a job, a customer, one customer’s services', () => {
    for (const p of ['/', '/money', '/whatsapp', '/orders/o1', '/customers/c1', '/diagnostics/d1', '/parts/count', '/more', '/todo']) expect(sectionOf(p)).toBeUndefined();
    expect(sectionOf('/', '?list=nothing')).toBeUndefined();
    expect(sectionOf('/', '?today=1')).toBeUndefined();
    expect(sectionOf('/service', '?customer=c1')).toBeUndefined();
  });
});

describe('moreMenu: «Недавно»', () => {
  it('the two opened last', () => {
    expect(opened('diagnostics').slots).toEqual(['diagnostics']);
    expect(opened('diagnostics', 'docs').slots).toEqual(['diagnostics', 'docs']);
    expect(opened('diagnostics', 'docs', 'service').slots).toEqual(['service', 'docs']);
    expect(opened('diagnostics', 'docs', 'service', 'customers').slots).toEqual(['service', 'customers']);
  });
  it('one of them opened again — neither changes its place', () => {
    const two = opened('diagnostics', 'docs');
    expect(recentPut(two, 'diagnostics').slots).toEqual(two.slots);
    // …and the other one is the older now
    expect(recentPut(recentPut(two, 'diagnostics'), 'service').slots).toEqual(['diagnostics', 'service']);
  });
  it('the last one again — nothing to write', () => {
    const two = opened('diagnostics', 'docs');
    expect(recentPut(two, 'docs')).toBe(two);
  });
  it('«Поставщики» and «Запчасти» — one place, the one left open', () => {
    expect(opened('docs', 'parts', 'suppliers').slots).toEqual(['docs', 'suppliers']);
    expect(opened('suppliers', 'parts').slots).toEqual(['parts']);
  });
  it('kept badly — as nothing', () => {
    expect(recentFrom(undefined)).toEqual(none);
    expect(recentFrom('x')).toEqual(none);
    expect(recentFrom({ slots: ['docs', 'gone', 'docs', 'service', 'parts'], last: 7 })).toEqual({ slots: ['docs', 'service'], last: 0 });
    expect(recentFrom({ slots: ['parts', 'suppliers'], last: 1 })).toEqual({ slots: ['parts'], last: 0 });
    expect(recentFrom({ slots: ['docs', 'service'], last: 1 })).toEqual({ slots: ['docs', 'service'], last: 1 });
  });
});
