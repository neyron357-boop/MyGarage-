import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { buyWords, clientStep, ownerStep, type BuyPay } from '../domain/buyOk';
import { buildHistory } from '../domain/jobHistory';
import { jobGallery } from '../domain/jobGallery';
import { agreeByClient, askOwner, buyGate, buyKey, buysGoing, confirmByOwner, onOrdersStopped, openBuyOf, ownerAskOnWay, startBuyWatch, takeBackClient, takeBackOk } from './buyOk';
import { createCustomer } from './customers';
import { addItem, sendVersion } from './estimate';
import { quickInvoice } from './money';
import { dropLine, repriceLine } from './flow';
import { versionMessage } from './messages';
import { lockOrder } from './orderLock';
import { SyncError } from './sync/api';
import { checkIn, deleteJob, loadOrderBundle, restoreJob } from './orders';
import { ensureSeed } from './seed';
import { madeJob, undoMade } from './aiJobUndo';
import { addLineGroup, markGroupsSent } from './lineGroups';
import { orderedByHand, orderFromSupplier } from './supplierOrder';
import { retrySend, saveWaAuto, sendAsked } from './waAuto';
import { resetWaAsks, waAsks } from './waConfirm';
import type { OutItem } from './waOutbox';
import { notGone, resetMarks, settleMarks } from './waSentMarks';
import { refreshWa, setWaTransport, type WaCallInit } from './whatsapp';

/* v1.111 (№128, the owner: «золотое правило… сначала клиент, потом владелец и после — отправка магазину для заказа»). */

let sent: OutItem[] = [];
/** What the garage's server says of a message handed to it. */
let says: 'sent' | 'queued' | 'failed' = 'sent';
/** What it holds of a key asked about, and what it was told to drop («busy» — it is sending that very one). */
let holds: Record<string, 'sent' | 'queued' | 'failed'> = {};
let dropped: string[] = [];
let busy = false;
/** «Повторить»: the keys asked again, and those the server does not know. */
let retried: string[] = [];
let unknown = new Set<string>();
const play = async () => {
  setWaTransport(async (path: string, init: WaCallInit) => {
    if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 0, unread: 0 };
    if (path === 'chats') return { chats: [], total: 0, unread: 0 };
    if (path === 'number') return { ok: true, chat: 'x@c.us' };
    if (path === 'outbox' && !init?.body) {
      const said = (init as { query?: { keys?: string } })?.query?.keys;
      const keys = said ? said.split(',') : Object.keys(holds);
      return { items: keys.filter((k) => holds[k]).map((k) => ({ key: k, state: holds[k] })), queued: 0, failed: 0, sent: 0 };
    }
    if (path === 'outbox-retry') {
      const { key } = init.body as { key: string };
      if (unknown.has(key)) throw new SyncError(404, 'no such item');
      retried.push(key);
      return { item: { key, state: 'queued' } };
    }
    if (path === 'outbox-drop') {
      const { key } = init.body as { key: string };
      if (busy) throw new SyncError(409, 'sending');
      dropped.push(key);
      delete holds[key];
      return { item: { key, state: 'dropped' } };
    }
    if (path === 'outbox') {
      const items = (init.body as { items: OutItem[] }).items;
      sent.push(...items);
      return { items: items.map((x) => ({ key: x.key, state: says })) };
    }
    throw new Error('not played: ' + path);
  });
  await refreshWa();
};

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  await db.settings.update('main', { cashStartFils: 100000 });
  resetWaAsks();
  resetMarks();
  sent = [];
  says = 'sent';
  holds = {};
  dropped = [];
  busy = false;
  retried = [];
  unknown = new Set();
  await play();
});
afterEach(() => setWaTransport(undefined));

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const shot = () => new Blob([new Uint8Array([1, 2, 3, uid().charCodeAt(0)])], { type: 'image/png' });
const cash = (fils: number) => db.settings.update('main', { cashStartFils: fils });
const events = async (orderId: string) => (await db.events.where('orderId').equals(orderId).toArray()).filter((e) => e.type.startsWith('buy_')).sort((a, b) => a.at.localeCompare(b.at));
const types = async (orderId: string) => (await events(orderId)).map((e) => e.type);
const code = (e: string, names?: string) => ({ code: e, ...(names ? { params: { names } } : {}) });

