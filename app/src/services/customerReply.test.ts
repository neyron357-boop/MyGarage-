import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import type { Order, OrderItem } from '../domain/types';
import { groupsOf } from '../domain/lineGroups';
import { setAiTransport } from './ai';
import { confirmByOwner } from './buyOk';
import { createCustomer } from './customers';
import { acceptCustomerAnswer, customerAnswerOf, dismissCustomerAnswer, undoCustomerAnswer, unseeAnswer, whichCarRequest } from './customerReply';
import { addItem, sendVersion } from './estimate';
import { setDiscount } from './discount';
import { answerLines, repriceLine, takeBack } from './flow';
import { quickInvoice } from './money';
import { addLineGroup, markGroupsSent } from './lineGroups';
import { setNewsTransport, type NewsItem } from './news';
import { lookAt } from './newsWatch';
import { checkIn } from './orders';
import { addQuoteOption, markOptionsSent, toggleOptionLine } from './quoteOptions';
import { ensureSeed } from './seed';
import { ensureLink, pageForSheet } from './clientPage';
import { orderFromSupplier } from './supplierOrder';
import { saveWaAuto, sendAsked, setWaAutoDelays, startWaAuto } from './waAuto';
import { waAsks } from './waConfirm';
import { refreshWa, setWaTransport } from './whatsapp';

/* v1.110 (the calm-decisions audit, D2, D3, D4, Н5): his answer is for what he saw, for the car he meant, kept in his words, undone. */

const MIN = 60_000;
const CHAT = '971501234567@c.us';
type Msg = { id: string; t: number; me?: boolean; text: string; type?: string; quote?: { id?: string; type: string; text: string; me: boolean } };
let msgs: Msg[] = [];
/** The reads of the chat: with quotes (`full`) or without. */
let reads: string[] = [];
let customerId = '';

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  msgs = [];
  reads = [];
  const c = await createCustomer({ name: 'Omar Test', phone: '050 123 4567', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  customerId = c.id;
  setWaTransport(async (path: string, init) => {
    if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
    if (path === 'chats') return { chats: [{ id: CHAT, name: 'Omar', group: false, phone: '971501234567', unread: 1, t: Date.now(), archived: false, pinned: false, muted: false, self: false, last: null }], total: 1, unread: 1 };
    if (path === 'messages') {
      const lite = !!init?.query?.lite;
      reads.push(lite ? 'lite' : 'full');
      return { messages: msgs.map((m) => ({ id: m.id, chat: CHAT, t: m.t, me: !!m.me, type: m.type ?? 'chat', text: m.text, ack: 0, ...(lite || !m.quote ? {} : { quote: m.quote }) })), more: false };
    }
    if (path === 'number') return { ok: true, chat: CHAT };
    throw new Error('not played: ' + path);
  });
  await refreshWa();
});
afterEach(() => {
  setWaTransport(undefined);
  setAiTransport(undefined);
  setNewsTransport(undefined);
});

let cars = 0;
const job = async (make: string, model: string, number: string): Promise<Order> =>
  checkIn({ customerId, plate: { emirate: 'DXB', code: 'K', number }, make, model, name: 'Omar Test', phone: '+971501234567', docLanguage: 'en', complaint: `Service ${++cars}`, arrivedNow: true });
const part = (o: Order, titleEn: string, aed: number, more: Partial<OrderItem> = {}) => addItem(o.id, { kind: 'part', block: 'A', titleEn, qty: 1, unitPriceFils: aed * 100, ...more });
/** The quote goes, as if `ago` minutes ago. */
async function quote(o: Order, ago: number) {
  const v = await sendVersion(o.id, { via: 'whatsapp' });
  // (a version is frozen: only here, in the raw store, its day is moved)
  await backdate(v.id, new Date(Date.now() - ago * MIN).toISOString());
  return v;
}
async function backdate(id: string, sentAt: string) {
  await db.open();
  const idb = db.backendDB();
  await new Promise<void>((done, fail) => {
    const tx = idb.transaction('versions', 'readwrite');
    const s = tx.objectStore('versions');
    const g = s.get(id);
    g.onsuccess = () => s.put({ ...g.result, sentAt });
    tx.oncomplete = () => done();
    tx.onerror = () => fail(tx.error);
  });
}
const wrote = (text: string, ago: number, more: Partial<Msg> = {}) => msgs.push({ id: uid(), t: Date.now() - ago * MIN, text, ...more });
const state = async (id: string) => (await db.items.get(id))!.approvalState;
const notes = async (o: Order) => (await db.decisions.where('orderId').equals(o.id).toArray()).map((d) => [d.decision, d.via, d.note]);

