import { jobDay } from './jobDay';
import { lineKind, parsePlateText } from './docImport';
import { withMarkup, roundFils } from './money';
import { partName, partSimilarity } from './partMatch';
import type { ReceiptRead } from './receipt';
import type { Emirate, OrderItem, Stage } from './types';
import { vatOf } from './vat';

/*
 * A contractor's invoices put on a company's jobs (v1.18, the owner: «загрузил ПДФ инвойсы и такую же работу чтобы проделал
 * без тебя сама приложение» — after a tyre shop's invoices of a company were put on its November jobs by hand, 30/11).
 *
 * The contractor (a tyre shop, a wash, a painter) does the work on the garage's customers' cars and bills the garage; the
 * garage bills the customer. Each page of the contractor's PDF is read by the garage's AI as any supplier's paper
 * (`/api/ai/receipt`: number, day, lines, sums, the car on the paper); here — only rules, no AI:
 * - a page is taken only when its sums prove it (the lines' net makes its subtotal, with 5 % its total);
 * - its car is the base's car of that plate, and the car's owner says whose it is: another customer's car is not billed
 *   to this one (30/11: 8 of 22 papers «of the company» were other customers' cars, their jobs had the work already);
 * - its job is the car's job within ±2 days (the car comes to the garage, the next day goes to the contractor — one
 *   invoice); none — a new job on the paper's day; two papers of a car within the days — one job;
 * - a line is already on the job when the job has a line of the same thing (a tyre, a battery, an alignment, a puncture…;
 *   other things — by the part's name); a line there at no price is priced; a tyre or a battery there in another number —
 *   to be looked at, never added twice;
 * - what is added: the purchase — the contractor's price WITH VAT (the owner, 30/11: «цены закупки — вместе с VAT»), the
 *   sale — that and the markup (5 %), VAT on top as on any line; free lines («FOC», 0) are not added.
 */

export type Topic = 'puncture' | 'balancing' | 'alignment' | 'battery' | 'valve' | 'sensor' | 'bolts' | 'wash' | 'oil' | 'tyre' | 'other';

/** What a line is, by its words — the order matters: «TYRE REPAIR PUNCTURE» is a puncture, «BATTERY HANKOOK» a battery. */
const TOPICS: [Topic, RegExp][] = [
  ['puncture', /PUNCT|\bPATCH/],
  ['balancing', /BALANC/],
  ['alignment', /AL+I[GN]H?N?MENT|\bALIGN/],
  ['battery', /BATT?ER/],
  ['valve', /\bVALVES?\b/],
  ['sensor', /SENS[OE]R/],
  ['bolts', /\bBOLTS?\b|\bNUTS?\b/],
  ['wash', /\bWASH/],
  ['oil', /\bOIL\b/],
  [
    'tyre',
    /\bT[IY]RES?\b|\b\d{3}\s*\/\s*\d{2}\b|\bR1\d(?:\.5)?C?\b|YOKOHAMA|\bYOKO\b|DAVANTI|APTANI|LONG\s?MARCH|ARISUN|SAMSON|MICHELIN|BRIDGESTONE|DUNLOP|PIRELLI|CONTINENTAL|GOODYEAR|FALKEN|\bTOYO\b|KUMHO|NEXEN|\bGITI\b|TRIANGLE|LINGLONG|MAXXIS|COOPER|ROADSTONE|SAILUN|WESTLAKE/,
  ],
];

export function topicOf(name: string): Topic {
  const s = name.toUpperCase();
  return TOPICS.find(([, re]) => re.test(s))?.[0] ?? 'other';
}

/** Things counted by the piece: on the job in another number — to be looked at, not added. */
const COUNTED: Topic[] = ['tyre', 'battery'];

export interface ContractorLine {
  /** As the garage writes it: capitals, no «JOB-»/«ACS-», a tyre named a tyre. */
  name: string;
  /** As printed. */
  printed: string;
  qty: number;
  /** The line's net, as printed (price × qty). */
  netFils: number;
  /** With VAT (the contractor's 5 % on the line). */
  grossFils: number;
  /** What one cost the garage, with VAT — the purchase put on the job's line. */
  unitCostFils: number;
  kind: 'part' | 'labor';
  topic: Topic;
  /** Nothing to pay («FOC», a warranty's words): not put on the job. */
  free: boolean;
}

