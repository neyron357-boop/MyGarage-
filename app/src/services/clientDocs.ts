import { db, uid, whereAnyOf } from '../db/db';
import { docKindsOfJob, docsOrder, docTitle, nextDocKind, type DocWho } from '../domain/clientDocs';
import { nowIso } from '../domain/dates';
import { byPosition } from '../domain/items';
import { hasPlate, plateSearchKey } from '../domain/plates';
import type { ClientDoc, ClientDocKind, Customer, Media, Order, Vehicle } from '../domain/types';
import { AppError } from './errors';
import { addMedia, putBackMedia, takeMedia, type RemovedMedia } from './media';

/*
 * A customer's documents the garage keeps (v1.101, the owner's note №99: «модуль документы клиента для хранения, чтобы потом можно
 * было легко найти, разные документы, например делаем за клиента пассинг или страховку и т.д.»). The only place that writes
 * `clientDocs`: a document kept for a customer (its car, the job it was done in), its files — photos (a paper: its scan made as a
 * receipt's is, a copy to print) and PDFs as they came — `media` owner `clientDoc`; taken off and back with «Отменить». Nothing
 * here goes to the customer or to WhatsApp. Rules — domain/clientDocs.ts.
 */

/** The slot of a document's files (a photo of it is a paper — services/paperScan.ts `paperKindOf`). */
export const DOC_SLOT = 'clientDoc';

const live = (d: ClientDoc | undefined): d is ClientDoc => !!d && !d.goneAt;

/** A document with what it is shown and found by: its car, its customer, its job, its files (oldest first). */
export interface DocRow {
  d: ClientDoc;
  vehicle?: Vehicle;
  customer?: Customer;
  order?: Pick<Order, 'id' | 'number'>;
  files: Media[];
  who: DocWho;
}

const whoOf = (vehicle?: Vehicle, customer?: Customer, order?: Pick<Order, 'number'>): DocWho => ({
  ...(vehicle && hasPlate(vehicle.plate) ? { plateKey: plateSearchKey(vehicle.plate) } : {}),
  ...(vehicle ? { car: [vehicle.make, vehicle.model].filter(Boolean).join(' ') } : {}),
  ...(customer ? { name: customer.name, company: customer.companyName, phones: [customer.phone, customer.whatsapp].filter((p): p is string => !!p) } : {}),
  ...(order?.number ? { job: order.number } : {}),
});

/** Documents with their cars, customers, jobs and files — as the lists show them. */
async function rowsOf(docs: ClientDoc[], vehicleId?: string): Promise<DocRow[]> {
  const list = docs.filter(live);
  if (!list.length) return [];
  const ids = (k: 'vehicleId' | 'customerId' | 'orderId') => [...new Set(list.flatMap((d) => (d[k] ? [d[k]!] : [])))];
  const [vehicles, customers, orders, media] = await Promise.all([
    db.vehicles.bulkGet(ids('vehicleId')),
    db.customers.bulkGet(ids('customerId')),
    db.orders.bulkGet(ids('orderId')),
    whereAnyOf(db.media, 'ownerId', list.map((d) => d.id)),
  ]);
  const vById = new Map(vehicles.filter((v): v is Vehicle => !!v).map((v) => [v.id, v]));
  const cById = new Map(customers.filter((c): c is Customer => !!c).map((c) => [c.id, c]));
  const oById = new Map(orders.filter((o): o is Order => !!o).map((o) => [o.id, o]));
  const files = new Map<string, Media[]>();
  for (const m of [...media].sort((a, b) => a.createdAt.localeCompare(b.createdAt)))
    if (m.ownerType === 'clientDoc' && (m.kind === 'photo' || m.kind === 'pdf')) files.set(m.ownerId, [...(files.get(m.ownerId) ?? []), m]);
  return docsOrder(
    list.map((d) => {
      const vehicle = d.vehicleId ? vById.get(d.vehicleId) : undefined;
      const customer = d.customerId ? cById.get(d.customerId) : undefined;
      const o = d.orderId ? oById.get(d.orderId) : undefined;
      return { d, vehicle, customer, ...(o ? { order: { id: o.id, number: o.number } } : {}), files: files.get(d.id) ?? [], who: whoOf(vehicle, customer, o) };
    }),
    vehicleId,
  );
}

/** Every document kept («Документы клиентов»), the newest first. */
export async function loadDocs(): Promise<DocRow[]> {
  return rowsOf(await db.clientDocs.toArray());
}

/**
 * The documents of a customer and of a car — of a customer: all theirs (the car asked about first); of a car alone: its own (a car
 * changes hands: its documents stay with it).
 */
