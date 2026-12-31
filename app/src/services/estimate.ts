import { isToSend } from '../domain/flow';
import { notePrices } from './priceBook';
import { db, uid } from '../db/db';
import { addDays, nowIso } from '../domain/dates';
import {
  byPosition,
  canMarkDone,
  decisionPatch,
  isAwaitingClient,
  isAwaitingDisassembly,
  itemAmounts,
  itemOff,
  itemRangeGross,
  itemTitle,
  lineName,
  noCallLimitRemaining,
  resolveBlockB,
  summarize,
} from '../domain/items';
import { discountBase, discountHolds, discountWith } from '../domain/discount';
import type {
  Block,
  DecisionKind,
  DecisionVia,
  EstimateVersion,
  ItemDecision,
  Order,
  OrderEvent,
  OrderItem,
  SendVia,
  SnapshotItem,
  VersionKind,
  WholeQuote,
} from '../domain/types';
import { toldLines, toldNow, neverSent, unsaidIn, wholeLines } from '../domain/wholeQuote';
import type { LinePrice } from '../domain/vat';
import { fitDiscount, syncDiscount } from './discount';
import { oneAtATime } from './serial';
import { AppError } from './errors';
import { addMedia, deleteMedia } from './media';
import { logEvent, tryStage } from './orders';
import { getSettings } from './settings';
import { syncLabourNames } from './labourName';
import { keepLabour, placeLabourLast, usualLabourWords, wantsLabour } from './labourLine';
import { LABOUR_JOIN, labourWords, plainLabour, typedOwnName, workSaid } from '../domain/labourName';
import { nameCount, qtyShort } from '../domain/sides';
import { tidyDetail } from '../domain/lineDetail';
import { lineChangeOf } from '../domain/jobHistory';
import { bySections, isApart, newLinePlace, sectionsOf } from '../domain/lineGroups';
import { aiTrust } from './aiTrust';
import { followLine, followStepsOf, settleFollowUps } from './followUps';

export type NewItem = Partial<OrderItem> & Pick<OrderItem, 'kind' | 'block'>;

const LOCKED_FIELDS: (keyof OrderItem)[] = ['kind', 'block', 'qty', 'unitPriceFils', 'unitGrossFils', 'lineOff', 'priceMinFils', 'priceMaxFils', 'titleRu', 'titleEn', 'customerSupplied', 'vatRateBp'];

/** `id` — v1.133: a part a mechanic asked for himself keeps its own story's number (services/partChecks.ts). */
export async function addItem(orderId: string, input: NewItem, { id }: { id?: string } = {}): Promise<OrderItem> {
  const settings = await getSettings();
  const now = nowIso();
  const item: OrderItem = {
    qty: 1,
    unit: 'pcs',
    unitPriceFils: 0,
    vatRateBp: settings.vatRateBp,
    done: false,
    ...input,
    id: id ?? uid(),
    orderId,
    approvalState: 'draft',
    procurementStatus: input.kind === 'part' && !input.customerSupplied ? input.procurementStatus ?? 'needed' : undefined,
    createdAt: now,
  };
  if (!item.titleRu?.trim() && !item.titleEn?.trim()) throw new AppError('err.titleRequired');
  // v1.45 (#40): a job with groups — the group of the tab it was added on (`input.group`), else the job's; aside if not the job's.
  // The discount is the job's, of no group.
  delete item.group;
  if (item.unconfirmed === 'group') delete item.unconfirmed;
  const order = item.kind === 'discount' ? undefined : await db.orders.get(orderId);
  const place = order ? newLinePlace(order, input.group) : null;
  if (place) {
    item.group = place.group;
    if (place.unconfirmed && !item.unconfirmed) item.unconfirmed = place.unconfirmed;
  }
  Object.assign(item, capitals(item, item));
  // How many the name says, put at once — no question (v0.85, the owner: «LINK ROD LEFT AND RIGHT — это уже 2»).
  const said = qtyShort(item);
  if (said) {
    item.qty = said;
    item.qtyByName = said;
  }
  await db.transaction('rw', db.items, db.events, async () => {
    await db.items.add(item);
    const fils = itemAmounts(item).gross;
    await logEvent(orderId, 'item_added', { itemId: item.id, title: item.titleRu || item.titleEn, block: item.block, ...(fils ? { fils } : {}) });
  });
  // A part added — the labour charge says it; a labour charge added — says the parts (v0.80).
  await syncLabourNames(orderId);
  return item;
}

/**
 * The labour charge brought by a job's first part (v0.90, the owner's note #70: «всегда внизу должна быть оплата труда… чтоб
 * я сам каждый раз не добавлял… если я принудительно это сам не убираю»): added by the app — in the garage's own words,
 * named by the parts and priced by the history (services/labourLine.ts) — and kept last of the lines. A line added by hand
 * calls it (the quick sheet, a line's card); the documents carried over, the demo and the services' own work do not. One at a time a
 * job (v1.151): two lines typed fast — each looked for a labour charge before the other's was there, and two came.
 */
export function ensureLabourLine(orderId: string, group?: string): Promise<OrderItem | undefined> {
  return oneAtATime(`labour-line:${orderId}`, () => labourLineOf(orderId, group));
}