/** A job with two parts of one shop: a water pump 210, a thermostat 60 × 2. */
let plates = 12345;
async function buy(type: 'individual' | 'company' = 'individual') {
  const c = await createCustomer({ name: 'Ahmed', phone: '050 123 4567', preferredChannel: 'whatsapp', docLanguage: 'en', type, ...(type === 'company' ? { companyName: 'Fast Rent' } : {}) });
  const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number: String(plates++) }, make: 'Toyota', model: 'Camry', name: c.name, phone: c.phone, docLanguage: 'en', complaint: 'Service', arrivedNow: true });
  const shop = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655', whatsapp: '+971507776655', waBy: 'hand' } as never)) as string;
  const pump = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'WATER PUMP', qty: 1, unitPriceFils: 30000 });
  const thermo = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'THERMOSTAT', qty: 2, unitPriceFils: 9000 });
  const lines = (pumpFils = 21000) => [
    { itemId: pump.id, costFils: pumpFils, supplierId: shop },
    { itemId: thermo.id, costFils: 6000, supplierId: shop },
  ];
  const go = (pay: BuyPay = 'cash', pumpFils = 21000) => orderFromSupplier(o.id, shop, lines(pumpFils).map((l) => ({ itemId: l.itemId, costFils: l.costFils })), { by: 'deliver' }, pay);
  const orders = () => waAsks().filter((a) => a.item.buy?.orderId === o.id);
  return { o, shop, pump, thermo, lines, go, orders, ids: [pump.id, thermo.id] };
}
const state = async (id: string) => (await db.items.get(id))!.approvalState;

describe('the customer → the owner → the shop', () => {
  it('nothing goes to the shop before both said yes; then the order waits in «Проверить и отправить» and the parts are ordered once it went', async () => {
    const { o, lines, go, orders, ids } = await buy();
    await expect(go()).rejects.toMatchObject(code('buyOk.err.client', 'WATER PUMP, THERMOSTAT'));
    // the owner is not asked, and cannot confirm, before the customer
    await expect(confirmByOwner(o.id, { by: 'spoken' }, lines(), 'cash')).rejects.toMatchObject(code('buyOk.err.client'));
    await expect(askOwner(o.id, lines(), 'cash')).rejects.toMatchObject(code('buyOk.err.client'));
    await agreeByClient(o.id, [ids[0]], { by: 'spoken' });
    await expect(go()).rejects.toMatchObject(code('buyOk.err.client', 'THERMOSTAT'));
    await agreeByClient(o.id, ids, { by: 'spoken' });
    await expect(go()).rejects.toMatchObject(code('buyOk.err.owner', 'WATER PUMP, THERMOSTAT'));
    expect(orders()).toHaveLength(0);
    await confirmByOwner(o.id, { by: 'spoken' }, lines(), 'cash');
    await go();
    expect(orders()).toHaveLength(1);
    // the same order prepared again takes the place of the one not sent
    await go();
    expect(orders()).toHaveLength(1);
    await sendAsked(orders());
    expect((await db.items.bulkGet(ids)).map((i) => i!.procurementStatus)).toEqual(['ordered', 'ordered']);
    // ordered: the job has no purchase waiting any more
    expect(openBuyOf((await loadOrderBundle(o.id))!)).toBeUndefined();
  });

  it('dearer, more, or paid another way than the owner confirmed — he is asked again; cheaper, or from another shop — his word holds', async () => {
    const { o, lines, go, ids, pump, thermo } = await buy();
    await agreeByClient(o.id, ids, { by: 'spoken' });
    await confirmByOwner(o.id, { by: 'spoken' }, lines(), 'cash');
    await expect(go('cash', 21100)).rejects.toMatchObject(code('buyOk.err.owner', 'WATER PUMP'));
    await expect(go('card')).rejects.toMatchObject(code('buyOk.err.owner'));
    const other = (await db.suppliers.add({ id: uid(), name: 'Desert', phone: '+971507776600', whatsapp: '+971507776600', waBy: 'hand' } as never)) as string;
    await expect(orderFromSupplier(o.id, other, [{ itemId: pump.id, costFils: 20000 }], { by: 'deliver' }, 'cash')).resolves.toMatchObject({ queued: 1 });
    await expect(go('cash', 19000)).resolves.toMatchObject({ queued: 2 });
    await db.items.update(thermo.id, { qty: 3 });
    await expect(go()).rejects.toMatchObject(code('buyOk.err.owner', 'THERMOSTAT'));
  });

  it('a company is not asked for its consent: the owner’s word is enough', async () => {
    const { o, lines, go, orders, ids } = await buy('company');
    await expect(go()).rejects.toMatchObject(code('buyOk.err.owner'));
    await askOwner(o.id, lines(), 'cash', { to: { chat: 'boss@c.us', name: 'Omar' } });
    expect(waAsks()[0].item.parts[0].text).toContain('Company — no separate consent');
    await confirmByOwner(o.id, { by: 'spoken' }, lines(), 'cash');
    await go();
    expect(orders()).toHaveLength(1);
    // (its lines stay as they were: nobody was asked, nothing is written as agreed)
    expect(await state(ids[0])).toBe('draft');
  });

  it('a part without a price is confirmed by nobody', async () => {
    const { o, lines, ids } = await buy();
    await agreeByClient(o.id, ids, { by: 'spoken' });
    const bare = [lines()[0], { itemId: ids[1], supplierId: 'x' }];
    await expect(askOwner(o.id, bare, 'cash')).rejects.toMatchObject(code('buyOk.err.price', 'THERMOSTAT'));
    await expect(confirmByOwner(o.id, { by: 'spoken' }, bare, 'cash')).rejects.toMatchObject(code('buyOk.err.price'));
    await expect(buyGate(o.id, bare, 'cash')).rejects.toMatchObject(code('buyOk.err.price'));
  });

  it('no WhatsApp of the garage here: nothing is said to be sent — the words and the number; sent by hand — ordered', async () => {
    const { o, lines, go, ids } = await buy();
    await agreeByClient(o.id, ids, { by: 'spoken' });
    await confirmByOwner(o.id, { by: 'spoken' }, lines(), 'cash');
    setWaTransport(undefined);
    const r = await go();
    expect(r.queued).toBe(0);
    expect(r.byHand).toMatchObject({ phone: '971507776655' });
    expect(r.byHand!.text).toContain('1. WATER PUMP — 210.00 AED');
    expect((await db.items.get(ids[0]))!.procurementStatus ?? 'needed').toBe('needed');
    const { undo } = await orderedByHand(r.byHand!);
    expect((await db.items.get(ids[0]))!.procurementStatus).toBe('ordered');
    // the chat opened and nothing sent: to buy again, as it was
    await undo();
    expect(await db.items.get(ids[0])).toMatchObject({ approvalState: 'approved' });
    expect((await db.items.get(ids[0]))!).not.toMatchObject({ procurementStatus: 'ordered' });
    expect((await db.items.get(ids[0]))!.orderedAt).toBeUndefined();
    expect(openBuyOf((await loadOrderBundle(o.id))!)).toMatchObject({ state: 'ok' });
    // a yes taken back meanwhile: not «заказано» by hand either
    await takeBackOk(o.id, buyWords(await events(o.id)).oks.map((x) => x.id));
    await expect(orderedByHand(r.byHand!)).rejects.toMatchObject(code('buyOk.err.owner'));
  });
});

