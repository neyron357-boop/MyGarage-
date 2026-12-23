import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { dubaiAt, dubaiDate, shiftDay } from '../domain/dates';
import { liveLines } from '../domain/flow';
import { byPosition, itemAmounts } from '../domain/items';
import { chosenGroup, groupQuote, groupsOf } from '../domain/lineGroups';
import { requestPlan, requestPlans } from '../domain/waRequest';
import { ensureSeed } from './seed';
import { considerChat, jobFromPhoto, makeRequestJob } from './waRequest';
import { onAiNotice, setAiTransport, type AiNotice } from './ai';
import { settleDetails } from './autoDetail';
import { setClaimTransport } from './claim';
import { mulkiyaOf, vinPhotoOf } from './cover';
import { saveSettings } from './settings';
import { addItem, ensureLabourLine, updateItem } from './estimate';
import { carArrived, setBoardStatus } from './flow';
import { addPayment, quickInvoice } from './money';
import { addDamageMark, getOrCreateInspection } from './inspections';
import { addNote } from './notes';
import { checkIn, deleteJob, updateOrder } from './orders';
import { refreshWa, setWaTransport, type WaCallInit } from './whatsapp';
import type { WaMessage } from '../domain/whatsapp';

/* v0.90, #69: a customer's request in WhatsApp — a job of «Заявки» with its lines, the labour charge and two options. */

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

const plan = (number = '12345') =>
  requestPlan({
    isRequest: true,
    car: { make: 'Nissan', model: 'Altima', year: 2015, plate: { emirate: 'DXB', code: 'V', number } },
    items: [{ name: 'Engine mount', kind: 'part', both: true }],
    owner: 'Sam Lee',
    confidence: 0.9,
  })!;
const chat = { id: '971500000001@c.us', name: 'Someone', phone: '971500000001' };

