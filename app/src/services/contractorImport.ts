import { db } from '../db/db';
import { muteLocalWrites } from '../db/syncHooks';
import { contractorInvoiceOf, planImport, type ContractorInvoice, type ImportPlan, type JobPlan, type PlanCar, type PlanJob } from '../domain/contractorImport';
import { addDays, dubaiDate, nowIso } from '../domain/dates';
import { activeInvoice, reissueDue } from '../domain/invoice';
import { notDraft } from '../domain/lineGroups';
import type { ReceiptRead } from '../domain/receipt';
import type { OrderItem } from '../domain/types';
import { aiOn, askAi } from './ai';
import { AppError } from './errors';
import { addItem, updateItem } from './estimate';
import { amendInvoice, canLeaveOnDebt, leaveOnDebt } from './flow';
import { setJobMileage } from './mileage';
import { quickInvoice } from './money';
import { bundleAmountDue, createOrder, loadOrderBundle } from './orders';
import { loadPdfjs } from './pdfText';
import { knownSeller, picture } from './receipts';
import { getSettings } from './settings';

/*
 * A contractor's invoices put on a customer's jobs (v1.18; the rules — domain/contractorImport.ts): the PDFs (or photos)
 * cut into pages, each page read by the garage's AI as any supplier's paper (`/api/ai/receipt`, three at a time; a page read
 * before is the server's answer kept — no tokens), the plan made of the base, and — on the manager's tap — written by the
 * app's own steps: a job (`createOrder` on the paper's day), its lines (`addItem` / `updateItem`), its invoice
 * (`amendInvoice` + `quickInvoice` on its day), the car left on debt (`leaveOnDebt`). Nothing of the WhatsApp's news: it is
 * past paperwork (`muteLocalWrites`).
 */

export interface PickedPage {
  file: string;
  page: number;
  blob: Blob;
}

/** The longer side a page is read at: a scanned A4's small print stays legible (a few hundred KB). */
const SIDE = 2000;