describe('the order between «Заказать» and the shop', () => {
  const ready = async (offerId?: string) => {
    const x = await buy();
    await agreeByClient(x.o.id, x.ids, { by: 'spoken' });
    await confirmByOwner(x.o.id, { by: 'spoken' }, x.lines().map((l, k) => ({ ...l, ...(k ? {} : { offerId }) })), 'cash');
    return x;
  };
  const oks = async (orderId: string) => buyWords(await events(orderId)).oks.map((x) => x.id);

  it('both yeses are asked for again as it is sent: gone since (another device) — nothing goes, the order leaves the list', async () => {
    const { o, go, orders, ids } = await ready();
    await go();
    // (the customer said no on the job itself — the list of this device knows nothing of it)
    await db.items.update(ids[1], { approvalState: 'draft' });
    await expect(sendAsked(orders())).rejects.toMatchObject(code('buyOk.err.client', 'THERMOSTAT'));
    expect([sent.length, orders().length]).toEqual([0, 0]);
    await agreeByClient(o.id, [ids[1]], { by: 'spoken' });
    // a part taken off the job
    await go();
    await db.items.delete(ids[1]);
    await expect(sendAsked(orders())).rejects.toMatchObject(code('buyOk.err.gone'));
    expect([sent.length, orders().length]).toEqual([0, 0]);
  });

  it('the owner’s yes taken back stops an order the server holds; one it sends this moment — said so; one gone — «заказано»', async () => {
    const a = await ready();
    says = 'queued';
    await a.go();
    await sendAsked(a.orders());
    const key = sent[0].key;
    expect(buysGoing()).toEqual(new Set(a.ids));
    // on its way: not offered again, not ordered a second time — from any shop
    expect(openBuyOf((await loadOrderBundle(a.o.id))!)).toBeUndefined();
    await expect(a.go()).rejects.toMatchObject(code('buyOk.err.onWay', 'WATER PUMP, THERMOSTAT'));
    holds[key] = 'queued';
    await takeBackOk(a.o.id, await oks(a.o.id));
    expect(dropped).toEqual([key]);
    expect(buysGoing().size).toBe(0);
    expect((await db.items.get(a.ids[0]))!.procurementStatus ?? 'needed').toBe('needed');

    const b = await ready();
    await b.go();
    await sendAsked(b.orders());
    busy = true;
    await expect(takeBackOk(b.o.id, await oks(b.o.id))).rejects.toMatchObject(code('wa.confirm.notBack'));
    expect(buysGoing()).toEqual(new Set(b.ids));
    busy = false;
    resetMarks();

    const c = await ready();
    await c.go();
    await sendAsked(c.orders());
    holds[sent[sent.length - 1].key] = 'sent';
    dropped = [];
    await takeBackOk(c.o.id, await oks(c.o.id));
    expect(dropped).toEqual([]);
    expect((await db.items.get(c.ids[0]))!.procurementStatus).toBe('ordered');
  });

  it('one part — one order waiting: made again to another shop, the first is gone; the shop’s offer is kept with the owner’s word', async () => {
    const { o, orders, ids, shop } = await ready('genuine-1');
    expect(openBuyOf((await loadOrderBundle(o.id))!)!.lines.map((l) => l.offerId)).toEqual(['genuine-1', undefined]);
    await orderFromSupplier(o.id, shop, [{ itemId: ids[0], costFils: 21000 }], { by: 'deliver' }, 'cash');
    const other = (await db.suppliers.add({ id: uid(), name: 'Desert', phone: '+971507776600', whatsapp: '+971507776600', waBy: 'hand' } as never)) as string;
    await orderFromSupplier(o.id, other, [{ itemId: ids[0], costFils: 21000 }], { by: 'deliver' }, 'cash');
    expect(orders().map((x) => x.item.buy!.supplierId)).toEqual([other]);
  });

  it('some of the parts ordered anew — of a shop, or two: the order prepared before is gone whole, nothing is bought twice', async () => {
    const { o, orders, ids, shop, go } = await ready();
    const other = (await db.suppliers.add({ id: uid(), name: 'Desert', phone: '+971507776600', whatsapp: '+971507776600', waBy: 'hand' } as never)) as string;
    await go();
    await orderFromSupplier(o.id, other, [{ itemId: ids[0], costFils: 21000 }], { by: 'deliver' }, 'cash');
    await orderFromSupplier(o.id, shop, [{ itemId: ids[1], costFils: 6000 }], { by: 'deliver' }, 'cash');
    expect(orders().map((x) => [x.item.buy!.supplierId, x.item.buy!.lines.map((l) => l.itemId)])).toEqual([[other, [ids[0]]], [shop, [ids[1]]]]);
  });

  it('its parts bought meanwhile another way — the order still waiting does not go; a second one on purpose does', async () => {
    const { o, orders, ids, shop, go } = await ready();
    await go();
    await db.items.update(ids[0], { procurementStatus: 'received' });
    await expect(sendAsked(orders())).rejects.toMatchObject(code('buyOk.err.bought', 'WATER PUMP'));
    expect([sent.length, orders().length]).toEqual([0, 0]);
    await orderFromSupplier(o.id, shop, [{ itemId: ids[0], costFils: 21000 }], { by: 'deliver' }, 'cash');
    await sendAsked(orders());
    expect(sent).toHaveLength(1);
  });

  it('one that did not go: «Повторить» only while it stands; ordered elsewhere — its red row is gone', async () => {
    const a = await ready();
    says = 'failed';
    await a.go();
    await sendAsked(a.orders());
    expect(notGone(a.o.id)).toHaveLength(1);
    await dropLine(a.ids[0]);
    await expect(retrySend(sent[0].key)).rejects.toMatchObject(code('buyOk.err.gone'));
    expect([retried.length, notGone(a.o.id).length]).toEqual([0, 0]);

    const b = await ready();
    await b.go();
    await sendAsked(b.orders());
    const key = sent[1].key;
    await retrySend(key);
    expect(retried).toEqual([key]);
    // taken off the queue on another device: the server does not know it — handed over anew
    await settleMarks([{ key, state: 'none' }]);
    unknown.add(key);
    says = 'queued';
    await retrySend(key);
    expect(sent.filter((x) => x.key === key)).toHaveLength(2);
    expect(buysGoing()).toEqual(new Set(b.ids));
    // …and ordered from another shop while the first could not go
    await settleMarks([{ key, state: 'failed', error: 'not on WhatsApp' }]);
    const other = (await db.suppliers.add({ id: uid(), name: 'Desert', phone: '+971507776600', whatsapp: '+971507776600', waBy: 'hand' } as never)) as string;
    await orderFromSupplier(b.o.id, other, [{ itemId: b.ids[0], costFils: 21000 }], { by: 'deliver' }, 'cash');
    expect(notGone(b.o.id)).toHaveLength(0);
  });

  it('taken off the server’s queue while this device was not listening: not «on its way» for good', async () => {
    const { go, orders, ids } = await ready();
    says = 'queued';
    await go();
    await sendAsked(orders());
    expect(buysGoing()).toEqual(new Set(ids));
    await settleMarks([{ key: sent[0].key, state: 'none' }]);
    expect(buysGoing().size).toBe(0);
    await expect(go()).resolves.toMatchObject({ queued: 2 });
  });

  it('the customer’s «no» on the line itself stops the order the server holds — from another device too; agreed anew — not', async () => {
    startBuyWatch();
    const heard: unknown[] = [];
    const stop = onOrdersStopped((r) => heard.push(r));
    try {
      const a = await ready();
      says = 'queued';
      await a.go();
      await sendAsked(a.orders());
      const key = sent[0].key;
      holds[key] = 'queued';
      // told a new price and agreed to it in person: his yes holds
      await repriceLine(a.ids[0], 31000);
      await wait(700);
      expect([dropped, heard]).toEqual([[], []]);
      await dropLine(a.ids[0]);
      await vi.waitFor(() => expect(dropped).toEqual([key]), 3000);
      await vi.waitFor(() => expect(heard).toEqual([{ stopped: 1 }]), 3000);
      expect(buysGoing().size).toBe(0);

      // the order handed over by the phone (its marks are there), the line refused on the computer
      const b = await ready();
      await b.go();
      await sendAsked(b.orders());
      const far = sent[sent.length - 1].key;
      delete holds[key];
      holds[far] = 'queued';
      resetMarks();
      await expect(b.go()).rejects.toMatchObject(code('buyOk.err.onWay', 'WATER PUMP, THERMOSTAT'));
      await dropLine(b.ids[1]);
      await vi.waitFor(() => expect(dropped).toEqual([key, far]), 3000);
    } finally {
      stop();
    }
  });

  it('no connection to stop it: his word stays to be taken back again, and the second time it is', async () => {
    const { o, go, orders } = await ready();
    says = 'queued';
    await go();
    await sendAsked(orders());
    holds[sent[0].key] = 'queued';
    busy = true;
    await expect(takeBackOk(o.id, await oks(o.id))).rejects.toMatchObject(code('wa.confirm.notBack'));
    expect(await types(o.id)).not.toContain('buy_ok_off');
    busy = false;
    await takeBackOk(o.id, await oks(o.id));
    expect(dropped).toEqual([sent[0].key]);
    expect(await types(o.id)).toContain('buy_ok_off');
  });

  it('he said yes aloud while the question still waited on the server — it does not go any more', async () => {
    const { o, lines, ids } = await buy();
    await agreeByClient(o.id, ids, { by: 'spoken' });
    await askOwner(o.id, lines(), 'cash', { to: { chat: 'boss@c.us', name: 'Omar' } });
    says = 'queued';
    await sendAsked(waAsks().filter((a) => a.item.ownerBuy));
    holds[sent[0].key] = 'queued';
    await confirmByOwner(o.id, { by: 'spoken' }, lines(), 'cash');
    await vi.waitFor(() => expect(dropped).toEqual([sent[0].key]));
    await vi.waitFor(() => expect(ownerAskOnWay(o.id)).toBeUndefined());
    expect(await types(o.id)).toEqual(['buy_ok']);
  });

  it('an order’s key says its parts within what the server takes', () => {
    const id = () => crypto.randomUUID();
    const [job, shop] = [id(), id()];
    for (const n of [1, 5, 14, 40]) {
      const key = buyKey(job, shop, Array.from({ length: n }, id));
      expect(key).toMatch(/^[A-Za-z0-9:._@-]{3,200}$/);
      expect(key.startsWith(`buy:${job}:${shop}:`)).toBe(true);
    }
  });

  it('agreed aloud before any quote: the first quote he gets is his first, not «updated … v2»', async () => {
    const { o, ids } = await buy();
    await agreeByClient(o.id, [ids[0]], { by: 'spoken' });
    const v = await sendVersion(o.id, { via: 'whatsapp' });
    expect([v.number, v.first]).toEqual([2, true]);
    const { customer, order, vehicle } = (await loadOrderBundle(o.id))!;
    const ctx = { customer, order, vehicle, garageName: 'Garage' };
    expect(versionMessage(ctx, v)).toContain('Quotation for');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FAN BELT', qty: 1, unitPriceFils: 5000 });
    const next = await sendVersion(o.id, { via: 'whatsapp' });
    expect(next.first).toBeUndefined();
    expect(versionMessage(ctx, next)).toContain('Updated quotation');
  });
});

