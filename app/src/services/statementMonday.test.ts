import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { db, GarageDB, setDb, uid } from '../db/db';
import { mondayOf, statementTasks, todayTasks } from '../domain/today';
import type { Customer, Invoice, Order } from '../domain/types';
import { ensureSeed } from './seed';
import { loadStatementsDue, markStatementSent } from './today';
import { markCustomerDone } from './todayBatch';

/*
 * v1.58 (the owner 09/12: «каждый понедельник приложение рекомендует отправить в группу компании клиента инвойсы стейтмент за
 * текущий месяц, но не сразу, а после проверки»): Monday's «Выписка за месяц» in «Сегодня» — a company with invoices of this
 * month, once a week, until sent or put aside. Invented companies and sums only.
 */

describe('Monday statement (domain)', () => {
  it('finds the Monday of a week', () => {
    expect(mondayOf('2026-12-07')).toBe('2026-12-07'); // Monday
    expect(mondayOf('2026-12-09')).toBe('2026-12-07'); // Wednesday
    expect(mondayOf('2026-12-13')).toBe('2026-12-07'); // Sunday
    expect(mondayOf('2026-12-01')).toBe('2026-11-30'); // Tuesday — its Monday in the month before
  });

  it('one line a company with this month’s invoices; not again the week it was sent', () => {
    const due = [
      { customerId: 'a', month: '2026-12', count: 3, totalFils: 315_000 },
      { customerId: 'b', month: '2026-12', count: 1, totalFils: 10_500, sentFor: '2026-12-07' },
      { customerId: 'c', month: '2026-12', count: 2, totalFils: 21_000, sentFor: '2026-11-30' },
      { customerId: 'd', month: '2026-11', count: 4, totalFils: 1 },
      { customerId: 'e', month: '2026-12', count: 0, totalFils: 0 },
    ];
    const tasks = statementTasks(due, '2026-12-09');
    expect(tasks.map((t) => t.customerId)).toEqual(['a', 'c']);
    expect(tasks[0]).toMatchObject({ kind: 'statement', key: 'statement:a:2026-12-07', month: '2026-12', count: 3, amountFils: 315_000, late: false, at: '2026-12-07T04:00:00.000Z' });
    // the next week — again
    expect(statementTasks(due, '2026-12-14').map((t) => t.customerId)).toEqual(['a', 'b', 'c']);
  });

  it('is a customer’s thing of «Сегодня» (after the cars), never late', () => {
    const list = todayTasks({ open: [], past: [], vehicles: new Map(), warnHours: 2, alertHours: 24, statements: [{ customerId: 'a', month: '2026-12', count: 2, totalFils: 1 }], now: '2026-12-08T08:00:00.000Z' });
    expect(list).toHaveLength(1);
    expect(list[0].kind).toBe('statement');
  });
});

describe('Monday statement (data)', () => {
  beforeEach(async () => {
    db.close();
    setDb(new GarageDB('test-' + uid()));
    await ensureSeed();
  });

  const customer = (patch: Partial<Customer>): Customer => ({ id: uid(), name: 'Desk', phone: '+971500000001', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'company', companyName: 'Sand Dune Logistics LLC', createdAt: '2026-01-01T00:00:00.000Z', ...patch });
  const job = async (c: Customer) => {
    const o = { id: uid(), customerId: c.id, vehicleId: uid(), stage: 'delivered', createdAt: '2026-12-01T06:00:00.000Z', updatedAt: '2026-12-01T06:00:00.000Z' } as unknown as Order;
    await db.orders.put(o);
    return o;
  };
  const invoice = async (o: Order, issuedAt: string, totalFils: number, patch: Partial<Invoice> = {}) =>
    db.invoices.put({ id: uid(), number: `INV-2026-${Math.floor(Math.random() * 900) + 400}`, type: 'tax_invoice', orderId: o.id, issuedAt, lines: [], subtotalFils: 0, vatFils: 0, totalFils, currency: 'AED', status: 'issued', ...patch } as unknown as Invoice);

  it('counts the companies’ invoices in force of this month (Dubai) — not a person’s, not last month’s, not credited', async () => {
    const co = customer({ waGroup: { chat: '120363000000000001@g.us', name: 'Sand Dune · garage' } });
    const person = customer({ type: 'individual', companyName: undefined });
    const quiet = customer({ phone: '', whatsapp: undefined });
    await db.customers.bulkPut([co, person, quiet]);
    const j1 = await job(co);
    const j2 = await job(co);
    await invoice(j1, '2026-12-02T09:00:00.000Z', 105_000);
    await invoice(j2, '2026-11-30T20:30:00.000Z', 52_500); // 1 December 00:30 in Dubai
    await invoice(j2, '2026-11-30T19:00:00.000Z', 99_000); // 30 November in Dubai
    await invoice(j1, '2026-12-03T09:00:00.000Z', 7_000, { status: 'credited' });
    await invoice(await job(person), '2026-12-02T09:00:00.000Z', 1_000);
    await invoice(await job(quiet), '2026-12-02T09:00:00.000Z', 1_000);

    const due = await loadStatementsDue('2026-12-08T08:00:00.000Z');
    expect(due).toEqual([{ customerId: co.id, month: '2026-12', count: 2, totalFils: 157_500 }]);

    // sent (or not needed) — not this week; its Monday is kept on the company
    await markCustomerDone({ kind: 'statement', customerId: co.id, vehicleId: '' });
    expect((await db.customers.get(co.id))?.statementSentFor).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await markStatementSent(co.id, '2026-12-09T08:00:00.000Z');
    expect((await db.customers.get(co.id))?.statementSentFor).toBe('2026-12-07');
    const again = await loadStatementsDue('2026-12-09T08:00:00.000Z');
    expect(statementTasks(again, '2026-12-09')).toHaveLength(0);
    expect(statementTasks(again, '2026-12-14')).toHaveLength(1);
  });
});
