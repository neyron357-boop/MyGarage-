import { bodyShapeOf, orderMarks, partLabelKey, partOfMark, type BodyShape } from './carBody';
import { paintOf, type PaintKey } from './carColor';
import { formatDate } from './dates';
import { byPosition, itemTitle } from './items';
import { EXTRA_SLOTS, REQUIRED_SLOTS } from './inspection';
import { circleTitle, fitsPage, TITLE_MAX } from './circleTitle';
import { tidyDetail } from './lineDetail';
import { inDraft } from './lineGroups';
import { isLabourCharge } from './linePrices';
import { pageAdvice, pageQuotes, quoteMoney, type PageAdvice, type PageQuote, type QuoteInput } from './clientQuotes';
import { formatPlate, hasPlate } from './plates';
import type { Customer, DamageMark, DamageType, DamageView, JobNote, Lang, Media, Order, OrderEvent, OrderItem, Plate, Vehicle } from './types';

/*
 * The customer's page of their car (v1.46, the owner: «клиент открывает ссылку, там максимально лёгкий веб, в шапке фото его
 * авто с инфой об авто и имя клиента… галерея фотографий… 3D-моделька из Job card… предыдущие истории ремонта (только без
 * цен)… в истории заказа попадают и закупочные цены от поставщиков — их клиенту нельзя показывать»).
 *
 * What the page holds is decided here, and only here: the car (its name, plate, VIN, colour, body, the last mileage), the
 * customer's name, the garage's name and number; each visit — when, its state in the customer's words, what was asked, the
 * lines the customer was told of (done, in work, offered — never a draft, an unconfirmed line, a declined one, a discount, a
 * fee or the labour charge), the job card's points; the photos and videos of the car, its lines, its points, its check-in and
 * the manager's own notes. Never on it: an amount of money of any kind (price, cost, total, payment), a supplier, a part's
 * brand or number, the manager's words (they reach the page only through the garage's AI, `StoryAnswer`, and its words pass
 * `clientSafe`; v1.59 — but a round video's title, written for the customer: `clientSafe` too), a voice note, a supplier's words or the AI's notes of a chat, the VIN plate's and the Mulkiya's photos, a
 * receipt, a signature, a document. The manager hides any photo or video (`hidden`).
 *
 * v1.63 (the owner 09/12): the quotes the customer agreed to — the customer's own prices, the discount, what was paid and what is
 * left, their PDFs (domain/clientQuotes.ts: only after the manager marked the agreement; he takes any off the page, `hidden`) — and
 * the job's recommendations, priced only when the manager put a price. Still never a cost, a supplier, a part's brand or number.
 * The photos of the manager's own notes — marked (`note`): the page lists them all.
 */

export type { PageAdvice, PageQuote, PageQuoteLine } from './clientQuotes';

export const CLIENT_PAGE_V = 2;

export type ClientState = 'booked' | 'in' | 'wait' | 'parts' | 'work' | 'ready' | 'done';

export interface PageMedia {
  id: string;
  kind: 'photo' | 'video';
  /** A round video («кружочек»). */
  round?: true;
  /** A video with its first frame as a picture (`thumb`): shown at once, the video only when it plays. */
  poster?: true;
  /** A round video's length, seconds (shown before it loads). */
  secs?: number;
  /** When it was taken (or kept). */
  at: string;
  /** A few words of what it shows (the garage's AI, from the manager's notes). */
  caption?: string;
  /**
   * v1.59: a round video's title — the work it shows (domain/circleTitle.ts): its line's name on the page, or the manager's words
   * for it when they are in the page's language (otherwise the AI's `caption` of them says it).
   */
  title?: string;
  /** The visit it is of (none — the car's own photo). */
  visit?: string;
  /** v1.63: from the manager's own notes of the visit (the page's «Фото» lists them). */
  note?: true;
}

