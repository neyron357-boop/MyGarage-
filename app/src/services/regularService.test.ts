import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import type { Customer } from '../domain/types';
import { askServiceNotice, carsToTell, loadServicePlan, markServiceTold, serviceNoticeText } from './regularService';
import { ensureSeed } from './seed';
import { loadPast, tasksFor } from './today';
import { markCustomerDone } from './todayBatch';
import { sendAsked } from './waAuto';
import { resetWaAsks, waAsks } from './waConfirm';
import type { OutItem } from './waOutbox';
import { refreshWa, setWaTransport, type WaCallInit } from './whatsapp';

/*
 * v1.16 — the regular services of the garage's cars: a company's fleet (its cars' own way, the company's way for a car with no
 * history of its own, the usual), «Сегодня» (one line for the company's cars), the message to the company's own group through
 * «Проверить и отправить», told — not said again until done again. Every name, number and line is made up.
 */

const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
let n = 500;

async function customer(c: Partial<Customer>): Promise<Customer> {
  const x = { id: uid(), name: 'Omar Khalid', phone: '+971501112233', docLanguage: 'en', preferredChannel: 'whatsapp', type: 'individual', createdAt: ago(400), ...c } as Customer;
  await db.customers.add(x);
  return x;
}
async function car(customerId: string, number: string, make = 'Toyota', model = 'Hiace') {
  const id = uid();
  await db.vehicles.add({ id, customerId, plate: { emirate: 'DXB', code: 'W', number }, plateSearch: `W${number}`, make, model, createdAt: ago(400) } as never);
  return id;
}
/** A visit of the car `days` ago with these lines agreed. */
async function visit(customerId: string, vehicleId: string, days: number, lines: string[], extra: Record<string, unknown> = {}) {
  const id = uid();
  await db.orders.add({ id, number: n++, customerId, vehicleId, stage: 'closed', outcome: 'completed', arrivedAt: ago(days), createdAt: ago(days), closedAt: ago(days - 1), updatedAt: ago(days - 1), ...extra } as never);
  await db.items.bulkAdd(lines.map((titleEn, k) => ({ id: uid(), orderId: id, kind: 'part', block: 'A', titleEn, qty: 1, unitPriceFils: 10000, vatRateBp: 500, approvalState: 'approved', createdAt: ago(days), position: k })) as never);
  return id;
}

let sent: OutItem[];
beforeEach(async () => {
  db.close();
  setDb(new GarageDB(`test-${uid()}`));
  await ensureSeed();
  resetWaAsks();
  sent = [];
  setWaTransport(async (path: string, init: WaCallInit) => {
    if (path === 'status') return { available: true, installed: true, browser: true, on: true, phase: 'ready', linked: true, qr: '', qrAt: 0, code: '', loading: 100, me: { id: '971500000001@c.us', phone: '971500000001', name: 'Garage' }, platform: 'smbi', web: '', error: '', chats: 0, unread: 0 };
    if (path === 'outbox') {
      const items = (init.body as { items: OutItem[] }).items;
      sent.push(...items);
      return { items: items.map((x) => ({ key: x.key, state: 'sent' })) };
    }
    throw new Error('not played: ' + path);
  });
  await refreshWa();
});
afterEach(() => setWaTransport(undefined));

/** A company of three vans and a customer of one car. */
async function garage() {
  const fleet = await customer({ name: 'Ali', type: 'company', companyName: 'Desert Logistics LLC', waGroup: { chat: '120363000000000077@g.us', name: 'Desert Logistics — cars' } });
  const a = await car(fleet.id, '11111');
  const b = await car(fleet.id, '22222');
  const c = await car(fleet.id, '33333', 'Nissan', 'Urvan');
  // van A: oil every three months (its own way) — next in some 70 days
  await visit(fleet.id, a, 200, ['CHANGE OIL & FILTER']);
  await visit(fleet.id, a, 110, ['CHANGE OIL & FILTER']);
  await visit(fleet.id, a, 20, ['CHANGE OIL & FILTER', 'AC GAS']);
  // van B: its oil once, a hundred days ago — the company's three months: past by ten days
  await visit(fleet.id, b, 100, ['CHANGE OIL']);
  // van C: its oil 88 days ago — due in two days; its brake pads 400 days ago — the usual year: past
  await visit(fleet.id, c, 88, ['ENGINE OIL 5W30', 'OIL FILTER']);
  await visit(fleet.id, c, 400, ['FRONT BRAKE PADS']);
  const one = await customer({ name: 'Sara', phone: '+971502223344' });
  const d = await car(one.id, '44444', 'Kia', 'Sportage');
  // her car: oil 185 days ago — the usual half a year: past
  await visit(one.id, d, 185, ['CHANGE OIL']);
  return { fleet, one, a, b, c, d };
}

