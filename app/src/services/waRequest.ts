import { db } from '../db/db';
import { optionable } from '../domain/quoteOptions';
import { chatRole, kindOf, whoOf, type WaChat, type WaEvent, type WaMessage } from '../domain/whatsapp';
import { goesOn, namesCar, requestPlans, runsOf, worthAsking, type AiRequest, type RequestPlan } from '../domain/waRequest';
import { waAutoOf } from '../domain/waAuto';
import type { Order } from '../domain/types';
import { getSettings } from './settings';
import { lineName } from '../domain/items';
import { aiVoiceText, askAi, notifyAi, type UndoLeft } from './ai';
import { madeJob, mergedPut, putAnything, undoMade, undoMerged, type MergedPut } from './aiJobUndo';
import { claimWork, LEASE_MS, releaseClaim } from './claim';
import { keyedLanes } from './lanes';
import { oneAtATime } from './serial';
import { mulkiyaOf, setMulkiya, setVinPhoto, vinPhotoOf } from './cover';
import { readMulkiyaExpiry } from './mulkiya';
import { addNote } from './notes';
import { requestNews } from './newsWatch';
import { findVehicleByPlate, findVehiclesByVin, updateCustomer } from './customers';
import { addItem, ensureLabourLine } from './estimate';
import { setBoardStatus } from './flow';
import { checkIn, updateOrder } from './orders';
import { addLineGroup, copyToGroup, moveToGroup, renameLineGroup } from './lineGroups';
import { FIRST_GROUP, notDraft } from '../domain/lineGroups';
import { ensureChats, fetchChatMessages, loadChatRoles, loadPeople, onWaEvent, waFileBlob, waReady, waStore } from './whatsapp';

/*
 * A customer's request in WhatsApp made a job by itself (v0.90, the owner's note #69: «на такие запросы в ватсапе им должен
 * реагировать и автоматически создавать заявку/карточку заказа»). The messages a chat sends in a row are looked at a
 * minute after the last one (people write in pieces); the AI is asked only when the words name a car and ask something
 * (domain/waRequest.ts) — once for those messages, the last picture (a registration card) with them. A request with the
 * car's plate (said, or on the card) — a job of the board's «Заявки» (the car not here yet): the customer (the chat's
 * person; a forwarded request — its owner, if said), the car, the lines (original and copy — two lines and two options of
 * the quote, #72), the labour charge (#70); a card «Заявка из WhatsApp» with «Отменить». Suppliers, contractors, mechanics
 * and groups are not looked at; the boss and the garage's own people pass requests on (the owner's screenshot: forwarded to
 * the garage) — the car's owner is whom the messages name, not them.
 * v0.98 (the manager: «чат от владельца гаража… техпаспорта, пересылает сообщения клиентов с жалобами… список запчастей… мне
 * нужно, чтобы и мониторил, и все это за меня автоматически делал»; until then it had made no job at all — it ran on the
 * phone alone, only while open there, and a burst was 1,8 s long: the messages' time is in ms): any open device does it,
 * the first to claim it on the server (`claimOnce`); what came while none was open is caught up at the start and every ten
 * minutes; the boss's voice notes are heard and his pictures and forwards are enough to ask; the registration card goes onto
 * the car (its VIN and expiry read); the same car again — its open job takes the new lines. The job then goes on by itself
 * as far as it may (domain/autopilot.ts).
 * v1.03 (the owner: «ИИ быстро и моментально прочитал новые входящие сообщения и обрабатывал быстро»): looked at 20 s after the
 * last message (a minute before), the chats one after another as they come (a second one waited 15 s more); a piece that goes
 * on with a request just made («also the brakes» 30 s later, a voice note) is looked at with the messages before it
 * (`goesOn`) — its lines go onto that job.
 * v1.30 (the owner's note #34: «автоматическое добавление из ватсапа чата босса также, чтение моментальным должно быть»):
 * looked at 4 s after the last message (20 s before). A conversation comes in pieces all the more: the messages just before
 * that made nothing (a car alone, a photo of the registration card) are looked at with the next piece that says something
 * (`CONTEXT_MS`) — so a request said in two pieces is not lost; a lone picture after a job just made goes onto it (the
 * registration card). A request that says when the car comes is a booking: its job is in «Запись» on that day and time
 * (domain/waRequest.ts `bookingOf`); the same car's booked job gets the new time.
 * v1.55 (the owner: «из WhatsApp босса… каждый день часто… отправляет мульку и тексты с запросами… часто я пропускаю это, забываю
 * прописать. Мне нужно, чтобы агент всё это за меня автоматически мониторил и создавал заказы. Точные заказы. Создавал карточки
 * автомобилей»): the boss's chat (`waAuto.boss`) is a source of requests whoever its number is in the base (an employee, a
 * customer — before, such a chat was passed over, or the boss became the car's customer), a group too; everything since the last
 * look (up to three days) is looked at, cut where it was quiet 20 minutes — each piece by itself, oldest first (before, only the
 * last half hour: the morning's requests were lost when the app opened in the evening); a piece with several cars — a job each
 * (`requestPlans`), up to four pictures shown, each car's registration card (front, back) put on its car; the complaint in
 * English, the words as written — a note; a car by its VIN first, then its plate; no plate but its card or VIN — a car «Без
 * номера»; the owner by the phone written, else by a name the base has once; a request already done by hand (the car's job
 * opened after it) — not again; the AI or the network failed — the piece is looked at again (three times).
 */