describe('D3: only what went to him before he wrote', () => {
  it('«ok» at 12:00 to the first quote does not agree the lines of the second, sent at 13:00', async () => {
    const o = await job('Toyota', 'Camry', '12345');
    const pads = await part(o, 'FRONT BRAKE PADS', 200);
    await quote(o, 120);
    wrote('ok', 60);
    const belt = await part(o, 'FAN BELT', 100);
    await quote(o, 10);
    const p = (await customerAnswerOf(o.id))!;
    expect(p).toMatchObject({ answer: { kind: 'all' }, agree: [pads.id], refuse: [] });
    await acceptCustomerAnswer(p);
    expect([await state(pads.id), await state(belt.id)]).toEqual(['approved', 'pending']);
  });

  it('«no» — only the first quote’s; a word before every quote waiting — nothing', async () => {
    const o = await job('Toyota', 'Camry', '12345');
    const pads = await part(o, 'FRONT BRAKE PADS', 200);
    await quote(o, 120);
    wrote('no', 60);
    await part(o, 'FAN BELT', 100);
    await quote(o, 10);
    expect(await customerAnswerOf(o.id)).toMatchObject({ answer: { kind: 'none' }, agree: [], refuse: [pads.id] });
    await answerLines([pads.id], 'approve');
    expect(await customerAnswerOf(o.id)).toBeUndefined();
  });

  it('the rules and the AI are given only the lines he saw', async () => {
    const o = await job('Toyota', 'Camry', '12345');
    const pads = await part(o, 'FRONT BRAKE PADS', 200);
    const oil = await part(o, 'ENGINE OIL', 200);
    await quote(o, 120);
    wrote('do the brakes, the oil I will bring', 60);
    await part(o, 'FAN BELT', 100);
    await quote(o, 10);
    const asked: unknown[] = [];
    setAiTransport(async (_kind, body) => {
      asked.push((body as { lines: string[] }).lines);
      return { kind: 'some', agree: [1], refuse: [2], confidence: 0.95 };
    });
    expect(await customerAnswerOf(o.id)).toMatchObject({ by: 'ai', agree: [pads.id], refuse: [oil.id] });
    expect(asked).toEqual([['FRONT BRAKE PADS', 'ENGINE OIL']]);
  });

  it('options and groups sent after his message are not what he answered', async () => {
    const o = await job('Toyota', 'Camry', '12345');
    const a = await part(o, 'FRONT BRAKE PADS ORIGINAL', 300);
    const b = await part(o, 'FRONT BRAKE PADS AFTERMARKET', 150);
    const one = await addQuoteOption(o.id);
    await toggleOptionLine(o.id, one.id, b.id);
    const two = await addQuoteOption(o.id);
    await toggleOptionLine(o.id, two.id, a.id);
    await toggleOptionLine(o.id, two.id, b.id);
    await markOptionsSent(o.id, [one.id, two.id]);
    msgs = [{ id: 'early', t: Date.now() - 30 * MIN, text: '2' }];
    expect(await customerAnswerOf(o.id)).toBeUndefined();
    msgs = [{ id: 'late', t: Date.now() + MIN, text: '2' }];
    expect(await customerAnswerOf(o.id)).toMatchObject({ answer: { kind: 'option', option: 2 }, optionId: two.id, agree: [b.id] });
    // «ok» to two options chooses none.
    msgs = [{ id: 'ok', t: Date.now() + MIN, text: 'ok' }];
    expect(await customerAnswerOf(o.id)).toBeUndefined();
  });
});

