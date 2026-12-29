import { describe, expect, it, vi } from 'vitest';
import { NoNet, type Reply } from './net';
import { createQueue, filled, verdict, type Step } from './queue';

const reply = (status: number, body: Record<string, unknown>) => ({ status, body }) as unknown as Reply;
const ok = (more = {}) => reply(200, { ok: true, ...more });
const box = () => {
  const m = new Map<string, string>();
  return { m, get: (k: string) => m.get(k) ?? '', set: (k: string, v: string | undefined) => void (v === undefined ? m.delete(k) : m.set(k, v)) };
};
const setup = (answers: (Reply | Error)[], store = box()) => {
  const sent: Record<string, unknown>[] = [];
  const on = {
    send: vi.fn(async (b: Record<string, unknown>) => {
      sent.push(b);
      const a = answers.shift() ?? ok();
      if (a instanceof Error) throw a;
      return a;
    }),
    change: vi.fn(),
    done: vi.fn(),
    refused: vi.fn(),
    need: vi.fn(),
  };
  return { q: createQueue('k', store, on), sent, on, store };
};
const cmd = (op: string, more: Partial<Step> = {}) => ({ id: op, label: 'FUEL PUMP', kind: 'confirm', parts: ['p1'], steps: [{ op, do: 'confirm', part: 'p1', ...more }] });

describe('what he said waits for its answer', () => {
  it('no connection: kept in the phone, sent again by the same name, done once', async () => {
    const { q, sent, on, store } = setup([new NoNet()]);
    await q.add(cmd('op-1'));
    expect(q.stuck()).toBe(true);
    expect(on.done).not.toHaveBeenCalled();
    expect(store.m.get('k')).toContain('op-1');
    await q.run();
    expect(sent.map((x) => x.op)).toEqual(['op-1', 'op-1']);
    expect(on.done).toHaveBeenCalledTimes(1);
    expect(store.m.size).toBe(0);
  });
  it('the page was closed: the next one finds it', async () => {
    const a = setup([new NoNet()]);
    await a.q.add(cmd('op-1'));
    const b = setup([], a.store);
    expect(b.q.stuck()).toBe(true);
    expect(b.q.of('p1')?.id).toBe('op-1');
    await b.q.run();
    expect(b.sent[0].op).toBe('op-1');
    expect(b.on.done).toHaveBeenCalledTimes(1);
  });
  it('the part has changed: said, never sent again, the next one goes on', async () => {
    const { q, on, sent } = setup([reply(409, { ok: false, code: 'stale' }), ok()]);
    void q.add(cmd('op-1'));
    await q.add(cmd('op-2'));
    await vi.waitFor(() => expect(on.done).toHaveBeenCalledTimes(1));
    expect(on.refused).toHaveBeenCalledTimes(1);
    expect(sent.map((x) => x.op)).toEqual(['op-1', 'op-2']);
    expect(q.list()).toEqual([]);
  });
  it('the visit is over: the answer «his PIN» is not «done»', async () => {
    const { q, on } = setup([ok({ need: 'pin' })]);
    await q.add(cmd('op-1'));
    expect(on.need).toHaveBeenCalledTimes(1);
    expect(on.done).not.toHaveBeenCalled();
    expect(q.stuck()).toBe(true);
    await q.run();
    expect(on.done).toHaveBeenCalledTimes(1);
  });
  it('a photo goes first and gives its name to what follows; it is not put into the storage', async () => {
    const { q, sent, store } = setup([ok({ media: 'file-9' }), new NoNet()]);
    const up: Step = { op: 'up-1', do: 'upload', data: 'AAAA' };
    const c = { ...cmd('op-1', { media: ['@up-1'] }), steps: [up, { op: 'op-1', do: 'correct', media: ['@up-1'] }] };
    const going = q.add(c);
    expect(q.heavy()).toBe(true);
    expect(store.m.size).toBe(0);
    await going;
    expect(sent[1].media).toEqual(['file-9']);
    // The photo is there already: what is left is small and is kept.
    expect(store.m.get('k')).toContain('file-9');
    await q.run();
    expect(sent.map((x) => x.do)).toEqual(['upload', 'correct', 'correct']);
  });
  it('a server that breaks on it every time: not for ever', async () => {
    const { q, on } = setup(Array.from({ length: 5 }, () => reply(500, {})));
    await q.add(cmd('op-1'));
    for (let i = 0; i < 4; i++) await q.run();
    expect(on.refused).toHaveBeenCalledTimes(1);
    expect(q.list()).toEqual([]);
  });
  it('spoilt storage is no obstacle', () => {
    const s = box();
    s.set('k', '{"a":');
    expect(setup([], s).q.list()).toEqual([]);
    s.set('k', '[{"id":1},null]');
    expect(setup([], s).q.list()).toEqual([]);
  });
});

it('what an answer means', () => {
  expect([ok(), ok({ need: 'newpin' }), reply(429, {}), reply(503, {}), reply(409, { code: 'stale' }), reply(410, {})].map(verdict)).toEqual(['ok', 'need', 'later', 'later', 'no', 'no']);
  expect(filled({ op: 'a', do: 'x', voice: '@b', media: ['@b', '@c'] }, { b: 'f1' })).toEqual({ op: 'a', do: 'x', voice: 'f1', media: ['f1', '@c'] });
});
