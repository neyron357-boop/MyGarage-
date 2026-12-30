import { expect, it, vi } from 'vitest';
import { calmStorage } from '../src/platform/storage';

/** Like expo-sqlite's: every write counted. */
function kept() {
  const m = new Map<string, string>();
  const writes: string[] = [];
  return {
    m,
    writes,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: vi.fn((k: string, v: string) => void (writes.push(`${k}=${v}`), m.set(k, v))),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: (i: number) => [...m.keys()][i] ?? null,
    get length() {
      return m.size;
    },
  };
}
const task = () => new Promise<void>((r) => void setImmediate(r));

it('the first write goes at once, the rest of the turn — the last of them alone, before the next task', async () => {
  const file = kept();
  const s = calmStorage(file);
  for (let i = 0; i < 1000; i++) s.setItem('clock', String(i));
  expect([file.writes, s.getItem('clock')], 'read as it was last written').toEqual([['clock=0'], '999']);
  await task();
  expect(file.writes).toEqual(['clock=0', 'clock=999']);
  s.setItem('clock', '1000');
  expect(file.m.get('clock'), 'a new turn: at once again').toBe('1000');
});

it('taken off, cleared and counted as they stand', async () => {
  const file = kept();
  const s = calmStorage(file);
  s.setItem('a', '1');
  s.setItem('a', '2');
  s.removeItem('a');
  s.setItem('b', '1');
  s.setItem('b', '');
  expect([s.getItem('a'), s.getItem('b'), s.length, s.key(0)]).toEqual([null, '', 1, 'b']);
  await task();
  expect([...file.m]).toEqual([['b', '']]);
  s.setItem('b', '1');
  s.setItem('b', '2');
  s.clear();
  await task();
  expect(file.m.size).toBe(0);
});

it('no room: the first write says so, a later one is kept, read, and written when there is', async () => {
  const file = kept();
  const s = calmStorage(file);
  s.setItem('clock', '1');
  s.setItem('clock', '2');
  file.setItem.mockImplementationOnce(() => {
    throw new Error('full');
  });
  await task();
  expect([file.m.get('clock'), s.getItem('clock')]).toEqual(['1', '2']);
  s.setItem('other', 'x');
  await task();
  expect(file.m.get('clock')).toBe('2');
  file.setItem.mockImplementationOnce(() => {
    throw new Error('full');
  });
  expect(() => s.setItem('clock', '3')).toThrow('full');
});

it('a key that may not be in the file yet waits: read from here, written when it may', async () => {
  const file = kept();
  let ready = false;
  const s = calmStorage(file, (k) => k !== 'state' || ready);
  s.setItem('state', '1');
  s.setItem('other', 'x');
  await task();
  expect([s.getItem('state'), file.m.get('state'), file.m.get('other')]).toEqual(['1', undefined, 'x']);
  ready = true;
  s.setItem('other', 'y');
  await task();
  expect([file.m.get('state'), file.m.get('other')]).toEqual(['1', 'y']);
});