const WAIT_MS = 4_000;
/** The messages of one request: within this of the last one. */
const BURST_MS = 30 * 60_000;
/** v1.30: the messages before a piece, which made nothing yet, looked at with it — within this of its first one. */
const CONTEXT_MS = 10 * 60_000;
const SEEN_KEY = 'mygarage.waRequest.seen';
/** v1.55: the boss's chat — everything since the last look, up to this far back. */
const CATCH_MS = 3 * 86_400_000;
/** v1.55: a piece of the boss's chat ends where it was quiet this long. */
const RUN_GAP_MS = 20 * 60_000;
/** v1.55: the pictures a piece shows the AI — the boss's (several cars' cards), a customer's (a card's two sides). */
const BOSS_PICS = 4;
const CHAT_PICS = 2;
/**
 * v1.55: a piece the AI or the network failed — looked at again, at most this many times. v1.86 (the AI audit Н6): by any device —
 * the one that failed lets it go (`releaseClaim`), the server counts the tries of all of them; this device's own count stays for a
 * server before v1.86.
 */
const TRIES = 5;
const tries = new Map<string, number>();
/** v1.55: the boss's chat as last read from the settings — its messages wake the look even when it is a group. */
let bossChat: string | undefined;

const timers = new Map<string, ReturnType<typeof setTimeout>>();

/** The last message of each chat already looked at (on this device: only the main one looks). */
function seen(): Record<string, number> {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(SEEN_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}
function markSeen(chat: string, t: number) {
  const all = seen();
  all[chat] = Math.max(all[chat] ?? 0, t);
  // A few hundred chats at most: the oldest go.
  const keep = Object.entries(all)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 300);
  globalThis.localStorage?.setItem(SEEN_KEY, JSON.stringify(Object.fromEntries(keep)));
}

/** v1.30: the last message of each chat that made a job here — the messages up to it are no piece of the next request. */
const MADE_KEY = 'mygarage.waRequest.made';
function madeUpTo(): Record<string, number> {
  try {
    return JSON.parse(globalThis.localStorage?.getItem(MADE_KEY) ?? '{}') as Record<string, number>;
  } catch {
    return {};
  }
}
function markMade(chat: string, t: number) {
  const all = madeUpTo();
  all[chat] = Math.max(all[chat] ?? 0, t);
  const keep = Object.entries(all)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 300);
  globalThis.localStorage?.setItem(MADE_KEY, JSON.stringify(Object.fromEntries(keep)));
}

/** A picture as the AI takes it: at most 1280 px (the boss's cards — 1600: their plate and print), JPEG. */
async function pictureOf(m: WaMessage, max = 1280): Promise<{ type: string; data: string } | undefined> {
  const file = await waFileBlob(m).catch(() => undefined);
  if (!file || !file.type.startsWith('image/')) return undefined;
  const bmp = typeof createImageBitmap === 'undefined' ? undefined : await createImageBitmap(file).catch(() => undefined);
  if (!bmp) {
    // Nothing here draws it (the tests): as it is, when it is a picture the AI takes and not too big.
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 2_000_000) return undefined;
    const bytes = new Uint8Array(await file.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { type: file.type, data: btoa(bin) };
  }
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k);
  c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const url = c.toDataURL('image/jpeg', 0.85);
  c.width = c.height = 0;
  return { type: 'image/jpeg', data: url.slice(url.indexOf(',') + 1) };
}

/** The job a request made (several cars of one piece — `<msg>#2`, `#3`…): its message. */
const msgOf = (o: Pick<Order, 'fromChat'>) => o.fromChat?.msg.split('#')[0];
const isOpen = (o: Order) => o.stage !== 'closed' && o.stage !== 'cancelled' && !o.archivedAt;
const fold = (x: string) => x.toLowerCase().replace(/\s+/g, ' ').trim();

/** v1.55: the customer a name of the messages is — only when the base has that name (or company) once. */
async function customerNamed(name: string): Promise<string | undefined> {
  const n = fold(name);
  if (n.length < 3) return undefined;
  const found = await db.customers.filter((c) => !c.archivedAt && (fold(c.name) === n || fold(c.companyName ?? '') === n)).toArray();
  return found.length === 1 ? found[0].id : undefined;
}

export interface RequestJobOptions {
  /** v1.55: the words as written (the complaint is the AI's English): a note of the job. */
  said?: string;
  /** v1.55: when the request was sent — the car's job opened by hand after it means it is done already. */
  at?: number;
  /** v1.55: the boss's chat — a car without a plate (its card or VIN said) is a car «Без номера». */
  plateless?: boolean;
  /** v1.78: its VIN plate's photo (a job made of a picked photo, note #54) — the car's VIN photo when it has none. */
  vinPics?: Blob[];
}

/**
 * The job made of the request: in «Заявки» (a booking — in «Запись», v1.30), its lines, its labour charge and — original and
 * copy — two options. `booked` — a booking's time put on the job (a new one, or the same car's booked job moved). `card` — its
 * registration card (v1.55: its two sides, front first).
 */