describe('a job made of a WhatsApp request', () => {
  it('in «Заявки», the car booked, original and copy as two lines and two options, the labour charge in both', async () => {
    const made = (await makeRequestJob(plan(), chat, true, 'I want to change the engine mount', 'false_x_AAA'))!;
    const order = (await db.orders.get(made.orderId))!;
    expect([order.stage, order.boardTab, order.fromChat?.msg, order.complaint]).toEqual(['booked', 'request', 'false_x_AAA', 'I want to change the engine mount']);
    const vehicle = (await db.vehicles.get(order.vehicleId))!;
    expect([vehicle.make, vehicle.model, vehicle.year, vehicle.plate.number]).toEqual(['Nissan', 'Altima', 2015, '12345']);
    // Forwarded: the car's owner is whom the messages name — not the one who passed them on.
    const customer = (await db.customers.get(order.customerId))!;
    expect([customer.name, customer.phone]).toEqual(['Sam Lee', '']);
    const items = (await db.items.where('orderId').equals(order.id).toArray()).sort(byPosition);
    // v1.45 (#40): two groups — the original the job's, the copy aside; the labour charge in each.
    expect(items.map((i) => i.titleEn)).toEqual(['ENGINE MOUNT ORIGINAL', 'ENGINE MOUNT AFTERMARKET', 'LABOUR CHARGES: ENGINE MOUNT', 'LABOUR CHARGES: ENGINE MOUNT']);
    const [a, b] = groupsOf(order);
    expect([a.name, b.name, chosenGroup(order)]).toEqual(['Original', 'Aftermarket', a.id]);
    expect(groupQuote(order, items, a.id).map((i) => i.titleEn)).toEqual(['ENGINE MOUNT ORIGINAL', 'LABOUR CHARGES: ENGINE MOUNT']);
    expect(groupQuote(order, items, b.id).map((i) => i.titleEn)).toEqual(['ENGINE MOUNT AFTERMARKET', 'LABOUR CHARGES: ENGINE MOUNT']);
    expect(items.filter((i) => i.unconfirmed === 'group').map((i) => i.group)).toEqual([b.id, b.id]);
    // The same messages looked at again — not a second job.
    expect(await makeRequestJob(plan(), chat, true, '', 'false_x_AAA')).toBeUndefined();
  });

  it('the chat’s own request: its person is the customer (by number); no plate — no job', async () => {
    const made = (await makeRequestJob(plan('54321'), chat, false, 'brakes', 'false_x_BBB'))!;
    const customer = (await db.customers.get((await db.orders.get(made.orderId))!.customerId))!;
    expect([customer.name, customer.phone]).toEqual(['Someone', '+971500000001']);
    expect(await makeRequestJob({ ...plan(), plate: undefined }, chat, false, '', 'false_x_CCC')).toBeUndefined();
  });

  it('v0.98: the same car again — its open job takes the new lines (not a second job); the words a note; the registration card its Mulkiya', async () => {
    const card = new Blob([new Uint8Array(3000)], { type: 'image/jpeg' });
    const made = (await makeRequestJob(plan(), chat, true, 'Engine mount noise', 'false_x_D1', card))!;
    expect((await mulkiyaOf((await db.orders.get(made.orderId))!.vehicleId)).mulkiya).toBeTruthy();
    const more = requestPlan({ isRequest: true, car: { make: 'Nissan', model: 'Altima', plate: { emirate: 'DXB', code: 'V', number: '12345' } }, items: [{ name: 'Front brake pads', kind: 'part' }, { name: 'Engine mount original', kind: 'part' }], confidence: 0.9 })!;
    const again = (await makeRequestJob(more, chat, true, 'Also the brakes', 'false_x_D2'))!;
    expect([again.orderId, again.merged, again.added]).toEqual([made.orderId, true, 1]);
    const titles = (await db.items.where('orderId').equals(made.orderId).toArray()).map((i) => i.titleEn);
    expect(titles.filter((x) => x === 'FRONT BRAKE PADS')).toHaveLength(1);
    expect(titles.filter((x) => x === 'ENGINE MOUNT ORIGINAL')).toHaveLength(1);
    const notes = await db.notes.where('orderId').equals(made.orderId).toArray();
    expect(notes.map((n) => n.text)).toEqual(['WhatsApp: Also the brakes']);
    expect(await db.orders.where('vehicleId').equals((await db.orders.get(made.orderId))!.vehicleId).count()).toBe(1);
  });

  it('v0.98: the boss’s chat — a forward and a voice note make a job on whichever device claims it first; claimed by another — nothing', async () => {
    const BOSS = '971500000009@c.us';
    let msgs: WaMessage[] = [];
    setWaTransport(async (path: string, init: WaCallInit) => {
      if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
      if (path === 'chats') return { chats: [{ id: BOSS, name: 'Boss', group: false, phone: '971500000009', unread: 2, t: Date.now(), archived: false, pinned: false, muted: false, self: false, last: null }], total: 1, unread: 2 };
      if (path === 'messages') return { messages: init.query?.chat === BOSS ? msgs : [], more: false };
      throw new Error('not played: ' + path);
    });
    await saveSettings({ waChatTags: { [BOSS]: 'work' } } as never);
    await refreshWa();
    const { loadChats } = await import('./whatsapp');
    await loadChats(true);
    const asked: string[] = [];
    setAiTransport(async (path, body) => {
      asked.push(path);
      if (path === 'voice') return { text: 'Он просит поменять передние колодки', english: 'He asks to change the front brake pads', from: 'ru' };
      if (path === 'request') {
        const texts = (body as { texts: string[] }).texts;
        expect(texts.some((x) => x.startsWith('[fwd] '))).toBe(true);
        expect(texts.some((x) => x.startsWith('[voice] He asks'))).toBe(true);
        return { isRequest: true, car: { make: 'Toyota', model: 'Camry', year: 2019, plate: { emirate: 'DXB', code: 'K', number: '55555' } }, items: [{ name: 'Front brake pads', kind: 'part' }], owner: 'Omar', picture: '', confidence: 0.9 };
      }
      throw new Error('not played: ' + path);
    });
    let claims = true;
    setClaimTransport(async () => claims);
    const now = Date.now();
    msgs = [
      { id: 'false_b_1', chat: BOSS, t: now - 120_000, me: false, type: 'chat', text: 'My Toyota Camry DXB K 55555 makes noise when braking', ack: 0, fwd: true } as WaMessage,
      { id: 'false_b_2', chat: BOSS, t: now - 60_000, me: false, type: 'ptt', text: '', ack: 0, file: { sec: 12 } } as WaMessage,
    ];
    await considerChat(BOSS);
    const made = (await db.orders.toArray()).find((o) => o.fromChat?.chat === BOSS)!;
    expect(made).toBeTruthy();
    expect(made.boardTab).toBe('request');
    expect((await db.customers.get(made.customerId))!.name).toBe('Omar');
    expect((await db.items.where('orderId').equals(made.id).toArray()).map((i) => i.titleEn)).toContain('FRONT BRAKE PADS');
    expect(made.complaint).toContain('🎤 He asks to change the front brake pads');
    // Another device claimed the next burst: this one asks nobody and makes nothing.
    claims = false;
    asked.length = 0;
    msgs = [...msgs, { id: 'false_b_3', chat: BOSS, t: now, me: false, type: 'chat', text: 'Nissan Patrol DXB A 77777 needs AC service', ack: 0, fwd: true } as WaMessage];
    await considerChat(BOSS);
    expect(asked).toEqual([]);
    expect((await db.orders.toArray()).filter((o) => o.fromChat?.chat === BOSS)).toHaveLength(1);
    setAiTransport(undefined);
    setClaimTransport(undefined);
    setWaTransport(undefined);
  });

  it('v1.03: the next piece of the conversation («also the oil filter», no car) goes onto the job just made — looked at with the messages before it', async () => {
    // The device's storage (what was looked at is kept there).
    const kept = new Map<string, string>();
    const was = (globalThis as { localStorage?: unknown }).localStorage;
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
    try {
      const BOSS = '971500000009@c.us';
      let msgs: WaMessage[] = [];
      setWaTransport(async (path: string, init: WaCallInit) => {
        if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
        if (path === 'chats') return { chats: [{ id: BOSS, name: 'Boss', group: false, phone: '971500000009', unread: 2, t: Date.now(), archived: false, pinned: false, muted: false, self: false, last: null }], total: 1, unread: 2 };
        if (path === 'messages') return { messages: init.query?.chat === BOSS ? msgs : [], more: false };
        throw new Error('not played: ' + path);
      });
      await saveSettings({ waChatTags: { [BOSS]: 'work' } } as never);
      await refreshWa();
      const { loadChats } = await import('./whatsapp');
      await loadChats(true);
      const asked: { path: string; texts?: string[] }[] = [];
      setAiTransport(async (path, body) => {
        asked.push({ path, texts: (body as { texts?: string[] }).texts });
        if (path === 'voice') return { text: 'Колодки передние', english: 'Front brake pads', from: 'ru' };
        if (path === 'request') {
          const texts = (body as { texts: string[] }).texts;
          const more = texts.some((x) => /oil filter/i.test(x));
          return { isRequest: true, car: { make: 'Toyota', model: 'Camry', plate: { emirate: 'DXB', code: 'K', number: '55555' } }, items: [{ name: 'Front brake pads', kind: 'part' }, ...(more ? [{ name: 'Oil filter', kind: 'part' as const }] : [])], owner: 'Omar', picture: '', confidence: 0.9 };
        }
        throw new Error('not played: ' + path);
      });
      setClaimTransport(async () => true);
      const now = Date.now();
      msgs = [
        { id: 'false_c_1', chat: BOSS, t: now - 60_000, me: false, type: 'chat', text: 'My Toyota Camry DXB K 55555 makes noise when braking', ack: 0, fwd: true } as WaMessage,
        { id: 'false_c_2', chat: BOSS, t: now - 50_000, me: false, type: 'ptt', text: '', ack: 0, file: { sec: 8 } } as WaMessage,
      ];
      await considerChat(BOSS);
      const made = (await db.orders.toArray()).find((o) => o.fromChat?.chat === BOSS)!;
      expect(made).toBeTruthy();
      // Thirty seconds later: more work, no car named.
      asked.length = 0;
      msgs = [...msgs, { id: 'false_c_3', chat: BOSS, t: now - 20_000, me: false, type: 'chat', text: 'Also change the oil filter', ack: 0 } as WaMessage];
      await considerChat(BOSS);
      // Asked once more, with the messages before (the voice note not heard again).
      expect(asked.map((a) => a.path)).toEqual(['request']);
      expect(asked[0].texts?.[0]).toMatch(/^\[fwd\] My Toyota Camry/);
      expect(asked[0].texts?.at(-1)).toBe('Also change the oil filter');
      const titles = (await db.items.where('orderId').equals(made.id).toArray()).map((i) => i.titleEn);
      expect(titles.filter((x) => x === 'OIL FILTER')).toHaveLength(1);
      expect(titles.filter((x) => x === 'FRONT BRAKE PADS')).toHaveLength(1);
      expect((await db.orders.toArray()).filter((o) => o.fromChat?.chat === BOSS)).toHaveLength(1);
      expect((await db.notes.where('orderId').equals(made.id).toArray()).map((n) => n.text)).toEqual(['WhatsApp: Also change the oil filter']);
      // «Thanks» after it — nothing asked.
      asked.length = 0;
      msgs = [...msgs, { id: 'false_c_4', chat: BOSS, t: now, me: false, type: 'chat', text: 'thanks', ack: 0 } as WaMessage];
      await considerChat(BOSS);
      expect(asked).toEqual([]);
    } finally {
      (globalThis as { localStorage?: unknown }).localStorage = was;
      setAiTransport(undefined);
      setClaimTransport(undefined);
      setWaTransport(undefined);
    }
  });
});

