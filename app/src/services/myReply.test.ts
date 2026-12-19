import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { setAiTransport } from './ai';
import { setTrustTransport } from './aiTrust';
import { createCustomer } from './customers';
import { setJobDriver } from './drivers';
import { addItem } from './estimate';
import { writeMyReply } from './myReply';
import { checkIn } from './orders';
import { saveSupplier } from './parts';
import { ensureSeed } from './seed';
import { saveWaAuto } from './waAuto';
import { loadChats, refreshWa, setWaTransport } from './whatsapp';

/*
 * v1.60 «Ответ как я»: what the garage tells its AI for the manager's own reply — a customer's job as the customer knows it (never
 * a purchase price), a supplier's requests and answers, the board for the owner, nothing for his personal chats — and which chats
 * are like this one (his manner with customers, with suppliers, with his own people). Every name, number and message is made up.
 */

const C = '971507654321@c.us';
const C2 = '971507654322@c.us';
const S = '971501112233@c.us';
const S2 = '971501112234@c.us';
const P = '992900000001@c.us';
const P2 = '992900000002@c.us';
const BOSS = '971509999999@c.us';
const D = '971505550001@c.us';
const chat = (id: string, name: string, t: number) => ({ id, name, group: id.endsWith('@g.us'), phone: id.split('@')[0], unread: 0, t, archived: false, pinned: false, muted: false, self: false, last: null });
let asked: { path: string; body: Record<string, unknown> }[];
let answer: unknown;
let trust: Record<string, Record<string, number>>[];

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  asked = [];
  trust = [];
  answer = { variants: [{ messages: ['Ok', 'In process'] }, { messages: ['Not yet. Tomorrow'] }], lang: 'en' };
  const chats = [chat(C, 'Omar', 9), chat(C2, 'Ali', 8), chat(S, 'Parts One', 7), chat(S2, 'Parts Two', 6), chat(P, 'Brother', 5), chat(P2, 'Friend', 4), chat(BOSS, 'Emil', 3), chat(D, 'Driver', 2)];
  setWaTransport(
    async (path: string) => {
      if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: chats.length, unread: 0 };
      if (path === 'chats') return { chats, total: chats.length, unread: 0 };
      throw new Error(`not played: ${path}`);
    },
    () => '',
  );
  setAiTransport(async (path, body) => {
    asked.push({ path, body: body as Record<string, unknown> });
    return answer;
  });
  setTrustTransport(async (_day, kinds) => void trust.push(kinds as never));
  await refreshWa();
  await loadChats(true);
});
afterEach(() => {
  setAiTransport(undefined);
  setTrustTransport(undefined);
});