export function makeRequestJob(plan: RequestPlan, chat: Pick<WaChat, 'id' | 'name' | 'phone'>, forwarded: boolean, complaint: string, lastMsg: string, card?: Blob | Blob[], opts: RequestJobOptions = {}): Promise<RequestJob | undefined> {
  // v1.81: the chats are looked at a few at once, the jobs are made one at a time — two chats about the same car (the boss's
  // forward and the customer himself) at the same moment: the second finds the first's job and adds to it, never a second job.
  return oneAtATime('wa-request', () => makeJob(plan, chat, forwarded, complaint, lastMsg, card, opts));
}

/** `put` (v1.110) — anything to take back; `undo` — «Отменить» of its card (services/aiJobUndo.ts). */
type RequestJob = { orderId: string; number: number; merged?: boolean; added: number; booked?: boolean; put: boolean; undo: () => Promise<UndoLeft | void> };

async function makeJob(plan: RequestPlan, chat: Pick<WaChat, 'id' | 'name' | 'phone'>, forwarded: boolean, complaint: string, lastMsg: string, card: Blob | Blob[] | undefined, opts: RequestJobOptions): Promise<RequestJob | undefined> {
  const cards = Array.isArray(card) ? card : card ? [card] : [];
  // No plate — no job (the board must know the car); v1.55: the boss's — its VIN or its card enough (a car «Без номера»).
  const vinPics = opts.vinPics ?? [];
  if (!plan.plate && !(opts.plateless && (plan.vin || cards.length || vinPics.length))) return undefined;
  // Made of these messages already (a device's second look, the same request again): not twice.
  const open = await db.orders.filter((o) => o.fromChat?.chat === chat.id && o.fromChat.msg === lastMsg).count();
  if (open) return undefined;
  const people = await loadPeople();
  const who = chatRole({ id: chat.id, phone: chat.phone, group: false }, people, await loadChatRoles());
  // v1.55: the car by its VIN first (a plate misread by a digit is another car), then by its plate.
  const byVin = plan.vin ? (await findVehiclesByVin(plan.vin, 1))[0] : undefined;
  const known = byVin ?? (plan.plate ? await findVehicleByPlate(plan.plate) : undefined);
  const theirs = known ? await db.orders.where('vehicleId').equals(known.vehicle.id).toArray() : [];
  // v0.98: the car has a job open (more parts said later, another forward about it): the lines go onto it — not a second job.
  const current = theirs.filter(isOpen).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  // v1.55: done by hand already — a job of this car typed after the request was sent (closed since, or its lines typed): not again.
  if (opts.at) {
    const byHand = (o: Order) => !o.fromChat && Date.parse(o.createdAt) >= opts.at! - 5 * 60_000;
    if (!current && theirs.some(byHand)) return undefined;
    if (current && byHand(current) && (await db.items.where('orderId').equals(current.id).count()) > 0) return undefined;
  }
  const said = opts.said?.trim() && opts.said.trim() !== complaint.trim() ? opts.said.trim() : '';
  // v1.98 (the owner's note #93: «пропускает часто имя клиента, хотя в мулкии всё есть»): the name printed on its registration card —
  // a new customer's name, or the car's customer's when it has none; never over a name, never a company's (as the phone's own reading)
  const carOwner = known ? await db.customers.get(known.vehicle.customerId) : undefined;
  const company = !!carOwner && (carOwner.type === 'company' || !!carOwner.companyName?.trim());
  const owner = plan.ownerFromCard && company ? '' : plan.owner;
  if (current) {
    // (v1.108: not the manager's draft — asked for now, a line goes onto the job)
    const before = await db.items.where('orderId').equals(current.id).toArray();
    // v1.110 (the calm-decisions audit, D1): what this request puts, for «Отменить» — that alone, never the job
    const put: Omit<MergedPut, 'lines' | 'brought'> = { orderId: current.id, before, notes: [], from: { was: current.fromChat, to: { chat: chat.id, msg: lastMsg } } };
    const have = new Set(notDraft(current, before).flatMap((i) => [i.titleEn, i.titleRu].filter((x): x is string => !!x).map((x) => lineName(x).toUpperCase())));
    const added: string[] = [];
    for (const l of plan.lines) {
      if (have.has(lineName(l.titleEn).toUpperCase())) continue;
      added.push((await addItem(current.id, { kind: l.kind, block: 'A', qty: 1, titleEn: l.titleEn })).id);
    }
    if (added.length) await ensureLabourLine(current.id);
    // The new words: the complaint when it had none, else a note of the job (the manager reads what was said).
    if (complaint) {
      if (!current.complaint?.trim()) {
        await db.orders.update(current.id, { complaint });
        put.complaint = { was: current.complaint, to: complaint };
      } else if (!said) put.notes.push(await addNote(current.id, { text: `WhatsApp: ${complaint}` }));
    }
    if (said) put.notes.push(await addNote(current.id, { text: `WhatsApp: ${said}` }));
    await db.orders.update(current.id, { fromChat: { chat: chat.id, msg: lastMsg } });
    if (plan.ownerFromCard && owner) {
      const c = await db.customers.get(current.customerId);
      if (c && !c.name.trim() && c.type !== 'company' && !c.companyName?.trim()) {
        await updateCustomer(c.id, { name: owner });
        put.name = { customerId: c.id, was: c.name, to: (await db.customers.get(c.id))?.name ?? owner };
      }
    }
    await keepCards(current.vehicleId, cards);
    await keepVinPhoto(current.vehicleId, vinPics);
    // v1.30: a booking said for a car not here yet — its job is booked for that time (a request becomes a booking).
    let booked = false;
    if (plan.bookedFor && current.stage === 'booked' && !current.arrivedAt && current.bookedFor !== plan.bookedFor) {
      await updateOrder(current.id, { bookedFor: plan.bookedFor });
      if (current.boardTab === 'request') await setBoardStatus([current.id], null);
      put.booking = { was: current.bookedFor, to: plan.bookedFor, tab: current.boardTab };
      booked = true;
    }
    const whole = await mergedPut(put, added);
    return { orderId: current.id, number: current.number, merged: true, added: added.length, ...(booked ? { booked } : {}), put: putAnything(whole), undo: () => undoMerged(whole) };
  }
  const person = whoOf({ phone: chat.phone, group: false }, people);
  // A forwarded request: the chat's person passed it on — the car's owner is whom it names: v1.55 — by the phone written (the
  // customer of that number, or a new one with it), else by a name the base has once; otherwise a new customer of that name.
  const customerId = !forwarded && person?.kind === 'customer' ? person.id : forwarded && !known && !plan.phone && owner ? await customerNamed(owner) : undefined;
  const order = await checkIn({
    ...(known ? { vehicleId: known.vehicle.id } : {}),
    ...(customerId ? { customerId } : {}),
    plate: plan.plate ?? { emirate: 'DXB', code: '', number: '' },
    make: plan.make,
    model: plan.model,
    year: plan.year,
    vin: plan.vin,
    // (a customer's own chat named by a number only: the card's name, when it came with it)
    name: forwarded ? owner : who === 'customer' ? '' : chat.name.replace(/^\+?[\d\s-]+$/, '') || (plan.ownerFromCard ? owner : ''),
    phone: forwarded ? plan.phone : chat.phone ? `+${chat.phone}` : '',
    docLanguage: 'en',
    complaint,
    arrivedNow: false,
    // v1.30: a booking — the board's «Запись» on its day (by its step); a request without a day — «Заявки».
    ...(plan.bookedFor ? { bookedFor: plan.bookedFor } : {}),
  });
  await db.orders.update(order.id, { fromChat: { chat: chat.id, msg: lastMsg } });
  if (!plan.bookedFor) await setBoardStatus([order.id], 'request');
  if (said) await addNote(order.id, { text: `WhatsApp: ${said}` });
  const ids: { id: string; side?: 'original' | 'copy' }[] = [];
  for (const l of plan.lines) ids.push({ id: (await addItem(order.id, { kind: l.kind, block: 'A', qty: 1, titleEn: l.titleEn })).id, side: l.side });
  if (plan.lines.length) await ensureLabourLine(order.id);
  if (plan.options) {
    // v1.45 (#40, the options are groups now): the original — the job's group «Original»; the copy — the group «Aftermarket» beside
    // it; what is neither (the labour charge) — in both.
    const items = (await db.items.where('orderId').equals(order.id).toArray()).filter(optionable);
    const side = (i: { id: string }) => ids.find((x) => x.id === i.id)?.side;
    const g2 = await addLineGroup(order.id, 'choice');
    await renameLineGroup(order.id, FIRST_GROUP, 'Original');
    await renameLineGroup(order.id, g2.id, 'Aftermarket');
    await moveToGroup(items.filter((i) => side(i) === 'copy').map((i) => i.id), g2.id);
    await copyToGroup(items.filter((i) => !side(i)).map((i) => i.id), g2.id);
  }
  await keepCards(order.vehicleId, cards);
  await keepVinPhoto(order.vehicleId, vinPics);
  // v1.110 (the calm-decisions audit, Н1): «Отменить» takes the job whole only while it is as it was made
  const whole = await madeJob(order.id);
  return { orderId: order.id, number: order.number, added: plan.lines.length, ...(plan.bookedFor ? { booked: true } : {}), put: true, undo: () => undoMade(whole) };
}

