import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { askedFor, askedOnJob, notAskedYet } from '../domain/askedBefore';
import type { PartAsk } from '../domain/types';
import { createCustomer } from './customers';
import { addItem } from './estimate';
import { checkIn } from './orders';
import { saveSupplier } from './parts';
import { ensureSeed } from './seed';
import { askSuppliers } from './waAsk';
import { forgetAsks, waAsks } from './waConfirm';
import type { OutItem } from './waOutbox';
import { keepOutbox, refreshWa, setWaTransport, type OutboxFace, type WaCallInit } from './whatsapp';

/*
 * v1.09 — no request twice to one supplier on a job: asked about every part picked — not sent again, unless picked again on
 * purpose; asked about some — only the others go; two cards with one WhatsApp number — one message; a request that never went
 * is not asked. Every name and number here is made up.
 */

let out: OutItem[] = [];
let faces: Record<string, OutboxFace['state']> = {};
/** The number the server does not take. */
let refused = '';

beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  out = [];
  faces = {};
  refused = '';
  forgetAsks(waAsks().map((a) => a.id));
  setWaTransport(async (path: string, init: WaCallInit) => {
    if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 0, unread: 0 };
    if (path === 'chats') return { chats: [], total: 0, unread: 0 };
    if (path === 'number') return { ok: true, chat: `${init.query!.phone}@c.us` };
    if (path === 'outbox' && !init.body) {
      const keys = (init.query?.keys ?? '').split(',').filter(Boolean);
      return { items: keys.map((key) => ({ key, state: faces[key] ?? 'sent' })), queued: 0, failed: 0, sent: 0 };
    }
    if (path === 'outbox') {
      const items = (init.body as { items: OutItem[] }).items;
      out.push(...items);
      return { items: items.map((x) => ({ key: x.key, state: x.phone === refused ? 'failed' : 'queued' })) };
    }
    throw new Error(`not played: ${path}`);
  });
  await refreshWa();
});