describe('asking the owner', () => {
  it('through «Проверить и отправить» to the boss’s chat; «asked» is written only once it went', async () => {
    const { o, lines, ids } = await buy();
    await agreeByClient(o.id, ids, { by: 'spoken' });
    await expect(askOwner(o.id, lines(), 'cash')).rejects.toMatchObject(code('buyOk.err.noOwner'));
    await saveWaAuto('boss', { to: { chat: 'boss@c.us', name: 'Omar' }, on: false });
    expect(await askOwner(o.id, lines(), 'cash')).toMatchObject({ state: 'confirm' });
    expect(ownerAskOnWay(o.id)?.state).toBe('review');
    // asked again before it went: one question, the newer
    await askOwner(o.id, lines(20000), 'cash');
    const asks = waAsks().filter((a) => a.item.ownerBuy);
    expect(asks).toHaveLength(1);
    expect(asks[0].item.chat).toBe('boss@c.us');
    const text = asks[0].item.parts[0].text ?? '';
    expect(text).toContain('*Parts to buy — please confirm*');
    expect(text).toContain('*Noor Parts*\n1. WATER PUMP — 200.00 AED\n2. THERMOSTAT × 2 — 60.00 AED each = 120.00 AED');
    expect(text).toContain('Total: 320.00 + VAT 16.00 = *336.00 AED*');
    expect(text).toMatch(/Customer agreed · \d\d\/\d\d\/\d{4} \d\d:\d\d · in person/);
    expect(text).toContain('Payment: cash (in the till 1,000.00 AED)');
    // never what the customer pays
    expect(text).not.toMatch(/300\.00|315\.00|90\.00|189\.00/);
    says = 'queued';
    await sendAsked(asks);
    expect((sent[0] as { ownerBuy?: unknown }).ownerBuy).toBeUndefined();
    // handed to the server is not «went»
    expect(await types(o.id)).toEqual([]);
    expect(ownerAskOnWay(o.id)?.state).toBe('going');
    await settleMarks([{ key: sent[0].key, state: 'failed', error: 'not on WhatsApp' }]);
    expect(ownerAskOnWay(o.id)?.state).toBe('failed');
    expect(notGone(o.id)).toHaveLength(1);
    expect(await types(o.id)).toEqual([]);
    await settleMarks([{ key: sent[0].key, state: 'sent' }]);
    expect(await types(o.id)).toEqual(['buy_asked']);
    expect(ownerAskOnWay(o.id)).toBeUndefined();
    const open = openBuyOf((await loadOrderBundle(o.id))!)!;
    expect(open).toMatchObject({ state: 'asked', pay: 'cash', sumFils: 33600, cashFils: 100000 });
    expect(open.lines.map((l) => [l.itemId, l.qty, l.costFils])).toEqual([
      [ids[0], 1, 20000],
      [ids[1], 2, 6000],
    ]);
  });

  it('the cash is short — said by itself, cash cannot be asked for or confirmed', async () => {
    const { o, lines, ids } = await buy();
    await agreeByClient(o.id, ids, { by: 'spoken' });
    await cash(12000);
    await expect(askOwner(o.id, lines(), 'cash')).rejects.toMatchObject(code('buyOk.err.cash'));
    await expect(confirmByOwner(o.id, { by: 'spoken' }, lines(), 'cash')).rejects.toMatchObject(code('buyOk.err.cash'));
    const r = await askOwner(o.id, lines(), 'card', { to: { chat: 'b@c.us', name: 'Omar' } });
    // 330 + 5 % = 346.50 against 120
    expect(r.text).toContain('Cash in the till 120.00 AED — not enough, short 226.50 AED. Card payment only.');
  });

  it('shared or copied by the manager himself — asked at that moment', async () => {
    const { o, lines, ids } = await buy();
    await agreeByClient(o.id, ids, { by: 'spoken' });
    setWaTransport(undefined);
    expect(await askOwner(o.id, lines(), 'card', { to: { chat: 'b@c.us', name: 'Omar' } })).toMatchObject({ state: 'none' });
    expect(await types(o.id)).toEqual([]);
    expect((await askOwner(o.id, lines(), 'card', { share: true })).state).toBe('shared');
    expect((await events(o.id))[0]).toMatchObject({ type: 'buy_asked', payload: { via: 'share', pay: 'card' } });
  });
});