/**
 * The car's registration card sent with the request (v0.98): its Mulkiya when it has none (v1.55: both sides, front first) — then
 * read on this device for its expiry and owner (services/mulkiya.ts) and its VIN (services/vinReader.ts — v1.55: with the garage's
 * AI), in the background.
 */
async function keepCards(vehicleId: string, cards: Blob[]): Promise<void> {
  if (!cards.length || (await mulkiyaOf(vehicleId)).mulkiya) return;
  await setMulkiya(vehicleId, 'mulkiya', cards[0]);
  if (cards[1]) await setMulkiya(vehicleId, 'mulkiya_back', cards[1]);
  void (async () => {
    await readMulkiyaExpiry(vehicleId).catch(() => undefined);
    const { readCarVin } = await import('./vinReader');
    await readCarVin(vehicleId);
  })().catch(() => undefined);
}

/** v1.78: the car's VIN plate's photo (note #54) — its VIN photo when it has none, then read there for its VIN (with the garage's AI). */
async function keepVinPhoto(vehicleId: string, pics: Blob[]): Promise<void> {
  if (!pics.length || (await vinPhotoOf(vehicleId))) return;
  await setVinPhoto(vehicleId, pics[0]);
  void import('./vinReader').then((m) => m.readCarVin(vehicleId)).catch(() => undefined);
}