async function job() {
  const c = await createCustomer({ name: 'Omar', phone: '050 765 4321', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
  const o = await checkIn({ customerId: c.id, plate: { emirate: 'DXB', code: 'K', number: '34343' }, make: 'Nissan', model: 'Patrol', name: c.name, phone: c.phone, docLanguage: 'en', complaint: '', arrivedNow: true });
  const pads = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', unitPriceFils: 0 });
  const disc = await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE DISC', unitPriceFils: 0 });
  return { o, pads, disc };
}
const ask = (x: Partial<PartAsk>): PartAsk => ({ id: uid(), supplierId: 's1', phone: '971501112233', at: '2026-11-29T08:00:00.000Z', items: [], text: '', via: 'server', ...x });

describe('v1.09: who was asked what on a job', () => {
  it('every request of a supplier one entry; waiting in review asked too; one that failed or was dropped — not', () => {
    const list = askedOnJob(
      [ask({ items: ['a'], key: 'k1' }), ask({ items: ['b'], at: '2026-11-29T09:00:00.000Z', key: 'k2', replies: [{ id: 'm', at: '', text: '', lines: 1 }] }), ask({ supplierId: 's2', phone: '971502223344', items: ['a'], key: 'k3' })],
      [ask({ supplierId: 's3', phone: '971503334455', items: ['a'] })],
      { k3: 'failed' },
    );
    expect(list.map((e) => [e.supplierId, e.items, e.answered, !!e.waiting])).toEqual([
      ['s1', ['a', 'b'], true, false],
      ['s3', ['a'], false, true],
    ]);
    expect(list[0].at).toBe('2026-11-29T09:00:00.000Z');
  });
  it('found by its card or by the number its messages go to; what is left to ask', () => {
    const list = askedOnJob([ask({ items: ['a'] })]);
    expect(askedFor(list, 's1')?.items).toEqual(['a']);
    expect(askedFor(list, 'other-card', '+971 50 111 2233')?.supplierId).toBe('s1');
    expect(askedFor(list, 'other-card', '971509990000')).toBeUndefined();
    expect(notAskedYet(askedFor(list, 's1'), [{ id: 'a' }, { id: 'b' }])).toEqual([{ id: 'b' }]);
    expect(notAskedYet(undefined, [{ id: 'a' }])).toEqual([{ id: 'a' }]);
  });
});

describe('v1.09: a request does not go twice to one supplier', () => {
  it('asked about the same parts — not sent again and named; another supplier — sent', async () => {
    const { o, pads, disc } = await job();
    const a = await saveSupplier({ name: 'Desert Star Auto Parts', phone: '050 111 2233' });
    const b = await saveSupplier({ name: 'Blue Gulf Spare Parts', phone: '050 222 3344' });
    const first = await askSuppliers(o.id, [{ supplierId: a.id }], { items: [pads, disc], sheets: [], usedFiles: [], seen: true });
    expect(first.asked).toBe(1);
    const again = await askSuppliers(o.id, [{ supplierId: a.id }, { supplierId: b.id }], { items: [pads, disc], sheets: [], usedFiles: [], seen: true });
    expect([again.asked, again.already]).toEqual([1, ['Desert Star Auto Parts']]);
    expect(out.map((x) => x.phone)).toEqual(['971501112233', '971502223344']);
  });
  it('asked about some — only the new part goes, the request lists it alone', async () => {
    const { o, pads, disc } = await job();
    const a = await saveSupplier({ name: 'Desert Star Auto Parts', phone: '050 111 2233' });
    await askSuppliers(o.id, [{ supplierId: a.id }], { items: [pads], sheets: [], usedFiles: [], seen: true });
    const r = await askSuppliers(o.id, [{ supplierId: a.id }], { items: [pads, disc], sheets: [], usedFiles: [], seen: true });
    expect([r.asked, r.onlyNew]).toEqual([1, 1]);
    const text = out[1].parts[0].text!;
    expect(text).toContain('FRONT BRAKE DISC');
    expect(text).not.toContain('FRONT BRAKE PADS');
    const asks = (await db.orders.get(o.id))!.asks!;
    expect(asks.map((x) => x.items)).toEqual([[pads.id], [disc.id]]);
  });
  it('picked again on purpose — every part goes again', async () => {
    const { o, pads, disc } = await job();
    const a = await saveSupplier({ name: 'Desert Star Auto Parts', phone: '050 111 2233' });
    await askSuppliers(o.id, [{ supplierId: a.id }], { items: [pads, disc], sheets: [], usedFiles: [], seen: true });
    const r = await askSuppliers(o.id, [{ supplierId: a.id, again: true }], { items: [pads, disc], sheets: [], usedFiles: [], seen: true });
    expect([r.asked, r.already]).toEqual([1, []]);
    expect(out[1].parts[0].text).toContain('FRONT BRAKE PADS');
  });
  it('two cards of one shop with one WhatsApp number — one message', async () => {
    const { o, pads } = await job();
    const a = await saveSupplier({ name: 'Al Noor Trading LLC (BR.1)', phone: '050 999 0000' });
    const b = await saveSupplier({ name: 'Al Noor', phone: '050 999 0000' });
    const r = await askSuppliers(o.id, [{ supplierId: a.id }, { supplierId: b.id }], { items: [pads], sheets: [], usedFiles: [], seen: true });
    expect([r.asked, r.already, out.length]).toEqual([1, ['Al Noor'], 1]);
  });
  it('waiting in «Проверить и отправить» — asked; a request the server failed to send — not asked', async () => {
    const { o, pads } = await job();
    const a = await saveSupplier({ name: 'Desert Star Auto Parts', phone: '050 111 2233' });
    const b = await saveSupplier({ name: 'Blue Gulf Spare Parts', phone: '050 222 3344' });
    // not seen in the sheet — it waits for the tap in review
    const held = await askSuppliers(o.id, [{ supplierId: a.id }], { items: [pads], sheets: [], usedFiles: [] });
    expect(held.queued).toBe(true);
    expect(waAsks()).toHaveLength(1);
    const r = await askSuppliers(o.id, [{ supplierId: a.id }], { items: [pads], sheets: [], usedFiles: [], seen: true });
    expect([r.asked, r.already]).toEqual([0, ['Desert Star Auto Parts']]);
    // sent to the other, then failed on the server («the number is not on WhatsApp»): may be asked again
    await askSuppliers(o.id, [{ supplierId: b.id }], { items: [pads], sheets: [], usedFiles: [], seen: true });
    const key = (await db.orders.get(o.id))!.asks!.find((x) => x.supplierId === b.id)!.key!;
    // the server's stream says it failed
    keepOutbox([{ key, state: 'failed', error: 'the number is not on WhatsApp' }]);
    const r2 = await askSuppliers(o.id, [{ supplierId: b.id }], { items: [pads], sheets: [], usedFiles: [], seen: true });
    expect(r2.asked).toBe(1);
  });
  // v1.151: without the garage's WhatsApp nothing went, and the job said «спрошен · ждём ответа» of every shop.
  it('no garage WhatsApp on this device — nobody is asked, said back by name; in turn — no queue; asked again once there is one', async () => {
    const { o, pads } = await job();
    const a = await saveSupplier({ name: 'Desert Star Auto Parts', phone: '050 111 2233' });
    const b = await saveSupplier({ name: 'Blue Gulf Spare Parts', phone: '050 222 3344' });
    setWaTransport(undefined);
    const picks = [{ supplierId: a.id }, { supplierId: b.id }];
    for (const seen of [true, false]) {
      const r = await askSuppliers(o.id, picks, { items: [pads], sheets: [], usedFiles: [], seen });
      expect([r.asked, r.queued, r.notSent]).toEqual([0, false, ['Desert Star Auto Parts', 'Blue Gulf Spare Parts']]);
    }
    const now = (await db.orders.get(o.id))!;
    expect([now.asks ?? [], now.askTurns ?? [], waAsks(), out]).toEqual([[], [], [], []]);
    expect(askedOnJob(now.asks ?? [])).toEqual([]);
  });
  it('taken by the server for one shop and not for another — only the first is asked', async () => {
    const { o, pads } = await job();
    const a = await saveSupplier({ name: 'Desert Star Auto Parts', phone: '050 111 2233' });
    const b = await saveSupplier({ name: 'Blue Gulf Spare Parts', phone: '050 222 3344' });
    refused = '971502223344';
    const r = await askSuppliers(o.id, [{ supplierId: a.id }, { supplierId: b.id }], { items: [pads], sheets: [], usedFiles: [], seen: true });
    expect([r.asked, r.notSent]).toEqual([1, ['Blue Gulf Spare Parts']]);
    expect((await db.orders.get(o.id))!.asks!.map((x) => x.supplierId)).toEqual([a.id]);
  });
});
