import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { dubaiDate, shiftDay } from '../domain/dates';
import { buildHistory } from '../domain/jobHistory';
import { priceSaidAt } from '../domain/offerSource';
import type { WaMessage } from '../domain/whatsapp';
import { confirmByOwner } from './buyOk';
import { createCustomer } from './customers';
import { addItem, updateItem } from './estimate';
import { checkIn, loadOrderBundle } from './orders';
import { setProcurement, saveSupplier, setReturnTerms } from './parts';
import { ensureSeed } from './seed';
import { askStill } from './shopAnswers';
import { orderedByHand, orderFromSupplier } from './supplierOrder';
import { recordLinkAsk, readReplies } from './waAsk';
import { saveWaAuto, sendAsked } from './waAuto';
import { resetWaAsks, waAsks } from './waConfirm';
import type { OutItem } from './waOutbox';
import { resetMarks } from './waSentMarks';
import { loadChats, refreshWa, setWaTransport, type WaCallInit } from './whatsapp';

/* v1.113 (the calm-decisions audit, release 2: A2, A4, A6, A22, Н9): the order to a shop and what the shop answers — all invented. */

const CHAT = '971507776655@c.us';
let sent: OutItem[] = [];
let msgs: WaMessage[] = [];
let says: 'sent' | 'queued' = 'sent';

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  await db.settings.update('main', { cashStartFils: 1000000 });
  resetWaAsks();
  resetMarks();
  sent = [];
  msgs = [];
  says = 'sent';
  setWaTransport(async (path: string, init: WaCallInit) => {
    if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 0, unread: 0 };
    if (path === 'chats') return { chats: [{ id: CHAT, name: 'Noor', phone: '971507776655', group: false, t: Date.now(), unread: 0, last: { me: false, type: 'chat', text: 'x' } }], total: 1, unread: 0 };
    if (path === 'messages') return { messages: msgs, more: false };
    if (path === 'number') return { ok: true, chat: CHAT };
    if (path === 'outbox' && !init?.body) return { items: [], queued: 0, failed: 0, sent: 0 };
    if (path === 'outbox') {
      const items = (init.body as { items: OutItem[] }).items;
      sent.push(...items);
      return { items: items.map((x) => ({ key: x.key, state: says })) };
    }
    throw new Error('not played: ' + path);
  });
  await refreshWa();
  await saveWaAuto('ask', { prices: 'cost' });
});
afterEach(() => setWaTransport(undefined));

let plates = 41000;
/** A company's job (nobody to ask) with a pump and two thermostats of one shop. */
async function job(shopId?: string) {
  const c = await createCustomer({ name: 'Fast Rent', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company', companyName: 'Fast Rent' });
  const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number: String(plates++) }, make: 'Toyota', model: 'Camry', name: c.name, phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
  const shop = shopId ?? ((await db.suppliers.add({ id: uid(), name: 'Noor Parts', phone: '+971507776655', whatsapp: '+971507776655', waBy: 'hand' } as never)) as string);
  const pump = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'WATER PUMP', qty: 1, unitPriceFils: 30000 });
  const thermo = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'THERMOSTAT', qty: 2, unitPriceFils: 9000 });
  return { o: (await db.orders.get(o.id))!, shop, pump, thermo };
}
type Job = Awaited<ReturnType<typeof job>>;
const buyBoth = async ({ o, shop, pump, thermo }: Job, by: 'deliver' | 'pickup' = 'deliver') => {
  const picks = [{ itemId: pump.id, costFils: 21000 }, { itemId: thermo.id, costFils: 6000 }];
  await confirmByOwner(o.id, { by: 'spoken' }, picks.map((p) => ({ ...p, supplierId: shop })), 'cash');
  await orderFromSupplier(o.id, shop, picks, by === 'deliver' ? { by } : { by, at: 'today at 17:00' }, 'cash');
  await sendAsked(waAsks());
  return sent.at(-1)!.parts[0].text!;
};
let n = 0;
const at0 = () => Date.now() + 2000;
const us = (text: string, t: number): WaMessage => ({ id: `true_${CHAT}_U${++n}`, chat: CHAT, t, me: true, type: 'chat', text, ack: 3 }) as WaMessage;
const he = (text: string, t: number, quote?: WaMessage): WaMessage => ({ id: `false_${CHAT}_H${++n}`, chat: CHAT, t, me: false, type: 'chat', text, ack: 0, ...(quote ? { quote: { id: quote.id, text: quote.text ?? '' } } : {}) }) as WaMessage;
/** The order as it was sent before v1.115 — with its question of the return. */
const askedOfOld = (text: string) => text.replace('Thank you!', 'If a part does not fit, how many days to return it?\nThank you!');
const read = async (...m: WaMessage[]) => {
  msgs = m;
  await loadChats(true);
  await readReplies();
};
const line = async (i: { id: string }) => (await db.items.get(i.id))!;
const history = async (id: string) => {
  const b = (await loadOrderBundle(id))!;
  return buildHistory({ order: b.order, items: b.items, events: b.events, versions: b.versions, decisions: b.decisions, invoices: b.invoices, payments: b.payments, debts: b.debts, messages: b.messages });
};