/**
 * The chats to look at: a queue (v1.03 — before, a second chat waited fifteen seconds and tried again). v1.81 (the owner: «ускорить
 * догон заявок… по 2–3 чата одновременно»): up to `CHAT_LANES` chats at once — the slow part is the AI's answer and the pictures and
 * voice notes brought from WhatsApp, each chat its own; one chat — one look at a time (its pieces stay in order: a piece that goes on
 * with the job the piece before made must see that job); the job itself — one at a time (`makeRequestJob`).
 */
export const CHAT_LANES = 3;
const lanes = keyedLanes(CHAT_LANES, (chatId) => lookAtChat(chatId));

/** The chat's last messages in a row, looked at: a request — a job. Waiting already: that look reads the newest messages too. */
export function considerChat(chatId: string): Promise<void> {
  return lanes(chatId);
}

const voice = (m: WaMessage) => kindOf(m.type) === 'voice' || kindOf(m.type) === 'audio';
/** A message a request may be in: theirs — words, a picture, a voice note up to three minutes. */
const usable = (m: WaMessage) => !m.me && !!(m.text.trim() || m.type === 'image' || (voice(m) && (m.file?.sec ?? 0) <= 180));

async function lookAtChat(chatId: string): Promise<void> {
  try {
    const chat = waStore().chats.find((c) => c.id === chatId);
    if (!chat || chat.self) return;
    const [people, roles, settings] = await Promise.all([loadPeople(), loadChatRoles(), getSettings()]);
    const auto = waAutoOf(settings.waAuto);
    // v1.55: the boss's chat — requests come through it, whoever its number is in the base, a group too; the work group and the
    // wash are never requests (the mechanics' talk goes to the jobs' notes — services/workNotes.ts).
    bossChat = auto.boss.to?.chat;
    const boss = bossChat === chatId;
    if ((chat.group && !boss) || chatId === auto.work.to?.chat || chatId === auto.wash.to?.chat) return;
    // The boss's chat is one of the garage's own (its reports go there) — and requests come through it.
    const role = boss ? 'work' : chatRole(chat, people, roles);
    // Suppliers, contractors, mechanics: not customers' requests; nor a chat «Не относится к гаражу» by hand (v0.91.7).
    if (!boss && (role === 'supplier' || role === 'service' || role === 'employee' || roles.off?.has(chatId))) return;
    const all = (await fetchChatMessages(chatId, boss ? 80 : 30)).sort((a, b) => a.t - b.t);
    const last = [...all].reverse().find((m) => !m.me);
    const was = seen()[chatId] ?? 0;
    if (!last || last.t <= was) return;
    // The messages in a row (not ours), not looked at yet (v0.98: the time is the message's own, in ms; the voice notes are in
    // it — the boss says what to do): a customer's chat — the last half hour; v1.55: the boss's — everything since the last look
    // (up to three days; this device's first look — the last half hour, as before), in pieces, oldest first.
    const back = boss && was ? CATCH_MS : BURST_MS;
    const fresh = all.filter((m) => usable(m) && m.t > was && last.t - m.t <= back);
    const runs = boss ? runsOf(fresh, RUN_GAP_MS) : fresh.length ? [fresh] : [];
    const models = new Set((await db.vehicles.toArray()).flatMap((v) => (v.model ?? '').toLowerCase().split(/\s+/)).filter((w) => w.length >= 3));
    for (const run of runs) {
      const end = run[run.length - 1];
      if ((await lookAtRun(chat, role === 'work', boss, all, run, models)) === 'again') {
        // The AI or the network failed: not marked — looked at again (the next message, the catch-up), at most three times.
        const key = `${chatId}:${end.id}`;
        const n = (tries.get(key) ?? 0) + 1;
        tries.set(key, n);
        if (n < TRIES) return;
        tries.delete(key);
      }
      markSeen(chatId, end.t);
    }
    markSeen(chatId, last.t);
  } catch {
    // The server out of reach: nothing made; the next message looks again.
  }
}

