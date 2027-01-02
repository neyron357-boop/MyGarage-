import type { Arrived } from './arrival';
import type { WaAuto, WaTarget } from './waAuto';
import type { NotifySettings } from './notify';
import type { ChatSigns, Turn } from './chatStudy';
// Domain types. Field names follow docs/04-data-model.md (camelCase in code).
// Money is always integer fils (1 AED = 100 fils). VAT rates are basis points (500 = 5%).

export type Lang = 'ru' | 'en';
export type Emirate = 'DXB' | 'AUH' | 'SHJ' | 'AJM' | 'RAK' | 'UAQ' | 'FUJ';
export type Channel = 'whatsapp' | 'telegram' | 'call';
/**
 * How money moved: cash (the cash box), card, bank transfer — or past the garage's cash box and card (`outside`, v0.27): an
 * expense paid with other money (the owner's own…) — not a debt; money in the owner took himself. It counts as income or an
 * expense all the same; no cash moves, no card total.
 * A cheque (`cheque`, v1.71, the owner: «добавь для компаний новый метод оплаты чеком»): money in from a company — bank money
 * as a transfer (the card's purse in the book, no cash moves), offered only where a company pays; not in a day's card total.
 */
export type PayMethod = 'cash' | 'card' | 'transfer' | 'cheque' | 'outside';
/** How an expense is paid: at once (cash, card, transfer) — or on credit: owed by the garage, paid later in parts. */
export type ExpenseMethod = PayMethod | 'credit';
export type Localized = { ru?: string; en?: string };

export interface Plate {
  emirate: Emirate;
  code: string;
  number: string;
}

export interface Settings {
  /** v1.102: what is done with the LAUNCH scanner's diagnostics (services/scanDiags.ts `saveScannerPrefs`). */
  scanner?: ScannerPrefs;
  id: 'main';
  name: string;
  /** Name and address in Arabic: the right-hand side of the document header, as on the garage's invoices. */
  nameAr?: string;
  addressAr?: string;
  /** Arabic line of the document footer. */
  docFooterAr?: string;
  address: string;
  phone: string;
  email: string;
  trn: string;
  bankDetails: string;
  googleMapsUrl: string;
  /**
   * Where the garage is, for «/» in a chat (v1.93, domain/garagePlace.ts): its point on the map (never where a phone is), the
   * landmarks in words, a photo of the gate and what is around it (a JPEG data URL, ≤ 1280 px).
   */
  place?: { point?: { lat: number; lng: number }; landmarks?: string; photo?: string };
  logoDataUrl?: string;
  vatRateBp: number;
  pricesIncludeVat: boolean;
  defaultMarkupBp: number;
  /** v1.137: a part's markup by its cost — up to 50 AED · to 200 · dearer (basis points; none — domain/markup.ts). */
  partMarkup?: [number, number, number];
  /** «Нормо-час» — kept in old data, read by nothing (its field gone in v1.69, PC audit Р1). */
  laborRateFils: number;
  /**
   * The owner's labour prices over the price list's (v1.66, domain/labourRates.ts): work id → net fils for a car · an SUV,
   * pickup or van · a truck or bus · a premium car (v1.85; three of them, kept before — the last for both). A work not here — the list's.
   */
  labourRates?: Record<string, number[]>;
  /**
   * The services a part brings by itself (v1.76, domain/followUps.ts): each off, or the owner's price (fils, as prices are typed) —
   * the alignment, the discs' skimming (each disc), the AC's gas. Not here — on, at the rule's price (the gas — the history's).
   */
  followUps?: Partial<Record<'align' | 'skim' | 'acGas' | 'machine', { off?: true; fils?: number }>>;
  defaultNoCallLimitFils: number;
  prepaymentThresholdFils: number;
  estimateValidityDays: number;
  freeStorageDays: number;
  storageFeePerDayFils: number;
  diagnosticsFeeFils: number;
  warrantyLaborMonths: number;
  warrantyLaborKm: number;
  boardWarnHours: number;
  boardAlertHours: number;
  intakeTerms: Localized;
  warrantyText: Localized;
  docFooter: Localized;
  setupDone: boolean;
  /** The manager went through the starter price list (setup checklist, until v1.69 — templates have no prices since): not read. */
  pricesReviewed?: boolean;
  /**
   * The owner (v1.96, the Money Tracker): his name, and the income categories that are money he gives the administrator
   * (`confirmedAt` — said by a person: until then an income of such a category is only a proposal, never an advance).
   */
  owner?: { name?: string; categories?: string[]; confirmedAt?: string };
  /** Opening balances of the money book ("Cash Start" / "Card Start" of the garage's money sheet). */
  cashStartFils?: number;
  cardStartFils?: number;
  /** The garage's own quick-pick lists (domain/quickLists.ts); missing → the standard English ones. */
  quickLists?: Partial<Record<'complaints' | 'warningLights' | 'functionChecks' | 'skipReasons', string[]>>;
  /**
   * What the phone is notified of and when (v0.74, domain/notify.ts): the hours and days, each kind's delay and repeat,
   * the morning's summary. Missing — the defaults; a field missing in it — its default (`notifyOf`).
   */
  notify?: Partial<NotifySettings>;
  /**
   * What the garage's WhatsApp says by itself (v0.79, domain/waAuto.ts): the work group, the boss, the wash, the
   * requests to suppliers and their answers. Missing — the defaults (`waAutoOf`); written only by `saveWaAuto`.
   */
  waAuto?: { [K in keyof WaAuto]?: Partial<WaAuto[K]> };
  /** v1.164: the last day whose report went to the owner (YYYY-MM-DD) — from any device, once WhatsApp had it (services/daySent.ts). */
  dayReportSent?: string;
  /**
   * The statuses the manager gave WhatsApp chats by hand (v0.81, domain/whatsapp.ts `WaTag`): by chat id. Written only by
   * `tagChats` (services/whatsapp.ts).
   */
  waChatTags?: Record<string, 'customer' | 'supplier' | 'service' | 'work'>;
  /**
   * Who a chat is, as the AI said by its name and words (v0.86, the owner: «ИИ должен мониторить входящие сообщения ватсап
   * и присваивать им статусы»): under the person's own status (`waChatTags`) and the base's people; «other» — asked, not
   * one of them (not asked again).
   */
  waChatAi?: Record<string, 'customer' | 'supplier' | 'other'>;
}

/** Who brings customers to the garage (v1.172): a person by name — on the staff or not. */
export interface Marketer {
  id: string;
  name: string;
  createdAt: string;
  /** No longer offered for new customers; theirs stay theirs. */
  hiddenAt?: string;
}

/** From this moment on the customer's jobs are this marketer's (`from: ''` — every job); no `id` — the garage's own again. */
export interface MarketerStep {
  id?: string;
  from: string;
}

/** Where a customer heard of the garage. */
export type CustomerSource = 'instagram' | 'tiktok' | 'facebook' | 'google_maps' | 'referral' | 'signage' | 'social' | 'repeat' | 'other';

export interface Customer {
  id: string;
  name: string;
  phone: string; // E.164
  whatsapp?: string;
  telegram?: string;
  preferredChannel: Channel;
  docLanguage: Lang;
  type: 'individual' | 'company';
  companyName?: string;
  trn?: string;
  address?: string;
  email?: string;
  source?: CustomerSource;
  /** Who brought them (v1.172, domain/marketers.ts) — none: the garage's own. Written only by services/marketers.ts. */
  marketer?: MarketerStep[];
  notes?: string;
  /**
   * Months of its account closed for changes (v0.69, the user: «замок на месяцы, которые нельзя редактировать»): YYYY-MM.
   * A job of such a month (domain/monthLock.ts) is not changed, deleted, reopened or moved; no job or invoice goes in.
   */
  lockedMonths?: string[];
  /**
   * A company's own WhatsApp group (v0.79, the user: «группа корпоративного клиента, куда кидаются фото-отчёты каждого
   * визита»): a job's report goes there with one tap — never a price.
   */
  waGroup?: WaTarget;
  /**
   * Asked before the work or not (v1.52, the owner 05/12: «компании — без согласия, частные — устно»): none set — a company
   * is not asked, a person is (domain/jobStatus.ts `consentOf`). Not asked: priced lines are in work at once, no quote step.
   */
  consent?: 'ask' | 'none';
  /**
   * How they pay (v1.53, the owner 05/12: «долг компании — месяцем, срок компании», «до 15-го»): `now` — at once (a debt's term is
   * the day signed on its paper); `month` — on account: a month's jobs due by `payDay` of the next month. None set — a company
   * on account, a person at once (domain/debts.ts `billingOf`).
   */
  billing?: 'now' | 'month';
  /** On account: the day of the next month a month is due by (none — 15). */
  payDay?: number;
  /**
   * v1.58 (the owner 09/12: «каждый понедельник… отправить в группу компании инвойсы стейтмент, но после проверки»): the Monday
   * (YYYY-MM-DD) whose «Выписка за месяц» in «Сегодня» was sent or not needed — not said again that week.
   */
  statementSentFor?: string;
  createdAt: string;
  archivedAt?: string;
}

export interface Vehicle {
  id: string;
  plate: Plate;
  plateSearch: string;
  vin?: string;
  make: string;
  model: string;
  year?: number;
  engine?: string;
  color?: string;
  /** Its body (v0.45): a fleet's reports group the cars by it. */
  type?: VehicleType;
  /**
   * The garage's AI read this VIN (v0.48, domain/ai.ts): asked once a VIN — what it filled (only empty fields), and what
   * they were, for «Отменить».
   */
  /** v1.140: the year the import put and nothing confirmed — taken off (domain/importYear.ts), kept for «Отменить». */
  yearWas?: { year: number; at: string };
  vinAi?: {
    vin: string;
    at: string;
    filled: ('make' | 'model' | 'year' | 'engine' | 'type')[];
    /** What the VIN said the car is (v0.89 — its maker, the model when known): held against the photo's word. */
    make?: string;
    model?: string;
  };
  /**
   * The make and model the garage's AI saw on the car's photo at check-in (v0.89, domain/carPhoto.ts): put only into what
   * was empty; held against the VIN when one comes. `checked` — the VIN said the same car (its model too).
   */
  photoAi?: { make: string; model: string; at: string; checked?: true };
  /**
   * The colour the garage's AI saw on the car's photo (v1.38, the job card's 3D car in the car's colour): which photo was asked
   * (each once), what it said — written into `color` only when that was empty.
   */
  colorAi?: { photo?: string; color?: string; at: string };
  /**
   * The photo and the VIN say different cars (v0.89, the owner: «если есть разногласия — приложение должно попросить ручное
   * вмешательство»): what each said, until a person chooses (`settleCarCheck`) or writes the make and model themselves.
   */
  carCheck?: { photo: { make: string; model: string }; vin: { make?: string; model?: string }; at: string };
  customerId: string;
  notes?: string;
  /** "Time for a service" sent (or dismissed) after its last job: it leaves the Today list until the next one. */
  serviceRemindedAt?: string;
  /**
   * v1.16: its regular services told the customer (or not needed) — when, by service (domain/regularService.ts): not said again
   * until the service is done again.
   */
  serviceTold?: Partial<Record<'oil' | 'atf' | 'brakes' | 'brakeFluid' | 'coolant' | 'ac' | 'cabin' | 'air' | 'plugs' | 'battery' | 'tyres' | 'align' | 'check', string>>;
  /** Audit 27/11: the Mulkiya's expiry (YYYY-MM-DD) — read off its front on the phone (`read`), or set by hand (`hand`). */
  regExpires?: string;
  regFrom?: 'read' | 'hand';
  /** The Mulkiya front photo already read for its expiry (a photo is read once). */
  regReadOf?: string;
  /** v1.22: the Mulkiya front photo already read for the owner's name (a customer with no name takes it; a photo is read once). */
  ownerReadOf?: string;
  /** The expiry the customer was reminded of (once for each). */
  regRemindedFor?: string;
  createdAt: string;
  archivedAt?: string;
}

/** A car's body, as a fleet's report names it (v0.45): Pickup, Van / Minibus, Bus, Truck, SUV, MPV, Sedan (v1.31: Hatchback). */
export type VehicleType = 'pickup' | 'van' | 'bus' | 'truck' | 'suv' | 'mpv' | 'sedan' | 'hatch';

/**
 * An invoice the garage gave a customer before this app, read off its PDF (v0.45 — a corporate customer's history, May–October 2026):
 * the document as it is — its number, day, car, lines and sums as printed. Not this app's invoice: it is not revenue,
 * VAT, a debt or money here; it goes into the customer's reports. One record per document: the same document read again
 * is the same record (`id` — the template, the kind of number, the number and the day: numbers repeat between the two
 * templates).
 */
export interface HistoryInvoice {
  id: string;
  customerId: string;
  /** The car (the printed plate's; a plate that is surely a typo — the car it is, with a flag). */
  vehicleId: string;
  /** The job in MyGarage it is the invoice of — an Eaglecart job brought in as history (July–October). */
  orderId?: string;
  /** 'A' — the old template (May–June: "INVOICE # 224", Item · Quantity · Rate · Amount); 'B' — the Tax Invoice. */
  template: 'A' | 'B';
  /** The number printed: an invoice's ("INVOICE #", "Invoice Number") or a job's ("Job ID"). */
  numberKind: 'invoice' | 'job';
  number: string;
  /** YYYY-MM-DD, as printed; `time` — "4:50 PM" when printed. */
  date: string;
  time?: string;
  /** The plate as printed ("PLATE NO.EE-12345", "W - 12345") and as code-number ("EE-12345"). */
  plateRaw: string;
  plate: string;
  /** The car as printed ("NISSAN URVAN", "Nissan Urvan (White)"); the VIN when printed. */
  vehicleText: string;
  vin?: string;
  lines: HistoryLine[];
  /** Without VAT, the VAT, with VAT — the lines' sums (equal to what is printed: checked when read). */
  netFils: number;
  vatFils: number;
  totalFils: number;
  paymentMethod?: string;
  /** Where it was read: the file (its SHA-256), the page; `pages` — when it goes on (May's 224: its terms). */
  source: { file: string; sha256: string; page: number; pages?: number };
  /** What does not agree, marked — nothing is put right silently. */
  flags?: HistoryFlag[];
  importedAt: string;
}

/** A line of a history invoice: the work or part as printed, its quantity and sums; its standard service. */
export interface HistoryLine {
  description: string;
  qty: number;
  /** Price of one, without VAT, as printed. */
  unitNetFils: number;
  /** The line's discount without VAT, when printed (Tax Invoice's Discount column). */
  discountFils?: number;
  netFils: number;
  /** ROUND(net × rate) — the line's VAT. */
  vatFils: number;
  grossFils: number;
}