async function labourLineOf(orderId: string, group?: string): Promise<OrderItem | undefined> {
  // v1.45 (#40): of the group the lines were added to (each alternative its own labour); none — the job's.
  const added = (await wantsLabour(orderId, group)) ? await addItem(orderId, { kind: 'labor', block: 'A', qty: 1, titleEn: await usualLabourWords(), autoLabour: true, ...(group ? { group } : {}) }) : undefined;
  // v1.76: the services the parts bring (an alignment, the discs' skimming, the AC's gas) — where a line is added by hand, as the labour.
  await ensureFollowUps(orderId);
  await placeLabourLast(orderId);
  return added;
}

/**
 * The labour charge put by hand (v1.129, note №150: «иногда запчасти сам клиент привозит, и мне придется только добавить оплату труда и
 * его описание, из него чтобы автоматическая составила умную цену из прайс листа»): `text` — what the work is, kept as typed after the
 * garage's own labour words; none — named by the job's parts. Priced by the list, the history and the AI as any labour charge —
 * unless `price` is said. Last of the lines.
 */
export async function addLabour(orderId: string, input: { text?: string; group?: string; price?: Partial<Pick<OrderItem, 'unitPriceFils' | 'unitGrossFils' | 'vatRateBp' | 'zeroByHand'>> } = {}): Promise<OrderItem> {
  const said = workSaid(input.text ?? '');
  const usual = labourWords(await usualLabourWords());
  const words = plainLabour(usual) ? usual : 'LABOUR CHARGES';
  // (typed in Russian — the Russian title; its English name comes from the AI, as any line's)
  const titles = !said ? { titleEn: words } : /[а-яё]/i.test(said) ? { titleRu: `ОПЛАТА ТРУДА${LABOUR_JOIN}${said}` } : { titleEn: `${words}${LABOUR_JOIN}${said}` };
  const item = await addItem(orderId, { kind: 'labor', block: 'A', qty: 1, ...titles, ...(said ? { ownName: true } : {}), ...input.price, ...(input.group ? { group: input.group } : {}) });
  // Put by hand — wanted on this job again, had it been taken off (not one of the draft's or the recommendations': they are not the job's).
  const order = await db.orders.get(orderId);
  if (order?.labourOff && !isApart(order, item.group)) await keepLabour(orderId, true);
  await ensureLabourLine(orderId, input.group);
  return (await db.items.get(item.id)) ?? item;
}

/**
 * The services a job's parts bring by themselves (v1.76, domain/followUps.ts — the owner: «если… позиции, которые связаны с рулевым
 * управлением… alignment… сумма фиксированная, 100 дирхамов… приложение из позиции сразу определяло и сразу добавляло»; «колодки… диск
 * скимминг… на каждый диск… 30»): each missing one added (the garage's own name, the owner's price or the history's), the app's own
 * ones put right by the parts. Called where a line is added by hand (with the labour charge), a line renamed, the AI's word heard;
 * the documents carried over, the demo and the services' own work do not. Returns the lines added.
 */
export async function ensureFollowUps(orderId: string): Promise<OrderItem[]> {
  const now = await followStepsOf(orderId);
  if (!now) return [];
  const added: OrderItem[] = [];
  for (const s of now.steps) {
    if (s.do !== 'add') continue;
    // The app's own taken into the bin when its parts went (not by hand): the same line back, counted as the parts are now.
    const order = (await db.orders.get(orderId)) ?? now.order;
    const binned = order.removedLines?.find((r) => r.item.follow?.id === s.want.id && r.item.approvalState === 'draft' && (r.item.group ?? '') === (s.want.group ?? ''));
    if (binned?.item.follow) {
      const item: OrderItem = { ...binned.item, qty: s.want.qty, follow: { ...binned.item.follow, qty: s.want.qty, for: s.want.causes } };
      await db.transaction('rw', db.items, db.orders, async () => {
        if (!(await db.items.get(item.id))) await db.items.add(item);
        await db.orders.update(orderId, { removedLines: (order.removedLines ?? []).filter((r) => r.item.id !== item.id) });
      });
      added.push(item);
    } else added.push(await addItem(orderId, await followLine(order, s.want)));
  }
  // (each add settles the rest; what is left — the counts of the app's own)
  if (!added.length) await settleFollowUps(orderId);
  return added;
}

/**
 * A job template's lines at once (audit 27/11: the templates were only seeded — now a chip in «Добавить позицию»).
 * `prices[k]` — the k-th line's price from the garage's history (this car, customer, model…), when it had one: the
 * template's own price is a starting figure, not the garage's. The job's labour charge stays last (`ensureLabourLine`).
 */
export async function addTemplate(
  orderId: string,
  templateId: string,
  block: Block = 'A',
  prices: ((Pick<OrderItem, 'unitPriceFils'> & Partial<Pick<OrderItem, 'unitGrossFils' | 'vatRateBp' | 'histPrice'>>) | null)[] | 'none' = [],
  group?: string,
): Promise<OrderItem[]> {
  const t = await db.jobTemplates.get(templateId);
  if (!t) throw new AppError('err.notFound');
  const out: OrderItem[] = [];
  const none = { unitPriceFils: 0, unitGrossFils: undefined };
  for (const [k, ti] of t.items.entries()) {
    // 'none' (v1.62, «Добавить позицию»: the price is not known yet) — neither the history's nor the template's figure; `null` —
    // that line so (v1.73: a template's service takes its own price by the nearest car, its parts none).
    const p = prices === 'none' ? null : prices[k];
    const price = p === null ? none : p?.unitPriceFils ? p : {};
    out.push(await addItem(orderId, { ...ti, ...price, block: block === 'A' ? ti.block : block, templateId, ...(group ? { group } : {}) }));
  }
  await ensureLabourLine(orderId, group);
  return out;
}