/** One piece of a chat looked at (a request — a job, several cars — a job each): 'again' — the AI or the network failed. */
async function lookAtRun(chat: WaChat, work: boolean, boss: boolean, all: WaMessage[], run: WaMessage[], models: Set<string>): Promise<'done' | 'again'> {
  const chatId = chat.id;
  const end = run[run.length - 1];
  // v1.03: those before it — when they made a job (its last message is among them), the new ones may go on with it.
  const earlier = all.filter((m) => usable(m) && m.t < run[0].t && end.t - m.t <= BURST_MS);
  const theirs = earlier.length ? await db.orders.filter((o) => o.fromChat?.chat === chatId && earlier.some((m) => m.id === msgOf(o))).toArray() : [];
  const job = theirs.find(isOpen);
  // v1.30: the messages just before this piece that made nothing (after the last that made a job, within ten minutes) —
  // the same request said in pieces: looked at with it.
  const madeTill = Math.max(madeUpTo()[chatId] ?? 0, ...theirs.map((o) => earlier.find((m) => m.id === msgOf(o))?.t ?? 0));
  const ctx = job ? [] : earlier.filter((m) => m.t > madeTill && run[0].t - m.t <= CONTEXT_MS);
  const pool = [...ctx, ...run];
  const pictures = run.filter((m) => m.type === 'image');
  const plain = run.filter((m) => !voice(m)).map((m) => m.text.trim());
  const poolPlain = pool.filter((m) => !voice(m)).map((m) => m.text.trim());
  // A lone picture after a job just made (the registration card sent after the words) goes onto it.
  const onlyPictures = run.every((m) => m.type === 'image' && !m.text.trim());
  // The piece says something of its own: «ok», «thanks» — nothing looked at, whatever came before.
  if (!namesCar(plain.join('\n'), models) && !goesOn(plain, models) && !pictures.length && !run.some(voice)) return 'done';
  // Voice notes heard: the boss's, a job's, a conversation that names a car.
  const listen = work || !!job || namesCar(poolPlain.join('\n'), models);
  const hear = listen && pool.some(voice);
  // Worth a look at all (the words alone, before a voice note is heard): a customer's chat — its words; the boss's — more.
  if (!worthAsking(poolPlain, models, { work, forwarded: pool.some((m) => m.fwd), picture: pool.some((m) => m.type === 'image') }) && !hear && !(job && (goesOn(plain, models) || onlyPictures))) return 'done';
  // v0.98: whichever device of the garage saw it first does it — once (the PC at the desk, the phone when it is open).
  // v1.86 (the AI audit Н6): its AI silent — let go (below): the next look of any device takes it, `TRIES` in all; the server out of
  // reach — looked at again
  const claim = `request:${chatId}:${end.id}`;
  const took = await claimWork(claim, { max: TRIES, lease: LEASE_MS });
  if (took === 'off') return 'again';
  if (took !== 'mine') return 'done';
  /** Each message as the AI reads it — a picture «[photo]» (numbered once the pictures to show are chosen). */
  const words = async (list: WaMessage[], heard: boolean): Promise<{ id: string; line: string }[]> => {
    const out: { id: string; line: string }[] = [];
    for (const m of list) {
      const tag = m.fwd ? '[fwd] ' : '';
      if (m.type === 'image') out.push({ id: m.id, line: `${tag}[photo]${m.text.trim() ? ` ${m.text.trim()}` : ''}` });
      else if (voice(m)) {
        // (the messages before: their voice notes were heard then — not again)
        const text = heard ? await aiVoiceText(m.id, 'ru', 'english') : undefined;
        if (text?.text.trim()) out.push({ id: m.id, line: `${tag}[voice] ${(text.english || text.text).trim()}` });
      } else out.push({ id: m.id, line: `${tag}${m.text.trim()}` });
    }
    return out;
  };
  const fresh = await words(run, true);
  const freshLines = fresh.map((w) => w.line);
  // Goes on with the job just made (no car of its own): looked at with the messages before it.
  const carry = !!job && !namesCar(freshLines.join('\n'), models) && (goesOn(freshLines, models) || onlyPictures);
  // (v1.30: no job yet — the pieces before that made nothing come with it, their voice notes heard as this one's)
  const before = carry ? await words(earlier, false) : await words(ctx, listen);
  const passed = pool.some((m) => m.fwd) || (carry && earlier.some((m) => m.fwd));
  if (!fresh.length || !worthAsking([...before, ...fresh].map((w) => w.line), models, { work, forwarded: passed, picture: [...(carry ? earlier : ctx), ...run].some((m) => m.type === 'image') })) return 'done';
  // The pictures shown (v1.55: the boss's — up to four, the cards of several cars; numbered in the words as «[photo N]»).
  const shown: { m: WaMessage; image: { type: string; data: string } }[] = [];
  for (const m of [...(carry ? earlier : ctx), ...run].filter((x) => x.type === 'image').slice(-(boss || work ? BOSS_PICS : CHAT_PICS))) {
    const image = await pictureOf(m, boss ? 1600 : 1280);
    if (image) shown.push({ m, image });
  }
  const n = (id: string) => shown.findIndex((x) => x.m.id === id) + 1;
  const label = (w: { id: string; line: string }) => (n(w.id) ? w.line.replace('[photo]', `[photo ${n(w.id)}]`) : w.line);
  const texts = [...before, ...fresh].map(label);
  let said: AiRequest;
  try {
    // (v1.30: when the last message was sent — «tomorrow» is the day after it)
    said = await askAi<AiRequest>('request', { texts, sent: end.t, ...(shown.length ? { images: shown.map((x) => x.image) } : {}), ...(boss ? { boss: true } : {}) }, `request:${chatId}`, 90_000);
  } catch {
    await releaseClaim(claim);
    return 'again';
  }
  const plans = requestPlans(said, new Date(end.t), texts);
  if (!plans.length) return 'done';
  // The words of the new messages only (those before are on the job already; v1.30 — those before that made nothing too).
  const raw = (carry ? fresh : [...before, ...fresh])
    .map((w) => w.line)
    .filter((x) => !x.startsWith('[photo]') && !x.startsWith('[fwd] [photo]'))
    .map((x) => x.replace(/^\[fwd\] /, '').replace(/^\[voice\] /, '🎤 '))
    .join(' · ')
    .slice(0, 300);
  // Passed on (forwarded, or by the garage's own people — the boss): the chat's person is not the car's owner.
  const relay = passed || work;
  let any = false;
  for (const [k, plan] of plans.entries()) {
    // The registration card goes onto the car (its own file, not the AI's small copy): the pictures the AI said are its card —
    // v1.55; before, the last picture when it said «registration».
    const cardMsgs = plan.cards.length ? plan.cards.map((c) => shown[c - 1]?.m).filter((m): m is WaMessage => !!m) : plan.registration && shown.length ? [shown[shown.length - 1].m] : [];
    const cards = (await Promise.all(cardMsgs.map((m) => waFileBlob(m).catch(() => undefined)))).filter((b): b is File => !!b);
    // v1.55: the AI's English complaint of this car — the words as written beside it, a note (one car); several cars — each its own.
    const complaint = plan.complaint || (plans.length === 1 ? raw : '');
    const made = await makeRequestJob(plan, chat, relay, complaint, k ? `${end.id}#${k + 1}` : end.id, cards, { said: plans.length === 1 ? raw : '', at: run[0].t, plateless: boss });
    if (!made) continue;
    any = true;
    if (made.merged && !made.added && !made.booked) continue;
    const car = [plan.make, plan.model, plan.year].filter(Boolean).join(' ');
    // v0.97: told at once to the other devices — the car, who, how many lines (v0.98: what is next — the prices to ask;
    // v1.30: a booking — when it comes).
    void requestNews(made.orderId, chat?.name ?? '', car, made.added, made.booked ? plan.bookedFor : undefined).catch(() => false);
    notifyAi({
      kind: 'request',
      orderId: made.orderId,
      number: made.number,
      car,
      ...(made.booked && plan.bookedFor ? { booked: plan.bookedFor } : {}),
      ...(made.merged ? { merged: true } : {}),
      undo: made.undo,
    });
  }
  // (the conversation up to here made a job: its messages are not looked at again as pieces of the next request)
  if (any) markMade(chatId, end.t);
  return 'done';
}

