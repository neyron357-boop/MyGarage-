import { beforeEach, describe, expect, it } from 'vitest';
import { SyncError } from './sync/api';
import type { OutItem } from './waOutbox';
import { laterMsgs, sendWaTextAt, unsendWaTextAt } from './waLater';
import { refreshWa, setWaTransport, waSaid, waStore, type WaCallInit } from './whatsapp';

/*
 * v1.104.1 (замечание №103: «правая кнопка мыши отправка по времени»): a message typed in a chat goes at the time picked — the
 * garage's server keeps it (`after`); this device lists it over the field until the server says it went; «×» takes it back. The
 * server is played here: nothing reaches WhatsApp.
 */

const CHAT = '971500000123@c.us';
let handed: OutItem[] = [];
let dropped: string[] = [];
let later = true;

beforeEach(async () => {
  handed = [];
  dropped = [];
  later = true;
  for (const m of laterMsgs()) await unsendWaTextAt(m.key).catch(() => undefined);
  setWaTransport(async (path: string, init: WaCallInit) => {
    if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0, later };
    if (path === 'outbox') {
      const items = (init.body as { items: OutItem[] }).items;
      handed.push(...items);
      return { items: items.map((x) => ({ key: x.key, state: 'queued', after: x.after, chat: x.chat })) };
    }
    if (path === 'outbox-drop') {
      const key = (init.body as { key: string }).key;
      if (key === busyKey) throw new SyncError(409, 'sending now');
      dropped.push(key);
      return { item: { key, state: 'dropped' } };
    }
    throw new Error(`not played: ${path}`);
  });
  await refreshWa();
});
let busyKey = '';

describe('a chat message sent later (v1.104.1, замечание №103)', () => {
  it('goes to the server with its time and the words alone; listed here until the server says it went', async () => {
    const at = Date.now() + 90 * 60_000;
    const m = await sendWaTextAt(CHAT, '  See you at 9, the car will be ready  ', at);
    expect(handed).toHaveLength(1);
    expect(handed[0]).toMatchObject({ key: m.key, chat: CHAT, after: at, parts: [{ text: 'See you at 9, the car will be ready' }] });
    // What it means is the person's own: not «Проверить и отправить» (it went straight to the server), nothing else on the item.
    expect(handed[0]).not.toHaveProperty('note');
    expect(laterMsgs().filter((x) => x.chat === CHAT).map((x) => x.text)).toEqual(['See you at 9, the car will be ready']);

    // The server's stream says it went: off the list by itself.
    waSaid({ t: 'outbox', item: { key: m.key, state: 'sent', chat: CHAT } });
    expect(laterMsgs().some((x) => x.key === m.key)).toBe(false);
  });

  it('«×» takes it back off the server; one being sent this moment is not taken back and stays listed', async () => {
    const at = Date.now() + 30 * 60_000;
    const m = await sendWaTextAt(CHAT, 'Invoice attached', at);
    expect(await unsendWaTextAt(m.key)).toBe(true);
    expect(dropped).toEqual([m.key]);
    expect(laterMsgs().some((x) => x.key === m.key)).toBe(false);

    const b = await sendWaTextAt(CHAT, 'Coming now', at);
    busyKey = b.key;
    expect(await unsendWaTextAt(b.key)).toBe(false);
    expect(laterMsgs().some((x) => x.key === b.key)).toBe(true);
    busyKey = '';
  });

  it('a server that does not keep a message for its time is not given one (it would go now); empty words — nothing', async () => {
    later = false;
    await refreshWa();
    expect(waStore().status?.later).toBe(false);
    await expect(sendWaTextAt(CHAT, 'Hi', Date.now() + 60_000)).rejects.toThrow('later.oldServer');
    later = true;
    await refreshWa();
    await expect(sendWaTextAt(CHAT, '   ', Date.now() + 60_000)).rejects.toThrow('wa.err.empty');
    expect(handed).toHaveLength(0);
  });
});