describe('the owner’s yes', () => {
  it('a screenshot kept with the job — not a paper to scan, not in the job’s gallery; the time is the record’s own', async () => {
    const { o, lines, ids } = await buy();
    await agreeByClient(o.id, ids, { by: 'spoken' });
    await expect(confirmByOwner(o.id, { by: 'shot' }, lines(), 'cash')).rejects.toMatchObject(code('buyOk.err.noShot'));
    await confirmByOwner(o.id, { by: 'shot', files: [shot(), shot()] }, lines(), 'cash');
    const b = (await loadOrderBundle(o.id))!;
    const step = ownerStep(lines().map((l, k) => ({ ...l, qty: k + 1 })), 'cash', buyWords(b.events));
    expect(step).toMatchObject({ state: 'ok', by: 'shot' });
    expect(step.mediaIds).toHaveLength(2);
    const kept = b.media.filter((m) => m.slot === 'buyOwnerOk');
    expect(kept.map((m) => [m.ownerType, m.kind, !!m.locked])).toEqual([
      ['order', 'photo', false],
      ['order', 'photo', false],
    ]);
    expect(jobGallery({ media: b.media, notes: [], items: b.items, marks: [], lang: 'en' })).toEqual([]);
    expect(await db.media.where('ownerId').anyOf(step.mediaIds).count()).toBe(0);
  });

  it('two taps at once are one record; «Отменить» — a record of its own, and the orders not sent yet are dropped', async () => {
    const { o, lines, go, orders, ids } = await buy();
    await agreeByClient(o.id, ids, { by: 'spoken' });
    await saveWaAuto('boss', { to: { chat: 'boss@c.us', name: 'Omar' }, on: false });
    await askOwner(o.id, lines(), 'cash');
    const [a, b] = await Promise.all([confirmByOwner(o.id, { by: 'spoken' }, lines(), 'cash'), confirmByOwner(o.id, { by: 'spoken' }, lines(), 'cash')]);
    expect(b.id).toBe(a.id);
    expect(await types(o.id)).toEqual(['buy_ok']);
    // he answered: the question still waiting to be sent is not needed
    expect(waAsks().filter((x) => x.item.ownerBuy)).toHaveLength(0);
    await go();
    expect(orders()).toHaveLength(1);
    await a.undo();
    expect(await types(o.id)).toEqual(['buy_ok', 'buy_ok_off']);
    expect(orders()).toHaveLength(0);
    await expect(go()).rejects.toMatchObject(code('buyOk.err.owner'));
    // taken back once: the second time nothing more is written
    expect(await takeBackOk(o.id, [a.id])).toBe(0);
    expect(await types(o.id)).toHaveLength(2);
  });

  it('a locked job is not touched', async () => {
    const { o, lines, ids } = await buy();
    await agreeByClient(o.id, ids, { by: 'spoken' });
    await lockOrder(o.id);
    await expect(confirmByOwner(o.id, { by: 'spoken' }, lines(), 'cash')).rejects.toMatchObject(code('lock.on'));
    await expect(agreeByClient(o.id, ids, { by: 'spoken' })).rejects.toMatchObject(code('lock.on'));
    await expect(askOwner(o.id, lines(), 'cash')).rejects.toMatchObject(code('lock.on'));
  });
});

