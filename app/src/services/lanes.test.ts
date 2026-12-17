import { describe, expect, it } from 'vitest';
import { inLanes, keyedLanes } from './lanes';

/* v1.81: chats looked at a few at once — never one chat twice at once. */

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

describe('keyedLanes', () => {
  it('different keys — up to max together, in the order asked', async () => {
    let now = 0;
    let most = 0;
    const began: string[] = [];
    const run = keyedLanes(3, async (k) => {
      began.push(k);
      most = Math.max(most, ++now);
      await tick();
      now--;
    });
    await Promise.all(['a', 'b', 'c', 'd', 'e'].map(run));
    expect(most).toBe(3);
    expect(began).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('the same key never twice at once: asked while it runs — once more after it; asked while it waits — that same wait', async () => {
    const live = new Set<string>();
    let twice = false;
    const ran: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const run = keyedLanes(2, async (k) => {
      if (live.has(k)) twice = true;
      live.add(k);
      ran.push(k);
      if (ran.length === 1) await gate;
      else await tick();
      live.delete(k);
    });
    const first = run('a');
    await tick();
    // «a» running: asked again — waits for it; asked a third time while that waits — the same wait
    const second = run('a');
    expect(run('a')).toBe(second);
    // another key passes the waiting «a»
    const other = run('b');
    await other;
    expect(ran).toEqual(['a', 'b']);
    release();
    await Promise.all([first, second]);
    expect(ran).toEqual(['a', 'b', 'a']);
    expect(twice).toBe(false);
  });

  it('a failing one does not stop the others', async () => {
    const run = keyedLanes(1, async (k) => {
      if (k === 'bad') throw new Error('no');
    });
    const bad = run('bad');
    const good = run('good');
    await expect(bad).rejects.toThrow('no');
    await expect(good).resolves.toBeUndefined();
  });
});

describe('inLanes (v1.89: a phone’s photos sent a few at once)', () => {
  it('never more than max at once, each item once, in its order', async () => {
    let now = 0;
    let most = 0;
    const started: number[] = [];
    await inLanes([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      started.push(n);
      now++;
      most = Math.max(most, now);
      await new Promise((r) => setTimeout(r, 5 + (n % 3)));
      now--;
    });
    expect(most).toBe(3);
    expect(started).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('one fails: no more are started, the running ones end, the first failure is thrown', async () => {
    const done: number[] = [];
    await expect(
      inLanes([1, 2, 3, 4, 5, 6], 2, async (n) => {
        await new Promise((r) => setTimeout(r, n === 2 ? 1 : 10));
        if (n === 2) throw new Error('two');
        done.push(n);
      }),
    ).rejects.toThrow('two');
    // 1 was running when 2 failed — it ends; nothing after is started
    expect(done).toEqual([1]);
  });

  it('an empty list is nothing', async () => {
    await inLanes([], 3, async () => {
      throw new Error('never');
    });
  });
});