async function customers() {
  const c = await createCustomer({ name: 'Omar Testov', phone: '050 765 4321', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  await createCustomer({ name: 'Ali Testov', phone: '050 765 4322', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'W', number: '79079' }, make: 'Toyota', model: 'Hiace', name: c.name, phone: c.phone, docLanguage: 'en', complaint: 'Brakes noise', arrivedNow: true });
  const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', qty: 1, unitPriceFils: 18000 });
  await db.items.update(pads.id, { approvalState: 'approved', costPriceFils: 12345 });
  const disc = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE DISCS', qty: 2, unitPriceFils: 30000 });
  return { c, o, pads, disc };
}

describe('the facts of a customer’s chat', () => {
  it('the job as the customer knows it: the step, the lines, the price said — never what the garage paid; customers are alike', async () => {
    await customers();
    const r = await writeMyReply(C);
    expect(r).toEqual({ variants: [{ messages: ['Ok', 'In process'] }, { messages: ['Not yet. Tomorrow'] }], lang: 'en' });
    const q = asked[0];
    expect(q.path).toBe('my-reply');
    expect(q.body.kind).toBe('a customer of the garage');
    expect(q.body.who).toBe('Omar Testov');
    const facts = (q.body.facts as string[]).join('\n');
    expect(facts).toMatch(/Job №\d+: Toyota Hiace, .*79079/);
    expect(facts).toMatch(/The customer's complaint: Brakes noise/);
    expect(facts).toMatch(/FRONT BRAKE PADS — agreed, 189\.00 AED with VAT/);
    // a line nobody told the customer of: no price yet
    expect(facts).toMatch(/FRONT BRAKE DISCS × 2 — not told to the customer yet(;|$)/m);
    expect(facts).not.toMatch(/123\.45/);
    // his manner with customers: the other customer's chat, not a supplier's or his own people's
    expect(q.body.like).toEqual([C2]);
  });
});

describe('the facts of a supplier’s chat', () => {
  it('what was asked of them, what they said, what was bought from them; suppliers are alike', async () => {
    const { o, pads, disc } = await customers();
    const s = await saveSupplier({ name: 'Parts One Trading', phone: '+971501112233' });
    await saveSupplier({ name: 'Parts Two Trading', phone: '+971501112234' });
    await db.items.update(pads.id, { offers: [{ id: 'f1', kind: 'aftermarket', costFils: 15000, supplierId: s.id }], supplierId: s.id, procurementStatus: 'ordered' });
    await db.items.update(disc.id, { offers: [{ id: 'f2', kind: 'oem', na: true, supplierId: s.id }] });
    await db.orders.update(o.id, { asks: [{ id: 'a1', supplierId: s.id, phone: '971501112233', at: new Date().toISOString(), items: [pads.id, disc.id], text: 'Toyota Hiace…', via: 'server' }] });
    await writeMyReply(S);
    const q = asked[0];
    expect(q.body.kind).toBe('a parts supplier');
    const facts = (q.body.facts as string[]).join('\n');
    expect(facts).toMatch(/The supplier: Parts One Trading/);
    expect(facts).toMatch(/asked them .*FRONT BRAKE PADS — 150\.00 AED aftermarket — ordered from them; FRONT BRAKE DISCS × 2 — not available/);
    expect(q.body.like).toEqual([S2]);
  });
});

describe('the owner and his own people', () => {
  it('the owner gets the board; a personal chat — no facts, only his personal chats alike', async () => {
    await customers();
    await saveWaAuto('boss', { to: { chat: BOSS, name: 'Emil' } });
    await writeMyReply(BOSS);
    expect(asked[0].body.kind).toMatch(/owner of the garage/);
    expect((asked[0].body.facts as string[]).join('\n')).toMatch(/Job №\d+: Toyota Hiace.*Omar Testov/);
    await writeMyReply(P);
    expect(asked[1].body.kind).toMatch(/personal/);
    expect(asked[1].body.facts).toEqual([]);
    // the numbers nobody is to the garage are his own people too; never a customer or the owner
    expect(asked[1].body.like).toContain(P2);
    expect(asked[1].body.like).not.toContain(C2);
    expect(asked[1].body.like).not.toContain(BOSS);
  });
  it('v1.80 (note #60): a company’s driver — the cars he brought, the company’s other cars here now; a part ordered, when it is due', async () => {
    const firm = await createCustomer({ name: 'Sample Fleet', companyName: 'Sample Fleet LLC', phone: '050 111 0000', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company' });
    const his = await checkIn({ customerId: firm.id, plate: { emirate: 'DXB', code: 'K', number: '11111' }, make: 'Mercedes', model: 'GLE', name: firm.name, phone: firm.phone, docLanguage: 'en', complaint: '', arrivedNow: true });
    await setJobDriver(his.id, { name: 'Sample Driver', phone: '+971505550001' });
    const hose = await addItem(his.id, { kind: 'part', block: 'A', titleEn: 'HEATER WATER HOSE', qty: 1, unitPriceFils: 9000 });
    await db.items.update(hose.id, { approvalState: 'approved', procurementStatus: 'ordered', orderedAt: '2026-12-15T04:30:00.000Z', expectedAt: '2026-12-15' });
    await checkIn({ customerId: firm.id, plate: { emirate: 'DXB', code: 'K', number: '22222' }, make: 'Nissan', model: 'Pathfinder', name: firm.name, phone: firm.phone, docLanguage: 'en', complaint: '', arrivedNow: true });
    await writeMyReply(D);
    expect(asked[0].body.kind).toMatch(/driver/);
    const facts = (asked[0].body.facts as string[]).join('\n');
    expect(facts).toMatch(/The driver: Sample Driver — brings the cars of Sample Fleet LLC/);
    expect(facts).toMatch(/Job №\d+: Mercedes GLE/);
    expect(facts).toMatch(/HEATER WATER HOSE — agreed, 94\.50 AED with VAT \(the part is ordered 15\/12\/2026 08:30, expected 15\/12\/2026\)/);
    expect(facts).toMatch(/Another car of the company: Job №\d+: Nissan Pathfinder/);
    expect(facts).not.toMatch(/supplier|cost/i);
  });
  it('v1.80: nothing new to say — no message, and why; «anyway» asks for one', async () => {
    answer = { variants: [], lang: 'en', need: 'none', why: 'Уже ответили: закончим сегодня' };
    expect(await writeMyReply(P)).toEqual({ variants: [], lang: 'en', need: 'none', why: 'Уже ответили: закончим сегодня' });
    expect(asked[0].body.force).toBe(false);
    answer = { variants: [{ messages: ['Parts came, now fixing'] }], lang: 'en', need: 'none' };
    expect(await writeMyReply(P, [], { force: true })).toEqual({ variants: [{ messages: ['Parts came, now fixing'] }], lang: 'en', need: 'none' });
    expect(asked[1].body.force).toBe(true);
  });
  it('«Ещё» says what was shown; nothing written — nothing', async () => {
    await writeMyReply(P, [['Хо'], ['Ок']]);
    expect(asked[0].body.avoid).toEqual([['Хо'], ['Ок']]);
    answer = { variants: [{ messages: ['  '] }], lang: 'tg' };
    expect(await writeMyReply(P)).toBeUndefined();
  });
});

describe('v1.98 (the owner’s note #94: «предлагает ответы не под контексту и очень не логичные»): the job made from this chat', () => {
  it('the owner forwarded a car’s card, the app made its job — first on the board, said so; another job — not «made here»', async () => {
    const { o } = await customers();
    await saveWaAuto('boss', { to: { chat: BOSS, name: 'Emil' } });
    const c = await createCustomer({ name: 'Card Owner', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const made = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'BB', number: '10146' }, make: 'Mazda', model: '3', name: c.name, phone: '', docLanguage: 'en', complaint: '', arrivedNow: false });
    await db.orders.update(made.id, { fromChat: { chat: BOSS, msg: 'false_x_1' } });
    // the older job edited later: newer on the board, still after the one made from this chat
    await db.orders.update(o.id, { updatedAt: new Date(Date.now() + 60_000).toISOString() });
    await writeMyReply(BOSS);
    const facts = asked[0].body.facts as string[];
    expect(facts[0]).toMatch(/^Job №\d+: Mazda 3, .*10146 — Card Owner — .* — made by the app from this chat's messages \d\d\/\d\d\/\d{4} \d\d:\d\d$/);
    expect(facts.slice(1).join('\n')).toMatch(/Toyota Hiace/);
    expect(facts.slice(1).join('\n')).not.toMatch(/made by the app/);
    // a customer’s own chat: his job made from his messages says so too
    await db.orders.update(o.id, { fromChat: { chat: C, msg: 'false_x_2' } });
    await writeMyReply(C);
    expect((asked[1].body.facts as string[]).join('\n')).toMatch(/Job №\d+: Toyota Hiace, .*79079 — made by the app from this chat's messages/);
  });
  it('16 chats like it at most (24 before)', async () => {
    const many = Array.from({ length: 30 }, (_, k) => chat(`9925000${String(k).padStart(5, '0')}@c.us`, `P${k}`, 100 + k));
    setWaTransport(
      async (path: string) => {
        if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: many.length + 1, unread: 0 };
        if (path === 'chats') return { chats: [chat(P, 'Brother', 5), ...many], total: many.length + 1, unread: 0 };
        throw new Error(`not played: ${path}`);
      },
      () => '',
    );
    await refreshWa();
    await loadChats(true);
    await writeMyReply(P);
    expect((asked[0].body.like as string[]).length).toBe(16);
  });
});
