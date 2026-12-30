import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import type { ScanDiag } from '../domain/types';
import { setJobMileage } from './mileage';
import { checkIn } from './orders';
import { jobDiags, linkDiag, loadDiag, loadDiags, loadScanner, saveScannerPrefs, scanDiagPdf, settleScanDiags, undoLink } from './scanDiags';
import { ensureSeed } from './seed';

/*
 * v1.102 — the LAUNCH scanner's diagnostics in the garage, on made-up sessions (the garage's real databases never enter the repo):
 * linked by VIN to the car's one open job, history only to the car, an unknown VIN a draft (no customer made up), a choice by hand
 * with «Отменить», the mileage written only when asked for and in a known unit.
 */

const fontDir = decodeURIComponent(new URL('../pdf/fonts/', import.meta.url).pathname).replace(/^\/([A-Z]:)/, '$1');
vi.mock('../pdf/fonts/Tinos-Regular.ttf?url', () => ({ default: fontDir + 'Tinos-Regular.ttf' }));
vi.mock('../pdf/fonts/Tinos-Bold.ttf?url', () => ({ default: fontDir + 'Tinos-Bold.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Regular.ttf?url', () => ({ default: fontDir + 'MarkaziText-Regular.ttf' }));
vi.mock('../pdf/fonts/MarkaziText-Bold.ttf?url', () => ({ default: fontDir + 'MarkaziText-Bold.ttf' }));

async function pdfText(blob: Blob): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  const doc = await task.promise;
  const parts: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) for (const it of (await (await doc.getPage(p)).getTextContent()).items) if ('str' in it) parts.push(it.str);
  await task.destroy();
  return parts.join(' ');
}

const VIN = 'JN1AB0000AB000001';
const now = new Date();
const diag = (p: Partial<ScanDiag> = {}): ScanDiag => ({
  id: 'sd_' + uid(),
  key: 'sn:1:' + uid(),
  hash: 'b'.repeat(64),
  vid: 1,
  sn: '1',
  startedRaw: 'today',
  startedAt: new Date(now.getTime() - 60_000).toISOString(),
  receivedAt: now.toISOString(),
  firstReceivedAt: now.toISOString(),
  vin: VIN,
  vehicle: { make: 'NISSAN', model: 'ALTIMA', mileage: '120500' },
  vinInfo: null,
  systems: [{ id: 1, name: 'Engine', nameId: 'ECM' }],
  dtcs: [{ id: 1, systemId: 1, code: 'P0300', description: 'Misfire', status: 'CRNT' }],
  ...p,
});

beforeEach(async () => {
  db.close();
  setDb(new GarageDB('test-' + uid()));
  await ensureSeed();
});