/**
 * A line the customer declined on an earlier visit, on this job again (audit 27/11): a new draft with its name, number
 * and price then — the earlier visit's line and its «no» stay as they were.
 */
export async function addDeclinedBack(orderId: string, itemId: string, /** v1.151: the group open on the job. */ group?: string): Promise<OrderItem> {
  const was = await db.items.get(itemId);
  if (!was) throw new AppError('err.notFound');
  const added = await addItem(orderId, {
    kind: was.kind,
    block: 'A',
    qty: was.qty,
    unit: was.unit,
    titleRu: was.titleRu,
    titleEn: was.titleEn,
    unitPriceFils: was.unitPriceFils,
    ...(was.unitGrossFils !== undefined ? { unitGrossFils: was.unitGrossFils } : {}),
    ...(was.vatRateBp !== undefined ? { vatRateBp: was.vatRateBp } : {}),
    ...(was.partNumber ? { partNumber: was.partNumber } : {}),
    ...(group ? { group } : {}),
  });
  await ensureLabourLine(orderId, group);
  return added;
}

/**
 * A line changed. What a person sees of it that changed (price, cost, quantity, name, description, supplier) goes into the
 * job's journal as it was and is (v1.35, «История» — domain/jobHistory.ts); `log: false` — the caller says it itself
 * (`repriceLine`, `setLineQty`).
 */
export async function updateItem(id: string, patch: Partial<OrderItem>, opts: { log?: boolean } = {}): Promise<void> {
  const item = await db.items.get(id);
  if (!item) throw new AppError('err.notFound');
  if (item.approvalState !== 'draft' && LOCKED_FIELDS.some((f) => f in patch && patch[f] !== item[f])) {
    throw new AppError('err.itemSent');
  }
  const next: Partial<OrderItem> = item.approvalState === 'draft' ? { ...patch, ...capitals(patch, item) } : patch;
  if (item.approvalState === 'draft') {
    const named = { ...item, ...next };
    const renamed = (next.titleEn !== undefined && next.titleEn !== item.titleEn) || (next.titleRu !== undefined && next.titleRu !== item.titleRu);
    const typedQty = next.qty !== undefined && next.qty !== item.qty;
    // A new name says how many (v0.85): put so, no question. The quantity typed less by hand: the price is for all of
    // them (as «Цена за N»), nothing to warn about.
    if (renamed && !typedQty) {
      const said = qtyShort(named);
      if (said) {
        next.qty = said;
        next.qtyByName = said;
      }
    } else if (typedQty) {
      next.qtyByName = undefined;
      const n = nameCount(named.titleEn || named.titleRu || '');
      if (n && next.qty! < n && named.kind === 'part') next.qtyNoted = n;
    }
  }
  // A labour charge renamed by hand keeps its name; plain labour words again — named by the parts (v0.80).
  if (item.kind === 'labor' && ((next.titleEn !== undefined && next.titleEn !== item.titleEn) || (next.titleRu !== undefined && next.titleRu !== item.titleRu)))
    next.ownName = typedOwnName(item, next, await db.items.where('orderId').equals(item.orderId).toArray());
  // A cost typed by hand is no longer the AI's (v0.86).
  if ('costPriceFils' in patch && !('costAi' in patch) && item.costAi && patch.costPriceFils !== item.costPriceFils) {
    next.costAi = undefined;
    aiTrust('reply', 'edited');
  }
  // v1.48 (audit У1): a name, a description or a labour charge the AI wrote, changed by hand — counted (services/aiTrust.ts).
  const title = (i: Partial<OrderItem>) => i.titleRu || i.titleEn || '';
  const titled = (next.titleRu !== undefined && next.titleRu !== item.titleRu) || (next.titleEn !== undefined && next.titleEn !== item.titleEn);
  if (titled && item.aiName && item.aiName.to !== item.aiName.from && title(item) === item.aiName.to) aiTrust('name', 'edited');
  if (next.detail !== undefined && next.detail !== item.detail && item.aiDetail && item.aiDetail.to !== item.aiDetail.from && item.detail === item.aiDetail.to) aiTrust('detail', 'edited');
  // v1.106: the description the AI read off the supplier's words, changed by hand
  else if (next.detail !== undefined && next.detail !== item.detail && item.autoDetail?.by === 'ai' && item.detail === item.autoDetail.text) aiTrust('detail', 'edited');
  if (titled && item.kind === 'labor' && item.labourAi?.text && title(item).includes(item.labourAi.text) && next.ownName) aiTrust('labour', 'edited');
  // v1.85: the labour of a work the price list does not know, put by the AI, changed by hand.
  if (item.labourGuess?.ai && item.unitPriceFils === item.labourGuess.fils && 'unitPriceFils' in patch && patch.unitPriceFils !== item.unitPriceFils) aiTrust('labourPrice', 'edited');
  // …and no longer a supplier's answer's to move (v1.04).
  if ('costPriceFils' in patch && !('costBy' in patch) && item.costBy && patch.costPriceFils !== item.costPriceFils) next.costBy = undefined;
  // …and no longer the history's (v1.06).
  if ('costPriceFils' in patch && !('costFrom' in patch) && item.costFrom && patch.costPriceFils !== item.costPriceFils) next.costFrom = undefined;
  // v1.139: when its price came — a quote is ready to be told from then on.
  // (his own part, «0» by hand — nothing to price: settled as well)
  const settled = (i: Pick<OrderItem, 'unitPriceFils' | 'zeroByHand' | 'customerSupplied'>) => !!i.unitPriceFils || !!i.zeroByHand || !!i.customerSupplied;
  if (settled(item) !== settled({ ...item, ...next })) next.pricedAt = settled(item) ? undefined : nowIso();
  await db.items.update(id, next);
  if (opts.log !== false) {
    const change = lineChangeOf(item, { ...item, ...next });
    if (change) await logEvent(item.orderId, 'line_changed', { ...change });
  }
  await syncLabourNames(item.orderId);
  // A part's offers (a supplier's answer read, a price typed on it): into the price book (v0.91.7).
  if ('offers' in patch) await notePrices(id);
}

