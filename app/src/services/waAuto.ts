import { db, uid } from '../db/db';
import { isQuiet, onLocalDeletes, onLocalWrites, type LocalDelete, type LocalWrite } from '../db/syncHooks';
import { mechanicsOf } from '../domain/crew';
import { dubaiDate, nowIso } from '../domain/dates';
import { formatAed } from '../domain/money';
import { liveLines, unpriced } from '../domain/flow';
import { consentOf } from '../domain/jobStatus';
import { creditLeft } from '../domain/debts';
import { activeInvoice } from '../domain/invoice';
import { itemTitle } from '../domain/items';
import { isFirstQuote, shownQuote } from '../domain/wholeQuote';
import type { Customer, Expense, Income, Invoice, ItemDecision, Media, Order, OrderItem, Payment, EstimateVersion, Settings, ToldBoss } from '../domain/types';
import { ASK_V, bossText, clientText, isWash, waAutoOf, washText, workText, type BossEvent, type CarFace, type LineFace, type MoneySince, type WaAuto, type WaTarget, type WorkTrigger, wayPicked } from '../domain/waAuto';
import { fromNow, goesSelf, isRemind, modeOf, REMIND_OPS, ruleOf, SCAN_WAIT, withMode, type SelfGroup, type SelfMode, type SelfOp, type SelfRule } from '../domain/waSelf';
import { COVER_SLOTS, coverOf } from './cover';
import { expenseFilePdf, invoicePdf, quotationPdf, versionPdf } from './documents';
import { AppError } from './errors';
import { SyncError } from './sync/api';
import { syncState } from './sync/config';
import { recordsFresh } from './sync/engine';
import { jobUnsure } from './sync/numbers';
import { owedNames, sellerName } from './lenders';
import { bundleAmountDue, loadOrderBundle } from './orders';
import { getSettings, saveSettings } from './settings';
import { buyStands, keepSentOwnerAsks } from './buyOk';
import { keepSentDays } from './daySent';
import { keepSentOwnerChecks } from './ownerCheck';
import { keepSentBuys } from './supplierOrder';
import { keepSentStills } from './shopAnswers';
import { keepSentToday } from './todayBatch';
import { keepSentAsks } from './waAsk';
import { askToSend, editAsk, forgetAsks, putBackAsks, waAsks, type WaAsk } from './waConfirm';
import { blobBase64, goNowWa, outboxStatus, pullBackWa, queueWa, retryOutbox, takeBackWa, type OutItem, type OutPart } from './waOutbox';
import { forgetMark, heldMarks, holdMarks, setMarkWriter } from './waSentMarks';
import { clearUnsure, doTodo, dropTodo, goingSelf, inChain, keepTodo, onTodo, reviewWaiting, say, remindSoon, SELF_SIGN, settingsChanged, startSelf, stopSelf, stopSoon, todoOf, todoOfKey, unsureKeys, waitingThere } from './waSelf';
import { waStore } from './whatsapp';
import { catSettled } from './expenseCats';
import { remakeParts } from './waRemake';
import { partsOfWay, withWords } from '../domain/docMessage';
import { expenseCatName } from '../domain/expenseCats';

/*
 * What the garage's WhatsApp says by itself (v0.79, the rules — domain/waAuto.ts): what happens here (a job in, the
 * customer agreed, an invoice, a payment, an expense, a line «CAR WASH») is heard as it is kept (db/syncHooks
 * `onLocalWrites` — never what came from another device: that one said it), and its message handed to the garage's
 * server (services/waOutbox.ts), which sends it when WhatsApp answers. Each message has a key of its own (the record's
 * id): it goes once, whichever device and however often it is heard. A tap on the job sends its reports by hand.
 * v0.85: each waits for a look in «Проверить и отправить». v1.122: unless the owner set its operation to go by itself — then it goes at
 * its time (services/waSelf.ts `say`), and until then follows what it tells of: put right — its words are, taken off — it is stopped;
 * gone already — a second message says so.
 */

/* ---------- The settings ---------- */

export async function waAutoSettings(): Promise<WaAuto> {
  return waAutoOf((await getSettings()).waAuto);
}

/** One change after another (v1.122): two quick taps — the second was written over the first. */
let saving: Promise<unknown> = Promise.resolve();
function changeWaAuto(make: (kept: NonNullable<Settings['waAuto']>) => Settings['waAuto']): Promise<void> {
  const run = saving
    .catch(() => undefined)
    .then(async () => saveSettings({ waAuto: make(((await getSettings()).waAuto ?? {}) as NonNullable<Settings['waAuto']>) }));
  saving = run;
  // What waits to go by itself follows (another chat, all of it paused).
  return run.then(settingsChanged);
}

/** A change of the settings: a section's fields (the rest kept). */
export function saveWaAuto<K extends keyof WaAuto>(section: K, patch: Partial<WaAuto[K]>): Promise<void> {
  // The suppliers' section kept with its version (v0.86): a choice made now is not set again.
  const stamp = section === 'ask' ? { v: ASK_V } : {};
  return changeWaAuto((kept) => {
    // (v1.134: what an older version kept is brought to this one first — else another field's change stamped it as a choice made now)
    const now = section === 'ask' && kept.ask?.prices ? { prices: waAutoOf(kept).ask.prices } : {};
    const next = { ...(kept[section] ?? {}), ...now, ...patch, ...stamp } as Partial<WaAuto['self']>;
    return { ...kept, [section]: section === 'self' && kept.self?.paused && !next.paused ? fromNow(next) : next };
  });
}

/** How an operation goes (v1.122): not at all, after a look, by itself. */
export function setSelfMode(op: SelfOp, mode: SelfMode): Promise<void> {
  const g = op.split('.')[0] as SelfGroup;
  return changeWaAuto((kept) => {
    const x = withMode(waAutoOf(kept), op, mode);
    // (the customers' reminders have no section of their own)
    // (an operation only a newer version knows keeps its settings)
    const self = { ...kept.self, ...x.self, ops: { ...kept.self?.ops, ...x.self.ops } };
    if (g === 'remind') return { ...kept, self };
    return { ...kept, [g]: { ...(kept[g] ?? {}), ...x.section }, self };
  });
}
/** …and its own rule: how long it waits, at night too, over what sum it is looked at. */
export function setSelfRule(op: SelfOp, patch: Partial<SelfRule>): Promise<void> {
  return changeWaAuto((kept) => {
    const s = waAutoOf(kept);
    const self = { ...kept.self, ops: { ...kept.self?.ops, ...s.self.ops, [op]: { on: false, ...s.self.ops[op], ...patch } } };
    return { ...kept, self: isRemind(op) && patch.company && !ruleOf(s, op).company ? fromNow(self, undefined, [op]) : self };
  });
}
/** When customers are written to, and how many a day — one of them (two changed one right after another are both kept). */
export function setClients(patch: Partial<WaAuto['self']['clients']>): Promise<void> {
  return changeWaAuto((kept) => ({ ...kept, self: { ...kept.self, clients: { ...waAutoOf(kept).self.clients, ...patch } } }));
}

/** A company's own group (none — taken off). */
export async function setCustomerGroup(customerId: string, to: WaTarget | undefined): Promise<void> {
  await db.customers.update(customerId, { waGroup: to });
  // (a report on its way to the group picked before — v1.122)
  void reviewWaiting().catch(() => undefined);
}

/* ---------- What a job says ---------- */

const nameOf = (c?: Pick<Customer, 'name' | 'type' | 'companyName'>) => ((c?.type === 'company' && c.companyName) || c?.name || '').trim();

/**
 * Its number is sure, before the words that will go by themselves are made (v1.122): a job made with no connection has a guessed one — the
 * server may give it another, that one being another car's. Not sure yet — said a little later (services/waSelf.ts keeps it).
 */
async function sureNumber(s: WaAuto, orderId: string | undefined, ...ops: SelfOp[]) {
  if (!orderId || !ops.some((op) => goesSelf(s, op)) || (!jobUnsure(orderId) && !syncState().busy)) return;
  if (!(await recordsFresh()) || jobUnsure(orderId)) throw new SyncError(0, 'the job’s number is not sure yet');
}

async function jobFace(orderId: string) {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  const [vehicle, customer, items] = await Promise.all([db.vehicles.get(order.vehicleId), db.customers.get(order.customerId), db.items.where('orderId').equals(orderId).toArray()]);
  const car: CarFace = { make: vehicle?.make, model: vehicle?.model, year: vehicle?.year, plate: vehicle?.plate };
  return { order, vehicle, customer, items, car };
}

