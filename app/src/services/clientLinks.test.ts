import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import type { ClientPage } from '../domain/clientPage';
import { ensureLink, forgetPagesSent, linkOf, makePage, pageForSheet, publishPage, renewLink, setPageHidden, setPagesTransport, switchWaiting, turnLinksOff, turnLinksOn } from './clientPage';
import { changeVehicleOwner, createCustomer, settleLinks, updateCustomer } from './customers';
import { checkIn, setJobCustomer } from './orders';
import { ensureSeed } from './seed';
import { setSyncConfig, type SyncConfig } from './sync/config';

/* v1.143.5 (the audit Б-06, Б-07): a link is a person's, and one turned off stays off — said so only when the server said so. */

let away = false;
/** Something that happens while a page is on its way. */
let meanwhile: (() => Promise<unknown>) | undefined;
/** The server of before v1.143.5: a page left turns its link on. */
let oldServer = false;
/** What the garage's server has: each link's page, and whether it is off. */
let pages: Record<string, { page: ClientPage; off: boolean }> = {};
const transport = {
  info: async () => ({ c: 'Gr4ge7' }),
  page: async (id: string, page: ClientPage) => {
    if (away) throw new Error('no connection');
    const then = meanwhile;
    meanwhile = undefined;
    await then?.();
    pages[id] = { page, off: oldServer ? false : (pages[id]?.off ?? false) };
  },
  off: async (id: string, off: boolean) => {
    if (away) throw new Error('no connection');
    if (pages[id]) pages[id].off = off;
  },
};
const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 };
};

beforeEach(async () => {
  vi.stubGlobal('localStorage', memory());
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  away = false;
  oldServer = false;
  meanwhile = undefined;
  pages = {};
  forgetPagesSent();
  setPagesTransport(transport);
});
afterEach(() => {
  setPagesTransport(undefined);
  vi.unstubAllGlobals();
});

let n = 40000;
const car = (name: string, phone: string, complaint = 'Noise from the front') =>
  checkIn({ plate: { emirate: 'DXB', code: 'C', number: String(n++) }, make: 'Toyota', model: 'Camry', name, phone, docLanguage: 'en', complaint, arrivedNow: true });

