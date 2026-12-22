import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Who is told that the tables changed — played here (db/onTables.ts listens to Dexie). */
const heard: Array<() => void> = [];
vi.mock('../db/onTables', () => ({ onTables: (_: string[], fn: () => void) => (heard.push(fn), () => {}) }));

const { batched } = await import('./batched');

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const front = () => true;

beforeEach(() => void heard.splice(0));

describe('ui/batched — what the rows of a list ask, answered to all of them at once (v1.108)', () => {
  it('a hundred rows drawn together are one reading', async () => {
    const asks: string[][] = [];
    const store = batched<number>(['orders'], async (keys) => (asks.push(keys), new Map(keys.map((k) => [k, k.length]))), 20);
    const told = vi.fn();
    const keys = Array.from({ length: 100 }, (_, i) => `job-${i}`);
    for (const k of keys) store.watch(k, told, front);
    await wait(5);
    expect(asks).toEqual([keys]);
    expect(told).toHaveBeenCalledTimes(100);
    expect(store.get('job-7')).toBe(5);
  });

  it('a row that joins later asks for itself only; one already answered asks nothing', async () => {
    const asks: string[][] = [];
    const store = batched<string>(['orders'], async (keys) => (asks.push(keys), new Map(keys.map((k) => [k, k]))), 20);
    store.watch('a', () => {}, front);
    await wait(5);
    store.watch('b', () => {}, front);
    store.watch('a', () => {}, front);
    await wait(5);
    expect(asks).toEqual([['a'], ['b']]);
  });

  it('a change is one more reading, however many times it is said, and only what differs is told', async () => {
    let paid = false;
    const asks: string[][] = [];
    const store = batched<{ paid: boolean }>(['orders'], async (keys) => (asks.push(keys), new Map(keys.map((k) => [k, { paid: k === 'a' && paid }]))), 20);
    const a = vi.fn();
    const b = vi.fn();
    store.watch('a', a, front);
    store.watch('b', b, front);
    await wait(5);
    const before = store.get('b');
    paid = true;
    for (let i = 0; i < 5; i++) heard[0]();
    await wait(45);
    expect(asks).toHaveLength(2);
    expect(a).toHaveBeenCalledTimes(2);
    expect(b).toHaveBeenCalledTimes(1);
    // (the same answer is the same object: its row is not drawn again)
    expect(store.get('b')).toBe(before);
    expect(store.get('a')).toEqual({ paid: true });
  });

  it('rows of a screen behind another wait until it is back in front', async () => {
    let up = false;
    const asks: string[][] = [];
    const store = batched<number>(['orders'], async (keys) => (asks.push(keys), new Map(keys.map((k) => [k, asks.length]))), 10);
    store.watch('behind', () => {}, () => up);
    await wait(5);
    // (its first answer comes all the same: a screen is drawn before it slides in)
    expect(store.get('behind')).toBe(1);
    heard[0]();
    await wait(30);
    expect(asks).toHaveLength(1);
    up = true;
    store.wake('behind');
    await wait(5);
    expect(store.get('behind')).toBe(2);
  });

  it('an answer nobody shows is forgotten at the next change, and read anew when it is asked for again', async () => {
    let n = 0;
    const store = batched<number>(['orders'], async (keys) => new Map(keys.map((k) => [k, ++n])), 10);
    const off = store.watch('a', () => {}, front);
    await wait(5);
    off();
    expect(store.get('a')).toBe(1);
    heard[0]();
    expect(store.get('a')).toBeUndefined();
    store.watch('a', () => {}, front);
    await wait(5);
    expect(store.get('a')).toBe(2);
  });

  it('a row that comes while the calm reading of the others is waited for is read at once', async () => {
    const asks: string[][] = [];
    const store = batched<number>(['orders'], async (keys) => (asks.push(keys), new Map(keys.map((k) => [k, 1]))), 400);
    store.watch('a', () => {}, front);
    await wait(5);
    heard[0]();
    store.watch('new', () => {}, front);
    await wait(30);
    expect(store.get('new')).toBe(1);
    expect(asks.slice(1).flat()).toContain('new');
  });

  it('a row gone while it was read keeps nothing: what changed meanwhile was not said of it', async () => {
    let n = 0;
    const store = batched<number>(['orders'], async (keys) => (await wait(20), new Map(keys.map((k) => [k, ++n]))), 10);
    const off = store.watch('a', () => {}, front);
    await wait(5);
    off();
    await wait(30);
    expect(store.get('a')).toBeUndefined();
    store.watch('a', () => {}, front);
    await wait(40);
    expect(store.get('a')).toBe(2);
  });

  it('nothing to say about a key — undefined, and it is not asked over and over', async () => {
    const asks: string[][] = [];
    const store = batched<number>(['orders'], async (keys) => (asks.push(keys), new Map<string, number>()), 10);
    const told = vi.fn();
    store.watch('gone', told, front);
    await wait(40);
    expect(asks).toHaveLength(1);
    expect(store.get('gone')).toBeUndefined();
    expect(told).not.toHaveBeenCalled();
  });

  it('the database gone for a moment: asked again in a while, not in a loop', async () => {
    let calls = 0;
    const store = batched<number>(['orders'], async (keys) => {
      if (++calls === 1) throw new Error('Connection to Indexed Database server lost');
      return new Map(keys.map((k) => [k, 1]));
    }, 10);
    store.watch('a', () => {}, front);
    await wait(60);
    expect(calls).toBe(1);
    await wait(1050);
    expect(calls).toBe(2);
    expect(store.get('a')).toBe(1);
  });
});