/** Work and parts are named in capitals (a discount keeps its words): the titles of `patch`, as they will be stored. */
function capitals(patch: Partial<OrderItem>, item: Pick<OrderItem, 'kind'>): Partial<OrderItem> {
  if ((patch.kind ?? item.kind) === 'discount') return {};
  const out: Partial<OrderItem> = {};
  if (patch.titleRu) out.titleRu = lineName(patch.titleRu.trim(), 'labor');
  if (patch.titleEn) out.titleEn = lineName(patch.titleEn.trim(), 'labor');
  return out;
}

/**
 * A line's photos (the part, the worn one, the damage): the ones kept in this order, then new ones.
 * A photo taken off is deleted unless a quote already sent holds it (what the customer saw stays).
 */
export async function setLinePhotos(itemId: string, keep: string[], files: Blob[]): Promise<void> {
  const item = await db.items.get(itemId);
  if (!item) throw new AppError('err.notFound');
  const before = item.mediaIds ?? [];
  const added: string[] = [];
  for (const file of files) added.push((await addMedia({ ownerType: 'item', ownerId: itemId, slot: 'photo', file })).id);
  const next = [...keep.filter((id) => before.includes(id)), ...added];
  await db.items.update(itemId, { mediaIds: next.length ? next : undefined });
  for (const id of before.filter((x) => !next.includes(x))) {
    const m = await db.media.get(id);
    const sent = await db.versions.filter((v) => v.mediaIds.includes(id)).count();
    if (m && m.slot === 'photo' && !m.locked && !sent) await deleteMedia(id);
  }
}

/** Photos put to those a line has (v1.152: the camera of its left swipe) — the line's own as they are now, whatever the screen shows. */
export async function addLinePhotos(itemId: string, files: Blob[]): Promise<void> {
  await setLinePhotos(itemId, (await db.items.get(itemId))?.mediaIds ?? [], files);
}

/** Delete a draft item; returns it so the screen can offer "Undo". */
export async function removeItem(id: string): Promise<OrderItem | undefined> {
  const item = await db.items.get(id);
  if (!item) return undefined;
  if (item.approvalState !== 'draft') throw new AppError('err.itemSent');
  await db.items.delete(id);
  return item;
}

/** Undo for `removeItem`: put the same draft back (only drafts can be removed, so nothing was sent). */
export async function restoreItem(item: OrderItem): Promise<void> {
  if (item.approvalState !== 'draft') throw new AppError('err.itemSent');
  if (await db.items.get(item.id)) return;
  await db.items.add(item);
}

function snapshotItem(i: OrderItem, lang: 'ru' | 'en', sections: ReturnType<typeof sectionsOf> = null): SnapshotItem {
  const a = itemAmounts(i);
  const r = itemRangeGross(i);
  return {
    itemId: i.id,
    kind: i.kind,
    block: i.block,
    title: itemTitle(i, lang),
    qty: i.qty,
    unit: i.unit,
    net: a.net,
    vat: a.vat,
    gross: a.gross,
    // Its own discount (v0.82): the quote prints it in the line's Discount column.
    ...(itemOff(i) ? { discountFils: itemOff(i) } : {}),
    vatRateBp: i.vatRateBp,
    minGross: i.block === 'B' && !i.bNeeded ? r.min : undefined,
    maxGross: i.block === 'B' && !i.bNeeded ? r.max : undefined,
    urgency: i.urgency,
    ifNotDone: (lang === 'ru' ? i.ifNotDoneRu || i.ifNotDoneEn : i.ifNotDoneEn || i.ifNotDoneRu) || undefined,
    customerSupplied: i.customerSupplied,
    // v1.19.4: its description, as it was when the version went
    ...(tidyDetail(i.detail) ? { detail: tidyDetail(i.detail) } : {}),
    // v1.56: the job's part it is in (the quote prints a section each)
    ...(sections?.name(i) ? { section: sections.name(i) } : {}),
  };
}

/** These lines of a job as a quote shows them (v1.51): each as it is now, in this order, with the totals of them all. */
export function wholeQuote(lines: OrderItem[], lang: 'ru' | 'en', sections: ReturnType<typeof sectionsOf> = null): WholeQuote {
  const sum = summarize(lines);
  return { items: bySections(lines, sections).map((i) => snapshotItem(i, lang, sections)), fixedGross: sum.fixedGross, maxGross: sum.maxGross, recommendedGross: sum.recommendedGross };
}