describe('the order and its answer', () => {
  it('says ORDER and the number, «+ VAT», the total with VAT — and asks nothing (v1.115, №131)', async () => {
    const j = await job();
    const text = await buyBoth(j);
    expect(text).toContain(`ORDER ${j.o.number} — please send:\n1. WATER PUMP — 210.00 AED + VAT\n2. THERMOSTAT × 2 — 60.00 AED + VAT each\nTotal with VAT: 346.50 AED\n`);
    expect(text).not.toContain('?');
    expect(text).toContain('Please deliver to the garage.\nThank you!');
  });

  it('a shop that sells this part without VAT: said on the line, not counted', async () => {
    const j = await job();
    await db.items.update(j.pump.id, { purchaseVatFils: 0 });
    const text = await buyBoth(j);
    expect(text).toContain('1. WATER PUMP — 210.00 AED, no VAT');
    expect(text).toContain('Total with VAT: 336.00 AED');
  });

  it('«1 hour. 7 days return» — on both lines, in the history, once', async () => {
    const j = await job();
    const text = await buyBoth(j);
    const t = at0();
    const m = [us(text, t), he('ok 1 hour', t + 60_000), he('7 days return', t + 120_000)];
    await read(...m);
    await read(...m);
    for (const i of [j.pump, j.thermo]) {
      const l = await line(i);
      expect(l.returnBy).toBe(shiftDay(dubaiDate(l.orderedAt!), 7));
      expect(Date.parse(l.expectedAt!)).toBe(Math.round((t + 60_000) / 1) + 3600_000);
      expect(l.shopSaid?.back?.who).toBe('Noor Parts');
    }
    const h = (await history(j.o.id)).filter((e) => e.what === 'shopSaid');
    expect(h).toHaveLength(2);
    expect(h.map((e) => e.days).filter((d) => d !== undefined)).toEqual([7]);
    // no price was read out of it, no line is «not available»
    expect((await line(j.pump)).costPriceFils).toBe(21000);
    expect((await line(j.pump)).offers ?? []).toEqual([]);
  });

  it('what the manager set himself stays; a newer word of the shop takes the older one’s place', async () => {
    const j = await job();
    const text = await buyBoth(j);
    await setReturnTerms(j.pump.id, { returnBy: '2027-01-30' });
    const t = at0();
    await read(us(text, t), he('no return', t + 60_000), he('ok 3 days return', t + 120_000));
    expect((await line(j.pump)).returnBy).toBe('2027-01-30');
    const l = await line(j.thermo);
    expect([l.noReturn, l.returnBy]).toEqual([undefined, shiftDay(dubaiDate(l.orderedAt!), 3)]);
  });

  it('another request of ours, another talk, another message quoted — not this order’s', async () => {
    const j = await job();
    const text = await buyBoth(j);
    const t = at0();
    const other = us('Radiator hose for Patrol?', t + 30_000);
    await read(us(text, t), other, he('1 hour', t + 60_000), he('no return', t + 90_000, other));
    expect((await line(j.pump)).expectedAt).toBeUndefined();
    expect((await line(j.pump)).noReturn).toBeUndefined();
    // …but one that quotes the order is, whatever was said between
    const order = us(text, t);
    await read(order, other, he('2 hours', t + 60_000, order));
    expect(Date.parse((await line(j.pump)).expectedAt!)).toBe(t + 60_000 + 7200_000);
  });

  it('ordered again from another shop: the first shop’s terms go', async () => {
    const j = await job();
    const text = await buyBoth(j);
    const t = at0();
    await read(us(text, t), he('7 days return, tomorrow', t + 60_000), he('tomorrow', t + 61_000));
    expect((await line(j.pump)).returnBy).toBeTruthy();
    expect((await line(j.pump)).expectedAt).toBeTruthy();
    await setProcurement(j.pump.id, { status: 'needed' });
    await setProcurement(j.pump.id, { status: 'ordered', supplierId: 'other' });
    const l = await line(j.pump);
    expect([l.returnBy, l.expectedAt, l.shopSaid]).toEqual([undefined, undefined, undefined]);
  });

  it('collected by us: «7 days return» is the return, a bare «7 days» only when the order asked (before v1.115); «1 hour» was not asked', async () => {
    const j = await job();
    const text = await buyBoth(j, 'pickup');
    expect(text).toContain(`ORDER ${j.o.number} — please prepare:`);
    const t = at0();
    await read(us(text, t), he('7 days', t + 60_000), he('1 hour', t + 90_000));
    expect((await line(j.pump)).returnBy).toBeUndefined();
    await read(us(text, t), he('5 days return', t + 120_000));
    expect((await line(j.pump)).returnBy).toBe(shiftDay(dubaiDate((await line(j.pump)).orderedAt!), 5));
  });

  it('an order of before v1.115 asked how many days: a bare «7 days» answers it', async () => {
    const j = await job();
    const asked = askedOfOld(await buyBoth(j, 'pickup'));
    const t = at0();
    await read(us(asked, t), he('7 days', t + 60_000), he('1 hour', t + 90_000));
    expect((await line(j.pump)).returnBy).toBe(shiftDay(dubaiDate((await line(j.pump)).orderedAt!), 7));
    expect((await line(j.pump)).shopSaid?.when).toBeUndefined();
  });
});