export interface PageLine {
  n: number;
  name: string;
  detail?: string;
  kind: 'part' | 'work';
  state: 'done' | 'work' | 'offered';
  qty?: number;
  /** What it is, in the customer's words (the garage's AI). */
  text?: string;
  /** Its photos and videos (ids of `ClientPage.media`). */
  media: string[];
}

export interface PageMark {
  id: string;
  n: number;
  view: DamageView;
  x: number;
  y: number;
  type: DamageType;
  part?: string;
  at?: string;
  /** «Капот», «Вмятина» — in the page's language. */
  partWords: string;
  typeWords: string;
  media: string[];
}

/**
 * What happened on a visit, when (v1.46.2, the owner: «сделать более интерактивным и живым… чтобы клиент ощущал, что тут работают
 * профессионалы»): the car came, its photos round it, the damage noted, the check, the quote sent, the owner's yes, the parts
 * ordered and come, the work begun, a line done, the photos and videos of the work, the quality check, ready, handed over. Never a
 * price, a supplier, a line not told to the customer.
 */
export type EventKind = 'in' | 'photos' | 'marks' | 'check' | 'quote' | 'agreed' | 'partsOrdered' | 'partsIn' | 'work' | 'done' | 'media' | 'circle' | 'qc' | 'ready' | 'out';
export interface PageEvent {
  at: string;
  kind: EventKind;
  /** How many (photos, points, works agreed, parts). */
  n?: number;
  /** The line it is of (a line done). */
  name?: string;
}

/** A regular service coming (the garage's history of the car — domain/regularService.ts): roughly when. */
export interface PageNext {
  name: string;
  at: string;
  state: 'ok' | 'soon' | 'due';
  /** The last time it was done here. */
  lastAt?: string;
}

export interface PageVisit {
  id: string;
  number: number;
  /** When the car came (or is booked for). */
  at: string;
  /** When it left. */
  until?: string;
  km?: number;
  state: ClientState;
  complaint?: string;
  /** The visit in a sentence or two (the garage's AI). */
  summary?: string;
  lines: PageLine[];
  /** Its photos and videos not on a line (ids of `ClientPage.media`). */
  media: string[];
  marks: PageMark[];
  /** What happened, in time order. */
  events: PageEvent[];
  /** Checked before the car was handed over (the garage's words), and the test drive's km. */
  checks?: string[];
  testKm?: number;
  /** Who works on the car (first names, their position). */
  team?: { name: string; role?: string }[];
  /** The owner's own rating of the visit, said on the page (1–5). */
  rating?: number;
  /** v1.63: the quotes the customer agreed to, in their order. */
  quotes?: PageQuote[];
  /** v1.63, with the quotes: paid (an advance, or more) and what is left to pay. */
  paid?: number;
  left?: number;
  /** v1.63: the garage's recommendations for the car. */
  advice?: PageAdvice[];
}

export interface ClientPage {
  v: number;
  lang: Lang;
  made: string;
  garage: { name: string; phone?: string; address?: string; nameAr?: string; /** A small picture (a data address). */ logo?: string; /** Its place on Google Maps. */ maps?: string };
  customer: { name: string };
  car: {
    title: string;
    make: string;
    model: string;
    year?: number;
    plate?: Plate;
    plateText?: string;
    vin?: string;
    color?: string;
    paint?: PaintKey;
    shape: BodyShape;
    km?: number;
    /** Its main photo (an id of `media`). */
    cover?: string;
  };
  /** Every photo and video, the newest first. */
  media: PageMedia[];
  /** The visits, the newest first. */
  visits: PageVisit[];
  /** Its regular services coming, roughly (none — nothing known yet). */
  next?: PageNext[];
  /** The facts the page's assistant answers from (plain text, nothing the page does not show). */
  brief: string;
}

/** The garage's AI on one visit (`/api/ai/story`): what it was, a sentence a line, a caption a photo. */
export interface StoryAnswer {
  summary: string;
  lines: { n: number; text: string }[];
  media: { n: number; line: number; caption: string }[];
}