/**
 * A quote as it goes again (the reminder, «Смета» from a chat — v1.51): one sent before v1.51 with only its own lines carries the
 * whole job as the customer has been told it now (`toldLines`); the others — as they are. A yes said in the app of which something was taken
 * back (v1.118, `unsaidIn` — by the job's journal) — as told now too: what is in the draft again does not go.
 */
export function quoteAgain(v: EstimateVersion, items: OrderItem[], job?: { order: Order; events: OrderEvent[] }): EstimateVersion {
  if (job && unsaidIn(v, job.order, items, job.events).size) return { ...v, whole: wholeQuote(toldNow(items), v.language, sectionsOf(job.order, items)) };
  const told = toldLines(v, items);
  return told ? { ...v, whole: wholeQuote(told, v.language) } : v;
}

export interface SendOptions {
  via: SendVia;
  reason?: string;
  kind?: VersionKind;
  /** v1.52: written by «Готово» for lines never told — no quote went anywhere (`EstimateVersion.atInvoice`). */
  atInvoice?: true;
  /** v1.110: only these drafts (and the discount) — the lines the customer saw and agreed to; the others stay drafts. */
  only?: string[];
}

/**
 * The next estimate version from the draft items (not saved), or from `lines` (a new price told in
 * person). Numbers run on through withdrawn versions too: the customer may have seen one, so the next is
 * never "v1" again.
 */
async function buildVersion(orderId: string, opts: SendOptions, lines?: OrderItem[]): Promise<{ version: EstimateVersion; drafts: OrderItem[]; order: Order }> {
  const [order, settings] = await Promise.all([db.orders.get(orderId), getSettings()]);
  if (!order) throw new AppError('err.notFound');
  // In the job's order (moved by hand, then as added): the quotation and the message list them as the job screen does.
  // (Not the unconfirmed ones — v0.88: they stay on the job, out of the quote.)
  const all = (await db.items.where('orderId').equals(orderId).sortBy('createdAt')).sort(byPosition);
  const drafts = lines ?? all.filter((i) => isToSend(i) && (!opts.only || i.kind === 'discount' || opts.only.includes(i.id)));
  // (a discount alone, with no line it is taken off, is no quote)
  if (drafts.length === 0 || !discountBase(lines ?? all).length) throw new AppError('err.nothingToSend');
  // v1.51: the whole job in it — the lines agreed, done or waiting from before beside the ones going now, and the total of them all.
  const whole = wholeLines(all, drafts);
  // v1.56: the job's parts — a section each, in the quote and its whole (domain/lineGroups.ts).
  const sections = sectionsOf(order, all);
  const before = await db.versions.where('orderId').equals(orderId).toArray();
  const prev = before.length;
  // (v1.111: the parts agreed in person before any quote — the one that goes now is his first; the groups or options that went to him
  // in one PDF were a quote too)
  const first = prev > 0 && before.every(neverSent) && !order.groupsSent && !order.quoteOptions?.some((o) => o.sentAt);
  const lang = order.docLanguage;
  const sum = summarize(drafts);
  const now = nowIso();
  const version: EstimateVersion = {
    id: uid(),
    orderId,
    number: prev + 1,
    kind: opts.kind ?? (prev === 0 ? 'initial' : 'supplement'),
    reason: opts.reason?.trim() || undefined,
    language: lang,
    items: bySections(drafts, sections).map((i) => snapshotItem(i, lang, sections)),
    fixedGross: sum.fixedGross,
    maxGross: sum.maxGross,
    recommendedGross: sum.recommendedGross,
    mediaIds: [...new Set(drafts.flatMap((i) => i.mediaIds ?? []))],
    status: 'sent',
    validUntil: addDays(now, settings.estimateValidityDays),
    sentAt: now,
    sentVia: opts.via,
    ...(whole ? { whole: wholeQuote(whole, lang, sections) } : {}),
    ...(opts.atInvoice ? { atInvoice: true as const } : {}),
    ...(first && !neverSent({ sentVia: opts.via }) ? { first: true as const } : {}),
  };
  return { version, drafts, order };
}

/**
 * Freeze all draft items into a new estimate version (v1, v2...) and mark them as waiting for the
 * customer. Called when the estimate really goes out (the message is sent, or the customer is there).
 */
export async function sendVersion(orderId: string, opts: SendOptions): Promise<EstimateVersion> {
  // A percentage discount is counted on the lines as they are now (at the invoice — on those that go on it).
  await syncDiscount(orderId, { billed: opts.atInvoice });
  const { version, drafts, order } = await buildVersion(orderId, opts);
  await db.transaction('rw', db.versions, db.items, db.events, async () => {
    await db.versions.add(version);
    for (const i of drafts) {
      await db.items.update(i.id, {
        approvalState: 'pending',
        lastVersionId: version.id,
        introducedInVersionId: i.introducedInVersionId ?? version.id,
      });
    }
    await logEvent(orderId, 'version_sent', { number: version.number, via: opts.via, fixed: version.fixedGross, max: version.maxGross });
  });
  if (order.stage === 'diagnostics') await tryStage(orderId, 'awaiting_approval');
  return version;
}

/**
 * Take back items that wait for the customer's answer — sent by mistake, or to change them: they are
 * drafts again (or, with `cancel`, leave the estimate). The version stays as it was sent (history); when
 * nothing in it waits any more it is "answered" (the customer answered some) or "withdrawn".
 */
