import { describe, expect, it } from 'vitest';
import { keyedLanes } from './lanes';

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
