import { ActionIcon, Autocomplete, Button, Group, Menu, Modal, SegmentedControl, Stack, Switch, Text, TextInput } from '@mantine/core';
import { IconArchive, IconBook, IconBox, IconBuildingFactory2, IconCameraPlus, IconCheck, IconChevronLeft, IconChevronRight, IconDots, IconListDetails, IconPencil, IconTrash, IconWand, IconPlus, IconSend, IconTag } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { db, uid } from '../../db/db';
import { getSettings } from '../../services/settings';
import { daysBetween, dubaiDate, shiftDay } from '../../domain/dates';
import { itemAmounts, itemTitle, keptBuyVat, lineName } from '../../domain/items';
import { pricedByApp, saleInMode } from '../../domain/markup';
import { withMarkup } from '../../domain/money';
import { lineFigures } from '../../domain/lineFigures';
import { lineFilled } from '../../domain/lineFilled';
import { enteredPrice, priceFromEntered, rateFor, vatModeOf, type VatMode } from '../../domain/vat';
import { servicePrices } from '../../domain/servicePrice';
import { isLabourCharge, buildSuggestions, withBought, type HistJob, type PriceContext, type PriceListLine, type Suggestion, type Suggestions, type SuggestionSet } from '../../domain/linePrices';
import type { JobTemplate, OrderItem, Outsource, PartOffer, PricePoint, RelatedRule, Supplier } from '../../domain/types';
import { buildTogether } from '../../domain/together';
import { aiAfterLine } from '../../services/ai';
import { YandexButton } from '../ai/Ai';
import { LineMedia } from './LineMedia';
import { LineFacts, LineRead } from './LineRead';
import { VinCatalogsRow } from './VinCatalogs';
import { addItem, ensureFollowUps, ensureLabourLine, setLinePhotos, updateItem } from '../../services/estimate';
import { setUnconfirmed, syncStage } from '../../services/flow';
import { withUndo } from '../../services/jobUndo';
import { optionsText } from '../../services/messages';
import { OfferTable, PurchaseTable } from './Offers';
import { purchasesFor, type Purchase } from '../../services/priceBook';
import { historyPick } from '../../domain/priceBook';
import { shortSupplier } from '../../domain/suppliers';
import { isDraftGroup } from '../../domain/lineGroups';
import { useInvoicePhoto } from '../money/InvoiceSearch';
import { jumpWhenOpen } from '../../ui/waJump';
import { chatPath } from '../../domain/whatsapp';
import { useNavigate } from 'react-router-dom';
import type { OrderBundle } from '../../services/orders';
import { setProcurement } from '../../services/parts';
import { FormRow, MoneyInput, undoToast } from '../../ui/components';
import { SheetHeadTools } from '../../ui/SheetHeadTools';
import { useKeepTyped } from '../../ui/keepTyped';
import { retakeStock, returnToStock } from '../../services/stock';
import { wholeTable } from '../../services/tableCache';
import { useCalmQuery } from '../../ui/calmQuery';
import { haptic } from '../../ui/haptics';
import { typedOnly, useAction, useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { SendDialog, type SendRequest } from '../../ui/SendDialog';
import { DaysChips, KindSegment, RequestButton, SupplierChips, ToolTile, WhoChips } from './PartTools';
import { OwnStockChip } from './OwnStock';
import { QtyAsk } from './QtyCheck';
import { cleanOff, type LineOff } from './LineOff';
import { PriceBlock } from './PriceBlock';
import { qtyShort } from '../../domain/sides';
import { cleanDetail, tidyDetail } from '../../domain/lineDetail';
import { DetailField, DetailMove, DetailRow } from './LineDetail';
import { lineMakers, type LineMaker } from '../../domain/lineMakers';
import { lastOwnCosts, lineMaterials, ownCostOf, type LineMaterial } from '../../domain/lineMaterials';
import { shelfKit, shelfWith } from '../../services/shelf';
import { GroupPhoto, ServiceMoney, ServiceMore, type ServiceCardProps } from './ServiceCard';
import { ShelfUseSheetFor } from './ShelfUse';

/**
 * What is added: work (the labour charge), a part, or a service — anything done to the car (a change of oil, a wash),
 * in the garage or by others it pays (v0.68: a service with whom or what we pay is done outside).
 */
export type LineKind = 'labor' | 'part' | 'service';
export type { Suggestion, Suggestions } from '../../domain/linePrices';

/** Where a part of the job stands: to find, ordered, here — or the customer's own. */
export type PartState = 'needed' | 'ordered' | 'received' | 'customer';
export const PART_STATES: PartState[] = ['needed', 'ordered', 'received', 'customer'];
/** Each state in its colour, as on the board: to find — orange (the box), on its way — blue (the truck), here — green. */
export const PART_COLOR: Record<PartState, string> = { needed: 'orange', ordered: 'blue', received: 'green', customer: 'gray' };
export const partStateOf = (i: Pick<OrderItem, 'customerSupplied' | 'procurementStatus'>): PartState =>
  i.customerSupplied ? 'customer' : i.procurementStatus === 'ordered' || i.procurementStatus === 'in_transit' ? 'ordered' : i.procurementStatus === 'received' || i.procurementStatus === 'installed' ? 'received' : 'needed';

/**
 * Titles typed before and from the price list, for one-tap entry — each at the price it had on the job nearest to this
 * one (this car, this customer, the same model — domain/linePrices.ts, v0.68). The quick chips are the ones this car
 * and this customer had, then the usual ones (those that went with a similar complaint first).
 */
export function useSuggestions(ctx: PriceContext, enabled = true) {
  // Read once (not a live query over every line of every job), once the screen has slid in (its slide
  // is not shared with reading every line of every job), and kept for a minute: the next job has them at once.
  const key = [ctx.lang, ctx.orderId, ctx.vehicleId, ctx.customerId, ctx.make, ctx.model, ctx.type, ctx.complaint].join('|');
  const [value, setValue] = useState(() => cachedSuggestions(key));
  const latest = useRef(ctx);
  latest.current = ctx;
  useEffect(() => {
    if (!enabled) return;
    const hit = cachedSuggestions(key);
    if (hit) {
      setValue(hit);
      return;
    }
    let alive = true;
    const id = window.setTimeout(() => {
      void loadSuggestions(latest.current).then((v) => {
        suggestionCache.set(key, { at: Date.now(), v });
        if (alive) setValue(v);
      });
    }, 650);
    return () => {
      alive = false;
      window.clearTimeout(id);
    };
  }, [key, enabled]);
  return enabled ? value : undefined;
}

const suggestionCache = new Map<string, { at: number; v: SuggestionSet }>();
function cachedSuggestions(key: string): SuggestionSet | undefined {
  const hit = suggestionCache.get(key);
  return hit && Date.now() - hit.at < 60_000 ? hit.v : undefined;
}
/** A line saved: the next look at the suggestions reads them again (with its title and price). */
export function forgetSuggestions(): void {
  suggestionCache.clear();
  sources = undefined;
}

/*
 * What the suggestions are made of — every line ever typed (thousands, with the history carried over),
 * newest first, each line's job (its car, customer, make and model, complaint) and the price list — read once a
 * minute, not for every job opened.
 */
type Sources = { at: number; priceList: PriceListLine[]; items: OrderItem[]; jobs: Map<string, HistJob>; templates: JobTemplate[]; rules: RelatedRule[] };
let sources: Sources | undefined;
async function suggestionSources(): Promise<Sources> {
  if (sources && Date.now() - sources.at < 60_000) return sources;
  const [templates, lines, orders, vehicles, rules] = await Promise.all([db.jobTemplates.toArray(), wholeTable(db.items), wholeTable(db.orders), wholeTable(db.vehicles), db.relatedRules.toArray()]);
  const items = [...lines].sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  const cars = new Map(vehicles.map((v) => [v.id, v]));
  const jobs = new Map<string, HistJob>(
    orders.map((o) => {
      const v = cars.get(o.vehicleId);
      return [o.id, { vehicleId: o.vehicleId, customerId: o.customerId, make: v?.make, model: v?.model, type: v?.type, complaint: o.complaint }];
    }),
  );
  sources = { at: Date.now(), priceList: templates.flatMap((t) => t.items), items, jobs, templates, rules };
  return sources;
}

async function loadSuggestions(ctx: PriceContext): Promise<SuggestionSet> {
  const { priceList, items, jobs, templates, rules } = await suggestionSources();
  // v1.06: the parts bought for this car (the suppliers' invoices) — said in the suggestions, a car beside them.
  const [book, sups, settings] = await Promise.all([wholeTable(db.priceBook), wholeTable(db.suppliers), getSettings()]);
  const bought = book.filter((p) => p.id.startsWith('paper:'));
  const set = buildSuggestions(items, jobs, priceList, ctx);
  // What usually goes together (audit 27/11): the garage's own jobs, then the starter rules.
  // v1.73: a service's own price by the nearest car — the one price a line added from the history takes by itself.
  return { ...set, part: withBought(set.part, bought, ctx, settings, new Map(sups.map((s) => [s.id, s.name]))), together: buildTogether(items, ctx.lang, rules, templates), svc: servicePrices(items, jobs, ctx) };
}

/** Add or edit one line: what was done (or which part), quantity and price; for a part — where it stands. */
export function LineSheet({
  b,
  kind,
  item,
  opened,
  onClose,
  onDelete,
  suggestions,
  group,
  seq,
  onStep,
  edit,
  onPrice,
}: {
  b: OrderBundle;
  kind: LineKind;
  item?: OrderItem;
  /** The job's lines whose cards open, in their order (the line-items rework, 18/12): «‹ 3 / 7 ›» goes on through them. */
  seq?: string[];
  /** Another line's card in this sheet — what was typed here saved first. */
  onStep?: (id: string) => void;
  /** v1.45 (#40): the group of lines open on the job — a new line goes into it. */
  group?: string;
  opened: boolean;
  /** Opened by «Изменить» — its fields at once, filled or not (v1.126, №144). */
  edit?: boolean;
  /** «Изменить цену» of a filled line: the prices' own sheet, with what was charged before, the markups and round sums. */
  onPrice?: () => void;
  onClose: () => void;
  onDelete?: () => void;
  suggestions?: Suggestions;
}) {
  const { t } = useTranslation();
  // A service is a line of work on the customer's bill, handed outside: what we pay them is its cost, and
  // "Pay" on the line records it in the book as the job's expense.
  const service = kind === 'service';
  const lineKind: 'labor' | 'part' = kind === 'part' ? 'part' : 'labor';
  // The lines go on the customer's documents: names in the job's document language (English by default).
  const lang = b.order.docLanguage;
  const uiLang = useLang();
  const { run, busy } = useAction();
  const suppliers = useCalmQuery(['suppliers'], async () => (await wholeTable(db.suppliers)).filter((s) => !s.archivedAt), [], 0) ?? [];
  const [title, setTitle] = useState('');
  const [partNumber, setPartNumber] = useState('');
  // v1.19.4: the line's description under its name on the documents (used, a copy, its warranty…)
  const [detail, setDetail] = useState('');
  // Offers found for the part (original, aftermarket, used), and the one being typed.
  const [offers, setOffers] = useState<PartOffer[]>([]);
  const [offersOpen, setOffersOpen] = useState(false);
  // v1.98 (the owner's note #87): the offers' screen has two — from the chats (this job's requests) and the history of purchases
  const [offersTab, setOffersTab] = useState<'chats' | 'bought'>('chats');
  const [bought, setBought] = useState<{ list: Purchase[]; suppliers: Map<string, Supplier> }>();
  // A purchase of the history taken: its seller and cost — saved, the line says where the cost came from (as «+ Цена»'s history)
  const [took, setTook] = useState<PricePoint>();
  const paperPhoto = useInvoicePhoto({ record: false });
  const [draft, setDraft] = useState<{ kind: PartOffer['kind']; cost?: number; supplierId?: string; days?: number } | null>(null);
  const [optionsSend, setOptionsSend] = useState<SendRequest | null>(null);
  // Who does the line, and work handed outside (to whom, back when).
  const [who, setWho] = useState<string>();
  const [outsource, setOutsource] = useState<Outsource>();
  const [outDays, setOutDays] = useState<number>();
  // v1.150 (№23, №24): what the garage's own work takes, as typed here; what a name's tap put into the empty cost and price — another name
  // (or «Сами») puts its own there, never over what was typed; its quantity stands in sight if it opened other than one.
  const [ownCost, setOwnCost] = useState<OrderItem['ownCost']>();
  const [put, setPut] = useState<{ cost?: number; price?: number }>({});
  const [qtyTop, setQtyTop] = useState(false);
  const [shelfRole, setShelfRole] = useState<LineMaterial['role'] | null>(null);
  const [picked, setPicked] = useState<Suggestion>();
  const [qty, setQty] = useState<number>(1);
  // The price said to be for all the name asks for (v0.70, «LEFT & RIGHT» × 1): kept with the line.
  const [noted, setNoted] = useState<number | undefined>();
  // The price as typed; `mode` says how it is counted: VAT on top, VAT inside, or no VAT on this line.
  const [price, setPrice] = useState<number | undefined>();
  const [byHand, setByHand] = useState(false);
  const [cost, setCost] = useState<number | undefined>();
  // v1.87 (note #65): the seller — a part's, the contractor of work outside — charged no VAT on the cost (`purchaseVatFils` 0).
  const [noBuyVat, setNoBuyVat] = useState(false);
  const [mode, setMode] = useState<VatMode>('add');
  // The line's own discount (v0.82).
  const [off, setOff] = useState<LineOff>();
  const [part, setPart] = useState<PartState>('needed');
  const [supplierId, setSupplierId] = useState<string>();
  // Photos of the line: the stored ones kept, and new ones picked (saved with the line).
  const [kept, setKept] = useState<string[]>([]);
  const [fresh, setFresh] = useState<{ id: string; file: File; src: string }[]>([]);
  // The line as it is now, read live (its pictures and outlines on top of the sheet) — the form itself keeps what is typed.
  const live = useScreenLiveQuery(() => (item ? db.items.get(item.id) : undefined), [item?.id]);
  // Pictures to show on top (its own, the AI's diagram and samples): none — the camera square beside the name (v1.22.2).
  const pictured = kept.length + fresh.length + (kind === 'part' ? (live?.diagramIds?.length ?? 0) + (live?.sampleIds?.length ?? 0) : 0) > 0;
  const pickPhoto = useRef<(() => void) | null>(null);
  const incl = b.settings.pricesIncludeVat;
  const taxRate = item?.vatRateBp ? item.vatRateBp : b.settings.vatRateBp;
  // Lines added one after another in this sheet (v0.68, the user: «механик диктует 10 деталей — я быстро заполняю
  // список, цены потом»): «＋ Ещё» or the keyboard's «next» saves the name and clears the sheet for the next one.
  const [added, setAdded] = useState<{ id: string; title: string }[]>([]);
  const nameRef = useRef<HTMLInputElement>(null);
  // A new line's name typed on a phone (v0.71, the user: «нажимаю на поле — открывается клавиатура, поле уходит вверх, мне
  // каждый раз приходится прокручивать, чтобы видеть, что пишу»): while it has the keyboard, the tiles and the photos above
  // it step aside — the field stays right under the sheet's title, in sight above the keyboard.
  const phone = usePhone();
  const navigate = useNavigate();
  const [typing, setTyping] = useState(false);
  const blurTimer = useRef<number | undefined>(undefined);
  const inSight = () => {
    const go = () => nameRef.current?.scrollIntoView({ block: 'nearest' });
    requestAnimationFrame(go);
    // Again once the keyboard has come up (its own slide).
    window.setTimeout(go, 380);
  };
  /** v1.150: a service is the garage's own until it is handed out or has a cost (it stood «На стороне, кому — не сказано» at once). */
  const outOf = (it: OrderItem | undefined): Outsource | undefined => it?.outsource ?? (service && (it?.costPriceFils ?? 0) > 0 ? { state: 'todo' } : undefined);
  /** The sheet as it opens: the line's own values (now, or as it was — `it`), or empty for a new one — what «typed and not saved» is
   *  measured against. */
  const startOf = (it: OrderItem | undefined = item) => {
    const m = vatModeOf(it, incl);
    const rate = it?.vatRateBp ? it.vatRateBp : b.settings.vatRateBp;
    return { title: it ? itemTitle(it, lang) : '', qty: it?.qty ?? 1, noted: it?.qtyNoted, mode: m, price: it ? enteredPrice(it, rate, m) : undefined, cost: it?.costPriceFils, noBuyVat: it?.purchaseVatFils === 0, off: it?.lineOff, part: it ? partStateOf(it) : ('needed' as PartState), supplierId: it?.supplierId, partNumber: it?.partNumber ?? '', detail: tidyDetail(it?.detail) ?? '', offers: it?.offers ?? [], who: it?.employeeId, outsource: outOf(it), ownCost: it?.ownCost, kept: it?.mediaIds ?? [] };
  };
  /** What the sheet holds now, field by field as `startOf` says them. */
  const typedNow = { title, qty, noted, mode, price, cost, noBuyVat, off, part, supplierId, partNumber, detail, offers, who, outsource, ownCost, kept };
  /**
   * The same line changed while its card is open — a supplier's reply put its cost and offers, the AI its name, another device its
   * words (v1.95): a field typed here stays as typed, one not touched follows the line (and is saved as the line has it); a photo
   * not saved yet, an offer being written, the offers' screen — as they were. Until v1.95 the card filled itself anew: what was
   * typed was gone, and «Сохранить» wrote nothing of it.
   */
  const follow = (was: OrderItem) => {
    const before = startOf(was);
    const now = startOf();
    const same = (k: keyof typeof before) => JSON.stringify(typedNow[k]) === JSON.stringify(before[k]);
    if (same('title')) setTitle(now.title);
    if (same('qty')) setQty(now.qty);
    if (same('noted')) setNoted(now.noted);
    if (same('mode')) setMode(now.mode);
    if (same('price')) setPrice(now.price);
    if (same('cost')) setCost(now.cost);
    if (same('noBuyVat')) setNoBuyVat(now.noBuyVat);
    if (same('off')) setOff(now.off);
    if (same('part')) setPart(now.part);
    if (same('supplierId')) setSupplierId(now.supplierId);
    if (same('partNumber')) setPartNumber(now.partNumber);
    if (same('detail')) setDetail(now.detail);
    if (same('offers')) setOffers(now.offers);
    if (same('who')) setWho(now.who);
    if (same('outsource')) setOutsource(now.outsource);
    if (same('ownCost')) setOwnCost(now.ownCost);
    if (same('kept')) setKept(now.kept);
  };
  /** The sheet as it opens: the line's own values, or empty for a new one. */
  const fill = () => {
    setTitle(item ? itemTitle(item, lang) : '');
    setPicked(undefined);
    setQty(item?.qty ?? 1);
    setNoted(item?.qtyNoted);
    const m = vatModeOf(item, incl);
    setMode(m);
    setPrice(item ? enteredPrice(item, taxRate, m) : undefined);
    setByHand(false);
    setCost(item?.costPriceFils);
    setNoBuyVat(item?.purchaseVatFils === 0);
    setOff(item?.lineOff);
    setPart(item ? partStateOf(item) : 'needed');
    setSupplierId(item?.supplierId);
    setPartNumber(item?.partNumber ?? '');
    setDetail(tidyDetail(item?.detail) ?? '');
    setOffers(item?.offers ?? []);
    // v1.93: the offers are a screen of their own now — opened by their tile, not by themselves.
    setOffersOpen(false);
    setTook(undefined);
    setDraft(null);
    setWho(item?.employeeId);
    setOutsource(outOf(item));
    setOwnCost(item?.ownCost);
    setPut({});
    setQtyTop((item?.qty ?? 1) !== 1);
    setShelfRole(null);
    setOutDays(undefined);
    setKept(item?.mediaIds ?? []);
    setFresh((prev) => {
      prev.forEach((p) => URL.revokeObjectURL(p.src));
      return [];
    });
  };
  // The card's own values from its very first frame — filled while rendering (v1.95): in an effect after the paint, a card
  // stepped ‹ › to another line showed the line before's fields for a frame; before the paint, a second commit as it came up
  // (e2e/addline.cjs «line card up»). The same moments as the effect had: opened, another line or a new state of it, the language —
  // a new state of the same line is followed, not filled over what was typed (`follow`).
  // v1.126 (№144: «поля должны быть не редактируемые, пока по три точки не нажму редактировать»): a line with all its money in opens to
  // be read; «⋯» → «Изменить» makes it a form. Said as it opens (or is stepped to) — never while it is being filled.
  const [locked, setLocked] = useState(false);
  const [filled, setFilled] = useState<{ opened: boolean; item?: OrderItem; lang: string; incl: boolean; service: boolean }>();
  if (!filled || filled.opened !== opened || (opened && (filled.item !== item || filled.lang !== lang || filled.incl !== incl || filled.service !== service))) {
    const was = filled;
    setFilled({ opened, item, lang, incl, service });
    if (opened && was?.opened && was.item && item && was.item.id === item.id && was.lang === lang && was.incl === incl && was.service === service) follow(was.item);
    else if (opened) {
      fill();
      setLocked(!!item && !edit && lineFilled(item, kind === 'service'));
      setAdded([]);
      setTyping(false);
    }
  }
  const names = useMemo(() => [...(suggestions?.list.keys() ?? [])].filter((name) => !isLabourCharge(name)), [suggestions]);
  /**
   * One tap on a frequent line: its name — without a price (v1.69, PC audit З2: a suggestion put the history's or the price
   * list's price into a line with none, as the owner had said no to in v1.62 — «а я ещё актуальную цену не разузнал»). The
   * history's prices are in «+ Цена».
   */
  const pick = (name: string) => {
    setTitle(name);
    setPicked(suggestions?.list.get(name));
    haptic('selection');
  };
  /** The customer's price from the purchase cost and the garage's markup, as prices are typed now. */
  const fromCost = (c: number | undefined, n = qty) =>
    c === undefined ? undefined : kind === 'part' ? saleInMode(c, taxRate, mode, b.settings, n) : enteredPrice({ unitPriceFils: withMarkup(c, b.settings.defaultMarkupBp) }, taxRate, mode);
  /** The price is the markup's (or none yet): it follows the cost; one typed here by hand does not (v1.137). */
  const ruled = !price || (!byHand && (price === fromCost(cost) || (!!item && price === startOf().price && pricedByApp(item, b.settings))));
  const own = kind === 'part' && part === 'customer';
  // Work is one (an edited line keeps the quantity it has); a part and a service — as many as typed (v0.68: a service's
  // quantity, the user: «по услугам добавить количество»).
  const counts = kind !== 'labor' || (!!item && item.qty !== 1);
  const lineQty = counts ? qty || 1 : (item?.qty ?? 1);
  const priced = { ...priceFromEntered(own ? 0 : price ?? 0, taxRate, mode), vatRateBp: rateFor(mode, taxRate) };
  /** The seller's VAT the line keeps (v1.87): «без VAT» — 0; else one written for this very cost, or none (at the line's rate). */
  const buyVatFor = (q: number) => (noBuyVat ? 0 : item?.purchaseVatFils ? keptBuyVat(item, cost, q) : undefined);
  /** Saved: `false` — and closed; `true` — a new line, the sheet empty for the next one; 'stay' — the sheet goes on to another line. */
  const save = async (how: boolean | 'stay' = false) => {
    const next = how === true;
    // v1.65: saved — the card goes at once, the line follows a moment later (the writes and what comes after them — the labour
    // line, its name, the job's step — kept the card over the job, its button spinning, ~1 s at CPU ×4). An error says itself.
    if (how === false) onClose();
    return run(async () => {
      const typed = lineName(title.trim());
      // A typed name goes where its letters belong (Cyrillic → Russian title), whatever the documents' language.
      const titles = picked && itemTitle(picked, lang) === typed ? { titleRu: picked.titleRu || typed, titleEn: picked.titleEn || typed } : /[а-яё]/i.test(typed) ? { titleRu: typed, titleEn: undefined } : { titleEn: typed, titleRu: undefined };
      const patch: Partial<OrderItem> = { ...titles, qty: lineQty, ...priced, lineOff: own ? undefined : cleanOff(off), detail: cleanDetail(detail) };
      // v1.100.3: a price typed over a 0 typed by hand («+ Цена») — a price again
      if (item?.zeroByHand && price) patch.zeroByHand = undefined;
      const status = kind === 'part' && !own ? (part as Exclude<PartState, 'customer'>) : undefined;
      if (kind === 'part') {
        patch.costPriceFils = own ? undefined : cost;
        if (!own) patch.purchaseVatFils = buyVatFor(lineQty);
        patch.customerSupplied = own || undefined;
        patch.supplierId = own ? undefined : supplierId;
        patch.partNumber = partNumber.trim() || undefined;
        patch.qtyNoted = noted;
        patch.offers = !own && offers.length ? offers : undefined;
        // v1.98 (#87): a purchase of the history taken and kept — its seller, where the cost came from
        if (!own && took && cost === took.costFils && (supplierId ?? undefined) === (took.supplierId ?? undefined)) Object.assign(patch, historyPick({ partNumber: patch.partNumber, supplierId }, took));
      } else {
        patch.employeeId = who;
        // Work outside: to whom, back when; what they charge is the line's cost. A service — by its card's chips (v1.150): «Сами», a
        // name, «На стороне» with nobody named yet.
        const outside = !!outsource;
        patch.outsource = outside && outsource ? { ...outsource, dueAt: outDays !== undefined ? shiftDay(dubaiDate(), outDays) : outsource.dueAt } : undefined;
        patch.costPriceFils = outside ? cost : undefined;
        patch.purchaseVatFils = outside ? buyVatFor(lineQty) : undefined;
        // v1.150: what its own work takes — the litres and prices typed here, for its card alone (domain/lineMaterials.ts)
        if (service) patch.ownCost = outside ? undefined : kit ? ownCostOf(materials) : ownCost;
      }
      let itemId = item?.id;
      if (item) {
        await updateItem(item.id, patch);
        if (status && status !== partStateOf(item)) await setProcurement(item.id, { status });
        // v1.76: renamed — the services its new name brings (an alignment, a skimming, the AC's gas)
        await ensureFollowUps(b.order.id);
      } else {
        itemId = (await addItem(b.order.id, { kind: lineKind, block: 'A', ...patch, procurementStatus: status, ...(group ? { group } : {}) })).id;
        // A job's first part brings its labour charge (v0.90, #70); it stays last of the lines.
        await ensureLabourLine(b.order.id, group);
      }
      const before = item?.mediaIds ?? [];
      if (itemId && (fresh.length || kept.length !== before.length)) await setLinePhotos(itemId, kept, fresh.map((p) => p.file));
      await syncStage(b.order.id);
      forgetSuggestions();
      haptic('light');
      // A part saved: the garage's AI looks at its name (v0.48) — in the background.
      // Every line's name looked at, and the labour charge said by the parts (v0.86).
      if (itemId) aiAfterLine(itemId);
      // (closed already — a second close now would shut a sheet opened since; or on another line already)
      if (!next) return;
      if (!itemId) return onClose();
      // The next one: the sheet empty again, the keyboard still up in the name.
      setAdded((a) => [...a, { id: itemId!, title: typed }]);
      fill();
      nameRef.current?.focus();
    });
  };
  const saveRef = useRef(save);
  saveRef.current = save;
  const titleRef = useRef(title);
  titleRef.current = title;
  const rate = taxRate / 100;
  const out = lineKind === 'labor' && !!outsource;
  // The line's money (the line-items rework, 18/12: one count for the card and «+ Цена» — domain/lineFigures.ts).
  const figures = lineFigures({ kind: lineKind, outsource: out ? outsource : undefined, qty: lineQty, priced, lineOff: cleanOff(off), costs: kind === 'part' || out, cost, purchaseVatFils: buyVatFor(lineQty) });
  // v1.150 (№24 «Прямо в «Платим»»): who did this work before, and for how much; (№23) what the garage's own work takes. Read when a
  // service's card opens to be filled — from what the suggestions keep (`suggestionSources`), the last read at once.
  const asked = opened && service && !locked;
  const [past, setPast] = useState<Sources | undefined>(() => (service ? sources : undefined));
  useEffect(() => {
    if (!asked) return;
    let alive = true;
    void suggestionSources().then((x) => alive && setPast(x));
    return () => {
      alive = false;
    };
  }, [asked, item?.id]);
  const nameNow = lineName(title.trim());
  const makers = useMemo(() => {
    if (!asked || !past || !nameNow) return [];
    const ctx: PriceContext = { lang, orderId: b.order.id, vehicleId: b.vehicle.id, customerId: b.order.customerId, make: b.vehicle.make, model: b.vehicle.model, type: b.vehicle.type };
    return lineMakers({ titleEn: nameNow }, past.items, past.jobs, ctx, new Set(suppliers.map((x) => x.id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, past, nameNow, suppliers, b.order.id]);
  const lastCosts = useMemo(() => (asked && past ? lastOwnCosts(past.items) : undefined), [asked, past]);
  const kit = useCalmQuery(['stock', 'stockMoves', 'items', 'expenses'], () => (asked ? shelfKit(b.order.id) : Promise.resolve(undefined)), [asked, b.order.id], 600) ?? undefined;
  // The line as it is typed now, done by the garage itself.
  const materials = asked
    ? lineMaterials(
        { ...(live ?? item ?? { id: 'new', orderId: b.order.id, block: 'A', unit: 'pcs', approvalState: 'draft', done: false }), kind: 'labor', titleEn: nameNow, titleRu: undefined, detail: cleanDetail(detail), qty: lineQty, ...priced, ownCost } as OrderItem,
        kit ?? { lines: b.items, car: { vehicleId: b.vehicle.id, make: b.vehicle.make, model: b.vehicle.model }, products: [], past: [], left: new Map() },
        lastCosts,
      )
    : [];
  const given = item?.outsource?.supplierId && !item.outsource.expenseId ? item : undefined;
  /** The cost here is the price of the contractor the line was given to, and `to` is not him. */
  const priceOfOther = (to: Outsource | undefined) => !!given && to?.supplierId !== given.outsource!.supplierId && cost !== undefined && cost === given.costPriceFils;
  const hisPrice = (to: Outsource | undefined) => (given && to?.supplierId === given.outsource!.supplierId && given.costPriceFils !== undefined ? { costFils: given.costPriceFils, noVat: given.purchaseVatFils === 0 } : undefined);
  /** A name tapped (or «Сами», «На стороне»): his last price into an empty cost, the customer's — with the garage's usual markup — into an
   *  empty price; what another name's tap put before goes with that name. What was typed by hand stays. (v1.154.1: the line's price is the
   *  price of the one it was given to — it goes with him, and is back with him.) */
  const handTo = (to: Outsource | undefined, maker?: LineMaker) => {
    const costFree = cost === undefined || cost === put.cost || priceOfOther(to);
    const m = hisPrice(to) ?? maker;
    const priceFree = (!price && !item?.zeroByHand && !(byHand && price === 0)) || (put.price !== undefined && price === put.price);
    const c = costFree ? m?.costFils : cost;
    // (No price of his: the customer's is left as it was — empty.)
    const sale = priceFree && to ? fromCost(c) : undefined;
    if (costFree) {
      setCost(c);
      setNoBuyVat(!!m?.noVat);
    }
    if (priceFree) setPrice(sale);
    setPut({ cost: costFree ? c : undefined, price: priceFree ? sale : undefined });
    setOutsource(to);
  };
  const card: ServiceCardProps = {
    outside: !!outsource,
    supplierId: outsource?.supplierId,
    paid: !!outsource?.expenseId,
    makers,
    onOwn: () => handTo(undefined),
    onMaker: (id: string, m?: LineMaker) => handTo({ ...(outsource ?? { state: 'todo' }), supplierId: id }, m),
    onNoName: () => handTo({ ...(outsource ?? { state: 'todo' }), supplierId: undefined }),
    materials,
    shelfRead: !!kit,
    onMaterial: (role, patch) =>
      setOwnCost((list) => {
        const was = materials.find((m) => m.role === role);
        // (Emptied — 0: the last price, the car's last litres do not jump back into a field being typed in.)
        const now = { role, qty: 'qty' in patch ? (patch.qty ?? 0) : was?.qtyTyped ? was.qty : undefined, costFils: 'costFils' in patch ? (patch.costFils ?? 0) : was?.costFrom === 'shelf' ? undefined : was?.costFils };
        return [...(list ?? []).filter((c) => c.role !== role), now];
      }),
    onShelf: item ? (m) => setShelfRole(m.role) : undefined,
    cost,
    onCost: (c) => {
      if (ruled) {
        setPrice(fromCost(c));
        setPut((x) => ({ price: price && x.price !== price ? undefined : fromCost(c) }));
      } else setPut((x) => ({ price: x.price }));
      setCost(c);
    },
    price,
    onPrice: (p) => (setByHand(true), setPrice(p)),
    mode,
    usualMode: incl ? 'incl' : 'add',
    onMode: setMode,
    rate,
    vatRateBp: priced.vatRateBp,
    qty,
    onQty: setQty,
    qtyTop,
    off,
    onOff: setOff,
    figures,
    noBuyVat,
    onNoBuyVat: setNoBuyVat,
    detail,
    onDetail: setDetail,
  };
  const shelfUse = shelfRole ? materials.find((m) => m.role === shelfRole)?.use : undefined;
  const nameLabel = service ? t('qi.serviceName') : kind === 'labor' ? t('qi.workName') : t('qi.partName');
  /** An offer taken: its seller and cost on the line, the price from the cost with the garage's markup. */
  const takeOffer = (o: PartOffer) => {
    setSupplierId(o.supplierId);
    if (o.costFils !== undefined) {
      // The customer's price follows only while it is the markup's (or none) — a price typed by hand stays (v1.18.4, stress
      // audit Б7), as the cost field does.
      if (ruled) setPrice(fromCost(o.costFils));
      setCost(o.costFils);
    }
    haptic('selection');
  };
  const offerTaken = (o: PartOffer) => o.costFils === cost && (o.supplierId ?? undefined) === (supplierId ?? undefined);
  /** A purchase of the history taken (v1.98, #87): as an offer — its seller, its cost, the price from the cost; its number on a line without one. */
  const takePurchase = (p: Purchase) => {
    const pt = p.hint.point;
    setSupplierId(pt.supplierId);
    if (pt.costFils !== undefined) {
      if (ruled) setPrice(fromCost(pt.costFils));
      setCost(pt.costFils);
    }
    if (!partNumber.trim() && pt.partNumber) setPartNumber(pt.partNumber);
    setTook(pt);
    haptic('selection');
  };
  const purchaseTaken = (p: Purchase) => p.hint.point.costFils === cost && (p.hint.point.supplierId ?? undefined) === (supplierId ?? undefined);
  // read when the offers' screen opens (its tab says how many); the chats' first when there are offers, else the history
  const boughtFor = offersOpen && kind === 'part' ? item?.id : undefined;
  useEffect(() => {
    if (!boughtFor) return;
    let live = true;
    void purchasesFor(boughtFor)
      .then((r) => live && setBought(r))
      .catch(() => live && setBought({ list: [], suppliers: new Map() }));
    return () => {
      live = false;
    };
  }, [boughtFor]);
  const sName = (id?: string) => suppliers.find((s) => s.id === id)?.name;
  /** What an offer costs the customer (the line's quantity, with VAT as the line counts it). */
  const offerGross = (o: PartOffer) => {
    const entered = fromCost(o.costFils) ?? 0;
    return itemAmounts({ kind: 'part', qty: qty || 1, ...priceFromEntered(entered, taxRate, mode), vatRateBp: rateFor(mode, taxRate) } as OrderItem).gross;
  };
  /** A line of the manager's draft (v1.108): nothing of it goes to the customer (the shops are asked its price — v1.118, №137). */
  const inHand = isDraftGroup(b.order, live?.group ?? item?.group ?? group);
  const showOptions = () =>
    setOptionsSend({
      text: optionsText({ customer: b.customer, vehicle: b.vehicle, order: b.order, garageName: b.settings.name }, lang, lineName(title.trim()), offers.filter((o) => o.costFils !== undefined).map((o) => ({ kind: o.kind, gross: offerGross(o), days: o.days }))),
      template: 'options',
      lang,
      orderId: b.order.id,
      photos: kept,
    });
  // v1.44: the catalogues — a tile's fold (the VAT and the discount fold in the money's own block now).
  const [cats, setCats] = useState(false);
  useEffect(() => {
    if (!opened) return;
    setCats(false);
  }, [opened, item]);
  const draftLine = item?.approvalState === 'draft';
  const pricedOffers = offers.filter((o) => o.costFils !== undefined).length;
  // The line-items rework (18/12): typed and not saved — a tap beside the card does not shut it, the × and Escape ask first.
  const dirty = opened && (fresh.length > 0 || outDays !== undefined || JSON.stringify(typedNow) !== JSON.stringify(startOf()));
  const keepTyped = useKeepTyped(dirty, onClose);
  // A service the parts brought by themselves (v1.76): said in its card — after which part, and that it goes if taken off.
  const followFor = item?.follow?.for ?? [];
  // «‹ 3 / 7 ›» (the line-items rework, 18/12): the job's lines one after another without closing — what was typed here is saved
  // on the way (a name cleared — no step: nothing to save it as). Alt+↑ ↓ or PgUp PgDn on a computer.
  const ids = item && seq ? seq.filter((id) => b.items.some((x) => x.id === id)) : [];
  const pos = item ? ids.indexOf(item.id) : -1;
  const canStep = !!onStep && ids.length > 1 && pos >= 0 && !(dirty && !title.trim());
  const step = (id: string | undefined) => {
    if (!id || !canStep) return;
    haptic('selection');
    if (dirty) void save('stay');
    onStep!(id);
  };
  const stepper =
    item && onStep && ids.length > 1 && pos >= 0 ? (
      <div className="line-step" role="group" aria-label={t('price.lines')}>
        <ActionIcon size={36} radius="xl" variant="subtle" color="gray" className="sheet-head-tool" disabled={!canStep || pos === 0} onClick={() => step(ids[pos - 1])} aria-label={t('price.prevLine')} data-line-prev>
          <IconChevronLeft size={20} stroke={2} />
        </ActionIcon>
        <span className="line-step-pos tnum" data-line-pos>
          {pos + 1}/{ids.length}
        </span>
        <ActionIcon size={36} radius="xl" variant="subtle" color="gray" className="sheet-head-tool" disabled={!canStep || pos === ids.length - 1} onClick={() => step(ids[pos + 1])} aria-label={t('price.nextLine')} data-line-next>
          <IconChevronRight size={20} stroke={2} />
        </ActionIcon>
      </div>
    ) : null;
  const onStepKey = (e: { altKey: boolean; key: string; preventDefault: () => void }) => {
    if ((e.altKey && e.key === 'ArrowDown') || e.key === 'PageDown') {
      if (pos < 0 || pos >= ids.length - 1) return;
      e.preventDefault();
      step(ids[pos + 1]);
    } else if ((e.altKey && e.key === 'ArrowUp') || e.key === 'PageUp') {
      if (pos <= 0) return;
      e.preventDefault();
      step(ids[pos - 1]);
    }
  };
  // The keys anywhere in the card — its header too: it opens on its title, which is not in the body (lines20, scenario 13: Alt+↓
  // from there did nothing). Page keys in the description move in its text.
  const stepKey = useRef(onStepKey);
  stepKey.current = onStepKey;
  useEffect(() => {
    if (!opened) return;
    const on = (e: KeyboardEvent) => {
      const at = document.activeElement;
      if (!at?.closest('.mantine-Modal-content.line-sheet')) return;
      if (e.key.startsWith('Page') && at.tagName === 'TEXTAREA') return;
      stepKey.current(e);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [opened]);
  /** The oil's photo off the work group — while the line says what it said (as its mark on the job, `AppSet`). */
  const groupPhoto = service && item?.fromPhoto?.kind === 'oil' && item.fromPhoto.detail && item.detail === item.fromPhoto.detail ? item.fromPhoto : undefined;
  /** Into the archive and back, at once — the card stays (as its tile did); with «Отменить», as from the job's list. */
  const toArchive = () =>
    void run(async () => {
      const on = !live?.unconfirmed;
      const { undo } = await withUndo(item!.orderId, () => setUnconfirmed([item!.id], on));
      haptic(on ? 'light' : 'success');
      if (on) undoToast(t('job.archive.done', { name: itemTitle(item!, lang) }), t('common.undo'), () => void run(undo));
    });
  const withGroupPhoto = (add: React.ReactNode) => (groupPhoto ? <GroupPhoto key={groupPhoto.msg} from={groupPhoto} title={title}>{add}</GroupPhoto> : add);
  const sheetTitle = item ? t(service ? 'job.addService' : kind === 'labor' ? 'job.addWork' : 'job.addPart') : service ? t('qi.addService') : kind === 'labor' ? t('qi.addWork') : t('qi.addPart');
  return (
    <Modal
      opened={opened}
      onClose={keepTyped.close}
      closeOnClickOutside={keepTyped.outside}
      // A line's card opens on its name (the title), not on its first button — «В корзину» had the focus (the rework, 18/12):
      // Enter or Space on a computer took the line away. A new line's name field takes it itself.
      title={item ? <span className="sheet-title-focus" tabIndex={-1} data-autofocus>{sheetTitle}</span> : sheetTitle}
      classNames={{ content: 'sheet-grouped line-sheet' }}
    >
      {keepTyped.ask}
      {/* The rare ones by the ×, out of the thumb's way and a scroll away no more: back on the shelf (v1.24), delete (with «Отменить»). */}
      {/* The rare ones by the ×, out of the thumb's way (v1.44): in a «⋯» (the line-items rework, 18/12 — «Удалить» stood beside the ×,
          a slip of the finger from it): back on the shelf (v1.24), «В корзину» apart, red, with «Отменить». */}
      <SheetHeadTools>
        {stepper}
        {item && ((item.fromStock && !item.done) || onDelete || locked || service) && (
          <Menu position="bottom-end" width={240} shadow="md" radius="lg">
            <Menu.Target>
              <ActionIcon size={36} radius="xl" variant="subtle" color="gray" className="sheet-head-tool" aria-label={t('nav.more')} loading={busy} data-line-more>
                <IconDots size={20} stroke={1.8} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown onKeyDown={(e) => e.key === 'Escape' && e.preventDefault()}>
              {locked && (
                <Menu.Item leftSection={<IconPencil size={20} stroke={1.9} />} onClick={() => (haptic('selection'), setLocked(false))} data-line-unlock>
                  {t('common.edit')}
                </Menu.Item>
              )}
              {locked && onPrice && (
                <Menu.Item leftSection={<IconTag size={20} stroke={1.9} />} onClick={onPrice} data-line-price>
                  {t('job.changePrice')}
                </Menu.Item>
              )}
              {locked && ((item.fromStock && !item.done) || onDelete) && <Menu.Divider />}
              {item.fromStock && !item.done && (
                <Menu.Item
                  leftSection={<IconBox size={20} stroke={1.9} />}
                  onClick={() =>
                    void run(async () => {
                      const before = await returnToStock(item.id);
                      haptic('light');
                      onClose();
                      undoToast(t('stock.returned', { name: itemTitle(item, 'en') }), t('common.undo'), () => void run(() => retakeStock(item.id, before)));
                    })
                  }
                  data-line-to-stock
                >
                  {t('stock.returnTo')}
                </Menu.Item>
              )}
              {/* v1.150: a service's card has no tools' row — its photo (the oil's stands in its place) and the archive are here. */}
              {service && !locked && !!groupPhoto && !pictured && (
                <Menu.Item leftSection={<IconCameraPlus size={20} stroke={1.9} />} onClick={() => pickPhoto.current?.()} data-line-photo-more>
                  {t('photos.addAria')}
                </Menu.Item>
              )}
              {service && draftLine && live?.unconfirmed !== 'group' && (
                <Menu.Item leftSection={<IconArchive size={20} stroke={1.9} />} onClick={toArchive} data-line-archive>
                  {live?.unconfirmed ? t('job.archive.backFull') : t('job.archive.put')}
                </Menu.Item>
              )}
              {onDelete && ((item.fromStock && !item.done) || (service && !locked)) && <Menu.Divider />}
              {onDelete && (
                <Menu.Item color="red" leftSection={<IconTrash size={20} stroke={1.9} />} onClick={onDelete} data-line-delete>
                  {t('job.toBin')}
                </Menu.Item>
              )}
            </Menu.Dropdown>
          </Menu>
        )}
      </SheetHeadTools>
      <Stack gap={12}>
        {!item && !typing && (suggestions?.top.length ?? 0) > 0 && (
          // The usual ones, one tap each: two columns of tiles (name, last price) — all in sight, none off the side.
          <div className="line-quick" aria-label={t('qi.frequent')}>
            {suggestions!.top.slice(0, 6).map((name) => (
              <button key={name} type="button" className="chip" data-active={lineName(title.trim()) === name} onClick={() => pick(name)}>
                <span className="quick-name">{name}</span>
              </button>
            ))}
          </div>
        )}

        {added.length > 0 && (
          // What this sheet added so far: the list grows as the mechanic dictates.
          <div className="line-added" aria-label={t('qi.addedN', { n: added.length })}>
            {added.map((a) => (
              <span key={a.id} className="line-added-name">
                <IconCheck size={14} stroke={2.6} aria-hidden />
                {a.title}
              </span>
            ))}
          </div>
        )}

        {/* Every picture first (v0.52): the line's own, then the AI's — one row, one size (not while the name is typed). None yet
            (v1.22.2): no row — the camera square beside the name adds the first (the picker is here all the same). */}
        <LineMedia
          pickRef={pickPhoto}
          stripless
          hideStrip={typing}
          read={locked}
          own={[...kept.map((id) => ({ id, removable: true })), ...fresh.map((p) => ({ id: p.id, src: p.src, removable: true }))]}
          onAdd={(files) => setFresh((f) => [...f, ...files.map((file) => ({ id: uid(), file, src: URL.createObjectURL(file) }))])}
          onRemove={(p) => {
            if (p.src) {
              URL.revokeObjectURL(p.src);
              setFresh((f) => f.filter((x) => x.id !== p.id));
            } else setKept((k) => k.filter((x) => x !== p.id));
          }}
          item={kind === 'part' ? live : undefined}
          diagramIds={kind === 'part' ? live?.diagramIds : undefined}
          sampleIds={kind === 'part' ? live?.sampleIds : undefined}
        />

        {locked && <LineRead title={title} partNumber={kind === 'part' ? partNumber : ''} detail={detail} follow={followFor.length ? t('follow.for', { what: followFor.join(', ') }) : undefined} />}
        {/* What it is: its photo, its name and — a part's — its number under it, as a contact's card; then its description. */}
        {!locked && <div className="ios-group">
          <div className="ios-row left line-name" data-with-photo={!pictured || undefined} data-with-no={kind === 'part' || undefined}>
            {!pictured && withGroupPhoto(
              // v1.22.2: its first photo — a square beside its name, as the job's line shows it (the «Фото» pill stood alone above).
              <button type="button" className="line-name-photo" aria-label={t('photos.addAria')} onMouseDown={(e) => e.preventDefault()} onClick={() => pickPhoto.current?.()} data-line-photo-add>
                <IconCameraPlus size={22} stroke={1.8} aria-hidden />
              </button>,
            )}
            <div className="line-name-col">
              <div className="line-title-field">
                {title && <span aria-hidden className="line-title-read">{title}</span>}
                <Autocomplete
                  // v1.06.2: the name is the card's title — set as one
                  classNames={{ input: 'line-name-input' }}
                  // v1.65: its list made when it opens — kept mounted (Mantine's default) it measured where to stand in the card's opening frame
                  comboboxProps={{ shadow: 'lg', radius: 'lg', keepMounted: false }}
                  aria-label={nameLabel}
                  placeholder={service ? t('qi.servicePlaceholder') : kind === 'labor' ? t('qi.workPlaceholder') : t('qi.partPlaceholder')}
                  data={names}
                  filter={typedOnly}
                  limit={8}
                  value={title}
                  w="100%"
                  // Names only (v1.69, PC audit З2): no price beside them, none put into the line — «+ Цена» has the history's.
                  renderOption={({ option }) => (
                    <Text size="sm" lineClamp={2}>
                      {option.value}
                    </Text>
                  )}
                  onChange={(v) => {
                    setTitle(v);
                    const s = suggestions?.list.get(lineName(v.trim()));
                    if (s) setPicked(s);
                  }}
                  autoComplete="off"
                  // Names are in capitals: the keyboard types them so, and the field shows them so whatever is typed.
                  autoCapitalize="characters"
                  // The keyboard waits for a tap when the chips are on screen (it would cover them) and when a line is
                  // edited (it is the price or the state that changes, not the name).
                  data-autofocus={!item && !suggestions?.top.length ? true : undefined}
                  ref={nameRef}
                  // A new line: the keyboard's «next» saves this one and the field waits for the next (v0.68). After the
                  // list's own handling (an option picked with the keys is the name then).
                  enterKeyHint={item ? 'done' : 'next'}
                  onFocus={() => {
                    if (item || !phone) return;
                    window.clearTimeout(blurTimer.current);
                    setTyping(true);
                    inSight();
                  }}
                  onBlur={() => {
                    // A moment later: «＋ Ещё» takes the keyboard straight back (no tiles flashing in between).
                    blurTimer.current = window.setTimeout(() => setTyping(false), 220);
                  }}
                  onKeyDown={(e) => {
                    if (item || e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    window.setTimeout(() => {
                      if (titleRef.current.trim()) void saveRef.current(true);
                    }, 0);
                  }}
                />
              </div>
              {kind === 'part' && (
                // The catalogue number, for the request and for finding the part again (optional) — under the name (v1.44: its
                // own row of the group before), looked up on Yandex by the globe once there is one (v0.48.1).
                <label className="line-no">
                  <span className="line-no-sign" aria-hidden>
                    №
                  </span>
                  <TextInput
                    aria-label={t('qi.partNo')}
                    placeholder={t('qi.partNoHint')}
                    value={partNumber}
                    onChange={(e) => setPartNumber(e.currentTarget.value)}
                    autoComplete="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    enterKeyHint="done"
                    rightSection={partNumber.trim() ? <YandexButton number={partNumber} size={28} /> : undefined}
                    rightSectionPointerEvents="all"
                    rightSectionWidth={partNumber.trim() ? 36 : undefined}
                  />
                </label>
              )}
            </div>
          </div>
          {/* v1.19.4: its description — what it is, its warranty — printed small under its name on the quote and the invoice */}
          <DetailField detail={detail} onDetail={setDetail} />
          {service ? (
            <DetailMove detail={detail} onDetail={setDetail} name={title} onName={setTitle} />
          ) : (
            <DetailRow part={kind === 'part'} detail={detail} onDetail={setDetail} name={title} onName={setTitle} />
          )}
          {followFor.length > 0 && (
            <div className="ios-row left line-follow-why" data-follow-why>
              <IconWand size={18} stroke={1.9} aria-hidden />
              <span className="line-follow-why-text">
                <span className="line-follow-why-for">{t('follow.for', { what: followFor.join(', ') })}</span>
                <span className="line-follow-why-note">{t('follow.why')}</span>
              </span>
            </div>
          )}
        </div>}

        {/* A part whose name asks for more than its quantity (v0.70): asked here, as it is typed. */}
        {!locked && kind === 'part' && !own && !item?.customerSupplied && (() => {
          const n = qtyShort({ kind: 'part', qty: qty || 1, titleEn: title, qtyNoted: noted });
          return n ? <QtyAsk n={n} onFix={() => (setQty(n), haptic('selection'))} onNote={() => (setNoted(n), haptic('selection'))} /> : null;
        })()}

        {/* The money, side by side (v1.44): what it costs us and what the customer pays — each typed per one, its total with VAT
            under it — and what stays; then how many, and its VAT and discount as pills (set rarely: their choices a tap away). */}
        {/* The money (v1.44 its columns; the line-items rework, 18/12 — one block with «+ Цена», `PriceBlock`): what is typed per one,
            the markups and the round sums, what it comes to; how many, VAT and the discount as pills. */}
        {service && !locked && (
          <>
            <ServiceMoney {...card} />
            <ServiceMore key={item?.id ?? 'new'} {...card} />
          </>
        )}
        {!own && !(service && !locked) && (
          <PriceBlock
            key={item?.id ?? 'new'}
            look="full"
            read={locked}
            costs={kind === 'part' || out}
            pays={out}
            cost={cost}
            onCost={(c) => {
              // The price follows the cost while it is still the markup's (or none) — a price typed by hand stays.
              if (ruled) setPrice(fromCost(c));
              setCost(c);
            }}
            price={price}
            onPrice={(p) => (setByHand(true), setPrice(p))}
            mode={mode}
            onMode={setMode}
            rate={rate}
            counts={counts}
            qty={qty}
            onQty={(n) => {
              if (kind === 'part' && cost && price && !byHand && price === fromCost(cost)) setPrice(fromCost(cost, n));
              setQty(n);
            }}
            off={off}
            onOff={setOff}
            figures={figures}
            noBuyVat={noBuyVat}
            onNoBuyVat={setNoBuyVat}
            costAi={!!item?.costAi && cost === item.costPriceFils}
          />
        )}

        {locked && (
          <LineFacts
            who={kind === 'labor' ? who : undefined}
            supplier={kind === 'part' ? (own ? undefined : sName(supplierId)) : undefined}
            customers={own}
            outside={out && outsource ? { who: sName(outsource.supplierId), back: outsource.dueAt } : undefined}
          />
        )}
        {!locked && kind === 'labor' && <WhoChips value={who} onChange={setWho} />}

        {/* Who sells it and where it is (v1.44: one group — the state changes as the supplier answers, brings, and it comes). */}
        {!locked && kind === 'part' && (
          <div>
            <div className="ios-group">
              {!own && (
                // v1.22.2: in a group of its own (grey chips on the grey sheet were barely seen).
                <div className="ios-row supplier-row">
                  {/* v1.98 (note #91): «Со склада» — the part came off the garage's own shelf (at once, with «Отменить») */}
                  <SupplierChips value={supplierId} onChange={setSupplierId} make={b.vehicle.make} findLabel={t('job.supplier')} first={offers.map((o) => o.supplierId).filter((x): x is string => !!x)} lead={item ? <OwnStockChip item={item} cost={cost} /> : undefined} />
                </div>
              )}
              {/* v1.52.1 (the status audit, С4 — «привозим в тот же день»): no «Ищем · Заказано · Есть»; only whether it is the
                  customer's own part (a fact: no price of ours, no supplier). */}
              <div className="ios-row part-own-row" data-customer-part>
                <span className="label">{t('job.customerPart')}</span>
                <Switch
                  checked={own}
                  onChange={(e) => (haptic('selection'), setPart(e.currentTarget.checked ? 'customer' : item && partStateOf(item) !== 'customer' ? partStateOf(item) : 'needed'))}
                  aria-label={t('job.customerPart')}
                />
              </div>
            </div>
          </div>
        )}
        {/* The line's tools (v1.44): four abreast, in the thumb's reach — what they open comes under them. */}
        {(() => {
          const tools: React.ReactNode[] = [];
          if (kind === 'part' && !own) {
            // Ask the sellers (car, VIN, part, photos), and keep what each offered. (From the draft too — v1.118, №137.)
            tools.push(<RequestButton key="ask" tile vehicle={b.vehicle} item={{ titleEn: picked?.titleEn || item?.titleEn || lineName(title.trim()), titleRu: undefined, partNumber: partNumber.trim() || undefined, qty: qty || 1 }} supplierId={supplierId} photoIds={kept} />);
            tools.push(<ToolTile key="offers" icon={IconListDetails} label={t('offer.title')} aria={offers.length ? t('offer.titleN', { n: offers.length }) : t('offer.title')} badge={offers.length || undefined} on={offersOpen} onClick={() => (haptic('selection'), setOffersTab('chats'), setOffersOpen((o) => !o))} data-line-tool="offers" />);
          }
          // The catalogues by this car's VIN (v0.66): links — the likeliest two, the rest a tap away.
          if (kind === 'part') tools.push(<ToolTile key="cats" icon={IconBook} label={t('vinCats.short')} aria={t('vinCats.title')} on={cats} onClick={() => (haptic('selection'), setCats((o) => !o))} data-line-tool="catalogs" />);
          // Work handed outside (paint, machining, alignment, a mobile electrician): who, what they charge, back when.
          if (kind === 'labor' && !locked) tools.push(<ToolTile key="out" icon={IconBuildingFactory2} label={t('outsource.title')} on={out} onClick={() => (haptic('selection'), setOutsource(out ? undefined : { state: 'todo' }))} data-line-tool="outside" />);
          if (!service && draftLine && !locked && live?.unconfirmed !== 'group')
            // Set aside (v0.88 «не подтверждена»; v1.72, the owner's note #53: «заменить кнопку на не подтвержденные на архивировать»):
            // a tap, at once — into its group's archive, out of the quote and the invoice; again — back among the lines. (Not a line
            // of a group aside: its group keeps it out.)
            tools.push(
              <ToolTile
                key="archive"
                icon={IconArchive}
                label={live?.unconfirmed ? t('job.archive.inIt') : t('job.archive.put')}
                aria={live?.unconfirmed ? t('job.archive.backFull') : `${t('job.archive.put')} — ${t('job.archive.note')}`}
                on={live?.unconfirmed === true}
                onClick={() => void run(async () => (await setUnconfirmed([item!.id], !live?.unconfirmed), haptic('selection')))}
                data-line-tool="archive"
              />,
            );
          return tools.length ? (
            <div className="line-tools" role="group" aria-label={t('common.more')}>
              {tools}
            </div>
          ) : null;
        })()}

        {kind === 'part' && cats && (
          <div className="ios-group rise-enter">
            <VinCatalogsRow car={{ vin: b.vehicle.vin, make: b.vehicle.make, model: b.vehicle.model, year: b.vehicle.year }} fold />
          </div>
        )}

        {kind === 'part' && !own && (
          // The sellers' offers (v1.93, the owner: «вместо раскрытия карточки снизу — полноценный отдельный экран с таблицей»): a screen
          // of their own — «＋ Вариант» and «Клиенту» on top, the table under them (features/job/Offers.tsx).
          <Modal opened={offersOpen} onClose={() => setOffersOpen(false)} fullScreen={phone} size="xl" title={offers.length ? t('offer.titleN', { n: offers.length }) : t('offer.title')} classNames={{ content: 'offers-screen' }}>
          <div className="line-offers" data-line-offers>
            {/* v1.98 (the owner's note #87): from the chats — this job's requests; the history — what the garage bought of it before */}
            {item && (
              <SegmentedControl
                fullWidth
                value={offersTab}
                onChange={(v) => (haptic('selection'), setOffersTab(v as 'chats' | 'bought'))}
                data={[
                  { value: 'chats', label: `${t('offer.tabChats')} · ${offers.length}` },
                  { value: 'bought', label: bought ? `${t('offer.tabBought')} · ${bought.list.length}` : t('offer.tabBought') },
                ]}
                aria-label={t('offer.title')}
                data-offers-tabs
              />
            )}
            {offersTab === 'bought' && item ? (
              bought?.list.length ? (
                <PurchaseTable
                  list={bought.list}
                  lang={uiLang}
                  make={b.vehicle.make}
                  taken={purchaseTaken}
                  onTake={locked ? undefined : takePurchase}
                  onPaper={(p) => p.paper && void paperPhoto.open({ source: 'paper', id: p.paper.id, mediaId: p.paper.mediaId, seller: shortSupplier(bought.suppliers.get(p.hint.point.supplierId ?? '')?.name ?? ''), date: p.paper.date })}
                  supplierName={(id) => (id ? bought.suppliers.get(id)?.name : undefined)}
                />
              ) : bought ? (
                <p className="line-offers-none" data-bought-none>
                  {t('offer.bought.none')}
                </p>
              ) : null
            ) : (
            <>
            <div className="line-offer-strip">
              {!locked && (
                <button type="button" className="line-offer-add" data-open={!!draft || undefined} aria-expanded={!!draft} onClick={() => (haptic('selection'), setDraft((d) => (d ? null : { kind: offers.length ? 'aftermarket' : 'oem' })))}>
                  <IconPlus size={18} stroke={2.2} aria-hidden />
                  <span>{t('offer.new')}</span>
                </button>
              )}
              {/* Two priced and more: the customer picks. (Not of the draft — v1.108.) */}
              {pricedOffers >= 2 && !inHand && (
                <button type="button" className="line-offer-add line-offer-send" disabled={!title.trim()} aria-label={t('offer.toClient')} onClick={() => (haptic('selection'), setOffersOpen(false), showOptions())} data-offers-send>
                  <IconSend size={18} stroke={2} aria-hidden />
                  <span>{t('offer.toClientShort')}</span>
                </button>
              )}
            </div>
            {draft && (
              <div className="ios-group rise-enter">
                <div className="ios-row">
                  <KindSegment value={draft.kind} onChange={(k) => setDraft({ ...draft, kind: k })} />
                </div>
                <FormRow label={t('qi.costShort')}>
                  <MoneyInput label={undefined} ariaLabel={t('offer.cost')} value={draft.cost} onChange={(c) => setDraft({ ...draft, cost: c })} autoFocus />
                </FormRow>
                <div className="ios-row">
                  <SupplierChips value={draft.supplierId} onChange={(s) => setDraft({ ...draft, supplierId: s })} make={b.vehicle.make} />
                </div>
                <div className="ios-row">
                  <DaysChips value={draft.days} onChange={(d) => setDraft({ ...draft, days: d })} label={t('offer.when')} />
                </div>
                <div className="ios-row">
                  <Button
                    fullWidth
                    variant="light"
                    disabled={draft.cost === undefined}
                    onClick={() => {
                      const o: PartOffer = { id: uid(), kind: draft.kind, costFils: draft.cost, supplierId: draft.supplierId, days: draft.days };
                      setOffers((list) => [...list, o]);
                      // The first offer is the line's until another is picked.
                      if (!offers.length) takeOffer(o);
                      setDraft(null);
                    }}
                  >
                    {t('offer.add')}
                  </Button>
                </div>
              </div>
            )}

            {!offers.length && !draft && (
              <p className="line-offers-none" data-offers-none>
                {t('offer.none')}
              </p>
            )}
            {offers.length > 0 && (
              <OfferTable
                offers={offers}
                asks={b.order.asks}
                lang={uiLang}
                taken={offerTaken}
                onTake={locked ? undefined : takeOffer}
                onDrop={locked ? undefined : (o) => setOffers((list) => list.filter((x) => x.id !== o.id))}
                supplierName={sName}
                onSource={(src) => {
                  // Its message, lit, in its chat in the app (ui/waJump.ts — older messages read until it is there).
                  setOffersOpen(false);
                  onClose();
                  jumpWhenOpen({ chat: src.chat, id: src.msg, t: src.at ? Date.parse(src.at) : Date.now() });
                  navigate(chatPath(src.chat));
                }}
              />
            )}
            </>
            )}
          </div>
          {paperPhoto.node}
          </Modal>
        )}

        {!locked && kind === 'labor' && out && outsource && (
          <div className="ios-group rise-enter">
            <div className="ios-row">
              <SupplierChips service value={outsource.supplierId} onChange={(s) => {
                  const to = { ...outsource, supplierId: s };
                  if (priceOfOther(to)) {
                    setCost(undefined);
                    setNoBuyVat(false);
                  } else if (cost === undefined && hisPrice(to)) {
                    setCost(hisPrice(to)!.costFils);
                    setNoBuyVat(hisPrice(to)!.noVat);
                  }
                  setOutsource(to);
                }} label={t('outsource.who')} />
            </div>
            <div className="ios-row">
              <span className="label">{t('outsource.back')}</span>
              <DaysChips value={outDays ?? (outsource.dueAt ? Math.max(0, daysBetween(dubaiDate(), outsource.dueAt)) : undefined)} onChange={setOutDays} label={t('outsource.back')} />
            </div>
          </div>
        )}

        {/* A line may be saved without a price (a part still to find): it cannot go to the customer until it has one. */}
        {/* Pinned to the bottom of the sheet: "Save" is in reach however long the form is. */}
        {!locked && <div className="sheet-footer">
          {item ? (
            <Button size="lg" fullWidth loading={busy} disabled={!title.trim()} onClick={() => void save()}>
              {t('common.save')}
            </Button>
          ) : (
            // A new line: «＋ Ещё» keeps the sheet for the next one (prices later — v0.68); the name typed is saved
            // with «Сохранить» too, and with nothing typed after a few added it is «Готово».
            <Group gap={8} wrap="nowrap" grow>
              <Button
                size="lg"
                variant="light"
                disabled={!title.trim() || busy}
                leftSection={<IconPlus size={20} stroke={2.2} />}
                onClick={() => {
                  // In the tap: the keyboard stays up for the next name.
                  nameRef.current?.focus();
                  void save(true);
                }}
              >
                {t('qi.next')}
              </Button>
              <Button size="lg" loading={busy} disabled={!title.trim() && !added.length} onClick={() => (title.trim() ? void save() : onClose())}>
                {title.trim() || !added.length ? t('common.save') : t('common.done')}
              </Button>
            </Group>
          )}
        </div>}
      </Stack>
      {service && kit && <ShelfUseSheetFor use={shelfUse ?? null} js={shelfUse ? shelfWith([shelfUse], kit) : undefined} onClose={() => setShelfRole(null)} />}
      <SendDialog customer={b.customer} request={optionsSend} onClose={() => setOptionsSend(null)} />
    </Modal>
  );
}