/** What the garage's AI is told of a visit: the lines the customer knows of and the manager's own notes — never money. */
export interface StoryInput {
  complaint: string;
  lines: { n: number; name: string; detail: string; kind: string; state: string }[];
  notes: { n: number; kind: 'text' | 'photo' | 'video'; text: string }[];
}

export interface VisitInput {
  order: Order;
  items: OrderItem[];
  notes: JobNote[];
  marks: DamageMark[];
  /** The check-in act's photos round the car (its slots), and its dashboard. */
  actPhotos: Media[];
  km?: number;
  /** The job's journal (its steps, parts, lines done). */
  events?: OrderEvent[];
  /** Its quotes sent, and the owner's answers. */
  versions?: { sentAt?: string; atInvoice?: true }[];
  decisions?: { decision: string; decidedAt: string; atInvoice?: true }[];
  /** Its mechanics (first names, positions). */
  team?: { name: string; role?: string }[];
  /** v1.63: its quotes, their answers, its money and the quotes' PDFs. */
  money?: QuoteInput;
}

export interface PageInput {
  lang: Lang;
  made: string;
  garage: { name: string; phone?: string; address?: string; nameAr?: string; logo?: string; maps?: string };
  customer?: Customer;
  /** The car's regular services coming. */
  next?: PageNext[];
  vehicle: Vehicle;
  /** The car's own photos (its main photo first). */
  carPhotos: Media[];
  /** The car's main photo as the app shows it (its own, else its latest check-in's). */
  cover?: string;
  visits: VisitInput[];
  /** Every media record the visits name. */
  media: Map<string, Media>;
  hidden: ReadonlySet<string>;
  stories: ReadonlyMap<string, StoryAnswer | undefined>;
  /** The app's words in the page's language (parts of the car, kinds of damage). */
  t: (key: string) => string;
}

/** Money, suppliers, costs — a sentence that says any of it never reaches the page. */
const NOT_FOR_CLIENT = [
  /\d[\d\s.,]*\s*(aed|dhs?|dirhams?|درهم|дирх|дрх)/i,
  /\b(aed|dhs?|usd)\s*\d/i,
  /\$\s*\d/,
  /\b(price[sd]?|cost[s]?|costing|supplier[s]?|vendor[s]?|purchas\w*|margin|profit|discount\w*|invoice[sd]?|payment[s]?|paid|owe[sd]?|debt|cheap\w*|expensive)\b/i,
  /(цен[аыуе]|стоим|поставщ|закуп|инвойс|счёт|счет|оплат|скидк|наценк|прибыл|долг|дорог|дешев|дешёв|дирх)/i,
  /(سعر|مورد|فاتورة|دفع)/,
];
/** The words of the garage's AI as the page may show them: trimmed — none when they speak of money or suppliers. */
export function clientSafe(text: string | undefined, max = 400): string | undefined {
  const s = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!s || NOT_FOR_CLIENT.some((re) => re.test(s))) return undefined;
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
}

/** The lines the customer was told of: their state on the page (none — not on it). */
export function lineState(order: Order, i: OrderItem): PageLine['state'] | undefined {
  if (i.kind === 'discount' || i.kind === 'fee') return undefined;
  if (isLabourCharge(i.titleEn || i.titleRu || '')) return undefined;
  if (i.approvalState === 'pending') return 'offered';
  if (i.approvalState !== 'approved') return undefined;
  if (i.done || order.stage === 'delivered' || order.stage === 'closed' || order.stage === 'ready') return 'done';
  return 'work';
}