describe('v1.30 (the owner’s note #34): a booking from the chat, and a request said in pieces', () => {
  const CUST = '971500000077@c.us';
  const play = (msgs: () => WaMessage[]) =>
    setWaTransport(async (path: string, init: WaCallInit) => {
      if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
      if (path === 'chats') return { chats: [{ id: CUST, name: 'Ali', group: false, phone: '971500000077', unread: 1, t: Date.now(), archived: false, pinned: false, muted: false, self: false, last: null }], total: 1, unread: 1 };
      if (path === 'messages') return { messages: init.query?.chat === CUST ? msgs() : [], more: false };
      throw new Error('not played: ' + path);
    });

  it('a booking: the job is in «Запись» on its day and time (not «Заявки»); the same car’s request becomes the booking', async () => {
    const at = dubaiAt(shiftDay(dubaiDate(new Date()), 1), 10);
    const made = (await makeRequestJob({ ...plan('22222'), bookedFor: at }, chat, false, 'tomorrow 10am', 'false_x_D1'))!;
    expect(made.booked).toBe(true);
    const order = (await db.orders.get(made.orderId))!;
    expect([order.stage, order.boardTab, order.bookedFor]).toEqual(['booked', undefined, at]);
    // A request of another car, then its booking said: the same job, booked, out of «Заявки».
    const req = (await makeRequestJob(plan('33333'), chat, false, 'brakes', 'false_x_D2'))!;
    expect((await db.orders.get(req.orderId))!.boardTab).toBe('request');
    const later = (await makeRequestJob({ ...plan('33333'), lines: [], bookedFor: at }, chat, false, 'tomorrow 10', 'false_x_D3'))!;
    expect([later.orderId, later.merged, later.booked]).toEqual([req.orderId, true, true]);
    const moved = (await db.orders.get(req.orderId))!;
    expect([moved.boardTab, moved.bookedFor]).toEqual([undefined, at]);
  });

  it('read 4 s after the last message: a car said first and the work after — one request, the pieces looked at together', async () => {
    const kept = new Map<string, string>();
    const was = (globalThis as { localStorage?: unknown }).localStorage;
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
    try {
      let msgs: WaMessage[] = [];
      play(() => msgs);
      await refreshWa();
      const { loadChats } = await import('./whatsapp');
      await loadChats(true);
      const asked: string[][] = [];
      const tomorrow = shiftDay(dubaiDate(new Date()), 1);
      setAiTransport(async (path, body) => {
        if (path !== 'request') throw new Error('not played: ' + path);
        const texts = (body as { texts: string[] }).texts;
        asked.push(texts);
        return { isRequest: true, car: { make: 'Toyota', model: 'Camry', plate: { emirate: 'DXB', code: 'K', number: '44444' } }, items: [{ name: 'Front brake pads', kind: 'part' }], owner: '', picture: '', when: { date: tomorrow, time: '10:00' }, confidence: 0.9 };
      });
      setClaimTransport(async () => true);
      const now = Date.now();
      // The car alone: nothing asked of it (nothing is asked) — and nothing lost.
      msgs = [{ id: 'false_p_1', chat: CUST, t: now - 30_000, me: false, type: 'chat', text: 'My Toyota Camry DXB K 44444', ack: 0 } as WaMessage];
      await considerChat(CUST);
      expect(asked).toEqual([]);
      // «ok» — nothing.
      msgs = [...msgs, { id: 'false_p_2', chat: CUST, t: now - 20_000, me: false, type: 'chat', text: 'ok', ack: 0 } as WaMessage];
      await considerChat(CUST);
      expect(asked).toEqual([]);
      // The work and the day: asked with the car said before.
      msgs = [...msgs, { id: 'false_p_3', chat: CUST, t: now, me: false, type: 'chat', text: 'need to change front brake pads, can I come tomorrow 10am?', ack: 0 } as WaMessage];
      await considerChat(CUST);
      expect(asked).toHaveLength(1);
      expect(asked[0][0]).toBe('My Toyota Camry DXB K 44444');
      expect(asked[0].at(-1)).toMatch(/tomorrow 10am/);
      const job = (await db.orders.toArray()).find((o) => o.fromChat?.chat === CUST)!;
      expect([job.stage, job.boardTab, job.bookedFor]).toEqual(['booked', undefined, dubaiAt(tomorrow, 10)]);
      expect(job.complaint).toMatch(/^My Toyota Camry DXB K 44444 · ok · need to change/);
      // «thanks» after it — nothing asked, the conversation that made the job not looked at again.
      msgs = [...msgs, { id: 'false_p_4', chat: CUST, t: now + 5_000, me: false, type: 'chat', text: 'thanks', ack: 0 } as WaMessage];
      await considerChat(CUST);
      expect(asked).toHaveLength(1);
    } finally {
      (globalThis as { localStorage?: unknown }).localStorage = was;
      setAiTransport(undefined);
      setClaimTransport(undefined);
      setWaTransport(undefined);
    }
  });
});