export async function withdrawItems(itemIds: string[], opts: { cancel?: boolean; /** v1.151: said in the journal by who asked (a discount changed). */ quiet?: boolean } = {}): Promise<number> {
  return db.transaction('rw', db.items, db.versions, db.decisions, db.events, async () => {
    const items = (await db.items.bulkGet(itemIds)).filter((i): i is OrderItem => !!i && i.approvalState === 'pending');
    if (!items.length) return 0;
    const versionIds = new Set(items.map((i) => i.lastVersionId).filter((v): v is string => !!v));
    // A fresh draft: a block B choice made earlier ("do if needed") is asked again with the next version.
    for (const i of items) await db.items.update(i.id, { approvalState: opts.cancel ? 'cancelled' : 'draft', lastVersionId: undefined, bChoice: undefined });
    await followDiscounts(items[0].orderId, items.map((i) => i.id));
    for (const vid of versionIds) await settleVersion(vid);
    if (!opts.quiet) await logEvent(items[0].orderId, opts.cancel ? 'items_removed' : 'items_withdrawn', { count: items.length, titles: items.map((i) => i.titleRu || i.titleEn).join(', ') });
    return items.length;
  });
}

/**
 * The job's discount after its lines changed (v1.154.1) — answered, taken back, taken off, at a new price (`itemIds`); inside that
 * transaction (items, versions, decisions, events). It is the price of lines, so it goes with them:
 * — told in a quote: with its lines' answer (domain/discount.ts `discountWith`; `how` — that answer's own words, `said` — what it says of
 *   discounts). The last line agreed by a swipe left it waiting alone — an answer nobody owed;
 * — agreed: a draft again when the lines its percentage was of are not the same any more (`discountHolds`), or none of those agreed by the
 *   same yes is left — alone it was agreed on nothing, and the next quote went without it;
 * — a draft in per cent: counted anew on what is left (`fitDiscount`).
 */
export async function followDiscounts(orderId: string, itemIds: string[], how?: Pick<ItemDecision, 'via' | 'note' | 'atInvoice' | 'decidedAt'>, said?: Map<string, DecisionKind>): Promise<void> {
  const items = await db.items.where('orderId').equals(orderId).toArray();
  const byId = new Map(items.map((i) => [i.id, i]));
  const linesOf = (list: SnapshotItem[]) => list.map((s) => byId.get(s.itemId)).filter((i): i is OrderItem => !!i && i.kind !== 'discount');
  /** The lines the discount of this quote was counted on: every line the job had then. */
  const overOf = (v: EstimateVersion) => linesOf((v.whole ?? v).items);
  const byVersion = new Map<string, OrderItem[]>();
  for (const i of items) if (i.kind === 'discount' && i.lastVersionId && (i.approvalState === 'pending' || i.approvalState === 'approved')) byVersion.set(i.lastVersionId, [...(byVersion.get(i.lastVersionId) ?? []), i]);
  for (const [versionId, all] of byVersion) {
    const version = await db.versions.get(versionId);
    const decided = await db.decisions.where('orderId').equals(orderId).toArray();
    const waiting = all.filter((i) => i.approvalState === 'pending');
    if (waiting.length && version) {
      const told = linesOf(version.items);
      const his = said && waiting.map((i) => said.get(i.id)).find(Boolean);
      // (a quote of nothing but the discount — given after the invoice — or one left waiting alone by an older version: answered itself)
      const alone = !told.length || (!itemIds.length && !told.some(isAwaitingClient));
      const next = told.length ? discountWith(told, waiting, overOf(version)) : his === 'approve' ? 'approve' : undefined;
      const no = his === 'decline' && (alone || (next === 'draft' && !items.some((i) => i.kind !== 'discount' && i.approvalState === 'approved')));
      if (no || next === 'approve') {
        // (the last line waiting was taken off the job: agreed as the rest of the quote was)
        const yes = how ?? decided.filter((x) => x.versionId === versionId && x.decision === 'approve').sort((x, y) => x.decidedAt.localeCompare(y.decidedAt)).at(-1);
        const decision = no ? 'decline' : 'approve';
        for (const i of waiting) {
          await db.items.update(i.id, decisionPatch(i, decision));
          await db.decisions.add({ id: uid(), versionId, itemId: i.id, orderId, decision, via: yes?.via ?? 'in_person', decidedAt: how?.decidedAt ?? nowIso(), note: yes?.note, ...(how?.atInvoice ? { atInvoice: true as const } : {}) });
        }
      } else if (next === 'draft') for (const i of waiting) await db.items.update(i.id, { approvalState: 'draft', lastVersionId: undefined });
      if (no || next) await settleVersion(versionId);
    }
    const agreed = all.filter((i) => i.approvalState === 'approved');
    if (!agreed.length || !itemIds.length) continue;
    const at = decided.filter((d) => d.itemId === agreed[0].id && d.decision === 'approve').map((d) => d.decidedAt).sort().at(-1);
    const withIt = new Set(decided.filter((d) => d.decision === 'approve' && d.decidedAt === at && byId.get(d.itemId)?.kind !== 'discount').map((d) => d.itemId));
    const over = version ? overOf(version) : [];
    const other = agreed.some((i) => i.discountPctBp) && over.some((i) => itemIds.includes(i.id)) && !discountHolds(agreed, over);
    const none = itemIds.some((id) => withIt.has(id)) && !items.some((i) => withIt.has(i.id) && i.approvalState === 'approved');
    if (other || none) for (const i of agreed) await db.items.update(i.id, { approvalState: 'draft', lastVersionId: undefined, done: false, doneAt: undefined });
  }
  await fitDiscount(orderId);
}