/** A visit's state as the customer reads it. */
export function clientState(order: Order, items: OrderItem[]): ClientState {
  const s = order.stage;
  if (s === 'booked') return 'booked';
  if (s === 'delivered' || s === 'closed') return 'done';
  if (s === 'ready') return 'ready';
  if (items.some((i) => i.approvalState === 'pending' && lineState(order, i))) return 'wait';
  // v1.52 (the status audit 05/12): the stage «ждём запчасти» was the app's own guess — parts nobody marked as bought; only the
  // manager's «Стоит · Деталь едет» says a part is on its way.
  if (order.hold?.reason === 'part' && items.some((i) => lineState(order, i) === 'work')) return 'parts';
  // (v1.52: «awaiting_parts» — its lines are being done: a company's, not asked, are drafts until «Готово».)
  if (s === 'in_progress' || s === 'quality_check' || s === 'awaiting_parts' || items.some((i) => lineState(order, i) === 'work')) return 'work';
  return 'in';
}

const visible = (order: Order, items: OrderItem[]) =>
  [...items]
    .sort(byPosition)
    .map((i) => ({ i, state: lineState(order, i) }))
    .filter((x): x is { i: OrderItem; state: PageLine['state'] } => !!x.state);

/** A manager's note the AI may read: their own words or media — not a supplier's words, not the AI's notes of a chat, not a voice. */
const ownNote = (n: JobNote) => !n.said && !n.ai && !n.rating && n.kind !== 'voice';

/** What the garage's AI is told of a visit (numbered as the page will number them). Nothing to tell — none. */
export function storyInput(v: VisitInput, lang: Lang): StoryInput | undefined {
  const lines = visible(v.order, v.items).map(({ i, state }, k) => ({
    n: k + 1,
    name: itemTitle(i, lang),
    detail: tidyDetail(i.detail) ?? '',
    kind: i.kind === 'part' ? 'part' : 'work',
    state,
  }));
  const notes = [...v.notes]
    .filter(ownNote)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    // v1.59: a round video — its title (the work it shows): the AI captions it in the page's language.
    // (v1.108: a title that is a line of the manager's draft is his own — not said)
    .map((n, k) => ({ n: k + 1, kind: n.kind as 'text' | 'photo' | 'video', text: ((n.round && !inDraft(v.order, v.items, n.titleLine) ? circleTitle(n, v.items, lang) : undefined) ?? n.text ?? '').slice(0, 400) }))
    .filter((n) => n.kind !== 'text' || n.text.trim());
  const complaint = (v.order.complaint ?? '').trim().slice(0, 400);
  if (!lines.length && !notes.some((n) => n.text.trim()) && !complaint) return undefined;
  return { complaint, lines, notes };
}

/** The check-in act's photos a page shows: round the car, its wheels, roof, glass, inside, the dashboard — never the Mulkiya or a signature. */
const ACT_SLOTS = new Set<string>([...REQUIRED_SLOTS, ...EXTRA_SLOTS, 'dashboard']);
/** The car's own photos a page shows: its main photo — never its VIN plate or its Mulkiya. */
const CAR_SLOTS = new Set(['cover']);

const photoOrVideo = (m: Media | undefined): m is Media & { kind: 'photo' | 'video' } => !!m && (m.kind === 'photo' || m.kind === 'video');
const momentOf = (m: Media) => m.takenAt ?? m.createdAt;