export interface ContractorPlate {
  emirate?: Emirate;
  code: string;
  number: string;
  /** As printed. */
  text: string;
}

export interface ContractorInvoice {
  /** Where it came from: the file and its page (1-based). */
  file: string;
  page: number;
  no: string;
  /** YYYY-MM-DD. */
  date: string;
  vendor: string;
  vendorTrn?: string;
  vendorPhone?: string;
  /** The contractor and its number — the same paper is not put on twice. */
  key: string;
  plate?: ContractorPlate;
  km?: number;
  lines: ContractorLine[];
  netFils: number;
  vatFils: number;
  totalFils: number;
  /** Proven by its own sums, with a number and a day. */
  ok: boolean;
  why?: 'notInvoice' | 'noDate' | 'noNumber' | 'noLines' | 'sums' | 'unread';
}

const fils = (aed: number | undefined) => (aed === undefined || !Number.isFinite(aed) ? undefined : Math.round(aed * 100));

/** «JOB-PATCH- INSIDE PUNCTURE- TYRE REPAIR-CAR / VAN» → «PATCH INSIDE PUNCTURE TYRE REPAIR CAR / VAN». */
export function cleanName(printed: string, topic: Topic = topicOf(printed)): string {
  let s = printed
    .toUpperCase()
    .replace(/^\s*(JOB|ACS|SRV|SER)\s*-\s*/, '')
    .replace(/\s*-\s+|\s+-\s*/g, ' ')
    .replace(/(?<=[A-Z])-(?=[A-Z]{3,})/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (topic === 'tyre' && !/\bT[IY]RES?\b/.test(s)) s = `TIRE ${s}`;
  return s;
}

/** The plate on the paper («VEH: DUBAI Q 12345 KM: 120000», «AJMAN C 12345», «18888»), and the km if it says them. */
export function plateOfText(text: string | undefined): { plate?: ContractorPlate; km?: number } {
  const raw = (text ?? '').toUpperCase();
  const kmM = /\bKM\b\s*[:.]?\s*([\d,]{3,9})/.exec(raw);
  const km = kmM ? Number(kmM[1].replace(/,/g, '')) : undefined;
  const s = raw
    .replace(/\bKM\b\s*[:.]?\s*[\d,]*/g, ' ')
    .replace(/\b(VEH(ICLE)?|PLATE|REG(ISTRATION)?|NO)\b\s*[:.#]?/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const EM = 'DUBAI|DXB|SHARJAH|SHJ|ABU\\s*DHABI|AUH|AJMAN|AJM|RAS\\s*AL\\s*KHAIMAH|RAK|UMM\\s*AL\\s*QUWAIN|UAQ|FUJAIRAH|FUJ';
  // The code: letters («EE»), or one or two digits apart from the number («3 12345» of Sharjah — «18888» is a number).
  const re = new RegExp(`(?:\\b(${EM})\\s*[-/]?\\s*)?\\b(?:([A-Z]{1,2})\\s*[-/]?\\s*|(\\d{1,2})\\s*[-/ ]\\s*)?(\\d{3,5})\\b`, 'g');
  let best: { m: RegExpExecArray; score: number } | undefined;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    // A plate says its emirate or its code; a bare number only when it is all there is.
    const score = (m[1] ? 2 : 0) + (m[2] || m[3] ? 1 : 0) + m[4].length / 10;
    if (!best || score > best.score) best = { m, score };
  }
  if (!best) return { km };
  const { m } = best;
  const code = m[2] ?? m[3] ?? '';
  if (!m[1] && !code && s.replace(m[0], '').replace(/[^A-Z0-9]/g, '').length > 3) return { km };
  // The emirate's word as the garage's documents read it (a bare «18888» is not split into a code and a number there).
  const emirate = m[1] ? parsePlateText(`${m[1]} 1`)?.emirate : undefined;
  return { plate: { emirate, code, number: m[4], text: m[0].trim() }, km: km && km > 0 ? km : undefined };
}

/** The contractor, by its TRN or its name: the same paper read twice is one. */
export function vendorKey(vendor: string, trn?: string): string {
  const t = (trn ?? '').replace(/\D/g, '');
  if (t.length >= 10) return `trn${t}`;
  return vendor.toUpperCase().replace(/\b(L\.?\s?L\.?\s?C|LLC|FZE|FZCO|TRADING|CO|COMPANY)\b/g, '').replace(/[^A-Z0-9]/g, '');
}

/**
 * A page as the AI read it, as the garage takes it: the lines with their sums, proven by the paper's own figures. `rateBp`
 * — the VAT the contractor charges (5 %).
 */
export function contractorInvoiceOf(read: ReceiptRead, at: { file: string; page: number }, rateBp = 500): ContractorInvoice {
  const vendor = (read.vendor ?? '').trim();
  const no = String(read.invoiceNo ?? '').trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(read.date ?? '') ? read.date! : '';
  const { plate, km } = plateOfText(read.carText);
  const sub = fils(read.subtotal);
  const total = fils(read.total);
  const items = (read.items ?? []).filter((i) => (i.name ?? '').trim());
  // Each line's net: its price × qty; without a price — its total, net or with VAT, whichever the paper's sums say.
  const asPriced = items.map((i) => {
    const qty = i.qty && i.qty > 0 ? i.qty : 1;
    const price = fils(i.unitPrice);
    return price !== undefined && price > 0 ? roundFils(price * qty) : undefined;
  });
  const totals = items.map((i) => fils(i.total) ?? 0);
  const netIf = (gross: boolean) => items.map((_, k) => asPriced[k] ?? (gross ? totals[k] - vatOf(roundFils((totals[k] * 10000) / (10000 + rateBp)), rateBp) : totals[k]));
  const sumOf = (list: number[]) => list.reduce((a, x) => a + x, 0);
  const grossOf = (list: number[]) => sumOf(list.map((n) => n + vatOf(n, rateBp)));
  const near = (a: number, b: number | undefined) => b !== undefined && Math.abs(a - b) <= 2 + items.length;
  const proves = (list: number[]) => (sub !== undefined && near(sumOf(list), sub)) || (total !== undefined && near(grossOf(list), total));
  const nets = proves(netIf(false)) ? netIf(false) : proves(netIf(true)) ? netIf(true) : netIf(false);
  const lines: ContractorLine[] = items.map((i, k) => {
    const qty = i.qty && i.qty > 0 ? i.qty : 1;
    const net = Math.max(0, nets[k]);
    const gross = net + vatOf(net, rateBp);
    const printed = i.name.trim();
    const topic = topicOf(printed);
    const name = cleanName(printed, topic);
    return {
      name,
      printed,
      qty,
      netFils: net,
      grossFils: gross,
      unitCostFils: roundFils(gross / qty),
      kind: /^\s*JOB\s*-/i.test(printed) || topic === 'alignment' || topic === 'balancing' || topic === 'puncture' || topic === 'wash' ? 'labor' : lineKind(name),
      topic,
      free: net <= 0,
    };
  });
  const netFils = sumOf(lines.map((l) => l.netFils));
  const totalFils = sumOf(lines.map((l) => l.grossFils));
  const why: ContractorInvoice['why'] =
    read.isReceipt === false ? 'notInvoice' : !no ? 'noNumber' : !date || read.dateSure === false ? 'noDate' : !lines.some((l) => !l.free) ? 'noLines' : (sub === undefined && total === undefined) || !proves(lines.map((l) => l.netFils)) ? 'sums' : undefined;
  return {
    file: at.file,
    page: at.page,
    no,
    date,
    vendor,
    vendorTrn: read.vendorTrn?.trim() || undefined,
    vendorPhone: read.vendorPhone?.trim() || undefined,
    key: `${vendorKey(vendor, read.vendorTrn)}#${no}`,
    plate,
    km,
    lines,
    netFils,
    vatFils: totalFils - netFils,
    totalFils,
    ok: !why,
    why,
  };
}

/** The purchase (with VAT) and the sale (net; VAT on top as on any line) of one. */
export function priceOf(unitCostFils: number, markupBp: number): { costFils: number; priceFils: number } {
  return { costFils: unitCostFils, priceFils: withMarkup(unitCostFils, markupBp) };
}

// ---------- The plan ----------

export interface PlanCar {
  id: string;
  plate: { emirate: Emirate; code: string; number: string };
  make: string;
  model: string;
  customerId: string;
}

export type PlanItem = Pick<OrderItem, 'id' | 'kind' | 'qty' | 'unitPriceFils' | 'approvalState' | 'costPriceFils'> & Partial<Pick<OrderItem, 'titleEn' | 'titleRu' | 'unconfirmed' | 'fromInvoice'>>;

export interface PlanJob {
  id: string;
  number: number;
  vehicleId: string;
  customerId: string;
  arrivedAt?: string;
  createdAt: string;
  stage: Stage;
  items: PlanItem[];
  /** The invoice in force: its day (Dubai); none — not invoiced, or cancelled by a credit note with no new one. */
  invoiceDay?: string;
  /** Cancelled by a credit note with no new one (`reissueDue`). */
  reissue: boolean;
  /** Its debt signed and open. */
  debt: boolean;
}

export type StepKind = 'new' | 'add' | 'have' | 'check' | 'other' | 'nocar' | 'noplate' | 'unread' | 'done';

export interface PlanAdd {
  line: ContractorLine;
  /** The paper it is of (`OrderItem.fromInvoice`). */
  from: { key: string; no: string; date: string; vendor: string };
  costFils: number;
  priceFils: number;
  /** A line of the job of this thing at no price: priced, not added. */
  itemId?: string;
}

export type NoteCode = 'qty' | 'twin' | 'like' | 'closed' | 'drafts' | 'free';

/** Two plates one sign apart («Q12345» / «Q12346», «Q12345» / «Q1245»): one typed by hand wrong. */
export function oneOff(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) return [...a].filter((ch, k) => ch !== b[k]).length === 1;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  for (let k = 0; k < l.length; k++) if (l.slice(0, k) + l.slice(k + 1) === s) return true;
  return false;
}

export interface PlanNote {
  code: NoteCode;
  /** The job the note is about (another job with the same thing, a line of the job). */
  number?: number;
  text?: string;
}

export interface PlanStep {
  invoice: ContractorInvoice;
  kind: StepKind;
  car?: PlanCar;
  /** The car's owner when it is not this customer. */
  owner?: string;
  /** The job it goes on: one of the base, or `new:N` — made for it. */
  jobId?: string;
  number?: number;
  day?: string;
  adds: PlanAdd[];
  /** The lines that are on the job already (the paper's line → the job's line). */
  have: { line: ContractorLine; itemId: string; title: string }[];
  notes: PlanNote[];
  /** What its lines added come to for the customer, with VAT. */
  saleFils: number;
}

/** The sale of the lines added, with VAT (as the customer pays it). */
const saleOf = (adds: PlanAdd[], rateBp: number) =>
  adds.reduce((s, x) => {
    const net = roundFils(x.priceFils * x.line.qty);
    return s + net + vatOf(net, rateBp);
  }, 0);

export interface JobPlan {
  jobId: string;
  /** Made by the import (none in the base yet). */
  fresh: boolean;
  number?: number;
  vehicleId: string;
  /** The day the job is on (a new one — its first paper's). */
  day: string;
  km?: number;
  adds: PlanAdd[];
  /** The invoice: none, issued again with the new lines (a credit note first), or issued (not invoiced yet). */
  invoice: 'none' | 'again' | 'issue';
  /** The day the invoice is issued on. */
  invoiceDay?: string;
  /** Leave it on debt after the invoice (not handed over yet). */
  debt: boolean;
  steps: number[];
}

export interface ImportPlan {
  steps: PlanStep[];
  jobs: JobPlan[];
  /** What the jobs come to (the lines added, with VAT): the sale. */
  addFils: number;
}

export interface PlanInput {
  customerId: string;
  invoices: ContractorInvoice[];
  cars: PlanCar[];
  /** Every job of the cars the papers name (their customers' too). */
  jobs: PlanJob[];
  /** Customers' names (for «another customer's car»). */
  names: Map<string, string>;
  markupBp: number;
  vatRateBp: number;
  /** The days a paper may be off its job's (±). */
  days?: number;
  /** The papers put on before (`OrderItem.fromInvoice`). */
  imported: Set<string>;
  today: string;
}

const DAY = 86_400_000;
const daysBetween = (a: string, b: string) => Math.round(Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / DAY);
const titleOf = (i: PlanItem) => (i.titleEn || i.titleRu || '').trim();
const live = (i: PlanItem) => i.kind !== 'discount' && i.approvalState !== 'cancelled' && i.approvalState !== 'declined';
/** The pieces a line says it is («TIRES 2PCS» × 1 — two). */
const piecesOf = (i: PlanItem) => {
  const m = /\b(\d{1,2})\s*(?:PCS|PIECES?|NOS)\b/i.exec(titleOf(i));
  return m && i.qty === 1 ? Number(m[1]) : i.qty;
};

/** The job's line of the same thing as the paper's line (not one taken already). */
function sameLine(line: ContractorLine, items: PlanItem[], taken: Set<string>): PlanItem | undefined {
  const free = items.filter((i) => live(i) && !taken.has(i.id));
  if (line.topic !== 'other') return free.find((i) => topicOf(titleOf(i)) === line.topic);
  const a = partName(line.name);
  return free.filter((i) => partSimilarity(a, partName(titleOf(i))) >= 0.85)[0];
}

/**
 * A draft elsewhere on the car's jobs whose purchase is this paper's sum (its total, a line's) — the paper put there by
 * hand before, days away (30/11: «TYRE CHANGE» with a paper's total as its purchase, on the car's job twelve days later, not invoiced).
 */
function twinsOf(inv: ContractorInvoice, jobs: PlanJob[]): PlanJob[] {
  const sums = new Set([inv.totalFils, inv.netFils, ...inv.lines.flatMap((l) => (l.qty > 1 ? [l.grossFils, l.netFils] : []))].filter((x) => x > 0));
  return jobs.filter((j) => j.items.some((i) => i.approvalState === 'draft' && i.costPriceFils !== undefined && sums.has(i.costPriceFils)));
}

const fromOf = (inv: ContractorInvoice): PlanAdd['from'] => ({ key: inv.key, no: inv.no, date: inv.date, vendor: inv.vendor });

export function planImport(input: PlanInput): ImportPlan {
  const days = input.days ?? 2;
  const jobs: PlanJob[] = input.jobs.map((j) => ({ ...j, items: [...j.items] }));
  const steps: PlanStep[] = [];
  const plans = new Map<string, JobPlan>();
  const taken = new Map<string, Set<string>>();
  const keys = new Set<string>();
  let fresh = 0;
  const order = input.invoices.map((inv, k) => ({ inv, k })).sort((a, b) => a.inv.date.localeCompare(b.inv.date) || a.k - b.k);
  for (const { inv } of order) {
    const step: PlanStep = { invoice: inv, kind: 'unread', adds: [], have: [], notes: [], saleFils: 0 };
    steps.push(step);
    if (!inv.ok) continue;
    if (input.imported.has(inv.key) || keys.has(inv.key)) {
      step.kind = 'done';
      continue;
    }
    keys.add(inv.key);
    if (!inv.plate) {
      step.kind = 'noplate';
      continue;
    }
    const plate = inv.plate;
    // The plate's number and code; its emirate when the paper says it (a plate of another emirate is another car).
    const byNumber = input.cars.filter(
      (c) => c.plate.number === plate.number && (!plate.code || c.plate.code.toUpperCase() === plate.code.toUpperCase()) && (!plate.emirate || c.plate.emirate === plate.emirate),
    );
    const mine = byNumber.filter((c) => c.customerId === input.customerId);
    // A number alone («18888»): the customer's car of that number, else the only car of the base with it.
    const car = mine.length === 1 ? mine[0] : mine.length === 0 && byNumber.length === 1 ? byNumber[0] : undefined;
    if (!car) {
      step.kind = 'nocar';
      continue;
    }
    step.car = car;
    const carJobs = jobs.filter((j) => j.vehicleId === car.id && j.stage !== 'cancelled');
    const near = carJobs.filter((j) => daysBetween(jobDay(j), inv.date) <= days);
    if (car.customerId !== input.customerId) {
      step.kind = 'other';
      step.owner = input.names.get(car.customerId) ?? '';
      const j = near.sort((a, b) => daysBetween(jobDay(a), inv.date) - daysBetween(jobDay(b), inv.date))[0];
      if (j) (step.jobId = j.id), (step.number = j.number), (step.day = jobDay(j));
      continue;
    }
    const pay = inv.lines.filter((l) => !l.free);
    if (inv.lines.some((l) => l.free)) step.notes.push({ code: 'free', text: inv.lines.filter((l) => l.free).map((l) => l.name).join(', ') });
    // The job: the one of the days that has the paper's things, else the nearest; a new one made for an earlier paper too.
    const fits = (j: PlanJob) => pay.filter((l) => !!sameLine(l, j.items, new Set())).length;
    const job = near.sort((a, b) => fits(b) - fits(a) || daysBetween(jobDay(a), inv.date) - daysBetween(jobDay(b), inv.date) || jobDay(a).localeCompare(jobDay(b)))[0];
    // The same things on another job of these days too — billed twice?
    for (const other of near) if (other !== job && pay.some((l) => topicOf(l.name) !== 'other' && sameLine(l, other.items, new Set()))) step.notes.push({ code: 'twin', number: other.number || undefined });
    if (!job) {
      for (const t of twinsOf(inv, carJobs)) step.notes.push({ code: 'twin', number: t.number });
      // The customer's car of a plate one sign off (typed by hand: «SHJ Q 12346» for «DUBAI Q 12345») with the same things
      // these days — that job, not a new one: to be looked at (30/11: the new job would have billed the tyres twice).
      const like = input.cars
        .filter((c) => c.id !== car.id && c.customerId === input.customerId && oneOff(`${c.plate.code}${c.plate.number}`, `${car.plate.code}${car.plate.number}`))
        .flatMap((c) => jobs.filter((j) => j.vehicleId === c.id && j.stage !== 'cancelled' && daysBetween(jobDay(j), inv.date) <= days && pay.some((l) => l.topic !== 'other' && sameLine(l, j.items, new Set()))).map((j) => ({ c, j })));
      if (like.length) {
        step.kind = 'check';
        for (const { c, j } of like) step.notes.push({ code: 'like', number: j.number, text: [c.plate.emirate, c.plate.code, c.plate.number].filter(Boolean).join(' ') });
        continue;
      }
      const id = `new:${++fresh}`;
      const made: PlanJob = { id, number: 0, vehicleId: car.id, customerId: input.customerId, arrivedAt: undefined, createdAt: `${inv.date}T12:00:00+04:00`, stage: 'diagnostics', items: [], reissue: false, debt: false };
      jobs.push(made);
      step.kind = 'new';
      step.jobId = id;
      step.day = inv.date;
      const plan: JobPlan = { jobId: id, fresh: true, vehicleId: car.id, day: inv.date, km: inv.km, adds: [], invoice: 'issue', invoiceDay: inv.date, debt: true, steps: [] };
      plans.set(id, plan);
      for (const line of pay) {
        const add: PlanAdd = { line, from: fromOf(inv), ...priceOf(line.unitCostFils, input.markupBp) };
        step.adds.push(add);
        plan.adds.push(add);
        made.items.push({ id: `${id}:${made.items.length}`, kind: line.kind, qty: line.qty, unitPriceFils: add.priceFils, approvalState: 'draft', costPriceFils: add.costFils, titleEn: line.name });
      }
      plan.steps.push(steps.length - 1);
      continue;
    }
    step.jobId = job.id;
    step.number = job.number || undefined;
    step.day = jobDay(job);
    const used = taken.get(job.id) ?? new Set<string>();
    taken.set(job.id, used);
    for (const line of pay) {
      const there = sameLine(line, job.items, used);
      if (!there) {
        step.adds.push({ line, from: fromOf(inv), ...priceOf(line.unitCostFils, input.markupBp) });
        continue;
      }
      used.add(there.id);
      if (there.unitPriceFils === 0 && there.approvalState === 'draft') {
        step.adds.push({ line, from: fromOf(inv), ...priceOf(line.unitCostFils, input.markupBp), itemId: there.id });
        continue;
      }
      step.have.push({ line, itemId: there.id, title: titleOf(there) });
      // A part counted by the piece (a tyre, a battery) in another number — and sold for less than the paper's pieces cost
      // (30/11: one tyre billed for two the shop fitted); «TIRE × 1» at the price of both is the garage's way of writing
      // them, a work line («TYRE CHANGE» × 1) is the work's.
      const short = roundFils(there.unitPriceFils * there.qty) < line.grossFils * 0.97;
      if (COUNTED.includes(line.topic) && there.kind === 'part' && piecesOf(there) !== line.qty && short) step.notes.push({ code: 'qty', number: job.number, text: `${titleOf(there)} × ${piecesOf(there)} / ${line.name} × ${line.qty}` });
    }
    const plan =
      plans.get(job.id) ??
      ({ jobId: job.id, fresh: job.id.startsWith('new:'), number: job.number || undefined, vehicleId: car.id, day: jobDay(job), adds: [], invoice: 'none', debt: false, steps: [] } as JobPlan);
    plans.set(job.id, plan);
    plan.steps.push(steps.length - 1);
    plan.adds.push(...step.adds);
    if (job.id.startsWith('new:')) {
      for (const a of step.adds) job.items.push({ id: `${job.id}:${job.items.length}`, kind: a.line.kind, qty: a.line.qty, unitPriceFils: a.priceFils, approvalState: 'draft', costPriceFils: a.costFils, titleEn: a.line.name });
      step.kind = step.adds.length ? 'add' : step.notes.some((n) => n.code === 'qty') ? 'check' : 'have';
      continue;
    }
    // What becomes of its invoice: the lines need one issued again (a credit note first) or a first one; the job still
    // open with drafts of its own — they are not invoiced by an import (lines added, the invoice is the manager's).
    const priced = new Set(step.adds.map((a) => a.itemId).filter(Boolean));
    const othersDraft = job.items.some((i) => i.approvalState === 'draft' && !i.unconfirmed && i.kind !== 'discount' && !priced.has(i.id) && !used.has(i.id));
    const pending = job.items.some((i) => i.approvalState === 'pending');
    const closed = job.stage === 'closed';
    const wants = plan.adds.length > 0 || job.reissue;
    if (wants && closed) {
      step.kind = 'check';
      step.notes.push({ code: 'closed', number: job.number });
      plan.adds = plan.adds.filter((a) => !step.adds.includes(a));
      step.adds = [];
      continue;
    }
    if (wants) {
      if (job.invoiceDay) (plan.invoice = plan.adds.length ? 'again' : 'none'), (plan.invoiceDay = job.invoiceDay);
      else if (othersDraft || pending) {
        plan.invoice = 'none';
        if (!step.notes.some((n) => n.code === 'drafts')) step.notes.push({ code: 'drafts', number: job.number });
      } else (plan.invoice = 'issue'), (plan.invoiceDay = [jobDay(job), inv.date].sort().pop()!);
      if (plan.invoiceDay && plan.invoiceDay > input.today) plan.invoiceDay = input.today;
      plan.debt = plan.invoice !== 'none' && !job.debt && job.stage !== 'delivered';
    }
    step.kind = step.adds.length || (job.reissue && plan.invoice !== 'none') ? 'add' : step.notes.some((n) => n.code === 'qty') ? 'check' : 'have';
  }
  const jobsOut = [...plans.values()].filter((p) => p.fresh || p.adds.length || p.invoice !== 'none');
  for (const s of steps) s.saleFils = saleOf(s.adds, input.vatRateBp);
  return { steps, jobs: jobsOut, addFils: jobsOut.reduce((a, p) => a + saleOf(p.adds, input.vatRateBp), 0) };
}