/** A job in the list of what waits: «#1045 · Toyota Hiace». */
const faceOf = (number: number, car: CarFace) => [`#${number}`, [car.make, car.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');

const lineFaces = (items: OrderItem[], lang: 'en' | 'ru'): LineFace[] =>
  [...items]
    .filter((i) => i.kind !== 'discount')
    .sort((a, b) => (a.position ?? 1e9) - (b.position ?? 1e9) || a.createdAt.localeCompare(b.createdAt))
    .map((i) => ({ title: itemTitle(i, lang), qty: i.kind === 'part' ? i.qty : undefined }));

/** The car's photos, its main one first: those the car has of its own sides. */
async function carPhotos(vehicleId: string, n: number, order: Order): Promise<string[]> {
  if (n <= 0) return [];
  const cover = await coverOf(vehicleId, order);
  const all = (await db.media.where('ownerId').equals(vehicleId).toArray()).filter((m: Media) => m.ownerType === 'vehicle' && COVER_SLOTS.includes(m.slot ?? ''));
  const ids = [cover, ...all.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((m) => m.id)].filter((x): x is string => !!x);
  return [...new Set(ids)].slice(0, n);
}

/** The words, with the photos: on the first photo when they fit a caption, else before them. */
function withPhotos(text: string, photos: string[], short?: string): OutPart[] {
  if (!photos.length) return [{ text }];
  if (text.length <= 900) return [{ media: photos[0], caption: text, fallback: text }, ...photos.slice(1).map((media) => ({ media }))];
  // too long for a caption: the words first, the photo under them still says what it is (`short` — the car and its job's number)
  return [{ text }, ...photos.map((media, i) => (i === 0 && short ? { media, caption: short } : { media }))];
}

async function remember(orderId: string, entry: NonNullable<Order['waSent']>[number]) {
  const order = await db.orders.get(orderId);
  // (heard of twice — by the stream, and asked about after the app was closed in the middle: one message)
  if (!order || order.waSent?.some((x) => !!x.key && x.key === entry.key)) return;
  await db.orders.update(orderId, { waSent: [...(order.waSent ?? []), entry].slice(-40) });
}

const changed = (a: WaAsk, now?: WaAsk) => !!now && (now.way !== a.way || now.item.parts !== a.item.parts);

/** «Отправить» tapped on what was prepared (v0.85, WaConfirm): handed to the server, off the list, kept on its jobs. */
export async function sendAsked(asks: WaAsk[]): Promise<{ key: string; state: string }[]> {
  if (!asks.length) return [];
  const known = new Set(waAsks().map((a) => a.id));
  // An order to a shop (v1.111, №128) is looked at again: the customer or the owner may have taken his yes back since it was prepared, the
  // parts been ordered another way — here or on another device. It does not stand — nothing goes, it leaves the list, its parts are named.
  for (const a of asks) {
    if (!a.item.buy) continue;
    try {
      await buyStands(a.item.buy);
    } catch (e) {
      if (e instanceof AppError) forgetAsks([a.id]);
      throw e;
    }
  }
  // A file kept without its bytes — made again; one that cannot be — the message waits (Е14).
  const made = (list: WaAsk[]) => Promise.all(list.map(async (a) => ({ ...a.item, parts: await remakeParts(partsOfWay(a.item.parts, a.way)) })));
  let items = await made(asks);
  // v1.170: a file took its time — a card taken off meanwhile does not go, one changed meanwhile goes as it is now.
  const was = asks;
  const now = new Map(waAsks().map((a) => [a.id, a]));
  asks = known.size ? was.filter((a) => !known.has(a.id) || now.has(a.id)) : was;
  if (!asks.length) return [];
  if (asks.length < was.length || asks.some((a) => changed(a, now.get(a.id)))) {
    asks = asks.map((a) => (changed(a, now.get(a.id)) ? { ...a, way: now.get(a.id)!.way, item: { ...a.item, parts: now.get(a.id)!.item.parts } } : a));
    items = await made(asks);
  }
  if (items.some((it) => !it.parts.length)) throw new AppError('wa.err.noWords');
  if (items.some((it) => it.parts.some((p) => p.lost))) throw new AppError('wa.err.fileLost');
  const states = await queueWa(items, { confirmed: true });
  forgetAsks(asks.map((a) => a.id));
  // What they mean is written when the server says they went (v1.18.7, stress audit Е2): handed over is not gone. A supplier's
  // request — at hand-over, as before (`askedOnJob` reads a failed one as not asked).
  await keepSentAsks(items);
  await holdMarks(items, states);
  return states;
}

/**
 * «Повторить» on a message that did not go: the server is asked again. An order to a shop — only while it still stands (v1.111, as in
 * `sendAsked`); not any more — it is over, its parts named. An order or a question to the owner the server knows no more (taken off its
 * queue on another device) — handed over anew.
 */
export async function retrySend(key: string): Promise<void> {
  const m = heldMarks().find((x) => x.item.key === key);
  if (m?.item.buy) {
    try {
      await buyStands(m.item.buy);
    } catch (e) {
      if (e instanceof AppError) {
        forgetMark(key);
        void takeBackWa([key]);
      }
      throw e;
    }
  }
  // By itself it could not go, and waits in the review: that one goes — as it is now, its meaning with it (v1.122: sent past it, its card
  // stayed, and a sum put right on it later was taken for told).
  const ask = waAsks().find((a) => a.item.key === key);
  if (ask) return void (await sendAsked([ask]));
  try {
    await retryOutbox(key);
  } catch (e) {
    if (!m || !(m.item.buy || m.item.ownerBuy || m.item.still) || !(e instanceof SyncError && e.status === 404)) throw e;
    const item: OutItem = { ...m.item, parts: m.item.parts ?? [] };
    await holdMarks([item], await queueWa([item], { confirmed: true }));
  }
}

/**
 * «Отправить позже» in «Проверить и отправить» (v1.101.1, замечание №101: «возможность установки времени отправки»): seen and
 * sent as by «Отправить», each not before `at` — the garage's server keeps them until then (`after`, as a supplier's request
 * sent later, v0.91.7). A server that does not keep a message for its time is not given one (it would go now).
 */
export async function sendAskedAt(asks: WaAsk[], at: number): Promise<{ key: string; state: string }[]> {
  if (!waStore().status?.later) throw new AppError('later.oldServer');
  return sendAsked(asks.map((a) => ({ ...a, item: { ...a.item, after: at } })));
}

/**
 * «Отменить» after «Отправить позже» (v1.101.1): taken off the queue before their time and back in «Проверить и отправить» as they
 * were (without the time); what they mean is no longer waited for. One the server is sending this moment cannot be taken back —
 * `wa.confirm.notBack`.
 */
export async function unsendAsked(asks: WaAsk[]): Promise<void> {
  const left = new Set(await takeBackWa(asks.map((a) => a.item.key)));
  const back = asks.filter((a) => !left.has(a.item.key));
  for (const a of back) forgetMark(a.item.key);
  askToSend(back.map((a) => a.item));
  if (left.size) throw new AppError('wa.confirm.notBack');
}

/** What a message gone means, written (the marks waiting in waSentMarks.ts call it). */
export async function writeSentMarks(items: OutItem[]): Promise<void> {
  await rememberSent(items);
  await keepSentBuys(items);
  await keepSentOwnerAsks(items);
  await keepSentOwnerChecks(items);
  await keepSentStills(items);
  await keepSentToday(items);
  await keepSentDays(items);
}
setMarkWriter(writeSentMarks);

/** What really went (v0.85: tapped «Отправить» after seeing it): kept on its job — not what was only prepared. */
export async function rememberSent(items: OutItem[]): Promise<void> {
  // (v1.122: heard hours later — the phone was closed — the record is read again first: put right on the PC meanwhile, it is not undone)
  if (items.some((it) => it.boss || it.told || it.note || it.day || (it.self && it.today)) && !(await recordsFresh())) throw new SyncError(0, 'not in step with the garage yet');
  for (const it of items) {
    if (it.note) await remember(it.note.orderId, { kind: it.note.kind, at: nowIso(), key: it.key, trigger: it.note.trigger });
    // The agreed lines the work group heard of (v1.18.7, Е10: written when prepared — a report dropped in the review left them «told»).
    if (it.note?.items?.length) {
      const o = await db.orders.get(it.note.orderId);
      if (o) await db.orders.update(it.note.orderId, { waSentItems: [...new Set([...(o.waSentItems ?? []), ...it.note.items])] });
    }
    // An expense to the boss — gone (v1.18.7, Е10: `toBoss` was written before it went); v1.110: with what he was told.
    if (it.boss) {
      // (v1.110: on every part of one paid in parts — a part deleted since does not take the mark with it)
      const { expenseId, ...told } = it.boss;
      const e = (await db.expenses.get(expenseId)) ?? (await db.expenses.filter((x) => !!x.splitId && x.splitId === it.key.split(':')[2]).first());
      const at = nowIso();
      // (v1.122: two devices' marks of one expense — the later message is his last word)
      for (const p of e ? await partsOf(e) : []) if (!told.v || (p.toBoss?.v ?? 0) <= told.v) await db.expenses.update(p.id, { toBoss: { at, ...told } });
    }
    if (it.told) {
      const { table, id, ...told } = it.told;
      const had = (await db.table(table).get(id)) as { toBoss?: ToldBoss } | undefined;
      if (had && (!told.v || (had.toBoss?.v ?? 0) <= told.v)) await db.table(table).update(id, { toBoss: { at: nowIso(), ...told } });
    }
  }
}

/**
 * A car in the garage now (v0.85, the owner: «не отправлять в рабочую группу как check in и т. д., если я создаю заказ
 * задним числом — только когда в реальном времени автомобиль заходит в гараж и я принимаю»): not typed in after the fact
 * (`backdated`), not brought from the old system. The work group, the wash and the company's group by themselves — only
 * for such a job. Not a job's copy either (v1.17): the same visit, told of with the original.
 */
const liveJob = (o: Order | undefined): o is Order => !!o && !o.backdated && !o.imported && !o.copyOf && o.stage !== 'closed' && o.stage !== 'cancelled';

/* ---------- The work group ---------- */

/**
 * What the mechanics may do (v1.110, the calm-decisions audit, E5: «To do» by hand listed what the customer had not agreed to):
 * what he agreed to; of one who is not asked (a company, v1.52) — every line with its price.
 */
const toDo = (items: OrderItem[], customer: Customer | undefined): OrderItem[] =>
  liveLines(items).filter((i) => i.approvalState === 'approved' || (consentOf(customer) === 'none' && i.approvalState === 'draft' && !unpriced(i)));

/**
 * The job to the work group: its car's photo and what is to be done — `lines` (those just agreed), else all there is to do.
 * By hand — each tap a message; by itself — once (its key). What went is not told again as new (`waSentItems`).
 */
export async function sendWorkReport(orderId: string, trigger: WorkTrigger = 'manual', lines?: OrderItem[], made?: number): Promise<boolean> {
  const s = await waAutoSettings();
  const to = s.work.to;
  if (!to) throw new AppError('wa.err.noGroup');
  const { order, items, car, vehicle, customer } = await jobFace(orderId);
  const live = lines ?? toDo(items, customer);
  const staff = await db.employees.toArray();
  const mechanics = [...new Set([...mechanicsOf(order), ...live.map((i) => i.employeeId).filter((x): x is string => !!x)])].map((id) => staff.find((e) => e.id === id)?.name).filter((x): x is string => !!x);
  const text = workText({ car, number: order.number, complaint: order.complaint, lines: lineFaces(live, s.work.lang), mechanics, trigger }, s.work.lang, s.work);
  const photo = vehicle ? await coverOf(vehicle.id, order) : undefined;
  const key = trigger === 'manual' ? `work:hand:${orderId}:${uid().slice(0, 8)}` : `work:${trigger}:${orderId}${lines ? `:${hashOf(lines.map((i) => i.id))}` : ''}`;
  if (toldWas(order, key)) return false;
  const item: OutItem = { key, chat: to.chat, parts: withPhotos(text, photo ? [photo] : []), title: `#${order.number} · ${to.name}`, note: { orderId, kind: 'work', trigger, ...(live.length && (lines || trigger === 'manual') ? { items: live.filter((i) => i.kind !== 'discount').map((i) => i.id) } : {}) } };
  if (trigger === 'manual') await queueWa([item]);
  else if ((await say(trigger === 'added' ? 'work.agreed' : `work.${trigger}`, item, { face: faceOf(order.number, car), made, still: () => stillSo(orderId, lines?.map((i) => i.id)) })).state === 'sent') return false;
  return true;
}

/** Went under this key already (the job deleted and put back, its photo changed): the server sends a key once — a card of it would send nothing. */
const toldWas = (o: Order, key: string) => !!o.waSent?.some((x) => x.key === key);
/** The job is there, not typed in after the fact since; these lines of it still agreed to. */
async function stillSo(orderId: string, agreedIds: string[] = []): Promise<boolean> {
  const o = await db.orders.get(orderId);
  return !!o && !o.backdated && (await db.items.bulkGet(agreedIds)).every((i) => i?.approvalState === 'approved');
}

/* ---------- A company's group ---------- */

/**
 * The job's paper for its customer's group, sent by hand (v1.91, the owner's note №78: «добавить для авто компании, в группу клиента
 * смету, сейчас только текст и фото, файл сметы тоже чтобы можно было сразу»): its invoice in force, else its quote while a line
 * has a price — made again when it goes (`remake`). None — nothing.
 */
async function jobPaper(orderId: string, items: OrderItem[]): Promise<OutPart[]> {
  const inv = activeInvoice(await db.invoices.where('orderId').equals(orderId).toArray());
  if (inv) return pdfPart(() => invoicePdf(inv.id), { kind: 'invoice', id: inv.id });
  if (!liveLines(items).some((i) => i.kind !== 'discount' && (i.unitPriceFils > 0 || (i.unitGrossFils ?? 0) > 0))) return [];
  return pdfPart(() => quotationPdf(orderId), { kind: 'quote', id: orderId });
}

/**
 * The visit to the company's own group: the car's photos, the day, its driver, its mileage, the work — the words never with prices.
 * By hand — the job's quote or invoice beside them (v1.91, note №78: `jobPaper`), seen in «Проверить и отправить» before it goes.
 */
export async function sendClientReport(orderId: string, auto = false, made?: number): Promise<boolean> {
  const s = await waAutoSettings();
  const { order, customer, items, car, vehicle } = await jobFace(orderId);
  const to = customer?.waGroup;
  if (!to) throw new AppError('wa.err.noGroup');
  // What was done or agreed; nothing agreed yet — what is on the job.
  const agreed = items.filter((i) => i.approvalState === 'approved' && i.kind !== 'discount');
  const lines = agreed.length ? agreed : liveLines(items);
  const text = clientText({ car, day: dubaiDate(order.arrivedAt ?? order.createdAt), number: order.number, driver: order.driver?.name, mileageKm: order.mileageKm, complaint: order.complaint, lines: lineFaces(lines, s.client.lang) }, s.client.lang, s.client);
  const photos = vehicle ? await carPhotos(vehicle.id, s.client.photos, order) : [];
  const paper = auto ? [] : await jobPaper(orderId, items);
  // v1.107 (the owner: «текст был подписью PDF сметы или инвойса»): the words on the paper, the car's photos after it.
  const parts = paper.length ? withWords(text, [...paper, ...photos.map((media): OutPart => ({ media }))]) : withPhotos(text, photos, text.split('\n').slice(0, 2).join('\n'));
  const key = auto ? `client:done:${orderId}` : `client:hand:${orderId}:${uid().slice(0, 8)}`;
  if (toldWas(order, key)) return false;
  const item: OutItem = { key, chat: to.chat, parts, title: `#${order.number} · ${to.name}`, note: { orderId, kind: 'client', trigger: auto ? 'done' : 'manual' } };
  if (!auto) await queueWa([item]);
  else if ((await say('client.done', item, { face: `${faceOf(order.number, car)} · ${to.name}`, made, still: () => stillSo(orderId) })).state === 'sent') return false;
  return true;
}

/* ---------- The wash ---------- */

/** Is there a wash among the job's lines. */
const hasWash = async (orderId: string, s: WaAuto) => (await db.items.where('orderId').equals(orderId).toArray()).some((i) => i.unconfirmed !== 'group' && isWash(`${i.titleEn ?? ''} ${i.titleRu ?? ''}`, s.wash.words));

export async function sendWash(orderId: string, made?: number): Promise<boolean> {
  const s = await waAutoSettings();
  const to = s.wash.to;
  // (its line taken off meanwhile — here or on another device: v1.122)
  if (!to || !(await hasWash(orderId, s))) return false;
  const { car, vehicle, order } = await jobFace(orderId);
  // The wash is for a car here now (v0.85).
  if (!liveJob(order) || toldWas(order, `wash:${orderId}`)) return false;
  const text = washText({ car }, 'en', s.wash);
  const photo = vehicle ? await coverOf(vehicle.id, order) : undefined;
  const key = `wash:${orderId}`;
  const r = await say('wash.on', { key, chat: to.chat, parts: photo ? [{ media: photo, caption: text, fallback: `${text}\n${[car.make, car.model].filter(Boolean).join(' ')}` }] : [{ text: [text, [car.make, car.model].filter(Boolean).join(' ')].filter(Boolean).join('\n') }], title: `#${order.number} · ${to.name}`, note: { orderId, kind: 'wash' } }, { face: faceOf(order.number, car), made, still: async () => (await stillSo(orderId)) && hasWash(orderId, s) });
  return r.state !== 'sent';
}

/* ---------- The boss ---------- */

/** To the boss's chat; its operation says whether it waits for a look (`say`). */
const bossItem = (s: WaAuto, key: string, event: BossEvent, files: OutPart[] = [], mark: Pick<OutItem, 'boss' | 'told'> = {}): OutItem => ({ key, chat: s.boss.to!.chat, parts: withWords(bossText(event, s.boss.lang), files), title: s.boss.to!.name, ...mark });

async function pdfPart(make: () => Promise<{ blob: Blob; filename: string }>, remake?: OutPart['remake']): Promise<OutPart[]> {
  try {
    const f = await make();
    return [{ data: await blobBase64(f.blob), name: f.filename, mime: 'application/pdf', doc: true, remake }];
  } catch {
    // the words go without it
    return [];
  }
}

/** Was this operation ever set to go by itself: another device may have handed some of it over. */
const everSelf = (s: WaAuto, ...ops: SelfOp[]) => ops.some((op) => !!s.self.ops[op]);

/* Taken off with what it told of (v1.122) — «Отменить» brings both back. */
interface Aside {
  at: number;
  asks: WaAsk[];
  /** On their way to go by themselves, stopped. */
  keys: string[];
  /** …and one put off by hand («Позже»): to whom and when. */
  later?: Pick<OutItem, 'key' | 'chat' | 'title'> & { after: number };
}
const aside = new Map<string, Aside>();
function putAside(id: string, asks: WaAsk[], keys: string[], later?: Aside['later']) {
  for (const [k, a] of aside) if (Date.now() - a.at > 10 * 60_000) aside.delete(k);
  const had = aside.get(id);
  if (asks.length || keys.length) aside.set(id, { at: Date.now(), asks: [...(had?.asks ?? []), ...asks], keys: [...(had?.keys ?? []), ...keys], later: later ?? had?.later });
}
function takeAside(id: string): Aside | undefined {
  const a = aside.get(id);
  aside.delete(id);
  return a && Date.now() - a.at < 10 * 60_000 ? a : undefined;
}

const under = (base: string) => (key: string) => key === base || key.startsWith(`${base}:`);
/** What waits under this key and tells of a paper that is no more: off the review, off the server's queue — whoever handed it over. */
async function dropAll(base: string, op: SelfOp) {
  const mine = under(base);
  const asks = waAsks().filter((a) => mine(a.item.key));
  forgetAsks(asks.map((a) => a.id));
  putAside(base, asks, []);
  const off = async (key: string, how: (key: string) => Promise<string>) => (await how(key)) === 'back' && putAside(base, [], [key]);
  for (const m of goingSelf(mine)) await off(m.item.key, stopSelf);
  for (const u of await clearUnsure(mine)) if (!u.went) putAside(base, [], [u.key]);
  if (everSelf(await waAutoSettings(), op)) for (const f of await waitingThere(mine)) await off(f.key, pullBackWa);
}

/**
 * An invoice, as it is now. Changed in place (v1.107) — said as a change, its total before and now, a message of its own; v1.122: while
 * what he was to be told still waits — that message, with what is so now: he is not told of a change to what he never saw.
 */
async function bossInvoice(id: string, made?: number) {
  const base = `boss:invoice:${id}`;
  const mine = under(base);
  const inv = await db.invoices.get(id);
  // (cancelled by a credit note — not in force: he is not told of it)
  if (!inv || inv.type === 'credit_note' || inv.status !== 'issued') return dropAll(base, 'boss.invoice');
  const s = await waAutoSettings();
  if (modeOf(s, 'boss.invoice') === 'off' || !s.boss.to) return;
  await sureNumber(s, inv.orderId, 'boss.invoice');
  const { order, customer, car } = await jobFace(inv.orderId);
  const no = (key: string) => (key === base ? 0 : Number(key.slice(base.length + 1)) || 0);
  const edits = inv.edits?.length ?? 0;
  let k = edits;
  let keep: number | undefined;
  for (const a of waAsks().filter((x) => mine(x.item.key))) k = Math.min(k, no(a.item.key));
  const back = (key: string, after?: number) => {
    // (nothing new in it, only its paper — stamped paid: it goes when it was to go)
    if (no(key) === edits) keep = after;
    k = Math.min(k, no(key));
  };
  for (const m of goingSelf(mine)) if ((await stopSelf(m.item.key)) !== 'sent') back(m.item.key, m.item.after);
  for (const u of await clearUnsure(mine)) if (!u.went) back(u.key, u.item.after);
  // (made on another device, changed here before it went)
  if (k && goesSelf(s, 'boss.invoice')) for (const f of await waitingThere(mine)) if ((await pullBackWa(f.key)) === 'back') back(f.key);
  const files = s.boss.pdf ? await pdfPart(() => invoicePdf(inv.id), { kind: 'invoice', id: inv.id }) : [];
  const was = k ? inv.edits?.[k - 1]?.was.totalFils : undefined;
  forgetAsks(waAsks().filter((x) => mine(x.item.key) && no(x.item.key) !== k).map((x) => x.id));
  await say(
    'boss.invoice',
    bossItem(s, k ? `${base}:${k}` : base, { kind: 'invoice', number: inv.number, car, customer: nameOf(customer), total: inv.totalFils, jobNumber: order.number, ...(was !== undefined ? { was } : {}) }, files),
    { face: `${inv.number} · ${formatAed(inv.totalFils)}`, fils: inv.totalFils, day: dubaiDate(inv.issuedAt), made, look: !!(order.backdated || order.imported || order.copyOf), job: order.id, keep },
  );
}

/** A quote the customer was sent (answered since — he is told of it all the same); withdrawn before it went to the boss — nothing. */
async function bossEstimate(id: string, made?: number) {
  const base = `boss:estimate:${id}`;
  const v = await db.versions.get(id);
  if (!v || v.status === 'withdrawn') return dropAll(base, 'boss.estimate');
  const s = await waAutoSettings();
  if (modeOf(s, 'boss.estimate') === 'off' || !s.boss.to) return;
  await sureNumber(s, v.orderId, 'boss.estimate');
  const { order, customer, car } = await jobFace(v.orderId);
  // What the customer got (v1.51): the whole job and its total.
  const q = shownQuote(v);
  const lines = q.items.filter((i) => i.kind !== 'discount').map((i) => ({ title: i.title, gross: i.gross }));
  const files = s.boss.pdf ? await pdfPart(() => versionPdf(v.id), { kind: 'version', id: v.id }) : [];
  await say('boss.estimate', bossItem(s, base, { kind: 'estimate', number: order.number, car, customer: nameOf(customer), lines, total: q.fixedGross, version: isFirstQuote(v) ? 1 : v.number }, files), {
    face: `${faceOf(order.number, car)} · ${formatAed(q.fixedGross)}`,
    fils: q.fixedGross,
    made: Math.min(made ?? Date.now(), Date.parse(v.sentAt) || Infinity),
    look: !!(order.backdated || order.imported || order.copyOf),
    job: order.id,
  });
}

/** The parts of an expense as they stand (one paid one way — itself). */
const partsOf = async (e: Expense): Promise<Expense[]> => (e.splitId ? await db.expenses.filter((x) => x.splitId === e.splitId).toArray() : [e]).filter((x) => !x.voidedAt).sort((a, b) => Number(b.id === b.splitId) - Number(a.id === a.splitId) || a.id.localeCompare(b.id));

/** What the boss is told of an expense, as a mark to compare (v1.110): the sums and ways, whose it is, its day, its seller, who paid for him (v1.111). */
const expenseSaid = (parts: Expense[]): string =>
  hashOf(parts.map((p) => [p.id, p.method, p.amountFils, p.lenderId ?? '', p.date, p.supplierId ?? p.vendor ?? '', p.orderId ?? '', ...(p.owedSupplierId || p.owedName ? [p.owedSupplierId ?? p.owedName] : [])].join(':')));

/** On its way to him, not gone yet: by itself, or put off by hand («Позже»). */
const waitingOf = (parts: Pick<Expense, 'id'>[]) => {
  const ids = new Set(parts.map((p) => p.id));
  return heldMarks().filter((m) => !m.failed && (m.item.after ?? 0) > Date.now() && m.item.boss && ids.has(m.item.boss.expenseId));
};

/** The boss told of it before (any of its parts), the last time: gone, or handed over and not said «sent» yet. */
function toldOf(parts: Expense[]): Expense['toBoss'] {
  const ids = new Set(parts.map((p) => p.id));
  const held = heldMarks().filter((m) => !m.failed && !((m.item.after ?? 0) > Date.now()) && m.item.boss && ids.has(m.item.boss.expenseId)).map((m) => ({ ...m.item.boss!, at: new Date(m.at).toISOString() }));
  return lastTold([...parts.map((p) => p.toBoss), ...held]);
}
const lastTold = (list: (ToldBoss | undefined)[]): ToldBoss | undefined => list.filter((x): x is ToldBoss => !!x).sort((a, b) => b.at.localeCompare(a.at))[0];

/** When the boss was told of it — whichever of its parts was sent. */
export async function expenseToldAt(expenseId: string): Promise<string | undefined> {
  const e = await db.expenses.get(expenseId);
  return e && toldOf(await partsOf(e))?.at;
}

/** When it goes to him, if it waits for its time (v1.122): the expense's button says it. `old` — with what is no longer so («Позже», put right since). */
export async function expenseGoes(expenseId: string): Promise<{ at: number; old: boolean } | undefined> {
  const e = await db.expenses.get(expenseId);
  if (!e) return undefined;
  const parts = await partsOf(e);
  const m = waitingOf(parts)[0];
  return m && { at: m.item.after!, old: m.item.boss!.said !== expenseSaid(parts) };
}

/** Whether the boss knows this expense as it is now (v1.110, the calm-decisions audit, Н3) — its button says so. */
export async function expenseTold(expenseId: string): Promise<'no' | 'told' | 'changed'> {
  const e = await db.expenses.get(expenseId);
  if (!e) return 'no';
  const parts = await partsOf(e);
  const told = toldOf(parts);
  if (!told) return 'no';
  // (told before v1.110: only the job is known)
  return (told.said ? told.said === expenseSaid(parts) : told.orderId === e.orderId) ? 'told' : 'changed';
}

/**
 * Who paid it with his own money, and what he is still to be given back (v1.110, C1) — not one a debt is paid to. A person, or another
 * supplier who paid for the shop (v1.111, №127): the shop stays the seller, he is named apart from it.
 */
async function owedOf(parts: Expense[]): Promise<{ name: string; fils: number } | undefined> {
  const credit = parts.filter((p) => p.method === 'credit');
  const names = await owedNames(credit);
  const theirs = credit.filter((p) => names.has(p.id));
  if (!theirs.length) return undefined;
  const paid = await db.creditPayments.where('expenseId').anyOf(theirs.map((p) => p.id)).toArray();
  const fils = theirs.reduce((n, p) => n + creditLeft(p, paid.filter((x) => x.expenseId === p.id)), 0);
  return fils > 0 ? { name: names.get(theirs[0].id)!, fils } : undefined;
}

/** An expense's words: `full` (sent by a tap, or off the camera) — its customer and the paper's positions too. */
async function expenseEvent(parts: Expense[], s: WaAuto, x: MoneySince & { full?: boolean } = {}): Promise<BossEvent> {
  const e = parts[0];
  const cat = await db.expenseCategories.get(e.categoryId);
  const order = e.orderId ? await db.orders.get(e.orderId) : undefined;
  const vehicle = order ? await db.vehicles.get(order.vehicleId) : e.vehicleId ? await db.vehicles.get(e.vehicleId) : undefined;
  const { full, ...since } = x;
  // v1.127: paid from the shop's voucher — not «On credit»: nothing is owed for it.
  const took = parts.some((p) => p.method === 'credit') ? (await db.creditPayments.where('expenseId').anyOf(parts.map((p) => p.id)).toArray()).filter((c) => c.voucherId && !c.voidedAt) : [];
  const ways = parts.flatMap((p) => {
    const fils = took.filter((c) => c.expenseId === p.id).reduce((n, c) => n + c.amountFils, 0);
    return [...(fils ? [{ method: 'voucher', amount: fils }] : []), ...(p.amountFils > fils ? [{ method: p.method as string, amount: p.amountFils - fils, ...(p.wayAsk ? { ask: true as const } : {}) }] : [])];
  });
  return {
    kind: 'expense',
    amount: parts.reduce((n, p) => n + p.amountFils, 0),
    method: ways.length === 1 ? ways[0].method : e.method,
    ...(parts.length === 1 && e.wayAsk ? { wayAsk: true as const } : {}),
    category: cat ? expenseCatName(cat, s.boss.lang) : '',
    vendor: await sellerName(e),
    note: e.note,
    car: vehicle ? { make: vehicle.make, model: vehicle.model, year: vehicle.year, plate: vehicle.plate } : undefined,
    jobNumber: order?.number,
    parts: ways.length > 1 ? ways : undefined,
    owed: x.gone ? undefined : await owedOf(parts),
    ...(full ? { customer: (order && nameOf(await db.customers.get(order.customerId))) || undefined, lines: e.lines?.map((l) => ({ name: l.name, qty: l.qty })) } : {}),
    day: notToday(e.date),
    ...since,
  };
}
const notToday = (day: string) => (day && day !== dubaiDate() ? day : undefined);

/* ---------- Money written down, put right, taken off ---------- */

type MoneyKind = 'expense' | 'payment' | 'income';
const MONEY: Record<string, MoneyKind> = { expenses: 'expense', payments: 'payment', incomes: 'income' };
type MoneyRec = Expense | Payment | Income;
/** What was heard of it (kept as JSON until it is said). */
interface MoneyHint {
  created?: boolean;
  /** A receipt off the camera put on its job by hand. */
  job?: boolean;
  /** A picture added to it. */
  files?: boolean;
  /** Its records taken off, as they were. */
  gone?: MoneyRec[];
  /** Taken off with its job: he is not told of each. */
  withJob?: boolean;
  /** Taken off the queue to be looked at again (another device's, the settings changed): it is his news still. */
  again?: boolean;
  /** Put right just now, in what he is told (another device's message may have gone with what was before). */
  moved?: boolean;
  /** v1.139: the way the paper did not say — picked now («Cash?» → «Cash»). */
  way?: boolean;
}
interface MoneyFace {
  said: string;
  fils: number;
  day: string;
  born: string;
  face: string;
  told?: ToldBoss;
  /** Off the camera and on no job. */
  loose?: boolean;
  mark: Pick<OutItem, 'boss' | 'told'>;
  event: (x: MoneySince) => Promise<BossEvent>;
  /** `hand` — sent by a tap: its papers whatever the setting. */
  files: (hand?: boolean) => Promise<OutPart[]>;
  /** The job it is said of. */
  job?: string;
}

/** Not the boss's news by itself: a refund, a job's part of a debt payment (told as one). */
const isNews = (kind: MoneyKind, r: MoneyRec): boolean => (kind === 'payment' ? !(r as Payment).incomeId && (r as Payment).kind !== 'refund' : !(r as Expense | Income).voidedAt);
const rootOf = (r: MoneyRec) => (r as Expense).splitId ?? r.id;
/** What he is told, as a mark to compare: of one record. */
const saidOf = (kind: MoneyKind, r: MoneyRec): string => {
  if (kind === 'expense') return expenseSaid([r as Expense]);
  if (kind === 'payment') return hashOf([`m:${(r as Payment).method}`, `s:${r.amountFils}`, `d:${dubaiDate((r as Payment).receivedAt)}`]);
  const x = r as Income;
  return hashOf([`m:${x.method}`, `s:${x.amountFils}`, `d:${x.date}`, `c:${x.category}`, `w:${x.customerId ?? ''}`]);
};

async function liveMoney(kind: MoneyKind, root: string): Promise<MoneyRec[]> {
  if (kind === 'expense') {
    const e = await db.expenses.get(root);
    if (e && !e.splitId) return e.voidedAt ? [] : [e];
    return partsOf(e ?? ({ id: root, splitId: root } as Expense));
  }
  const r = (await (kind === 'payment' ? db.payments : db.incomes).get(root)) as Payment | Income | undefined;
  return r && isNews(kind, r) ? [r] : [];
}

async function moneyFace(kind: MoneyKind, recs: MoneyRec[], s: WaAuto): Promise<MoneyFace | undefined> {
  const r = recs[0];
  if (!r) return undefined;
  if (kind === 'expense') {
    const parts = recs as Expense[];
    const e = parts[0];
    const fils = parts.reduce((n, p) => n + p.amountFils, 0);
    const said = expenseSaid(parts);
    const photo = parts.map((x) => x.receiptMediaId).find(Boolean);
    return {
      job: e.orderId,
      said,
      fils,
      day: e.date,
      born: e.createdAt,
      told: lastTold(parts.map((p) => p.toBoss)),
      loose: !!e.scanned && !e.orderId,
      face: [formatAed(fils), await sellerName(e)].filter(Boolean).join(' · '),
      mark: { boss: { expenseId: e.id, orderId: e.orderId, fils, said } },
      event: (x) => expenseEvent(parts, s, { full: !!e.scanned, ...x }),
      files: (hand) => (hand || (photo && s.boss.photo) ? expenseFiles(e.id, photo) : Promise.resolve([])),
    };
  }
  const said = saidOf(kind, r);
  const mark: MoneyFace['mark'] = { told: { table: kind === 'payment' ? 'payments' : 'incomes', id: r.id, fils: r.amountFils, said } };
  const base = { said, fils: r.amountFils, told: (r as Payment).toBoss, mark, files: () => Promise.resolve([]) };
  if (kind === 'payment') {
    const p = r as Payment;
    const b = await loadOrderBundle(p.orderId);
    if (!b) return undefined;
    const car: CarFace = { make: b.vehicle.make, model: b.vehicle.model, year: b.vehicle.year, plate: b.vehicle.plate };
    const day = dubaiDate(p.receivedAt);
    return {
      ...base,
      job: p.orderId,
      day,
      born: p.writtenAt ?? p.typedAt ?? p.receivedAt,
      face: `${formatAed(p.amountFils)} · ${faceOf(b.order.number, car)}`,
      event: async (x) => ({ kind: 'payment', amount: p.amountFils, method: p.method, car, customer: nameOf(b.customer), jobNumber: b.order.number, due: Math.max(0, bundleAmountDue(b)), day: notToday(day), ...x }),
    };
  }
  const x = r as Income;
  const customer = nameOf(x.customerId ? await db.customers.get(x.customerId) : undefined) || undefined;
  const cat = (await db.incomeCategories.toArray()).find((c) => c.code === x.category);
  const what = [cat ? expenseCatName(cat, s.boss.lang) : '', x.note?.trim() ?? ''].filter(Boolean).join(' · ');
  return {
    ...base,
    day: x.date,
    born: x.createdAt,
    face: [formatAed(x.amountFils), customer ?? what].filter(Boolean).join(' · '),
    event: async (since) => ({ kind: 'income', amount: x.amountFils, method: x.method, what, customer, debt: x.category === 'debt', day: notToday(x.date), ...since }),
  };
}

const wordsOf = (parts: OutPart[] = []) => parts.map((p) => p.text ?? p.caption ?? '').filter(Boolean).join('\n');

/** The sum in a message's line on the server's list («⚡ 480.00 AED · Al Noor Auto»). */
const filsIn = (title: string | undefined): number | undefined => {
  const m = /([\d,]+)\.(\d\d) AED/.exec(title ?? '');
  return m ? Number(m[1].replace(/,/g, '')) * 100 + Number(m[2]) : undefined;
};

/** What other devices handed over of it: off the server's queue (one that waits); gone already — when, and what it said in a line. */
async function fromOthers(base: string): Promise<{ stopped: boolean; went?: { key: string; at: number; title?: string } }> {
  const mine = under(base);
  const all = (await outboxStatus()).items.filter((f) => mine(f.key));
  const own = new Set(heldMarks().map((m) => m.item.key));
  let stopped = false;
  const went = all.filter((f) => f.state === 'sent').map((f) => ({ key: f.key, at: f.at ?? Date.now(), title: f.title }));
  for (const f of all) {
    if (f.state !== 'queued' || own.has(f.key) || !f.title?.startsWith(SELF_SIGN.trim())) continue;
    if ((await pullBackWa(f.key)) === 'back') stopped = true;
    else went.push({ key: f.key, at: Date.now(), title: f.title });
  }
  if (!went.length) {
    const f = (await outboxStatus([base])).items.find((x) => x.key === base && x.state === 'sent');
    if (f) went.push({ key: f.key, at: f.at ?? Date.now(), title: f.title });
  }
  return { stopped, went: went.sort((a, b) => b.at - a.at)[0] };
}

/**
 * What the boss is to hear of one expense, payment or other money in (v1.122) — from what it is now, what waits to be told and what he
 * was told: nothing · it · it, put right while it waited · «changed» · «cancelled». Asked again it says nothing twice.
 */
async function settleMoney(kind: MoneyKind, root: string, h: MoneyHint, made: number): Promise<void> {
  const s = await waAutoSettings();
  const op = `boss.${kind}` as SelfOp;
  const self = goesSelf(s, op);
  const base = `boss:${kind}:${root}`;
  const mine = under(base);
  // Those whose answer was lost: gone — he was told; taken back — said again below.
  const lost = await clearUnsure(mine);
  const first = h.created && kind === 'expense' ? ((await liveMoney(kind, root))[0] as Expense | undefined) : undefined;
  // v1.107: no category yet — the AI is sorting it: the boss is told the one it gets. (By itself — handed over now, its words put right
  // when the category is known: the app may be closed in a moment.)
  if (first?.catAi === 'wait') {
    if (self) void catSettled(first.id).then(() => moneySoon(kind, root, {}, 0));
    else await catSettled(first.id);
  }
  const live = await liveMoney(kind, root);
  await sureNumber(s, live[0] && 'orderId' in live[0] ? (live[0].orderId as string | undefined) : undefined, op);
  const now = await moneyFace(kind, live, s);
  let stopped = !!h.again || lost.some((u) => !u.went);
  // Its deletion undone: what waited of it is back as it was.
  const back = h.created && now ? takeAside(base) : undefined;
  if (back) {
    putBackAsks(back.asks);
    stopped ||= back.keys.length > 0;
  }

  // Put off by hand («Позже»), its record taken off and put back: at its time again, as it is now — whatever is set for the rest.
  if (now && !self && back?.later) {
    const { after, ...to } = back.later;
    const changed = !!now.told && now.told.said !== now.said;
    const parts = withWords(bossText(await now.event({ full: true, ...(changed ? { changed: { was: now.told!.fils } } : {}) } as MoneySince), s.boss.lang), await now.files(true));
    const v = Date.now();
    const item: OutItem = { ...to, parts, ...(now.mark.boss ? { boss: { ...now.mark.boss, v } } : {}), ...(now.mark.told ? { told: { ...now.mark.told, v } } : {}) };
    if (after > v + 60_000) await holdMarks([{ ...item, after }], await queueWa([{ ...item, after }], { confirmed: true }));
    else askToSend([item]);
    return;
  }

  // In the review: what is no more leaves it, what was put right is put right there (it was sent as it had been — v1.122).
  for (const a of waAsks().filter((x) => mine(x.item.key))) {
    // (its «cancelled», and it is back: nothing was cancelled)
    if (now && a.item.key.startsWith(`${base}:x:`)) {
      forgetAsks([a.id]);
      continue;
    }
    const m = a.item.boss ?? a.item.told;
    if (!m) continue;
    if (now && m.said === now.said) {
      // v1.139: only the way was picked — in place: the words he put right himself in the review stay.
      if (!h.way) continue;
      const e = await now.event({} as MoneySince);
      const parts = a.item.parts.map((p) => ({ ...p, ...(p.text ? { text: wayPicked(p.text, e, s.boss.lang) } : {}), ...(p.caption ? { caption: wayPicked(p.caption, e, s.boss.lang) } : {}) }));
      if (waAsks().some((x) => x.id === a.id)) editAsk(a.id, { ...a.item, parts });
      continue;
    }
    if (!now || now.told?.said === now.said) {
      if (!now) putAside(base, [a], []);
      forgetAsks([a.id]);
      continue;
    }
    const e = await now.event({ ...(now.told ? { changed: { was: now.told.fils } } : {}), ...(a.auto ? {} : { full: true }) } as MoneySince);
    const parts = withWords(bossText(e, s.boss.lang), await now.files(!a.auto));
    if (waAsks().some((x) => x.id === a.id)) editAsk(a.id, { ...a.item, ...now.mark, parts });
  }

  // (`unknown` — another device's message went, and what it said is not known here)
  let told: (ToldBoss & { unknown?: boolean }) | undefined = now ? now.told : lastTold((h.gone ?? []).map((r) => r.toBoss));
  for (const u of lost) if (u.went) told = lastTold([told, { ...(u.item.boss ?? u.item.told), at: new Date(u.at).toISOString() }]);
  const going = heldMarks().filter((m) => !m.failed && mine(m.item.key));
  const waits = (after?: number) => (after ?? 0) > Date.now();
  // On its way as it is: nothing to do (its words the same too — a category, a note).
  const right = now && going.find((m) => m.item.self && waits(m.item.after) && (m.item.boss ?? m.item.told)?.said === now.said);
  if (now && right && !h.files) {
    const e = await now.event(told ? { changed: { was: told.fils } } : {});
    if (wordsOf(right.item.parts) === bossText(e, s.boss.lang)) return;
  }
  let calledOff = false;
  for (const m of going) {
    const mark = m.item.boss ?? m.item.told;
    // Put off by hand («Позже»): stopped with its expense, or when the rest of it goes by itself; else it is his word.
    const stop = waits(m.item.after) ? !!m.item.self || !now || (self && mark?.said !== now.said) : !!m.item.self && !mark;
    if (stop && (await stopSelf(m.item.key)) !== 'sent') {
      stopped = true;
      if (!now) putAside(base, [], [m.item.key], !m.item.self && m.item.after ? { key: m.item.key, chat: m.item.chat, title: m.item.title, after: m.item.after } : undefined);
    } else if (mark) told = lastTold([told, { ...mark, at: new Date(m.at).toISOString() }]);
    else calledOff = true;
  }
  // Handed over by another device, not heard of here.
  if ((self || h.again) && !going.length && !h.created) {
    const there = await fromOthers(base);
    if (there.stopped) {
      stopped = true;
      if (!now) putAside(base, [], [base]);
    }
    // (the one written on the record already, by the server's clock ahead of this device's — not another's newer word)
    const known = !!told?.said && !!there.went?.key.split(':').includes(told.said);
    if (there.went && !known && (!told || there.went.at > Date.parse(told.at) + 60_000)) {
      // (its line has the sum and the seller, not the way it was paid or the day)
      const same = now && !h.moved && there.went.title === SELF_SIGN + now.face;
      const fils = filsIn(there.went.title);
      told = { at: new Date(there.went.at).toISOString(), ...(same ? { fils: now.fils, said: now.said } : now ? { unknown: true, fils } : { fils: fils ?? h.gone?.reduce((n, x) => n + x.amountFils, 0) }) };
    }
  }
  if (!s.boss.to) return;
  // (which word of his this one follows: asked again — the same key, the server keeps it once)
  const no = (told?.v ?? (told ? Date.parse(told.at) : 0)).toString(36);

  if (!now) {
    if (!told || !self || h.withJob || !h.gone?.length) return;
    const was = await moneyFace(kind, h.gone, s);
    if (!was) return;
    const e = { ...(await was.event({ gone: true })), ...(told.fils !== undefined ? { amount: told.fils } : {}) } as BossEvent;
    await say(op, bossItem(s, `${base}:x:${no}`, e), { face: was.face, fils: told.fils ?? was.fils, day: was.day, made });
    return;
  }
  // In the review as it is now: it is his to send — not a second one by itself.
  if (waAsks().some((a) => mine(a.item.key) && (a.item.boss ?? a.item.told)?.said === now.said)) return;
  // Put back («Отменить» of the deletion) after he was told it is cancelled: he is told of it anew.
  if (self && h.created && told && !calledOff) calledOff = (await pullBackWa(`${base}:x:${no}`)) === 'sent';
  if (told && !calledOff) {
    // (told before v1.110: only the job is known)
    const knows = told.said ? told.said === now.said : !told.unknown && kind === 'expense' && told.orderId === now.mark.boss?.orderId && told.fils === undefined;
    // (its job taken off: only the job is another now — nothing of the money; a sum put right as well is said)
    const onlyJob = !!h.withJob && (kind !== 'expense' || !told.said || expenseSaid((live as Expense[]).map((p) => ({ ...p, orderId: told!.orderId }))) === told.said);
    if ((!self && !h.again) || onlyJob || knows) return;
    await say(op, bossItem(s, `${base}:${now.said}:${no}`, await now.event({ changed: { was: told.fils } }), await now.files(), now.mark), { face: now.face, fils: now.fils, day: now.day, made, job: now.job });
    return;
  }
  // He has not heard of it. Off the camera (v0.81) — only by a tap once its job is picked; by itself (v1.122) — then too, or a while later
  // without one, as set. An old one put back is not news.
  if (self) {
    if (!h.created && !h.job && !stopped && !calledOff) return;
    if (h.created && !stopped && !calledOff && Date.now() - Date.parse(now.born) > 10 * 60_000 && Date.now() - made < 60_000) return;
    if (now.loose && !ruleOf(s, op).noJob) return;
  } else if (modeOf(s, op) === 'off' || (!h.again && (!h.created || now.loose || first?.scanned))) return;
  await say(op, bossItem(s, calledOff ? `${base}:b:${no}` : base, await now.event({}), await now.files(), now.mark), { face: now.face, fils: now.fils, day: now.day, made, wait: now.loose ? SCAN_WAIT : undefined, job: now.job });
}

const moneyTimers = new Map<string, ReturnType<typeof setTimeout>>();
const moneyHints = new Map<string, MoneyHint>();
/** Settled in a moment (parts of one are taken off one by one); what goes by itself — kept to be said even if the app is closed. */
function moneySoon(kind: MoneyKind, root: string, h: MoneyHint, ms: number, keep = false) {
  const id = `money:${kind}:${root}`;
  // (with what was heard before and not said yet: no connection then)
  const had = moneyHints.get(id) ?? (todoOf(id) as MoneyHint | undefined);
  // (taken off, put back and taken off again before it was said: one record, as it was the last time; taken off by itself after its job
  // was — a news of its own)
  const all: MoneyHint = { ...had, ...h, ...(had?.gone || h.gone ? { gone: [...new Map([...(had?.gone ?? []), ...(h.gone ?? [])].map((r) => [r.id, r])).values()] } : {}), ...(h.gone && !h.withJob ? { withJob: false } : {}) };
  moneyHints.set(id, all);
  if (keep) keepTodo(id, all);
  clearTimeout(moneyTimers.get(id));
  const go = () => {
    moneyTimers.delete(id);
    moneyHints.delete(id);
    void doTodo(id, all);
  };
  if (ms) moneyTimers.set(id, setTimeout(go, ms));
  else go();
}

/** The orders taken off a moment ago: their expenses are unlinked, their payments gone — not each a news. */
const goneOrders = new Set<string>();

function moneyHeard(writes: LocalWrite[], s: WaAuto) {
  const seen = new Map<string, { kind: MoneyKind; root: string; h: MoneyHint }>();
  const add = (kind: MoneyKind, root: string, h: MoneyHint) => {
    const id = `${kind}:${root}`;
    seen.set(id, { kind, root, h: { ...seen.get(id)?.h, ...h } });
  };
  for (const w of writes) {
    const kind = MONEY[w.table];
    if (!kind) continue;
    const r = w.obj as unknown as MoneyRec;
    if (!isNews(kind, r)) continue;
    if (w.kind === 'create') {
      // v1.132: an old expense split (its first part changed in the same writes) — no news of its own: told before, a change of it; not told — still not.
      const root = rootOf(r);
      const split = root !== r.id && writes.some((x) => x.table === w.table && x.kind !== 'create' && String(x.obj.id) === root && !(x.was as unknown as Expense | undefined)?.splitId);
      add(kind, root, split ? { moved: true } : { created: true });
      continue;
    }
    const was = w.was as unknown as MoneyRec;
    const look = (x: MoneyRec) => [saidOf(kind, x), (x as Expense).note ?? '', (x as Expense).categoryId ?? '', (x as Expense).vehicleId ?? '', (x as Expense).wayAsk ? '?' : ''].join('|');
    if (look(was) === look(r)) continue;
    const e = r as Expense;
    const before = was as Expense;
    add(kind, rootOf(r), { ...(saidOf(kind, was) !== saidOf(kind, r) ? { moved: true } : {}), ...(!!before.wayAsk !== !!e.wayAsk ? { way: true } : {}), ...(kind === 'expense' && e.scanned && e.orderId && !before.orderId ? { job: true } : {}), ...(before.orderId && !e.orderId && goneOrders.has(before.orderId) ? { withJob: true } : {}) });
  }
  for (const { kind, root, h } of seen.values()) {
    const self = goesSelf(s, `boss.${kind}`);
    if (!h.created && !self && !moneyWaits(kind, root)) continue;
    if (h.created && modeOf(s, `boss.${kind}`) === 'off' && !aside.has(`boss:${kind}:${root}`)) continue;
    moneySoon(kind, root, h, h.created ? 0 : DELAY.money, self || unsureKeys(under(`boss:${kind}:${root}`)).length > 0);
  }
}
/** Something about it waits: in the review, or on the server. */
const moneyWaits = (kind: MoneyKind, root: string) => {
  const mine = under(`boss:${kind}:${root}`);
  return waAsks().some((a) => mine(a.item.key)) || heldMarks().some((m) => !m.failed && mine(m.item.key)) || unsureKeys(mine).length > 0;
};

/**
 * What goes with an expense to the boss (v1.68, the owner: «при отправке расходов владельцу… скан и инвойс работы были в одном
 * файле, но инвойс работы на последней странице»): one PDF — the paper's scans, then the invoice of the job it is on (made again
 * when it goes, if its bytes were not kept); the photo as it is only when it did not go in as a scan (no paper, «Фото» picked).
 */
async function expenseFiles(expenseId: string, photo: string | undefined): Promise<OutPart[]> {
  const file = await expenseFilePdf(expenseId).catch(() => undefined);
  const pdf: OutPart[] = file ? [{ data: await blobBase64(file.blob), name: file.filename, mime: 'application/pdf', doc: true, remake: { kind: 'expense', id: expenseId } }] : [];
  return [...pdf, ...(photo && !file?.scans.includes(photo) ? [{ media: photo }] : [])];
}

/**
 * «Отправить руководителю» in an expense's sheet (v0.81, the user's brief: «после привязки кнопка «Отправить руководителю»
 * одним нажатием отправляет данные расхода и вручную выбранного заказа прямо в настроенный чат»): the expense — its sum,
 * way, seller, the paper's positions and its photo — and the job it was put on by hand (its number, car, customer), to the
 * boss's chat (`to` — picked just now, the first time). Only with a job: a scanned receipt is not sent before. Through the
 * server's queue, as every message of the garage's. v1.110 (the calm-decisions audit, Н3: one key per expense and job — a corrected
 * sum was answered «sent» and never went): told before — a key of its own, said as a change when something in it changed.
 */
export async function sendExpenseToBoss(expenseId: string, to?: WaTarget): Promise<ByHand> {
  const x = await db.expenses.get(expenseId);
  if (!x || x.voidedAt) throw new AppError('err.notFound');
  // One at a time with what goes by itself (v1.122): a job picked and «Отправить» at once — he was told twice.
  const id = `money:expense:${rootOf(x)}`;
  clearTimeout(moneyTimers.get(id));
  moneyTimers.delete(id);
  moneyHints.delete(id);
  return inChain(id, async () => {
    const r = await expenseByHand(expenseId, to);
    dropTodo(id);
    return r;
  });
}
/** What a tap did: handed over to go now · put into the review · he had heard of it. */
export type ByHand = 'now' | 'ask' | 'told';
async function expenseByHand(expenseId: string, to?: WaTarget): Promise<ByHand> {
  const e = await db.expenses.get(expenseId);
  if (!e || e.voidedAt) throw new AppError('err.notFound');
  const parts = await partsOf(e);
  const ids = new Set(parts.map((p) => p.id));
  const said = expenseSaid(parts);
  // One waiting for its time (by itself, or «Позже») — as it is now: sent now, the same message (v1.122: a second one of the same
  // went after it).
  const waiting = waitingOf(parts);
  const same = waiting.find((m) => m.item.boss!.said === said);
  if (same) {
    await goNowWa(same.item.key);
    const { after: _after, ...item } = same.item;
    await holdMarks([{ ...item, parts: item.parts ?? [] }]);
    return 'now';
  }
  const s = await waAutoSettings();
  let told = toldOf(parts);
  // By itself from another device, not said here yet (it was closed since): waiting — this one instead of it; gone — he knows.
  if (!told && everSelf(s, 'boss.expense')) {
    const { went } = await fromOthers(`boss:expense:${rootOf(e)}`).catch(() => ({ went: undefined }));
    if (went) {
      const face = await moneyFace('expense', parts, s);
      const known = !went.title || went.title === SELF_SIGN + face!.face;
      const toBoss: ToldBoss = { at: new Date(went.at).toISOString(), orderId: e.orderId, ...(known ? { fils: face!.fils, said } : { said: '?' }) };
      for (const p of parts) await db.expenses.update(p.id, { toBoss });
      if (known) return 'told';
      told = toBoss;
    }
  }
  // (told by itself without a job, corrected since: that one may go again so)
  if (!e.orderId && !told && !waiting.length) throw new AppError('wa.boss.noJob');
  const chat = to ?? s.boss.to;
  if (!chat) throw new AppError('wa.boss.noChat');
  const changed = !!told && (told.said === '?' || (await expenseTold(e.id)) === 'changed');
  // Handed over a moment ago and nothing new in it: the same key — the server sends it once.
  const again = changed || parts.some((p) => p.toBoss);
  const total = parts.reduce((n, x) => n + x.amountFils, 0);
  const photo = parts.map((x) => x.receiptMediaId).find(Boolean);
  const event = await expenseEvent([e, ...parts.filter((p) => p.id !== e.id)], s, { full: true, ...(changed ? { changed: { was: told!.fils } } : {}) });
  const files = await expenseFiles(e.id, photo);
  // With what is no longer so: off the server's queue, now that another is ready to go instead of it — else the old sum would be his last
  // word. Not taken back (being sent this moment, no connection) — not two sums of one expense either.
  if (waiting.length && (await takeBackWa(waiting.map((m) => m.item.key))).length) throw new AppError('wa.confirm.notBack');
  for (const m of waiting) forgetMark(m.item.key);
  // One of it still in the review, not sent: this one instead of it — not two sums of one expense.
  forgetAsks(waAsks().filter((a) => a.item.boss && ids.has(a.item.boss.expenseId)).map((a) => a.id));
  // `toBoss` once it went (v1.18.7, Е10) — the review shows it first.
  await queueWa([{ key: `boss:expense:${e.splitId ?? e.id}:${e.orderId ?? 'none'}:${said}${again ? `:${uid().slice(0, 8)}` : ''}`, chat: chat.chat, parts: [{ text: bossText(event, s.boss.lang) }, ...files], title: chat.name, boss: { expenseId: e.id, orderId: e.orderId, fils: total, said, v: Date.now() } }]);
  return 'ask';
}

/* ---------- Heard as it is kept ---------- */

const hashOf = (ids: string[]) => {
  let h = 0;
  for (const ch of [...ids].sort().join(',')) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return (h >>> 0).toString(36);
};

/** How long each waits (a test makes them short). */
const DELAY = { agree: 4000, checkin: 45_000, cover: 3000, ready: 3000, wash: 3000, money: 700 };
export function setWaAutoDelays(patch: Partial<typeof DELAY>) {
  Object.assign(DELAY, patch);
}

/** What a job's agreement waits for: a moment (one agreement writes in steps), then one message. */
const agreeing = new Map<string, ReturnType<typeof setTimeout>>();
const checkins = new Map<string, ReturnType<typeof setTimeout>>();

async function agreed(orderId: string, made?: number) {
  const s = await waAutoSettings();
  if (!s.work.on || !s.work.agreed || !s.work.to) return;
  await sureNumber(s, orderId, 'work.agreed');
  // (one whose answer was lost: gone — its lines are told of; taken back — told of below, with what was agreed since)
  await clearUnsure((key) => key.startsWith(`work:agreed:${orderId}`) || key.startsWith(`work:added:${orderId}`));
  const order = await db.orders.get(orderId);
  if (!liveJob(order)) return;
  const items = (await db.items.where('orderId').equals(orderId).toArray()).filter((i) => i.approvalState === 'approved' && i.kind !== 'discount');
  // Told already — or waiting in the review to be told (v1.18.7, Е10: written once it went): only what was agreed since.
  // …or on its way there (v1.122).
  const waiting = [...waAsks(), ...heldMarks().filter((m) => !m.failed)].flatMap((a) => (a.item.note?.orderId === orderId && a.item.note.kind === 'work' ? (a.item.note.items ?? []) : []));
  const told = new Set([...(order.waSentItems ?? []), ...waiting]);
  // v1.110: work done already («Готово» agreed it by itself, then something more was asked) is not to do again — what came since is «added».
  const fresh = items.filter((i) => !told.has(i.id) && !i.done);
  if (!fresh.length) return;
  await sendWorkReport(orderId, told.size || items.some((i) => i.done) ? 'added' : 'agreed', fresh, made);
}

async function checkedIn(orderId: string, made?: number) {
  const s = await waAutoSettings();
  if (!s.work.on || !s.work.checkin || !s.work.to) return;
  const order = await db.orders.get(orderId);
  if (!liveJob(order) || order.stage === 'booked') return;
  // A job typed in afterwards is not a car in now.
  if (Date.now() - Date.parse(order.createdAt) > 6 * 60 * 60_000) return;
  await sendWorkReport(orderId, 'checkin', undefined, made);
}

const invoiced = async (orderId: string) => activeInvoice(await db.invoices.where('orderId').equals(orderId).toArray());

async function ready(orderId: string, made?: number) {
  const s = await waAutoSettings();
  await sureNumber(s, orderId, 'work.done', 'client.done');
  const order = await db.orders.get(orderId);
  // «Готово» of a job typed in after the fact: nothing for the groups (v0.85); nor of a job's copy (v1.17) — the same visit.
  if (!order || order.backdated || order.imported || order.copyOf) return;
  // (cancelled by a credit note meanwhile: the car is being worked on again; put back with its job weeks later — its own day, for a look)
  const inv = await invoiced(orderId);
  if (!inv) return;
  made = Math.min(made ?? Date.now(), Date.parse(inv.issuedAt) || Infinity);
  // (one out of reach does not hold the other: both are tried, then said so — kept to be said again)
  let failed: unknown;
  const missed = (e: unknown) => void (failed ??= e);
  if (s.work.on && s.work.done && s.work.to) await sendWorkReport(orderId, 'done', undefined, made).catch(missed);
  const customer = await db.customers.get(order.customerId);
  if (s.client.on && s.client.done && customer?.waGroup) await sendClientReport(orderId, true, made).catch(missed);
  if (failed) throw failed;
}

/** Handed over by another device: its mark is not here. */
const notOurs = (mine: (key: string) => boolean) => {
  const own = new Set(heldMarks().map((m) => m.item.key));
  return (key: string) => !own.has(key) && mine(key);
};

/* What a job is to say, kept until it is said (services/waSelf.ts): the app may be closed before its moment comes. */
onTodo('money', (rest, h, at) => settleMoney(rest.split(':')[0] as MoneyKind, rest.slice(rest.indexOf(':') + 1), (h ?? {}) as MoneyHint, at));
onTodo('invoice', (id, _h, at) => bossInvoice(id, at));
onTodo('estimate', (id, _h, at) => bossEstimate(id, at));
onTodo('agreed', (id, _h, at) => agreed(id, at));
onTodo('checkin', (id, _h, at) => checkedIn(id, at));
onTodo('ready', (id, _h, at) => ready(id, at));
onTodo('wash', (id, _h, at) => sendWash(id, at));
onTodo('washoff', (id) => washOff(id));
// A job taken off, or typed in after the fact: what another device handed over about it.
onTodo('off', async (id) => {
  const o = await db.orders.get(id);
  // (put back meanwhile — «Отменить»: what waits is said of it anew)
  if (o && !o.backdated) return;
  for (const f of await waitingThere(notOurs((key) => key.split(':').includes(id)))) if ((await pullBackWa(f.key)) === 'back' && !o) putAside(`order:${id}`, [], [f.key]);
});
/** Its invoice cancelled, none in force instead: the car is not ready — nobody is told it is. */
onTodo('unready', async (id) => {
  if (await invoiced(id)) return;
  const at = `ready:${id}`;
  clearTimeout(checkins.get(at));
  checkins.delete(at);
  dropTodo(at);
  const mine = (key: string) => key === `work:done:${id}` || key === `client:done:${id}`;
  forgetAsks(waAsks().filter((a) => mine(a.item.key)).map((a) => a.id));
  await clearUnsure(mine);
  for (const m of goingSelf(mine)) await stopSelf(m.item.key);
  if (everSelf(await waAutoSettings(), 'work.done', 'client.done')) for (const f of await waitingThere(mine)) await pullBackWa(f.key);
});
// Agreed no more: what waits on the server is made anew from what still is.
onTodo('undone', async (id) => {
  let back = false;
  // (this device's own were looked at before: `agreementUndone`)
  for (const f of await waitingThere(notOurs((key) => key.startsWith(`work:agreed:${id}`) || key.startsWith(`work:added:${id}`)))) if ((await pullBackWa(f.key)) === 'back') back = true;
  if (!back) return;
  keepTodo(`agreed:${id}`);
  void doTodo(`agreed:${id}`);
});

function later(map: Map<string, ReturnType<typeof setTimeout>>, id: string, ms: number, fn: () => Promise<unknown>) {
  clearTimeout(map.get(id));
  map.set(
    id,
    setTimeout(() => {
      map.delete(id);
      void fn().catch(() => undefined);
    }, ms),
  );
}

/** What a transaction kept, read for news. Many records at once is not news (an import that was not muted). */
const HEARD = new Set(['invoices', 'versions', 'payments', 'incomes', 'expenses', 'decisions', 'orders', 'media', 'items', 'customers', 'vehicles']);
async function heard(writes: LocalWrite[], quiet = false) {
  // (most writes are none of these: nothing read for them)
  if (!writes.some((w) => HEARD.has(w.table))) return;
  const s = await waAutoSettings();
  const created = (table: string) => writes.filter((w) => w.table === table && w.kind === 'create').map((w) => w.obj);
  const many = writes.filter((w) => w.kind === 'create').length > 60;
  comeBack(writes, s, many);
  if (many) return;
  remindsHeard(writes, s);
  /** Said by itself — kept until it is. */
  const kept = (id: string, ...ops: SelfOp[]) => (ops.some((op) => goesSelf(s, op)) && keepTodo(id), id);
  /** When the record itself was made: put back with its job weeks later (a deletion undone), it is not news. */
  const born = (iso: unknown) => Date.parse(String(iso ?? '')) || undefined;
  /** …a moment later: kept from now on (the app closed in between). */
  const soon = (map: typeof checkins, at: string, ms: number, id: string, since: number | undefined, ...ops: SelfOp[]) => {
    if (ops.some((op) => goesSelf(s, op))) keepTodo(id, undefined, ms, since);
    later(map, at, ms, () => doTodo(id));
  };
  /** Nothing to be said of it any more: kept until what waits of it is off the queue. */
  const over = (id: string, ...ops: SelfOp[]) => (everSelf(s, ...ops) && keepTodo(id), id);
  // The boss
  if (s.boss.to && !quiet) {
    // An invoice made, or changed in place; a payment meanwhile — the paper on its way is stamped paid.
    const invoices = new Set(created('invoices').map((o) => String(o.id)));
    for (const w of writes) if (w.table === 'invoices' && w.kind === 'update' && ((w.obj.edits as unknown[] | undefined)?.length ?? 0) > ((w.was?.edits as unknown[] | undefined)?.length ?? 0)) invoices.add(w.key);
    // (its «told the boss» mark is a write too: nothing new in the money)
    const paid = writes.filter((w) => w.table === 'payments' && !(w.kind === 'update' && w.was && saidOf('payment', w.was as unknown as Payment) === saidOf('payment', w.obj as unknown as Payment)));
    for (const id of await stampedAgain(paid.map((w) => String(w.obj.orderId)))) invoices.add(id);
    // Cancelled by a credit note: not in force.
    for (const w of writes) if (w.table === 'invoices' && w.kind === 'update' && w.obj.status === 'credited' && w.was?.status !== 'credited') void doTodo(over(`invoice:${w.key}`, 'boss.invoice'));
    if (modeOf(s, 'boss.invoice') !== 'off') for (const id of invoices) void doTodo(kept(`invoice:${id}`, 'boss.invoice'));
    for (const v of created('versions') as unknown as EstimateVersion[]) if (v.status === 'sent' && modeOf(s, 'boss.estimate') !== 'off') void doTodo(kept(`estimate:${v.id}`, 'boss.estimate'));
    for (const w of writes) if (w.table === 'versions' && w.kind === 'update' && w.obj.status === 'withdrawn' && w.was?.status !== 'withdrawn') void doTodo(over(`estimate:${w.key}`, 'boss.estimate'));
    moneyHeard(writes, s);
    // A picture added to an expense that is on its way: it goes with it.
    for (const m of created('media') as unknown as Media[]) {
      if (m.ownerType !== 'expense') continue;
      const e = await db.expenses.get(m.ownerId);
      if (e && waitingOf(await partsOf(e)).some((x) => x.item.self)) moneySoon('expense', rootOf(e), { files: true }, DELAY.money, true);
    }
  }
  // The customer agreed: the lines to do, to the work group (a moment later: one agreement writes in steps). v1.110: not what
  // «Готово» agreed by itself at the invoice — that work is done.
  for (const d of created('decisions') as unknown as ItemDecision[]) if (d.decision === 'approve' && !d.atInvoice) soon(agreeing, d.orderId, DELAY.agree, `agreed:${d.orderId}`, born(d.decidedAt), 'work.agreed');
  // A car in: its photo is usually taken a moment after — the report waits a little for it.
  for (const o of created('orders') as unknown as Order[]) soon(checkins, o.id, DELAY.checkin, `checkin:${o.id}`, undefined, 'work.checkin');
  for (const m of created('media') as unknown as Media[]) {
    if (m.ownerType !== 'vehicle' || m.slot !== 'cover') continue;
    const open = (await db.orders.where('vehicleId').equals(m.ownerId).toArray()).filter((o) => o.stage !== 'closed' && o.stage !== 'cancelled' && Date.now() - Date.parse(o.createdAt) < 6 * 60 * 60_000);
    for (const o of open) soon(checkins, o.id, DELAY.cover, `checkin:${o.id}`, undefined, 'work.checkin');
  }
  // Typed in after the fact since (v0.85: «…» → «День»): what waits for it — to the groups, the wash — is not for it.
  for (const w of writes) {
    if (w.table !== 'orders' || w.kind !== 'update') continue;
    const o = w.obj as unknown as Order;
    if (!o.backdated || (w.was as unknown as Order | undefined)?.backdated) continue;
    dropJobReports(o.id);
  }
  // Ready: an invoice made.
  for (const inv of created('invoices') as unknown as Invoice[]) if (inv.type !== 'credit_note') soon(checkins, `ready:${inv.orderId}`, DELAY.ready, `ready:${inv.orderId}`, undefined, 'work.done', 'client.done');
  // …and cancelled by a credit note while «Готово» waits: the car is being worked on again (v1.122).
  for (const w of writes) if (w.table === 'invoices' && w.kind === 'update' && w.obj.status === 'credited' && w.was?.status !== 'credited') void doTodo(over(`unready:${String(w.obj.orderId)}`, 'work.done', 'client.done'));
  // Agreed no more (a line taken off the job, his yes taken back): «Agreed — to do» on its way is made anew (v1.122).
  if (everSelf(s, 'work.agreed'))
    for (const id of new Set(writes.filter((w) => w.table === 'items' && w.kind === 'update' && w.was?.approvalState === 'approved' && w.obj.approvalState !== 'approved').map((w) => String(w.obj.orderId)))) void agreementUndone(id).catch(() => undefined);
  // The wash: a line named so, new or renamed.
  if (s.wash.on && s.wash.to) {
    for (const w of writes) {
      if (w.table !== 'items') continue;
      const it = w.obj as unknown as OrderItem;
      const named = (i: OrderItem | undefined) => isWash(`${i?.titleEn ?? ''} ${i?.titleRu ?? ''}`, s.wash.words);
      // (v1.108: not a line aside — of the manager's draft, of another option; put into the job later, it is new to the wash then)
      if (it.unconfirmed === 'group' || !named(it)) {
        // v1.122: a wash no more (another name) — its message on its way is stopped.
        if (w.kind === 'update' && named(w.was as unknown as OrderItem | undefined)) void doTodo(over(`washoff:${it.orderId}`, 'wash.on'));
        continue;
      }
      if (w.kind === 'update') {
        const was = w.was as unknown as OrderItem | undefined;
        if (was?.unconfirmed !== 'group' && named(was)) continue;
      }
      soon(checkins, `wash:${it.orderId}`, DELAY.wash, `wash:${it.orderId}`, w.kind === 'create' ? born(it.createdAt) : undefined, 'wash.on');
    }
  }
}

const REMIND_ORDER = ['stage', 'outcome', 'bookedFor', 'archivedAt', 'notifyOff', 'customerId', 'vehicleId', 'closedAt', 'backdated', 'followedUpAt', 'bookingRemindedAt'];
const REMIND_CUSTOMER = ['archivedAt', 'preferredChannel', 'waGroup', 'type'];
const REMIND_CAR = ['customerId', 'regExpires', 'regRemindedFor', 'serviceTold', 'serviceRemindedAt'];
/**
 * A customer's reminder may wait to go (v1.124) — here or from another device: the booking moved, the car has come, the message written by
 * hand, another number. All that waits is looked at again (services/remindSelf.ts `checkWaiting`), tried again until the server is reached.
 */
function remindsHeard(writes: LocalWrite[], s: WaAuto) {
  if (!everSelf(s, ...REMIND_OPS)) return;
  const other = (w: LocalWrite, fields: string[]) => w.kind !== 'update' || !w.was || fields.some((f) => JSON.stringify(w.was![f]) !== JSON.stringify(w.obj[f]));
  // What the words name, whom they go to: the server does not say it of what waits — all of theirs off it, and made anew (a booking's lies
  // there from the morning).
  for (const w of writes) {
    if (w.kind !== 'update') continue;
    if (w.table === 'customers' && other(w, ['phone', 'whatsapp', 'name', 'companyName', 'docLanguage'])) remindSoon(`new:${w.key}`, 0);
    if (w.table === 'vehicles' && other(w, ['make', 'model', 'plate'])) remindSoon(`new:${String(w.obj.customerId)}`, 0);
    if (w.table === 'orders' && other(w, ['vehicleId', 'customerId'])) for (const id of new Set([w.was?.customerId, w.obj.customerId])) if (id) remindSoon(`new:${String(id)}`, 0);
  }
  if (writes.some((w) => (w.table === 'orders' && other(w, REMIND_ORDER)) || (w.table === 'customers' && other(w, REMIND_CUSTOMER)) || (w.table === 'vehicles' && other(w, REMIND_CAR)))) remindSoon();
}

/** The invoices in force of these jobs whose message waits to go: their paper is stamped with what is paid. */
async function stampedAgain(orderIds: string[]): Promise<string[]> {
  const going = goingSelf((key) => key.startsWith('boss:invoice:'));
  const out: string[] = [];
  if (going.length)
    for (const id of new Set(orderIds)) {
      const inv = activeInvoice(await db.invoices.where('orderId').equals(id).toArray());
      if (inv && going.some((m) => under(`boss:invoice:${inv.id}`)(m.item.key))) out.push(inv.id);
    }
  return out;
}

/** A deletion undone (v1.122): what waited of the job, the paper, the money is back — in the review as it was, or on its way again. */
function comeBack(writes: LocalWrite[], s: WaAuto, many: boolean) {
  for (const w of writes) {
    if (w.kind !== 'create') continue;
    const id = w.table === 'orders' ? `order:${w.key}` : w.table === 'invoices' ? `boss:invoice:${w.key}` : w.table === 'versions' ? `boss:estimate:${w.key}` : undefined;
    const a = id && takeAside(id);
    if (w.table === 'orders') dropTodo(`off:${w.key}`);
    if (a) {
      putBackAsks(a.asks);
      for (const todo of new Set(a.keys.map(todoOfKey))) if (todo) (keepTodo(todo), void doTodo(todo));
    }
    // (among many the money's own news are not read)
    const kind = MONEY[w.table];
    const root = kind && rootOf(w.obj as unknown as MoneyRec);
    if (many && kind && aside.has(`boss:${kind}:${root}`)) moneySoon(kind, root, { created: true }, 0, goesSelf(s, `boss.${kind}`));
  }
}

/** No wash on the job any more: neither in the review nor on its way. */
async function washOff(orderId: string) {
  const s = await waAutoSettings();
  if (await hasWash(orderId, s)) return;
  clearTimeout(checkins.get(`wash:${orderId}`));
  checkins.delete(`wash:${orderId}`);
  dropTodo(`wash:${orderId}`);
  const key = `wash:${orderId}`;
  forgetAsks(waAsks().filter((a) => a.item.key === key).map((a) => a.id));
  await clearUnsure((k) => k === key);
  if (goingSelf((k) => k === key).length) await stopSelf(key);
  else if (everSelf(s, 'wash.on')) await pullBackWa(key);
}

/** What was taken off here (v1.122): the message about it — out of the review, off the server's queue; he was told of it — told again. */
async function heardGone(gone: LocalDelete[], quiet: boolean) {
  if (!gone.some((d) => MONEY[d.table] || d.table === 'invoices' || d.table === 'versions' || d.table === 'orders' || d.table === 'items')) return;
  const orders = gone.filter((d) => d.table === 'orders').map((d) => d.key);
  for (const id of orders) {
    goneOrders.add(id);
    setTimeout(() => goneOrders.delete(id), 60_000);
    dropJobReports(id);
  }
  const s = await waAutoSettings();
  const over = (id: string, op: SelfOp) => (everSelf(s, op) && keepTodo(id), id);
  const undone = new Set<string>();
  const money = new Map<string, { kind: MoneyKind; root: string; gone: MoneyRec[] }>();
  for (const d of gone) {
    const kind = MONEY[d.table];
    const r = d.was as unknown as MoneyRec;
    if (kind && isNews(kind, r)) {
      const id = `${kind}:${rootOf(r)}`;
      money.set(id, { kind, root: rootOf(r), gone: [...(money.get(id)?.gone ?? []), r] });
    }
    if (d.table === 'invoices') void doTodo(over(`invoice:${d.key}`, 'boss.invoice'));
    if (d.table === 'versions') void doTodo(over(`estimate:${d.key}`, 'boss.estimate'));
    if (d.table === 'items' && !orders.includes(String(d.was.orderId)) && isWash(`${d.was.titleEn ?? ''} ${d.was.titleRu ?? ''}`, s.wash.words)) void doTodo(over(`washoff:${d.was.orderId}`, 'wash.on'));
    if (d.table === 'items' && !orders.includes(String(d.was.orderId)) && d.was.approvalState === 'approved') undone.add(String(d.was.orderId));
  }
  if (everSelf(s, 'work.agreed')) for (const id of undone) void agreementUndone(id).catch(() => undefined);
  // A payment taken back while the invoice waits: its paper is not stamped paid any more.
  for (const id of await stampedAgain(gone.filter((d) => d.table === 'payments' && !orders.includes(String(d.was.orderId))).map((d) => String(d.was.orderId)))) void doTodo(over(`invoice:${id}`, 'boss.invoice'));
  for (const x of money.values()) {
    const self = goesSelf(s, `boss.${x.kind}`);
    // (put off by hand, and no connection: kept too — else it goes at its time, of an expense that is no more)
    if (self || moneyWaits(x.kind, x.root)) moneySoon(x.kind, x.root, { gone: x.gone, ...(orders.length || quiet ? { withJob: true } : {}) }, DELAY.money, true);
  }
}

/** A job's reports to the groups and the wash: neither prepared any more nor waiting to be sent. */
function dropJobReports(orderId: string) {
  for (const id of [orderId, `ready:${orderId}`, `wash:${orderId}`]) {
    clearTimeout(checkins.get(id));
    checkins.delete(id);
  }
  for (const kind of ['agreed', 'checkin', 'ready', 'unready', 'wash', 'undone', 'washoff']) dropTodo(`${kind}:${orderId}`);
  clearTimeout(agreeing.get(orderId));
  agreeing.delete(orderId);
  const asks = waAsks().filter((a) => a.item.note?.orderId === orderId);
  forgetAsks(asks.map((a) => a.id));
  // …nor on its way (v1.122; a customer's reminder about it — v1.124)
  const going = [...goingSelf(() => true).filter((m) => m.item.note?.orderId === orderId || m.item.today?.orderId === orderId).map((m) => m.item.key), ...unsureKeys((key) => key.split(':').includes(orderId) && !key.startsWith('boss:'))];
  putAside(`order:${orderId}`, asks, going);
  void stopSoon(going);
  // …from another device
  void waAutoSettings().then((s) => {
    if (!everSelf(s, 'work.checkin', 'work.agreed', 'work.done', 'client.done', 'wash.on', ...REMIND_OPS)) return;
    keepTodo(`off:${orderId}`);
    void doTodo(`off:${orderId}`);
  });
}

/**
 * The customer's answer taken back (v1.110, services/customerReply.ts): «Agreed — to do» prepared on it and still waiting in the review
 * goes — the mechanics would do what nobody agreed to; what else was agreed and not told yet is prepared again.
 */
export async function agreementUndone(orderId: string): Promise<void> {
  const waited = agreeing.has(orderId);
  clearTimeout(agreeing.get(orderId));
  agreeing.delete(orderId);
  const ids = new Set((await db.items.where('orderId').equals(orderId).toArray()).filter((i) => i.approvalState === 'approved').map((i) => i.id));
  const stale = waAsks().filter((a) => a.item.note?.orderId === orderId && a.item.note.items?.some((id) => !ids.has(id)));
  forgetAsks(stale.map((a) => a.id));
  const going = goingSelf(() => true).filter((m) => m.item.note?.orderId === orderId && m.item.note.items?.some((id) => !ids.has(id)));
  await stopSoon(going.map((m) => m.item.key));
  const s = await waAutoSettings();
  if (waited || stale.length || going.length) {
    if (goesSelf(s, 'work.agreed')) keepTodo(`agreed:${orderId}`, undefined, DELAY.agree);
    later(agreeing, orderId, DELAY.agree, () => doTodo(`agreed:${orderId}`));
  }
  // (handed over by another device)
  if (!going.length && everSelf(s, 'work.agreed')) {
    keepTodo(`undone:${orderId}`);
    void doTodo(`undone:${orderId}`);
  }
}

let started = false;
/** Once, at the app's start. */
export function startWaAuto() {
  if (started) return;
  started = true;
  // (what was taken off first: its transaction's other writes are read knowing it)
  onLocalDeletes((gone) => void heardGone(gone, isQuiet()).catch(() => undefined));
  onLocalWrites((writes) => void heard(writes, isQuiet()).catch(() => undefined));
  startSelf();
}
