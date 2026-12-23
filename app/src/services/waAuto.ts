import { db, uid } from '../db/db';
import { onLocalWrites, type LocalWrite } from '../db/syncHooks';
import { mechanicsOf } from '../domain/crew';
import { dubaiDate, nowIso } from '../domain/dates';
import { liveLines, unpriced } from '../domain/flow';
import { consentOf } from '../domain/jobStatus';
import { creditLeft } from '../domain/debts';
import { activeInvoice } from '../domain/invoice';
import { itemTitle } from '../domain/items';
import { isFirstQuote, shownQuote } from '../domain/wholeQuote';
import type { Customer, Expense, Income, Invoice, ItemDecision, Media, Order, OrderItem, Payment, EstimateVersion, Settings } from '../domain/types';
import { ASK_V, bossText, clientText, isWash, waAutoOf, washText, workText, type BossEvent, type CarFace, type LineFace, type WaAuto, type WaTarget, type WorkTrigger } from '../domain/waAuto';
import { COVER_SLOTS, coverOf } from './cover';
import { expenseFilePdf, invoicePdf, quotationPdf, versionPdf } from './documents';
import { AppError } from './errors';
import { SyncError } from './sync/api';
import { owedNames, sellerName } from './lenders';
import { bundleAmountDue, loadOrderBundle } from './orders';
import { getSettings, saveSettings } from './settings';
import { buyStands, keepSentOwnerAsks } from './buyOk';
import { keepSentBuys } from './supplierOrder';
import { keepSentStills } from './shopAnswers';
import { keepSentToday } from './todayBatch';
import { keepSentAsks } from './waAsk';
import { askToSend, forgetAsks, waAsks, type WaAsk } from './waConfirm';
import { blobBase64, queueWa, retryOutbox, takeBackWa, type OutItem, type OutPart } from './waOutbox';
import { forgetMark, heldMarks, holdMarks, setMarkWriter } from './waSentMarks';
import { waStore } from './whatsapp';
import { catSettled } from './expenseCats';
import { remakeParts } from './waRemake';
import { partsOfWay, withWords } from '../domain/docMessage';

/*
 * What the garage's WhatsApp says by itself (v0.79, the rules — domain/waAuto.ts): what happens here (a job in, the
 * customer agreed, an invoice, a payment, an expense, a line «CAR WASH») is heard as it is kept (db/syncHooks
 * `onLocalWrites` — never what came from another device: that one said it), and its message handed to the garage's
 * server (services/waOutbox.ts), which sends it when WhatsApp answers. Each message has a key of its own (the record's
 * id): it goes once, whichever device and however often it is heard. A tap on the job sends its reports by hand.
 */

/* ---------- The settings ---------- */

export async function waAutoSettings(): Promise<WaAuto> {
  return waAutoOf((await getSettings()).waAuto);
}

/** A change of the settings: a section's fields (the rest kept). */
export async function saveWaAuto<K extends keyof WaAuto>(section: K, patch: Partial<WaAuto[K]>): Promise<void> {
  const s = await getSettings();
  const kept = (s.waAuto ?? {}) as NonNullable<Settings['waAuto']>;
  // The suppliers' section kept with its version (v0.86): a choice made now is not set again.
  const stamp = section === 'ask' ? { v: ASK_V } : {};
  await saveSettings({ waAuto: { ...kept, [section]: { ...(kept[section] ?? {}), ...patch, ...stamp } } });
}

/** A company's own group (none — taken off). */
export async function setCustomerGroup(customerId: string, to: WaTarget | undefined): Promise<void> {
  await db.customers.update(customerId, { waGroup: to });
}

/* ---------- What a job says ---------- */

const nameOf = (c?: Pick<Customer, 'name' | 'type' | 'companyName'>) => ((c?.type === 'company' && c.companyName) || c?.name || '').trim();

async function jobFace(orderId: string) {
  const order = await db.orders.get(orderId);
  if (!order) throw new AppError('err.notFound');
  const [vehicle, customer, items] = await Promise.all([db.vehicles.get(order.vehicleId), db.customers.get(order.customerId), db.items.where('orderId').equals(orderId).toArray()]);
  const car: CarFace = { make: vehicle?.make, model: vehicle?.model, year: vehicle?.year, plate: vehicle?.plate };
  return { order, vehicle, customer, items, car };
}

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
  if (!order) return;
  await db.orders.update(orderId, { waSent: [...(order.waSent ?? []), entry].slice(-40) });
}