export async function docsOf(of: { customerId?: string; vehicleId?: string }): Promise<DocRow[]> {
  const [mine, car] = await Promise.all([
    of.customerId ? db.clientDocs.where('customerId').equals(of.customerId).toArray() : Promise.resolve([] as ClientDoc[]),
    of.vehicleId ? db.clientDocs.where('vehicleId').equals(of.vehicleId).toArray() : Promise.resolve([] as ClientDoc[]),
  ]);
  const byId = new Map([...mine, ...car].map((d) => [d.id, d]));
  return rowsOf([...byId.values()], of.vehicleId);
}

/** One document with its car, customer, job and files (none — not kept, or taken off). */
export async function docById(id: string): Promise<DocRow | undefined> {
  const d = await db.clientDocs.get(id);
  return live(d) ? (await rowsOf([d]))[0] : undefined;
}

/** What a new document on a job is: the first its lines say that it has none of yet (a passing, an insurance…), else «другое». */
export async function kindForJob(orderId: string): Promise<ClientDocKind> {
  const [items, docs] = await Promise.all([db.items.where('orderId').equals(orderId).toArray(), db.clientDocs.where('orderId').equals(orderId).toArray()]);
  // in the job's own order of lines (by the key they come in any)
  return nextDocKind([...items].sort(byPosition), docs);
}

/** Does a job's work say the garage does a document for the customer (its tile is offered first then). */
export async function jobDoesDocs(orderId: string): Promise<boolean> {
  return docKindsOfJob(await db.items.where('orderId').equals(orderId).toArray()).length > 0;
}

/* ---------- Writing ---------- */

/** What the document's sheet keeps: whose, its kind, its words, its day, its files added and taken off. */
export interface DocInput {
  /** The document (none — a new one). */
  id?: string;
  customerId?: string;
  vehicleId?: string;
  orderId?: string;
  kind: ClientDocKind;
  title?: string;
  until?: string;
  add: Blob[];
  drop: string[];
}

/** What a «Сохранить» did — for «Отменить» (`undoKeepDoc`). */
export interface KeepDocDone {
  id: string;
  /** The document before (none — made by this save: «Отменить» takes it away). */
  before?: ClientDoc;
  added: string[];
  removed: RemovedMedia[];
}

/** The sheet's «Сохранить»: the document made or changed, its files kept (a file that cannot be kept is passed over). */
export async function keepDoc(input: DocInput): Promise<KeepDocDone> {
  const cur = input.id ? await db.clientDocs.get(input.id) : undefined;
  if (input.id && !live(cur)) throw new AppError('err.notFound');
  if (!input.customerId && !input.vehicleId && !cur?.customerId && !cur?.vehicleId) throw new AppError('err.notFound');
  const title = docTitle(input.title);
  const until = /^\d{4}-\d{2}-\d{2}$/.test(input.until ?? '') ? input.until : undefined;
  const base: ClientDoc = cur ? { ...cur, updatedAt: nowIso() } : { id: uid(), kind: input.kind, createdAt: nowIso() };
  const next: ClientDoc = { ...base, kind: input.kind };
  for (const k of ['customerId', 'vehicleId', 'orderId'] as const) {
    const v = input[k] ?? (cur ? cur[k] : undefined);
    if (v) next[k] = v;
    else delete next[k];
  }
  if (title) next.title = title;
  else delete next.title;
  if (until) next.until = until;
  else delete next.until;
  await db.clientDocs.put(next);
  const added: string[] = [];
  for (const file of input.add) {
    try {
      added.push((await addMedia({ ownerType: 'clientDoc', ownerId: next.id, slot: DOC_SLOT, file, name: file instanceof File ? file.name : undefined })).id);
    } catch {
      // a file the device cannot keep: the rest still go
    }
  }
  const removed: RemovedMedia[] = [];
  for (const id of input.drop) {
    const r = await takeMedia(id).catch(() => undefined);
    if (r) removed.push(r);
  }
  return { id: next.id, before: cur ? { ...cur } : undefined, added, removed };
}

/** «Отменить» after «Сохранить»: the document as it was (one made by it — gone), its files as they were. */
export async function undoKeepDoc(done: KeepDocDone): Promise<void> {
  for (const id of done.added) await takeMedia(id).catch(() => undefined);
  for (const r of done.removed) await putBackMedia(r);
  if (done.before) await db.clientDocs.put(done.before);
  else await db.clientDocs.delete(done.id);
}

/** A document taken off (with «Отменить» — `restoreDoc`): out of every list, its files kept with it. */
export async function removeDoc(id: string): Promise<void> {
  await db.clientDocs.update(id, { goneAt: nowIso() });
}
export async function restoreDoc(id: string): Promise<void> {
  const cur = await db.clientDocs.get(id);
  if (!cur) return;
  const { goneAt: _gone, ...rest } = cur;
  await db.clientDocs.put(rest);
}
