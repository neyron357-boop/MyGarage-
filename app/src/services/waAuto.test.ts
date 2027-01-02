import { askedOtherwise } from '../domain/askedName';
import { shopAsksNow } from '../domain/shopNow';
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { muteLocalWrites } from '../db/syncHooks';
import type { Order, OrderItem } from '../domain/types';
import { createCustomer } from './customers';
import { addItem, updateItem } from './estimate';
import { setAiTransport } from './ai';
import { approveAll, editInvoice, repriceLine } from './flow';
import { addLineGroup, draftToJob } from './lineGroups';
import { addMedia } from './media';
import { addExpense, addPayment, quickInvoice } from './money';
import { checkIn } from './orders';
import { ensureSeed } from './seed';
import { askSuppliers, readReplies, recordLinkAsk, resetWaReplies } from './waAsk';
import { saveWaAuto, sendAsked, sendAskedAt, sendClientReport, expenseTold, expenseToldAt, sendExpenseToBoss, sendWorkReport, setCustomerGroup, setWaAutoDelays, startWaAuto, unsendAsked } from './waAuto';
import { payDebtTo } from './debtPay';
import { setOwedTo } from './lenders';
import { removeEntry, updateEntry } from './entries';
import { updateExpense } from './ledger';
import type { OutItem } from './waOutbox';
import { askToSend, forgetAsks, resetWaAsks, setAskWay, waAsks } from './waConfirm';
import { notGone, settleMarks } from './waSentMarks';
import { SyncError } from './sync/api';
import { loadChats, refreshWa, setWaTransport, waStore, type WaCallInit } from './whatsapp';
import type { WaMessage } from '../domain/whatsapp';
import { setNewsTransport, type NewsItem } from './news';
import { tFor } from '../i18n';
import { pricesNews } from './newsWatch';
import { askAbout, autopilotOf, lineAsks, quoteOut } from './autopilot';
import { waAutoOf } from '../domain/waAuto';
import { getSettings, saveSettings } from './settings';
import { notifyOf } from '../domain/notify';

/*
 * What the garage's WhatsApp says by itself (v0.79), with the server's part played here: what is handed over to its
 * outbox — to whom, under which key, with which words and files. Nothing reaches WhatsApp.
 */

// In the app the fonts are bundled files (Vite "?url"); here they are read from disk (the expense's file, v1.68).
const fontDir = decodeURIComponent(new URL('../pdf/fonts/', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
vi.mock('../pdf/fonts/Tinos-Regular.ttf?url', () => ({ default: fontDir + 'Tinos-Regular.ttf' }));
vi.mock('../pdf/fonts/Tinos-Bold.ttf?url', () => ({ default: fontDir + 'Tinos-Bold.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Regular.ttf?url', () => ({ default: fontDir + 'MarkaziText-Regular.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Bold.ttf?url', () => ({ default: fontDir + 'MarkaziText-Bold.ttf' }));

const WORK = { chat: '120363000000000001@g.us', name: 'Garage team' };
const BOSS = { chat: '971500000009@c.us', name: 'Boss' };
const WASH = { chat: '120363000000000002@g.us', name: 'Wash' };
const COMPANY = { chat: '120363000000000003@g.us', name: 'ABC Transport — cars' };

let out: OutItem[] = [];
let chatMsgs: Record<string, WaMessage[]> = {};
/** The person taps «Отправить» on whatever is prepared (v0.85: nothing goes by itself); off — the gate itself is looked at. */
let tapping = true;
const wait = async (until: () => boolean, ms = 4000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (tapping && waAsks().length) await sendAsked(waAsks());
    if (until() || Date.now() >= end) return;
    await new Promise((r) => setTimeout(r, 20));
  }
};
const keyed = (prefix: string) => out.filter((x) => x.key.startsWith(prefix));
/** «Отправить» tapped on what is waiting. */
const tap = () => sendAsked(waAsks());

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  out = [];
  chatMsgs = {};
  tapping = true;
  resetWaAsks();
  resetWaReplies();
  setWaTransport(async (path: string, init: WaCallInit) => {
    if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
    if (path === 'chats') return { chats: [{ id: '55512345678901@lid', name: 'Noor Parts', group: false, phone: '971507776655', unread: 0, t: 1, archived: false, pinned: false, muted: false, self: false, last: null }], total: 1, unread: 0 };
    if (path === 'outbox') {
      const items = (init.body as { items: OutItem[] }).items;
      // v1.18.7: the played server sends at once — what a message means is written when it says «sent» (waSentMarks.ts).
      const res = items.map((x) => ({ key: x.key, state: 'sent' }));
      for (const x of items) if (!out.some((o) => o.key === x.key)) out.push(x);
      return { items: res };
    }
    if (path === 'messages') return { messages: chatMsgs[init.query!.chat] ?? [], more: false };
    if (path === 'number') return { ok: true, chat: '55512345678901@lid' };
    throw new Error(`not played: ${path}`);
  });
  await refreshWa();
  setWaAutoDelays({ agree: 30, checkin: 30, cover: 30, ready: 30, wash: 30 });
  startWaAuto();
});

const job = async (opts: { company?: boolean } = {}) => {
  const c = await createCustomer({ name: 'Ahmed', phone: '050 123 4567', preferredChannel: 'whatsapp', docLanguage: 'en', type: opts.company ? 'company' : 'individual', companyName: opts.company ? 'ABC Transport' : undefined });
  const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number: '12345' }, make: 'Toyota', model: 'Hiace', name: c.name, phone: c.phone, docLanguage: 'en', complaint: 'Noise', arrivedNow: true });
  return { c, o };
};
const photo = (vehicleId: string) => addMedia({ ownerType: 'vehicle', ownerId: vehicleId, slot: 'cover', file: new Blob([new Uint8Array(4000)], { type: 'image/jpeg' }), compress: false });

