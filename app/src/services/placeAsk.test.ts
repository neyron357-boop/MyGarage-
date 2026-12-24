import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { waAutoOf } from '../domain/waAuto';
import { onAiNotice, type AiNotice } from './ai';
import { startPlaceAsk } from './placeAsk';
import { setWaTransport, waSaid } from './whatsapp';

/* v1.120: the garage's server sent its location to who asked — the app's card, once, with «Отменить» (the messages taken back). */
const CHAT = '971501234567@c.us';
let seen: AiNotice[];
let stops: (() => void)[];
let asked: { path: string; body: unknown }[];

beforeEach(() => {
  seen = [];
  asked = [];
  setWaTransport(async (path, init = {}) => {
    asked.push({ path, body: init.body });
    if (path === 'status') return { ok: true, available: true, on: true, linked: true, phase: 'ready' };
    return { ok: true };
  });
  waSaid({ t: 'state', state: { ok: true, available: true, on: true, linked: true, phase: 'ready' } });
  stops = [onAiNotice((n) => seen.push(n)), startPlaceAsk()];
});
afterEach(() => {
  stops.forEach((f) => f());
  setWaTransport(undefined);
});

const gone = (key: string, over = {}) => waSaid({ t: 'outbox', item: { key, state: 'sent', at: Date.now(), chat: CHAT, title: 'Ali', msgs: ['true_1', 'true_2'], ...over } });

describe('the garage’s location sent by itself (v1.120)', () => {
  it('on by default; kept settings of before — on too', () => {
    expect(waAutoOf(undefined).chats.place).toBe(true);
    expect(waAutoOf({ chats: { notes: false } }).chats).toEqual({ notes: false, place: true });
    expect(waAutoOf({ chats: { place: false } }).chats.place).toBe(false);
  });

  it('said once, with the chat’s name; «Отменить» takes back all that went', async () => {
    gone('place:a');
    gone('place:a');
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ kind: 'place', chat: CHAT, name: 'Ali' });
    await seen[0].undo!();
    expect(asked.filter((a) => a.path === 'delete').map((a) => a.body)).toEqual([{ id: 'true_1' }, { id: 'true_2' }]);
  });

  it('not for another message of the queue, one on its way, or one read later in the list', () => {
    gone('boss:invoice:1');
    gone('place:b', { state: 'queued' });
    gone('place:c', { at: Date.now() - 5 * 60_000 });
    expect(seen).toHaveLength(0);
  });
});
