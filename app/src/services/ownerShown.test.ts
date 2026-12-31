import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { buildHistory } from '../domain/jobHistory';
import { addItem } from './estimate';
import { checkIn, loadOrderBundle } from './orders';
import { askOwnerCheck, keepSharedOwnerCheck, ownerCheckFile, ownerText } from './ownerCheck';
import { ensureSeed } from './seed';
import { sendAsked } from './waAuto';
import { resetWaAsks, waAsks } from './waConfirm';
import type { OutItem } from './waOutbox';
import { notGone, resetMarks, settleMarks } from './waSentMarks';
import { refreshWa, setWaTransport, type WaCallInit } from './whatsapp';

vi.mock('../pdf/ownerCheck', () => ({ renderOwnerCheck: async () => new Blob(['%PDF'], { type: 'application/pdf' }) }));

/* v1.153 (№20 «Одна цифра»): the job for the owner to check — through «Проверить и отправить», on the job once it went. */

let sent: OutItem[] = [];
let says: 'sent' | 'queued' | 'failed' = 'sent';
const boss = { chat: 'boss@c.us', name: 'Omar' };

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`shown-${uid()}`));
  await ensureSeed();
  resetWaAsks();
  resetMarks();
  sent = [];
  says = 'sent';
  setWaTransport(async (path: string, init: WaCallInit) => {
    if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 0, unread: 0 };
    if (path === 'chats') return { chats: [], total: 0, unread: 0 };
    if (path === 'outbox' && !init?.body) return { items: [], queued: 0, failed: 0, sent: 0 };
    if (path === 'outbox') {
      const items = (init.body as { items: OutItem[] }).items;
      sent.push(...items);
      return { items: items.map((x) => ({ key: x.key, state: says })) };
    }
    throw new Error('not played: ' + path);
  });
  await refreshWa();
});
afterEach(() => setWaTransport(undefined));

async function job() {
  const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '45454' }, make: 'Toyota', model: 'Camry', name: 'Saeed', phone: '050 765 4321', docLanguage: 'en', complaint: '', arrivedNow: true });
  await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads', unitPriceFils: 30_000, costPriceFils: 20_000 });
  await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Spark plugs', unitPriceFils: 10_000 });
  return (await loadOrderBundle(o.id))!;
}
const shown = async (orderId: string) => (await db.events.where('orderId').equals(orderId).toArray()).filter((e) => e.type === 'owner_shown');

describe('«Владельцу на проверку»', () => {
  it('the message names the line without a cost and says the profit is too high', async () => {
    const b = await job();
    const f = await ownerCheckFile(b.order.id, 'en');
    expect(f.text).toContain('No cost entered: SPARK PLUGS — the profit is too high');
    expect(ownerText(f.check, { number: 1, car: 'Toyota Camry', plate: 'K 45454' }, 'ru')).toContain('Без закупки: SPARK PLUGS — прибыль завышена');
    // every cost there — not a word of it
    const plugs = b.items.find((i) => i.unitPriceFils === 10_000)!;
    await db.items.update(plugs.id, { costPriceFils: 5_000 });
    expect((await ownerCheckFile(b.order.id, 'en')).text).not.toContain('No cost');
  });

  it('seen first; on the job’s history only once it really went — with the profit he saw; the mark stays here', async () => {
    const b = await job();
    const f = await ownerCheckFile(b.order.id, 'en');
    await askOwnerCheck(b, f, boss);
    // asked again before it was sent: one waits, the newer
    await askOwnerCheck(b, f, boss);
    expect(waAsks()).toHaveLength(1);
    expect(sent).toHaveLength(0);
    expect(waAsks()[0].item.parts[0]).toMatchObject({ mime: 'application/pdf', caption: f.text, remake: { kind: 'owner', id: b.order.id } });
    says = 'queued';
    await sendAsked(waAsks());
    expect(sent).toHaveLength(1);
    expect((sent[0] as { ownerCheck?: unknown }).ownerCheck).toBeUndefined();
    expect(await shown(b.order.id)).toHaveLength(0);
    await settleMarks([{ key: sent[0].key, state: 'sent' }]);
    await vi.waitFor(async () => expect(await shown(b.order.id)).toHaveLength(1));
    const [e] = await shown(b.order.id);
    expect(e.payload).toMatchObject({ saleFils: 40_000, buyFils: 20_000, profitFils: 20_000 });
    const now = (await loadOrderBundle(b.order.id))!;
    const row = buildHistory({ ...now, events: await db.events.where('orderId').equals(b.order.id).toArray() } as never).find((x) => x.what === 'ownerShown');
    expect(row?.fils).toBe(20_000);
  });

  it('not gone — red on the job, nothing on its history; the share sheet — on it, said so', async () => {
    const b = await job();
    const f = await ownerCheckFile(b.order.id, 'en');
    await askOwnerCheck(b, f, boss);
    says = 'failed';
    await sendAsked(waAsks());
    await vi.waitFor(() => expect(notGone(b.order.id)).toHaveLength(1));
    expect(await shown(b.order.id)).toHaveLength(0);
    await keepSharedOwnerCheck(b.order.id, f.check);
    expect((await shown(b.order.id)).map((e) => e.payload?.via)).toEqual(['share']);
  });
});