/** «Отправить» tapped on what was prepared (v0.85, WaConfirm): handed to the server, off the list, kept on its jobs. */
export async function sendAsked(asks: WaAsk[]): Promise<{ key: string; state: string }[]> {
  if (!asks.length) return [];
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
  const items = await Promise.all(asks.map(async (a) => ({ ...a.item, parts: await remakeParts(partsOfWay(a.item.parts, a.way)) })));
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
  await keepSentStills(items);
  await keepSentToday(items);
}
setMarkWriter(writeSentMarks);

/** What really went (v0.85: tapped «Отправить» after seeing it): kept on its job — not what was only prepared. */
export async function rememberSent(items: OutItem[]): Promise<void> {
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
      const e = await db.expenses.get(expenseId);
      const at = nowIso();
      for (const p of e ? await partsOf(e) : []) await db.expenses.update(p.id, { toBoss: { at, ...told } });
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
export async function sendWorkReport(orderId: string, trigger: WorkTrigger = 'manual', lines?: OrderItem[]): Promise<boolean> {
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
  const [r] = await queueWa([{ key, chat: to.chat, parts: withPhotos(text, photo ? [photo] : []), title: `#${order.number} · ${to.name}`, note: { orderId, kind: 'work', trigger, ...(live.length && (lines || trigger === 'manual') ? { items: live.filter((i) => i.kind !== 'discount').map((i) => i.id) } : {}) } }], { auto: trigger !== 'manual' });
  if (r.state === 'sent' && trigger !== 'manual') return false;
  return true;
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
export async function sendClientReport(orderId: string, auto = false): Promise<boolean> {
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
  const [r] = await queueWa([{ key, chat: to.chat, parts, title: `#${order.number} · ${to.name}`, note: { orderId, kind: 'client', trigger: auto ? 'done' : 'manual' } }], { auto });
  if (r.state === 'sent' && auto) return false;
  return true;
}

/* ---------- The wash ---------- */

export async function sendWash(orderId: string): Promise<boolean> {
  const s = await waAutoSettings();
  const to = s.wash.to;
  if (!to) return false;
  const { car, vehicle, order } = await jobFace(orderId);
  // The wash is for a car here now (v0.85).
  if (!liveJob(order)) return false;
  const text = washText({ car }, 'en', s.wash);
  const photo = vehicle ? await coverOf(vehicle.id, order) : undefined;
  const key = `wash:${orderId}`;
  const [r] = await queueWa([{ key, chat: to.chat, parts: photo ? [{ media: photo, caption: text, fallback: `${text}\n${[car.make, car.model].filter(Boolean).join(' ')}` }] : [{ text: [text, [car.make, car.model].filter(Boolean).join(' ')].filter(Boolean).join('\n') }], title: `#${order.number} · ${to.name}`, note: { orderId, kind: 'wash' } }], { auto: true });
  if (r.state === 'sent') return false;
  return true;
}

/* ---------- The boss ---------- */

async function toBoss(key: string, event: BossEvent, files: OutPart[] = [], boss?: OutItem['boss']): Promise<void> {
  const s = await waAutoSettings();
  if (!s.boss.on || !s.boss.to) return;
  await queueWa([{ key, chat: s.boss.to.chat, parts: withWords(bossText(event, s.boss.lang), files), title: s.boss.to.name, ...(boss ? { boss } : {}) }], { auto: true });
}

async function pdfPart(make: () => Promise<{ blob: Blob; filename: string }>, remake?: OutPart['remake']): Promise<OutPart[]> {
  try {
    const f = await make();
    return [{ data: await blobBase64(f.blob), name: f.filename, mime: 'application/pdf', doc: true, remake }];
  } catch {
    // the words go without it
    return [];
  }
}

async function bossInvoice(inv: Invoice) {
  const s = await waAutoSettings();
  if (!s.boss.invoice || inv.type === 'credit_note') return;
  const { order, customer, car } = await jobFace(inv.orderId);
  const files = s.boss.pdf ? await pdfPart(() => invoicePdf(inv.id), { kind: 'invoice', id: inv.id }) : [];
  // Changed in place (v1.107): said as a change — its total before and now — a message of its own.
  const was = inv.edits?.at(-1)?.was.totalFils;
  await toBoss(`boss:invoice:${inv.id}${inv.edits?.length ? `:${inv.edits.length}` : ''}`, { kind: 'invoice', number: inv.number, car, customer: nameOf(customer), total: inv.totalFils, jobNumber: order.number, ...(was !== undefined ? { was } : {}) }, files);
}

async function bossEstimate(v: EstimateVersion) {
  const s = await waAutoSettings();
  if (!s.boss.estimate || v.status !== 'sent') return;
  const { order, customer, car } = await jobFace(v.orderId);
  // What the customer got (v1.51): the whole job and its total.
  const q = shownQuote(v);
  const lines = q.items.filter((i) => i.kind !== 'discount').map((i) => ({ title: i.title, gross: i.gross }));
  const files = s.boss.pdf ? await pdfPart(() => versionPdf(v.id), { kind: 'version', id: v.id }) : [];
  await toBoss(`boss:estimate:${v.id}`, { kind: 'estimate', number: order.number, car, customer: nameOf(customer), lines, total: q.fixedGross, version: isFirstQuote(v) ? 1 : v.number }, files);
}

async function bossPayment(p: Payment) {
  const s = await waAutoSettings();
  if (!s.boss.payment || p.incomeId || p.kind === 'refund') return;
  const b = await loadOrderBundle(p.orderId);
  if (!b) return;
  await toBoss(`boss:payment:${p.id}`, { kind: 'payment', amount: p.amountFils, method: p.method, car: { make: b.vehicle.make, model: b.vehicle.model, year: b.vehicle.year, plate: b.vehicle.plate }, customer: nameOf(b.customer), jobNumber: b.order.number, due: Math.max(0, bundleAmountDue(b)) });
}

async function bossIncome(x: Income) {
  const s = await waAutoSettings();
  if (!s.boss.income || x.voidedAt) return;
  const customer = x.customerId ? await db.customers.get(x.customerId) : undefined;
  const cat = (await db.incomeCategories.toArray()).find((c) => c.code === x.category);
  const what = [cat ? (s.boss.lang === 'ru' ? cat.nameRu : cat.nameEn) : '', x.note?.trim() ?? ''].filter(Boolean).join(' · ');
  await toBoss(`boss:income:${x.id}`, { kind: 'income', amount: x.amountFils, method: x.method, what, customer: nameOf(customer) || undefined, debt: x.category === 'debt' });
}

/** The parts of an expense as they stand (one paid one way — itself). */
const partsOf = async (e: Expense): Promise<Expense[]> => (e.splitId ? await db.expenses.filter((x) => x.splitId === e.splitId).toArray() : [e]).filter((x) => !x.voidedAt).sort((a, b) => Number(b.id === b.splitId) - Number(a.id === a.splitId) || a.id.localeCompare(b.id));

/** What the boss is told of an expense, as a mark to compare (v1.110): the sums and ways, whose it is, its day, its seller, who paid for him (v1.111). */
const expenseSaid = (parts: Expense[]): string =>
  hashOf(parts.map((p) => [p.id, p.method, p.amountFils, p.lenderId ?? '', p.date, p.supplierId ?? p.vendor ?? '', p.orderId ?? '', ...(p.owedSupplierId || p.owedName ? [p.owedSupplierId ?? p.owedName] : [])].join(':')));

/** The boss told of it before (any of its parts), the last time: gone, or handed over and not said «sent» yet. */
function toldOf(parts: Expense[]): Expense['toBoss'] {
  const ids = new Set(parts.map((p) => p.id));
  const held = heldMarks().filter((m) => !m.failed && m.item.boss && ids.has(m.item.boss.expenseId)).map((m) => ({ ...m.item.boss!, at: new Date(m.at).toISOString() }));
  return [...parts.flatMap((p) => (p.toBoss ? [p.toBoss] : [])), ...held].sort((a, b) => b.at.localeCompare(a.at))[0];
}

/** When the boss was told of it — whichever of its parts was sent. */
export async function expenseToldAt(expenseId: string): Promise<string | undefined> {
  const e = await db.expenses.get(expenseId);
  return e && toldOf(await partsOf(e))?.at;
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

/** An expense — or one paid in parts (its parts come together): one message. */
async function bossExpense(list: Expense[]) {
  const s = await waAutoSettings();
  const parts = list.filter((e) => !e.voidedAt);
  if (!s.boss.expense || !parts.length) return;
  const e = parts[0];
  // v1.107: no category yet — the AI is sorting it: the boss is told the one it gets.
  if (e.catAi === 'wait') await catSettled(e.id);
  const cat = await db.expenseCategories.get((await db.expenses.get(e.id))?.categoryId ?? e.categoryId);
  const order = e.orderId ? await db.orders.get(e.orderId) : undefined;
  const vehicle = order ? await db.vehicles.get(order.vehicleId) : e.vehicleId ? await db.vehicles.get(e.vehicleId) : undefined;
  const total = parts.reduce((n, x) => n + x.amountFils, 0);
  const photo = s.boss.photo ? parts.map((x) => x.receiptMediaId).find(Boolean) : undefined;
  const files = photo ? await expenseFiles(e.id, photo) : [];
  await toBoss(
    `boss:expense:${e.splitId ?? e.id}`,
    {
      kind: 'expense',
      amount: total,
      method: e.method,
      category: cat ? (s.boss.lang === 'ru' ? cat.nameRu : cat.nameEn) : '',
      vendor: await sellerName(e),
      note: e.note,
      car: vehicle ? { make: vehicle.make, model: vehicle.model, year: vehicle.year, plate: vehicle.plate } : undefined,
      jobNumber: order?.number,
      parts: parts.length > 1 ? parts.map((x) => ({ method: x.method, amount: x.amountFils })) : undefined,
      owed: await owedOf(parts),
    },
    files,
    { expenseId: e.id, orderId: e.orderId, fils: total, said: expenseSaid(parts) },
  );
}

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
export async function sendExpenseToBoss(expenseId: string, to?: WaTarget): Promise<void> {
  const e = await db.expenses.get(expenseId);
  if (!e || e.voidedAt) throw new AppError('err.notFound');
  const parts = await partsOf(e);
  const ids = new Set(parts.map((p) => p.id));
  const said = expenseSaid(parts);
  // One put off for later («Позже») with what is no longer so: off the server's queue — else the old sum would be his last word.
  for (const m of heldMarks()) if (!m.failed && (m.item.after ?? 0) > Date.now() && m.item.boss && ids.has(m.item.boss.expenseId) && m.item.boss.said !== said && !(await takeBackWa([m.item.key])).length) forgetMark(m.item.key);
  const told = toldOf(parts);
  // (told by itself without a job, corrected since: that one may go again so)
  if (!e.orderId && !told) throw new AppError('wa.boss.noJob');
  const s = await waAutoSettings();
  const chat = to ?? s.boss.to;
  if (!chat) throw new AppError('wa.boss.noChat');
  const cat = await db.expenseCategories.get(e.categoryId);
  const face = e.orderId ? await jobFace(e.orderId) : undefined;
  const changed = !!told && (await expenseTold(e.id)) === 'changed';
  // Handed over a moment ago and nothing new in it: the same key — the server sends it once.
  const again = changed || parts.some((p) => p.toBoss);
  const total = parts.reduce((n, x) => n + x.amountFils, 0);
  const photo = parts.map((x) => x.receiptMediaId).find(Boolean);
  const event: BossEvent = {
    kind: 'expense',
    amount: total,
    method: e.method,
    category: cat ? (s.boss.lang === 'ru' ? cat.nameRu : cat.nameEn) : '',
    vendor: await sellerName(e),
    note: e.note,
    car: face?.car,
    jobNumber: face?.order.number,
    customer: nameOf(face?.customer) || undefined,
    owed: await owedOf(parts),
    ...(changed ? { changed: { was: told!.fils } } : {}),
    parts: parts.length > 1 ? parts.map((x) => ({ method: x.method, amount: x.amountFils })) : undefined,
    lines: e.lines?.map((l) => ({ name: l.name, qty: l.qty })),
  };
  // One of it still in the review, not sent: this one instead of it — not two sums of one expense.
  forgetAsks(waAsks().filter((a) => a.item.boss && ids.has(a.item.boss.expenseId)).map((a) => a.id));
  // `toBoss` once it went (v1.18.7, Е10) — the review shows it first.
  await queueWa([{ key: `boss:expense:${e.splitId ?? e.id}:${e.orderId ?? 'none'}:${said}${again ? `:${uid().slice(0, 8)}` : ''}`, chat: chat.chat, parts: [{ text: bossText(event, s.boss.lang) }, ...(await expenseFiles(e.id, photo))], title: chat.name, boss: { expenseId: e.id, orderId: e.orderId, fils: total, said } }]);
}

/* ---------- Heard as it is kept ---------- */

const hashOf = (ids: string[]) => {
  let h = 0;
  for (const ch of [...ids].sort().join(',')) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return (h >>> 0).toString(36);
};

/** How long each waits (a test makes them short). */
const DELAY = { agree: 4000, checkin: 45_000, cover: 3000, ready: 3000, wash: 3000 };
export function setWaAutoDelays(patch: Partial<typeof DELAY>) {
  Object.assign(DELAY, patch);
}

/** What a job's agreement waits for: a moment (one agreement writes in steps), then one message. */
const agreeing = new Map<string, ReturnType<typeof setTimeout>>();
const checkins = new Map<string, ReturnType<typeof setTimeout>>();

async function agreed(orderId: string) {
  const s = await waAutoSettings();
  if (!s.work.on || !s.work.agreed || !s.work.to) return;
  const order = await db.orders.get(orderId);
  if (!liveJob(order)) return;
  const items = (await db.items.where('orderId').equals(orderId).toArray()).filter((i) => i.approvalState === 'approved' && i.kind !== 'discount');
  // Told already — or waiting in the review to be told (v1.18.7, Е10: written once it went): only what was agreed since.
  const waiting = waAsks().flatMap((a) => (a.item.note?.orderId === orderId ? a.item.note.items ?? [] : []));
  const told = new Set([...(order.waSentItems ?? []), ...waiting]);
  // v1.110: work done already («Готово» agreed it by itself, then something more was asked) is not to do again — what came since is «added».
  const fresh = items.filter((i) => !told.has(i.id) && !i.done);
  if (!fresh.length) return;
  await sendWorkReport(orderId, told.size || items.some((i) => i.done) ? 'added' : 'agreed', fresh);
}

async function checkedIn(orderId: string) {
  const s = await waAutoSettings();
  if (!s.work.on || !s.work.checkin || !s.work.to) return;
  const order = await db.orders.get(orderId);
  if (!liveJob(order) || order.stage === 'booked') return;
  // A job typed in afterwards is not a car in now.
  if (Date.now() - Date.parse(order.createdAt) > 6 * 60 * 60_000) return;
  await sendWorkReport(orderId, 'checkin');
}

async function ready(orderId: string) {
  const s = await waAutoSettings();
  const order = await db.orders.get(orderId);
  // «Готово» of a job typed in after the fact: nothing for the groups (v0.85); nor of a job's copy (v1.17) — the same visit.
  if (!order || order.backdated || order.imported || order.copyOf) return;
  if (s.work.on && s.work.done && s.work.to) await sendWorkReport(orderId, 'done').catch(() => undefined);
  const customer = await db.customers.get(order.customerId);
  if (s.client.on && s.client.done && customer?.waGroup) await sendClientReport(orderId, true).catch(() => undefined);
}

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
const HEARD = new Set(['invoices', 'versions', 'payments', 'incomes', 'expenses', 'decisions', 'orders', 'media', 'items']);
async function heard(writes: LocalWrite[]) {
  // (most writes are none of these: nothing read for them)
  if (!writes.some((w) => HEARD.has(w.table))) return;
  const s = await waAutoSettings();
  const created = (table: string) => writes.filter((w) => w.table === table && w.kind === 'create').map((w) => w.obj);
  if (writes.filter((w) => w.kind === 'create').length > 60) return;
  // The boss
  if (s.boss.on && s.boss.to) {
    for (const inv of created('invoices') as unknown as Invoice[]) void bossInvoice(inv).catch(() => undefined);
    for (const w of writes) if (w.table === 'invoices' && w.kind === 'update' && ((w.obj.edits as unknown[] | undefined)?.length ?? 0) > ((w.was?.edits as unknown[] | undefined)?.length ?? 0)) void bossInvoice(w.obj as unknown as Invoice).catch(() => undefined);
    for (const v of created('versions') as unknown as EstimateVersion[]) void bossEstimate(v).catch(() => undefined);
    for (const p of created('payments') as unknown as Payment[]) void bossPayment(p).catch(() => undefined);
    for (const x of created('incomes') as unknown as Income[]) void bossIncome(x).catch(() => undefined);
    const expenses = created('expenses') as unknown as Expense[];
    const groups = new Map<string, Expense[]>();
    // A scanned receipt (v0.81) goes to the boss by hand only — once its job is picked (`sendExpenseToBoss`).
    for (const e of expenses) if (!e.scanned) groups.set(e.splitId ?? e.id, [...(groups.get(e.splitId ?? e.id) ?? []), e]);
    for (const g of groups.values()) void bossExpense(g).catch(() => undefined);
  }
  // The customer agreed: the lines to do, to the work group (a moment later: one agreement writes in steps). v1.110: not what
  // «Готово» agreed by itself at the invoice — that work is done.
  for (const d of created('decisions') as unknown as ItemDecision[]) if (d.decision === 'approve' && !d.atInvoice) later(agreeing, d.orderId, DELAY.agree, () => agreed(d.orderId));
  // A car in: its photo is usually taken a moment after — the report waits a little for it.
  for (const o of created('orders') as unknown as Order[]) later(checkins, o.id, DELAY.checkin, () => checkedIn(o.id));
  for (const m of created('media') as unknown as Media[]) {
    if (m.ownerType !== 'vehicle' || m.slot !== 'cover') continue;
    const open = (await db.orders.where('vehicleId').equals(m.ownerId).toArray()).filter((o) => o.stage !== 'closed' && o.stage !== 'cancelled' && Date.now() - Date.parse(o.createdAt) < 6 * 60 * 60_000);
    for (const o of open) later(checkins, o.id, DELAY.cover, () => checkedIn(o.id));
  }
  // Typed in after the fact since (v0.85: «…» → «День»): what waits for it — to the groups, the wash — is not for it.
  for (const w of writes) {
    if (w.table !== 'orders' || w.kind !== 'update') continue;
    const o = w.obj as unknown as Order;
    if (!o.backdated || (w.was as unknown as Order | undefined)?.backdated) continue;
    dropJobReports(o.id);
  }
  // Ready: an invoice made.
  for (const inv of created('invoices') as unknown as Invoice[]) if (inv.type !== 'credit_note') later(checkins, `ready:${inv.orderId}`, DELAY.ready, () => ready(inv.orderId));
  // The wash: a line named so, new or renamed.
  if (s.wash.on && s.wash.to) {
    for (const w of writes) {
      if (w.table !== 'items') continue;
      const it = w.obj as unknown as OrderItem;
      const named = (i: OrderItem | undefined) => isWash(`${i?.titleEn ?? ''} ${i?.titleRu ?? ''}`, s.wash.words);
      // (v1.108: not a line aside — of the manager's draft, of another option; put into the job later, it is new to the wash then)
      if (it.unconfirmed === 'group' || !named(it)) continue;
      if (w.kind === 'update') {
        const was = w.was as unknown as OrderItem | undefined;
        if (was?.unconfirmed !== 'group' && named(was)) continue;
      }
      later(checkins, `wash:${it.orderId}`, DELAY.wash, () => sendWash(it.orderId));
    }
  }
}

/** A job's reports to the groups and the wash: neither prepared any more nor waiting to be sent. */
function dropJobReports(orderId: string) {
  for (const id of [orderId, `ready:${orderId}`, `wash:${orderId}`]) {
    clearTimeout(checkins.get(id));
    checkins.delete(id);
  }
  clearTimeout(agreeing.get(orderId));
  agreeing.delete(orderId);
  forgetAsks(waAsks().filter((a) => a.item.note?.orderId === orderId).map((a) => a.id));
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
  if (waited || stale.length) later(agreeing, orderId, DELAY.agree, () => agreed(orderId));
}

let started = false;
/** Once, at the app's start. */
export function startWaAuto() {
  if (started) return;
  started = true;
  onLocalWrites((writes) => void heard(writes).catch(() => undefined));
}