/** v1.78: what came of a photo the manager asked to make a job of. */
export type PhotoJob = { orderId: string; number: number; merged?: boolean; had?: boolean } | { none: 'car' | 'ai' };

/**
 * v1.78 (the owner's note #54: «прямо в ватсапе люди часто кидают фото мулкии и вин, нужно чтобы было возможность сразу из такого
 * состояния создать заказ со всеми данными… кнопки, которая ИИ сразу анализирует и создаёт»): «Создать заказ» on a photo of a chat
 * (its viewer). The photo and the talk around it (the same conversation: no quiet longer than `RUN_GAP_MS` — their words, voice notes
 * heard, the pictures nearest it, up to four, the picked one first) asked of the garage's AI as a request the manager picked
 * (`manual`: a car is enough — its registration card front and back, its VIN plate, its plate), and the job made as a request's is
 * (`makeRequestJob`: the car by its VIN, then its plate, or a car «Без номера» with its card; the Mulkiya and the VIN photo onto the
 * car, read there for the expiry, the owner, the VIN; the lines and the complaint said; the same car's open job — that one). Made of
 * this photo before — that job (not twice). No car in it — `none: 'car'`; the AI or the network failed — `none: 'ai'`.
 */
export async function jobFromPhoto(chatId: string, msgId: string): Promise<PhotoJob> {
  const chat: WaChat = waStore().chats.find((c) => c.id === chatId) ?? { id: chatId, name: '', group: chatId.endsWith('@g.us'), phone: /^(\d{8,})@c\.us$/.exec(chatId)?.[1] ?? '', unread: 0, t: 0, archived: false, pinned: false, muted: false, self: false, last: null };
  const key = `${msgId}#photo`;
  const before = await db.orders.filter((o) => o.fromChat?.chat === chatId && o.fromChat.msg.startsWith(key)).first();
  if (before) return { orderId: before.id, number: before.number, had: true };
  const all = (await fetchChatMessages(chatId, 80)).sort((a, b) => a.t - b.t);
  const at = all.findIndex((m) => m.id === msgId);
  if (at < 0) return { none: 'car' };
  // The conversation around the photo: back and on while nobody was quiet longer than RUN_GAP_MS (at most 30 messages).
  let from = at;
  let to = at;
  while (from > 0 && all[from].t - all[from - 1].t <= RUN_GAP_MS && at - from < 20) from--;
  while (to < all.length - 1 && all[to + 1].t - all[to].t <= RUN_GAP_MS && to - at < 10) to++;
  const piece = all.slice(from, to + 1).filter((m) => m.id === msgId || m.type === 'image' || usable(m));
  const picked = all[at];
  // The pictures shown: the picked one first, then the nearest others of the piece (a card's other side, the VIN plate).
  const pics = piece
    .filter((m) => m.type === 'image')
    .sort((a, b) => (a.id === msgId ? -1 : b.id === msgId ? 1 : Math.abs(a.t - picked.t) - Math.abs(b.t - picked.t)))
    .slice(0, BOSS_PICS);
  const shown: { m: WaMessage; image: { type: string; data: string } }[] = [];
  for (const m of pics) {
    const image = await pictureOf(m, 1600);
    if (image) shown.push({ m, image });
  }
  if (!shown.length || shown[0].m.id !== msgId) return { none: 'ai' };
  const n = (id: string) => shown.findIndex((x) => x.m.id === id) + 1;
  const texts: string[] = [];
  for (const m of piece) {
    const tag = m.fwd ? '[fwd] ' : '';
    if (m.type === 'image') texts.push(`${tag}${n(m.id) ? `[photo ${n(m.id)}]` : '[photo]'}${!m.me && m.text.trim() ? ` ${m.text.trim()}` : ''}`);
    else if (voice(m)) {
      const heard = await aiVoiceText(m.id, 'ru', 'english').catch(() => undefined);
      if (heard?.text.trim()) texts.push(`${tag}[voice] ${(heard.english || heard.text).trim()}`);
    } else texts.push(`${tag}${m.text.trim()}`);
  }
  const end = piece[piece.length - 1] ?? picked;
  let said: AiRequest;
  try {
    said = await askAi<AiRequest>('request', { texts: texts.slice(-16), sent: end.t, images: shown.map((x) => x.image), manual: true }, `request:${chatId}`, 120_000);
  } catch {
    return { none: 'ai' };
  }
  const plans = requestPlans(said, new Date(end.t), texts, { manual: true });
  if (!plans.length) return { none: 'car' };
  const [people, roles, settings] = await Promise.all([loadPeople(), loadChatRoles(), getSettings()]);
  const auto = waAutoOf(settings.waAuto);
  const role = chatId === auto.boss.to?.chat ? 'work' : chatRole(chat, people, roles);
  // Passed on (forwarded, the boss, a mechanic, a supplier, a group): the chat's person is not the car's owner.
  const relay = piece.some((m) => m.fwd) || chat.group || role === 'work' || role === 'employee' || role === 'supplier' || role === 'service';
  const words = piece
    .filter((m) => !m.me && m.type !== 'image' && !voice(m) && m.text.trim())
    .map((m) => m.text.trim())
    .join(' · ')
    .slice(0, 300);
  let first: PhotoJob | undefined;
  for (const [k, plan] of plans.entries()) {
    const at2 = (i: number) => shown[i - 1]?.m;
    const cardMsgs = plan.cards.map(at2).filter((m): m is WaMessage => !!m);
    const cards = (await Promise.all(cardMsgs.map((m) => waFileBlob(m).catch(() => undefined)))).filter((b): b is File => !!b);
    const vinMsgs = plan.vinPics.map(at2).filter((m): m is WaMessage => !!m);
    const vinPics = (await Promise.all(vinMsgs.map((m) => waFileBlob(m).catch(() => undefined)))).filter((b): b is File => !!b);
    const complaint = plan.complaint || (plans.length === 1 ? words : '');
    const made = await makeRequestJob(plan, chat, relay, complaint, k ? `${key}#${k + 1}` : key, cards, { said: plans.length === 1 ? words : '', plateless: true, vinPics });
    if (!made) continue;
    const car = [plan.make, plan.model, plan.year].filter(Boolean).join(' ');
    // (the AI's card with «Отменить»; v1.110: the car's open job too — when something was put on it: that alone goes back)
    if (made.put) notifyAi({ kind: 'request', manual: true, orderId: made.orderId, number: made.number, car, ...(made.merged ? { merged: true } : {}), undo: made.undo });
    first ??= { orderId: made.orderId, number: made.number, ...(made.merged ? { merged: true } : {}) };
  }
  return first ?? { none: 'car' };
}