/** The picked files as pages: a PDF's each drawn as a picture, a photo as it is. */
export async function pagesOf(files: File[], onPage?: (n: number) => void): Promise<PickedPage[]> {
  const out: PickedPage[] = [];
  for (const f of files) {
    const pdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
    if (!pdf) {
      if (f.type.startsWith('image/')) out.push({ file: f.name, page: 1, blob: f }), onPage?.(out.length);
      continue;
    }
    const pdfjs = await loadPdfjs();
    const task = pdfjs.getDocument({ data: new Uint8Array(await f.arrayBuffer()) });
    const doc = await task.promise;
    try {
      for (let n = 1; n <= doc.numPages; n++) {
        const pg = await doc.getPage(n);
        const one = pg.getViewport({ scale: 1 });
        const viewport = pg.getViewport({ scale: SIDE / Math.max(one.width, one.height) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        await pg.render({ canvas, viewport }).promise;
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
        canvas.width = canvas.height = 0;
        if (blob) out.push({ file: f.name, page: n, blob });
        onPage?.(out.length);
      }
    } finally {
      void task.destroy();
    }
  }
  return out;
}

/** Each page read by the garage's AI (three at a time), as the garage takes it. */
export async function readContractorPages(pages: PickedPage[], onRead?: (done: number) => void): Promise<ContractorInvoice[]> {
  if (!aiOn()) throw new AppError('contractor.noAi');
  const out: ContractorInvoice[] = new Array(pages.length);
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < pages.length) {
      const k = next++;
      const p = pages[k];
      try {
        const read = await askAi<ReceiptRead>('receipt', { image: await picture(p.blob, SIDE) }, `contractor:${k}`, 120_000);
        out[k] = contractorInvoiceOf(read ?? {}, { file: p.file, page: p.page });
      } catch {
        out[k] = { file: p.file, page: p.page, no: '', date: '', vendor: '', key: '', lines: [], netFils: 0, vatFils: 0, totalFils: 0, ok: false, why: 'unread' };
      }
      onRead?.(++done);
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return out;
}

/** The plan of the papers for this customer, from the base as it is now. */
export async function planContractorImport(customerId: string, invoices: ContractorInvoice[], markupBp: number): Promise<ImportPlan> {
  const [vehicles, customers, settings, marked] = await Promise.all([db.vehicles.toArray(), db.customers.toArray(), getSettings(), db.items.filter((i) => !!i.fromInvoice).toArray()]);
  const numbers = new Set(invoices.map((i) => i.plate?.number).filter(Boolean));
  // The cars of the papers' plates, and all of this customer's (a plate typed one sign off is one of them).
  const cars: PlanCar[] = vehicles
    .filter((v) => numbers.has(v.plate.number) || v.customerId === customerId)
    .map((v) => ({ id: v.id, plate: { emirate: v.plate.emirate, code: v.plate.code, number: v.plate.number }, make: v.make, model: v.model, customerId: v.customerId }));
  const orders = cars.length ? await db.orders.where('vehicleId').anyOf(cars.map((c) => c.id)).toArray() : [];
  const jobs: PlanJob[] = await Promise.all(
    orders.map(async (o) => {
      const [items, invs, debts] = await Promise.all([db.items.where('orderId').equals(o.id).toArray(), db.invoices.where('orderId').equals(o.id).toArray(), db.debts.where('orderId').equals(o.id).toArray()]);
      const inv = activeInvoice(invs);
      return {
        id: o.id,
        number: o.number,
        vehicleId: o.vehicleId,
        customerId: o.customerId,
        arrivedAt: o.arrivedAt,
        createdAt: o.createdAt,
        stage: o.stage,
        // (v1.108: not the manager's draft — a paper's line is the job's)
        items: notDraft(o, items),
        invoiceDay: inv ? dubaiDate(inv.issuedAt) : undefined,
        reissue: reissueDue(invs),
        debt: debts.some((d) => d.status === 'open'),
      };
    }),
  );
  return planImport({
    customerId,
    invoices,
    cars,
    jobs,
    names: new Map(customers.map((c) => [c.id, (c.type === 'company' && c.companyName) || c.name || c.phone || ''])),
    markupBp,
    vatRateBp: settings.vatRateBp,
    imported: new Set(marked.map((i) => i.fromInvoice!.key)),
    today: dubaiDate(),
  });
}

export interface ImportDone {
  jobId?: string;
  number?: number;
  fresh: boolean;
  /** The invoice in force after it. */
  invoice?: { number: string; totalFils: number };
  error?: string;
}

/**
 * The plan written, job by job (an error on one does not stop the others): `signature` — the picture the debts are
 * signed with (the import's own: «on account», not the customer's hand).
 */
export async function applyContractorImport(customerId: string, plan: ImportPlan, opts: { signature: Blob; onJob?: (done: number) => void }): Promise<ImportDone[]> {
  const out: ImportDone[] = [];
  const sellers = new Map<string, string | undefined>();
  const sellerOf = async (inv: ContractorInvoice) => {
    if (!sellers.has(inv.key.split('#')[0])) sellers.set(inv.key.split('#')[0], (await knownSeller({ vendor: inv.vendor, vendorTrn: inv.vendorTrn, vendorPhone: inv.vendorPhone, kind: 'service' }))?.id);
    return sellers.get(inv.key.split('#')[0]);
  };
  const today = dubaiDate();
  const jobs = [...plan.jobs].sort((a, b) => a.day.localeCompare(b.day));
  for (const job of jobs) {
    try {
      out.push(await muteLocalWrites(() => applyJob(customerId, job, plan, sellerOf, opts.signature, today)));
    } catch (e) {
      out.push({ jobId: job.fresh ? undefined : job.jobId, number: job.number, fresh: job.fresh, error: e instanceof AppError ? e.code : String((e as Error)?.message ?? e) });
    }
    opts.onJob?.(out.length);
  }
  return out;
}

async function applyJob(customerId: string, job: JobPlan, plan: ImportPlan, sellerOf: (inv: ContractorInvoice) => Promise<string | undefined>, signature: Blob, today: string): Promise<ImportDone> {
  let orderId = job.jobId;
  if (job.fresh) {
    const o = await createOrder({ customerId, vehicleId: job.vehicleId, complaint: '', arrivedNow: true, day: job.day });
    orderId = o.id;
    if (job.km) await setJobMileage(o.id, job.km).catch(() => undefined);
  } else if (job.invoice === 'again') await amendInvoice(orderId);
  const invoiceOf = (key: string) => plan.steps.find((s) => s.invoice.key === key)!.invoice;
  for (const a of job.adds) {
    const supplierId = await sellerOf(invoiceOf(a.from.key));
    const line: Partial<OrderItem> = {
      qty: a.line.qty,
      unitPriceFils: a.priceFils,
      // The purchase with VAT (the owner's word): a part's VAT is in it — none added on top (`itemCostPaid`).
      costPriceFils: a.costFils,
      ...(a.line.kind === 'part' ? { purchaseVatFils: 0 } : {}),
      ...(supplierId ? { supplierId } : {}),
      fromInvoice: a.from,
    };
    if (a.itemId) await updateItem(a.itemId, line);
    else await addItem(orderId, { kind: a.line.kind, block: 'A', titleEn: a.line.name, ...line });
  }
  if (job.invoice !== 'none') await quickInvoice(orderId, { day: job.invoiceDay && job.invoiceDay <= today ? job.invoiceDay : today });
  let b = await loadOrderBundle(orderId);
  if (job.debt && b && canLeaveOnDebt(b)) {
    await leaveOnDebt(orderId, { amountFils: bundleAmountDue(b), dueDate: dubaiDate(addDays(nowIso(), 7)), signature });
    b = await loadOrderBundle(orderId);
  }
  const inv = b ? activeInvoice(b.invoices) : undefined;
  return { jobId: orderId, number: b?.order.number, fresh: job.fresh, invoice: inv ? { number: inv.number, totalFils: inv.totalFils } : undefined };
}
