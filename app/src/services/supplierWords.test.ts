import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import type { WaMessage } from '../domain/whatsapp';
import { setAiTransport } from './ai';
import { addItem } from './estimate';
import { partsRequestText } from './messages';
import { checkIn } from './orders';
import { ensureSeed } from './seed';
import { readReplies, recordLinkAsk, resetWaReplies } from './waAsk';
import { saveWaAuto } from './waAuto';
import { loadChats, refreshWa, setWaTransport, type WaCallInit } from './whatsapp';

/*
 * v1.110 (the calm-decisions audit, A20): a supplier's words that only look like prices reach no line's cost — through the whole
 * reading of a chat (the server and the AI played here; every name, number and price is made up).
 */

const CHAT = '55512345678901@lid';
let msgs: WaMessage[] = [];
let aiAsked: string[] = [];

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  msgs = [];
  aiAsked = [];
  resetWaReplies();
  setWaTransport(async (path: string, _init: WaCallInit) => {
    if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
    if (path === 'chats') return { chats: [{ id: CHAT, name: 'Noor Parts', group: false, phone: '971507776655', unread: 0, t: 1, archived: false, pinned: false, muted: false, self: false, last: null }], total: 1, unread: 0 };
    if (path === 'messages') return { messages: msgs, more: false };
    throw new Error(`not played: ${path}`);
  });
  setAiTransport(async (path) => {
    aiAsked.push(path);
    throw new Error(`not played: ${path}`);
  });
  await refreshWa();
  await saveWaAuto('ask', { prices: 'cost' });
});
afterEach(() => setAiTransport(undefined));

/** A Hiace's part asked of one supplier, who then writes these. */
async function told(part: string, texts: string[]) {
  const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '12345' }, make: 'Toyota', model: 'Hiace', year: 2019, name: 'Ahmed', phone: '050 123 4567', docLanguage: 'en', complaint: 'Noise', arrivedNow: true });
  const item = await addItem(o.id, { kind: 'part', block: 'A', titleEn: part, unitPriceFils: 0 });
  const supplier = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655' } as never)) as string;
  await recordLinkAsk(o.id, supplier, [item], partsRequestText({ make: 'Toyota', model: 'Hiace', year: 2019 }, [item]));
  aiAsked = [];
  const at = Date.now() + 5000;
  msgs = texts.map((text, k) => ({ id: `false_${CHAT}_R${k}`, chat: CHAT, t: at + k * 1000, me: false, type: 'chat', text, ack: 0 }) as WaMessage);
  await loadChats(true);
  const priced = await readReplies();
  return { item: (await db.items.get(item.id))!, priced };
}

describe('v1.110: a supplier’s words that are no price, read from his chat', () => {
  it('the hour he comes, the car’s year: no cost, no offer — and the AI is not asked about them', async () => {
    const { item, priced } = await told('Brake pads front', ['will deliver 17:00', 'hiace 2016 also same', 'ok 16:30']);
    expect(priced).toBe(0);
    expect(item.costPriceFils).toBeUndefined();
    expect(item.offers ?? []).toEqual([]);
    expect(aiAsked.filter((x) => x === 'reply')).toEqual([]);
  });

  it('«only left» after his price: the price stays, the words are in its note', async () => {
    const { item, priced } = await told('Lower arm', ['180 dup', 'only left']);
    expect(priced).toBe(1);
    expect(item.costPriceFils).toBe(18000);
    expect(item.offers?.map((o) => [o.costFils, o.na, o.note])).toEqual([[18000, undefined, 'only left']]);
  });

  it('«only left» with no price yet: there, not «not available»', async () => {
    const { item, priced } = await told('Lower arm', ['only left']);
    expect(priced).toBe(0);
    expect(item.offers?.map((o) => [o.costFils, o.na, o.note])).toEqual([[undefined, undefined, 'only left']]);
    expect(item.costPriceFils).toBeUndefined();
  });

  it('a tyre: the cost is its price, not its size or year', async () => {
    const { item } = await told('Tyre 205/55R16', ['Bridgestone 205/55R16 2025 japan 240']);
    expect(item.costPriceFils).toBe(24000);
    expect(item.offers?.map((o) => [o.costFils, o.brand, o.note])).toEqual([[24000, 'BRIDGESTONE', '2025 · Japan']]);
  });
});