describe('D2: which car his words are about', () => {
  const two = async () => {
    const camry = await job('Toyota', 'Camry', '12345');
    const pads = await part(camry, 'FRONT BRAKE PADS', 400);
    await quote(camry, 120);
    const patrol = await job('Nissan', 'Patrol', '54321');
    const oil = await part(patrol, 'ENGINE OIL', 100);
    await quote(patrol, 90);
    return { camry, pads, patrol, oil };
  };

  it('«ok» with two cars waiting: neither is offered alone — the two to choose from; the tap answers that car, both are asked no more', async () => {
    const { camry, pads, patrol, oil } = await two();
    wrote('ok', 30);
    const p = (await customerAnswerOf(camry.id))!;
    expect(p.which?.map((w) => [w.orderId, w.job.car, w.job.plate, w.job.sumFils])).toEqual([
      [camry.id, 'Toyota Camry', 'K 12345', 42000],
      [patrol.id, 'Nissan Patrol', 'K 54321', 10500],
    ]);
    expect((await customerAnswerOf(patrol.id))!.which).toHaveLength(2);
    // Tapped on the Camry's screen — for the Patrol.
    const u = await acceptCustomerAnswer(p, [p.which![1]]);
    expect([await state(pads.id), await state(oil.id)]).toEqual(['pending', 'approved']);
    expect((await notes(patrol))[0]).toEqual(['approve', 'messenger', expect.stringContaining('«ok»')]);
    expect(await customerAnswerOf(camry.id)).toBeUndefined();
    expect(await customerAnswerOf(patrol.id)).toBeUndefined();
    // Taken back: the Patrol waits for him again as it did — both are asked about once more.
    await undoCustomerAnswer(u);
    expect([await state(pads.id), await state(oil.id)]).toEqual(['pending', 'pending']);
    expect((await customerAnswerOf(camry.id))!.which?.map((w) => w.orderId)).toEqual([camry.id, patrol.id]);
  });

  it('both chosen — each car’s own lines', async () => {
    const { camry, pads, oil } = await two();
    wrote('ok', 30);
    const p = (await customerAnswerOf(camry.id))!;
    await acceptCustomerAnswer(p, p.which);
    expect([await state(pads.id), await state(oil.id)]).toEqual(['approved', 'approved']);
  });

  it('the car named in the words — only its job, and not the other once it is answered', async () => {
    const { camry, patrol } = await two();
    wrote('ok for patrol', 30);
    expect(await customerAnswerOf(camry.id)).toBeUndefined();
    const p = (await customerAnswerOf(patrol.id))!;
    expect(p.which).toBeUndefined();
    expect(p.answer.kind).toBe('all');
    expect(reads).not.toContain('full');
    await acceptCustomerAnswer(p);
    expect(await customerAnswerOf(camry.id)).toBeUndefined();
  });

  it('the sum as he wrote it; «both» — each job its own', async () => {
    const { camry, patrol } = await two();
    wrote('420 ok', 30);
    expect((await customerAnswerOf(camry.id))!.answer.kind).toBe('all');
    expect(await customerAnswerOf(patrol.id)).toBeUndefined();
    wrote('both ok', 20);
    for (const o of [camry, patrol]) expect(await customerAnswerOf(o.id)).toMatchObject({ orderId: o.id, answer: { kind: 'all' } });
    expect((await customerAnswerOf(camry.id))!.which).toBeUndefined();
  });

  it('answered to our quote: the chat is read with the quotes only when the words do not say', async () => {
    const { camry, patrol } = await two();
    wrote('ok', 30, { quote: { type: 'chat', me: true, text: 'Hello Omar Test! Quotation for your Nissan Patrol (Dubai K 54321), job no. 77:' } });
    expect(await customerAnswerOf(camry.id)).toBeUndefined();
    expect(await customerAnswerOf(patrol.id)).toMatchObject({ orderId: patrol.id, answer: { kind: 'all' } });
    expect(reads.filter((r) => r === 'full')).toHaveLength(1);
  });

  it('a quote sent after his «ok» is no candidate', async () => {
    const camry = await job('Toyota', 'Camry', '12345');
    await part(camry, 'FRONT BRAKE PADS', 400);
    await quote(camry, 120);
    wrote('ok', 60);
    const patrol = await job('Nissan', 'Patrol', '54321');
    await part(patrol, 'ENGINE OIL', 100);
    await quote(patrol, 10);
    expect((await customerAnswerOf(camry.id))!.which).toBeUndefined();
    expect(await customerAnswerOf(patrol.id)).toBeUndefined();
  });

  it('one car agreed by hand after his «ok» — the other is still a question', async () => {
    const { camry, pads, patrol } = await two();
    wrote('ok', 30);
    await answerLines([pads.id], 'approve');
    expect(await customerAnswerOf(camry.id)).toBeUndefined();
    expect((await customerAnswerOf(patrol.id))!.which?.map((w) => w.orderId)).toEqual([patrol.id]);
  });

  it('only one car has such lines — it is that one', async () => {
    const { camry, patrol } = await two();
    await part(camry, 'FRONT BRAKE DISCS', 300);
    await quote(camry, 60);
    wrote('only pads', 30);
    expect((await customerAnswerOf(camry.id))!.which).toBeUndefined();
    expect(await customerAnswerOf(patrol.id)).toBeUndefined();
  });

  it('asked «which car?»: a numbered list in his language; his «2» answers it with his first word', async () => {
    const { camry, patrol, oil } = await two();
    wrote('Ok', 30);
    const p = (await customerAnswerOf(camry.id))!;
    const r = (await whichCarRequest(p))!;
    expect(r.customer.id).toBe(customerId);
    expect(r).toMatchObject({ template: 'whichCar', lang: 'en' });
    expect(r.text).toContain('“Ok”');
    expect(r.text).toContain('1. Toyota Camry · K 12345 — 420.00 AED\n2. Nissan Patrol · K 54321 — 105.00 AED');
    wrote(r.text, 20, { me: true });
    expect((await customerAnswerOf(camry.id))!.askedAt).toBe(msgs.at(-1)!.t);
    wrote('2', 10);
    expect(await customerAnswerOf(camry.id)).toBeUndefined();
    const q = (await customerAnswerOf(patrol.id))!;
    expect(q).toMatchObject({ msgId: msgs.at(-1)!.id, text: 'Ok · 2', answer: { kind: 'all' }, agree: [oil.id] });
    expect(q.which).toBeUndefined();
    // Something else written since — a bare number says nothing.
    msgs = msgs.slice(0, 2);
    wrote('We are open till 8', 15, { me: true });
    wrote('2', 10);
    expect(await customerAnswerOf(patrol.id)).toBeUndefined();
  });

  it('«ok» then «camry», nothing of ours between — the Camry agreed; «👍» — still the AI’s', async () => {
    const { camry, pads, patrol } = await two();
    wrote('ok', 30);
    wrote('Camry', 29);
    expect(await customerAnswerOf(camry.id)).toMatchObject({ text: 'ok · Camry', answer: { kind: 'all' }, agree: [pads.id] });
    expect(await customerAnswerOf(patrol.id)).toBeUndefined();
    msgs = [];
    wrote('👍', 20);
    setAiTransport(async () => ({ kind: 'all', agree: [], refuse: [], confidence: 0.9 }));
    expect((await customerAnswerOf(camry.id))!).toMatchObject({ by: 'ai', which: [{ orderId: camry.id }, { orderId: patrol.id }] });
  });

  it('× — not asked again on either; taken back — asked again', async () => {
    const { camry, patrol } = await two();
    wrote('ok', 30);
    const p = (await customerAnswerOf(camry.id))!;
    const seen = await dismissCustomerAnswer(p.which!.map((w) => w.orderId), p.msgId);
    expect(await customerAnswerOf(camry.id)).toBeUndefined();
    expect(await customerAnswerOf(patrol.id)).toBeUndefined();
    await unseeAnswer(p.msgId, seen);
    expect((await customerAnswerOf(patrol.id))!.which).toHaveLength(2);
  });

  it('the news: once, as a question, without his words kept', async () => {
    const told: NewsItem[] = [];
    setNewsTransport(async (n) => void told.push(n));
    const { camry } = await two();
    wrote('ok', 30);
    expect(await lookAt('971501234567', { type: 'chat' })).toBe(1);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({ key: `answer:${msgs[0].id}`, url: `#/orders/${camry.id}` });
    expect(told[0].title).toMatch(/Omar Test.*(машин|car)/);
    expect(told[0].body).toMatch(/«ok».*Camry.*Patrol/);
    const kept = (await db.news.get(`answer:${msgs[0].id}`))!;
    expect(`${kept.title} ${kept.body}`).not.toContain('ok');
  });

  it('«both»: one piece of news, both cars in it', async () => {
    const told: NewsItem[] = [];
    setNewsTransport(async (n) => void told.push(n));
    await two();
    wrote('both ok', 30);
    expect(await lookAt('971501234567', { type: 'chat' })).toBe(1);
    expect(told[0].title).toMatch(/Camry.*Patrol/);
    expect(told[0].body).toMatch(/525/);
  });
});