describe('the car changes hands', () => {
  it('the link of who had it before is turned off; the next one gets another, with their own visits only', async () => {
    const first = await car('Made Up First', '+971500000001', 'FIRST OWNER COMPLAINT');
    const old = await ensureLink(first.vehicleId);
    expect(JSON.stringify(pages[old.id].page)).toContain('Made Up First');
    const next = await createCustomer({ name: 'Made Up Next', phone: '+971500000002', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    await changeVehicleOwner(first.vehicleId, next.id);
    expect((await db.clientLinks.get(old.id))?.offAt).toBeTruthy();
    // whatever asks for the old page: nothing of the next owner's goes there
    expect(await publishPage(old.id, { force: true })).toBe(false);
    const link = await ensureLink(first.vehicleId);
    expect(link.id).not.toBe(old.id);
    expect(link.customerId).toBe(next.id);
    const page = JSON.stringify(pages[link.id].page);
    expect(page).toContain('Made Up Next');
    expect(page).not.toContain('Made Up First');
    expect(page).not.toContain('FIRST OWNER COMPLAINT');
    expect(JSON.stringify(pages[old.id].page)).not.toContain('Made Up Next');
  });

  it('a link given out before v1.143.5 to who owned the car then is turned off when the car’s page is opened', async () => {
    const o = await car('Made Up First', '+971500000001');
    const old = await ensureLink(o.vehicleId);
    const next = await createCustomer({ name: 'Made Up Next', phone: '+971500000002', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    await db.vehicles.update(o.vehicleId, { customerId: next.id });
    const link = await ensureLink(o.vehicleId);
    expect(link.id).not.toBe(old.id);
    expect(pages[old.id].off).toBe(true);
    expect((await db.clientLinks.get(old.id))?.offAt).toBeTruthy();
  });

  it('a customer with no name at check-in, now named — the same person: the link stays', async () => {
    const o = await car('', '');
    const link = await ensureLink(o.vehicleId);
    const known = await createCustomer({ name: 'Made Up Known', phone: '+971500000003', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    await setJobCustomer(o.id, known.id);
    const now = await linkOf(o.vehicleId);
    expect([now?.id, now?.offAt, now?.customerId]).toEqual([link.id, undefined, known.id]);
    expect((await makePage(link.id))?.page.customer.name).toBe('Made Up Known');
  });

  it('…with a second visit left on the card with no name — the link stays, and shows both', async () => {
    const o = await car('', '', 'FIRST VISIT');
    const link = await ensureLink(o.vehicleId);
    const { customerId } = (await db.orders.get(o.id))!;
    const v = (await db.vehicles.get(o.vehicleId))!;
    await db.orders.update(o.id, { stage: 'delivered' });
    const second = await checkIn({ vehicleId: v.id, plate: v.plate, make: v.make, model: v.model, name: '', phone: '', docLanguage: 'en', complaint: 'SECOND VISIT', arrivedNow: true } as Parameters<typeof checkIn>[0]);
    expect((await db.orders.get(second.id))!.customerId).toBe(customerId);
    const known = await createCustomer({ name: 'Made Up Known', phone: '+971500000003', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    await setJobCustomer(second.id, known.id);
    expect(await db.customers.get(customerId)).toBeTruthy();
    const now = await linkOf(o.vehicleId);
    expect([now?.id, now?.offAt, now?.customerId]).toEqual([link.id, undefined, known.id]);
    expect((await makePage(link.id))!.page.visits.length).toBe(2);
    // the card with no name turns out to be another person: their visit leaves the page
    await updateCustomer(customerId, { name: 'Made Up Stranger' });
    expect((await makePage(link.id))!.page.visits.length).toBe(1);
  });

  it('named by a version of before v1.143.5 (the link left on the card that is gone) — not turned off, theirs; sold since — off', async () => {
    const o = await car('', '');
    const link = await ensureLink(o.vehicleId);
    const nobody = link.customerId;
    const known = await createCustomer({ name: 'Made Up Known', phone: '+971500000003', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    await setJobCustomer(o.id, known.id);
    await db.clientLinks.update(link.id, { customerId: nobody, also: undefined });
    expect((await ensureLink(o.vehicleId)).id).toBe(link.id);
    expect(pages[link.id].off).toBe(false);
    await db.clientLinks.update(link.id, { customerId: nobody, also: undefined });
    const next = await createCustomer({ name: 'Made Up Next', phone: '+971500000002', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    await new Promise((r) => setTimeout(r, 5));
    await changeVehicleOwner(o.vehicleId, next.id);
    expect((await ensureLink(o.vehicleId)).id).not.toBe(link.id);
    expect((await db.clientLinks.get(link.id))?.offAt).toBeTruthy();
  });

  it('a wrong customer picked and put right: the link is on again; one turned off by hand stays off', async () => {
    const o = await car('Made Up First', '+971500000001');
    const link = await ensureLink(o.vehicleId);
    const wrong = await createCustomer({ name: 'Made Up Wrong', phone: '+971500000002', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    await setJobCustomer(o.id, wrong.id);
    expect((await db.clientLinks.get(link.id))?.offAt).toBeTruthy();
    await setJobCustomer(o.id, link.customerId);
    expect((await ensureLink(o.vehicleId)).id).toBe(link.id);
    expect((await db.clientLinks.get(link.id))?.offAt).toBeUndefined();
    await turnLinksOff(o.vehicleId);
    await setJobCustomer(o.id, wrong.id);
    await setJobCustomer(o.id, link.customerId);
    expect((await db.clientLinks.get(link.id))?.offAt).toBeTruthy();
  });

  it('the owner’s card not come from the server yet: their link is neither given to the next one nor touched', async () => {
    const o = await car('Made Up First', '+971500000001');
    const link = await ensureLink(o.vehicleId);
    const next = await createCustomer({ name: 'Made Up Next', phone: '+971500000002', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    await db.vehicles.update(o.vehicleId, { customerId: next.id });
    await db.ownerships.add({ id: uid(), vehicleId: o.vehicleId, customerId: next.id, from: '2099-01-01T00:00:00Z' });
    await db.customers.delete(link.customerId);
    setSyncConfig({ url: 'http://made-up.test', token: 't', deviceId: 'd', deviceName: 'x' } as unknown as SyncConfig);
    try {
      expect(await settleLinks(o.vehicleId, '2099-01-02T00:00:00Z')).toEqual([]);
      const l = await db.clientLinks.get(link.id);
      expect([l?.customerId, l?.offAt]).toEqual([link.customerId, undefined]);
    } finally {
      setSyncConfig(null);
    }
  });

  it('the job given to another customer: the link of the one before is turned off', async () => {
    const o = await car('Made Up First', '+971500000001');
    const link = await ensureLink(o.vehicleId);
    const next = await createCustomer({ name: 'Made Up Next', phone: '+971500000002', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    await setJobCustomer(o.id, next.id);
    expect((await db.clientLinks.get(link.id))?.offAt).toBeTruthy();
    expect(await linkOf(o.vehicleId)).toBeUndefined();
  });
});

it('asked for twice at once — one link', async () => {
  const o = await car('Made Up Owner', '+971500000001');
  const [a, b] = await Promise.all([ensureLink(o.vehicleId), ensureLink(o.vehicleId)]);
  expect(a.id).toBe(b.id);
  expect(await db.clientLinks.count()).toBe(1);
  await turnLinksOff(o.vehicleId);
  const [c, d] = await Promise.all([renewLink(o.vehicleId), renewLink(o.vehicleId)]);
  expect(c.id).toBe(d.id);
});

describe('a link turned off', () => {
  it('stays off when the sheet is opened again; on — only when asked', async () => {
    const o = await car('Made Up Owner', '+971500000001');
    const link = await ensureLink(o.vehicleId);
    expect(await turnLinksOff(o.vehicleId)).toEqual({ ids: [link.id], told: true });
    const again = await ensureLink(o.vehicleId);
    expect(again.id).toBe(link.id);
    expect(again.offAt).toBeTruthy();
    expect(pages[link.id].off).toBe(true);
    expect((await pageForSheet(link.id))?.page.customer.name).toBe('Made Up Owner');
    expect(await turnLinksOn(o.vehicleId, [link.id])).toBe(true);
    expect(pages[link.id].off).toBe(false);
    expect((await linkOf(o.vehicleId))?.offAt).toBeUndefined();
  });

  it('with no connection it is not said to be off; the server is told when it answers', async () => {
    const o = await car('Made Up Owner', '+971500000001');
    const link = await ensureLink(o.vehicleId);
    away = true;
    expect((await turnLinksOff(o.vehicleId)).told).toBe(false);
    expect(switchWaiting(link.id)).toBe(true);
    expect(pages[link.id].off).toBe(false);
    away = false;
    // (the sheet opened again, or «Новая ссылка», tells it at once; else — the round, every minute)
    await renewLink(o.vehicleId);
    expect(pages[link.id].off).toBe(true);
    expect(switchWaiting(link.id)).toBe(false);
  });

  it('turned off and on again without a connection: the last word is told', async () => {
    const o = await car('Made Up Owner', '+971500000001');
    const link = await ensureLink(o.vehicleId);
    away = true;
    await turnLinksOff(o.vehicleId);
    expect(await turnLinksOn(o.vehicleId, [link.id])).toBe(false);
    away = false;
    const other = await car('Made Up Other', '+971500000005');
    await ensureLink(other.vehicleId);
    await turnLinksOff(other.vehicleId);
    expect(pages[link.id].off).toBe(false);
  });

  it('turned off while its page was on the way to a server of before — off there too', async () => {
    const o = await car('Made Up Owner', '+971500000001');
    const link = await ensureLink(o.vehicleId);
    oldServer = true;
    meanwhile = () => turnLinksOff(o.vehicleId);
    expect(await publishPage(link.id, { force: true })).toBe(false);
    expect(pages[link.id].off).toBe(true);
    expect(switchWaiting(link.id)).toBe(false);
  });

  it('turned on with no connection, then the car sold: the server hears «off»', async () => {
    const o = await car('Made Up Owner', '+971500000001');
    const link = await ensureLink(o.vehicleId);
    await turnLinksOff(o.vehicleId);
    away = true;
    await turnLinksOn(o.vehicleId, [link.id]);
    const next = await createCustomer({ name: 'Made Up Next', phone: '+971500000002', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    await changeVehicleOwner(o.vehicleId, next.id);
    away = false;
    await ensureLink(o.vehicleId);
    await turnLinksOff(o.vehicleId);
    expect(pages[link.id].off).toBe(true);
  });

  it('«Новая ссылка»: another address, the old one off for good, what was hidden stays hidden', async () => {
    const o = await car('Made Up Owner', '+971500000001');
    const link = await ensureLink(o.vehicleId);
    await setPageHidden(link.id, 'photo-x', true);
    const { ids } = await turnLinksOff(o.vehicleId);
    const fresh = await renewLink(o.vehicleId);
    expect(fresh.id).not.toBe(link.id);
    expect(fresh.hidden).toEqual(['photo-x']);
    expect((await linkOf(o.vehicleId))?.id).toBe(fresh.id);
    // «Отменить» of the turning off, tapped late: the old address does not come back
    await turnLinksOn(o.vehicleId, ids);
    expect(pages[link.id].off).toBe(true);
    expect((await db.clientLinks.get(link.id))?.offAt).toBeTruthy();
  });

  it('a long link of before v1.46.1 goes off with the car’s others', async () => {
    const o = await car('Made Up Owner', '+971500000001');
    const c = (await db.vehicles.get(o.vehicleId))!.customerId;
    const long = 'AbCdEfGhIjKlMnOpQrStUv';
    await db.clientLinks.add({ id: long, vehicleId: o.vehicleId, customerId: c, createdAt: '2026-11-01T00:00:00Z', sentAt: '2026-11-01T00:00:00Z' });
    const link = await ensureLink(o.vehicleId);
    expect(link.id).not.toBe(long);
    expect((await turnLinksOff(o.vehicleId)).ids.sort()).toEqual([long, link.id].sort());
  });
});