export interface HistoryFlag {
  /**
   * job-sum — the job here has another sum; job-car — the job here is on another car; job-twin — its job is the one
   * Eaglecart's double of it was taken into; no-job — no job here; plate — the printed plate is not a car of the customer,
   * the car it surely is is named; new-car — a car brought in with it.
   */
  code: 'job-sum' | 'job-car' | 'job-twin' | 'no-job' | 'plate' | 'new-car';
  text: string;
}

/**
 * A row of a month's summary page (v0.45): typed by hand there, so kept apart from the invoices and matched with them —
 * for the garage's own check, never for the customer. `kind: 'total'` — the summary's printed TOTAL.
 */
export interface HistorySummaryRow {
  id: string;
  customerId: string;
  /** YYYY-MM */
  month: string;
  kind: 'row' | 'total';
  /** Its place in the summary (1…); the total — 0. */
  no: number;
  date?: string;
  vehicleText?: string;
  plateRaw?: string;
  plate?: string;
  invoiceNo?: string;
  amountFils: number;
  /** The invoice it is (none — no document for it). */
  invoiceId?: string;
  /** ok · amount (another sum) · plate (another plate: a typo) · plate-amount · missing (no document). */
  status: 'ok' | 'amount' | 'plate' | 'plate-amount' | 'missing' | 'total';
  source: { file: string; sha256: string; page: number };
  importedAt: string;
}

/** A category of the standard services (v0.45): «Engine», «Brakes»… — edited in the app. */
export interface ServiceCategory {
  id: string;
  name: string;
  position: number;
  archivedAt?: string;
}

/**
 * A standard service (v0.45): what a line of an invoice is, whatever its words — «Oil change (engine oil + filter)».
 * `keywords` — the rules: a line whose words hold one of them is this service (the longest that fits wins); `kind: 'oil'`
 * — an oil change (a fleet's report counts them per car).
 */
export interface Service {
  id: string;
  name: string;
  categoryId: string;
  keywords: string[];
  /** oil — an oil change (counted on each car); labour — a line that starts with its words is labour, whatever it names after. */
  kind?: 'oil' | 'labour';
  position: number;
  archivedAt?: string;
}

/** A description as printed → its standard service (v0.45): the catalogue's own entries, a rule's find, or by hand. */
export interface ServiceMapEntry {
  /** The description's key: upper case, its spaces and marks evened (`descKey`). */
  id: string;
  description: string;
  serviceId: string;
  by: 'seed' | 'rule' | 'hand';
  at: string;
}

export interface Ownership {
  id: string;
  vehicleId: string;
  customerId: string;
  from: string;
  to?: string;
}

export type Stage =
  | 'booked'
  | 'intake'
  | 'diagnostics'
  | 'awaiting_approval'
  | 'awaiting_parts'
  | 'in_progress'
  | 'quality_check'
  | 'ready'
  | 'delivered'
  | 'closed'
  | 'cancelled';

export type Outcome = 'in_progress' | 'completed' | 'repair_declined' | 'no_show' | 'cancelled';

/**
 * A job carried over from the previous system (Eaglecart) with what was known there. History jobs
 * get no invoice or payment in MyGarage (money was not kept consistently there), so they are never
 * counted as owed and do not enter revenue or VAT reports.
 */
/** A scanner's report imported into a job (services/obd.ts). */
export interface ObdScan {
  id: string;
  importedAt: string;
  /** When the car was scanned, as the report says. */
  testedAt?: string;
  tool?: string;
  codes: { code: string; full: string; description: string; state: string; system: string }[];
  odometer?: { value: number; unit: 'km' | 'mi' };
  vin?: string;
  /** The report itself (PDF in media). */
  mediaId?: string;
  /** What the import put into the check-in act still open then (v0.22), so deleting the scan takes back just that. */
  intoAct?: ObdIntoAct;
}

/** A scan's share of a check-in act: codes it added, the mileage it filled, whether the act said "no codes" before. */
export interface ObdIntoAct {
  id: string;
  codes: string[];
  mileageKm?: number;
  noCodesBefore?: boolean;
}

export interface ImportedFrom {
  system: 'eaglecart';
  jobId: string;
  /** Job number shown in Eaglecart. */
  jobNo: string;
  /** Status there: Pending, In Progress, Delivered, Quotation… */
  status: string;
  /** Eaglecart order the job was converted to (#1024), with the payment recorded there. */
  orderNo?: string;
  paidFils?: number;
  payMethod?: string;
  /** Job total there, gross. */
  totalFils: number;
  /** Closed history (true) or a job carried over to continue in MyGarage (false). */
  history: boolean;
  importedAt: string;
  /**
   * Eaglecart's own double entries of this job (the same car, day and work under another number there), taken out of
   * MyGarage: an import of Eaglecart does not bring them in again.
   */
  twins?: { jobId: string; jobNo: string }[];
}

/**
 * A group of a job's lines (v1.45, the owner's note #40: «наверху вкладочки групп, первая текущая, и кнопка плюс… создаёт вторую
 * группу с пустыми позициями… позиции можно перемещать / копировать между группами… убрать кнопку «Варианты», вместо этого это
 * группы… переключил на вкладку другой группы и нажал на печать сметы — печатаются позиции именно той группы»; his choice 04/12:
 * alternatives — one group is the job's, the others wait aside). Its lines say it (`OrderItem.group`).
 */
export interface LineGroup {
  id: string;
  /** As typed («Оригинал», «Копия»); empty — the first «Основные работы» («Main works»), then «Группа 2» or «Дополнение» (v1.93). */
  name: string;
  createdAt: string;
  /**
   * v1.63 (the owner 09/12: «по этой же кнопке создавал рекомендации… все позиции без цен, пока я сам не добавлю… в смете и в
   * инвойсе второй страницей и на сайте клиента под сметами»): the job's recommendations — what the garage advises, out of every
   * total (its lines always drafts aside), never chosen, no labour of its own; printed on a page of their own.
   */
  advice?: true;
  /**
   * v1.108 (the owner's note №122: «добавить вкладку черновик; черновик не должен никак отправляться клиенту и т. д.»): the manager's
   * own draft — its lines are aside as the recommendations' are, and the customer never sees them: no quote, invoice, report, page.
   * v1.118 (№137): the shops are asked prices from it; an order takes its parts into the job with the first yes. «В заказ» makes them
   * the job's (services/lineGroups.ts `draftToJob`).
   */
  draft?: true;
}

/** One option of a job's quote (v0.90, #72): its name and which of the job's lines it has. */
export interface QuoteOption {
  id: string;
  /** As typed («Оригинал», «Копия»); empty — «Вариант 1», «Option 1». */
  name: string;
  itemIds: string[];
  createdAt: string;
  /** When it last went to the customer. */
  sentAt?: string;
  /** The customer chose it: the job's lines became its lines (the others — not confirmed). */
  chosenAt?: string;
}