describe('D4 and Н5: his words kept with every kind of answer, and «Отменить»', () => {
  it('a group chosen by his «2»: agreed in WhatsApp in his words; a line added after it went — not agreed; undone — as it was', async () => {
    const o = await job('Toyota', 'Camry', '12345');
    const orig = await part(o, 'CV JOINT ORIGINAL', 600);
    const g2 = await addLineGroup(o.id, 'choice');
    const copy = await part(o, 'CV JOINT AFTERMARKET', 300, { group: g2.id });
    await markGroupsSent(o.id, groupsOf((await db.orders.get(o.id))!).map((g) => g.id));
    await new Promise((r) => setTimeout(r, 5));
    const late = await part(o, 'BOOT KIT', 50, { group: g2.id });
    msgs = [{ id: 'g', t: Date.now() + MIN, text: '2' }];
    const p = (await customerAnswerOf(o.id))!;
    expect(p).toMatchObject({ groupId: g2.id, agree: [copy.id] });
    const u = await acceptCustomerAnswer(p);
    expect([await state(orig.id), await state(copy.id), await state(late.id)]).toEqual(['draft', 'approved', 'draft']);
    expect(await notes(o)).toEqual([['approve', 'messenger', expect.stringContaining('«2»')]]);
    const was = (await db.orders.get(o.id))!;
    expect([was.groupOn, !!was.groupsSent?.answered]).toEqual([g2.id, true]);
    await undoCustomerAnswer(u);
    const now = (await db.orders.get(o.id))!;
    expect([now.groupOn === g2.id, now.groupsSent?.answered, now.answerSeen]).toEqual([false, undefined, undefined]);
    expect((await db.items.get(copy.id))!).toMatchObject({ approvalState: 'draft', unconfirmed: 'group' });
    // The groups wait for him again: his «2» is offered again.
    expect(await customerAnswerOf(o.id)).toMatchObject({ groupId: g2.id });
  });

  it('an option chosen by his «2»: the same', async () => {
    const o = await job('Toyota', 'Camry', '12345');
    const a = await part(o, 'FRONT BRAKE PADS ORIGINAL', 300);
    const b = await part(o, 'FRONT BRAKE PADS AFTERMARKET', 150);
    const one = await addQuoteOption(o.id);
    await toggleOptionLine(o.id, one.id, b.id);
    const two = await addQuoteOption(o.id);
    await toggleOptionLine(o.id, two.id, a.id);
    await toggleOptionLine(o.id, two.id, b.id);
    await markOptionsSent(o.id, [one.id, two.id]);
    msgs = [{ id: 'o', t: Date.now() + MIN, text: 'option 2' }];
    const u = await acceptCustomerAnswer((await customerAnswerOf(o.id))!);
    expect([await state(a.id), await state(b.id)]).toEqual(['draft', 'approved']);
    expect(await notes(o)).toEqual([['approve', 'messenger', expect.stringContaining('«option 2»')]]);
    await undoCustomerAnswer(u);
    expect((await db.items.get(a.id))!.unconfirmed).toBeUndefined();
    expect((await db.items.get(b.id))!.approvalState).toBe('draft');
    expect(await customerAnswerOf(o.id)).toMatchObject({ optionId: two.id });
  });

  it('some agreed, some refused: undone — both wait for him again, the quote with them', async () => {
    const o = await job('Toyota', 'Camry', '12345');
    const pads = await part(o, 'FRONT BRAKE PADS', 200);
    const discs = await part(o, 'FRONT BRAKE DISCS', 360);
    await quote(o, 60);
    wrote('only pads', 30);
    const u = await acceptCustomerAnswer((await customerAnswerOf(o.id))!);
    expect([await state(pads.id), await state(discs.id)]).toEqual(['approved', 'declined']);
    await undoCustomerAnswer(u);
    const items = await db.items.where('orderId').equals(o.id).toArray();
    expect(items.filter((i) => i.approvalState === 'pending').map((i) => i.titleEn).sort()).toEqual(['FRONT BRAKE DISCS', 'FRONT BRAKE PADS']);
    expect((await db.versions.where('orderId').equals(o.id).toArray()).map((v) => [v.status, v.answeredAt])).toEqual([['sent', undefined]]);
    // his words are offered again, and the taking back is in the history
    expect(await customerAnswerOf(o.id)).toMatchObject({ agree: [pads.id], refuse: [discs.id] });
    expect((await db.events.where('orderId').equals(o.id).toArray()).some((e) => e.type === 'answer_undone')).toBe(true);
    expect((await db.orders.get(o.id))!.answerSeen).toBeUndefined();
  });
});