/** The page of the car, made of its records (no money, no supplier — see above). */
export function buildClientPage(input: PageInput): { page: ClientPage; media: string[] } {
  const { lang, vehicle: car, hidden, t } = input;
  const shape = bodyShapeOf(car);
  const all = new Map<string, PageMedia>();
  const take = (id: string | undefined, visit?: string, extra: Partial<PageMedia> = {}): string | undefined => {
    if (!id || hidden.has(id)) return undefined;
    const m = input.media.get(id);
    if (!photoOrVideo(m)) return undefined;
    const had = all.get(id);
    if (had) {
      if (extra.caption && !had.caption) had.caption = extra.caption;
      if (extra.note) had.note = true;
      return id;
    }
    all.set(id, { id, kind: m.kind, at: momentOf(m), ...(m.kind === 'video' && m.poster ? { poster: true as const } : {}), ...(visit ? { visit } : {}), ...extra });
    return id;
  };

  const visits: PageVisit[] = [];
  /** The quotes' PDFs the page gives (v1.63): the server gives only the files a page names. */
  const files = new Set<string>();
  const ordered = [...input.visits].sort((a, b) => (b.order.arrivedAt ?? b.order.createdAt).localeCompare(a.order.arrivedAt ?? a.order.createdAt));
  for (const v of ordered) {
    const o = v.order;
    if (o.stage === 'cancelled') continue;
    const story = input.stories.get(o.id);
    const shown = visible(o, v.items);
    const lines: PageLine[] = shown.map(({ i, state }, k) => ({
      n: k + 1,
      name: itemTitle(i, lang),
      ...(tidyDetail(i.detail) ? { detail: tidyDetail(i.detail) } : {}),
      kind: i.kind === 'part' ? 'part' : 'work',
      state,
      ...(i.qty > 1 ? { qty: i.qty } : {}),
      ...(clientSafe(story?.lines.find((x) => x.n === k + 1)?.text) ? { text: clientSafe(story?.lines.find((x) => x.n === k + 1)?.text) } : {}),
      media: (i.mediaIds ?? []).map((id) => take(id, o.id)).filter((x): x is string => !!x),
    }));
    // The manager's own photos and videos, numbered as the AI was told; each goes to the line the AI said it shows.
    const loose: string[] = [];
    const own = [...v.notes]
      .filter(ownNote)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .map((n, k) => ({ n, k: k + 1 }))
      .filter(({ n }) => n.kind !== 'text' || (n.text ?? '').trim());
    for (const { n, k } of own) {
      if ((n.kind !== 'photo' && n.kind !== 'video') || !n.mediaId) continue;
      const said = story?.media.find((x) => x.n === k);
      // v1.59: a circle's title — its line picked (named as the page names it), else the manager's words in the page's language.
      const titled = n.round && n.titleLine ? shown.findIndex(({ i }) => i.id === n.titleLine) : -1;
      const typed = n.round && titled < 0 && n.title && !inDraft(o, v.items, n.titleLine) ? clientSafe(n.title, TITLE_MAX) : undefined;
      const title = titled >= 0 ? lines[titled].name : typed && fitsPage(typed, lang) ? typed : undefined;
      const id = take(n.mediaId, o.id, { note: true, ...(n.round ? { round: true as const } : {}), ...(n.round && n.seconds ? { secs: n.seconds } : {}), ...(title ? { title } : {}), ...(clientSafe(said?.caption, 120) ? { caption: clientSafe(said?.caption, 120) } : {}) });
      if (!id) continue;
      const line = titled >= 0 ? lines[titled] : said?.line ? lines.find((l) => l.n === said.line) : undefined;
      if (line && !line.media.includes(id)) line.media.push(id);
      else if (!line) loose.push(id);
    }
    for (const p of [...v.actPhotos].filter((x) => ACT_SLOTS.has(x.slot)).sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      const id = take(p.id, o.id);
      if (id && !loose.includes(id)) loose.push(id);
    }
    const marks: PageMark[] = orderMarks(v.marks).map((m, k) => {
      const part = partOfMark(shape, m);
      return {
        id: m.id,
        n: k + 1,
        view: m.view,
        x: m.x,
        y: m.y,
        type: m.type,
        ...(m.part ? { part: m.part } : {}),
        ...(m.at ? { at: m.at } : {}),
        partWords: t(partLabelKey(part)),
        typeWords: t(`damage.type.${m.type}`),
        media: [m.mediaId, ...(m.more ?? [])].map((id) => take(id, o.id)).filter((x): x is string => !!x),
      };
    });
    // v1.63: the quotes agreed (their money under them), the recommendations.
    const quotes = v.money ? pageQuotes(v.money, hidden) : [];
    const money = quotes.length && v.money ? quoteMoney(o, v.items, v.money) : undefined;
    const advice = pageAdvice(o, v.items, lang);
    for (const q of quotes) if (q.file) files.add(q.file);
    const complaint = (o.complaint ?? '').trim();
    const state = clientState(o, v.items);
    // A visit with nothing on it is left out — unless it is the car's visit now (the customer sees it is in).
    const live = state !== 'done';
    if (!lines.length && !loose.length && !marks.length && !complaint && !live && !quotes.length && !advice.length) continue;
    const driven = o.testDriveEndKm && o.testDriveStartKm && o.testDriveEndKm > o.testDriveStartKm ? o.testDriveEndKm - o.testDriveStartKm : undefined;
    const checks = Object.entries(o.qcChecks ?? {})
      .filter(([, on]) => on)
      .map(([k]) => (k === 'test_drive' && driven ? `${t(`qc.${k}`)} · ${driven} km` : t(`qc.${k}`)))
      .filter((x) => x && !x.startsWith('qc.'));
    // The test drive's km said on its own only when its check is not ticked.
    const testKm = driven && !o.qcChecks?.test_drive ? driven : undefined;
    const rated = v.notes.filter((n) => n.rating).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.rating?.stars;
    visits.push({
      id: o.id,
      number: o.number,
      at: o.bookedFor && state === 'booked' ? o.bookedFor : o.arrivedAt ?? o.createdAt,
      ...(state === 'done' && (o.deliveredAt ?? o.closedAt) ? { until: o.deliveredAt ?? o.closedAt } : {}),
      ...(v.km ? { km: v.km } : {}),
      state,
      ...(complaint ? { complaint: complaint.slice(0, 400) } : {}),
      ...(clientSafe(story?.summary) ? { summary: clientSafe(story?.summary) } : {}),
      lines,
      media: loose,
      marks,
      events: timelineOf(v, new Map(shown.map(({ i }, k) => [i.id, lines[k].name])), own.map((x) => x.n), input.hidden),
      ...(checks.length ? { checks } : {}),
      ...(testKm ? { testKm } : {}),
      ...(v.team?.length ? { team: v.team } : {}),
      ...(rated ? { rating: rated } : {}),
      ...(quotes.length ? { quotes } : {}),
      ...(money ? money : {}),
      ...(advice.length ? { advice } : {}),
    });
  }

  // The car's own photos: its main one first.
  const carPhotos = input.carPhotos.filter((p) => CAR_SLOTS.has(p.slot));
  for (const p of carPhotos) take(p.id);
  // The main photo the app shows: the car's own, or a check-in's round it (never the Mulkiya's, the VIN plate's).
  const coverMedia = input.cover ? input.media.get(input.cover) : undefined;
  const coverOk = !!coverMedia && (coverMedia.ownerType === 'vehicle' ? CAR_SLOTS.has(coverMedia.slot) : ACT_SLOTS.has(coverMedia.slot));
  const cover = (coverOk ? take(input.cover) : undefined) ?? carPhotos.map((p) => take(p.id)).find(Boolean) ?? [...all.values()].find((m) => m.kind === 'photo')?.id;
  const media = [...all.values()].sort((a, b) => b.at.localeCompare(a.at));
  const km = visits.find((v) => v.km)?.km;
  const plateText = hasPlate(car.plate) ? formatPlate(car.plate, lang) : undefined;
  const title = [car.make, car.model].filter(Boolean).join(' ') || plateText || '';
  const name = (input.customer?.type === 'company' && input.customer.companyName ? input.customer.companyName : input.customer?.name ?? '').trim();
  const page: ClientPage = {
    v: CLIENT_PAGE_V,
    lang,
    made: input.made,
    garage: {
      name: input.garage.name,
      ...(input.garage.phone ? { phone: input.garage.phone } : {}),
      ...(input.garage.address ? { address: input.garage.address } : {}),
      ...(input.garage.nameAr ? { nameAr: input.garage.nameAr } : {}),
      ...(input.garage.logo ? { logo: input.garage.logo } : {}),
      ...(input.garage.maps ? { maps: input.garage.maps } : {}),
    },
    customer: { name },
    car: {
      title,
      make: car.make,
      model: car.model,
      ...(car.year ? { year: car.year } : {}),
      ...(hasPlate(car.plate) ? { plate: car.plate, plateText } : {}),
      ...(car.vin ? { vin: car.vin } : {}),
      ...(car.color ? { color: car.color } : {}),
      ...(paintOf(car.color) ? { paint: paintOf(car.color) } : {}),
      shape,
      ...(km ? { km } : {}),
      ...(cover ? { cover } : {}),
    },
    media,
    visits,
    ...(input.next?.length ? { next: input.next } : {}),
    brief: '',
  };
  page.brief = briefOf(page);
  return { page, media: [...media.map((m) => m.id), ...files] };
}