describe('the boss', () => {
  beforeEach(() => saveWaAuto('boss', { to: BOSS, pdf: false }));

  it('an invoice, a payment, an expense — each once, under its own key', async () => {
    const { o } = await job();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Brake pads', unitPriceFils: 40000 });
    await approveAll(o.id);
    const inv = await quickInvoice(o.id);
    await addPayment(o.id, { kind: 'payment', method: 'cash', amountFils: 20000 });
    const cat = (await db.expenseCategories.toArray()).find((x) => x.code === 'parts')!;
    await addExpense({ date: '2026-11-24', categoryId: cat.id, amountFils: 12000, vatFils: 0, vendor: 'Al Noor Auto', method: 'cash', orderId: o.id });
    await wait(() => keyed('boss:').length >= 4);
    const boss = keyed('boss:');
    expect(boss.map((x) => x.key.split(':')[1]).sort()).toEqual(['estimate', 'expense', 'invoice', 'payment']);
    expect(boss.every((x) => x.chat === BOSS.chat)).toBe(true);
    const invoice = boss.find((x) => x.key === `boss:invoice:${inv.id}`)!;
    expect(invoice.parts[0].text).toContain(`Invoice ${inv.number}* · 420.00 AED`);
    const pay = boss.find((x) => x.key.startsWith('boss:payment:'))!;
    expect(pay.parts[0].text).toContain('Payment received* · 200.00 AED · Cash');
    expect(pay.parts[0].text).toContain('Still due: 220.00 AED');
    expect(boss.find((x) => x.key.startsWith('boss:expense:'))!.parts[0].text).toContain('120.00 AED · Cash');
  });

  it('v1.107: an invoice changed in place — said as a change, its total before and now, one message with its PDF', async () => {
    const { o } = await job();
    const line = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Brake pads', unitPriceFils: 40000 });
    await approveAll(o.id);
    const inv = await quickInvoice(o.id);
    await wait(() => keyed('boss:invoice').length === 1);
    await editInvoice(o.id);
    await repriceLine(line.id, 50000);
    await quickInvoice(o.id);
    await wait(() => keyed('boss:invoice').length === 2);
    const changed = keyed('boss:invoice').find((x) => x.key === `boss:invoice:${inv.id}:1`)!;
    expect(changed.parts.map((p) => p.text ?? p.caption).join(' ')).toContain(`Invoice ${inv.number}* · changed: 420.00 AED → 500.00 AED`);
  });

  it('v0.81: a scanned receipt goes to the boss by hand only, once its job is picked — the expense, its positions and photo, that job', async () => {
    const { o } = await job();
    const cat = (await db.expenseCategories.toArray()).find((x) => x.code === 'parts')!;
    const receipt = new Blob([new Uint8Array(3000)], { type: 'image/jpeg' });
    const e = await addExpense({ date: '2026-11-24', categoryId: cat.id, amountFils: 36750, vatFils: 1750, vendor: 'Gulf Star Auto Parts', method: 'cash', lines: [{ name: 'BRAKE PADS REAR', qty: 2 }, { name: 'WHEEL BEARING', qty: 1 }], receipt, scanned: true, overLimitComment: 'receipt' });
    await new Promise((r) => setTimeout(r, 300));
    // Scanned: not heard by itself — and not sent before a job is picked.
    expect(keyed('boss:expense:')).toEqual([]);
    await expect(sendExpenseToBoss(e.id)).rejects.toThrow();
    // The job picked by hand: one tap sends it — even with the boss's own reports off.
    await saveWaAuto('boss', { on: false });
    await updateExpense(e.id, { orderId: o.id, vehicleId: o.vehicleId, customerId: o.customerId });
    await sendExpenseToBoss(e.id);
    await tap();
    const sent = keyed('boss:expense:');
    expect(sent.map((x) => [x.key, x.chat])).toEqual([[expect.stringMatching(new RegExp(`^boss:expense:${e.id}:${o.id}:\\w+$`)), BOSS.chat]]);
    const text = sent[0].parts[0].text!;
    expect(text).toContain('367.50 AED · Cash');
    expect(text).toContain(`Job #${o.number}`);
    expect(text).toContain('Customer: Ahmed');
    expect(text).toContain('1. BRAKE PADS REAR × 2');
    expect(text).toContain('2. WHEEL BEARING');
    expect(sent[0].parts.some((p) => !!p.media)).toBe(true);
    expect((await db.expenses.get(e.id))!.toBoss?.orderId).toBe(o.id);
  });

  it('v1.110: an expense corrected after the owner was told goes to him again, said as a change; not corrected — a plain repeat', async () => {
    const { o } = await job();
    const cat = (await db.expenseCategories.toArray()).find((x) => x.code === 'parts')!;
    const e = await addExpense({ date: '2026-11-24', categoryId: cat.id, amountFils: 48000, vatFils: 0, vendor: 'Gulf Star Auto Parts', method: 'cash', scanned: true, overLimitComment: 'receipt' });
    await updateExpense(e.id, { orderId: o.id, vehicleId: o.vehicleId, customerId: o.customerId });
    expect(await expenseTold(e.id)).toBe('no');
    await sendExpenseToBoss(e.id);
    await tap();
    expect(await expenseTold(e.id)).toBe('told');
    await updateEntry({ source: 'expense', id: e.id }, { amountFils: 52000 });
    expect(await expenseTold(e.id)).toBe('changed');
    await sendExpenseToBoss(e.id);
    await tap();
    const sent = keyed('boss:expense:');
    expect(sent.length).toBe(2);
    expect(sent[1].parts[0].text).toContain('*Expense* · changed: 480.00 AED → 520.00 AED · Cash');
    expect(await expenseTold(e.id)).toBe('told');
    // Asked for once more with nothing new: it really goes, not «sent» over nothing — and is not called a change.
    await sendExpenseToBoss(e.id);
    await tap();
    expect(keyed('boss:expense:').length).toBe(3);
    expect(keyed('boss:expense:')[2].parts[0].text).toContain('*Expense* · 520.00 AED');
  });

  it('v1.110: an expense in parts — its button and its sending work from either part, told once', async () => {
    const { o } = await job();
    const cat = (await db.expenseCategories.toArray()).find((x) => x.code === 'parts')!;
    await saveWaAuto('boss', { on: false });
    const e = await addExpense({ date: '2026-11-24', categoryId: cat.id, amountFils: 50000, vatFils: 0, vendor: 'Gulf Star Auto Parts', method: 'cash', orderId: o.id, overLimitComment: 'receipt', parts: [{ method: 'cash', amountFils: 20000 }, { method: 'card', amountFils: 30000 }] });
    const parts = (await db.expenses.toArray()).filter((x) => x.splitId && x.splitId === e.splitId);
    expect(parts).toHaveLength(2);
    expect(await expenseTold(parts[0].id)).toBe('no');
    await sendExpenseToBoss(parts[1].id);
    await tap();
    for (const p of parts) expect([await expenseTold(p.id), !!(await expenseToldAt(p.id))]).toEqual(['told', true]);
    expect(keyed('boss:expense:').at(-1)!.parts[0].text).toContain('500.00 AED');
    // the part it was sent from deleted: the new sum really goes, said as a change
    await removeEntry({ source: 'expense', id: parts[1].id });
    expect(await expenseTold(parts[0].id)).toBe('changed');
    await sendExpenseToBoss(parts[0].id);
    await tap();
    expect(keyed('boss:expense:').at(-1)!.parts[0].text).toMatch(/changed: 500\.00 AED → \d+\.00 AED/);
  });

  it('v1.110: one the owner was told of by itself, corrected — the button says so and it goes as a change', async () => {
    const { o } = await job();
    const cat = (await db.expenseCategories.toArray()).find((x) => x.code === 'parts')!;
    const e = await addExpense({ date: '2026-11-24', categoryId: cat.id, amountFils: 12000, vatFils: 0, vendor: 'Al Noor Auto', method: 'cash', orderId: o.id });
    await wait(() => keyed('boss:expense:').length > 0);
    expect(await expenseTold(e.id)).toBe('told');
    await updateEntry({ source: 'expense', id: e.id }, { amountFils: 15000 });
    expect(await expenseTold(e.id)).toBe('changed');
    await sendExpenseToBoss(e.id);
    await tap();
    expect(keyed('boss:expense:').at(-1)!.parts[0].text).toContain('changed: 120.00 AED → 150.00 AED');
  });

  it('v1.110: corrected while the first still waits in the review — one message, with the new sum', async () => {
    const { o } = await job();
    const cat = (await db.expenseCategories.toArray()).find((x) => x.code === 'parts')!;
    const e = await addExpense({ date: '2026-11-24', categoryId: cat.id, amountFils: 48000, vatFils: 0, vendor: 'Gulf Star Auto Parts', method: 'cash', scanned: true, overLimitComment: 'receipt' });
    await updateExpense(e.id, { orderId: o.id, vehicleId: o.vehicleId, customerId: o.customerId });
    await sendExpenseToBoss(e.id);
    await updateEntry({ source: 'expense', id: e.id }, { amountFils: 52000 });
    await sendExpenseToBoss(e.id);
    expect(waAsks().length).toBe(1);
    expect(waAsks()[0].item.parts[0].text).toContain('*Expense* · 520.00 AED');
  });

  it('v1.110: who paid with his own money and what to return him; a debt paid to a man is not that', async () => {
    const { o } = await job();
    const cat = (await db.expenseCategories.toArray()).find((x) => x.code === 'parts')!;
    await addExpense({ date: '2026-11-24', categoryId: cat.id, amountFils: 48000, vatFils: 0, vendor: 'Al Noor Auto', method: 'credit', orderId: o.id, owedTo: { kind: 'new', name: 'Omar' } });
    await wait(() => keyed('boss:expense:').length > 0);
    const text = keyed('boss:expense:')[0].parts[0].text!;
    expect(text).toContain('Paid by Omar with own money. To be returned: 480.00 AED');
    // Paid in parts: only the part he paid is his.
    await addExpense({ date: '2026-11-24', categoryId: cat.id, amountFils: 50000, vatFils: 0, vendor: 'Al Noor Auto', method: 'cash', orderId: o.id, owedTo: { kind: 'new', name: 'Omar' }, parts: [{ method: 'cash', amountFils: 20000 }, { method: 'credit', amountFils: 30000 }] });
    await wait(() => keyed('boss:expense:').length > 1);
    expect(keyed('boss:expense:')[1].parts[0].text).toContain('To be returned: 300.00 AED');
    // Handed to him: the money is out of the garage's cash, nothing to return.
    await payDebtTo({ to: { kind: 'new', name: 'Ali' }, amountFils: 10000, method: 'cash', date: '2026-11-24' });
    await wait(() => keyed('boss:expense:').length > 2);
    expect(keyed('boss:expense:')[2].parts[0].text).not.toContain('To be returned');
  });

  it('v1.111 (№127): another supplier paid for the shop — the shop is the seller, he is the one to return to; put right later — goes as a change', async () => {
    const { o } = await job();
    const cat = (await db.expenseCategories.toArray()).find((x) => x.code === 'parts')!;
    const payer = (await db.suppliers.add({ id: uid(), name: 'Gulf Payer', phone: '+971507770001' } as never)) as string;
    const e = await addExpense({ date: '2026-12-24', categoryId: cat.id, amountFils: 48000, vatFils: 0, vendor: 'Al Noor Auto', method: 'credit', orderId: o.id });
    await wait(() => keyed('boss:expense:').length > 0);
    expect(keyed('boss:expense:')[0].parts[0].text).not.toContain('To be returned');
    await vi.waitFor(async () => expect(await expenseTold(e.id)).toBe('told'));
    await setOwedTo(e.id, { kind: 'supplier', id: payer, name: 'Gulf Payer' });
    expect(await expenseTold(e.id)).toBe('changed');
    await sendExpenseToBoss(e.id);
    const text = waAsks()[0].item.parts[0].text!;
    expect(text).toContain('changed: 480.00 AED');
    expect(text).toContain('· Al Noor Auto\nPaid by Gulf Payer with own money. To be returned: 480.00 AED');
  });

  it('v1.68: an expense on a job goes with one PDF — the paper, then the job’s invoice its last page — made again if it waits', async () => {
    const { o } = await job();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Brake pads', unitPriceFils: 40000 });
    await approveAll(o.id);
    const inv = await quickInvoice(o.id);
    const cat = (await db.expenseCategories.toArray()).find((x) => x.code === 'parts')!;
    const receipt = new Blob([new Uint8Array(3000)], { type: 'image/jpeg' });
    const e = await addExpense({ date: '2026-11-24', categoryId: cat.id, amountFils: 36750, vatFils: 1750, vendor: 'Gulf Star Auto Parts', method: 'cash', receipt, scanned: true, overLimitComment: 'receipt' });
    await updateExpense(e.id, { orderId: o.id, vehicleId: o.vehicleId, customerId: o.customerId });
    await sendExpenseToBoss(e.id);
    await tap();
    const [sent] = keyed('boss:expense:');
    const pdf = sent.parts.find((x) => x.mime === 'application/pdf')!;
    expect(pdf.remake).toEqual({ kind: 'expense', id: e.id });
    expect(pdf.name).toContain(inv.number);
    expect(pdf.data!.length).toBeGreaterThan(1000);
    // No scan made here (no pictures in tests): the photo goes as it is beside the file.
    expect(sent.parts.some((x) => !!x.media)).toBe(true);
  });

  it('said off: not that one; no boss — nothing', async () => {
    await saveWaAuto('boss', { payment: false });
    const { o } = await job();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Oil', unitPriceFils: 10000 });
    await approveAll(o.id);
    await quickInvoice(o.id);
    await addPayment(o.id, { kind: 'payment', method: 'card', amountFils: 10500 });
    await wait(() => keyed('boss:invoice').length > 0);
    await new Promise((r) => setTimeout(r, 150));
    expect(keyed('boss:payment')).toEqual([]);
    await saveWaAuto('boss', { to: undefined });
    await addPayment(o.id, { kind: 'payment', method: 'card', amountFils: 100 });
    await new Promise((r) => setTimeout(r, 150));
    expect(keyed('boss:payment')).toEqual([]);
  });

  it('the demo, a backup, an import — nothing of them is news', async () => {
    await muteLocalWrites(async () => {
      const { o } = await job();
      await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Oil', unitPriceFils: 10000 });
      await approveAll(o.id);
      await quickInvoice(o.id);
    });
    await new Promise((r) => setTimeout(r, 200));
    expect(out).toEqual([]);
  });
});