describe('an old price asked again', () => {
  const OLD = '2026-01-05T08:00:00.000Z';
  const ask = async (j: Job) => {
    await recordLinkAsk(j.o.id, j.shop, [await line(j.pump), await line(j.thermo)], '*Toyota Camry*\n\n1. WATER PUMP\n2. THERMOSTAT × 2');
    await updateItem(j.pump.id, { offers: [{ id: 'p', kind: 'oem', costFils: 21000, supplierId: j.shop, msg: 'false_old_1', still: OLD } as never] });
    await updateItem(j.thermo.id, { offers: [{ id: 't', kind: 'oem', costFils: 6000, supplierId: j.shop, msg: 'false_old_1', still: OLD } as never] });
    const pump = await line(j.pump);
    await askStill(j.o.id, j.shop, [{ itemId: j.pump.id, costFils: 21000, offer: pump.offers![0] }]);
    return pump;
  };

  it('goes only after the manager’s «Отправить», is not an order, is in the history once it went', async () => {
    const j = await job();
    await ask(j);
    expect(sent).toHaveLength(0);
    expect(waAsks()).toHaveLength(1);
    expect((await history(j.o.id)).some((e) => e.what === 'shopAsked')).toBe(false);
    await sendAsked(waAsks());
    expect(sent[0].parts[0].text).toContain(`JOB ${j.o.number} — is your price still the same?\n1. WATER PUMP (original) — 210.00 AED + VAT\n\nPRICE ONLY — not an order yet.`);
    expect(sent[0]).not.toHaveProperty('still');
    expect((await history(j.o.id)).filter((e) => e.what === 'shopAsked')).toMatchObject([{ word: 'Noor Parts', names: ['WATER PUMP'] }]);
    expect((await line(j.pump)).procurementStatus ?? 'needed').toBe('needed');
  });

  it('«yes same» — the price is of today, only of the part asked', async () => {
    const j = await job();
    await ask(j);
    await sendAsked(waAsks());
    const t = at0();
    await read(us(sent[0].parts[0].text!, t), he('Yes same price', t + 60_000));
    const p = await line(j.pump);
    expect(priceSaidAt(p, { offer: p.offers![0], costFils: 21000 })).toBe(new Date(t + 60_000).toISOString());
    expect((await line(j.thermo)).offers![0].still).toBe(OLD);
    expect((await history(j.o.id)).filter((e) => e.what === 'shopSaid')).toMatchObject([{ via: 'still' }]);
  });

  it('a new price after it — on that part; «not available» — that part only is gone', async () => {
    const j = await job();
    await ask(j);
    await sendAsked(waAsks());
    const text = sent[0].parts[0].text!;
    const t = at0();
    await read(us(text, t), he('235', t + 60_000));
    expect((await line(j.pump)).offers!.map((o) => o.costFils)).toContain(23500);
    expect((await line(j.thermo)).offers!.map((o) => o.costFils)).toEqual([6000]);
    await read(us(text, t), he('235', t + 60_000), he('not available', t + 120_000));
    expect((await line(j.pump)).offers!.filter((o) => !o.na)).toEqual([]);
    expect((await line(j.pump)).offers!.some((o) => o.na)).toBe(true);
    expect((await line(j.thermo)).offers!.map((o) => [o.costFils, !!o.na])).toEqual([[6000, false]]);
  });

  it('a price out of the history, on the line itself: «same» makes it of today too', async () => {
    const j = await job();
    await db.items.update(j.pump.id, { supplierId: j.shop, costPriceFils: 21000, costFrom: { fils: 21000, at: OLD } as never });
    await askStill(j.o.id, j.shop, [{ itemId: j.pump.id, costFils: 21000 }]);
    await sendAsked(waAsks());
    const t = at0();
    await read(us(sent[0].parts[0].text!, t), he('ok same', t + 60_000));
    expect(priceSaidAt(await line(j.pump), { costFils: 21000 })).toBe(new Date(t + 60_000).toISOString());
  });
});