const STATE_EN: Record<ClientState, string> = {
  booked: 'booked',
  in: 'in the garage, being checked',
  wait: 'in the garage, waiting for the owner’s answer on the offered work',
  parts: 'in the garage, waiting for parts',
  work: 'in the garage, being repaired',
  ready: 'ready to be collected',
  done: 'done, the car left',
};

/** The facts the assistant answers from — the page's own, in plain English (it answers in the owner's language). */
export function briefOf(page: ClientPage): string {
  const out: string[] = [];
  const g = page.garage;
  out.push(`Garage: ${g.name}${g.phone ? `, phone/WhatsApp ${g.phone}` : ''}${g.address ? `, ${g.address}` : ''}.`);
  const c = page.car;
  out.push(
    `Car: ${[c.title, c.year].filter(Boolean).join(' ')}${c.plateText ? `, plate ${c.plateText}` : ''}${c.vin ? `, VIN ${c.vin}` : ''}${c.color ? `, colour ${c.color}` : ''}${c.km ? `, last mileage ${c.km} km` : ''}.`,
  );
  if (page.customer.name) out.push(`Owner: ${page.customer.name}.`);
  out.push(`Visits to this garage: ${page.visits.length}. Photos and videos on the page: ${page.media.length}.`);
  for (const v of page.visits) {
    out.push('');
    out.push(`Visit No. ${v.number}: ${formatDate(v.at)}${v.until ? ` – ${formatDate(v.until)}` : ''}${v.km ? `, ${v.km} km` : ''} — ${STATE_EN[v.state]}.`);
    if (v.complaint) out.push(`  The owner asked: "${v.complaint}"`);
    if (v.summary) out.push(`  In short: ${v.summary}`);
    for (const l of v.lines) out.push(`  - ${l.name}${l.qty ? ` ×${l.qty}` : ''}${l.detail ? ` (${l.detail})` : ''} — ${l.state === 'done' ? 'done' : l.state === 'work' ? 'agreed, being done' : 'offered, waiting for the owner’s answer'}${l.text ? `. ${l.text}` : ''}`);
    if (v.marks.length) out.push(`  Damage noted at check-in: ${v.marks.map((m) => `${m.n}. ${m.partWords} — ${m.typeWords}`).join('; ')}.`);
    if (v.events.length) out.push(`  What happened: ${v.events.map((e) => `${formatDate(e.at)} ${e.kind}${e.n ? ` ×${e.n}` : ''}${e.name ? ` (${e.name})` : ''}`).join('; ')}.`);
    if (v.checks?.length) out.push(`  Checked before handover: ${v.checks.join(', ')}${v.testKm ? `; test drive ${v.testKm} km` : ''}.`);
    if (v.team?.length) out.push(`  Worked on it: ${v.team.map((m) => [m.name, m.role].filter(Boolean).join(', ')).join('; ')}.`);
    const n = v.media.length + v.lines.reduce((s, l) => s + l.media.length, 0);
    if (n) out.push(`  Photos and videos of this visit: ${n}.`);
    // v1.63: the agreed quotes are on the page with their prices — the assistant names them, never their money.
    if (v.quotes?.length) out.push(`  Agreed estimates on the page: ${v.quotes.length} (their prices and PDFs are on the page).`);
    if (v.advice?.length) out.push(`  The garage recommends: ${v.advice.map((a) => a.name).join('; ')}.`);
  }
  if (page.next?.length) out.push('', `Regular services coming (roughly, by this garage's history of the car): ${page.next.map((x) => `${x.name} — around ${formatDate(x.at)}`).join('; ')}.`);
  return out.join('\n').slice(0, 14_000);
}