describe('the work group and the wash', () => {
  it('agreed: the lines to do, with the car’s photo, no prices; agreed again later: only the new ones', async () => {
    await saveWaAuto('work', { to: WORK });
    const { o } = await job();
    const v = await db.vehicles.get(o.vehicleId);
    const pic = await photo(v!.id);
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Brake pads', unitPriceFils: 40000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Oil filter', qty: 2, unitPriceFils: 5000 });
    await approveAll(o.id);
    await wait(() => keyed('work:agreed').length > 0);
    const first = keyed('work:agreed')[0];
    expect(first.chat).toBe(WORK.chat);
    expect(first.parts[0].media).toBe(pic.id);
    expect(first.parts[0].caption).toContain('Agreed — to do');
    expect(first.parts[0].caption).toContain('1. BRAKE PADS\n2. OIL FILTER × 2');
    expect(first.parts[0].caption).not.toMatch(/AED|400|50\.00/);
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Wheel alignment', unitPriceFils: 15000 });
    await approveAll(o.id);
    await wait(() => keyed('work:added').length > 0);
    const added = keyed('work:added')[0].parts[0].caption!;
    expect(added).toContain('Added:\n1. WHEEL ALIGNMENT');
    expect(added).not.toContain('BRAKE PADS');
    expect((await db.orders.get(o.id))!.waSent?.map((x) => x.trigger)).toEqual(['agreed', 'added']);
  });

  it('a line «CAR WASH»: the car’s photo with the word — once; a washer is a part', async () => {
    await saveWaAuto('wash', { to: WASH });
    const { o } = await job();
    const pic = await photo(o.vehicleId);
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Windshield washer pump', unitPriceFils: 5000 });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Car wash', unitPriceFils: 3000 });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Car wash interior', unitPriceFils: 3000 });
    await wait(() => keyed('wash:').length > 0);
    await new Promise((r) => setTimeout(r, 100));
    expect(keyed('wash:')).toEqual([{ key: `wash:${o.id}`, chat: WASH.chat, parts: [{ media: pic.id, caption: 'CAR WASH', fallback: 'CAR WASH\nToyota Hiace' }], title: expect.stringContaining('Wash') }]);
  });

  it('v1.108: «CAR WASH» in the manager’s draft tells nobody; put into the job — the wash is told', async () => {
    await saveWaAuto('wash', { to: WASH });
    const { o } = await job();
    const d = (await addLineGroup(o.id, 'draft')).id;
    const line = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Car wash', unitPriceFils: 3000, group: d });
    await updateItem(line.id, { unitPriceFils: 3500 });
    await new Promise((r) => setTimeout(r, 150));
    expect([keyed('wash:'), waAsks().filter((x) => x.item.key.startsWith('wash:'))]).toEqual([[], []]);
    await draftToJob(o.id);
    await wait(() => keyed('wash:').length > 0);
    expect(keyed('wash:').map((x) => [x.key, x.chat])).toEqual([[`wash:${o.id}`, WASH.chat]]);
  });

  it('by hand: the job to the work group, each tap a message', async () => {
    await saveWaAuto('work', { to: WORK });
    const { o } = await job();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Diagnostics', unitPriceFils: 10000 });
    await sendWorkReport(o.id);
    await sendWorkReport(o.id);
    await tap();
    expect(keyed('work:hand').length).toBe(2);
    expect(keyed('work:hand')[0].parts).toEqual([{ text: expect.stringContaining('Job #') }]);
  });

  it('v1.110: by hand — «To do» is only what the customer agreed to; told so, it is not told again', async () => {
    await saveWaAuto('work', { to: WORK, agreed: false });
    const { o } = await job();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Brake pads', unitPriceFils: 40000 });
    await approveAll(o.id);
    const later = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Shock absorber', unitPriceFils: 90000 });
    await sendWorkReport(o.id);
    await tap();
    const text = keyed('work:hand')[0].parts[0].text!;
    expect(text).toContain('BRAKE PADS');
    expect(text).not.toContain('SHOCK ABSORBER');
    // Agreed since: only the new line, as an addition.
    await saveWaAuto('work', { agreed: true });
    await approveAll(o.id);
    await wait(() => keyed('work:added').length > 0);
    expect(keyed('work:added')[0].parts[0].text).toContain('SHOCK ABSORBER');
    expect(keyed('work:added')[0].parts[0].text).not.toContain('BRAKE PADS');
    expect((await db.orders.get(o.id))!.waSentItems).toContain(later.id);
  });

  it('v1.110: a company is not asked — its priced lines are to do; one with no price yet is not', async () => {
    await saveWaAuto('work', { to: WORK });
    const { o } = await job({ company: true });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Brake pads', unitPriceFils: 40000 });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Shock absorber' });
    await sendWorkReport(o.id);
    await tap();
    const text = keyed('work:hand')[0].parts[0].text!;
    expect(text).toContain('BRAKE PADS');
    expect(text).not.toContain('SHOCK ABSORBER');
  });

  it('v1.110: asked for one more thing after the invoice — only that is to do, «added»', async () => {
    await saveWaAuto('work', { to: WORK });
    const { o } = await job({ company: true });
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS', unitPriceFils: 40000 });
    await quickInvoice(o.id);
    await editInvoice(o.id);
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'WIPER MOTOR', unitPriceFils: 20000 });
    await approveAll(o.id);
    await wait(() => keyed('work:added').length > 0);
    expect(keyed('work:agreed')).toEqual([]);
    const said = keyed('work:added')[0].parts.map((p) => p.text ?? p.caption ?? '').join('\n');
    expect(said).toContain('WIPER MOTOR');
    expect(said).not.toContain('BRAKE PADS');
  });

  it('v1.110: «Готово» agreeing lines by itself is not «Agreed — to do»: the work is done', async () => {
    await saveWaAuto('work', { to: WORK });
    const { o } = await job({ company: true });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Brake pads', unitPriceFils: 40000 });
    await quickInvoice(o.id);
    await new Promise((r) => setTimeout(r, 300));
    expect(waAsks().filter((a) => a.item.key.startsWith('work:')).map((a) => a.item.key)).toEqual([]);
  });
});

describe("a company's group", () => {
  it('the visit with its photo, its driver, its mileage — no prices; without a group — said so', async () => {
    const { c, o } = await job({ company: true });
    await expect(sendClientReport(o.id)).rejects.toMatchObject({ code: 'wa.err.noGroup' });
    await setCustomerGroup(c.id, COMPANY);
    await db.orders.update(o.id, { driver: { id: 'd1', name: 'Imran', phone: '' }, mileageKm: 120500 } as Partial<Order>);
    const pic = await photo(o.vehicleId);
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Oil service', unitPriceFils: 20000 });
    await sendClientReport(o.id);
    await tap();
    const r = keyed(`client:hand:${o.id}`)[0];
    expect(r.chat).toBe(COMPANY.chat);
    // v1.107 («текст был подписью PDF сметы»): the words on the quote, the car's photo after it.
    expect(r.parts).toHaveLength(2);
    expect(r.parts[0]).toMatchObject({ mime: 'application/pdf', remake: { kind: 'quote', id: o.id } });
    expect(r.parts[1]).toEqual({ media: pic.id });
    expect(r.parts[0].caption).toContain('Driver: Imran');
    expect(r.parts[0].caption).toContain('Mileage: 120,500 km');
    expect(r.parts[0].caption).toContain('• OIL SERVICE');
    expect(r.parts[0].caption).not.toMatch(/AED|200/);
  });

  it('v1.107: only the file, only the words — as picked in «Проверить и отправить»', async () => {
    const { c, o } = await job({ company: true });
    await setCustomerGroup(c.id, COMPANY);
    await photo(o.vehicleId);
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Oil service', unitPriceFils: 20000 });
    for (const way of ['file', 'text'] as const) {
      await sendClientReport(o.id);
      setAskWay(waAsks().at(-1)!.id, way);
      await tap();
    }
    const [file, text] = keyed(`client:hand:${o.id}`);
    expect(file.parts).toHaveLength(1);
    expect(file.parts[0]).toMatchObject({ mime: 'application/pdf' });
    expect(file.parts[0].caption).toBeUndefined();
    expect(text.parts.some((p) => p.data || p.remake)).toBe(false);
    expect(text.parts[0].text).toContain('OIL SERVICE');
  }, 60_000);

  it("v1.91 (note №78): by hand the job's quote goes with the words — its invoice once issued; by itself and with no price — none", async () => {
    const { c, o } = await job({ company: true });
    await setCustomerGroup(c.id, COMPANY);
    await photo(o.vehicleId);
    const line = await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Oil service', unitPriceFils: 0 });
    await sendClientReport(o.id);
    await tap();
    // No price yet: no paper — the photo and the words, as before.
    expect(keyed(`client:hand:${o.id}`)[0].parts.some((p) => p.data || p.remake)).toBe(false);
    await updateItem(line.id, { unitPriceFils: 20000 });
    await sendClientReport(o.id);
    await tap();
    const quote = keyed(`client:hand:${o.id}`)[1].parts.find((p) => p.remake);
    expect(quote).toMatchObject({ mime: 'application/pdf', doc: true, remake: { kind: 'quote', id: o.id } });
    expect(quote!.data!.length).toBeGreaterThan(1000);
    // The words still say no price.
    expect(keyed(`client:hand:${o.id}`)[1].parts[0].caption).not.toMatch(/AED|200/);
    await approveAll(o.id);
    const inv = await quickInvoice(o.id);
    await sendClientReport(o.id);
    await tap();
    expect(keyed(`client:hand:${o.id}`)[2].parts.find((p) => p.remake)).toMatchObject({ remake: { kind: 'invoice', id: inv.id } });
    // By itself at «Готово» (its own setting): only the words and the photo.
    await sendClientReport(o.id, true);
    await tap();
    expect(keyed(`client:done:${o.id}`).at(-1)!.parts.some((p) => p.data || p.remake)).toBe(false);
  }, 60_000);
});