/** A quote with nothing in it waiting any more: «answered» — the customer answered some of it — or «withdrawn». */
async function settleVersion(versionId: string): Promise<void> {
  const v = await db.versions.get(versionId);
  if (!v || v.status !== 'sent') return;
  if ((await db.items.bulkGet(v.items.map((s) => s.itemId))).some((i) => i?.approvalState === 'pending')) return;
  const answered = (await db.decisions.where('versionId').equals(versionId).count()) > 0;
  await db.versions.update(versionId, answered ? { status: 'answered', answeredAt: nowIso() } : { status: 'withdrawn' });
}

/** The version that "send" would freeze now, without freezing it (to show the message before it goes). */
export async function previewVersion(orderId: string, opts: SendOptions): Promise<EstimateVersion> {
  await syncDiscount(orderId);
  return (await buildVersion(orderId, opts)).version;
}

export interface DecisionInput {
  itemId: string;
  decision: DecisionKind;
}

/** Record the customer's answer for items of a version. */
export async function recordDecisions(versionId: string, decisions: DecisionInput[], via: DecisionVia, note?: string, opts: { atInvoice?: true } = {}): Promise<void> {
  const version = await db.versions.get(versionId);
  if (!version) throw new AppError('err.notFound');
  const now = nowIso();
  await db.transaction('rw', db.items, db.decisions, db.versions, db.events, async () => {
    const said = new Map<string, DecisionKind>();
    const lines: string[] = [];
    for (const d of decisions) {
      const item = await db.items.get(d.itemId);
      if (!item || item.approvalState !== 'pending') continue;
      // (a discount is the price of its lines: it goes with what he said of them — `followDiscounts`)
      if (item.kind === 'discount') {
        said.set(item.id, d.decision);
        continue;
      }
      lines.push(item.id);
      await db.items.update(item.id, decisionPatch(item, d.decision));
      await db.decisions.add({ id: uid(), versionId, itemId: item.id, orderId: version.orderId, decision: d.decision, via, decidedAt: now, note, ...(opts.atInvoice ? { atInvoice: true as const } : {}) });
    }
    await followDiscounts(version.orderId, lines, { via, decidedAt: now, note, ...(opts.atInvoice ? { atInvoice: true as const } : {}) }, said);
    const items = await db.items.bulkGet(version.items.map((s) => s.itemId));
    const open = items.filter((i) => i && i.approvalState === 'pending' && !isAwaitingDisassembly(i));
    if (open.length === 0 && version.status === 'sent') await db.versions.update(versionId, { status: 'answered', answeredAt: now });
    await logEvent(version.orderId, 'decision', {
      version: version.number,
      via,
      note,
      approved: decisions.filter((d) => d.decision === 'approve').length,
      declined: decisions.filter((d) => d.decision === 'decline').length,
    });
  });
}

/**
 * A new price for a line the customer agreed to, told to them in person: the line at its new price goes
 * in as a version of its own ("price change" — like a discount given at the counter), agreed at once.
 * What was sent and agreed before stays as it was.
 */
export async function agreeNewPrice(item: OrderItem, price: LinePrice | Pick<OrderItem, 'qty'>): Promise<EstimateVersion> {
  if (item.approvalState !== 'approved') throw new AppError('err.itemSent');
  return db.transaction('rw', [db.versions, db.items, db.decisions, db.events, db.orders, db.settings], async () => {
    await db.items.update(item.id, { ...price });
    // (a percentage is of the new price — in this version's whole job too)
    await followDiscounts(item.orderId, [item.id]);
    const { version } = await buildVersion(item.orderId, { via: 'in_person', kind: 'price_change' }, [{ ...item, ...price }]);
    const agreed: EstimateVersion = { ...version, status: 'answered', answeredAt: version.sentAt };
    await db.versions.add(agreed);
    await db.items.update(item.id, { lastVersionId: agreed.id });
    await db.decisions.add({ id: uid(), versionId: agreed.id, itemId: item.id, orderId: item.orderId, decision: 'approve', via: 'in_person', decidedAt: agreed.sentAt });
    return agreed;
  });
}

/**
 * Drafts the customer agreed to before any quote of them went (v1.111, №128: only the parts about to be bought — `sendVersion` freezes
 * every draft of the job): a version of only these lines, answered already, and his yes to each. Not «sent»: nothing went to him, and
 * the boss is not told of an estimate.
 */
export async function agreeDrafts(orderId: string, itemIds: string[], via: DecisionVia, note?: string): Promise<string[]> {
  await syncDiscount(orderId);
  const lines = (await db.items.bulkGet(itemIds)).filter((i): i is OrderItem => !!i && i.orderId === orderId && i.kind !== 'discount' && isToSend(i)).sort(byPosition);
  if (!lines.length) return [];
  const { version } = await buildVersion(orderId, { via: 'in_person' }, lines);
  const agreed: EstimateVersion = { ...version, status: 'answered', answeredAt: version.sentAt };
  await db.transaction('rw', db.versions, db.items, db.decisions, db.events, async () => {
    await db.versions.add(agreed);
    for (const i of lines) {
      await db.items.update(i.id, { ...decisionPatch(i, 'approve'), lastVersionId: agreed.id, introducedInVersionId: i.introducedInVersionId ?? agreed.id });
      await db.decisions.add({ id: uid(), versionId: agreed.id, itemId: i.id, orderId, decision: 'approve', via, decidedAt: agreed.sentAt, ...(note ? { note } : {}) });
    }
    await logEvent(orderId, 'decision', { version: agreed.number, via, note, approved: lines.length, declined: 0 });
  });
  return lines.map((i) => i.id);
}