describe('v1.102: scanner diagnostics', () => {
  it('a fresh one goes to the car’s only open job; history only to the car; an unknown VIN is a draft', async () => {
    const order = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '12345' }, make: 'Nissan', model: 'Altima', name: 'Scan Test', phone: '050 111 2233', docLanguage: 'en', complaint: '', arrivedNow: true, vin: VIN });
    const fresh = diag();
    const old = diag({ startedAt: '2025-01-01T10:00:00+04:00' });
    const stranger = diag({ vin: 'WDB0000000A000002' });
    const customers = await db.customers.count();
    await db.scanDiags.bulkPut([fresh, old, stranger]);
    expect(await settleScanDiags()).toBe(3);
    expect(await db.scanLinks.get(fresh.id)).toMatchObject({ orderId: order.id, by: 'auto' });
    const h = await db.scanLinks.get(old.id);
    expect(h?.orderId).toBeUndefined();
    expect(h?.vehicleId).toBe(order.vehicleId);
    expect(await db.scanLinks.get(stranger.id)).toMatchObject({ newCar: true });
    expect(await db.customers.count()).toBe(customers);
    expect((await db.orders.get(order.id))?.mileageKm).toBeUndefined();
    expect(await settleScanDiags()).toBe(0);
    const rows = await loadDiags();
    expect(rows.find((r) => r.d.id === fresh.id)?.job?.id).toBe(order.id);
  });

  it('v1.140 (№36): «Новая машина» of before finds its car when it is in the base; no job made; a link by hand stands', async () => {
    const d = diag();
    const mine = diag({ startedAt: new Date(Date.now() - 60_000).toISOString() });
    await db.scanDiags.bulkPut([d, mine]);
    expect(await settleScanDiags()).toBe(2);
    expect(await db.scanLinks.get(d.id)).toMatchObject({ newCar: true });
    await db.scanLinks.update(mine.id, { by: 'hand' });
    const order = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '32345' }, make: 'Nissan', model: 'Altima', name: 'Scan Test', phone: '050 111 2255', docLanguage: 'en', complaint: '', arrivedNow: true, vin: VIN });
    const jobs = await db.orders.count();
    expect(await settleScanDiags()).toBe(1);
    const link = await db.scanLinks.get(d.id);
    expect(link).toMatchObject({ vehicleId: order.vehicleId, by: 'auto' });
    expect(link?.newCar).toBeUndefined();
    expect(await db.scanLinks.get(mine.id)).toMatchObject({ newCar: true, by: 'hand' });
    expect(await db.orders.count()).toBe(jobs);
    expect(await settleScanDiags()).toBe(0);
  });

  it('a link by hand, undone; the mileage in a known unit', async () => {
    const order = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '22345' }, make: 'Nissan', model: 'Altima', name: 'Scan Test', phone: '050 111 2244', docLanguage: 'en', complaint: '', arrivedNow: true, vin: VIN });
    await saveScannerPrefs({ autoMileage: true, unit: 'km' });
    const d = diag();
    await db.scanDiags.put(d);
    await settleScanDiags();
    expect((await db.orders.get(order.id))?.mileageKm).toBe(120500);
    const was = await linkDiag(d.id, { vehicleId: order.vehicleId });
    expect((await loadDiag(d.id))?.row.link?.orderId).toBeUndefined();
    // (v1.115) the mileage it wrote leaves with it — and comes back with «Отменить»
    expect((await db.orders.get(order.id))?.mileageKm).toBeUndefined();
    await undoLink(d.id, was);
    expect((await db.scanLinks.get(d.id))?.orderId).toBe(order.id);
    expect((await db.orders.get(order.id))?.mileageKm).toBe(120500);
    expect(await loadDiag('sd_none')).toBeNull();
  });

  // v1.115 (the owner's note №133): «не спрашивать, а сразу добавить»
  it('the mileage goes to the job by itself: linked by the app or by hand, once; the job’s own is never touched', async () => {
    const car = { make: 'Nissan', model: 'Altima', name: 'Scan Test', phone: '050 111 2266', docLanguage: 'en' as const, complaint: '', arrivedNow: true };
    const order = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '42345' }, ...car, vin: VIN });
    await saveScannerPrefs({ unit: 'km' }); // nothing said of the switch: it writes
    const km = async (id: string) => (await db.orders.get(id))?.mileageKm;
    const [a, b, c] = [diag({ startedAt: new Date(now.getTime() - 7_200_000).toISOString() }), diag({ vehicle: { make: 'NISSAN', model: 'ALTIMA', mileage: '120512' } }), diag({ vehicle: { make: 'NISSAN', model: 'ALTIMA', mileage: '119000' } })];
    await db.scanDiags.bulkPut([b, a]);
    await settleScanDiags();
    expect(await km(order.id)).toBe(120512); // the later scan of the visit, higher
    await db.scanDiags.put(c);
    await settleScanDiags();
    expect(await km(order.id)).toBe(120512); // never lowered
    // A session put on another job by hand: its mileage goes off this one (back to the earlier scan's) and onto that one.
    const other = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '52345' }, ...car, phone: '050 111 2277' });
    const was = await linkDiag(b.id, { orderId: other.id });
    expect([await km(order.id), await km(other.id)]).toEqual([120500, 120512]);
    await undoLink(b.id, was);
    expect([await km(order.id), await km(other.id)]).toEqual([120512, undefined]);
    // The job's own mileage stays — looked at once, not written later when it is taken off.
    const typed = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '62345' }, ...car, phone: '050 111 2288' });
    await setJobMileage(typed.id, 120000);
    await linkDiag(c.id, { orderId: typed.id });
    expect(await km(typed.id)).toBe(120000);
    expect(await db.scanLinks.get(c.id)).toMatchObject({ orderId: typed.id, mileageKept: true });
    await setJobMileage(typed.id, undefined);
    await settleScanDiags();
    expect(await km(typed.id)).toBeUndefined();
  });

  const visit = (over: Partial<Parameters<typeof checkIn>[0]> = {}) => checkIn({ plate: { emirate: 'DXB', code: 'K', number: '12345' }, make: 'Nissan', model: 'Altima', name: 'Scan Test', phone: '050 111 2233', docLanguage: 'en', complaint: '', arrivedNow: true, vin: VIN, ...over });
  const kmOf = async (id: string) => (await db.orders.get(id))!.mileageKm;
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();

  it('an old scan put on today’s job for its parts leaves the mileage at its own visit, and does not say it of today', async () => {
    await saveScannerPrefs({ unit: 'km' });
    const a = await visit();
    await db.orders.update(a.id, { arrivedAt: ago(20), createdAt: ago(20) });
    const old = diag({ id: 'sd_old', vehicle: { make: 'NISSAN', model: 'ALTIMA', mileage: '118000' }, startedAt: ago(20), firstReceivedAt: ago(20), receivedAt: ago(20) });
    await db.scanDiags.put(old);
    await settleScanDiags();
    expect(await kmOf(a.id)).toBe(118_000);
    await db.orders.update(a.id, { stage: 'closed', closedAt: ago(18) });
    const b = await visit({ vehicleId: a.vehicleId });
    const was = await linkDiag('sd_old', { orderId: b.id });
    await settleScanDiags();
    expect([await kmOf(a.id), await kmOf(b.id)]).toEqual([118_000, undefined]);
    await undoLink('sd_old', was);
    expect([await kmOf(a.id), await kmOf(b.id), (await db.scanLinks.get('sd_old'))!.orderId]).toEqual([118_000, undefined, a.id]);
  });

  it('the same job picked again, several scans of one job: what is left is what its scans still say', async () => {
    await saveScannerPrefs({ unit: 'km' });
    const a = await visit();
    const b = await visit({ vehicleId: a.vehicleId });
    const scan = async (id: string, km: string) => {
      await db.scanDiags.put(diag({ id, vehicle: { make: 'NISSAN', model: 'ALTIMA', mileage: km } }));
      await linkDiag(id, { orderId: a.id });
    };
    await scan('sd_1', '120500');
    await linkDiag('sd_1', { orderId: a.id });
    await linkDiag('sd_1', { orderId: b.id });
    expect([await kmOf(a.id), await kmOf(b.id)]).toEqual([undefined, 120_500]);
    await linkDiag('sd_1', { orderId: a.id });
    // A higher one takes over; the lower gone, then the higher: nothing of either is left.
    await scan('sd_2', '120512');
    expect(await kmOf(a.id)).toBe(120_512);
    await linkDiag('sd_1', {});
    expect(await kmOf(a.id)).toBe(120_512);
    await linkDiag('sd_2', {});
    expect(await kmOf(a.id)).toBeUndefined();
    // Two of one mileage (before and after the repair): one gone — the other still says it. And back by «Отменить».
    await scan('sd_3', '120600');
    await scan('sd_4', '120600');
    const was = await linkDiag('sd_3', {});
    expect(await kmOf(a.id)).toBe(120_600);
    await linkDiag('sd_4', {});
    expect(await kmOf(a.id)).toBeUndefined();
    await undoLink('sd_3', was);
    expect(await kmOf(a.id)).toBe(120_600);
  });

  it('a mileage no car can have does not hold the others', async () => {
    await saveScannerPrefs({ unit: 'mi' });
    const a = await visit();
    await db.scanDiags.bulkPut([diag({ id: 'sd_bad', vehicle: { make: 'NISSAN', model: 'ALTIMA', mileage: '1677721' }, startedAt: ago(0.1) }), diag({ id: 'sd_good', vehicle: { make: 'NISSAN', model: 'ALTIMA', mileage: '50000' } })]);
    await settleScanDiags();
    await settleScanDiags();
    expect(await kmOf(a.id)).toBe(80_467);
  });

  it('switched off, or the unit not known — nothing is written', async () => {
    const order = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '72345' }, make: 'Nissan', model: 'Altima', name: 'Scan Test', phone: '050 111 2299', docLanguage: 'en', complaint: '', arrivedNow: true, vin: VIN });
    await db.scanDiags.put(diag());
    await settleScanDiags();
    expect((await db.orders.get(order.id))?.mileageKm).toBeUndefined();
    await saveScannerPrefs({ unit: 'km', autoMileage: false });
    await settleScanDiags();
    expect((await db.orders.get(order.id))?.mileageKm).toBeUndefined();
    // …switched on: the sessions already on their jobs too
    await saveScannerPrefs({ autoMileage: true });
    await settleScanDiags();
    expect((await db.orders.get(order.id))?.mileageKm).toBe(120500);
  });

  it('the PDF: the car, the VIN, each unit and its codes as LAUNCH wrote them', async () => {
    const d = diag({ systems: [{ id: 1, name: 'Engine', nameId: 'ECM' }, { id: 2, name: 'ABS', nameId: 'ABS' }], dtcs: [{ id: 1, systemId: 1, code: 'P0300', description: 'Misfire', status: 'CRNT' }, { id: 2, systemId: 9, code: 'U0100', description: 'Lost comm', status: '0', unknownSystem: true }] });
    await db.scanDiags.put(d);
    const f = await scanDiagPdf(d.id);
    const text = await pdfText(f!.blob);
    for (const w of ['Fault codes', 'Units checked', VIN, 'NISSAN', 'Engine', 'P0300', 'Misfire', 'CRNT', 'ABS', 'no codes', 'Unknown system', 'U0100', '120500']) expect(text).toContain(w);
  }, 30_000);

  it('v1.103: a job’s sessions newest first; the scanner heard last', async () => {
    const order = await checkIn({ plate: { emirate: 'DXB', code: 'K', number: '32345' }, make: 'Nissan', model: 'Altima', name: 'Scan Test', phone: '050 111 2255', docLanguage: 'en', complaint: '', arrivedNow: true, vin: VIN });
    const a = diag({ startedAt: new Date(now.getTime() - 3_600_000).toISOString() });
    const b = diag();
    await db.scanDiags.bulkPut([a, b]);
    await settleScanDiags();
    expect(await jobDiags(order.id)).toEqual([b.id, a.id]);
    expect(await jobDiags('')).toEqual([]);
    await db.scanners.bulkPut([{ id: 'x', lastSeenAt: '2026-12-01T10:00:00Z' }, { id: 'y', lastSeenAt: '2026-12-02T10:00:00Z' }]);
    expect((await loadScanner())?.id).toBe('y');
  });
});
