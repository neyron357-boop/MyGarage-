import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { buyWords, clientStep } from '../domain/buyOk';
import type { OrderItem } from '../domain/types';
import { db } from '../db/db';
import type { AnswerUndo } from './customerReply';
import { logEvent } from './orders';
import { SyncError } from './sync/api';
import { keepAnswerShot, takeWaShot, waShotCan } from './waShot';
import { refreshWa, setWaTransport, type WaCallInit } from './whatsapp';

const CHAT = '971500000021@c.us';
const MSG = `false_${CHAT}_ANSWER1`;
const asked: (Record<string, string> | undefined)[] = [];
const play = async (shot: ((i: WaCallInit) => unknown) | null) => {
  asked.length = 0;
  setWaTransport(async (p, init) => {
    if (p === 'status') return { available: true, installed: true, on: true, phase: 'ready', linked: true, me: null, chats: 0, unread: 0, ...(shot ? { shot: true } : {}) };
    if (p === 'shot') {
      asked.push(init.query);
      return shot!(init);
    }
    return {};
  });
  await refreshWa();
};
const good = () => ({ ok: true, mime: 'image/jpeg', data: btoa('jpeg'), by: -520, up: true, down: true });

const line = (id: string, approvalState: string) => ({ id, orderId: 'j1', approvalState }) as OrderItem;
const answer = (): AnswerUndo =>
  ({ msgId: MSG, seen: [], jobs: [{ orderId: 'j1', at: '2026-12-28T10:00:00.000Z', was: { items: [line('a', 'sent'), line('b', 'approved')] }, now: { items: [line('a', 'approved'), line('b', 'approved')] } }] }) as unknown as AnswerUndo;

beforeEach(async () => {
  await db.delete();
  await db.open();
  await db.orders.add({ id: 'j1', number: 1 } as never);
});

describe('a chat’s screenshot (v1.131)', () => {
  it('offered only to a server that takes it', async () => {
    await play(null);
    expect(waShotCan()).toBe(false);
    expect(await keepAnswerShot(answer())).toBe(0);
    await play(good);
    expect(waShotCan()).toBe(true);
  });

  it('asked at a message and from there; the file as it came', async () => {
    await play(good);
    const s = await takeWaShot(CHAT, { id: MSG, by: -520 });
    expect(asked).toEqual([{ chat: CHAT, id: MSG, by: '-520' }]);
    expect([s.file.type, s.file.size, s.by, s.up, s.down]).toEqual(['image/jpeg', 4, -520, true, true]);
  });

  it('what went wrong is said', async () => {
    for (const [status, key] of [[0, 'wa.err.offline'], [503, 'wa.err.notReady'], [502, 'wa.shot.failed']] as const) {
      await play(() => {
        throw new SyncError(status, 'x');
      });
      await expect(takeWaShot(CHAT)).rejects.toMatchObject({ message: key });
    }
  });

  it('the customer’s answer recorded: kept with the job by itself, at that message, of the lines he answered', async () => {
    await play(good);
    expect(await keepAnswerShot(answer())).toBe(1);
    expect(asked).toEqual([{ chat: CHAT, id: MSG }]);
    const [e] = await db.events.toArray();
    expect([e.type, e.payload?.itemIds, e.payload?.msgId]).toEqual(['answer_shot', ['a'], MSG]);
    const [m] = await db.media.toArray();
    expect([m.slot, m.ownerId, e.payload?.mediaIds]).toEqual(['answerShot', 'j1', [m.id]]);
  });

  it('«Отменить» pressed while it was being taken — nothing is kept; not taken — nothing is said', async () => {
    await play(async () => {
      await logEvent('j1', 'answer_undone', { since: '2026-12-28T10:00:00.000Z' });
      return good();
    });
    expect(await keepAnswerShot(answer())).toBe(0);
    expect(await db.media.count()).toBe(0);
    await play(() => {
      throw new SyncError(502, 'x');
    });
    expect(await keepAnswerShot(answer())).toBe(0);
  });

  it('shown with his yes, but it is the quote’s yes: «×» of the purchase does not take it back', () => {
    const words = buyWords([{ id: 'e', at: '2026-12-28T10:00:05.000Z', type: 'answer_shot', payload: { itemIds: ['a'], mediaIds: ['m1'] } }]);
    const d = { id: 'd', itemId: 'a', decision: 'approve', via: 'messenger', decidedAt: '2026-12-28T10:00:00.000Z' };
    const step = (decidedAt: string) => clientStep({ items: [line('a', 'approved')], consent: 'ask', decisions: [{ ...d, decidedAt }] as never, versions: [], words });
    expect(step(d.decidedAt)).toMatchObject({ state: 'ok', how: 'whatsapp', mediaIds: ['m1'], here: [] });
    // agreed again later, another way: that screenshot is not of this yes
    expect(step('2026-12-28T11:00:00.000Z').mediaIds).toEqual([]);
  });
});