/**
 * What came while no device of the garage was open (v0.98): the chats whose last message — theirs, of the last day — was not
 * looked at here, looked at now, one after another (the server says which device does each — `claimOnce`).
 */
export async function catchUpRequests(now = Date.now()): Promise<number> {
  if (!waReady()) return 0;
  await ensureChats();
  const was = seen();
  // v1.55: the boss's chat first and whoever wrote last (the manager's «ok» after the boss's card — the card still to be made a
  // job), three days back; a group too.
  const boss = (bossChat = waAutoOf((await getSettings()).waAuto).boss.to?.chat);
  const bossRow = boss ? waStore().chats.find((c) => c.id === boss && c.last && now - c.last.t < CATCH_MS && c.last.t > (was[c.id] ?? 0)) : undefined;
  const due = waStore()
    .chats.filter((c) => c.id !== boss && !c.group && !c.self && c.last && !c.last.me && c.last.t > (was[c.id] ?? 0) && now - c.last.t < 24 * 3600_000)
    .sort((a, b) => (b.last?.t ?? 0) - (a.last?.t ?? 0))
    .slice(0, 12);
  const list = [...(bossRow ? [bossRow] : []), ...due];
  // (v1.81: all of them given to the queue at once — it takes three at a time, the boss's first)
  await Promise.all(list.map((c) => considerChat(c.id)));
  return list.length;
}

let started = false;
/** Once, at the app's start: a customer's messages — looked at a minute after the last one; what came before — caught up. */
export function startWaRequests() {
  if (typeof window === 'undefined' || started) return;
  started = true;
  void getSettings()
    .then((s) => void (bossChat = waAutoOf(s.waAuto).boss.to?.chat))
    .catch(() => undefined);
  let caught = false;
  const catchUp = () => {
    if (caught || !waReady()) return;
    caught = true;
    void catchUpRequests().catch(() => 0);
  };
  catchUp();
  // And every ten minutes (a device left open all day: a message heard while it slept).
  setInterval(() => void catchUpRequests().catch(() => 0), 10 * 60_000);
  onWaEvent((ev) => {
    const e = ev as WaEvent;
    // WhatsApp ready (the app opened before it was): what came while nothing was open.
    if (e.t === 'state' && e.state.phase === 'ready') catchUp();
    // (v1.55: the boss's chat may be a group — the other groups are never requests)
    if (e.t !== 'msg' || e.msg.me || !e.chat || e.chat.self || (e.chat.group && e.chat.id !== bossChat)) return;
    const id = e.chat.id;
    clearTimeout(timers.get(id));
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id);
        void considerChat(id);
      }, WAIT_MS),
    );
  });
}