/* The faults the independent review of 23/12 found, each as it was found. */
describe('whose answer it is', () => {
  const OLD = '2026-01-05T08:00:00.000Z';
  const offer = (id: string, kind: 'oem' | 'aftermarket', costFils: number, shop: string) => ({ id, kind, costFils, supplierId: shop, msg: 'false_old_1' }) as never;
  /** The pump's old price asked again; the question as it went. */
  const asked = async (j: Job, offers = [offer('p', 'oem', 21000, j.shop)]) => {
    await updateItem(j.pump.id, { offers });
    await askStill(j.o.id, j.shop, [{ itemId: j.pump.id, costFils: 21000, offer: (await line(j.pump)).offers![0] }]);
    await sendAsked(waAsks());
    return sent.at(-1)!.parts[0].text!;
  };
  const still = async (j: Job) => (await line(j.pump)).offers?.map((o) => o.still);

  it('«ok» is not «the same»; «yes» — only right after the question; «increased» takes it back', async () => {
    const j = await job();
    const q = await asked(j);
    const t = at0();
    const m = [us(q, t), he('price increased', t + 1000), us('ok tell me the new one', t + 2000), he('yes boss', t + 3000)];
    await read(...m);
    expect(await still(j)).toEqual([undefined]);
    await read(us(q, t), he('ok', t + 1000));
    expect(await still(j)).toEqual([undefined]);
    // «good morning, open now?» — «yes» is to that
    await read(us(q, t), us('Good morning, are you open now?', t + 1000), he('Yes boss', t + 2000));
    expect(await still(j)).toEqual([undefined]);
    const ok = [us(q, t), he('yes same', t + 1000)];
    await read(...ok);
    expect(await still(j)).toEqual([new Date(t + 1000).toISOString()]);
    await read(...ok, he('sorry price changed', t + 5000));
    expect(await still(j)).toEqual([undefined]);
  });

  it('two jobs of the same car: the answer goes by the number of the question', async () => {
    const a = await job();
    const b = await job(a.shop);
    for (const j of [a, b]) await recordLinkAsk(j.o.id, j.shop, [await line(j.pump)], '*Toyota Camry*\n\n1. WATER PUMP');
    const q = await asked(a);
    const t = at0();
    await read(us(q, t), he('235', t + 1000));
    expect((await line(a.pump)).offers!.map((o) => [o.kind, o.costFils, !!o.unsure])).toEqual([['oem', 23500, false]]);
    expect((await line(b.pump)).offers ?? []).toEqual([]);
  });

  it('his numbers are those of the question, not of the first request', async () => {
    const j = await job();
    const hose = await addItem(j.o.id, { kind: 'part', block: 'A', titleEn: 'RADIATOR HOSE', qty: 1, unitPriceFils: 9000 });
    await recordLinkAsk(j.o.id, j.shop, [await line(j.pump), await line(j.thermo), await line(hose)], '*Toyota Camry*\n\n1. WATER PUMP\n2. THERMOSTAT × 2\n3. RADIATOR HOSE');
    for (const [i, fils] of [[j.pump, 50000], [j.thermo, 16000], [hose, 19000]] as const) await updateItem(i.id, { offers: [offer(i.id, 'oem', fils, j.shop)] });
    await askStill(j.o.id, j.shop, await Promise.all([[j.thermo, 16000] as const, [hose, 19000] as const].map(async ([i, costFils]) => ({ itemId: i.id, costFils, offer: (await line(i)).offers![0] }))));
    await sendAsked(waAsks());
    const t = at0();
    await read(us(sent.at(-1)!.parts[0].text!, t), he('1. 165\n2. 195', t + 1000));
    const cost = async (i: { id: string }) => (await line(i)).offers!.map((o) => o.costFils);
    expect([await cost(j.pump), await cost(j.thermo), await cost(hose)]).toEqual([[50000], [16500], [19500]]);
  });

  it('asked about the original: his copy stays as it was', async () => {
    const j = await job();
    const q = await asked(j, [offer('p', 'oem', 21000, j.shop), offer('c', 'aftermarket', 12000, j.shop)]);
    const t = at0();
    const kinds = async () => (await line(j.pump)).offers!.map((o) => [o.kind, o.na ? 'no' : o.costFils, !!o.still]).sort();
    await read(us(q, t), he('yes same', t + 1000));
    expect(await kinds()).toEqual([['aftermarket', 12000, false], ['oem', 21000, true]]);
    await read(us(q, t), he('235', t + 2000));
    expect(await kinds()).toEqual([['aftermarket', 12000, false], ['oem', 23500, false]]);
  });

  it('asked about the original: «not available» — the copy is still there', async () => {
    const j = await job();
    const q = await asked(j, [offer('p', 'oem', 21000, j.shop), offer('c', 'aftermarket', 12000, j.shop)]);
    const t = at0();
    await read(us(q, t), he('not available', t + 1000));
    expect((await line(j.pump)).offers!.map((o) => [o.kind, o.na ? 'no' : o.costFils]).sort()).toEqual([['aftermarket', 12000], ['oem', 'no']]);
  });

  it('an old «same» is not put on a price said later, however often the chat is read', async () => {
    const j = await job();
    const q = await asked(j);
    const t = at0() - 4 * 3600_000;
    const m = [us(q, t), he('yes same', t + 1000), he('now 250', t + 3 * 3600_000)];
    await read(...m);
    await read(...m);
    expect((await line(j.pump)).offers!.map((o) => [o.costFils, o.still])).toEqual([[25000, undefined]]);
  });

  it('a part whose name begins another’s is not that part', async () => {
    const j = await job();
    const oil = await addItem(j.o.id, { kind: 'part', block: 'A', titleEn: 'ENGINE OIL', qty: 1, unitPriceFils: 9000 });
    const filter = await addItem(j.o.id, { kind: 'part', block: 'A', titleEn: 'ENGINE OIL FILTER', qty: 1, unitPriceFils: 3000 });
    for (const i of [oil, filter]) await setProcurement(i.id, { status: 'ordered', supplierId: j.shop });
    const t = at0();
    await read(us(`ORDER ${j.o.number} — please prepare:\n1. ENGINE OIL FILTER × 1 — 30.00 AED + VAT`, t), he('no return', t + 1000));
    expect([(await line(oil)).noReturn, (await line(filter)).noReturn]).toEqual([undefined, true]);
  });

  it('two orders, no word between them: «1 hour» is of neither; one that names its part — of that one', async () => {
    const a = await job();
    const b = await job(a.shop);
    const t = at0();
    const text = (j: Job, name: string) => `ORDER ${j.o.number} — please send:\n1. ${name} — 60.00 AED + VAT`;
    await setProcurement(a.pump.id, { status: 'ordered', supplierId: a.shop });
    await setProcurement(b.thermo.id, { status: 'ordered', supplierId: a.shop });
    const m = [us(text(a, 'WATER PUMP'), t), us(text(b, 'THERMOSTAT'), t + 1000)];
    await read(...m, he('1 hour', t + 2000));
    expect([(await line(a.pump)).expectedAt, (await line(b.thermo)).expectedAt]).toEqual([undefined, undefined]);
    await read(...m, he('no return', t + 3000, m[0]));
    expect([(await line(a.pump)).noReturn, (await line(b.thermo)).noReturn]).toEqual([true, undefined]);
  });

  it('«tomorrow 10», «14» after an order are no prices', async () => {
    const j = await job();
    await recordLinkAsk(j.o.id, j.shop, [await line(j.pump), await line(j.thermo)], '*Toyota Camry*\n\n1. WATER PUMP\n2. THERMOSTAT × 2');
    const text = await buyBoth(j);
    const t = at0();
    await read(us(text, t), he('tomorrow 10', t + 1000), he('14', t + 2000));
    expect((await line(j.pump)).offers ?? []).toEqual([]);
    expect((await line(j.pump)).shopSaid?.when).toBeTruthy();
  });

  it('ordered a second time: from that day, the first words gone', async () => {
    const j = await job();
    await setProcurement(j.pump.id, { status: 'ordered', supplierId: j.shop });
    await db.items.update(j.pump.id, { orderedAt: '2026-01-05T08:00:00.000Z', returnBy: '2026-01-12', shopSaid: { by: j.shop, back: { at: OLD, who: 'Noor Parts' } } });
    const text = await buyBoth(j);
    expect((await line(j.pump)).returnBy).toBeUndefined();
    const t = at0();
    await read(us(text, t), he('7 days return', t + 1000));
    expect((await line(j.pump)).returnBy).toBe(shiftDay(dubaiDate(new Date(t)), 7));
    expect((await line(j.pump)).orderedAt! > OLD).toBe(true);
  });

  it('«без VAT» of one shop is not said to another; one question a part at a time', async () => {
    const j = await job();
    await db.items.update(j.pump.id, { supplierId: 'x', purchaseVatFils: 0 });
    const text = await buyBoth(j);
    expect(text).toContain('1. WATER PUMP — 210.00 AED + VAT\n');
    expect(text).toContain('Total with VAT: 346.50 AED');
    const k = await job(j.shop);
    await askStill(k.o.id, k.shop, [{ itemId: k.pump.id, costFils: 21000 }]);
    await askStill(k.o.id, k.shop, [{ itemId: k.pump.id, costFils: 21000 }]);
    expect(waAsks().filter((a) => a.item.still)).toHaveLength(1);
  });

  it('what is not the new price: how much it moved, a number after our words about something else, another part', async () => {
    const j = await job();
    const q = await asked(j);
    const t = at0();
    let k = 0;
    const cost = async () => (await line(j.pump)).offers!.map((o) => (o.na ? 'no' : o.costFils));
    for (const w of ['20 more', 'increase 20', 'price increased 20', '+10', 'extra 15', 'yes same but 10 more', 'fuel pump 300']) {
      await read(us(q, t), he(w, t + 1000 + ++k));
      expect(await cost(), w).toContain(21000);
    }
    expect(await cost()).not.toContain(2000);
    for (const w of ['Logo price?', 'Total how much for all?', 'Window regulator?', 'Fuel pump how much bro?']) {
      await read(us(q, t), he('yes same', t + 2000), us(w, t + 3000), he('450', t + 4000 + ++k));
      expect(await cost(), w).toContain(21000);
    }
    await read(us(q, t), us('hello bro?', t + 5000), he('increased 235', t + 6000));
    expect(await cost()).toContain(23500);
    expect(await cost()).not.toContain(21000);
  });

  it('two numbers to one price: the old one stays, none of them is «original» for certain', async () => {
    const j = await job();
    const q = await asked(j);
    const t = at0();
    await read(us(q, t), he('230/120', t + 1000));
    const offers = (await line(j.pump)).offers!;
    expect(offers.some((o) => o.costFils === 21000 && !o.unsure)).toBe(true);
    expect(offers.filter((o) => o.costFils !== 21000).every((o) => o.unsure)).toBe(true);
  });

  it('two lines of one name: the copy asked about — the copy’s line', async () => {
    let shop: string | undefined;
    for (let n = 0; n < 4; n++) {
      const j = await job(shop);
      shop = j.shop;
      const [a, b] = [await addItem(j.o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS', qty: 1 }), await addItem(j.o.id, { kind: 'part', block: 'A', titleEn: 'BRAKE PADS', qty: 1 })];
      await updateItem(a.id, { offers: [offer('a', 'oem', 40000, j.shop)] });
      await updateItem(b.id, { offers: [offer('b', 'aftermarket', 12000, j.shop)] });
      await askStill(j.o.id, j.shop, [{ itemId: b.id, costFils: 12000, offer: (await line(b)).offers![0] }]);
      await sendAsked(waAsks());
      const t = at0();
      await read(us(sent.at(-1)!.parts[0].text!, t), he('150', t + 1000));
      expect([n, (await line(a)).offers!.map((o) => o.costFils), (await line(b)).offers!.map((o) => o.costFils)]).toEqual([n, [40000], [15000]]);
    }
  });

  it('two orders waiting: «14» is of neither and no price', async () => {
    const a = await job();
    const b = await job(a.shop);
    for (const j of [a, b]) await recordLinkAsk(j.o.id, j.shop, [await line(j.pump)], '*Toyota Camry*\n\n1. WATER PUMP');
    const t = at0();
    const text = (j: Job) => `ORDER ${j.o.number} — please send:\n1. WATER PUMP — 60.00 AED + VAT`;
    await read(us(text(a), t), us(text(b), t + 1000), he('14', t + 2000));
    expect([(await line(a.pump)).offers ?? [], (await line(b.pump)).offers ?? []]).toEqual([[], []]);
  });

  it('«no» to the first question, «same» to the next: read again and again — nothing is written any more', async () => {
    const j = await job();
    const q = await asked(j);
    const t = at0();
    const m = [us(q, t), he('not sure maybe price changed', t + 1000), us(q, t + 2000), he('yes same', t + 3000)];
    await read(...m);
    expect(await still(j)).toEqual([new Date(t + 3000).toISOString()]);
    let writes = 0;
    const hook = () => { writes++; };
    db.items.hook('updating', hook);
    await read(...m);
    await read(...m);
    db.items.hook('updating').unsubscribe(hook);
    expect(writes).toBe(0);
  });

  it('the question does not cut the first request’s talk short', async () => {
    const j = await job();
    const old = Date.now() - 4 * 24 * 3600_000;
    await recordLinkAsk(j.o.id, j.shop, [await line(j.pump), await line(j.thermo)], '*Toyota Camry*\n\n1. WATER PUMP\n2. THERMOSTAT × 2');
    const o = (await db.orders.get(j.o.id))!;
    await db.orders.update(j.o.id, { asks: o.asks!.map((a) => ({ ...a, at: new Date(old).toISOString() })) });
    const q = await asked(j);
    const t = at0();
    const m = [us('*Toyota Camry*\n\n1. WATER PUMP\n2. THERMOSTAT × 2', old), us(q, t), he('235', t + 1000)];
    await read(...m);
    await read(...m, he('thermostat 75', t + 2000));
    expect((await line(j.pump)).offers!.map((x) => x.costFils)).toEqual([23500]);
    expect((await line(j.thermo)).offers?.map((x) => x.costFils)).toEqual([7500]);
  });

  it('ordered again by hand from another shop, «Отменить» — as it was', async () => {
    const j = await job();
    const other = await saveSupplier({ name: 'Delta Parts', phone: '0501234567' });
    const was = { orderedAt: OLD, returnBy: '2026-01-12', costPriceFils: 21000, supplierId: j.shop, procurementStatus: 'ordered' as const, shopSaid: { by: j.shop, back: { at: OLD, who: 'Noor Parts' } } };
    await db.items.update(j.pump.id, was);
    const again = { itemId: j.pump.id, costFils: 20000, again: true as const };
    await confirmByOwner(j.o.id, { by: 'spoken' }, [{ itemId: j.pump.id, costFils: 20000, supplierId: other.id }], 'card');
    const { undo } = await orderedByHand({ buy: { orderId: j.o.id, supplierId: other.id, lines: [again], pay: 'card' } } as never);
    expect((await line(j.pump)).supplierId).toBe(other.id);
    await undo();
    expect(await line(j.pump)).toMatchObject(was);
  });

  const kinds = async (i: { id: string }) => (await line(i)).offers!.map((o) => `${o.kind} ${o.na ? 'no' : o.costFils}`).sort();
  it('the original and a copy in one answer: the copy is not measured against the original', async () => {
    const j = await job();
    const t = at0();
    const q = await asked(j);
    await read(us(q, t), he('235 org 90 dup', t + 1000));
    expect(await kinds(j.pump)).toEqual(['aftermarket 9000', 'oem 23500']);
  });

  it('the sum of two pieces is not the price of one; «65 each» is', async () => {
    const j = await job();
    await updateItem(j.thermo.id, { offers: [offer('t', 'oem', 6000, j.shop)] });
    await askStill(j.o.id, j.shop, [{ itemId: j.thermo.id, costFils: 6000, offer: (await line(j.thermo)).offers![0] }]);
    await sendAsked(waAsks());
    const q = sent.at(-1)!.parts[0].text!;
    const t = at0();
    for (const w of ['120', '120 both', '130 for 2 pcs']) {
      await read(us(q, t), he(w, t + 1000));
      expect(await kinds(j.thermo), w).toEqual(['oem 6000']);
    }
    await read(us(q, t), he('65 each', t + 2000));
    expect(await kinds(j.thermo)).toEqual(['oem 6500']);
  });

  it('«pump same, other not available» — nothing is taken off; «not available» — both', async () => {
    const j = await job();
    await updateItem(j.pump.id, { offers: [offer('p', 'oem', 21000, j.shop)] });
    await updateItem(j.thermo.id, { offers: [offer('t', 'oem', 6000, j.shop)] });
    await askStill(j.o.id, j.shop, [{ itemId: j.pump.id, costFils: 21000, offer: (await line(j.pump)).offers![0] }, { itemId: j.thermo.id, costFils: 6000, offer: (await line(j.thermo)).offers![0] }]);
    await sendAsked(waAsks());
    const q = sent.at(-1)!.parts[0].text!;
    const t = at0();
    for (const w of ['pump same\nother not available', '1 same\n2 not available', 'first same second not available']) {
      await read(us(q, t), he(w, t + 1000));
      expect([await kinds(j.pump), await kinds(j.thermo)], w).toEqual([['oem 21000'], ['oem 6000']]);
    }
    await read(us(q, t), he('not available', t + 2000));
    expect([await kinds(j.pump), await kinds(j.thermo)]).toEqual([['oem no'], ['oem no']]);
  });

  it('«yes same», then «finished» — it is gone, however often read; «sorry, same price» after «not available» — the line’s price is of today', async () => {
    const j = await job();
    const q = await asked(j);
    const t = at0();
    const gone = [us(q, t), he('yes same', t + 1000), he('sorry finished', t + 2000)];
    for (let k = 0; k < 3; k++) {
      await read(...gone);
      expect(await kinds(j.pump)).toEqual(['oem no']);
    }
    await db.items.update(j.pump.id, { supplierId: j.shop, costPriceFils: 21000 });
    await read(...gone, he('sorry available same price', t + 3000));
    const i = await line(j.pump);
    expect(priceSaidAt(i, { supplierId: j.shop, costFils: 21000 })).toBe(new Date(t + 3000).toISOString());
  });

  it('two parts: what he said of one is not taken for the other, nor two answers in one line', async () => {
    const both = async () => {
      const j = await job((await db.suppliers.toArray()).find((x) => x.name === 'Noor Parts')?.id);
      await updateItem(j.pump.id, { offers: [offer('p', 'oem', 21000, j.shop)] });
      await updateItem(j.thermo.id, { offers: [offer('t', 'oem', 6000, j.shop)] });
      await askStill(j.o.id, j.shop, [{ itemId: j.pump.id, costFils: 21000, offer: (await line(j.pump)).offers![0] }, { itemId: j.thermo.id, costFils: 6000, offer: (await line(j.thermo)).offers![0] }]);
      await sendAsked(waAsks());
      return { j, q: sent.at(-1)!.parts[0].text! };
    };
    const t = at0();
    let { j, q } = await both();
    const m = [us(q, t), he('thermostat not available', t + 1000), us('pump?', t + 2000), he('available same', t + 3000)];
    await read(...m);
    await read(...m);
    expect([await kinds(j.pump), await kinds(j.thermo), (await line(j.thermo)).offers![0].still]).toEqual([['oem 21000'], ['oem no'], undefined]);
    ({ j, q } = await both());
    for (const w of ['pump no have, thermostat same', 'thermostat same, pump not available', 'thermostat ok pump no stock']) {
      await read(us(q, t), he(w, t + 4000));
      expect([await kinds(j.pump), await kinds(j.thermo)], w).toEqual([['oem 21000'], ['oem 6000']]);
    }
  });

  it('what is not wholly plain is left to the manager: no price moves', async () => {
    const j = await job();
    const q = await asked(j);
    const t = at0();
    for (const w of ['235 copy 130', '235, copy 130', '235 dup 130', '120 total', 'original not available, copy 130', 'come see, 180 maybe']) {
      await read(us(q, t), he(w, t + 1000));
      expect(await kinds(j.pump), w).toEqual(['oem 21000']);
    }
  });

  it('«yes same», «ok send», «sorry not available» — gone; «235», «ok», «same» — 235', async () => {
    const j = await job();
    const q = await asked(j);
    const t = at0();
    await read(us(q, t), he('yes same', t + 1000), us('ok send', t + 2000), he('sorry not available', t + 3000));
    expect(await kinds(j.pump)).toEqual(['oem no']);
    const k = await job(j.shop);
    const q2 = await asked(k);
    await read(us(q2, t), he('235', t + 4000), us('ok', t + 5000), he('same', t + 6000));
    expect(await kinds(k.pump)).toEqual(['oem 23500']);
  });

  it('our own question about a copy: its price is the copy’s', async () => {
    const j = await job();
    const q = await asked(j);
    const t = at0();
    await read(us(q, t), he('yes same', t + 1000), us('pump copy how much?', t + 2000), he('130', t + 3000));
    expect(await kinds(j.pump)).toContain('oem 21000');
    expect(await kinds(j.pump)).not.toContain('oem 13000');
    await read(us(q, t), he('original not available, copy 130', t + 4000), he('220 total', t + 5000));
    expect(await kinds(j.pump)).not.toContain('aftermarket 22000');
  });

  it('«no problem», «come pick up bro» do not take «the same» back', async () => {
    const j = await job();
    const q = await asked(j);
    const t = at0();
    await read(us(q, t), he('yes same', t + 1000), us('ok thanks', t + 2000), he('no problem', t + 3000), he('come pick up bro', t + 4000), he('you need anything more?', t + 5000));
    expect(await still(j)).toEqual([new Date(t + 1000).toISOString()]);
  });

  it('a time said to our other question is not when the parts come', async () => {
    const j = await job();
    const text = await buyBoth(j);
    const t = at0();
    for (const [us1, he1] of [['what time you close today?', '10 pm'], ['please send the invoice', '10 minutes'], ['when i can come for payment?', 'tomorrow'], ['sorry cancel this order', 'ok tomorrow'], ['karim is there?', 'after 1 hour']]) {
      await read(us(text, t), us(us1, t + 1000), he(he1, t + 2000));
      expect((await line(j.pump)).expectedAt, us1).toBeUndefined();
    }
    await read(us(text, t), he('after tomorrow', t + 1500));
    expect((await line(j.pump)).expectedAt).toBeUndefined();
    await read(us(text, t), us('where is driver bro', t + 3000), he('10 minutes', t + 4000));
    expect((await line(j.pump)).expectedAt).toBe(new Date(t + 4000 + 600_000).toISOString());
  });

  it('collected by us: «2 days» later in the talk is not the days of return', async () => {
    const j = await job();
    const text = askedOfOld(await buyBoth(j, 'pickup'));
    const t = at0();
    await read(us(text, t), he('not ready', t + 1000), us('when?', t + 2000), he('2 days', t + 3000));
    expect((await line(j.pump)).returnBy).toBeUndefined();
    await read(us(text, t), he('7 days', t + 1000));
    expect((await line(j.pump)).returnBy).toBeTruthy();
  });
});