describe('the customer’s yes', () => {
  it('only these parts: a draft by a version of only it — answered, not «sent»; one waiting — by its own quote', async () => {
    const { o, pump, thermo, ids } = await buy();
    await sendVersion(o.id, { via: 'whatsapp' });
    const later = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'RADIATOR CAP', qty: 1, unitPriceFils: 5000 });
    const other = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'WIPER BLADES', qty: 1, unitPriceFils: 5000 });
    const yes = await agreeByClient(o.id, [pump.id, later.id], { by: 'shot', files: [shot()] });
    expect([...yes.itemIds].sort()).toEqual([pump.id, later.id].sort());
    expect([await state(pump.id), await state(thermo.id), await state(later.id), await state(other.id)]).toEqual(['approved', 'pending', 'approved', 'draft']);
    const versions = (await db.versions.where('orderId').equals(o.id).toArray()).sort((a, b) => a.number - b.number);
    expect(versions.map((v) => [v.number, v.status, v.items.length])).toEqual([
      [1, 'sent', 2],
      [2, 'answered', 1],
    ]);
    const decisions = await db.decisions.where('orderId').equals(o.id).toArray();
    expect(decisions.map((d) => [d.itemId, d.versionId, d.via, d.note]).sort()).toEqual([[pump.id, versions[0].id, 'messenger', 'Screenshot'], [later.id, versions[1].id, 'messenger', 'Screenshot']].sort());
    const b = (await loadOrderBundle(o.id))!;
    const step = (list: string[]) => clientStep({ items: b.items.filter((i) => list.includes(i.id)), consent: 'ask', decisions: b.decisions, versions: b.versions, words: buyWords(b.events) });
    expect(step([pump.id, later.id])).toMatchObject({ state: 'ok', how: 'shot' });
    expect(step([pump.id]).mediaIds).toHaveLength(1);
    expect(step(ids)).toMatchObject({ state: 'asked', left: [thermo.id] });
    // «Отменить»: those are drafts again; the records stay
    await yes.undo();
    expect([await state(pump.id), await state(later.id)]).toEqual(['draft', 'draft']);
    expect(await db.decisions.where('orderId').equals(o.id).count()).toBe(2);
  });

  it('taken back later — the order of the parts not sent yet is dropped, and the shop waits for the customer again', async () => {
    const { o, lines, go, orders, ids } = await buy();
    await agreeByClient(o.id, ids, { by: 'spoken' });
    await confirmByOwner(o.id, { by: 'spoken' }, lines(), 'cash');
    await go();
    expect(await takeBackClient(o.id, [ids[1]])).toBe(1);
    expect(orders()).toHaveLength(0);
    await expect(go()).rejects.toMatchObject(code('buyOk.err.client', 'THERMOSTAT'));
    // agreed again: the owner's word about the same parts still holds
    await agreeByClient(o.id, ids, { by: 'spoken' });
    await expect(go()).resolves.toMatchObject({ queued: 2 });
  });

  it('with the invoice out nothing is agreed or taken back this way', async () => {
    const { o, ids } = await buy();
    await quickInvoice(o.id);
    await expect(agreeByClient(o.id, ids, { by: 'shot', files: [shot()] })).rejects.toMatchObject(code('err.invoiceExists'));
    // (nor is its screenshot left behind)
    expect((await loadOrderBundle(o.id))!.media.filter((m) => m.slot === 'buyClientOk')).toEqual([]);
  });
});