describe('«Отменить» puts back all that recording changed (the review of v1.110)', () => {
  const discount = async (o: Order) => (await db.items.where('orderId').equals(o.id).toArray()).filter((i) => i.kind === 'discount').map((i) => [i.approvalState, i.unitPriceFils]);

  it.each(['no', 'ok'])('the discount of the quote, after «%s»', async (words) => {
    const o = await job('Toyota', 'Camry', '12345');
    await part(o, 'FRONT BRAKE PADS', 200);
    await part(o, 'FAN BELT', 100);
    await setDiscount(o.id, { pctBp: 1000 });
    await quote(o, 60);
    const before = await discount(o);
    expect(before).toEqual([['pending', expect.any(Number)]]);
    wrote(words, 30);
    const u = await acceptCustomerAnswer((await customerAnswerOf(o.id))!);
    // (all refused — of nothing left, kept for the line that comes back: v1.154.1)
    expect((await discount(o))[0]).toEqual(words === 'no' ? ['draft', 0] : ['approved', before[0][1]]);
    await undoCustomerAnswer(u);
    expect(await discount(o)).toEqual(before);
  });

  it('v1.111 (№128): the order to a shop prepared on his «ok» does not go once that is taken back', async () => {
    const o = await job('Toyota', 'Camry', '12345');
    const pads = await part(o, 'FRONT BRAKE PADS', 200);
    const shop = (await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655' } as never)) as string;
    await quote(o, 60);
    wrote('ok', 30);
    const u = await acceptCustomerAnswer((await customerAnswerOf(o.id))!);
    const lines = [{ itemId: pads.id, costFils: 12000, supplierId: shop }];
    await confirmByOwner(o.id, { by: 'spoken' }, lines, 'card');
    await orderFromSupplier(o.id, shop, [{ itemId: pads.id, costFils: 12000 }], { by: 'pickup', at: 'now' }, 'card');
    const order = waAsks().filter((a) => a.item.buy?.orderId === o.id);
    expect(order).toHaveLength(1);
    await undoCustomerAnswer(u);
    expect((await db.items.get(pads.id))!.approvalState).toBe('pending');
    // (still in the review until the watch, or his tap — then it does not stand)
    await expect(sendAsked(order)).rejects.toMatchObject({ code: 'buyOk.err.client' });
    expect(waAsks().filter((a) => a.item.buy?.orderId === o.id)).toHaveLength(0);
  });

  it('a group chosen: the discount and what was agreed and done in the group before', async () => {
    const o = await job('Toyota', 'Camry', '12345');
    const orig = await part(o, 'CV JOINT ORIGINAL', 600);
    await setDiscount(o.id, { pctBp: 1000 });
    await quote(o, 120);
    await answerLines((await db.items.where('orderId').equals(o.id).toArray()).map((i) => i.id), 'approve');
    await db.items.update(orig.id, { done: true });
    await addLineGroup(o.id, 'choice');
    const g2 = groupsOf((await db.orders.get(o.id))!)[1];
    await part(o, 'CV JOINT AFTERMARKET', 300, { group: g2.id });
    await markGroupsSent(o.id, groupsOf((await db.orders.get(o.id))!).map((g) => g.id));
    const shotOf = async () => (await db.items.where('orderId').equals(o.id).sortBy('id')).map((i) => [i.titleEn ?? i.kind, i.approvalState, i.done, i.unitPriceFils, i.unconfirmed]);
    const before = await shotOf();
    msgs = [{ id: 'g', t: Date.now() + MIN, text: '2' }];
    const u = await acceptCustomerAnswer((await customerAnswerOf(o.id))!);
    expect(await state(orig.id)).toBe('draft');
    await undoCustomerAnswer(u);
    expect(await shotOf()).toEqual(before);
  });

  it('what was changed since the tap stays as it was changed; an invoice out — nothing is taken back', async () => {
    const o = await job('Toyota', 'Camry', '12345');
    const pads = await part(o, 'FRONT BRAKE PADS', 200);
    await quote(o, 60);
    wrote('ok', 30);
    const u = await acceptCustomerAnswer((await customerAnswerOf(o.id))!);
    await db.items.update(pads.id, { detail: 'BOSCH', done: true });
    await undoCustomerAnswer(u);
    expect(await db.items.get(pads.id)).toMatchObject({ approvalState: 'pending', detail: 'BOSCH' });
    expect((await db.items.get(pads.id))!.done).toBeFalsy();
    const again = await acceptCustomerAnswer((await customerAnswerOf(o.id))!);
    await quickInvoice(o.id);
    await expect(undoCustomerAnswer(again)).rejects.toMatchObject({ code: 'err.invoiceExists' });
    expect(await state(pads.id)).toBe('approved');
  });

  it('a row read before a new price went to him records nothing', async () => {
    const o = await job('Toyota', 'Camry', '12345');
    const pads = await part(o, 'FRONT BRAKE PADS', 200);
    await quote(o, 60);
    wrote('ok', 30);
    const p = (await customerAnswerOf(o.id))!;
    await repriceLine(pads.id, 90000, 'send');
    await sendVersion(o.id, { via: 'whatsapp' });
    await expect(acceptCustomerAnswer(p)).rejects.toMatchObject({ code: 'err.answerOld' });
    expect(await state(pads.id)).toBe('pending');
  });
});

describe('which of his jobs may have been meant (the review of v1.110)', () => {
  it('«ok» while another car waits with options: asked which — that car is opened, not agreed from here', async () => {
    const camry = await job('Toyota', 'Camry', '12345');
    const pads = await part(camry, 'FRONT BRAKE PADS', 200);
    await quote(camry, 60);
    const patrol = await job('Nissan', 'Patrol', '54321');
    const a = await part(patrol, 'WATER PUMP ORIGINAL', 300);
    const b = await part(patrol, 'WATER PUMP AFTERMARKET', 150);
    const one = await addQuoteOption(patrol.id);
    await toggleOptionLine(patrol.id, one.id, b.id);
    const two = await addQuoteOption(patrol.id);
    await toggleOptionLine(patrol.id, two.id, a.id);
    await toggleOptionLine(patrol.id, two.id, b.id);
    await markOptionsSent(patrol.id, [one.id, two.id]);
    msgs = [{ id: 'k', t: Date.now() + MIN, text: 'ok' }];
    const p = (await customerAnswerOf(camry.id))!;
    expect(p.which?.map((w) => [w.orderId, !!w.blank])).toEqual([
      [camry.id, false],
      [patrol.id, true],
    ]);
    expect((await whichCarRequest(p))!.text).toContain('Patrol');
    await acceptCustomerAnswer(p, [p.which![0]]);
    expect(await state(pads.id)).toBe('approved');
  });

  it('a job carried over from Eaglecart to go on here is read as any other', async () => {
    const o = await job('Toyota', 'Camry', '12345');
    await db.orders.update(o.id, { imported: { source: 'eaglecart', ref: '1', history: false } as unknown as Order['imported'] });
    const pads = await part(o, 'FRONT BRAKE PADS', 200);
    await quote(o, 60);
    wrote('ok', 30);
    expect(await customerAnswerOf(o.id)).toMatchObject({ agree: [pads.id] });
  });
});

describe('after «Отменить»: the customer’s page and the work group (the second review of v1.110)', () => {
  it('v1.154.1: a quote agreed to, taken back, a line of it off: not on the page', async () => {
    const o = await job('Toyota', 'Camry', '12345');
    await part(o, 'WATER PUMP', 1000);
    const radiator = await part(o, 'RADIATOR', 500);
    await quote(o, 60);
    wrote('ok', 30);
    const link = await ensureLink(o.vehicleId);
    const quotes = async () => (await pageForSheet(link.id))!.page.visits.flatMap((v) => v.quotes ?? []).map((q) => q.total);
    const u = await acceptCustomerAnswer((await customerAnswerOf(o.id))!);
    expect(await quotes()).toEqual([157500]);
    await undoCustomerAnswer(u);
    expect(await quotes()).toEqual([]);
    await takeBack([radiator.id], { cancel: true });
    expect(await quotes()).toEqual([]);
  });

  it('a group chosen, taken back, the other one chosen: the page’s total is the job’s', async () => {
    const o = await job('Toyota', 'Camry', '12345');
    await part(o, 'CV JOINT ORIGINAL', 600);
    await addLineGroup(o.id, 'choice');
    const g2 = groupsOf((await db.orders.get(o.id))!)[1];
    await part(o, 'CV JOINT AFTERMARKET', 300, { group: g2.id });
    await markGroupsSent(o.id, groupsOf((await db.orders.get(o.id))!).map((g) => g.id));
    msgs = [{ id: 'g2', t: Date.now() + MIN, text: '2' }];
    const stage = (await db.orders.get(o.id))!.stage;
    await undoCustomerAnswer(await acceptCustomerAnswer((await customerAnswerOf(o.id))!));
    expect((await db.orders.get(o.id))!.stage).toBe(stage);
    const link = await ensureLink(o.vehicleId);
    const page = async () => (await pageForSheet(link.id))!.page;
    expect((await page()).visits.flatMap((v) => v.quotes ?? [])).toEqual([]);
    expect(JSON.stringify((await page()).visits.map((v) => v.events.map((e) => e.kind)))).not.toMatch(/agreed|work/);
    msgs.push({ id: 'g1', t: Date.now() + 2 * MIN, text: '1' });
    await acceptCustomerAnswer((await customerAnswerOf(o.id))!);
    const quotes = (await page()).visits.flatMap((v) => v.quotes ?? []);
    expect(quotes.map((q) => [q.total, q.lines.length])).toEqual([[63000, 1]]);
  });

  it('«Agreed — to do» still in the review goes with it', async () => {
    startWaAuto();
    setWaAutoDelays({ agree: 20 });
    await saveWaAuto('work', { to: { chat: '120363000000000001@g.us', name: 'Work' } });
    const o = await job('Toyota', 'Camry', '12345');
    await part(o, 'FRONT BRAKE PADS', 200);
    await quote(o, 60);
    wrote('ok', 30);
    const u = await acceptCustomerAnswer((await customerAnswerOf(o.id))!);
    const reports = () => waAsks().filter((a) => a.item.key.startsWith('work:agreed'));
    for (let i = 0; i < 100 && !reports().length; i++) await new Promise((r) => setTimeout(r, 20));
    expect(reports()).toHaveLength(1);
    await undoCustomerAnswer(u);
    await new Promise((r) => setTimeout(r, 150));
    expect(reports()).toEqual([]);
  });
});
