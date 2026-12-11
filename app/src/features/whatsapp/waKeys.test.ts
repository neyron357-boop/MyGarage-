import { describe, expect, it } from 'vitest';
import { deskListFor, dropDeskList, keepDeskList, stepChat } from './waKeys';
import { clampListW, LIST_MIN } from './WaListLine';

describe('WhatsApp on a PC (v1.57): the keys and the list’s edge', () => {
  const ids = ['a', 'b', 'c'];
  it('Alt+↓ / Alt+↑ go through the chats as the list shows them, and stop at its ends', () => {
    expect(stepChat(ids, undefined, 1)).toBe('a');
    expect(stepChat(ids, undefined, -1)).toBe('c');
    expect(stepChat(ids, 'a', 1)).toBe('b');
    expect(stepChat(ids, 'c', 1)).toBe('c');
    expect(stepChat(ids, 'a', -1)).toBe('a');
    // A chat open but not in the list (another folder): from the list's start.
    expect(stepChat(ids, 'x', 1)).toBe('a');
    expect(stepChat([], 'a', 1)).toBeUndefined();
  });
  it('a split window (v1.70.1, note #52): each half its own list; the right half with a chat only — the left’s order, no search', () => {
    const search = {} as HTMLInputElement;
    const setQuery = () => {};
    keepDeskList('main', { ids: ['a', 'b'], search, setQuery });
    keepDeskList('t:side', { ids: ['c'], search: null, setQuery });
    expect(deskListFor('t:side')?.ids).toEqual(['c']);
    expect(deskListFor('main')?.search).toBe(search);
    dropDeskList('t:side');
    const borrowed = deskListFor('t:side');
    expect(borrowed?.ids).toEqual(['a', 'b']);
    expect(borrowed?.search).toBeNull();
    dropDeskList('main');
    expect(deskListFor('t:side')).toBeUndefined();
  });
  it('the list is never narrower than its rows, never wider than a little over half the window', () => {
    expect(clampListW(100, 1400)).toBe(LIST_MIN);
    expect(clampListW(500, 1400)).toBe(500);
    expect(clampListW(1200, 1400)).toBe(770);
    expect(clampListW(400, 500)).toBe(LIST_MIN);
  });
});
