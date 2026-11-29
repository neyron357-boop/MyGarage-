import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { paperPhones, waCandidates, waTarget, waToCheck } from '../domain/supplierWa';
import type { Supplier } from '../domain/types';
import { createCustomer } from './customers';
import { addItem } from './estimate';
import { checkIn } from './orders';
import { saveSupplier } from './parts';
import { ensureSeed } from './seed';
import { recheckSupplierWa, resolveSupplierWa, setSupplierWa } from './supplierWa';
import { askSuppliers } from './waAsk';
import type { OutItem } from './waOutbox';
import { refreshWa, setWaTransport, type WaCallInit } from './whatsapp';

/*
 * v1.08 — a supplier's working WhatsApp: its numbers in order, WhatsApp asked (played here), the one on it kept; none — its
 * invoices' numbers; a request goes to the working number, or is not sent and said so. Every number here is made up.
 */

const NOW = Date.parse('2026-11-29T10:00:00.000Z');
const ON_WA = new Set(['971501112233', '971503334455', '971509990000']);
let asked: string[] = [];
let out: OutItem[] = [];

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  asked = [];
  out = [];
  setWaTransport(async (path: string, init: WaCallInit) => {
    if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 0, unread: 0 };
    if (path === 'chats') return { chats: [], total: 0, unread: 0 };
    if (path === 'number') {
      const p = init.query!.phone;
      asked.push(p);
      return { ok: ON_WA.has(p), chat: ON_WA.has(p) ? `${p}@c.us` : '' };
    }
    if (path === 'outbox') {
      const items = (init.body as { items: OutItem[] }).items;
      out.push(...items);
      return { items: items.map((x) => ({ key: x.key, state: 'queued' })) };
    }
    throw new Error(`not played: ${path}`);
  });
  await refreshWa();
});

describe('v1.08: which numbers, in which order, and which one a message goes to', () => {
  it('its WhatsApp, then the main phone and the invoices’ numbers — mobiles before landlines, each once', () => {
    const s = { phone: '+97165551234', phones: ['+971501112233', '+97165551234', '+97142223333'] } as Supplier;
    expect(waCandidates(s)).toEqual(['+971501112233', '+97165551234', '+97142223333']);
    expect(waCandidates({ ...s, whatsapp: '+971509990000' } as Supplier)[0]).toBe('+971509990000');
  });
  it('not asked — not known; one on WhatsApp — that one; all of them not — none; set by hand — that one, no check', () => {
    const s = { phone: '+97165551234', phones: ['+971501112233'] } as Supplier;
    expect(waTarget(s, NOW).state).toBe('unknown');
    expect(waToCheck(s, NOW)).toEqual(['+971501112233', '+97165551234']);
    const at = new Date(NOW).toISOString();
    expect(waTarget({ ...s, waChecks: { '+971501112233': { ok: true, at } } } as Supplier, NOW)).toEqual({ state: 'ok', to: '+971501112233' });
    expect(waTarget({ ...s, waChecks: { '+971501112233': { ok: false, at }, '+97165551234': { ok: false, at } } } as Supplier, NOW).state).toBe('none');
    // a no is asked again after two weeks
    const old = new Date(NOW - 15 * 86_400_000).toISOString();
    expect(waTarget({ ...s, waChecks: { '+971501112233': { ok: false, at: old }, '+97165551234': { ok: false, at } } } as Supplier, NOW).state).toBe('unknown');
    expect(waTarget({ ...s, whatsapp: '+971507770000', waBy: 'hand' } as Supplier, NOW)).toEqual({ state: 'ok', to: '+971507770000' });
  });
  it('a paper’s numbers: the WhatsApp one first, a fax left out', () => {
    expect(paperPhones([{ number: '06 555 1234', label: 'tel' }, { number: '06 555 9999', label: 'fax' }, { number: '050 111 2233', label: 'WhatsApp' }], '06 555 1234')).toEqual(['+971501112233', '+97165551234']);
  });
});