export interface Order {
  /**
   * Locked against changes (v1.93, the owner: «блокировка 🔒: при включении защищать закупочные и продажные цены, количество,
   * названия, налоги и скидки, добавление и удаление позиций, другие редактируемые данные заказа; просмотр, копирование и отправка
   * документов остаются; редактирование — только после осознанной разблокировки»): on every device; `services/orderLock.ts`.
   */
  locked?: { at: string };
  id: string;
  number: number;
  /**
   * A job made here that is an Eaglecart job (v0.42.3): its number is Eaglecart's (below 350, where the garage's own
   * start); the garage's server keeps it so (server/src/numbers.mjs).
   */
  eaglecartNo?: number;
  customerId: string;
  vehicleId: string;
  stage: Stage;
  outcome: Outcome;
  complaint: string;
  /** The first of `mechanicIds` (a job before v0.17.2 has only this one) — read through `mechanicsOf`. */
  mechanicId?: string;
  /** The mechanics on the job, in the order they were put on it (domain/crew.ts). */
  mechanicIds?: string[];
  docLanguage: Lang;
  bookedFor?: string;
  arrivedAt?: string;
  /**
   * Typed in after the fact (v0.53): the job is on the day it was — `arrivedAt` and `createdAt` on that day; its
   * invoice is offered on it, its steps are stamped with its own moments (`domain/jobDay.ts`).
   */
  backdated?: boolean;
  readyAt?: string;
  deliveredAt?: string;
  closedAt?: string;
  promisedReadyAt?: string;
  warrantyOfOrderId?: string;
  cancelReason?: string;
  qcChecks?: Record<string, boolean>;
  qcDoneAt?: string;
  testDriveStartKm?: number;
  testDriveEndKm?: number;
  storageWaived?: boolean;
  /** Carried over from Eaglecart. */
  imported?: ImportedFrom;
  /** Scanner reports read into the job (oldest first): the fault codes and the car's data at that moment. */
  obdScans?: ObdScan[];
  /** Taken off the board by hand (a swipe): the job itself — stage, documents, money — stays as it is. */
  archivedAt?: string;
  /**
   * Closed without payment and without a debt (warranty, goodwill, the money will not come): what was
   * due then is let go — the job owes nothing. Reopening the job takes it back.
   */
  waived?: {
    at: string;
    fils: number;
    /**
     * 'owner' — the customer settled with the garage's owner directly (the manager does not know how):
     * the job is closed and owes nothing, and nothing goes into the manager's cash or money book. The
     * revenue stays the garage's (the profit is not cut). Without it — the money will not come at all.
     */
    via?: 'owner';
  };
  /** "How is the car?" asked a few days after the car left (or the reminder dismissed): it leaves the Today list. */
  followedUpAt?: string;
  /** Audit 27/11: the lines declined on this visit offered to the customer again (or not needed) — out of «Сегодня». */
  declinedOfferedAt?: string;
  /** Audit 27/11: the customer reminded of this booking the day before (or not needed). */
  bookingRemindedAt?: string;
  /** v1.124: the time that was said — moved to another one, the customer is reminded of that; moved back, not again. */
  bookingRemindedFor?: string;
  /** Audit 27/11: the customer's WhatsApp message last proposed as their answer to the quote (taken or ×) — not again. */
  answerSeen?: string;
  /** Audit 27/11: the customer's WhatsApp picture last proposed as a payment (recorded or ×) — not proposed again. */
  payShotSeen?: string;
  /**
   * Who brought the car this time (v0.43) — a company's driver mostly: as he was then (his name and phone may change
   * in the list of drivers later; the job keeps them). Not the customer: the job, its invoices and debts stay theirs.
   */
  driver?: JobDriver;
  /**
   * Where the manager put it on the board (v0.70, the user: «выбрать несколько заказов и присваивать им статусы — в
   * ожидании, в работе… вкладка заявки»): in work, waiting, a request (no car here — only asked about). None — by its
   * step (domain/boardStatus.ts).
   */
  boardTab?: 'work' | 'wait' | 'request' | /** v1.139: the car is here, though its original was handed over (a copy only). */ 'here';
  /**
   * «Стоит» with its reason (v1.52, the status audit 05/12: «факты + причина руками»): said by hand; holds while the job's
   * facts give the status they gave then (`on`) — once they move on, it is over by itself (domain/jobStatus.ts). Since v1.52
   * `boardTab` means only 'request' (no car here); 'work' and 'wait' are read as nothing.
   */
  hold?: import('./jobStatus').Hold;
  /**
   * No notifications about this job (v0.74, «…» → «Не напоминать»): a car that stands for weeks waiting for a part is not
   * said again every hour. «Сегодня» still lists it; a reminder set on it by hand still comes.
   */
  notifyOff?: boolean;
  /**
   * Its lines deleted (drafts — nothing was told of them), the newest first, the last 30 (v0.68, the user: «корзина в
   * каждой карточке заказа — вернуть удалённые позиции или посмотреть их»): as they were, to bring back (domain/bin.ts). `own` — the
   * app's own labour charge it took off itself when its parts went (v1.154.1): what made it the app's, back with the parts (`labourBack`).
   * `with` — the lines it went because of (the app's labour charge, a service the parts brought): it comes back with them, not with others.
   */
  removedLines?: { item: OrderItem; at: string; own?: Pick<OrderItem, 'autoLabour' | 'labourGuess'>; with?: string[] }[];
  /**
   * Its labour charge taken off by hand (v0.90, #70): the app does not add one again to this job by itself.
   */
  labourOff?: true;
  /**
   * The services the app adds by itself taken off this job by hand (v1.76, domain/followUps.ts): not again on it — the alignment,
   * the discs' skimming, the AC's gas.
   */
  followOff?: ('align' | 'skim' | 'acGas' | 'machine')[];
  /**
   * v1.106 (the owner's note №107: «добавить очередь на каждый заказ, например первым закончит эту машину, вторым эту, после ту и
   * тд»): its place in the garage's queue of cars to finish — 1 first; none — not in it. On every device; only services/workQueue.ts
   * writes it, the rank shown is among the jobs still to finish (domain/workQueue.ts).
   */
  queue?: number;
  /**
   * v1.106 (the owner's note №105: «чтобы ИИ находил дубли и ошибки в позициях… не логичность»): the checks of its lines the manager
   * said are right as they are («Всё верно») — their keys (domain/lineCheck.ts); not said again while the lines are the same.
   */
  lineCheckOk?: string[];
  /**
   * The quote's options kept on the job (v0.90, the owner's note #72: «подготовить разные версии сметы и отправлять клиенту
   * и сохранять эти версии… с этой деталью и без неё… копии деталей и оригиналы»): which of its lines each one has — the
   * lines themselves stay on the job as they are (domain/quoteOptions.ts).
   */
  quoteOptions?: QuoteOption[];
  /**
   * The job's groups of lines in their tabs' order (v1.45, #40; the first one too, once there are two) — domain/lineGroups.ts.
   * None or one — the job is its lines, as always.
   */
  lineGroups?: LineGroup[];
  /** The group that is the job's (v1.45): its lines count — quote, «Готово», invoice, money; the others wait aside. None — the first. */
  groupOn?: string;
  /**
   * What the groups are (v1.56, the owner 07/12: «не варианты, а разделённые работы одного заказа… как дополнения»): `'parts'` — every
   * group counts, one invoice and one quote with a section each; `'choice'` — alternatives, one counts (v1.45). None with groups —
   * groups made before v1.56: alternatives (domain/lineGroups.ts `groupsChoice`).
   */
  groupsAre?: 'parts' | 'choice';
  /**
   * Every group to the customer in one message and one PDF (v1.45.1, the owner: «Да, добавь»): when, which groups in their
   * numbers then (the customer answers «2» — `ids[1]`), and when he chose (a group chosen since — by his answer or by hand).
   */
  groupsSent?: { at: string; ids: string[]; answered?: string };
  /** Made by itself of a customer's request in WhatsApp (v0.90, #69): the chat and its last message then — not twice. */
  fromChat?: { chat: string; msg: string };
  /**
   * A copy of another job (v1.17, the owner: «дублирование заказа… разделить на два инвойса»): the same visit — the groups and
   * the wash are not told of it again (services/waAuto.ts `liveJob`); its number is shown on the copy.
   */
  copyOf?: { id: string; number: number; /** v1.18.5 (В4): the original's lines copied — the original says they are in the copy too. */ itemIds?: string[] };
  /** The car's mileage on this visit, km (v0.44): read off the odometer's photo when sure, or typed / looked at. */
  mileageKm?: number;
  /** What the odometer's photo was read as when not sure, best first ([] — nothing read): waits to be looked at. */
  mileageOffered?: number[];
  /**
   * The parts asked of suppliers through WhatsApp (v0.79, services/waAsk.ts): to whom, which lines (their order is the
   * list's numbers), and the answers read — their prices are the lines' offers (`PartOffer.msg`).
   */
  asks?: PartAsk[];
  /** v1.10: suppliers asked in turn — each next one only for what is still missing, when the one before had its time. */
  askTurns?: import('./askTurns').AskTurns[];
  /** What WhatsApp said of this job by itself or by a tap (v0.79): the report to the work group, the company's group, the wash. */
  waSent?: { kind: 'work' | 'client' | 'wash'; at: string; key: string; trigger?: string }[];
  /** The lines the work group was told of as agreed (v0.79): a later agreement says only the new ones («Добавлено»). */
  waSentItems?: string[];
  stageChangedAt: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * A driver of the garage's customers (v0.43) — a company's mostly: who brings its cars. Never a customer, never owes:
 * the jobs he brings are the company's. One record however many cars (and companies) he brings.
 */
export interface Driver {
  id: string;
  name: string;
  /** E.164, or '' when not known. */
  phone: string;
  createdAt: string;
  updatedAt?: string;
  /** Taken off the list: not offered any more; the jobs he brought keep him as they had him. */
  archivedAt?: string;
}

/**
 * Someone the garage owes because he paid for it (v0.61): a friend, the owner, a mechanic, another garage — whoever paid
 * a supplier (or a bill) for the garage, all of it or a part, and is to be paid back. Not a supplier: the supplier base
 * stays the shops. One record however many times he paid (`Expense.lenderId`).
 */
/**
 * What the garage knows of a WhatsApp chat (v0.91, the owner: «ИИ должен быстро обрабатывать новые чаты или уже
 * существующие, определять их, присваивать им статусы… на какие марки авто она часто отвечает… накапливать знание»): the
 * garage's requests in it and what came of them (`domain/chatStudy.ts`, read by the app's own rules — never the messages
 * themselves), the makes given by hand to a chat not of the base, the AI's word on who it is and its makes. One record a
 * chat, synced: every device ranks the suppliers alike. Written only by `services/chatStudy.ts`.
 */
export interface ChatFact {
  /** The chat's id (`…@c.us`, `…@lid`). */
  id: string;
  /** Its number, digits only ('' — not known): a supplier of the base is found by it. */
  phone: string;
  /** WhatsApp's name for it when last read: a supplier only in WhatsApp is listed by it. */
  name?: string;
  /** The garage's requests in it and their answers (the newest 400), kept as they come. */
  turns?: Turn[];
  /** Its messages were read up to this one's time (ms). */
  through?: number;
  /** v1.12: the work group — its talk put into the notes up to this message's time (ms). */
  notesThrough?: number;
  /** v1.64: its messages read for the day's things to do up to this one's time (ms). */
  todoThrough?: number;
  /** v1.49 (AI audit Н11): the customer's message «Сегодня» no longer says waits for an answer (not needed, or answered elsewhere). */
  replySeen?: string;
  studiedAt?: string;
  /** Read once as deep as WhatsApp Web has it (v0.91.1); after that — what is new. */
  deepAt?: string;
  /** WhatsApp's word on its older messages: 0 — more on the phone; 2 — more there, not given to this linked device; 1 — none. */
  end?: number | null;
  /** The phone last asked for its older messages, and its answer (v0.91.1). */
  phoneAt?: string;
  phoneAsk?: 'ok' | 'failed' | 'none' | 'unknown';
  /** Makes given by hand («Выбрать» → «Марка») — a chat that is no supplier of the base (one of the base keeps them on its card). */
  makes?: string[];
  /** The AI's word (v0.91: by its name and its words): who it is, and the makes a supplier deals with. */
  aiRole?: 'customer' | 'supplier' | 'other';
  aiMakes?: string[];
  aiAt?: string;
  /**
   * v0.91.2 (the owner: «ИИ очень плохо анализировал чаты»): the question the AI answered (`AI_ROLES_V`; an older answer
   * counts for nothing and is asked again); what the chat's words showed then (`signsKey`); what they show now — a car, parts
   * (`chatSigns`, never the words). `noRole` — «Не относится к гаражу» (v0.91.2; «Без статуса» before) given by hand: nothing to the garage, the AI never asked again.
   */
  aiV?: number;
  aiSigns?: string;
  signs?: ChatSigns;
  noRole?: true;
  /** v0.91.5: its export from the phone was read (the whole history): when, and the time of its first message (ms). */
  exportAt?: string;
  exportFrom?: number;
  /** v0.91.6: pinned on top by hand (a main supplier whatever its counts), or taken off the top by hand. */
  pin?: 'on' | 'off';
  /** v0.91.6: how its requests were read (`STUDY_V`); older — the chat is read once more, whole. */
  studyV?: number;
  updatedAt: string;
  _t?: number;
}

/**
 * A reminder the manager set for himself (v0.74, the user: «добавить также напоминалки»): its words, when — and, set from
 * a job, that job. It shows in «Сегодня» from its day and comes to the phone as a notification at its time, until it is
 * done; one that repeats moves on to its next time when done. Not a task of a job's facts: typed by hand.
 */
export interface Reminder {
  id: string;
  text: string;
  /** When (ISO). */
  at: string;
  orderId?: string;
  /** Comes again: every day, week or month at the same time. */
  repeat?: 'day' | 'week' | 'month';
  doneAt?: string;
  createdAt: string;
  updatedAt?: string;
}

/**
 * v1.64 — a thing to do of the day (the owner: «умный to do list дня из сообщений ватсапа, не важно это рабочий или личный —
 * любое сообщение, которое говорит делать что-то, независимо от языка»): the garage's AI found it in a WhatsApp message — asked of
 * the manager, promised by him, written in his chat with himself — or he typed it. Its words are the AI's short line in his
 * language, never the message itself (the chat stays in WhatsApp: `from` points to the message). Rules — domain/todos.ts,
 * written only through services/todos.ts.
 */
export interface Todo {
  id: string;
  /** What to do, one short line beginning with the verb («Отправить Ахмеду инвойс за Camry»). */
  text: string;
  /**
   * v1.169 (№11): the same words in the other language of the interface, for a device set to it; `of` — the words they say (`text` put
   * right by hand: not its any more). Shown by domain/todos.ts `todoSays`.
   */
  other?: Partial<Record<Lang, { text: string; of: string }>>;
  /** v1.169: the AI's line written anew by hand — the person's words, not put into another language. */
  typed?: true;
  /** Its day (YYYY-MM-DD, Dubai) when one is said; none — today's, until done. */
  day?: string;
  /** Its time (ISO) when one is said — the phone is told then. */
  at?: string;
  /**
   * Where it came from: the chat, its name then, the message (its id and time), who wrote it, the message the manager's own.
   * None — typed by hand.
   */
  from?: { chat: string; name: string; msg: string; t: number; who?: string; mine?: boolean; group?: boolean };
  /** asked of him · he promised · his note to himself · typed by hand. */
  kind: 'ask' | 'promise' | 'self' | 'hand';
  /** The AI's word on it (0..1). */
  sure?: number;
  /**
   * v1.74: how much it matters — «high» (money, the boss or a customer waits, a deadline, «срочно»), «low» (can wait); none —
   * ordinary. The AI's word, or the manager's own (`prioBy: 'hand'` — the AI never changes it then). What the list shows —
   * domain/todos.ts `prioOf` (said again by someone else — a step higher).
   */
  prio?: 'high' | 'low';
  prioBy?: 'hand';
  /**
   * v1.74: the same thing said again — in this chat or another («скинь счёт», «счёт скинул?», «брат, счёт!»): each other message
   * that said it (one thing on the list, not three); the last of them is the freshest word.
   */
  more?: TodoSaid[];
  /** v1.74: merged into this one (the same thing written twice before v1.74, or by two chats) — kept taken off, never shown. */
  twinOf?: string;
  doneAt?: string;
  /** Done by the AI (a later message said it was done — the manager can take it back) or by hand. */
  doneBy?: 'ai' | 'hand';
  /** Taken off (not needed — by hand, or a later message called it off): kept, so the AI never writes it again. */
  goneAt?: string;
  goneBy?: 'ai' | 'hand';
  /** v1.86: taken off as old with the rest («Убрать старые» of «Зам») — not the manager's word on it (the AI's trust, the quiet chats). */
  stale?: true;
  /** Seen on the list — a new one is marked until then. */
  seenAt?: string;
  createdAt: string;
  updatedAt?: string;
  _t?: number;
}

/**
 * A person's word on one operation of the money book (v1.96, domain/finance.ts): keyed by the operation (`${source}:${id}`
 * — `income:…`, `expense:…`, `movement:…`, `closing:…`); the record itself never changes for it. Its type set by hand, the
 * owner advances money out was paid from (confirmed links), an advance's details, the words that explain a cash difference.
 */
export interface MoneyTag {
  id: string;
  type?: import('./finance').TxnType;
  funds?: { adv: string; fils: number }[];
  advance?: { from?: string; to?: string; purpose?: string };
  why?: string;
  at: string;
}

/**
 * One change of a money record (v1.96, db/moneyLog.ts): written by the device where it was made, after the change was saved —
 * added, changed (only the fields that matter, before and after) or deleted (the record as it was).
 */
export interface MoneyLogRow {
  id: string;
  at: string;
  /** `${table}:${id}` */
  rec: string;
  table: string;
  recId: string;
  act: 'add' | 'edit' | 'delete';
  was?: Record<string, unknown>;
  now?: Record<string, unknown>;
}

/**
 * v1.82 — a piece of news (services/news.ts: the customer answered the quote, a supplier gave prices, a payment, a request) kept
 * until it is seen: «Зам» (domain/zam.ts) says what was missed while nobody looked. The app's own words — never a chat's: a
 * customer's quoted message goes into the notification only. Let go after a few days (`tidyNews`).
 */
export interface NewsRow {
  /** What it is about, once (`answer:<msg>`, `prices:<msg>`…; v1.168 `owner:<payment>` — paid to him, taken back) — two devices that saw it write the same record. */
  id: string;
  kind: 'answer' | 'prices' | 'payment' | 'request' | 'stock' | 'scan' | 'quote' | 'booking' | 'server' | 'ownerPaid' | 'ownerOff';
  title: string;
  body?: string;
  orderId?: string;
  at: string;
  /** Looked at: its job opened, or «Понятно». */
  seenAt?: string;
  _t?: number;
}

/** v1.74: a message that said a thing on the list again: its chat, its id and time, who wrote it (the manager — `mine`). */
export interface TodoSaid {
  chat: string;
  msg: string;
  t: number;
  who?: string;
  mine?: boolean;
}

export interface Lender {
  id: string;
  name: string;
  /** E.164, or '' when not known. */
  phone: string;
  createdAt: string;
  updatedAt?: string;
}

/** The driver on a job (v0.43): his record in the list (`id`), with his name and phone as they were then. */
export interface JobDriver {
  id: string;
  name: string;
  phone: string;
}

/**
 * What happened on a job, in the manager's own words: what the mechanic found, what was checked, what
 * the customer was promised — typed, a photo, or a voice message recorded in the app. Not printed anywhere.
 */
export interface JobNote {
  id: string;
  /** The job; '' — the workshop's own note (`GARAGE_NOTES`, «Ещё» → «Заметки», v0.22). */
  orderId: string;
  kind: 'text' | 'photo' | 'video' | 'voice';
  text?: string;
  /** The photo, the video or the recording (media of the note). */
  mediaId?: string;
  /** Length of a voice note. */
  seconds?: number;
  /** A voice note's bars (0–1, domain/waveform.ts), kept from v0.17.2; older ones are read from the recording. */
  peaks?: number[];
  /** The note this one answers (a swipe to the right on it, v0.19). */
  replyTo?: string;
  /**
   * v1.12: written by the garage's AI out of the work group's talk (services/workNotes.ts): the talk's time («10:02–10:15»),
   * the messages it covers (WhatsApp's ids). v1.14: `client` — out of a customer's chat (services/clientNotes.ts).
   */
  ai?: {
    from: 'work' | 'client';
    span: string;
    msgs?: string[];
    /** v1.49 (AI audit Н9): what the mechanics said the car needs that is not on the job yet — a proposal on it (MechanicRow). */
    found?: { name: string; kind: 'part' | 'work' }[];
    /** v1.49 (AI audit Н10): the job's agreed lines they said are done — a proposal to mark them. */
    done?: string[];
    /** What the manager did with the proposals: taken, or not needed. */
    handled?: 'took' | 'dismissed';
  };
  /**
   * v1.28: a supplier's answer copied as written (services/waAsk.ts, domain/supplierNote.ts; the owner: «скопировать весь текст
   * из чата поставщика и вставить в заметках заказа с отметкой названия поставщика»): whose, which message; `how` — a voice
   * message or a picture whose words the garage's AI wrote down. The note's time is the message's.
   */
  said?: { by: 'supplier'; who: string; supplierId?: string; msg: string; how?: 'voice' | 'photo' | 'file' };
  /** v1.46: a round video («кружочек», as in Telegram) — recorded with one button, shown in a circle here and on the customer's page. */
  round?: true;
  /**
   * v1.62: the talk recorded by itself while «Добавить позицию» was open (ui/linesRecording.ts; the owner: «для спора, когда механик
   * говорит, что я этого говорил во время диагностики») — a voice note for the garage only, nothing reads it.
   */
  heard?: true;
  /**
   * v1.78 (the owner's note #55: «на таких записей добавить автотранскрибцию с помощью ИИ, также если в записе нет ни одного слова или
   * не понятно, запись можно сразу удалить»): that talk written down by the garage's AI (services/heardNotes.ts) — word for word, its
   * point for the job (`brief`), all of it in the manager's language when it was said in another (`translated`); `long` — longer
   * than the AI takes at once (not written down). A recording with no words in it is not kept (the note is taken off, «Отменить»).
   */
  // (v1.169, №12: `other` — its point in the other language, `of` — the words it says)
  heardText?: { text?: string; brief?: string; translated?: string; from?: string; long?: true; at: string; other?: { lang: Lang; text: string; of: string } };
  /**
   * v1.59: a round video's title — the work it shows (the owner: «слева видео кружочки, а справа заголовок работы… быстро снимал,
   * а заголовки потом добавлял»): set later in the notes (domain/circleTitle.ts). A line of the job picked — `titleLine` its id
   * (the notes and the customer's page name it as the line is named now; `title` — its name when it was picked); else words typed.
   */
  title?: string;
  titleLine?: string;
  /**
   * v1.46.2: the owner's rating of the visit, said on the page of their car (server/src/client.mjs writes this note): stars 1–5,
   * their words. One a job (its id `rate:<job>`): rated again — the same note.
   */
  rating?: { stars: number; text?: string };
  createdAt: string;
}

/**
 * The customer's page of their car (v1.46, the owner: «специальная ссылка для клиента для удобного просмотра информации про его
 * автомобиль и про работы»): one link a car — its id is the link's secret (22 random letters: whoever has it reads the page).
 * The page itself is made by the app (domain/clientPage.ts) and left on the garage's server (`/api/client/page`); this record
 * is only which car, what the manager hid from it and whether it is on.
 */
export interface ClientLink {
  id: string;
  vehicleId: string;
  customerId: string;
  /** Cards with no name it was made for, before this person was written down (v1.143.5): their visits are this person's. */
  also?: string[];
  /** The page's language (none — the customer's documents' language). */
  lang?: Lang;
  /** Photos and videos the manager took off the page (media ids). */
  hidden?: string[];
  /** Turned off: the page says only that, and how to reach the garage. */
  offAt?: string;
  /** …by the car's going to another owner, not by hand (v1.143.5): the car theirs again (a wrong customer put right) — on again. */
  offBy?: 'owner';
  createdAt: string;
  /** Last sent to the customer (the message with the link went). */
  sentAt?: string;
}

export interface OrderEvent {
  id: string;
  orderId: string;
  at: string;
  type: string;
  payload?: Record<string, unknown>;
}

export type FuelLevel = 0 | 25 | 50 | 75 | 100;
export type CheckState = 'ok' | 'fail' | 'unchecked';

/**
 * Terms of an intake act. Since the fast check-in only the test-drive permission (and the ready date,
 * kept on the order) is asked; the other fields remain for acts signed before.
 */
export interface IntakeConditions {
  testDriveAllowed: boolean;
  noCallLimitFils?: number;
  oldParts?: 'return' | 'dispose';
  freeStorageDays?: number;
  storageFeePerDayFils?: number;
  diagnosticsFeeFils?: number;
  promisedReadyAt?: string;
}

export interface Inspection {
  id: string;
  orderId: string;
  kind: 'intake' | 'handover';
  step: number;
  mileageKm?: number;
  fuelLevel?: FuelLevel;
  warningLights: string[];
  obdCodes: string[];
  obdSkipReason?: string;
  obdNoCodes?: boolean;
  functionChecks: Record<string, CheckState>;
  keysCount?: number;
  spareWheel?: boolean;
  jack?: boolean;
  mulkiyaInCar?: boolean;
  belongings?: string;
  complaint?: string;
  accidentRepair?: boolean;
  policeReportNo?: string;
  noDamage?: boolean;
  skippedPhotos: Record<string, string>;
  conditions?: IntakeConditions;
  testDriveKm?: number;
  language: Lang;
  signerName?: string;
  signatureMediaId?: string;
  signedAt?: string;
  /** Intake saved by the manager (with or without the customer's signature); the job moves on. */
  completedAt?: string;
  locked: boolean;
  pdfMediaId?: string;
  pdfSha256?: string;
  createdAt: string;
}

export type DamageView = 'top' | 'left' | 'right' | 'front' | 'rear';
export type DamageType = 'scratch' | 'dent' | 'chip' | 'crack' | 'rust' | 'other';

export interface DamageMark {
  id: string;
  inspectionId: string;
  view: DamageView;
  x: number;
  y: number;
  type: DamageType;
  note?: string;
  mediaId?: string;
  /**
   * The part of the car it is on (v1.31, domain/carBody.ts: 'bonnet', 'doorFront.l'…) — as the job card's 3D car
   * recognised it under the finger, or as chosen by hand. A point kept before has none: its place on its side's drawing
   * says it.
   */
  part?: string;
  /** More photos of it (v1.31: the first is `mediaId`). */
  more?: string[];
  /** When it was put (v1.31): the points are numbered in this order (a point kept before — first, as it was). */
  at?: string;
}

export interface Addendum {
  id: string;
  inspectionId: string;
  text: string;
  createdAt: string;
}

export type MediaOwner =
  | 'inspection'
  | 'order'
  | 'item'
  | 'expense'
  | 'incident'
  | 'claim'
  | 'vehicle'
  | 'debt'
  | 'invoice'
  | 'version'
  | 'payment'
  | 'return'
  /** A cash movement of the money book (parts bought for cash, cash handed over…): its proofs. */
  | 'movement'
  /** Money in outside a job's invoice (a sale, a small job): its photos (a slip, a transfer screenshot). */
  | 'income'
  /** Money paid towards an expense taken on credit: its photos (a slip, a transfer screenshot). */
  | 'credit'
  /** A supplier's business card (both sides). */
  | 'supplier'
  /** A job note's photo or voice message. */
  | 'note'
  /** A supplier's paper invoice read by the multi-scanner (v1.05). */
  | 'paper'
  /** Money given to an employee (v1.25): his signature that he got it. */
  | 'salary'
  /** A part on the garage's own stock (v1.47.1): its photos — the part, its box, its label. */
  | 'stock'
  /** A car battery's warranty card (v1.75): its photos (`slot` 'warrantyCard', a paper). */
  | 'warranty'
  /** A customer's document kept by the garage (v1.101): its photos (a paper) and its PDFs. */
  | 'clientDoc'
  /** A photo's own files (v1.67.1): a photographed paper's scan, kept as a PDF. */
  | 'media'
  /** v1.133–v1.165: a photo in a part's story — the feature is gone (v1.166), the photos taken for it are only kept. */
  | 'partCheck';

export interface Media {
  id: string;
  ownerType: MediaOwner;
  ownerId: string;
  slot: string;
  kind: 'photo' | 'video' | 'pdf' | 'signature' | 'audio';
  mime: string;
  size: number;
  sha256: string;
  name?: string;
  locked: boolean;
  createdAt: string;
  /**
   * When the photo was taken (v0.88, the owner: «зафиксируйте дату фотографии — фактическую дату, когда я фотографирую
   * автомобиль»): by the photo's own Exif (domain/exifDate.ts) — a photo picked from the phone keeps its day. None —
   * `createdAt` (taken here and kept at once, or a picture that does not say).
   */
  takenAt?: string;
  /**
   * A video with its first frame kept as its preview (v1.46.1, `MediaBlob.thumb` — the round videos and those picked from the
   * phone): shown at once as a picture, the video itself only when it plays (the customer's page and the notes).
   */
  poster?: true;
  /**
   * A photographed paper's scan kept as a PDF (v1.67.1, the owner: «чтобы они хранились как PDF в хорошем качестве»): this record is
   * the PDF (kind 'pdf', slot 'scan', the photo's owner); `of` — the photo; how it was made — the sheet's corners (shares of the
   * photo's sides: top-left, top-right, bottom-right, bottom-left), the page's width ÷ height, the print's slant (degrees);
   * `hand` — the corners set by a person (never found again); `v` — the scan's version (an older found one is made again).
   */
  scan?: PaperScanMeta;
  /**
   * The car's main photo (slot 'cover') — the job it was taken at (v1.107): each visit keeps its own, a new one does not change the
   * jobs before. None — kept before v1.107 (its visit is told by its moment, services/cover.ts).
   */
  visit?: string;
}

export interface PaperScanMeta {
  of: string;
  quad: [number, number][];
  ratio: number;
  turn?: number;
  hand?: true;
  v: number;
}

export interface MediaBlob {
  id: string;
  /**
   * The file itself. Gone from the phone once the garage's server has it (v0.40: `up` = 1, the small previews stay):
   * read through `services/media.ts`, which brings it from the server.
   */
  blob?: Blob;
  thumb?: Blob;
  /** Sent to the server (1) or waiting (0); none — from before syncing (v0.40). */
  up?: number;
  /** Its preview and card are on the server (v0.41.3): the photo shows on the other devices while the original goes. */
  ready?: number;
  /**
   * The photo at a board card's size (1080 px, v0.37), made the first time a card shows it and kept: not made again at
   * every start. A photo's file never changes (a turned photo is a new one), so this copy never goes stale.
   */
  card?: Blob;
}

export type ItemKind = 'labor' | 'part' | 'fee' | 'discount';
export type Block = 'A' | 'B' | 'C';
export type Urgency = 'red' | 'yellow' | 'green';
export type ApprovalState = 'draft' | 'pending' | 'approved' | 'declined' | 'cancelled';
export type ProcurementStatus =
  | 'needed'
  | 'ordered'
  | 'in_transit'
  | 'received'
  | 'installed'
  | 'returned'
  | 'cancelled';

export interface OrderItem {
  id: string;
  orderId: string;
  kind: ItemKind;
  block: Block;
  titleRu?: string;
  titleEn?: string;
  qty: number;
  unit: 'pcs' | 'h' | 'l' | 'set';
  unitPriceFils: number; // net, per unit
  /**
   * The VAT-inclusive unit price when the price was typed with VAT ("VAT in the price"): the line's
   * gross is exactly qty × this and its VAT is taken out of it; `unitPriceFils` holds the net equivalent.
   */
  unitGrossFils?: number;
  /** A discount line given as a percentage (basis points, 1000 = 10 %): it follows the lines while a draft. */
  discountPctBp?: number;
  /**
   * The lines the discount was told of or invoiced with (v1.154.1): it is of them alone. None — nobody was told yet: of all the job's lines
   * (or it was told before v1.154.1). domain/discount.ts.
   */
  discountOf?: string[];
  /**
   * This line's own discount (v0.82, the user: «скидки не общую, а в отдельности на каждую позицию»): a percentage of its
   * total, or an amount off its total with VAT. Counted by `itemAmounts` (everything follows: totals, quotes, invoices,
   * profit); the documents print it in the line's Discount column. Set on a draft only (`LOCKED_FIELDS`).
   */
  lineOff?: { pctBp: number } | { grossFils: number };
  priceMinFils?: number; // block B: net line total
  priceMaxFils?: number; // block B: net line total
  vatRateBp: number;
  urgency?: Urgency;
  ifNotDoneRu?: string;
  ifNotDoneEn?: string;
  approvalState: ApprovalState;
  bChoice?: 'call_me' | 'do_if_needed';
  bNeeded?: boolean;
  introducedInVersionId?: string;
  lastVersionId?: string;
  done: boolean;
  doneAt?: string;
  templateId?: string;
  mediaIds?: string[];
  /**
   * A labour charge's name typed by hand (v0.80): kept as typed — not named by the job's parts any more
   * (domain/labourName.ts). Back to plain labour words — named by the parts again.
   */
  ownName?: boolean;
  // parts
  partNumber?: string;
  /** The garage's AI looked at the part's name as typed (v0.48): what it was, so it is not asked again; «Отменить» puts it back. */
  aiName?: { from: string; to?: string; at: string };
  /** The garage's AI looked at the line's description as typed (v1.33): what it was, so it is not asked again; «Отменить» puts it back. */
  aiDetail?: { from: string; to?: string; at: string };
  /**
   * What the labour charge is for, said by the AI for these parts (v0.86, the owner: «использовать ИИ для описания труда
   * исходя из деталей и позиций»): `parts` — the job's parts it was said for (domain/labourName.ts `partsKey`), `text` —
   * the words after «LABOR CHARGE:». The parts changed — the line is named by the parts again until it is said anew.
   * `v` — the question's version the server said it with (v1.87, note #66: the work in a few words, not the parts listed —
   * `LABOUR_AI_V`): an older one, a draft is asked again with its next line saved.
   */
  labourAi?: { parts: string; text: string; v?: number };
  /**
   * The labour charge the app added by itself (v0.90, the owner's note #70: «всегда внизу должна быть оплата труда… чтоб я
   * сам каждый раз не добавлял… если я принудительно это сам не убираю»): the first part of a job brings it.
   */
  autoLabour?: true;
  /**
   * Its kind was the app's guess, not sure (v0.91.7, one «Добавить» for every kind — domain/quickAdd.ts `guessKind`): the
   * AI looks at it with its name (services/ai.ts `aiFixPartName`) and puts the kind right; then it goes.
   */
  autoKind?: true;
  /**
   * Its price as the garage's history said it (v0.90, #70 — domain/labourPrice.ts): `fils` the net, `gross` when typed with
   * VAT, `jobs` how many earlier jobs said it, `basis` — the same work before, or the parts' labour one by one. While the
   * line's price is this one, it follows the parts; a price typed by hand stays.
   */
  // v1.66: `list` — by the labour price list (domain/labourRates.ts): `cls` the kind of car, `works` what it is made of, `other`
  // the history's labour for the parts the list does not know, `bulk` what a big job's share took off.
  labourGuess?: {
    fils: number;
    gross?: number;
    jobs: number;
    basis: 'same' | 'parts' | 'list';
    // v1.85: `premium` (it was `big`'s); `taken` — already taken apart for another work of the job, `apart` — another place of the car;
    // `ai` — `other` is the garage's AI's word.
    cls?: 'car' | 'suv' | 'big' | 'premium';
    works?: { id: string; n: number; fils: number; shared?: boolean; taken?: boolean; apart?: boolean }[];
    other?: number;
    bulk?: number;
    ai?: true;
  };
  /**
   * v1.85: what the garage's AI said it costs to fit the parts the labour price list does not know (net fils a name, in capitals; −1 —
   * refused by hand: not asked again) — kept on the labour charge, its price counts it (services/labourLine.ts).
   */
  labourSaid?: Record<string, number>;
  /**
   * v1.130 (note №152): how long the work takes as the garage's AI says it, on the labour charge — a range in minutes, for this work and
   * car (`key`, domain/labourTime.ts); 0–0 — it could not say. Only shown on the job: in no document, message or price.
   */
  labourTime?: { key: string; lo: number; hi: number };
  /** The cost was put by the AI from a supplier's WhatsApp answer (v0.86): shown with the AI's mark. */
  costAi?: true;
  /**
   * The cost (and the customer's price, by the markup) as a supplier's answer put them (v1.04, «ALL PRICES NOT SAME» —
   * the supplier's corrected prices stayed behind the first ones): while the line still has them, a newer answer moves them.
   */
  costBy?: { offer: string; fils: number; price?: number; /** v1.137: of which kind his price was. */ kind?: PartOffer['kind']; /** v1.18.4 (Б6): whose answer and when — said on the line. */ who?: string; at?: string };
  /**
   * v1.06: its cost taken from the garage's history (a part bought before for this car — a paper invoice, or a supplier's word on
   * another job): the record (`PricePoint`), its cost, and the customer's price it put by the markup. Typed by hand — gone.
   */
  costFrom?: { point: string; fils: number; price?: number; at?: string; supplierId?: string };
  /**
   * v1.73: a service's price put by itself from the garage's history (domain/servicePrice.ts): the net it put, which car's it is —
   * this car, the customer's same model (`fleet`), the same model, the customer's same kind of car, the same kind — that car's
   * model («Camry»), the day and job. Said on the line while its price is this one; typed by hand — gone.
   */
  /** v1.139: when the line got its customer's price, had it none at first (none — with the line). */
  pricedAt?: string;
  histPrice?: { fils: number; from: 'car' | 'fleet' | 'model' | 'customer' | 'kind'; at: string; car?: string; orderId?: string };
  /**
   * v1.76: a service the app added by itself for the job's parts (domain/followUps.ts — the owner: «приложение из позиции сразу
   * определяло балансировку и сразу добавляло»): which (`id`), the lines that brought it (`for`), the count and the net it put; `ai` —
   * the garage's AI said a line needs it. While its count and price are these, it follows the parts (more pads — more discs; the
   * parts gone — it goes); touched by hand — the person's.
   */
  follow?: { id: 'align' | 'skim' | 'acGas' | 'machine'; for: string[]; qty: number; fils: number; ai?: true };
  /**
   * v1.76: what the garage's AI said this line needs after it (`needs`), for its name as it was asked (`name`): read with the words'
   * own rules (domain/followUps.ts `lineNeeds`); the name changed — asked again.
   */
  followAi?: { name: string; needs: ('align' | 'skimFront' | 'skimRear' | 'acGas')[] };
  /**
   * v1.80 (the owner's notes #57, #58): put by the garage's AI off a photo of a group (services/groupPhotos.ts) — `oil`: the work
   * group's photo of the new oil at the car (the line, its description — the oil's litres and grade); `wash`: the wash's photo of the
   * washed car and its price (the price and the cost it put, `fils`). Which chat and message; the description it wrote. While the
   * line's description and price are these, a newer photo of the same may put them right; changed by hand — the person's.
   */
  /** v1.80: `fils` — the price it set (a wash: the customer's, with the markup); `cost` — a wash's own price, the line's purchase. */
  fromPhoto?: { kind: 'oil' | 'wash'; chat: string; msg: string; at: string; detail?: string; fils?: number; cost?: number };
  /**
   * v1.18: put on the job by the import of a contractor's invoices (domain/contractorImport.ts): which paper (`key` — the
   * contractor and its number: the same paper is not put on twice), its number and day as printed.
   */
  fromInvoice?: { key: string; no: string; date: string; vendor: string };
  /**
   * Left by the AI's search for the part's number (v0.48–v0.84: the numbers it found, their catalogues' word) — gone
   * v0.85 by the owner's decision. Records may still hold it; nothing reads or writes it now (kept as data, no migration).
   */
  aiFind?: unknown;
  /**
   * The part's diagram pictures (media, slot `diagram`) — the garage's, never sent with a quote: added by hand
   * (`addDiagram`), or taken off the catalogue pages by the AI's search before v0.85 (those stay with their lines).
   */
  diagramIds?: string[];
  /**
   * The part ringed on its diagram by the manager (v0.59, domain/diagramSheet.ts): the ring drawn on the sheet of
   * diagrams sent to a supplier — no AI; a diagram added by hand (a catalogue's screenshot) gets one the same way.
   */
  diagramMark?: { id: string; x: number; y: number; r: number };
  /**
   * The part outlined on its diagram by the manager (v0.59.1, domain/diagramSheet.ts): ovals — as many as the part has
   * pieces to show (an engine mount complete — three); `diagramMark` above — v0.59's one ring, read when these are none.
   */
  diagramMarks?: { id: string; x: number; y: number; rx: number; ry: number }[];
  /**
   * Left by the fitment of the AI's numbers (v0.65–v0.84: the part's marking on the car, a risk ordered knowingly, a
   * number found by the VIN) — gone v0.85 with the search. Kept as data; nothing reads or writes it now.
   */
  fitment?: unknown;
  /** Photos of the part itself off the catalogue pages (v0.48.2–v0.84, the AI's search; media, slot `sample`) — not sent with a quote either. */
  sampleIds?: string[];
  brand?: string;
  /**
   * v1.19.4: a few words under the line's name on the quote and the invoice, in English as they are — what the part is (genuine,
   * a copy, used) and its warranty, or anything typed (domain/lineDetail.ts). Not the name: the name stays the part's.
   */
  detail?: string;
  /**
   * v1.106 (the owner's note №106: «автовставка описания в каждой позиции по ИИ»): the description the app put by itself — what the
   * part is (genuine, aftermarket, used), its brand, the brand's country, its warranty — off the supplier's offer on the line (`offer`;
   * the supplier's words read by the garage's AI — `by: 'ai'`) or the kind words of its name (`from: 'name'`). While `detail` is this
   * text, it follows the line's offer; typed or picked by hand — the person's (domain/autoDetail.ts, services/autoDetail.ts).
   */
  autoDetail?: { text: string; from: 'offer' | 'name'; by?: 'ai'; offer?: string; at: string };
  customerSupplied?: boolean;
  /**
   * v1.100.3 (20/12, the owner: «чтобы мог ставить в оплату труда 0 цену, очень срочно»): its price is 0 because it was typed so — a
   * price, not «no price»: the labour price list and the history do not price it again, it is not «+ Цена» (domain/flow.ts `freeLine`).
   */
  zeroByHand?: true;
  supplierId?: string;
  costPriceFils?: number;
  purchaseVatFils?: number;
  procurementStatus?: ProcurementStatus;
  orderedAt?: string;
  expectedAt?: string;
  receivedAt?: string;
  receiptMediaId?: string;
  warrantyMonths?: number;
  /** Offers found for this part (original, aftermarket, used — who, how much, how soon); the chosen one is on the line. */
  offers?: PartOffer[];
  /** Ordered several, some came: how many are here (the line waits until all are). */
  receivedQty?: number;
  /** The seller takes the part back until this day (YYYY-MM-DD) — a reminder before it passes. */
  returnBy?: string;
  /** The seller said: no returns. */
  noReturn?: boolean;
  /**
   * v1.113: what the shop answered to the order — the days of return (`returnBy`/`noReturn`), when it comes (`expectedAt`): the message it
   * was said in, when, whose; `hand` — the manager set the terms himself since, his word stays (services/shopAnswers.ts).
   */
  shopSaid?: {
    /** Whose words (the supplier's id): ordered from another shop — these go. */
    by?: string;
    back?: { at: string; msg?: string; who?: string; hand?: true };
    when?: { at: string; msg?: string; who?: string };
    /** «The price is the same» — to a price that is on the line itself, not among his offers. */
    price?: { at: string; fils: number };
  };
  /**
   * v1.137: the shop named another price after the customer had the line's — its cost stays (`was`), the new price is said on the line
   * while that cost stands (domain/shopNow.ts).
   */
  shopNow?: { fils: number; was: number; offer: string; supplierId: string; who?: string; at: string };
  /** Work done outside (paint shop, machining, alignment, a mobile electrician): who, when it comes back, paid or not. */
  outsource?: Outsource;
  /** Who does this line (one of the mechanics); otherwise the job's mechanic. */
  employeeId?: string;
  /** Where the line stands among the job's lines once they were moved by hand (0 — first); the invoice keeps it. */
  position?: number;
  /**
   * Its name asks for more than its quantity («LEFT & RIGHT» × 1) and the manager said the price is for all of them
   * (v0.70, domain/sides.ts): how many it was said for — the line is not asked about again.
   */
  qtyNoted?: number;
  /** The quantity put by itself from the name (v1.18.4, stress audit Б1): «×5 · по названию» on the line until it is typed by hand. */
  qtyByName?: number;
  /** A cancelled (v0.68) or refused (v0.70) line brought back from the bin as a new draft: the bin lists it no more. */
  restoredAt?: string;
  /**
   * Not confirmed yet (v0.88, the owner: «отмечать позиции как неподтверждённые, чтобы они не попадали в смету или
   * инвойс пока»): a draft kept on the job — out of the quote, the invoice and every total (domain/flow.ts `liveLines`)
   * until it is confirmed. A draft only (services/estimate.ts `setUnconfirmed`).
   * v1.45 — `'group'`: a draft of a group of the job that is not the chosen one (domain/lineGroups.ts): out of every total the
   * same way; the person's own «?» (`true`) kept apart from it.
   */
  unconfirmed?: true | 'group';
  /**
   * The job's group of lines it is in (v1.45, the owner's note #40: «вкладочки групп… позиции можно перемещать / копировать
   * между группами… вместо «Варианты»»); none — the first group (domain/lineGroups.ts).
   */
  group?: string;
  /**
   * v1.24: the part taken off the garage's own stock (`StockPart`, domain/stock.ts) — which one and how many pieces; not bought
   * for this job. A line refused, cancelled or deleted gives them back by itself (the stock's «left» is counted from these).
   */
  fromStock?: { id: string; qty: number; at: string };
  /**
   * v1.105: the part a scanner diagnostic's AI summary named, put on the job by a person («В заказ»): which session, the fault codes it
   * stands on, the part's key (the same part of the same session is never added twice). A draft as any other — not a confirmed
   * replacement, not a purchase, not invoiced; its name, quantity and price are the manager's to change.
   */
  fromDiag?: { id: string; codes: string[]; key: string; at: string };
  /**
   * v1.100.1 (the owner's note #98: «там, где предлагает из стока, добавить кнопку «Нет», чтобы оно исчезло… предложенный вариант не
   * подходит»): the stock parts the manager said are not this line's — «Нет» under «На складе»; never offered to it again (`stockFits`).
   */
  stockNo?: string[];
  /**
   * v1.79: what the line used off the garage's standing stock (oils, fluids, filters — `StockPart.role`): the engine oil and the
   * filter of «ENGINE OIL CHANGE + FILTER (10K)», the litres of «ATF»… Written only by services/shelf.ts: a choice by hand
   * (`by: 'hand'` — a product, or none: «не с полки»), and each use when the invoice goes out at «Готово» (`out` — then it is
   * off the shelf; a line refused or cancelled gives it back by itself). Planned uses are not kept: domain/shelf.ts says them.
   */
  shelf?: ShelfUse[];
  /**
   * v1.150: what the garage's own work takes that is not off the shelf (or is there without a price) — the oil to buy for it: litres when its
   * words do not say them, one litre's (or piece's) cost without VAT, as typed in its card. Only its card counts it («Останется»): the job's
   * profit takes the oil from its receipt or from the shelf (services/jobReceipts.ts), never from here as well.
   */
  ownCost?: { role: ShelfRole; qty?: number; costFils?: number }[];
  /** v1.79: the products of `shelf` (an index — a product's uses found by it). */
  shelfIds?: string[];
  createdAt: string;
}

/** v1.79: what a line of a job uses off the standing stock (domain/shelf.ts). */
export type ShelfRole = 'engineOil' | 'gearOil' | 'coolant' | 'brakeFluid' | 'oilFilter' | 'airFilter' | 'cabinFilter' | 'fuelFilter';

/** v1.79: one thing a line used (or will use) off the shelf: its product, how much (litres or pieces), who said it, when it went. */
export interface ShelfUse {
  role: ShelfRole;
  /** The product (`StockPart.id`); none — not off the shelf (the manager said so). */
  id?: string;
  /** Litres for oils and fluids, pieces for filters. */
  qty: number;
  by: 'app' | 'hand';
  /** Off the shelf since (the invoice's moment at «Готово»). */
  out?: string;
  /** v1.140: what one litre or piece cost when it went, without VAT (none — the product's cost of today). */
  costFils?: number;
}

/**
 * v1.79: a change of a standing stock product's amount that is not a job's use: counted at the stocktaking (`count` — the
 * difference to what the app said, `counted` — what was counted), came in (`in` — a supplier's invoice, a receipt, a photo of
 * the boxes, by hand; `key` — what it came off, so the same line twice is one arrival). Written only by services/shelf.ts.
 */
export interface StockMove {
  id: string;
  stockId: string;
  /** Litres or pieces, + or −. */
  qty: number;
  why: 'count' | 'in';
  /** At the stocktaking: what was counted (the move is the difference). */
  counted?: number;
  /** What it came off: «paper:<id>:<n>», «expense:<id>:<n>». */
  key?: string;
  /** The expense it was bought by (a receipt put on the shelf): the report does not take it for a job's parts. */
  expenseId?: string;
  /** Cost of one litre or piece then, without VAT. */
  costFils?: number;
  at: string;
  createdAt: string;
  _t?: number;
}

/** One offer for a part: what kind, from whom, at what cost (net, per unit), how soon. */
/**
 * A price a supplier said for a part, kept for good (v0.91.7, the owner: «автосбор цен и автоформирование прайс-листов исходя из
 * ответов поставщиков — ИИ должен мониторить ответы и записывать цены каждой детали с маркой и моделью авто и с VIN и так
 * наращивать знания»): each offer of a job's line (read off a WhatsApp answer by the rules or the AI, or typed on the line),
 * with the car it was for. Stays when the job or its line goes. Written only by services/priceBook.ts.
 */
export interface PricePoint {
  /** The offer's own id (one record each). */
  id: string;
  /** The part as asked (capitals; English when there is one). */
  part: string;
  partRu?: string;
  make?: string;
  model?: string;
  year?: number;
  vin?: string;
  supplierId?: string;
  /** Its cost (without VAT), one piece; none — said «not available». */
  costFils?: number;
  kind: 'oem' | 'aftermarket' | 'used';
  brand?: string;
  na?: true;
  /** The kind was not said. */
  unsure?: true;
  /** Read by the AI. */
  ai?: true;
  /** From a WhatsApp answer (its message), typed on the line, or (v1.05) a supplier's paper invoice. */
  via: 'wa' | 'hand' | 'paper';
  /** When it was said (a paper's — its day). */
  at: string;
  /** A job's line — none ('') for a paper's line. */
  orderId: string;
  itemId: string;
  /** v1.05.1: the line as the paper printed it («CAMRY HIBRID FAN MOTOR XFM»): its car's variant, its brand. */
  name?: string;
  /** v1.05: the paper invoice it is from (`SupplierPaper`), its number. */
  paper?: string;
  invoiceNo?: string;
  partNumber?: string;
  qty?: number;
  /** v1.05.2: the other models the paper's line fits («RIO/ACCENT/VELOSTR»: «Hyundai Accent», «Hyundai Veloster»). */
  fits?: string[];
  /** v1.06: a service's line on the paper (an alignment, a disc skimmed, a part fitted): what work cost — no part's price. */
  service?: true;
  updatedAt: string;
  _t?: number;
}

/** A line of a supplier's paper invoice as the garage names it (v1.05). */
export interface PaperItem {
  /** As printed (capitals). */
  name: string;
  /** The part alone in the usual English words (the AI's reading): what the price book and the rating go by. */
  part?: string;
  partNumber?: string;
  qty: number;
  /** One piece's price without VAT (fils), when the paper gives it. */
  unitFils?: number;
  totalFils?: number;
  /** The car the line (or the paper) names. */
  make?: string;
  model?: string;
  kind: 'oem' | 'aftermarket' | 'used';
  /** The kind is not said on the paper. */
  unsure?: true;
  brand?: string;
  /** v1.05.2: every other model the line names («RIO/ACCENT/VELOSTR»), and what the AI said of it (its words are tidied again by newer rules). */
  fits?: { make: string; model: string }[];
  said?: { part?: string; car?: string; brand?: string; kind?: 'oem' | 'aftermarket' | 'used' };
  /** v1.06: work done, not a part (an alignment, «… SKIMMING», «… FITTING»): kept, not offered as a part's price. */
  service?: true;
}

/**
 * A part on the garage's own shelf (v1.24, the owner: «у нас в наличии есть несколько готовых автозапчастей и их нужно
 * продавать… если подходящий заказ будет и ему нужны такие же детали — чтобы не заказывать; система должна подсказывать»).
 * How many are left is not kept: `qty` came onto the shelf, the jobs' lines that took it (`OrderItem.fromStock`) say the rest
 * (domain/stock.ts `stockLeft`). Written only by services/stock.ts.
 */
export interface StockPart {
  id: string;
  /** The part as named (capitals), maybe with its car («CAMRY FRONT BUMPER» — the car is read off it when none is picked). */
  name: string;
  partNumber?: string;
  brand?: string;
  kind?: 'oem' | 'aftermarket' | 'used';
  /** For which car (none — any, or not known). */
  make?: string;
  model?: string;
  /** Pieces that came onto the shelf. */
  qty: number;
  /** One piece's cost, without VAT (as a cost is typed); none — not known. */
  costFils?: number;
  /** Who sold it (a line put on the stock keeps its supplier). */
  supplierId?: string;
  /** Where it lies («полка 3», «склад»). */
  place?: string;
  /** A job's line it came off (put on the stock from a refused or cancelled job). */
  fromItem?: string;
  /**
   * v1.98 (the owner's note #91): made of this job's line when it was marked «Со склада» and no part on the shelf's list fit it — it
   * was in the garage all the same; taken whole by that line at once (its pieces are where they went).
   */
  madeFor?: string;
  /** Taken off the list by hand (sold elsewhere, thrown away): not offered any more. */
  goneAt?: string;
  /**
   * v1.79 — standing stock (the owner: «мониторинг остатков масла, то, что у нас на полке должны всегда лежать… автоматически
   * остаток вычитывался… при инвойсе»): what it is for the jobs' lines (an engine oil, a filter…). Set — a product kept always,
   * counted in litres (oils, fluids) or pieces (filters), taken by the lines' uses at «Готово» (domain/shelf.ts), not by «Взять».
   */
  role?: ShelfRole;
  /** Litres in one can (oils, fluids): 4, 5, 1, 208. */
  packL?: number;
  /** An oil's grade as printed («5W-30»). */
  grade?: string;
  /** The least to keep, set by hand (litres or pieces); none — the app's own by how fast it goes. */
  minQty?: number;
  createdAt: string;
  updatedAt?: string;
}

/**
 * A car battery's warranty card (v1.75, the owner: «гарантийный талон на аккумуляторы… мы даем клиенту код гарантии. Один образец
 * мы себе оставляем… прописываем номер автомобиля… хранение, нахождение в системе продумано, чтобы не терять эти карточки и быстро
 * находить, когда придет время»; his answers: the cards lie on a shelf, the code is not given through the app, batteries only).
 * One record a battery fitted: its job's line, the car, the customer and the seller are known by the line; the card's photo
 * (`media`, owner `warranty`, slot `card`), its code and the rest read off it by the garage's AI (only into empty fields) or typed.
 * Rules — domain/batteryWarranty.ts; written only by services/warranties.ts.
 */
export interface BatteryWarranty {
  id: string;
  /** The job and its battery line (none — a card from before, its car found by the plate written on it, or not found). */
  orderId?: string;
  itemId?: string;
  vehicleId?: string;
  customerId?: string;
  /** Who sold the battery (the line's supplier when the card was taken). */
  supplierId?: string;
  /** The plate as written on the card — kept when no car of the garage's has it. */
  plate?: string;
  /** The warranty code given to the customer. */
  code?: string;
  /** The battery's own serial. */
  serial?: string;
  /** Its maker («VARTA», «AC DELCO») and size («DIN75», «NS60», «75AH»). */
  brand?: string;
  size?: string;
  /** How long the warranty is (months); none — not said yet. */
  months?: number;
  /** The day it started (YYYY-MM-DD): the battery fitted (the line done, the invoice, the job's day), or the card's own date. */
  from: string;
  /** The manager said there is no card for this battery (sold without one): the line asks no more. */
  none?: true;
  /** What the garage's AI filled off the card's photo (its mark beside them, until typed over). */
  ai?: { at: string; filled: WarrantyField[] };
  /** Its warranty cases, oldest first: handed to the seller, replaced, charged, refused. */
  claims?: WarrantyClaim[];
  createdAt: string;
  updatedAt?: string;
  /** Taken off by hand (with «Отменить»): out of every list. */
  goneAt?: string;
}

export type WarrantyField = 'code' | 'serial' | 'brand' | 'size' | 'months' | 'from' | 'plate';

/**
 * A customer's document the garage keeps (v1.101, the owner's note №99: «модуль документы клиента для хранения, чтобы потом можно
 * было легко найти, разные документы, например делаем за клиента пассинг или страховку»): its files are `media` (owner
 * `clientDoc`, slot `clientDoc` — a photo is a paper: scanned, printed; a PDF as it came). Rules — domain/clientDocs.ts; written
 * only by services/clientDocs.ts. Nothing of it goes to the customer by itself.
 */
export interface ClientDoc {
  id: string;
  /** Whose it is. */
  customerId?: string;
  /** The car it is about (a passing, an insurance, a registration are a car's). */
  vehicleId?: string;
  /** The job it was done or kept in. */
  orderId?: string;
  kind: ClientDocKind;
  /** Its own words («ADAMJEE · POLICY 2026»), in capitals. */
  title?: string;
  /** Valid until (YYYY-MM-DD); none — not said. */
  until?: string;
  createdAt: string;
  updatedAt?: string;
  /** Taken off by hand (with «Отменить»): out of every list. */
  goneAt?: string;
}

/** What a customer's document is: a passing (RTA test), an insurance, a registration (Mulkiya), an Emirates ID, a driving licence, other. */
export type ClientDocKind = 'passing' | 'insurance' | 'registration' | 'emiratesId' | 'licence' | 'other';

/** A warranty case: the battery handed to its seller («у поставщика» until the next word), replaced, charged, refused. */
export interface WarrantyClaim {
  id: string;
  at: string;
  result: 'sent' | 'replaced' | 'charged' | 'refused';
  note?: string;
}

/**
 * A supplier's paper invoice read by the multi-scanner (v1.05, the owner: «сотни инвойсов от разных поставщиков… обучить
 * приложение»): knowledge, not money — no expense is written by it. Its photo — `media` (owner `paper`, slot `receipt`).
 */
export interface SupplierPaper {
  id: string;
  /** The photo's own hash: the same photo twice is one paper. */
  hash: string;
  mediaId: string;
  /**
   * waiting — taken, not read yet · reading — a device reads it · done — read and learnt · look — read, something to look at
   * (`paperDoubts`) · twin — the same paper as `twinOf` · failed — could not be read (`why`).
   */
  state: 'waiting' | 'reading' | 'done' | 'look' | 'twin' | 'failed';
  why?: 'notPaper' | 'noAi' | 'unread' | 'noFile';
  /** The device that took it (its photo is there until the server has it). */
  device?: string;
  /** How many times a reading was begun (a device that went away mid-way — another takes it over). */
  tries?: number;
  readingAt?: string;
  by?: 'ai' | 'phone';
  supplierId?: string;
  /** The seller as printed. */
  vendor?: string;
  /** v1.08: every number the paper printed for the seller (E.164; a fax left out). */
  phones?: string[];
  /** The supplier was added to the base off this paper. */
  added?: true;
  invoiceNo?: string;
  date?: string;
  dateSure?: boolean;
  /** The day set or accepted by a person (v1.05.2): the suppliers' numbering does not move it. */
  dateBy?: 'hand';
  /** «Не дубль» (v1.06): a person said it is a paper of its own — the sweep of twins never makes it one again. */
  alone?: true;
  totalFils?: number;
  vatFils?: number;
  method?: Expense['method'];
  kind?: 'parts' | 'service' | 'other';
  car?: string;
  make?: string;
  model?: string;
  lines?: PaperItem[];
  /** The lines add up to the paper's sum. */
  adds?: boolean;
  /** The reading rules it was learnt by (domain/papers.ts `PAPER_V`): older — tidied again. */
  v?: number;
  twinOf?: string;
  /** The expense it already is (scanned by «Расход» or typed). */
  expenseId?: string;
  createdAt: string;
  updatedAt: string;
  _t?: number;
}

export interface PartOffer {
  id: string;
  kind: 'oem' | 'aftermarket' | 'used';
  costFils?: number;
  supplierId?: string;
  /** Days until it is here: 0 — today. */
  days?: number;
  /** Read from a supplier's WhatsApp answer (v0.79): the message, and what else it said. */
  msg?: string;
  /** The kind was not said — it is the line's own, or aftermarket (shown with «?»). */
  unsure?: true;
  /** Not available from this supplier. */
  na?: true;
  brand?: string;
  /** The supplier's own words («1 HOUR ORDER», «need sample»). */
  note?: string;
  /** Read by the AI (v0.86): the app's own rules found no price in the message. */
  ai?: true;
  /** v1.113: he said the price still holds — when (services/shopAnswers.ts): it is as old as this. */
  still?: string;
}

/**
 * A part request to one supplier through WhatsApp (v0.79): sent by the garage's server (picked on the job's suppliers
 * screen), or opened by hand (the chat's link) — either way its answer is read.
 */
export interface PartAsk {
  id: string;
  supplierId: string;
  /** The supplier's number as WhatsApp has it (digits). */
  phone: string;
  at: string;
  /** The lines asked, in the list's order — «1.» is the first. */
  items: string[];
  /** The words sent (its car line and VIN tell which request an answer quotes). */
  text: string;
  /** v1.157: the manager put these words right before they went — a queue goes on with them, not with the app's own. */
  edited?: true;
  /** v1.137: the parts' names as they were asked about, by line — a line renamed since is another part (domain/askedName.ts). */
  names?: Record<string, string>;
  /** `chat` (v1.04): asked by hand in the supplier's chat (the car and the lines named), found when its answer came. */
  via: 'server' | 'link' | 'chat';
  /** The server's outbox key (sent by the server). */
  key?: string;
  used?: boolean;
  /** The supplier's answers read: the message, when, its words (the first 400), how many parts it priced. */
  replies?: { id: string; at: string; text: string; lines: number }[];
  /**
   * v1.10.2: asked in turn — what the AI read in the supplier's words since this request, each of its lines (by id): has ·
   * no · checking · question · none; `through` — its last message read, `at` — when it was said.
   */
  heard?: { through: string; at: string; parts: Record<string, 'has' | 'no' | 'checking' | 'question' | 'none'> };
}

/** A line handed to someone outside the garage (a supplier marked as a contractor). The price to them is the line's cost. */
export interface Outsource {
  supplierId?: string;
  /** todo — still here · out — with them · back — done and returned. */
  state: 'todo' | 'out' | 'back';
  /** When they promised it back (YYYY-MM-DD). */
  dueAt?: string;
  sentAt?: string;
  backAt?: string;
  /** Paid to them: the money book's expense. */
  expenseId?: string;
}

export type VersionKind = 'initial' | 'supplement' | 'price_change';
export type SendVia = 'whatsapp' | 'telegram' | 'in_person' | 'phone' | 'limit' | 'b_preapproved';

export interface SnapshotItem {
  itemId: string;
  kind: ItemKind;
  block: Block;
  title: string;
  qty: number;
  unit: OrderItem['unit'];
  net: number;
  vat: number;
  gross: number;
  /** The line's own discount without VAT (v0.82): `net` is after it. */
  discountFils?: number;
  /** VAT rate of the line (not kept on quotations sent before v0.5.1). */
  vatRateBp?: number;
  minGross?: number;
  maxGross?: number;
  urgency?: Urgency;
  ifNotDone?: string;
  customerSupplied?: boolean;
  /** v1.19.4: the line's description as it was when the version was frozen. */
  detail?: string;
  /** v1.56: the job's part it belongs to — the quote prints a section each (domain/lineGroups.ts `sectionsOf`). */
  section?: string;
  /** v1.154.1: a discount told before — of which lines (`OrderItem.discountOf`); none — of those this quote shows. */
  discountOf?: string[];
}

export interface EstimateVersion {
  id: string;
  orderId: string;
  number: number;
  kind: VersionKind;
  reason?: string;
  language: Lang;
  items: SnapshotItem[];
  fixedGross: number;
  maxGross: number;
  recommendedGross: number;
  mediaIds: string[];
  /** withdrawn: every item was taken back before the customer answered (it did not go out, or was changed). */
  status: 'sent' | 'answered' | 'expired' | 'withdrawn';
  validUntil: string;
  sentAt: string;
  sentVia: SendVia;
  answeredAt?: string;
  /**
   * The whole job as this quote showed it (v1.51, the owner 05/12: «отправил смету, а в смете не все позиции и не вся сумма —
   * независимо от статуса деталей и позиций в смете должны отображаться все»): set when the job had lines beyond the quote's own.
   * Its PDF, message, reminder and the boss's report print it; `items` stay the lines the customer is asked about now.
   */
  whole?: WholeQuote;
  /**
   * Written by «Готово» for lines nobody had told the customer of (v1.52, the status audit: 139 of 154 «quotes sent in
   * person» were this): no quote went anywhere — the history says the lines were agreed at the invoice, not that a quote went.
   */
  atInvoice?: true;
  /** The first quote that really goes to the customer, though he agreed in person before it (v1.111): its `number` is not 1, its words are the first one's. */
  first?: true;
}

/**
 * Every line of a job that counts when a quote went (v1.51) — the quote's own drafts and the lines agreed, done or waiting from
 * before, whatever their parts' state — in the job's order, with the totals of them all (`summarize`).
 */
export interface WholeQuote {
  items: SnapshotItem[];
  fixedGross: number;
  maxGross: number;
  recommendedGross: number;
}

export type DecisionKind = 'approve' | 'decline' | 'call_me' | 'do_if_needed';
export type DecisionVia = 'messenger' | 'phone' | 'in_person' | 'limit' | 'b_preapproved' | 'link';

export interface ItemDecision {
  id: string;
  versionId: string;
  itemId: string;
  orderId: string;
  decision: DecisionKind;
  via: DecisionVia;
  decidedAt: string;
  note?: string;
  /** «Готово» agreed it at the invoice (v1.52): verbally for a customer who is asked, without asking for one who is not. */
  atInvoice?: true;
}

export interface Supplier {
  id: string;
  name: string;
  phone?: string;
  locationUrl?: string;
  address?: string;
  notes?: string;
  reliability?: number;
  /**
   * The manager's mark (v0.71, the user: «некоторые вообще не отвечают, некоторых нужно убрать, а некоторые прям хорошие —
   * отмечать прямо отсюда, чтобы самые хорошие были наверху»): good — first in a job's list; silent — does not answer, at
   * its end; off — not in a job's list (folded under it, to bring back).
   */
  mark?: 'good' | 'silent' | 'off';
  /** Car makes they work with ("Toyota", "Nissan"…); empty — any. */
  makes?: string[];
  /**
   * v1.98 (the owner's note #86): the makes it is not for — never offered for such a car (domain/supplierMakes.ts `notForMake`);
   * `onlyMakes` — its `makes` are the only ones (then no exclusions are kept).
   */
  notMakes?: string[];
  onlyMakes?: true;
  /**
   * v1.15: the countries of the parts it sells (Japanese, Korean, American…), set by hand on its card; none — read from its name
   * and makes (domain/carOrigin.ts `originsOf`).
   */
  origins?: ('jp' | 'kr' | 'us' | 'de' | 'eu' | 'cn' | 'in')[];
  /** New parts, used ones, or both. */
  condition?: 'new' | 'used' | 'both';
  /**
   * v1.113 (the calm-decisions audit, C29): gives nothing on credit any more — since when. «Заказать» with «В долг» warns; the shop stays in
   * every list.
   */
  cashOnly?: string;
  /** What they sell or do, in a few words ("gearbox, electrics", "headlights"). */
  parts?: string;
  /** A contractor (paint, machining, alignment, mobile electrician) rather than a parts shop. */
  service?: boolean;
  /** Front and back of the business card (media). */
  cardMediaIds?: string[];
  /** Its row in the garage's supplier base workbook (UAE_Contacts.xlsx), when it came from there. */
  book?: SupplierBookRow;
  /** Its name as it came, in Arabic, when the app put it in English (v0.60, domain/supplierTidy.ts). */
  nameAr?: string;
  /** What the app guessed from its name (v0.60) — not said by the supplier or the manager; a field edited by hand leaves it. */
  guessed?: ('parts' | 'makes' | 'condition')[];
  /**
   * v1.08 (the owner: «при отправке из карточки заказа — всегда на актуальный и рабочий WhatsApp»): the number messages go to
   * (E.164) — set by hand (`waBy` 'hand') or found working on WhatsApp (`waBy` 'check'); the supplier's other numbers (its
   * invoices'); what WhatsApp said of each number asked (domain/supplierWa.ts); when its invoices were read again for numbers.
   */
  whatsapp?: string;
  waBy?: 'hand' | 'check';
  phones?: string[];
  waChecks?: Record<string, { ok: boolean; at: string }>;
  waPapersAt?: string;
  createdAt: string;
  archivedAt?: string;
}

/** A cell of the supplier base workbook: its text and its link. */
export interface BookCell {
  v: string;
  link?: string;
}

/**
 * A supplier as a row of the garage's supplier base workbook (UAE_Contacts.xlsx): its ID there and every column as
 * it came — an export gives back what the app has no field for (email, sites, all numbers, photos, area…).
 */
export interface SupplierBookRow {
  /** The base's own ID ("CT-0067"): a later import updates this supplier instead of adding another. */
  id: string;
  /** Its row on "Контакты", by column header. */
  contact?: Record<string, BookCell>;
  /** Its row on "Услуги для гаража" (a contractor). */
  service?: Record<string, BookCell>;
  /** Its row on the sheet of suppliers near the garage ("Рядом с …"). */
  nearby?: Record<string, BookCell>;
}

/** The supplier base workbook last brought in: its other sheets (photo log, questions) go back out as they were. */
export interface StoredBook {
  /** The supplier base workbook; the VIN characters learned off this garage's plates (v0.35, services/vinReader.ts). */
  id: 'suppliers' | 'vinGlyphs';
  name: string;
  savedAt: string;
  /** The .xlsx, in base64 (a backup carries it as text); the learned characters — JSON of their samples (domain/vinGlyphs.ts `KeptSample`). */
  data: string;
}

export interface SupplierReturn {
  id: string;
  itemId: string;
  orderId: string;
  supplierId?: string;
  reason: string;
  expectedRefundFils: number;
  refundType: 'money' | 'replacement' | 'credit';
  status: 'open' | 'closed';
  createdAt: string;
  closedAt?: string;
}

/** What the owner was told of an operation of money, and when (services/waAuto.ts). */
export interface ToldBoss {
  at: string;
  orderId?: string;
  fils?: number;
  /** What it was then, as a mark to compare with what it is now. */
  said?: string;
  /** v1.122: when that message was handed over (ms): of two devices' marks the later stands. */
  v?: number;
}

/**
 * v1.168 (the manager: «чтобы он мог провести без меня и у меня отображалось, типа мимо кассы, способ такой то»): written down by the
 * garage's owner in his own app (src/owner/pay.ts, by the garage's server) — the customer paid him straight. Its `method` is 'outside', as
 * «Забрал владелец» always was: in no cash and no card total; `way` — how he was paid. Meant only while the method is still 'outside'.
 */
export interface ByOwner {
  way: 'cash' | 'transfer' | 'cheque';
  /** When he wrote it down. */
  at: string;
  /** The signed debts of the job this payment paid off: taken back — they are open again (services/entries.ts `undoPaid`). */
  debts?: string[];
}

export interface Payment {
  id: string;
  orderId: string;
  customerId: string;
  kind: 'prepayment' | 'payment' | 'refund';
  method: PayMethod;
  amountFils: number;
  reference?: string;
  receiptNumber: string;
  receivedAt: string;
  /**
   * When it was typed in (v0.23.1). Typed for an earlier day, or moved to one, it is counted by that day's closing
   * (services/cashDays.ts); one from before — at the moment it was received.
   */
  typedAt?: string;
  /**
   * v1.115: when it was written down in the app — kept once its day was moved to today (`typedAt` is that moment then). Never changes
   * (db/moneyLog.ts `fixWritten`). Read it through domain/finance.ts `writtenAtOf`.
   */
  writtenAt?: string;
  /**
   * Received within an income (a "debt payment" taken at once and spread over the customer's jobs, v0.20): its
   * money is that income's — no cash movement of its own, not a line of the money book.
   */
  incomeId?: string;
  /** v1.122: the owner told of it in WhatsApp. */
  toBoss?: ToldBoss;
  /** v1.163: a transfer — has it come to the account (domain/arrival.ts)? Older ones, other ways, a debt payment's parts — not asked. */
  arrived?: Arrived;
  byOwner?: ByOwner;
}

export type InvoiceType = 'tax_invoice' | 'simplified_tax_invoice' | 'credit_note';

export interface InvoiceLine {
  description: string;
  kind: ItemKind;
  qty: number;
  unit: OrderItem['unit'];
  unitPriceFils: number;
  net: number;
  vatRateBp: number;
  vat: number;
  gross: number;
  customerSupplied?: boolean;
  /** The line's own discount without VAT (v0.82, `OrderItem.lineOff`): `net` is after it, unit price × qty before. */
  discountFils?: number;
  /** v1.19.4: the line's description as it was when the invoice was issued. */
  detail?: string;
  /** v1.56: the job's part it belongs to («Main works», «Additional works») — the invoice prints a section each. */
  section?: string;
}

export interface PartySnapshot {
  name: string;
  nameAr?: string;
  addressAr?: string;
  address?: string;
  trn?: string;
  phone?: string;
  email?: string;
}

export interface Invoice {
  id: string;
  number: string;
  type: InvoiceType;
  orderId: string;
  originalInvoiceId?: string;
  issuedAt: string;
  seller: PartySnapshot;
  buyer: PartySnapshot;
  lines: InvoiceLine[];
  subtotalFils: number;
  vatFils: number;
  totalFils: number;
  currency: 'AED';
  reason?: string;
  status: 'issued' | 'credited';
  /**
   * v1.107 (the owner 22/12: «возможность изменить выпущенный инвойс без отмены и перевыпуска»): open for changes now
   * (`editInvoice`) — the job's lines can be changed; «Готово» writes them into this same invoice (its number, its day). The stage
   * the job had, to go back to.
   */
  amending?: { at: string; stage: Stage };
  /** v1.107: what it said before each change made in place, the oldest first — nothing it ever said is lost. */
  edits?: InvoiceEdit[];
}

/** An invoice as it was until `at` (v1.107). */
export interface InvoiceEdit {
  at: string;
  was: Pick<Invoice, 'number' | 'type' | 'issuedAt' | 'seller' | 'buyer' | 'lines' | 'subtotalFils' | 'vatFils' | 'totalFils'>;
}

export interface Debt {
  id: string;
  orderId: string;
  customerId: string;
  amountFils: number;
  dueDate: string;
  signatureMediaId: string;
  signedAt: string;
  status: 'open' | 'paid' | 'written_off';
}

export type CashReason =
  | 'order_payment'
  | 'prepayment'
  | 'refund'
  | 'parts_purchase'
  | 'expense'
  | 'income'
  /** Money paid towards an expense taken on credit: its photos (a slip, a transfer screenshot). */
  | 'credit'
  | 'salary'
  | 'collection'
  | 'supplier_refund'
  | 'adjustment'
  | 'debt_payment'
  | 'credit_payment'
  | 'other';

export interface CashMovement {
  id: string;
  at: string;
  /** v1.115: when it was written down in the app — kept once `at` was moved to another day; never changes. */
  writtenAt?: string;
  direction: 'in' | 'out';
  amountFils: number;
  reason: CashReason;
  orderId?: string;
  paymentId?: string;
  expenseId?: string;
  incomeId?: string;
  /** Cash paid towards an expense taken on credit (`CreditPayment`). */
  creditPaymentId?: string;
  note?: string;
  closingId?: string;
}

/**
 * A category of money in (v0.26, table `incomeCategories` — made like `ExpenseCategory`): «Работа / ремонт»
 * (`service`), «Продажа» (`sales`), «Прочий приход» (`other`), «Emil» (`emil`) and the garage's own (`c_…`), each
 * renamed or taken out of the sheet (`active: false` — entries that have it still show its name). A customer's debt
 * paid (`debt`) is not one of them: it is a way of its own, always offered.
 */
export interface IncomeCategory {
  id: string;
  /** What an income keeps (`Income.category`). */
  code: string;
  nameRu: string;
  nameEn: string;
  active: boolean;
  /** Its place among the chips (new ones last). */
  position: number;
}

/**
 * Money received outside a job's invoice: a sold item ("Sales"), a small job done on the spot, other — or a
 * customer's debt paid ("debt": spread over their jobs as payments that carry this income's id; what is left over
 * stays an income of its own).
 */
export interface Income {
  id: string;
  date: string; // YYYY-MM-DD (Dubai)
  /** The code of its category (`IncomeCategory.code`), or 'debt'. */
  category: string;
  amountFils: number; // gross
  method: PayMethod;
  /** What it was for: a job, or just the car / the customer. */
  orderId?: string;
  vehicleId?: string;
  customerId?: string;
  note?: string;
  createdAt: string;
  /** Entered by mistake: cancelled (a cash entry is reversed in the cash book, nothing is deleted). */
  voidedAt?: string;
  /**
   * v0.47 — a «debt payment» set, in part, against the customer's invoices from before the app (`historyInvoices`):
   * which got what. Its jobs' parts are their payments (`payment.incomeId`); what neither took is money in with no debt.
   */
  historyParts?: { invoiceId: string; amountFils: number }[];
  /** v1.122: the owner told of it in WhatsApp. */
  toBoss?: ToldBoss;
  /** v1.163: a transfer — has it come to the account (domain/arrival.ts)? */
  arrived?: Arrived;
  byOwner?: ByOwner;
}

export interface CashClosing {
  id: string;
  /** YYYY-MM-DD (Dubai): the day the count is written on — the last day of the cash it holds (`boxDay`, `countDay`); what it holds — by `closedAt`. */
  date: string;
  /** v1.154.1: the day it was closed as, when cash of a later day, written down after it, moved `date` on (gone again — `date` goes back). */
  dayWas?: string;
  openingFils: number;
  cashInFils: number;
  cashOutFils: number;
  expectedFils: number;
  actualFils: number;
  diffFils: number;
  comment?: string;
  cardTotalFils: number;
  transferTotalFils: number;
  closedAt: string;
  /** v1.140: what changed of the day after it was counted, and by how much its difference moved (domain/closingMoves.ts). */
  moved?: ClosingMove[];
}

export interface ClosingMove {
  /** `expense:<id>`, `payment:<id>`… — one line an operation. */
  key: string;
  what?: string;
  at: string;
  byFils: number;
}

export interface ExpenseCategory {
  id: string;
  code: string;
  nameRu: string;
  nameEn: string;
  monthlyLimitFils: number;
  active: boolean;
  /** v1.107: made by the garage's AI off the expenses' words (services/expenseCats.ts). */
  ai?: true;
}

/** A position of a supplier's paper (v0.77): its name as the garage names lines (capitals) and how many. */
export interface PaperLine {
  name: string;
  qty: number;
  /**
   * One piece's price without VAT, as the paper printed it (v1.77: kept from the receipt's reading — the search of the invoices
   * says it beside the line; a receipt recorded before has none, its photo has it).
   */
  unitFils?: number;
}

export interface Expense {
  id: string;
  date: string; // YYYY-MM-DD
  categoryId: string;
  amountFils: number; // gross
  vatFils: number;
  vendor?: string;
  /** 'credit' — nothing paid yet: the garage owes it (no money moves; paid later with `CreditPayment`s). */
  method: ExpenseMethod;
  receiptMediaId?: string;
  /** The supplier it was bought from (v0.50.2: a receipt's seller) — «Мы должны» puts its credits under it. */
  supplierId?: string;
  /**
   * On credit — whom the garage owes when it is not the seller (v0.61, the user: «заказали запчасть, а заплатил не мы, а
   * кто-то другой в долг — это нужно чётко обозначить»): the person who paid for it (`lenders`). «Мы должны» puts the
   * credit under him, the book and the money sheet name him. Unset — another supplier (below), else the seller is owed
   * (`supplierId`, else `vendor`).
   */
  lenderId?: string;
  /**
   * On credit — a supplier of the base who paid for what another shop brought (v1.111, the owner's note №127: «привозит один
   * магазин, а за него платить другой человек, а мы должны этому человеку, но приложение думает, что покупка была у этого
   * человека, а не у магазина»): he is owed, the seller (`supplierId`, `vendor`) stays the shop. Set only when he is not the
   * seller; means nothing once the expense is not on credit (`owedToOf` in domain/debts.ts).
   */
  owedSupplierId?: string;
  /** His name as it was picked (as `vendor` beside `supplierId`); alone — one known only by name, not in the base. */
  owedName?: string;
  /** What it was spent on: a job, or just a car / a customer (filled from the job when one is picked). */
  orderId?: string;
  vehicleId?: string;
  customerId?: string;
  note?: string;
  /**
   * What the paper lists (v0.77, the owner: «если в инвойсе есть позиции — отображать их отдельным списком, не одной
   * строкой в заметках»): a receipt's positions as read off it, kept apart from the note (which keeps the paper's number
   * and what the manager types). A receipt recorded before kept them in its note — `paperOf` (domain/paperLines.ts) reads both.
   */
  lines?: PaperLine[];
  overLimitComment?: string;
  createdAt: string;
  /**
   * Paid in parts (v0.58): one purchase paid a part a way — each part an expense of its own (its way, its sum, its
   * share of the VAT); the parts share this id (domain/expenseParts.ts). Each is changed and deleted as any expense.
   */
  splitId?: string;
  /** v1.138: the paper did not say how it was paid — counted as cash, said with «?», until a person picks a way. */
  wayAsk?: true;
  /**
   * Recorded off a scanned receipt (v0.81, the user's brief: «отключить автоматическую привязку расхода к заказу… отправка
   * только после сохранения ручной привязки»): it is put on a job by hand, and goes to the boss only by «Отправить
   * руководителю» — never by itself (services/waAuto.ts).
   */
  scanned?: true;
  /**
   * The boss was told of it (v0.81 by hand; v1.110 by itself too): when, and for which job. v1.110 (the calm-decisions audit, Н3): the
   * sum told and what was told (`said` — services/waAuto.ts `expenseSaid`): corrected since — it can go again, as a change.
   */
  toBoss?: ToldBoss;
  /**
   * v1.107 — whose word its category is, when not simply picked: 'wait' — nobody's yet, it stands in «Прочее» for the garage's AI
   * to sort; `{ at }` — the AI sorted it; 'off' — «Прочее» by the manager's word, or the AI knew no better: not asked again.
   */
  catAi?: 'wait' | 'off' | { at: string };
  /** Entered by mistake: cancelled (a cash entry is reversed in the cash book, nothing is deleted). */
  voidedAt?: string;
}

/**
 * Money paid towards an expense taken on credit (v0.20): the money moves now, by the way it is really paid; the
 * expense itself was counted once, when it was taken. Never changed or deleted — one made by mistake is cancelled.
 */
export interface CreditPayment {
  id: string;
  /** The expense on credit it pays; '' — of no purchase yet: a voucher (below). */
  expenseId: string;
  /** Our money kept at a shop (v1.127, domain/voucher.ts): paid over what was owed — whose shop it is at. */
  voucher?: Pick<Expense, 'lenderId' | 'supplierId' | 'vendor'>;
  /** Paid from this voucher (v1.127): no money moves — it went when the voucher was paid. */
  voucherId?: string;
  method: PayMethod;
  amountFils: number;
  date: string; // YYYY-MM-DD (Dubai)
  paidAt: string;
  note?: string;
  /** Entered by mistake: cancelled (a cash one is reversed in the cash book, nothing is deleted). */
  voidedAt?: string;
}

export interface Employee {
  id: string;
  name: string;
  /**
   * The position's code (v1.25, the owner: «разные должности есть, нужно чтобы можно было менять профессии, то есть
   * должности»): one of the app's (`POSITIONS` in domain/payroll.ts — 'mechanic', 'electrician', 'helper'…) or the garage's
   * own (`p_…`, table `positions`). Read its name through `positionName`.
   */
  role: string;
  /** The salary now; a month before a change has the one of then (`history`, `salaryFor`). */
  monthlySalaryFils: number;
  phone?: string;
  active: boolean;
  /**
   * The first month the app counts the salary of (YYYY-MM, v1.25): what is left of a month is carried to the next only from
   * here on. Unset (an employee from before v1.25) — `LEGACY_SINCE`: nothing from before is counted as owed.
   */
  since?: string;
  /** Let go (v1.25): the last month counted (YYYY-MM); none after it is owed. Set when `active` goes off, gone when it is back. */
  until?: string;
  /**
   * Each change of the position or the salary (v1.25), oldest first: the position and the salary from `from` (YYYY-MM) on,
   * when it was made. A month is paid by the step it falls in (`salaryFor`) — a raise in December does not change November.
   */
  history?: StaffStep[];
}

/** A step of an employee's history (v1.25): from this month on — this position, this salary. */
export interface StaffStep {
  /** YYYY-MM: the first month it holds. */
  from: string;
  role: string;
  salaryFils: number;
  /** When it was changed (ISO). */
  at: string;
}

/**
 * A position of the garage's own, or an app's one renamed or taken out of the list (v1.25, table `positions`). The app's
 * are not written until changed — their record's id is `pos:<code>` (two devices write one record, not two).
 */
export interface StaffPosition {
  id: string;
  /** What an employee keeps (`Employee.role`): an app's code, or `p_…` for the garage's own. */
  code: string;
  nameRu: string;
  nameEn: string;
  /** Offered in the employee's card (an employee who has it keeps its name either way). */
  active: boolean;
  /** Works on the cars: offered as a job's mechanic (a washer, a driver, a manager — not). */
  crew: boolean;
}

/**
 * Money given to an employee (v1.25: and what is held back of the salary): an advance, the salary, a bonus — an expense of
 * «Зарплаты» each (`expenseId`, its cash and its day — the expense's); a deduction (a fine, a damage) — no money moves, the
 * month owes that much less.
 */
export interface SalaryPayment {
  id: string;
  employeeId: string;
  /** The month it is for (YYYY-MM), whatever day it was paid. */
  month: string; // YYYY-MM
  kind: 'advance' | 'salary' | 'bonus' | 'deduction';
  amountFils: number;
  method: PayMethod;
  paidAt: string;
  expenseId?: string;
  /** The day (YYYY-MM-DD, Dubai) of a deduction; a payment's day is its expense's. */
  date?: string;
  /** What it is for (a bonus, a deduction). */
  note?: string;
  /**
   * The employee's signature that he got it (v1.25, the owner: «когда сотрудник получает аванс или зарплату — подпись
   * сотрудника, чтобы он поставил во время того, когда получит»): media `salary` / `signature`, goes with the payment.
   */
  signatureMediaId?: string;
  signedAt?: string;
}

export interface MessageLog {
  id: string;
  orderId?: string;
  customerId: string;
  channel: Channel | 'in_person';
  template: string;
  language: Lang;
  text: string;
  createdAt: string;
}

export interface TemplateItem {
  kind: ItemKind;
  block: Block;
  titleRu: string;
  titleEn: string;
  qty: number;
  unit: OrderItem['unit'];
  unitPriceFils: number;
}

export interface JobTemplate {
  id: string;
  code: string;
  titleRu: string;
  titleEn: string;
  items: TemplateItem[];
  active: boolean;
}

export interface RelatedRule {
  id: string;
  triggerTemplateCode: string;
  titleRu: string;
  titleEn: string;
  priceMinFils: number;
  priceMaxFils: number;
}

export interface Claim {
  id: string;
  orderId: string;
  vehicleId: string;
  customerId: string;
  description: string;
  outcome?: 'rejected' | 'warranty' | 'goodwill';
  warrantyOrderId?: string;
  notes?: string;
  openedAt: string;
  closedAt?: string;
}

export interface Incident {
  id: string;
  orderId: string;
  employeeId?: string;
  description: string;
  damageEstimateFils: number;
  resolution?: string;
  status: 'open' | 'resolved';
  at: string;
}

export interface Counter {
  name: string;
  value: number;
}

/**
 * A diagnostic session of the garage's LAUNCH X431 scanner (v1.102, MyGarage Scanner Sync — scanner-android/): written only by the
 * garage's server (server/src/scanner.mjs) from what the tablet read in LAUNCH's own history, read-only; every value as LAUNCH wrote
 * it. What the garage decides about it (which car, which job) is `ScanLink` — never written into this record.
 */
export interface ScanDiag {
  id: string;
  /** The scanner's serial · LAUNCH's session id · LAUNCH's time: one session, whichever install sent it. */
  key: string;
  hash: string;
  sn?: string | null;
  vid: number;
  /** LAUNCH's own time text ("2026-12-20 08:03:04AM"), kept as written. */
  startedRaw?: string | null;
  /** The same in the tablet's zone (ISO with offset), when it could be read. */
  startedAt?: string | null;
  zone?: string | null;
  /** The normalized VIN — only a real 17-character one. */
  vin?: string | null;
  vehicle: {
    vehicleUid?: string | null; make?: string | null; model?: string | null; subModel?: string | null; engine?: string | null;
    year?: string | null; licenseNumber?: string | null; mileage?: string | null; color?: string | null; vin?: string | null;
    diagSoftVersion?: string | null; vehicleSoftVersion?: string | null; vehicleInformation?: string | null; remark?: string | null;
    path?: string | null; vehiclePath?: string | null; yearMonth?: string | null;
  };
  vinInfo?: {
    id?: number | null; vin?: string | null; plate?: string | null; model?: string | null; diagnoseModel?: string | null;
    year?: string | null; displacement?: string | null; trans?: string | null; carBrand?: string | null; engine?: string | null;
    cylinders?: string | null; camshaft?: string | null;
  } | null;
  systems: ScanSystem[];
  dtcs: ScanDtc[];
  scannerDevice?: string;
  scannerName?: string;
  receivedAt?: string;
  firstReceivedAt?: string;
  updates?: number;
}

export interface ScanSystem {
  id: number | null;
  index?: number | null;
  nameId?: string | null;
  uid?: string | null;
  name?: string | null;
}

export interface ScanDtc {
  id: number | null;
  systemId: number | null;
  code?: string | null;
  description?: string | null;
  status?: string | null;
  at?: string | null;
  /** Its unit's row is missing in LAUNCH ("Unknown system"): kept with its original SystemID. */
  unknownSystem?: boolean;
}

/**
 * The garage's word on a scanner diagnostic (v1.102): its car and job. `by: 'auto'` — matched by its VIN (one car, one open job),
 * `'hand'` — chosen by a person (never changed by the app again). `newCar` — the VIN is in no card: a draft offered to make one.
 */
export interface ScanLink {
  id: string;
  vehicleId?: string;
  orderId?: string;
  by: 'auto' | 'hand';
  newCar?: boolean;
  /** Several open jobs of the car: a person picks one. */
  choose?: boolean;
  /** The scanner's mileage written to the job (km): once. */
  mileageTaken?: number;
  /** …over the job's own (written by hand, `takeMileageByHand`) — put back when the session leaves the job. */
  mileageWas?: number;
  /** The job had its own mileage when the session came to it (v1.115): that one stays, nothing is asked. */
  mileageKept?: true;
  at: string;
}

/** The LAUNCH tablet as it last told the server (its heartbeat). */
export interface ScannerState {
  id: string;
  name?: string;
  lastSeenAt?: string;
  app?: string | null;
  model?: string | null;
  mode?: string | null;
  pending?: number | null;
  failed?: number | null;
  synced?: number | null;
}

/** What the garage wants done with the scanner's diagnostics (Settings → Scanner). */
export interface ScannerPrefs {
  /** A car whose VIN is in no card: offered as a draft (default on). */
  drafts?: boolean;
  /** One open job of the car: linked by itself (default on). */
  autoLink?: boolean;
  /** The scanner's mileage written to the linked job when it has none and looks right (default off). */
  autoMileage?: boolean;
  /** A new job made by itself for a car with no open job (default off). */
  autoJob?: boolean;
  /** History (diagnostics made before they arrived) shown in the list (default on); never linked or told. */
  history?: boolean;
  /** A new scan told as news (default on). */
  notify?: boolean;
  /** The scanner's mileage unit (default unknown — never taken as km by itself). */
  unit?: 'km' | 'mi' | 'unknown';
  /** v1.105: the language of the AI's words and of the diagnostic's PDF (default English; the switch on the session remembers it). */
  lang?: 'en' | 'ru';
}