describe('v1.16: the regular services of a company’s cars', () => {
  it('each car’s own way, the company’s for a car with none, the usual; what is due within the week', async () => {
    const g = await garage();
    const plan = await loadServicePlan({ customerId: g.fleet.id });
    const of = (id: string) => plan.find((x) => x.vehicle.id === id)!;
    expect(of(g.a).plan.find((d) => d.key === 'oil')).toMatchObject({ by: 'car', every: 90, state: 'ok' });
    expect(of(g.a).due).toEqual([]);
    expect(of(g.b).due.map((d) => [d.key, d.by, d.state])).toEqual([['oil', 'company', 'due']]);
    expect(of(g.c).due.map((d) => [d.key, d.by, d.state])).toEqual([
      ['brakes', 'usual', 'due'],
      ['oil', 'company', 'soon'],
    ]);
  });

  it('v1.156: the number in the menu — the cars to tell; told, or here now — not counted', async () => {
    expect(await carsToTell()).toBe(0);
    const g = await garage();
    // the vans B and C, and her car; the van A is not due yet
    expect(await carsToTell()).toBe(3);
    await markServiceTold(g.fleet.id, [g.b]);
    expect(await carsToTell()).toBe(2);
    await visit(g.one.id, g.d, 0, ['WHEEL ALIGNMENT'], { stage: 'in_progress', closedAt: undefined, outcome: undefined });
    expect(await carsToTell()).toBe(1);
  });

  it('«Сегодня»: the company’s cars as one line, another customer’s car on its own; «не нужно» — told', async () => {
    const g = await garage();
    const tasks = tasksFor([], await loadPast()).filter((t) => t.kind === 'service');
    const company = tasks.find((t) => t.customerId === g.fleet.id)!;
    expect(company).toMatchObject({ key: `service:c:${g.fleet.id}`, count: 2, vehicleId: '' });
    expect(company.vehicleIds!.sort()).toEqual([g.b, g.c].sort());
    expect(company.services!.sort()).toEqual(['brakes', 'oil']);
    const hers = tasks.find((t) => t.customerId === g.one.id)!;
    expect(hers).toMatchObject({ key: `service:${g.d}`, vehicleId: g.d, count: 1, services: ['oil'] });
    // not needed: the company's cars told — the line is gone; hers stays
    await markCustomerDone(company);
    const after = tasksFor([], await loadPast()).filter((t) => t.kind === 'service');
    expect(after.map((t) => t.customerId)).toEqual([g.one.id]);
  });

  it('the message to the company’s own group: its cars and what each is due for — seen first, told once it went', async () => {
    const g = await garage();
    expect(await askServiceNotice(g.fleet.id)).toBe(true);
    expect(sent).toHaveLength(0);
    const asks = waAsks();
    expect(asks).toHaveLength(1);
    const item = asks[0].item;
    expect(item.chat).toBe('120363000000000077@g.us');
    const text = item.parts[0].text!;
    expect(text).toMatch(/^Dear Desert Logistics LLC,/);
    // v1.19: each car, under it each service with when it was last done here; what to check, no booking offered
    expect(text).toMatch(/• Toyota Hiace · Dubai W 22222\n   – Engine oil & filter — last done with us \d\d\/\d\d\/\d{4}/);
    expect(text).toMatch(/• Nissan Urvan · Dubai W 33333\n   – Brake pads — last done with us \d\d\/\d\d\/\d{4}.*\n   – Engine oil & filter — last done/);
    expect(text).toMatch(/It may be due\. Please check: .*the oil change sticker \(windscreen or door\) and the oil level/);
    expect(text).toMatch(/any squeal or vibration when braking/);
    expect(text).not.toMatch(/book|overdue/i);
    expect(text).not.toMatch(/11111/);
    // «Отправить»: it goes, the cars told — not in «Сегодня» again until done again
    await sendAsked(asks);
    expect(sent).toHaveLength(1);
    expect((await db.vehicles.get(g.b))!.serviceTold?.oil).toBeTruthy();
    expect((await db.vehicles.get(g.c))!.serviceTold?.brakes).toBeTruthy();
    expect((await loadServicePlan({ customerId: g.fleet.id })).flatMap((c) => c.due).every((d) => d.told)).toBe(true);
    // the oil done again on van B: a new turn — said again when it comes due
    await visit(g.fleet.id, g.b, 1, ['CHANGE OIL']);
    expect((await loadServicePlan({ customerId: g.fleet.id })).find((c) => c.vehicle.id === g.b)!.due).toEqual([]);
  });

  it('a car in the garage now is not told (it is here); a customer with no WhatsApp — nothing to queue', async () => {
    const g = await garage();
    await db.orders.add({ id: uid(), number: 900, customerId: g.fleet.id, vehicleId: g.b, stage: 'in_progress', arrivedAt: ago(0), createdAt: ago(0), updatedAt: ago(0) } as never);
    const plan = await loadServicePlan({ customerId: g.fleet.id });
    expect(plan.find((c) => c.vehicle.id === g.b)!.hereJob).toBeTruthy();
    const tasks = tasksFor([], await loadPast()).filter((t) => t.kind === 'service' && t.customerId === g.fleet.id);
    expect(tasks[0].vehicleIds).toEqual([g.c]);
    const none = await customer({ name: 'Nobody', phone: '' });
    const e = await car(none.id, '55555');
    await visit(none.id, e, 200, ['CHANGE OIL']);
    expect(await askServiceNotice(none.id)).toBe(false);
    await markServiceTold(none.id);
    expect((await db.vehicles.get(e))!.serviceTold?.oil).toBeTruthy();
  });

  it('v1.169: the check-up — from the last visit, whatever it was; never beside a service of its own due', async () => {
    const one = await customer({ name: 'Sara', phone: '+971502223344' });
    const due = async (id: string) => (await loadServicePlan({ vehicleId: id })).flatMap((c) => c.due.map((d) => d.key));
    // repaired long ago — invited; came again since and refused the work — not yet
    const a = await car(one.id, '51111');
    await visit(one.id, a, 190, ['SUSPENSION ARM']);
    expect(await due(a)).toEqual(['check']);
    await visit(one.id, a, 3, [], { outcome: 'repair_declined' });
    expect(await due(a)).toEqual([]);
    // a service due on its own day: said alone (what «Авто» sends is made of what is due)
    const b = await car(one.id, '52222');
    await visit(one.id, b, 366, ['AC GAS']);
    await visit(one.id, b, 186, ['SUSPENSION ARM']);
    expect(await due(b)).toEqual(['ac']);
    // never repaired here — nobody to invite
    const c = await car(one.id, '53333');
    await visit(one.id, c, 190, []);
    expect(await due(c)).toEqual([]);
  });

  it('in the customer’s language', () => {
    const cars = [{ vehicle: { make: 'Kia', model: 'Rio', plate: { emirate: 'DXB', code: 'A', number: '1' } }, due: [{ key: 'oil', daysLeft: -3, dueAt: ago(3), lastAt: '2026-06-14T08:00:00.000Z', lastKm: 85000 }] }] as never;
    expect(serviceNoticeText({ name: 'Иван', type: 'individual' }, cars, 'ru', 'Мастерская').replace(/ /g, ' ')).toBe(
      'Здравствуйте, Иван!\nНапоминаем о плановом обслуживании вашей машины. По нашим записям:\n• Kia Rio · Дубай A 1\n   – Масло и фильтр — последний раз у нас 14/06/2026, 85 000 км\n\nВозможно, подходит срок. Пожалуйста, проверьте: наклейку о замене масла (на лобовом стекле или двери) и уровень масла.\nМастерская',
    );
  });
});