describe('kept for the day somebody disagrees', () => {
  it('the job’s history says each step — who, how, when; the customer’s screenshot is one row with his yes', async () => {
    const { o, lines, ids } = await buy();
    await agreeByClient(o.id, ids, { by: 'shot', files: [shot()] });
    await askOwner(o.id, lines(), 'cash', { share: true });
    const ok = await confirmByOwner(o.id, { by: 'shot', files: [shot()] }, lines(), 'cash');
    await ok.undo();
    const b = (await loadOrderBundle(o.id))!;
    const h = buildHistory({ ...b, consent: 'ask' }).filter((e) => /^buy|^agreed/.test(e.what));
    expect(h.map((e) => e.what)).toEqual(['buyClient', 'buyAsked', 'buyOk', 'buyOkOff']);
    expect(h[0]).toMatchObject({ names: ['WATER PUMP', 'THERMOSTAT'] });
    expect(h[0].mediaIds).toHaveLength(1);
    expect(h[1]).toMatchObject({ count: 2, fils: 34650, word: 'cash' });
    expect(h[2]).toMatchObject({ via: 'shot', fils: 34650, word: 'cash' });
    expect(h[2].mediaIds).toHaveLength(1);
  });

  it('a job deleted and restored — with its confirmations and their screenshots', async () => {
    const { o, lines, ids } = await buy();
    await agreeByClient(o.id, ids, { by: 'shot', files: [shot()] });
    await confirmByOwner(o.id, { by: 'shot', files: [shot()] }, lines(), 'cash');
    const was = await events(o.id);
    const media = (await loadOrderBundle(o.id))!.media.map((m) => m.id).sort();
    expect(media).toHaveLength(2);
    const gone = await deleteJob(o.id, { withRecords: true });
    expect(await db.events.where('orderId').equals(o.id).count()).toBe(0);
    expect((await db.media.bulkGet(media)).filter(Boolean)).toHaveLength(0);
    await restoreJob(gone);
    // (written again: only the sync's own mark is new)
    const plain = (list: Awaited<ReturnType<typeof events>>) => list.map(({ id, at, type, payload }) => ({ id, at, type, payload }));
    expect(plain(await events(o.id))).toEqual(plain(was));
    expect((await loadOrderBundle(o.id))!.media.map((m) => m.id).sort()).toEqual(media);
    await expect(buyGate(o.id, lines(), 'cash')).resolves.toBeUndefined();
  });

  it('nothing waits in the review of its own: every message is by a tap', async () => {
    const { o, ids } = await buy();
    await agreeByClient(o.id, ids, { by: 'spoken' });
    expect(waAsks()).toEqual([]);
  });
});

describe('beside the rest of the app (the merge with v1.110)', () => {
  it('a job made by the AI, its purchase asked of the owner or confirmed: «Отменить» of its card asks first, nothing is deleted', async () => {
    // (a company is not asked: its lines are drafts still — nothing on them says the owner knows)
    const { o, lines } = await buy('company');
    const made = await madeJob(o.id);
    await confirmByOwner(o.id, { by: 'spoken' }, lines(), 'cash');
    expect(await undoMade(made)).toEqual({ ask: { id: o.id, number: o.number } });
    expect(await db.orders.get(o.id)).toBeTruthy();
  });

  it('the groups that went to the customer were his first quote: what goes after them is an update', async () => {
    const { o, ids } = await buy();
    const g = await addLineGroup(o.id, 'choice');
    await markGroupsSent(o.id, [g.id]);
    await agreeByClient(o.id, ids, { by: 'spoken' });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FAN BELT', qty: 1, unitPriceFils: 9000 });
    expect((await sendVersion(o.id, { via: 'whatsapp' })).first).toBeUndefined();
  });
});