const STEP_EVENT: Partial<Record<string, EventKind>> = { diagnostics: 'check', in_progress: 'work', quality_check: 'qc', ready: 'ready', delivered: 'out', closed: 'out' };

/**
 * What happened on a visit, in time order (v1.46.2): from the job's journal and its records — what the customer may know only:
 * the lines on the page, the manager's own photos and videos (not hidden), the steps. The same thing told twice within a few
 * minutes — once (its count summed).
 */
export function timelineOf(v: VisitInput, names: ReadonlyMap<string, string>, own: JobNote[], hidden: ReadonlySet<string>): PageEvent[] {
  const o = v.order;
  const out: PageEvent[] = [];
  const add = (e: PageEvent | undefined) => e && e.at && out.push(e);
  if (o.stage !== 'booked') add({ at: o.arrivedAt ?? o.createdAt, kind: 'in' });
  const acts = v.actPhotos.filter((m) => ACT_SLOTS.has(m.slot) && !hidden.has(m.id)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (acts.length) add({ at: acts[0].createdAt, kind: 'photos', n: acts.length });
  const marks = orderMarks(v.marks).filter((m) => m.at);
  if (v.marks.length) add({ at: marks[0]?.at ?? acts[0]?.createdAt ?? o.arrivedAt ?? o.createdAt, kind: 'marks', n: v.marks.length });
  // v1.52.1: what «Готово» wrote at the invoice (`atInvoice`) — no quote went to the customer, nobody asked him then.
  for (const q of v.versions ?? []) if (q.sentAt && !q.atInvoice) add({ at: q.sentAt, kind: 'quote' });
  const yes = (v.decisions ?? []).filter((d) => d.decision === 'approve' && !d.atInvoice).sort((a, b) => a.decidedAt.localeCompare(b.decidedAt));
  for (const d of yes) add({ at: d.decidedAt, kind: 'agreed', n: 1 });
  for (const e of [...(v.events ?? [])].sort((a, b) => a.at.localeCompare(b.at))) {
    const p = (e.payload ?? {}) as Record<string, unknown>;
    if (e.type === 'stage' && !p.backward) {
      const k = STEP_EVENT[String(p.to)];
      if (k && !(k === 'out' && out.some((x) => x.kind === 'out'))) add({ at: e.at, kind: k });
    } else if (e.type === 'done') {
      // (v1.52.1, С4: no «запчасти заказаны / получены» — the garage does not keep them; «получено» was set by «Сделано» itself)
      const name = names.get(String(p.itemId ?? ''));
      if (name) add({ at: e.at, kind: 'done', name });
    }
  }
  for (const n of own) {
    if ((n.kind !== 'photo' && n.kind !== 'video') || !n.mediaId || hidden.has(n.mediaId)) continue;
    add({ at: n.createdAt, kind: n.round ? 'circle' : 'media', n: 1 });
  }
  if (o.qcDoneAt && !out.some((x) => x.kind === 'qc')) add({ at: o.qcDoneAt, kind: 'qc' });
  out.sort((a, b) => a.at.localeCompare(b.at));
  // The same thing within 15 minutes — once, counted (four photos added one after another — «4 photos»).
  const merged: PageEvent[] = [];
  for (const e of out) {
    const last = merged[merged.length - 1];
    const near = last && last.kind === e.kind && new Date(e.at).getTime() - new Date(last.at).getTime() < 15 * 60_000;
    if (near && e.n !== undefined && last.n !== undefined) last.n += e.n;
    else if (near && e.kind !== 'done') continue;
    else merged.push({ ...e });
  }
  return merged.slice(-40);
}