describe('v1.55 (the owner: «из WhatsApp босса… мульку и тексты с запросами… часто я пропускаю»): the boss’s chat, every request', () => {
  const BOSS = '971500000009@c.us';
  // A picture of a registration card, as WhatsApp gives its file (its bytes enough for the AI's look).
  const card = (n: number) => `data:image/jpeg;base64,${btoa(String.fromCharCode(...new Uint8Array(1200).fill(40 + n)))}`;
  const pic = (id: string, t: number, n: number, text = ''): WaMessage => ({ id, chat: BOSS, t, me: false, type: 'image', text, ack: 0, local: card(n) }) as WaMessage;
  const say = (id: string, t: number, text: string, me = false): WaMessage => ({ id, chat: BOSS, t, me, type: 'chat', text, ack: 0 }) as WaMessage;

  let kept: Map<string, string>;
  let was: unknown;
  beforeEach(async () => {
    kept = new Map();
    was = (globalThis as { localStorage?: unknown }).localStorage;
    (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
    // The boss is in the base as one of the garage's people (before v1.55 his chat was passed over then) — and the boss's chat set.
    await db.employees.add({ id: uid(), name: 'Boss', role: 'manager', monthlySalaryFils: 0, phone: '+971500000009', active: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } as never);
    await saveSettings({ waAuto: { boss: { to: { chat: BOSS, name: 'Boss' } } } } as never);
    setClaimTransport(async () => true);
  });
  const play = (msgs: () => WaMessage[]) =>
    setWaTransport(async (path: string, init: WaCallInit) => {
      if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
      if (path === 'chats') {
        const last = msgs().at(-1)!;
        return { chats: [{ id: BOSS, name: 'Boss', group: false, phone: '971500000009', unread: 1, t: last.t, archived: false, pinned: false, muted: false, self: false, last: { id: last.id, t: last.t, me: last.me, type: last.type, text: last.text, ack: 0 } }], total: 1, unread: 1 };
      }
      if (path === 'messages') return { messages: init.query?.chat === BOSS ? msgs() : [], more: false };
      throw new Error('not played: ' + path);
    });
  const done = () => {
    (globalThis as { localStorage?: unknown }).localStorage = was;
    setAiTransport(undefined);
    setClaimTransport(undefined);
    setWaTransport(undefined);
  };
  const jobs = async () => (await db.orders.toArray()).filter((o) => o.fromChat?.chat === BOSS).sort((a, b) => a.number - b.number);
  const carOf = async (o: { vehicleId: string }) => (await db.vehicles.get(o.vehicleId))!;

  it('the morning’s, the noon’s and the evening’s requests — caught up in one look, oldest first, each its own job; the cards on their cars', async () => {
    try {
      const now = Date.now();
      let msgs: WaMessage[] = [];
      play(() => msgs);
      await refreshWa();
      const { loadChats } = await import('./whatsapp');
      // This device looked at the chat yesterday evening.
      kept.set('mygarage.waRequest.seen', JSON.stringify({ [BOSS]: now - 12 * 3600_000 }));
      msgs = [
        say('false_m_1', now - 9 * 3600_000, 'Toyota Camry DXB K 11111 — тормоза скрипят, поменять колодки'),
        pic('false_m_2', now - 9 * 3600_000 + 30_000, 1),
        say('false_m_3', now - 5 * 3600_000, 'Nissan Patrol DXB A 22222 кондиционер не холодит'),
        say('false_m_4', now - 4 * 3600_000, 'ok', true),
        pic('false_m_5', now - 3600_000, 2),
        pic('false_m_6', now - 3600_000 + 5_000, 3),
        say('false_m_7', now - 3600_000 + 20_000, 'Лексус — масло и фильтры, клиент Ahmed 050 111 2233'),
      ];
      await loadChats(true);
      const asked: { texts: string[]; images: number }[] = [];
      setAiTransport(async (path, body) => {
        if (path !== 'request') throw new Error('not played: ' + path);
        const b = body as { texts: string[]; images?: unknown[]; boss?: boolean };
        expect(b.boss).toBe(true);
        asked.push({ texts: b.texts, images: b.images?.length ?? 0 });
        const all = b.texts.join('\n');
        if (/Camry/.test(all))
          return { isRequest: true, confidence: 0.95, cars: [{ make: 'Toyota', model: 'Camry', plate: { emirate: 'DXB', code: 'K', number: '11111' }, cards: [1], items: [{ name: 'Front brake pads', kind: 'part' }], complaint: 'Brakes squeak.\nReplace the brake pads.', owner: '', phone: '' }] };
        if (/Patrol/.test(all))
          return { isRequest: true, confidence: 0.9, cars: [{ make: 'Nissan', model: 'Patrol', plate: { emirate: 'DXB', code: 'A', number: '22222' }, cards: [], items: [], complaint: 'A/C not cooling.' }] };
        return { isRequest: true, confidence: 0.9, cars: [{ make: 'Lexus', model: 'LX', plate: { emirate: 'SHJ', code: '3', number: '33333' }, cards: [1, 2], items: [{ name: 'Engine oil', kind: 'part' }, { name: 'Oil filter', kind: 'part' }], complaint: 'Oil and filters change.', owner: 'Ahmed', phone: '050 111 2233' }] };
      });
      await considerChat(BOSS);
      // Three pieces, three questions, in the order they were sent; the cards numbered in the words.
      expect(asked.map((a) => a.images)).toEqual([1, 0, 2]);
      expect(asked[0].texts).toEqual(['Toyota Camry DXB K 11111 — тормоза скрипят, поменять колодки', '[photo 1]']);
      expect(asked[2].texts).toEqual(['[photo 1]', '[photo 2]', 'Лексус — масло и фильтры, клиент Ahmed 050 111 2233']);
      const [camry, patrol, lexus] = await jobs();
      expect([(await carOf(camry)).model, (await carOf(patrol)).model, (await carOf(lexus)).model]).toEqual(['Camry', 'Patrol', 'LX']);
      // The complaint in English, the words as written — a note.
      expect(camry.complaint).toBe('Brakes squeak.\nReplace the brake pads.');
      expect((await db.notes.where('orderId').equals(camry.id).toArray()).map((n) => n.text)).toEqual(['WhatsApp: Toyota Camry DXB K 11111 — тормоза скрипят, поменять колодки']);
      // A complaint alone (no parts said) — a job all the same.
      expect([patrol.complaint, patrol.boardTab]).toEqual(['A/C not cooling.', 'request']);
      // The boss is not the customer (he is one of the garage's people); the owner — by the number written.
      expect((await db.customers.get(camry.customerId))!.phone).not.toBe('+971500000009');
      expect([(await db.customers.get(lexus.customerId))!.name, (await db.customers.get(lexus.customerId))!.phone]).toEqual(['Ahmed', '+971501112233']);
      // Each card on its own car: the Camry's front; the Lexus — front and back.
      expect(Object.keys(await mulkiyaOf(camry.vehicleId))).toEqual(['mulkiya']);
      expect(Object.keys(await mulkiyaOf(lexus.vehicleId)).sort()).toEqual(['mulkiya', 'mulkiya_back']);
      expect(Object.keys(await mulkiyaOf(patrol.vehicleId))).toEqual([]);
      // Looked at again — nothing asked, nothing twice.
      asked.length = 0;
      await considerChat(BOSS);
      expect(asked).toEqual([]);
      expect(await jobs()).toHaveLength(3);
    } finally {
      done();
    }
  });

  it('two cars in one piece — a job each, its card on it; the AI down — looked at again, not lost', async () => {
    try {
      const now = Date.now();
      const msgs = [pic('false_n_1', now - 60_000, 4), pic('false_n_2', now - 50_000, 5), say('false_n_3', now - 40_000, 'first one front brake pads, second one AC service')];
      play(() => msgs);
      await refreshWa();
      const { loadChats } = await import('./whatsapp');
      await loadChats(true);
      let down = true;
      let n = 0;
      setAiTransport(async (path) => {
        if (path !== 'request') throw new Error('not played: ' + path);
        n++;
        if (down) throw new Error('ai down');
        return {
          isRequest: true,
          confidence: 0.9,
          cars: [
            { make: 'Toyota', model: 'Land Cruiser', plate: { emirate: 'DXB', code: 'B', number: '44444' }, cards: [1], items: [{ name: 'Front brake pads', kind: 'part' }], complaint: 'Replace the front brake pads.' },
            { make: 'Kia', model: 'Sportage', plate: { emirate: 'AUH', code: '1', number: '55555' }, cards: [2], items: [{ name: 'AC service', kind: 'work' }], complaint: 'A/C service.' },
          ],
        };
      });
      await considerChat(BOSS);
      expect([n, (await jobs()).length]).toEqual([1, 0]);
      // The AI back: the same piece looked at again — two jobs.
      down = false;
      await considerChat(BOSS);
      const [lc, kia] = await jobs();
      expect([lc.fromChat?.msg, kia.fromChat?.msg]).toEqual(['false_n_3', 'false_n_3#2']);
      expect([(await carOf(lc)).plate.number, (await carOf(kia)).plate.number]).toEqual(['44444', '55555']);
      expect([lc.complaint, kia.complaint]).toEqual(['Replace the front brake pads.', 'A/C service.']);
      // Several cars: no note of the words (they speak of both).
      expect(await db.notes.where('orderId').anyOf([lc.id, kia.id]).count()).toBe(0);
      expect((await mulkiyaOf(lc.vehicleId)).mulkiya).toBeTruthy();
      expect((await mulkiyaOf(kia.vehicleId)).mulkiya).toBeTruthy();
      expect((await mulkiyaOf(lc.vehicleId)).mulkiya).not.toBe((await mulkiyaOf(kia.vehicleId)).mulkiya);
    } finally {
      done();
    }
  });

  it('caught up when the app opens — the boss’s chat even when the manager answered last («ok» after the card)', async () => {
    try {
      const now = Date.now();
      const msgs = [say('false_u_1', now - 2 * 3600_000, 'Mitsubishi Pajero DXB F 31313 масло поменять'), say('false_u_2', now - 2 * 3600_000 + 60_000, 'ok', true)];
      play(() => msgs);
      await refreshWa();
      const { loadChats } = await import('./whatsapp');
      await loadChats(true);
      setAiTransport(async () => ({ isRequest: true, confidence: 0.9, cars: [{ make: 'Mitsubishi', model: 'Pajero', plate: { emirate: 'DXB', code: 'F', number: '31313' }, cards: [], items: [{ name: 'Engine oil', kind: 'part' }], complaint: 'Oil change.' }] }));
      const { catchUpRequests } = await import('./waRequest');
      expect(await catchUpRequests()).toBe(1);
      expect((await jobs()).map((o) => o.complaint)).toEqual(['Oil change.']);
    } finally {
      done();
    }
  });

  it('the AI down five times (v1.86: five, by any device — the server counts) — let go (not asked for ever); each failure lets the claim go', async () => {
    try {
      const now = Date.now();
      const msgs = [say('false_q_1', now - 60_000, 'Toyota Yaris DXB C 66666 change battery')];
      play(() => msgs);
      await refreshWa();
      const { loadChats } = await import('./whatsapp');
      await loadChats(true);
      let n = 0;
      setAiTransport(async () => {
        n++;
        throw new Error('ai down');
      });
      const released: string[] = [];
      setClaimTransport(async () => true, (key) => void released.push(key));
      for (let i = 0; i < 7; i++) await considerChat(BOSS);
      expect(n).toBe(5);
      expect(released).toHaveLength(5);
      expect(new Set(released).size).toBe(1);
      expect(released[0]).toMatch(/^request:/);
    } finally {
      done();
    }
  });
});

describe('v1.55: the job of a request — the car by its VIN, the owner by phone or by name, done by hand already', () => {
  const VIN = '1HGCM82633A004352';
  const base = (over: Partial<ReturnType<typeof plan>> = {}) => ({ ...plan('70707'), options: false, lines: [{ titleEn: 'OIL FILTER', kind: 'part' as const }], ...over });

  it('a car by its VIN first (its plate misread by a digit is not another car); none of plate or VIN — no job, but the boss’s card is enough', async () => {
    const first = (await makeRequestJob(base({ vin: VIN, make: 'Honda', model: 'Accord' }), chat, true, '', 'false_v_1'))!;
    const vehicleId = (await db.orders.get(first.orderId))!.vehicleId;
    await db.orders.update(first.orderId, { stage: 'closed', closedAt: new Date().toISOString() });
    const again = (await makeRequestJob(base({ vin: VIN, plate: { emirate: 'DXB', code: 'V', number: '70701' } }), chat, true, '', 'false_v_2'))!;
    expect((await db.orders.get(again.orderId))!.vehicleId).toBe(vehicleId);
    // No plate, no VIN — a customer's chat: nothing; the boss's with the card: a car «Без номера», the card on it.
    expect(await makeRequestJob(base({ plate: undefined }), chat, true, '', 'false_v_3')).toBeUndefined();
    const cardBlob = new Blob([new Uint8Array(2000)], { type: 'image/jpeg' });
    expect(await makeRequestJob(base({ plate: undefined }), chat, true, '', 'false_v_3', [], { plateless: true })).toBeUndefined();
    const bare = (await makeRequestJob(base({ plate: undefined }), chat, true, '', 'false_v_4', [cardBlob], { plateless: true }))!;
    const car = (await db.vehicles.get((await db.orders.get(bare.orderId))!.vehicleId))!;
    expect(car.plate.number).toBe('');
    expect((await mulkiyaOf(car.id)).mulkiya).toBeTruthy();
  });

  it('the owner named: by the phone written, else the one customer of that name or company — never a guess between two', async () => {
    const { createCustomer } = await import('./customers');
    const co = await createCustomer({ name: '', phone: '', type: 'company', companyName: 'Desert Fleet LLC', preferredChannel: 'whatsapp', docLanguage: 'en' } as never);
    const byName = (await makeRequestJob(base({ owner: 'desert fleet llc', plate: { emirate: 'DXB', code: 'V', number: '80808' } }), chat, true, '', 'false_o_1'))!;
    expect((await db.orders.get(byName.orderId))!.customerId).toBe(co.id);
    await createCustomer({ name: 'Ali', phone: '', type: 'individual', preferredChannel: 'whatsapp', docLanguage: 'en' } as never);
    await createCustomer({ name: 'Ali', phone: '', type: 'individual', preferredChannel: 'whatsapp', docLanguage: 'en' } as never);
    const two = (await makeRequestJob(base({ owner: 'Ali', plate: { emirate: 'DXB', code: 'V', number: '80809' } }), chat, true, '', 'false_o_2'))!;
    expect(await db.customers.where('name').equals('Ali').count()).toBe(3);
    expect((await db.customers.get((await db.orders.get(two.orderId))!.customerId))!.name).toBe('Ali');
    const byPhone = (await makeRequestJob(base({ owner: 'Ali', phone: '+971509998877', plate: { emirate: 'DXB', code: 'V', number: '80810' } }), chat, true, '', 'false_o_3'))!;
    expect((await db.customers.get((await db.orders.get(byPhone.orderId))!.customerId))!.phone).toBe('+971509998877');
  });

  it('done by hand already — the car’s job typed after the request was sent: not made again', async () => {
    const sent = Date.now() - 3 * 3600_000;
    const { checkIn } = await import('./orders');
    const byHand = await checkIn({ plate: { emirate: 'DXB', code: 'V', number: '90909' }, make: 'Kia', model: 'Rio', name: '', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
    await db.orders.update(byHand.id, { stage: 'closed', closedAt: new Date().toISOString() });
    expect(await makeRequestJob(base({ plate: { emirate: 'DXB', code: 'V', number: '90909' } }), chat, true, '', 'false_h_1', [], { at: sent })).toBeUndefined();
    // Sent after that job: a new request of the car — made.
    expect(await makeRequestJob(base({ plate: { emirate: 'DXB', code: 'V', number: '90909' } }), chat, true, '', 'false_h_2', [], { at: Date.now() + 3600_000 })).toBeTruthy();
  });
});

describe('v1.78 (note #54: «фото мулкии и вин… сразу из такого состояния создать заказ»): «Создать заказ» on a chat\'s photo', () => {
  const CUST = '971500000066@c.us';
  const image = (n: number) => `data:image/jpeg;base64,${btoa(String.fromCharCode(...new Uint8Array(1200).fill(60 + n)))}`;
  const pic = (id: string, t: number, n: number): WaMessage => ({ id, chat: CUST, t, me: false, type: 'image', text: '', ack: 0, local: image(n) }) as WaMessage;
  const say = (id: string, t: number, text: string): WaMessage => ({ id, chat: CUST, t, me: false, type: 'chat', text, ack: 0 }) as WaMessage;
  // made up — its check digit right, a Mitsubishi's maker code
  const VIN = 'JA4AR3AU7MU012345';
  let asked: { texts: string[]; images: number; manual?: boolean }[];
  let says: () => unknown;
  beforeEach(async () => {
    asked = [];
    const now = Date.now();
    const msgs = [
      say('false_q_0', now - 5 * 3600_000, 'Hello, how much for a wash?'),
      pic('false_q_1', now - 120_000, 1),
      pic('false_q_2', now - 110_000, 2),
      say('false_q_3', now - 100_000, 'need service and check the brakes'),
    ];
    setWaTransport(async (path: string, init: WaCallInit) => {
      if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
      if (path === 'chats') return { chats: [{ id: CUST, name: 'Rashid', group: false, phone: '971500000066', unread: 0, t: now, archived: false, pinned: false, muted: false, self: false, last: null }], total: 1, unread: 0 };
      if (path === 'messages') return { messages: init.query?.chat === CUST ? msgs : [], more: false };
      throw new Error('not played: ' + path);
    });
    setClaimTransport(async () => true);
    setAiTransport(async (path, body) => {
      if (path !== 'request') throw new Error('not played: ' + path);
      const b = body as { texts: string[]; images?: unknown[]; manual?: boolean };
      asked.push({ texts: b.texts, images: b.images?.length ?? 0, manual: b.manual });
      return says();
    });
    await refreshWa();
    const { loadChats } = await import('./whatsapp');
    await loadChats(true);
  });
  const done = () => {
    setAiTransport(undefined);
    setClaimTransport(undefined);
    setWaTransport(undefined);
  };

  it('the card and the VIN plate read as the manager asked: a car «Без номера» by its VIN, its card and VIN photo on it, the talk its complaint; again — that job', async () => {
    try {
      // (the AI does not take it for a request — the manager asked: a car is enough)
      says = () => ({ isRequest: false, confidence: 0.2, cars: [{ make: 'Mitsubishi', model: 'ASX', year: 2021, vin: VIN, cards: [1], vins: [2], items: [], complaint: '', owner: '', phone: '' }] });
      const r = await jobFromPhoto(CUST, 'false_q_2');
      expect(asked).toHaveLength(1);
      // the picked photo first, the one beside it second; the old talk (five hours before) not in it
      expect(asked[0]).toMatchObject({ manual: true, images: 2, texts: ['[photo 2]', '[photo 1]', 'need service and check the brakes'] });
      expect('orderId' in r && !r.had).toBe(true);
      const job = (await db.orders.get((r as { orderId: string }).orderId))!;
      const car = (await db.vehicles.get(job.vehicleId))!;
      expect([car.make, car.model, car.vin, car.plate.number]).toEqual(['Mitsubishi', 'ASX', VIN, '']);
      expect(job.complaint).toBe('need service and check the brakes');
      expect((await mulkiyaOf(car.id)).mulkiya).toBeTruthy();
      expect(await vinPhotoOf(car.id)).toBeTruthy();
      // the customer — the chat's person (by number)
      expect((await db.customers.get(job.customerId))!.phone).toBe('+971500000066');
      // the same photo again — that job, nothing asked
      const again = await jobFromPhoto(CUST, 'false_q_2');
      expect(again).toMatchObject({ orderId: job.id, had: true });
      expect(asked).toHaveLength(1);
    } finally {
      done();
    }
  });

  it('no car in the photo — said so; the AI away — said so; no job either way', async () => {
    try {
      says = () => ({ isRequest: false, confidence: 0.1, cars: [] });
      expect(await jobFromPhoto(CUST, 'false_q_1')).toEqual({ none: 'car' });
      says = () => {
        throw new Error('ai down');
      };
      expect(await jobFromPhoto(CUST, 'false_q_1')).toEqual({ none: 'ai' });
      expect(await db.orders.count()).toBe(0);
    } finally {
      done();
    }
  });
});

describe('v1.81: the chats looked at a few at once', () => {
  const CHATS = ['971500000101@c.us', '971500000102@c.us', '971500000103@c.us', '971500000104@c.us'];
  const words: Record<string, string> = {
    [CHATS[0]]: 'Toyota Camry DXB K 88888 change front brake pads please',
    [CHATS[1]]: 'Toyota Camry DXB K 88888 also need oil change',
    [CHATS[2]]: 'Nissan Patrol DXB A 11111 AC not cooling, please check',
    [CHATS[3]]: 'Kia Sportage DXB B 22222 change battery',
  };
  const plateOf = (t: string) => /DXB ([A-Z]) (\d{5})/.exec(t)!;

  it('up to three asked of the AI together; two chats about the same car at the same moment — one job with both', async () => {
    const now = Date.now();
    setWaTransport(async (path: string, init: WaCallInit) => {
      if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 4, unread: 4 };
      if (path === 'chats') return { chats: CHATS.map((id, k) => ({ id, name: `Customer ${k + 1}`, group: false, phone: id.split('@')[0], unread: 1, t: now, archived: false, pinned: false, muted: false, self: false, last: { id: `false_l_${k}`, t: now - 10_000, me: false, type: 'chat', text: words[id] } })), total: 4, unread: 4 };
      if (path === 'messages') {
        const id = init.query?.chat as string;
        return { messages: words[id] ? [{ id: `false_l_${CHATS.indexOf(id)}`, chat: id, t: now - 10_000, me: false, type: 'chat', text: words[id], ack: 0 }] : [], more: false };
      }
      throw new Error('not played: ' + path);
    });
    await refreshWa();
    const { loadChats } = await import('./whatsapp');
    await loadChats(true);
    let asking = 0;
    let most = 0;
    setAiTransport(async (path, body) => {
      if (path !== 'request') throw new Error('not played: ' + path);
      const text = (body as { texts: string[] }).texts.join(' ');
      most = Math.max(most, ++asking);
      await new Promise((r) => setTimeout(r, 40));
      asking--;
      const [, code, number] = plateOf(text);
      const make = text.split(' ')[0];
      const item = /brake/.test(text) ? 'Front brake pads' : /oil/.test(text) ? 'Engine oil' : /AC/.test(text) ? 'AC check' : 'Battery';
      return { isRequest: true, car: { make, model: text.split(' ')[1], plate: { emirate: 'DXB', code, number } }, items: [{ name: item, kind: 'part' }], owner: '', picture: '', confidence: 0.9 };
    });
    setClaimTransport(async () => true);
    try {
      const { catchUpRequests } = await import('./waRequest');
      expect(await catchUpRequests()).toBe(4);
      expect(most).toBe(3);
      const orders = (await db.orders.toArray()).filter((o) => o.fromChat);
      // Three cars — three jobs: the Camry's two chats made one, its lines from both.
      expect(orders).toHaveLength(3);
      const camry = orders.find((o) => CHATS.slice(0, 2).includes(o.fromChat!.chat))!;
      const titles = (await db.items.where('orderId').equals(camry.id).toArray()).map((i) => i.titleEn);
      expect(titles).toEqual(expect.arrayContaining(['FRONT BRAKE PADS', 'ENGINE OIL']));
    } finally {
      setAiTransport(undefined);
      setClaimTransport(undefined);
      setWaTransport(undefined);
    }
  });
});

describe('v1.98 (the owner’s note #93: «пропускает часто имя клиента, хотя в мулкии всё есть»): the name printed on the card', () => {
  const boss = { id: '971500000009@c.us', name: 'Boss', phone: '971500000009' };
  const cardPlan = (number: string, owner: string, ownerBy: 'said' | 'card' | '' = 'card') =>
    requestPlans({ isRequest: true, confidence: 0.95, cars: [{ make: 'Mazda', model: '3', year: 2015, plate: { emirate: 'DXB', code: 'Z', number }, cards: [1], items: [{ name: 'Oil change', kind: 'work' }], complaint: '', owner, ownerBy }] }, new Date())[0];
  const jpeg = () => new Blob([new Uint8Array(2000).fill(7)], { type: 'image/jpeg' });

  it('a new car: the customer named as the card prints it (tidied); the words’ own name — as said', async () => {
    const p = cardPlan('60501', 'MOHAMMED ALI HASSAN AL MANSOORI');
    expect([p.owner, p.ownerFromCard]).toEqual(['Mohammed Ali Hassan Al Mansoori', true]);
    const made = (await makeRequestJob(p, boss, true, '', 'false_c_1', [jpeg()]))!;
    expect((await db.customers.get((await db.orders.get(made.orderId))!.customerId))!.name).toBe('Mohammed Ali Hassan Al Mansoori');
    // said in the messages — as written
    expect(cardPlan('60502', 'Sam', 'said').owner).toBe('Sam');
    // a name off a card that is not among the pictures — none
    const noCard = requestPlans({ isRequest: true, confidence: 0.95, cars: [{ make: 'Mazda', model: '3', plate: { emirate: 'DXB', code: 'Z', number: '60503' }, cards: [], items: [{ name: 'Oil change', kind: 'work' }], owner: 'SOMEONE ELSE', ownerBy: 'card' }] }, new Date())[0];
    expect([noCard.owner, noCard.ownerFromCard]).toEqual(['', undefined]);
  });

  it('a car the garage knows: its customer without a name gets it; a name already there or a company — never over it', async () => {
    const nameless = (await makeRequestJob(cardPlan('60511', 'SAMPLE TEST OWNER'), boss, true, '', 'false_c_2'))!;
    const car = (await db.orders.get(nameless.orderId))!;
    // made without the card's name (an older answer): nameless — the next request with the card names it
    await db.customers.update(car.customerId, { name: '' });
    await db.orders.update(car.id, { stage: 'closed' });
    const again = (await makeRequestJob(cardPlan('60511', 'SAMPLE TEST OWNER'), boss, true, '', 'false_c_3', [jpeg()]))!;
    expect((await db.customers.get((await db.orders.get(again.orderId))!.customerId))!.name).toBe('Sample Test Owner');
    // a name there — kept
    const named = (await makeRequestJob(cardPlan('60511', 'ANOTHER NAME ON CARD'), boss, true, '', 'false_c_4', [jpeg()]))!;
    expect((await db.customers.get((await db.orders.get(named.orderId))!.customerId))!.name).toBe('Sample Test Owner');
    // a company's car — the card's name is not the company's: nothing written
    const co = (await makeRequestJob(cardPlan('60521', 'FIRST NAME'), boss, true, '', 'false_c_5'))!;
    const coJob = (await db.orders.get(co.orderId))!;
    await db.customers.update(coJob.customerId, { name: '', type: 'company', companyName: 'Gulf Fleet LLC' });
    await db.orders.update(coJob.id, { stage: 'closed' });
    const coAgain = (await makeRequestJob(cardPlan('60521', 'DRIVER PERSON NAME'), boss, true, '', 'false_c_6', [jpeg()]))!;
    expect((await db.customers.get((await db.orders.get(coAgain.orderId))!.customerId))!.name).toBe('');
  });
});

describe('v1.110 (the calm-decisions audit, D1 and Н1): «Отменить» on the card of a WhatsApp request', () => {
  const CUST = '971500000055@c.us';
  let msgs: WaMessage[];
  let says: unknown;
  let notices: AiNotice[];
  let stop: () => void;
  beforeEach(async () => {
    msgs = [];
    notices = [];
    stop = onAiNotice((n) => void notices.push(n));
    setWaTransport(
      async (path: string, init: WaCallInit) => {
        if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 1, unread: 0 };
        if (path === 'chats') return { chats: [{ id: CUST, name: 'Sample Person', group: false, phone: '971500000055', unread: 1, t: Date.now(), archived: false, pinned: false, muted: false, self: false, last: null }], total: 1, unread: 1 };
        if (path === 'messages') return { messages: init.query?.chat === CUST ? msgs : [], more: false };
        throw new Error('not played: ' + path);
      },
      () => '',
    );
    setClaimTransport(async () => true);
    setAiTransport(async (path) => {
      if (path !== 'request') throw new Error('not played: ' + path);
      return says;
    });
    await refreshWa();
    const { loadChats } = await import('./whatsapp');
    await loadChats(true);
  });
  afterEach(() => {
    stop();
    setAiTransport(undefined);
    setClaimTransport(undefined);
    setWaTransport(undefined);
  });

  let n = 0;
  type Asked = { name: string; kind?: 'part' | 'work'; both?: boolean };
  /** The customer writes; the AI reads these lines of the Camry K 70707 in it. */
  const asksFor = async (items: Asked[], extra: Record<string, unknown> = {}, text = 'Toyota Camry DXB K 70707 please change the parts') => {
    msgs = [{ id: `false_u_${++n}`, chat: CUST, t: Date.now(), me: false, type: 'chat', text, ack: 0 } as WaMessage];
    says = { isRequest: true, car: { make: 'Toyota', model: 'Camry', plate: { emirate: 'DXB', code: 'K', number: '70707' } }, items: items.map((i) => ({ kind: 'part', ...i })), owner: '', picture: '', confidence: 0.95, ...extra };
    await considerChat(CUST);
    return notices.at(-1)!;
  };
  /** The car's job opened by hand yesterday. */
  const older = async (complaint = 'Noise at the front', arrivedNow = true) => {
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '70707' }, make: 'Toyota', model: 'Camry', name: '', phone: '', docLanguage: 'en', complaint, arrivedNow });
    await db.orders.update(o.id, { createdAt: new Date(Date.now() - 86_400_000).toISOString() });
    return o.id;
  };
  const linesOf = async (id: string) => (await db.items.where('orderId').equals(id).toArray()).sort((a, b) => a.id.localeCompare(b.id));
  const titles = async (id: string) => (await linesOf(id)).map((i) => i.titleEn).sort();
  /** Everything of the job the request may not leave a trace on. */
  const stateOf = async (id: string) => {
    const o = (await db.orders.get(id))!;
    const items = await linesOf(id);
    return {
      job: [o.stage, o.complaint, o.bookedFor, o.boardTab, o.labourOff, o.followOff],
      lines: items.map((i) => ({ ...i, position: 0, _t: 0 })),
      order: [...items].sort(byPosition).map((i) => i.id),
      total: liveLines(items).reduce((sum, i) => sum + itemAmounts(i).gross, 0),
      payments: await db.payments.where('orderId').equals(id).toArray(),
      notes: await db.notes.where('orderId').equals(id).toArray(),
    };
  };
  const undo = (x: AiNotice) => x.undo!();

  it('added to the car’s open job: only what the request put goes — the older lines, the payment, the note, the labour charge as before', async () => {
    const id = await older();
    await addItem(id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR', unitPriceFils: 40000 });
    await ensureLabourLine(id);
    await addPayment(id, { kind: 'prepayment', method: 'cash', amountFils: 10000 });
    await addNote(id, { text: 'Asked to call before noon' });
    const before = await stateOf(id);
    const card = await asksFor([{ name: 'Front brake pads' }]);
    expect(card).toMatchObject({ kind: 'request', orderId: id, merged: true });
    // the pads, and the skimming they bring
    expect((await linesOf(id)).length).toBeGreaterThan(before.lines.length + 1);
    expect(await db.notes.where('orderId').equals(id).count()).toBe(2);
    expect(await undo(card)).toBeUndefined();
    expect(await stateOf(id)).toEqual(before);
    // a job made by hand is one again: no autopilot, no prices for the customer out of the suppliers' answers
    expect((await db.orders.get(id))!.fromChat).toBeUndefined();
  });

  it('the job had no lines: the labour charge and the service the request brought go with it — not «taken off by hand»: a part added later brings them', async () => {
    const id = await older('');
    const card = await asksFor([{ name: 'Front brake pads' }], {}, 'Toyota Camry DXB K 70707 change the front brake pads');
    const brought = await titles(id);
    expect(brought.length).toBe(3);
    expect((await db.orders.get(id))!.complaint).toMatch(/front brake pads/);
    await undo(card);
    const o = (await db.orders.get(id))!;
    expect([await titles(id), o.labourOff, o.followOff, o.complaint]).toEqual([[], undefined, undefined, '']);
    await addItem(id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS' });
    await ensureLabourLine(id);
    expect(await titles(id)).toEqual(brought);
  });

  it('a work of the request’s took the app’s labour charge off — it is back with «Отменить»', async () => {
    const id = await older();
    await addItem(id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR' });
    await ensureLabourLine(id);
    const before = await stateOf(id);
    const card = await asksFor([{ name: 'Alternator replacement', kind: 'work' }]);
    expect((await linesOf(id)).some((i) => i.autoLabour)).toBe(false);
    await undo(card);
    expect(await stateOf(id)).toEqual(before);
  });

  it('a line priced by hand, one agreed, one asked of a supplier — stay, counted; the untouched one goes', async () => {
    const id = await older();
    const card = await asksFor([{ name: 'Radiator' }, { name: 'Thermostat' }, { name: 'Water pump' }, { name: 'Wiper blades' }]);
    const by = async (t: string) => (await linesOf(id)).find((i) => i.titleEn === t);
    await updateItem((await by('RADIATOR'))!.id, { unitPriceFils: 30000 });
    await db.items.update((await by('THERMOSTAT'))!.id, { approvalState: 'approved' });
    await db.orders.update(id, { asks: [{ id: 'a1', supplierId: 's1', phone: '971500000002', at: new Date().toISOString(), items: [(await by('WATER PUMP'))!.id], text: '', via: 'link' }] });
    const left = await undo(card);
    const now = await titles(id);
    expect(now).toEqual(expect.arrayContaining(['RADIATOR', 'THERMOSTAT', 'WATER PUMP']));
    expect(now).not.toContain('WIPER BLADES');
    // the labour charge of what stays — with them
    expect(now).toHaveLength(4);
    expect(left).toEqual({ stayed: 4 });
    expect((await db.items.get((await by('RADIATOR'))!.id))!.unitPriceFils).toBe(30000);
  });

  it('the manager’s own part came meanwhile: it and its labour charge stay — nothing to say', async () => {
    const id = await older();
    const card = await asksFor([{ name: 'Wiper blades' }, { name: 'Radiator' }]);
    await addItem(id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR' });
    await ensureLabourLine(id);
    expect(await undo(card)).toBeUndefined();
    const now = await linesOf(id);
    expect(now.map((i) => !!i.autoLabour).sort()).toEqual([false, true]);
    expect(now.some((i) => i.titleEn === 'ALTERNATOR')).toBe(true);
  });

  it('invoiced meanwhile — its lines and the money stay', async () => {
    const id = await older();
    const card = await asksFor([{ name: 'Radiator' }]);
    for (const i of await linesOf(id)) await updateItem(i.id, { unitPriceFils: 20000 });
    await quickInvoice(id);
    const lines = (await linesOf(id)).length;
    expect(await undo(card)).toEqual({ stayed: lines });
    expect((await linesOf(id)).length).toBe(lines);
    expect(await db.invoices.where('orderId').equals(id).count()).toBe(1);
  });

  it('the booking and the words go back only while they are the request’s', async () => {
    const id = await older('', false);
    await setBoardStatus([id], 'request');
    const day = shiftDay(dubaiDate(new Date()), 1);
    const words = 'Toyota Camry DXB K 70707 change the radiator, coming tomorrow 10am';
    const card = await asksFor([{ name: 'Radiator' }], { when: { date: day, time: '10:00' } }, words);
    let o = (await db.orders.get(id))!;
    expect([o.boardTab, o.bookedFor, o.complaint]).toEqual([undefined, dubaiAt(day, 10), words]);
    await undo(card);
    o = (await db.orders.get(id))!;
    expect([o.boardTab, o.bookedFor, o.complaint]).toEqual(['request', undefined, '']);
    const again = await asksFor([{ name: 'Radiator' }], { when: { date: day, time: '10:00' } }, words);
    await updateOrder(id, { complaint: 'Overheats', bookedFor: dubaiAt(day, 15) });
    await undo(again);
    o = (await db.orders.get(id))!;
    expect([o.boardTab, o.bookedFor, o.complaint]).toEqual([undefined, dubaiAt(day, 15), 'Overheats']);
  });

  it('a job made of it, untouched: it goes whole', async () => {
    const card = await asksFor([{ name: 'Front brake pads' }]);
    if (card.kind !== 'request') throw new Error('no card');
    expect(card.merged).toBeUndefined();
    // (the description the app moves out of a name by itself is nobody's work)
    expect(await undo(card)).toBeUndefined();
    expect(await db.orders.get(card.orderId)).toBeUndefined();
    const two = await asksFor([{ name: 'Engine mount', both: true }]);
    if (two.kind !== 'request') throw new Error('no card');
    expect(await settleDetails(two.orderId)).toBe(2);
    expect(await titles(two.orderId)).toContain('ENGINE MOUNT');
    expect(await undo(two)).toBeUndefined();
    expect(await db.orders.get(two.orderId)).toBeUndefined();
  });

  it('a job made of it with a payment, with a line typed since, with the car here — not deleted: asked first', async () => {
    const work: ((id: string) => Promise<unknown>)[] = [
      (id) => addPayment(id, { kind: 'prepayment', method: 'cash', amountFils: 5000 }),
      (id) => addItem(id, { kind: 'part', block: 'A', titleEn: 'ALTERNATOR' }),
      (id) => addNote(id, { text: 'He comes on Monday' }),
      (id) => carArrived(id),
      // a dent marked on the Job card; the contractor's cost on the service the parts brought
      async (id) => addDamageMark((await getOrCreateInspection(id, 'intake')).id, { view: 'top', x: 0.5, y: 0.5, type: 'dent' }),
      async (id) => db.items.update((await linesOf(id)).find((i) => i.follow)!.id, { costPriceFils: 2000 }),
    ];
    for (const w of work) {
      const card = await asksFor([{ name: 'Front brake pads' }]);
      if (card.kind !== 'request') throw new Error('no card');
      await w(card.orderId);
      const lines = (await linesOf(card.orderId)).length;
      expect(await undo(card)).toEqual({ ask: { id: card.orderId, number: card.number } });
      expect((await linesOf(card.orderId)).length).toBe(lines);
      // the next one — a job of its own
      await deleteJob(card.orderId, { withRecords: true });
    }
  });

  it('«Создать заказ» on a photo of a car with an open job: the card with the same «Отменить»', async () => {
    const id = await older('');
    msgs = [{ id: 'false_u_pic', chat: CUST, t: Date.now(), me: false, type: 'image', text: '', ack: 0, local: `data:image/jpeg;base64,${btoa(String.fromCharCode(...new Uint8Array(1200).fill(61)))}` } as WaMessage];
    says = { isRequest: true, confidence: 0.9, cars: [{ make: 'Toyota', model: 'Camry', plate: { emirate: 'DXB', code: 'K', number: '70707' }, cards: [], vins: [], items: [{ name: 'Radiator', kind: 'part' }], complaint: 'Overheats', owner: '', phone: '' }] };
    expect(await jobFromPhoto(CUST, 'false_u_pic')).toMatchObject({ orderId: id, merged: true });
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ kind: 'request', manual: true, merged: true });
    await undo(notices[0]);
    expect([await titles(id), (await db.orders.get(id))!.complaint]).toEqual([[], '']);
  });
});