describe('suppliers', () => {
  it('asked: each picked supplier its request, by number, a pause between; kept on the job', async () => {
    const { o } = await job();
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads front', unitPriceFils: 0 });
    const filter = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Oil filter', qty: 2, unitPriceFils: 0 });
    const a = (await db.suppliers.toArray())[0] ?? (await db.suppliers.get((await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655' } as never)) as string))!;
    await db.suppliers.update(a.id, { phone: '+971507776655' });
    const b = await db.suppliers.add({ id: uid(), name: 'No Phone Parts' } as never);
    const sheet = new File([new Uint8Array(300)], 'diagrams-1.jpg', { type: 'image/jpeg' });
    const r = await askSuppliers(o.id, [{ supplierId: a.id }, { supplierId: b as string }], { items: [pads, filter], sheets: [sheet], usedFiles: [] });
    expect(r).toEqual({ asked: 1, noNumber: ['No Phone Parts'], noWa: [], queued: true, already: [], onlyNew: 0 });
    await tap();
    const ask = keyed('ask:')[0];
    expect(ask.phone).toBe('971507776655');
    expect(ask.gap).toBe(8);
    expect(ask.parts[0].text).toContain('1. BRAKE PADS FRONT\n2. OIL FILTER × 2');
    expect(ask.parts[1]).toMatchObject({ name: 'diagrams-1.jpg', mime: 'image/jpeg' });
    expect((await db.orders.get(o.id))!.asks).toMatchObject([{ supplierId: a.id, phone: '971507776655', items: [pads.id, filter.id], via: 'server' }]);
  });

  it('audit 27/11: a request dropped in «Проверить и отправить» is not kept on the job as asked', async () => {
    const { o } = await job();
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads front', unitPriceFils: 0 });
    const supId = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655' } as never)) as string;
    expect(await askSuppliers(o.id, [{ supplierId: supId }], { items: [pads], sheets: [], usedFiles: [] })).toEqual({ asked: 1, noNumber: [], noWa: [], queued: true, already: [], onlyNew: 0 });
    // Waiting for «Отправить»: not asked yet.
    expect((await db.orders.get(o.id))!.asks ?? []).toHaveLength(0);
    forgetAsks(waAsks().map((a) => a.id));
    expect((await db.orders.get(o.id))!.asks ?? []).toHaveLength(0);
    expect(keyed('ask:')).toHaveLength(0);
  });

  it('v0.99 (audit W28): seen in the sheet — its «Отправить» sends it, the request kept on the job at once', async () => {
    const { o } = await job();
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads front', unitPriceFils: 0 });
    const supId = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655' } as never)) as string;
    expect(await askSuppliers(o.id, [{ supplierId: supId }], { items: [pads], sheets: [], usedFiles: [], seen: true })).toEqual({ asked: 1, noNumber: [], noWa: [], queued: false, already: [], onlyNew: 0 });
    expect(waAsks()).toHaveLength(0);
    expect(keyed('ask:')).toHaveLength(1);
    expect((await db.orders.get(o.id))!.asks).toMatchObject([{ supplierId: supId }]);
  });

  it('v0.91.7 (#76): later — the server keeps it until then; the request counts from then; an old server — refused', async () => {
    const { o } = await job();
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads front', unitPriceFils: 0 });
    const supId = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655' } as never)) as string;
    const after = Date.now() + 3_600_000;
    // The server of before (no «later» in its status) would send it now: not handed over.
    await expect(askSuppliers(o.id, [{ supplierId: supId }], { items: [pads], sheets: [], usedFiles: [], after })).rejects.toThrow('later.oldServer');
    waStore().status = { ...waStore().status!, later: true };
    expect(await askSuppliers(o.id, [{ supplierId: supId }], { items: [pads], sheets: [], usedFiles: [], after })).toEqual({ asked: 1, noNumber: [], noWa: [], queued: true, already: [], onlyNew: 0 });
    await tap();
    expect(keyed('ask:')[0].after).toBe(after);
    expect(Date.parse((await db.orders.get(o.id))!.asks![0].at)).toBe(after);
  });

  it('the answer read: its prices are the lines’ offers; as set, the cost and the customer’s price', async () => {
    await saveWaAuto('ask', { prices: 'price', prefer: 'oem' });
    const { o } = await job();
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads front', unitPriceFils: 0 });
    const filter = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Oil filter', qty: 2, unitPriceFils: 0 });
    const supId = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655' } as never)) as string;
    await recordLinkAsk(o.id, supId, [pads, filter], '*Toyota Hiace*\n\n1. BRAKE PADS FRONT\n2. OIL FILTER × 2');
    const at = Date.now() + 5000;
    chatMsgs['55512345678901@lid'] = [
      { id: 'false_55512345678901@lid_R1', chat: '55512345678901@lid', t: at, me: false, type: 'chat', text: '1. BRAKE PADS FRONT  org 180/dupl 95\n2. OIL FILTER  25x2\n+VAT', ack: 0 },
      { id: 'false_55512345678901@lid_R2', chat: '55512345678901@lid', t: at + 1000, me: false, type: 'chat', text: 'original', ack: 0 },
    ];
    await loadChats(true);
    expect(await readReplies()).toBe(2);
    const p = (await db.items.get(pads.id))!;
    expect(p.offers?.map((x) => [x.kind, x.costFils, x.supplierId === supId, !!x.unsure])).toEqual([
      ['oem', 18000, true, false],
      ['aftermarket', 9500, true, false],
    ]);
    // the original put on the line, and its price to the customer by its step (up to 200 — 20 %), to five dirhams (v1.137)
    expect(p.costPriceFils).toBe(18000);
    expect(p.unitPriceFils).toBe(21500);
    const f = (await db.items.get(filter.id))!;
    expect(f.offers?.map((x) => [x.kind, x.costFils, !!x.unsure])).toEqual([['oem', 2500, false]]);
    expect(f.costPriceFils).toBe(2500);
    // read once: the same messages read again change nothing
    expect(await readReplies()).toBe(0);
    expect((await db.orders.get(o.id))!.asks![0].replies?.map((x) => x.lines)).toEqual([2, 0]);
  });

  it('v1.94: «YES» to our «Pads original ?» — the kind of his price for the pads only', async () => {
    const { o } = await job();
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads front', unitPriceFils: 0 });
    const filter = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Oil filter', qty: 2, unitPriceFils: 0 });
    const supId = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655' } as never)) as string;
    await recordLinkAsk(o.id, supId, [pads, filter], '*Toyota Hiace*\n\n1. BRAKE PADS FRONT\n2. OIL FILTER × 2');
    const at = Date.now() + 5000;
    const chat = '55512345678901@lid';
    chatMsgs[chat] = [
      { id: `false_${chat}_R1`, chat, t: at, me: false, type: 'chat', text: '1. BRAKE PADS FRONT  180\n2. OIL FILTER  25x2', ack: 0 },
      { id: `true_${chat}_W1`, chat, t: at + 1000, me: true, type: 'chat', text: 'Pads original ?', ack: 3 },
      { id: `false_${chat}_R2`, chat, t: at + 2000, me: false, type: 'chat', text: 'YES', ack: 0 },
    ];
    await loadChats(true);
    await readReplies();
    expect((await db.items.get(pads.id))!.offers?.map((x) => [x.kind, x.costFils, !!x.unsure])).toEqual([['oem', 18000, false]]);
    expect((await db.items.get(filter.id))!.offers?.map((x) => [x.costFils, !!x.unsure])).toEqual([[2500, true]]);
  });

  it('audit 27/11: a supplier’s voice answer — heard by the AI, read by the rules, its prices marked as the AI’s', async () => {
    const { o } = await job();
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads front', unitPriceFils: 0 });
    const supId = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655' } as never)) as string;
    await recordLinkAsk(o.id, supId, [pads], '*Toyota Hiace*\n\n1. BRAKE PADS FRONT');
    const heard: string[] = [];
    setAiTransport(async (path, body) => {
      if (path === 'voice') {
        heard.push((body as { id: string }).id);
        return { text: 'brake pads front original 180', english: '', from: 'en' };
      }
      throw new Error('not played: ' + path);
    });
    chatMsgs['55512345678901@lid'] = [{ id: 'false_55512345678901@lid_V1', chat: '55512345678901@lid', t: Date.now() + 5000, me: false, type: 'ptt', text: '', ack: 0, file: { sec: 14 } } as never];
    await loadChats(true);
    expect(await readReplies()).toBe(1);
    expect(heard).toEqual(['false_55512345678901@lid_V1']);
    const p = (await db.items.get(pads.id))!;
    expect(p.offers?.map((x) => [x.kind, x.costFils, !!x.ai])).toEqual([['oem', 18000, true]]);
    // Heard once: read again — not asked again.
    expect(await readReplies()).toBe(0);
    expect(heard).toHaveLength(1);
    setAiTransport(undefined);
  });

  it('audit 27/11: a supplier’s photo of the price list and a PDF quotation — written down by the AI, read by the rules', async () => {
    const { o } = await job();
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads front', unitPriceFils: 0 });
    const disc = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake disc front', unitPriceFils: 0 });
    const supId = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655' } as never)) as string;
    await recordLinkAsk(o.id, supId, [pads, disc], '*Toyota Hiace*\n\n1. BRAKE PADS FRONT\n2. BRAKE DISC FRONT');
    const seen: string[] = [];
    setAiTransport(async (path, body) => {
      if (path === 'picture') {
        const id = (body as { id: string }).id;
        seen.push(id);
        return { text: id.endsWith('P1') ? '1. brake pads front original 180' : '2. brake disc front 95' };
      }
      throw new Error('not played: ' + path);
    });
    chatMsgs['55512345678901@lid'] = [
      // A photo with a caption of its own price — the rules read the caption, the picture is not asked about.
      { id: 'false_55512345678901@lid_P0', chat: '55512345678901@lid', t: Date.now() + 3000, me: false, type: 'image', text: 'pads 175', ack: 0 } as never,
      { id: 'false_55512345678901@lid_P1', chat: '55512345678901@lid', t: Date.now() + 5000, me: false, type: 'image', text: 'price', ack: 0 } as never,
      { id: 'false_55512345678901@lid_P2', chat: '55512345678901@lid', t: Date.now() + 6000, me: false, type: 'document', text: '', ack: 0, file: { mime: 'application/pdf', size: 90_000 } } as never,
    ];
    await loadChats(true);
    expect(await readReplies()).toBeGreaterThanOrEqual(2);
    expect(seen).toEqual(['false_55512345678901@lid_P1', 'false_55512345678901@lid_P2']);
    expect((await db.items.get(pads.id))!.offers?.some((x) => x.costFils === 18000 && x.ai)).toBe(true);
    expect((await db.items.get(disc.id))!.offers?.map((x) => [x.costFils, !!x.ai])).toEqual([[9500, true]]);
    // Read once: not asked again.
    expect(await readReplies()).toBe(0);
    expect(seen).toHaveLength(2);
    setAiTransport(undefined);
  });

  it('v1.13: a supplier’s photo with no price in it (a part, a car) — the AI asked once, not at every reading; no answer — asked later', async () => {
    const { o } = await job();
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads front', unitPriceFils: 0 });
    const supId = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655' } as never)) as string;
    await recordLinkAsk(o.id, supId, [pads], '*Toyota Hiace*\n\n1. BRAKE PADS FRONT');
    const seen: string[] = [];
    let away = true;
    setAiTransport(async (path, body) => {
      if (path === 'picture') {
        seen.push((body as { id: string }).id);
        if (away) throw new Error('ai away');
        return { text: '' };
      }
      if (path === 'voice') {
        seen.push((body as { id: string }).id);
        return { text: '', english: '', from: '' };
      }
      throw new Error('not played: ' + path);
    });
    chatMsgs['55512345678901@lid'] = [
      { id: 'false_55512345678901@lid_Q1', chat: '55512345678901@lid', t: Date.now() + 3000, me: false, type: 'image', text: '', ack: 0 } as never,
      { id: 'false_55512345678901@lid_Q2', chat: '55512345678901@lid', t: Date.now() + 4000, me: false, type: 'ptt', text: '', ack: 0, file: { sec: 4 } } as never,
    ];
    await loadChats(true);
    expect(await readReplies()).toBe(0);
    // the AI away: the photo is asked again at the next reading; the voice it heard (nothing said) — not
    expect(await readReplies()).toBe(0);
    expect(seen).toEqual(['false_55512345678901@lid_Q1', 'false_55512345678901@lid_Q2', 'false_55512345678901@lid_Q1']);
    away = false;
    expect(await readReplies()).toBe(0);
    expect(await readReplies()).toBe(0);
    expect(await readReplies()).toBe(0);
    expect(seen).toEqual(['false_55512345678901@lid_Q1', 'false_55512345678901@lid_Q2', 'false_55512345678901@lid_Q1', 'false_55512345678901@lid_Q1']);
    expect((await db.items.get(pads.id))!.offers ?? []).toEqual([]);
    setAiTransport(undefined);
  });

  it('v0.98: a request’s autopilot — «Спросить» to the ranked supplier, its answer prices the part with the markup, «Смета готова» told', async () => {
    const told: NewsItem[] = [];
    setNewsTransport(async (n) => void told.push(n));
    const { o } = await job();
    await db.orders.update(o.id, { fromChat: { chat: BOSS.chat, msg: 'false_boss_1' } });
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads', unitPriceFils: 0 });
    await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655', makes: ['Toyota'] } as never);
    expect((await autopilotOf(o.id))!.step).toBe('ask');
    expect((await lineAsks(o.id)).who.get(pads.id)!.map((s) => s.name)).toEqual(['Noor Parts']);
    // One tap: the request — seen in «Проверить и отправить» and sent there (nothing goes by itself).
    tapping = false;
    await askAbout(o.id, pads.id);
    expect(waAsks()).toHaveLength(1);
    // (its line waits already; a second tap asks nobody again)
    expect((await lineAsks(o.id)).busy.has(pads.id)).toBe(true);
    await expect(askAbout(o.id, pads.id)).rejects.toMatchObject({ code: 'autopilot.nothingToAsk' });
    expect((await autopilotOf(o.id))!.step).toBe('ask');
    await tap();
    expect((await autopilotOf(o.id))!.step).toBe('wait');
    // The supplier answers «180»: the cost, and — a request's job — the customer's price by the garage's markup.
    chatMsgs['55512345678901@lid'] = [{ id: 'false_x_A1', chat: '55512345678901@lid', t: Date.now() + 5000, me: false, type: 'chat', text: '180', ack: 0 }];
    await loadChats(true);
    expect(await readReplies()).toBe(1);
    const p = (await db.items.get(pads.id))!;
    expect([p.costPriceFils, p.unitPriceFils]).toEqual([18000, 21500]);
    const done = (await autopilotOf(o.id))!;
    expect(done.step).toBe('quote');
    await wait(() => told.some((n) => n.key.startsWith('quote:')));
    const quote = told.find((n) => n.key.startsWith('quote:'))!;
    expect(quote.url).toBe(`#/orders/${o.id}`);
    expect(quote.title).toContain('Toyota Hiace');
    setNewsTransport(undefined);
  });

  it('v1.134: a job made by hand — quoted by itself too; a 0 typed by hand stays 0; a company not asked, options already sent — no «Смета готова»', async () => {
    const run = async (over: { zero?: true; company?: true; booked?: true; sent?: true }) => {
      const told: NewsItem[] = [];
      setNewsTransport(async (n) => void told.push(n));
      const { o } = await job();
      // (the same car is made for each case)
      await db.vehicles.update(o.vehicleId, { plateSearch: uid() });
      await db.customers.update(o.customerId, { type: over.company ? 'company' : 'individual', consent: undefined });
      if (over.sent) await db.orders.update(o.id, { quoteOptions: [{ id: 'a', name: 'A', itemIds: [], sentAt: '2026-12-01T00:00:00Z' }] as never });
      if (over.booked) await db.orders.update(o.id, { stage: 'booked' });
      const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads', unitPriceFils: 0 });
      if (over.zero) await db.items.update(pads.id, { zeroByHand: true });
      const supId = (await db.suppliers.add({ id: uid(), name: 'Noor Parts LLC', phone: '+971507776655' } as never)) as string;
      await recordLinkAsk(o.id, supId, [pads], 'BRAKE PADS');
      chatMsgs['55512345678901@lid'] = [{ id: `false_x_${uid()}`, chat: '55512345678901@lid', t: Date.now() + 5000, me: false, type: 'chat', text: '180', ack: 0 }];
      await loadChats(true);
      expect(await readReplies()).toBe(1);
      await wait(() => told.some((n) => n.key.startsWith('prices:')));
      if (!Object.keys(over).length) await wait(() => told.some((n) => n.key.startsWith('quote:')));
      else await new Promise((r) => setTimeout(r, 150));
      const i = (await db.items.get(pads.id))!;
      const step = (await autopilotOf(o.id))?.step;
      // a part added while he chooses is still asked about; agreed another way — the wait is over
      const spark = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Spark plug', unitPriceFils: 0 });
      const more = (await autopilotOf(o.id))?.step;
      await db.items.delete(spark.id);
      await db.orders.update(o.id, { asks: [] });
      setNewsTransport(undefined);
      return { step, more, cost: i.costPriceFils, price: i.unitPriceFils, quote: told.filter((n) => n.key.startsWith('quote:')).length };
    };
    const byHand = await run({});
    expect([byHand.cost, byHand.price > 18000, byHand.quote]).toEqual([18000, true, 1]);
    expect(await run({ zero: true })).toMatchObject({ cost: 18000, price: 0 });
    expect(await run({ company: true })).toMatchObject({ cost: 18000, quote: 0 });
    expect(await run({ company: true, booked: true })).toMatchObject({ cost: 18000, quote: 0 });
    expect(await run({ sent: true })).toMatchObject({ quote: 0, step: 'none', more: 'ask' });
    const o = { quoteOptions: [{ id: 'a', name: '', itemIds: ['x'], createdAt: '', sentAt: '2026-12-01' }] } as unknown as Order;
    expect(quoteOut(o, [{ id: 'x', approvalState: 'draft' } as OrderItem])).toBe(true);
    expect(quoteOut(o, [{ id: 'x', approvalState: 'approved' } as OrderItem])).toBe(false);
  });

  it('v1.134: «закупка» kept by an older version becomes the customer’s price too — and another field changed does not bring it back', async () => {
    await saveSettings({ waAuto: { ask: { prices: 'cost', v: 2 } } as never });
    expect(waAutoOf((await getSettings()).waAuto).ask.prices).toBe('price');
    await saveWaAuto('ask', { gapSec: 12 });
    expect(waAutoOf((await getSettings()).waAuto).ask).toMatchObject({ prices: 'price', gapSec: 12 });
    await saveWaAuto('ask', { prices: 'cost' });
    await saveWaAuto('ask', { gapSec: 9 });
    expect(waAutoOf((await getSettings()).waAuto).ask.prices).toBe('cost');
  });

  it('v0.97: a supplier’s prices told at once as news — the supplier, the car, the lines with their prices; off — not told', async () => {
    const told: NewsItem[] = [];
    setNewsTransport(async (n) => void told.push(n));
    const { o } = await job();
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads', unitPriceFils: 0 });
    const supId = (await db.suppliers.add({ id: uid(), name: 'Noor Parts LLC', phone: '+971507776655' } as never)) as string;
    await recordLinkAsk(o.id, supId, [pads], 'BRAKE PADS');
    chatMsgs['55512345678901@lid'] = [{ id: 'false_x_N1', chat: '55512345678901@lid', t: Date.now() + 5000, me: false, type: 'chat', text: '180', ack: 0 }];
    await loadChats(true);
    expect(await readReplies()).toBe(1);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ key: 'prices:false_x_N1', url: `#/orders/${o.id}` });
    expect(told[0].title).toContain('Noor Parts');
    expect(told[0].title).toContain('Toyota');
    expect(told[0].body).toContain('BRAKE PADS 180');
    // v1.136: the job's one notification: another shop's prices take its place and say who gave theirs before; kept — the prices alone
    expect(told[0].tag).toBe(`prices:${o.id}`);
    expect(told[0].body).not.toContain('\n');
    const b = { o: (await db.orders.get(o.id))! };
    const pads2 = await addItem(b.o.id, { kind: 'part', block: 'A', titleEn: 'Air filter', unitPriceFils: 0 });
    const [s1, s2] = [uid(), uid()];
    await db.suppliers.bulkAdd([{ id: s1, name: 'Noor Parts LLC', phone: '+971507770001' }, { id: s2, name: 'Delta Spares', phone: '+971507770002' }] as never);
    await db.items.update(pads2.id, { offers: [{ id: 'f', kind: 'aftermarket', costFils: 17_000, supplierId: s2, msg: 'N9' }] });
    const at = new Date().toISOString();
    const ask = (id: string, supplierId: string, lines: number) => ({ id, supplierId, phone: '', at, items: [pads2.id], text: '', via: 'server', replies: [{ id: `r${id}`, at, text: 'x', lines }] }) as never;
    await pricesNews({ order: { ...b.o, asks: [ask('1', s1, 1), ask('2', s2, 1)] }, ask: ask('2', s2, 1) }, 'N9');
    const next = told.find((n) => n.key === 'prices:N9')!;
    expect([next.tag, next.body]).toEqual([`prices:${b.o.id}`, `AIR FILTER 170.00\n${tFor('ru')('notify.news.pricesToo', { list: 'Noor Parts' })}`]);
    expect((await db.news.get('prices:N9'))?.body).toBe('AIR FILTER 170.00');
    // … and the same shop's next message has its prices of the one before; yesterday evening's shop is still named
    const lamp = await addItem(b.o.id, { kind: 'part', block: 'A', titleEn: 'Headlight', unitPriceFils: 0 });
    await db.items.update(lamp.id, { offers: [{ id: 'g', kind: 'aftermarket', costFils: 30_000, supplierId: s2, msg: 'N10' }] });
    const night = new Date(Date.now() - 10 * 3_600_000).toISOString();
    const both = { ...(ask('2', s2, 1) as object), items: [pads2.id, lamp.id], replies: [{ id: 'N9', at, text: 'x', lines: 1 }, { id: 'N10', at, text: 'x', lines: 1 }] } as never;
    await pricesNews({ order: { ...b.o, asks: [{ ...(ask('1', s1, 1) as object), replies: [{ id: 'r1', at: night, text: 'x', lines: 1 }] } as never, both] }, ask: both }, 'N10');
    const more = told.find((n) => n.key === 'prices:N10')!;
    expect(more.body).toBe(`HEADLIGHT 300.00 · AIR FILTER 170.00\n${tFor('ru')('notify.news.pricesToo', { list: 'Noor Parts' })}`);
    expect(more.title).toContain('2');
    // The manager does not want prices told: none.
    await saveSettings({ notify: { ...notifyOf(undefined), news: { answer: true, prices: false, payment: true, request: true, stock: true, scan: true, server: true, ownerPaid: true } } });
    const disc = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake disc', unitPriceFils: 0 });
    await recordLinkAsk(o.id, supId, [disc], 'BRAKE DISC');
    chatMsgs['55512345678901@lid'] = [{ id: 'false_x_N2', chat: '55512345678901@lid', t: Date.now() + 9000, me: false, type: 'chat', text: '95', ack: 0 }];
    await loadChats(true);
    expect(await readReplies()).toBe(1);
    expect(told.filter((n) => n.key.startsWith('prices:')).map((n) => n.key)).toEqual(['prices:false_x_N1', 'prices:N9', 'prices:N10']);
    setNewsTransport(undefined);
  });

  it('v0.86: an answer’s price is the line’s cost by default; «offers only» set — the cost is left to the manager', async () => {
    const { o: first } = await job();
    const pad1 = await addItem(first.id, { kind: 'part', block: 'A', titleEn: 'Brake pads', unitPriceFils: 0 });
    const sup1 = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655' } as never)) as string;
    await recordLinkAsk(first.id, sup1, [pad1], 'BRAKE PADS');
    chatMsgs['55512345678901@lid'] = [{ id: 'false_x_R0', chat: '55512345678901@lid', t: Date.now() + 5000, me: false, type: 'chat', text: '150', ack: 0 }];
    await loadChats(true);
    expect(await readReplies()).toBe(1);
    expect((await db.items.get(pad1.id))!.costPriceFils).toBe(15000);
    await saveWaAuto('ask', { prices: 'offers' });
    const o = first;
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads', unitPriceFils: 0 });
    const supId = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655' } as never)) as string;
    await recordLinkAsk(o.id, supId, [pads], 'BRAKE PADS');
    chatMsgs['55512345678901@lid'] = [{ id: 'false_x_R1', chat: '55512345678901@lid', t: Date.now() + 5000, me: false, type: 'chat', text: '150', ack: 0 }];
    await loadChats(true);
    expect(await readReplies()).toBe(1);
    const p = (await db.items.get(pads.id))!;
    expect(p.offers?.[0]).toMatchObject({ costFils: 15000, unsure: true, supplierId: supId });
    expect(p.costPriceFils).toBeUndefined();
  });

  it('v0.86: an answer the rules cannot read — the AI says which request and which lines; the cost marked as the AI’s', async () => {
    const asked: unknown[] = [];
    setAiTransport(async (p, body) => {
      asked.push(body);
      if (p !== 'reply') throw new Error('not played');
      const b = body as { asks: { id: string; lines: string[] }[] };
      return { ask: b.asks[0].id, lines: [{ n: 1, offers: [{ price: 185, kind: '', brand: '', na: false }] }, { n: 2, offers: [{ price: 30, kind: '', brand: '', na: false }] }], vat: '' };
    });
    try {
      const { o } = await job();
      const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads front', unitPriceFils: 0 });
      const filter = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Oil filter', qty: 2, unitPriceFils: 0 });
      const supId = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655' } as never)) as string;
      await recordLinkAsk(o.id, supId, [pads, filter], 'BRAKE PADS FRONT / OIL FILTER × 2');
      chatMsgs['55512345678901@lid'] = [{ id: 'false_x_AI1', chat: '55512345678901@lid', t: Date.now() + 5000, me: false, type: 'chat', text: 'pads 185 dirham, filter 30 dirham available bro', ack: 0 }];
      await loadChats(true);
      expect(await readReplies()).toBe(2);
      expect(asked.length).toBe(1);
      const p = (await db.items.get(pads.id))!;
      expect(p.offers?.[0]).toMatchObject({ costFils: 18500, ai: true, supplierId: supId });
      expect([p.costPriceFils, p.costAi]).toEqual([18500, true]);
      const f = (await db.items.get(filter.id))!;
      expect([f.costPriceFils, f.costAi]).toEqual([3000, true]);
      // The cost changed by hand: no longer the AI's.
      await updateItem(pads.id, { costPriceFils: 17000 });
      expect((await db.items.get(pads.id))!.costAi).toBeUndefined();
      // A message the rules read: the AI is not asked.
      chatMsgs['55512345678901@lid'].push({ id: 'false_x_AI2', chat: '55512345678901@lid', t: Date.now() + 6000, me: false, type: 'chat', text: '1. BRAKE PADS FRONT  180\n2. OIL FILTER  25', ack: 0 });
      await loadChats(true);
      await readReplies();
      expect(asked.length).toBe(1);
    } finally {
      setAiTransport(undefined);
    }
  });
});

describe('a supplier’s chat read as a conversation (v1.04)', () => {
  const CHAT = '55512345678901@lid';
  const VIN1 = 'JTDBR32E000000001';
  const VIN2 = 'JN8AY2NY000000002';
  let n = 0;
  const msg = (me: boolean, t: number, text: string, quote?: WaMessage): WaMessage => ({ id: `${me}_${CHAT}_M${++n}`, chat: CHAT, t, me, type: 'chat', text, ack: 0, ...(quote ? { quote: { id: quote.id.split('_')[2], type: 'chat', text: quote.text, me: quote.me } } : {}) });
  /** A second car of the garage (another customer, another plate) with its VIN. */
  const car = async (vin: string, plate: string, make: string, model: string) => {
    const c = await createCustomer({ name: `Owner ${plate}`, phone: `050 765 ${plate}`, preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'M', number: plate }, make, model, name: c.name, phone: c.phone, docLanguage: 'en', complaint: '', arrivedNow: true });
    await db.vehicles.update(o.vehicleId, { vin });
    return o;
  };
  const supplier = async () => (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655' } as never)) as string;

  it('the price after «Here cap coming» is the cap’s, not the request sent last; read again once that job is closed — put nowhere', async () => {
    const one = await car(VIN1, '1001', 'Toyota', 'Corolla');
    const two = await car(VIN2, '1002', 'Nissan', 'Patrol');
    const cap = await addItem(one.id, { kind: 'part', block: 'A', titleEn: 'Radiator cap', unitPriceFils: 0 });
    const bottle = await addItem(one.id, { kind: 'part', block: 'A', titleEn: 'Radiator bottle', unitPriceFils: 0 });
    const arm = await addItem(two.id, { kind: 'part', block: 'A', titleEn: 'Lower arm complete', unitPriceFils: 0 });
    const sup = await supplier();
    const req1 = `*Toyota Corolla*\nVIN: ${VIN1}\n\n1. RADIATOR CAP\n2. RADIATOR BOTTLE`;
    const req2 = `*Nissan Patrol*\nVIN: ${VIN2}\n\n1. LOWER ARM COMPLETE`;
    await recordLinkAsk(one.id, sup, [cap, bottle], req1);
    await recordLinkAsk(two.id, sup, [arm], req2);
    const at = Date.now() + 5000;
    const here = msg(true, at + 3000, 'Here cap coming');
    chatMsgs[CHAT] = [msg(true, at, req1), msg(true, at + 1000, req2), here, msg(false, at + 4000, '20+TAX DUP', here)];
    await loadChats(true);
    expect(await readReplies()).toBe(1);
    expect((await db.items.get(cap.id))!.offers?.map((x) => [x.kind, x.costFils, !!x.unsure])).toEqual([['aftermarket', 2000, false]]);
    expect((await db.items.get(bottle.id))!.offers).toBeUndefined();
    expect((await db.items.get(arm.id))!.offers).toBeUndefined();
    // The first job closed: its answer is not read onto the other one (until v1.04 it was — the last request sent).
    await db.orders.update(one.id, { stage: 'closed' });
    resetWaReplies();
    expect(await readReplies()).toBe(0);
    expect((await db.items.get(arm.id))!.offers).toBeUndefined();
    expect((await db.orders.get(two.id))!.asks![0].replies).toBeUndefined();
  });

  it('the supplier’s prices said again replace his first ones; the cost they put follows; a cost typed by hand stays', async () => {
    const one = await car(VIN1, '1003', 'Toyota', 'Corolla');
    const pads = await addItem(one.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads', unitPriceFils: 0 });
    const sup = await supplier();
    await recordLinkAsk(one.id, sup, [pads], `*Toyota Corolla*\nVIN: ${VIN1}\n\n1. FRONT BRAKE PADS`);
    const at = Date.now() + 5000;
    chatMsgs[CHAT] = [msg(false, at, '275')];
    await loadChats(true);
    expect(await readReplies()).toBe(1);
    expect((await db.items.get(pads.id))!.costPriceFils).toBe(27500);
    chatMsgs[CHAT].push(msg(false, at + 1000, 'ALL PRICES NOT SAME'), msg(false, at + 2000, '230'));
    expect(await readReplies()).toBe(1);
    const p = (await db.items.get(pads.id))!;
    expect(p.offers?.map((x) => x.costFils)).toEqual([23000]);
    expect(p.costPriceFils).toBe(23000);
    await updateItem(pads.id, { costPriceFils: 25000 });
    chatMsgs[CHAT].push(msg(false, at + 3000, '220'));
    expect(await readReplies()).toBe(1);
    const q = (await db.items.get(pads.id))!;
    expect([q.costPriceFils, q.offers?.map((x) => x.costFils)]).toEqual([25000, [22000]]);
  });

  it('v1.137: the customer has the price — a shop’s new one is said on the line, the cost it was made of stays; the old price again — nothing said', async () => {
    const one = await car(VIN1, '1011', 'Toyota', 'Corolla');
    const pads = await addItem(one.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads', unitPriceFils: 0 });
    const sup = await supplier();
    await recordLinkAsk(one.id, sup, [pads], `*Toyota Corolla*\nVIN: ${VIN1}\n\n1. FRONT BRAKE PADS`);
    const at = Date.now() + 5000;
    chatMsgs[CHAT] = [msg(false, at, '300')];
    await loadChats(true);
    expect(await readReplies()).toBe(1);
    await db.items.update(pads.id, { approvalState: 'approved', unitPriceFils: 33000 });
    const now = async () => (await db.items.get(pads.id))!;
    for (const [k, text, asks] of [[1, '330', 33000], [2, '340', 34000], [3, '300', undefined]] as const) {
      chatMsgs[CHAT].push(msg(false, at + k * 1000, text));
      expect(await readReplies()).toBe(1);
      const i = await now();
      expect([i.costPriceFils, i.unitPriceFils, shopAsksNow(i)?.fils]).toEqual([30000, 33000, asks]);
    }
    chatMsgs[CHAT].push(msg(false, at + 9000, '330'));
    await readReplies();
    expect(shopAsksNow(await now())).toMatchObject({ who: 'Noor Parts', was: 30000 });
    // the new cost taken by hand — nothing more to say
    await updateItem(pads.id, { costPriceFils: 33000 });
    expect(shopAsksNow(await now())).toBeUndefined();
  });

  it('v1.137: a line renamed into another part at that shop’s price — whom to ask again; asked again — said no more', async () => {
    const one = await car(VIN1, '1012', 'Toyota', 'Corolla');
    const lamp = await addItem(one.id, { kind: 'part', block: 'A', titleEn: 'Fog lamp left', unitPriceFils: 0 });
    const sup = await supplier();
    await recordLinkAsk(one.id, sup, [lamp], `*Toyota Corolla*\nVIN: ${VIN1}\n\n1. FOG LAMP LEFT`);
    chatMsgs[CHAT] = [msg(false, Date.now() + 5000, '120')];
    await loadChats(true);
    expect(await readReplies()).toBe(1);
    const moved = async () => askedOtherwise((await db.items.get(lamp.id))!, (await db.orders.get(one.id))!.asks);
    expect(await moved()).toBeUndefined();
    await updateItem(lamp.id, { titleEn: 'Fog lamp left genuine' });
    expect(await moved()).toBeUndefined();
    await updateItem(lamp.id, { titleEn: 'Fog lamp left & right' });
    expect(await moved()).toEqual({ supplierId: sup, was: 'FOG LAMP LEFT' });
    await recordLinkAsk(one.id, sup, [(await db.items.get(lamp.id))!], 'FOG LAMP LEFT & RIGHT');
    expect(await moved()).toBeUndefined();
  });

  it('asked by hand in the chat — the car’s VIN and a line of an open job: its answer goes on that job, kept as a request', async () => {
    const one = await car(VIN1, '1004', 'Toyota', 'Corolla');
    const two = await car(VIN2, '1005', 'Nissan', 'Patrol');
    const arm = await addItem(two.id, { kind: 'part', block: 'A', titleEn: 'Lower arm complete', unitPriceFils: 0 });
    const pads = await addItem(one.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads', unitPriceFils: 0 });
    const sup = await supplier();
    // The supplier was asked through the app for the second car only.
    await recordLinkAsk(two.id, sup, [arm], `*Nissan Patrol*\nVIN: ${VIN2}\n\n1. LOWER ARM COMPLETE`);
    const at = Date.now() + 5000;
    chatMsgs[CHAT] = [msg(true, at, `Toyota Corolla\nVIN ${VIN1}\n\n1. FRONT BRAKE PADS`), msg(false, at + 2000, '180 org')];
    await loadChats(true);
    expect(await readReplies()).toBe(1);
    expect((await db.items.get(pads.id))!.offers?.map((x) => [x.kind, x.costFils])).toEqual([['oem', 18000]]);
    expect((await db.items.get(arm.id))!.offers).toBeUndefined();
    expect((await db.orders.get(one.id))!.asks).toMatchObject([{ via: 'chat', supplierId: sup, items: [pads.id], replies: [{ lines: 1 }] }]);
  });

  it('v1.81: three suppliers’ chats read at once; their answers to the same job all on its lines — none written over another', async () => {
    const { o } = await job();
    const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Brake pads front', unitPriceFils: 0 });
    const filter = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'Oil filter', unitPriceFils: 0 });
    const req = '*Toyota Hiace*\n\n1. BRAKE PADS FRONT\n2. OIL FILTER';
    const sups = ['01', '02', '03'].map((n) => ({ n, phone: `9715077766${n}`, chat: `9715077766${n}@c.us` }));
    let reading = 0;
    let most = 0;
    setWaTransport(async (path: string, init: WaCallInit) => {
      if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 3, unread: 0 };
      if (path === 'chats') return { chats: sups.map((s) => ({ id: s.chat, name: `Parts ${s.n}`, group: false, phone: s.phone, unread: 0, t: 1, archived: false, pinned: false, muted: false, self: false, last: null })), total: 3, unread: 0 };
      if (path === 'messages') {
        most = Math.max(most, ++reading);
        await new Promise((r) => setTimeout(r, 30));
        reading--;
        return { messages: chatMsgs[init.query!.chat] ?? [], more: false };
      }
      throw new Error(`not played: ${path}`);
    });
    await refreshWa();
    const at = Date.now() + 5000;
    for (const [k, s] of sups.entries()) {
      const id = (await db.suppliers.add({ id: uid(), name: `Parts ${s.n}`, phone: `+${s.phone}` } as never)) as string;
      await recordLinkAsk(o.id, id, [pads, filter], req);
      chatMsgs[s.chat] = [{ id: `false_${s.chat}_A`, chat: s.chat, t: at, me: false, type: 'chat', text: `1. BRAKE PADS FRONT  org ${180 + k * 10}\n2. OIL FILTER  org ${25 + k}`, ack: 0 }];
    }
    await loadChats(true);
    await readReplies();
    expect(most).toBe(3);
    // each supplier's two prices on the lines, each request its answer kept
    expect((await db.items.get(pads.id))!.offers?.map((x) => x.costFils).sort()).toEqual([18000, 19000, 20000]);
    expect((await db.items.get(filter.id))!.offers?.map((x) => x.costFils).sort()).toEqual([2500, 2600, 2700]);
    expect((await db.orders.get(o.id))!.asks!.map((a) => a.replies?.length)).toEqual([1, 1, 1]);
    // read once
    expect(await readReplies()).toBe(0);
  });

  it('v1.28: asked by hand in the chat of a supplier never asked through the app — its answer is read the moment it is asked for', async () => {
    const one = await car(VIN1, '1006', 'Toyota', 'Corolla');
    const pads = await addItem(one.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads', unitPriceFils: 0 });
    const sup = await supplier();
    const at = Date.now() + 5000;
    chatMsgs[CHAT] = [msg(true, at, `Toyota Corolla\nVIN ${VIN1}\n\n1. FRONT BRAKE PADS`), msg(false, at + 2000, '180 org')];
    await loadChats(true);
    // until v1.28 nothing was read: the supplier had no request through the app
    expect(await readReplies(['971507776655'])).toBe(1);
    expect((await db.items.get(pads.id))!.offers?.map((x) => [x.kind, x.costFils, x.supplierId === sup])).toEqual([['oem', 18000, true]]);
    // a whole reading finds it too (the supplier spoke last in his chat), and reads it once
    resetWaReplies();
    expect(await readReplies()).toBe(0);
  });

  it('v1.28: a supplier’s prices — his words as written in the job’s notes, under his name, at the message’s time; once', async () => {
    const one = await car(VIN1, '1007', 'Toyota', 'Corolla');
    const cap = await addItem(one.id, { kind: 'part', block: 'A', titleEn: 'Radiator cap', unitPriceFils: 0 });
    const bottle = await addItem(one.id, { kind: 'part', block: 'A', titleEn: 'Radiator bottle', unitPriceFils: 0 });
    const sup = await supplier();
    const req = `*Toyota Corolla*\nVIN: ${VIN1}\n\n1. RADIATOR CAP\n2. RADIATOR BOTTLE`;
    await recordLinkAsk(one.id, sup, [cap, bottle], req);
    const at = Date.now() - 60_000;
    const words = '1. Radiator cap  org 45\n2. Radiator bottle  dupl 120\n+VAT\nDelivery tomorrow';
    chatMsgs[CHAT] = [msg(true, at - 1000, req), msg(false, at, 'ok wait'), msg(false, at + 1000, words), msg(false, at + 2000, 'CAN YOU SEND ME RECEIPT FOR 358 PLZ')];
    await loadChats(true);
    expect(await readReplies()).toBe(2);
    const notes = await db.notes.where('orderId').equals(one.id).toArray();
    // only the answer about the parts: not «ok wait», not the bill's money
    expect(notes.map((x) => [x.kind, x.text, x.said?.by, x.said?.who, x.said?.supplierId === sup])).toEqual([['text', words, 'supplier', 'Noor Parts', true]]);
    expect(notes[0].createdAt).toBe(new Date(at + 1000).toISOString());
    // read again (another device, the same message): one note
    resetWaReplies();
    await db.orders.update(one.id, { asks: (await db.orders.get(one.id))!.asks!.map((a) => ({ ...a, replies: undefined })) });
    await readReplies();
    expect(await db.notes.where('orderId').equals(one.id).count()).toBe(1);
  });

  it('v1.28: a price the rules could not put on a line — its words in the notes all the same', async () => {
    const one = await car(VIN1, '1008', 'Toyota', 'Corolla');
    const cap = await addItem(one.id, { kind: 'part', block: 'A', titleEn: 'Radiator cap', unitPriceFils: 0 });
    const bottle = await addItem(one.id, { kind: 'part', block: 'A', titleEn: 'Radiator bottle', unitPriceFils: 0 });
    const sup = await supplier();
    const req = `*Toyota Corolla*\nVIN: ${VIN1}\n\n1. RADIATOR CAP\n2. RADIATOR BOTTLE`;
    await recordLinkAsk(one.id, sup, [cap, bottle], req);
    const at = Date.now() - 30_000;
    const words = 'one of them we have for 65, other one checking';
    chatMsgs[CHAT] = [msg(true, at - 1000, req), msg(false, at, words)];
    await loadChats(true);
    await readReplies();
    expect([(await db.items.get(cap.id))!.offers, (await db.items.get(bottle.id))!.offers]).toEqual([undefined, undefined]);
    const notes = await db.notes.where('orderId').equals(one.id).toArray();
    expect(notes.map((x) => [x.text, x.said?.who])).toEqual([[words, 'Noor Parts']]);
  });

  it('v1.72.1: a supplier who wrote more than twelve times — his oldest answers are not read again: no old price back, nothing told twice', async () => {
    const told: NewsItem[] = [];
    setNewsTransport(async (x) => void told.push(x));
    const one = await car(VIN1, '1009', 'Toyota', 'Corolla');
    const pads = await addItem(one.id, { kind: 'part', block: 'A', titleEn: 'Front brake pads', unitPriceFils: 0 });
    const sup = await supplier();
    const req = `*Toyota Corolla*\nVIN: ${VIN1}\n\n1. FRONT BRAKE PADS`;
    await recordLinkAsk(one.id, sup, [pads], req);
    const at = Date.now() + 5000;
    // fourteen answers, the price going up: 200, 210 … 330 — the last one is his price
    chatMsgs[CHAT] = Array.from({ length: 14 }, (_, k) => msg(false, at + k * 1000, String(200 + k * 10)));
    await loadChats(true);
    expect(await readReplies()).toBe(14);
    const kept = (await db.orders.get(one.id))!.asks![0].replies!;
    expect(kept.map((r) => r.id)).toEqual(chatMsgs[CHAT].slice(-12).map((m) => m.id));
    const p = (await db.items.get(pads.id))!;
    expect([p.costPriceFils, p.offers?.map((x) => x.costFils)]).toEqual([33000, [33000]]);
    expect(told.filter((x) => x.key.startsWith('prices:'))).toHaveLength(14);
    // v1.134: a job made by hand, its suppliers asked — its quote is ready too, said once
    expect(told.filter((x) => x.key.startsWith('quote:'))).toHaveLength(1);
    // read again (the app opened again, the way back, every 5 min): the two answers that fell out of the list stay read
    for (let k = 0; k < 3; k++) expect(await readReplies()).toBe(0);
    const q = (await db.items.get(pads.id))!;
    expect([q.costPriceFils, q.offers?.map((x) => x.costFils)]).toEqual([33000, [33000]]);
    expect(told.filter((x) => x.key.startsWith('prices:'))).toHaveLength(14);
    // a list kept before v1.72.1 (one old answer read again put at its end, two dropped): read once more at most — his old
    // price does not come back, nothing is told, and the list settles to his newest twelve
    const all = chatMsgs[CHAT];
    const rotated = [...all.slice(3), all[0]].map((m) => ({ id: m.id, at: new Date(m.t).toISOString(), text: m.text, lines: 1 }));
    const o = (await db.orders.get(one.id))!;
    await db.orders.update(one.id, { asks: o.asks!.map((a) => ({ ...a, replies: rotated })) });
    for (let k = 0; k < 3; k++) await readReplies();
    const r = (await db.items.get(pads.id))!;
    expect([r.costPriceFils, r.offers?.map((x) => x.costFils)]).toEqual([33000, [33000]]);
    expect((await db.orders.get(one.id))!.asks![0].replies!.map((x) => x.id)).toEqual(all.slice(-12).map((m) => m.id));
    expect(await readReplies()).toBe(0);
    expect(told.filter((x) => x.key.startsWith('prices:'))).toHaveLength(14);
    setNewsTransport(undefined);
  });
});

describe('«Позже» in «Проверить и отправить» (v1.101.1, замечание №101)', () => {
  it('at the time picked — the server keeps it; «Отменить» takes it back into the sheet as it was; an old server — refused', async () => {
    const handed: OutItem[] = [];
    const dropped: string[] = [];
    setWaTransport(async (path: string, init: WaCallInit) => {
      if (path === 'outbox') {
        const items = (init.body as { items: OutItem[] }).items;
        handed.push(...items);
        return { items: items.map((x) => ({ key: x.key, state: 'queued', after: x.after })) };
      }
      if (path === 'outbox-drop') {
        const key = (init.body as { key: string }).key;
        // The second one is going this moment: the server cannot take it off.
        if (key === 'test:busy') throw new SyncError(409, 'sending now');
        dropped.push(key);
        return { item: { key, state: 'dropped' } };
      }
      throw new Error(`not played: ${path}`);
    });
    askToSend([{ key: 'test:order', chat: BOSS.chat, title: 'Order to a supplier', parts: [{ text: 'Please keep for us: 1. ENGINE MOUNT' }], note: { orderId: 'job-1', kind: 'client' } }]);
    const at = Date.now() + 2 * 3_600_000;
    // A server that does not keep a message for its time would send it now: not handed over, still in the sheet.
    waStore().status = { ...waStore().status!, later: false };
    await expect(sendAskedAt(waAsks(), at)).rejects.toThrow('later.oldServer');
    expect(handed).toHaveLength(0);
    expect(waAsks()).toHaveLength(1);

    waStore().status = { ...waStore().status!, later: true };
    const list = waAsks();
    await sendAskedAt(list, at);
    expect(handed).toHaveLength(1);
    expect(handed[0]).toMatchObject({ key: 'test:order', after: at, chat: BOSS.chat });
    expect(waAsks()).toHaveLength(0);

    // «Отменить»: off the server's queue, back in the sheet — without the time, its words as they were; nothing waits for «sent».
    await unsendAsked(list);
    expect(dropped).toEqual(['test:order']);
    expect(waAsks()).toHaveLength(1);
    expect(waAsks()[0].item.key).toBe('test:order');
    expect(waAsks()[0].item.after).toBeUndefined();
    expect(waAsks()[0].item.parts[0].text).toBe('Please keep for us: 1. ENGINE MOUNT');
    await settleMarks([{ key: 'test:order', state: 'dropped' }]);
    expect(notGone('job-1')).toEqual([]);

    // One the server is sending this moment is not taken back — said, and not put in the sheet twice.
    forgetAsks(waAsks().map((a) => a.id));
    askToSend([{ key: 'test:busy', chat: BOSS.chat, parts: [{ text: 'Hi' }] }]);
    const busy = waAsks();
    await sendAskedAt(busy, at);
    await expect(unsendAsked(busy)).rejects.toThrow('wa.confirm.notBack');
    expect(waAsks()).toHaveLength(0);
  });
});

describe('nothing goes by itself (v0.85)', () => {
  beforeEach(() => saveWaAuto('work', { on: true, to: WORK, agreed: true, checkin: true, done: true }));

  it('prepared — seen first: to whom, the words, the photo; nothing reaches WhatsApp until «Отправить»; kept on the job once it went', async () => {
    tapping = false;
    const { o } = await job();
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Brake pads', unitPriceFils: 40000 });
    await approveAll(o.id);
    await wait(() => waAsks().some((a) => a.item.key.startsWith('work:agreed')));
    const ask = waAsks().find((a) => a.item.key.startsWith('work:agreed'))!;
    expect(ask.item.title).toContain(WORK.name);
    expect(ask.item.parts[0].text ?? ask.item.parts[0].caption).toContain('BRAKE PADS');
    expect(keyed('work:')).toEqual([]);
    expect((await db.orders.get(o.id))?.waSent).toBeUndefined();
    await tap();
    expect(keyed('work:agreed').length).toBe(1);
    expect(waAsks()).toEqual([]);
    expect((await db.orders.get(o.id))?.waSent?.map((x) => x.kind)).toContain('work');
  });

  it('a job typed in after the fact: nothing for the work group — not its check-in, its agreement or «Готово»', async () => {
    tapping = false;
    const c = await createCustomer({ name: 'Omar', phone: '050 765 4321', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const past = new Date(Date.now() - 20 * 86_400_000).toISOString().slice(0, 10);
    const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'M', number: '54321' }, make: 'Nissan', model: 'Sunny', name: c.name, phone: c.phone, docLanguage: 'en', complaint: '', arrivedNow: true, day: past });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'Oil change', unitPriceFils: 15000 });
    await approveAll(o.id);
    await quickInvoice(o.id, { day: past });
    await new Promise((r) => setTimeout(r, 300));
    expect(waAsks().filter((a) => a.item.key.startsWith('work:'))).toEqual([]);
  });
});