export async function limitRemaining(orderId: string): Promise<{ limit: number; remaining: number }> {
  const [intake, items, decisions] = await Promise.all([
    db.inspections.where('orderId').equals(orderId).filter((i) => i.kind === 'intake').first(),
    db.items.where('orderId').equals(orderId).toArray(),
    db.decisions.where('orderId').equals(orderId).toArray(),
  ]);
  const limit = intake?.conditions?.noCallLimitFils ?? 0;
  return { limit, remaining: noCallLimitRemaining(limit, items, decisions) };
}

/** Approve all draft items within the customer's no-call limit (signed in the intake act). */
export async function approveByLimit(orderId: string, reason?: string): Promise<EstimateVersion> {
  const drafts = (await db.items.where('orderId').equals(orderId).toArray()).filter(isToSend);
  const total = drafts.reduce((s, i) => s + itemAmounts(i).gross, 0);
  const { remaining } = await limitRemaining(orderId);
  if (drafts.length === 0) throw new AppError('err.nothingToSend');
  if (total > remaining) throw new AppError('err.overLimit');
  const v = await sendVersion(orderId, { via: 'limit', reason, kind: 'supplement' });
  await recordDecisions(v.id, drafts.map((d) => ({ itemId: d.id, decision: 'approve' as const })), 'limit');
  return v;
}

/** After disassembly: is the block B item needed and at what net price? */
export async function resolveB(itemId: string, needed: boolean, actualNetFils: number) {
  const item = await db.items.get(itemId);
  if (!item) throw new AppError('err.notFound');
  const outcome = resolveBlockB(item, needed, actualNetFils);
  await db.transaction('rw', db.items, db.decisions, db.versions, db.events, async () => {
    await db.items.update(itemId, outcome.patch);
    await followDiscounts(item.orderId, [itemId]);
    if (outcome.kind === 'auto_approved' && item.lastVersionId) {
      await db.decisions.add({
        id: uid(),
        versionId: item.lastVersionId,
        itemId,
        orderId: item.orderId,
        decision: 'approve',
        via: 'b_preapproved',
        decidedAt: nowIso(),
      });
    }
    await logEvent(item.orderId, 'b_resolved', { itemId, needed, outcome: outcome.kind, actualNetFils });
  });
  return outcome.kind;
}

export async function setDone(itemId: string, done: boolean): Promise<void> {
  const item = await db.items.get(itemId);
  if (!item) throw new AppError('err.notFound');
  if (done && !canMarkDone(item)) throw new AppError('err.notApproved');
  const patch: Partial<OrderItem> = { done, doneAt: done ? nowIso() : undefined };
  if (item.kind === 'part' && !item.customerSupplied && done) patch.procurementStatus = 'installed';
  await db.transaction('rw', db.items, db.events, async () => {
    await db.items.update(itemId, patch);
    await logEvent(item.orderId, done ? 'done' : 'undone', { itemId, title: item.titleRu || item.titleEn });
  });
}

/**
 * Lines marked done together — one write (v1.61.1, the owner's shift of 09/12: «Выписать инвойс» of a job of 16 lines wrote
 * each line on its own, one after another, ~0.1 s each on the iPhone — the invoice took 4 s). The same as `setDone(id, true)`
 * for each, in their order: those done already are left; one not agreed — nothing is written. `receive` — as the quick
 * invoice did before (`setProcurement(id, { status: 'received' })` first): a bought part not yet here — received too.
 */
export async function setDoneMany(itemIds: string[], { receive = false }: { receive?: boolean } = {}): Promise<void> {
  if (!itemIds.length) return;
  await db.transaction('rw', db.items, db.events, async () => {
    const items = await db.items.bulkGet(itemIds);
    if (items.some((i) => !i)) throw new AppError('err.notFound');
    const all = items as OrderItem[];
    const todo = all.filter((i) => !i.done);
    if (todo.some((i) => !canMarkDone(i))) throw new AppError('err.notApproved');
    const at = nowIso();
    for (const item of all) {
      const patch: Partial<OrderItem> = {};
      if (receive && item.kind === 'part' && !item.customerSupplied && !item.receivedAt && ['needed', 'ordered'].includes(item.procurementStatus ?? 'needed')) {
        patch.procurementStatus = 'received';
        patch.receivedAt = at;
        await db.items.update(item.id, patch);
        await logEvent(item.orderId, 'procurement', { itemId: item.id, status: 'received' });
      }
      if (item.done) continue;
      const done: Partial<OrderItem> = { done: true, doneAt: at };
      if (item.kind === 'part' && !item.customerSupplied) done.procurementStatus = 'installed';
      await db.items.update(item.id, done);
      await logEvent(item.orderId, 'done', { itemId: item.id, title: item.titleRu || item.titleEn });
    }
  });
}