describe('v1.08: WhatsApp asked, the request sent to the working number', () => {
  it('the landline not on WhatsApp, the invoice’s mobile on it — that one kept as its WhatsApp; asked once', async () => {
    const s = await saveSupplier({ name: 'Desert Star Auto Parts', phone: '06 555 1234', phones: ['+971501112233'] });
    expect(await resolveSupplierWa(s.id)).toEqual({ state: 'ok', to: '+971501112233' });
    const now = (await db.suppliers.get(s.id))!;
    expect([now.whatsapp, now.waBy]).toEqual(['+971501112233', 'check']);
    // the mobile first: the landline needs no asking
    expect(asked).toEqual(['971501112233']);
    await resolveSupplierWa(s.id);
    expect(asked).toHaveLength(1);
  });
  it('none of its numbers on WhatsApp — its invoices’ numbers asked; still none — none', async () => {
    const s = await saveSupplier({ name: 'Blue Gulf Spare Parts', phone: '050 222 3344' });
    await db.papers.add({ id: 'p1', hash: 'p1', mediaId: 'm1', state: 'done', supplierId: s.id, date: '2025-05-01', phones: ['+971503334455'], createdAt: '', updatedAt: '' });
    expect(await resolveSupplierWa(s.id)).toEqual({ state: 'ok', to: '+971503334455' });
    const nobody = await saveSupplier({ name: 'Sand Hill Trading', phone: '04 222 3333' });
    expect((await resolveSupplierWa(nobody.id)).state).toBe('none');
    // the same shop kept twice: the other card's mobile is on WhatsApp
    const twice = await saveSupplier({ name: 'Al Noor Trading LLC (BR.1)', phone: '04 333 4444' });
    await saveSupplier({ name: 'Al Noor', phone: '050 999 0000' });
    expect(await resolveSupplierWa(twice.id)).toEqual({ state: 'ok', to: '+971509990000' });
  });
  it('a request: to the working number; a supplier with none — not sent, said by name; a number typed by hand — there', async () => {
    const good = await saveSupplier({ name: 'Desert Star Auto Parts', phone: '06 555 1234', phones: ['+971501112233'] });
    const none = await saveSupplier({ name: 'Sand Hill Trading', phone: '04 222 3333' });
    const c = await createCustomer({ name: 'Omar', phone: '050 765 4321', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number: '12121' }, make: 'Toyota', model: 'Hiace', name: c.name, phone: c.phone, docLanguage: 'en', complaint: '', arrivedNow: true });
    const part = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 0 });
    const r = await askSuppliers(o.id, [{ supplierId: good.id }, { supplierId: none.id }], { items: [part], sheets: [], usedFiles: [], seen: true });
    expect([r.asked, r.noWa]).toEqual([1, ['Sand Hill Trading']]);
    expect(out.map((x) => x.phone)).toEqual(['971501112233']);
    // the manager knows its WhatsApp: typed on its card — the request goes there, no check
    await setSupplierWa(none.id, '050 999 0000');
    out = [];
    const r2 = await askSuppliers(o.id, [{ supplierId: none.id }], { items: [part], sheets: [], usedFiles: [], seen: true });
    expect([r2.asked, out.map((x) => x.phone)]).toEqual([1, ['971509990000']]);
  });
  it('«Проверить»: every number asked again, each kept with its answer', async () => {
    const s = await saveSupplier({ name: 'Desert Star Auto Parts', phone: '050 222 3344', phones: ['+971501112233'] });
    await recheckSupplierWa(s.id);
    const now = (await db.suppliers.get(s.id))!;
    expect(Object.entries(now.waChecks ?? {}).map(([n, c]) => [n, c.ok]).sort()).toEqual([
      ['+971501112233', true],
      ['+971502223344', false],
    ]);
    expect(now.whatsapp).toBe('+971501112233');
  });
});
