import { db } from '../db/db';
import { customerLineOf, type LineCar } from '../domain/customerLine';
import { dubaiDate, nowIso } from '../domain/dates';
import type { JobStatus } from '../domain/jobStatus';
import { statusOf } from './flow';
import { loadOrderBundles } from './orders';

/*
 * A customer's car in their chat's row (v1.83): what WhatsApp itself cannot say — «Kia Sportage · В работе» under the last message,
 * for everyone whose car is on the board now (a person's chat by their number, a company's own group by `Customer.waGroup`). One read
 * of the board's open jobs for the whole list (`loadOrderBundles`, the board's own), each with its one status (domain/jobStatus.ts);
 * which car of several is said — as the customer's line puts them (domain/customerLine.ts: the late ones first).
 */

export interface ChatCar {
  name: string;
  status: JobStatus;
  /** Their other cars on the board now. */
  more: number;
}

export interface ChatCars {
  byCustomer: Map<string, ChatCar>;
  /** A company's own group chat. */
  byChat: Map<string, ChatCar>;
}

/** What it is read from (`useCalmQuery`). */
export const CHAT_CARS_TABLES = ['orders', 'items', 'invoices', 'payments', 'versions', 'decisions', 'customers', 'vehicles'];

export async function loadChatCars(now = nowIso()): Promise<ChatCars> {
  const open = await db.orders.where('stage').noneOf(['delivered', 'closed', 'cancelled']).toArray();
  const cars = new Map<string, LineCar[]>();
  const groups = new Map<string, string>();
  for (const b of await loadOrderBundles(open)) {
    if (!b) continue;
    const c = b.customer;
    if (c.waGroup?.chat) groups.set(c.waGroup.chat, c.id);
    const list = cars.get(c.id) ?? [];
    list.push({ orderId: b.order.id, vehicleId: b.vehicle.id, name: [b.vehicle.make, b.vehicle.model].filter(Boolean).join(' ') || `№${b.order.number}`, status: statusOf(b, now), bookedFor: b.order.bookedFor });
    cars.set(c.id, list);
  }
  const byCustomer = new Map<string, ChatCar>();
  const today = dubaiDate(now);
  for (const [id, list] of cars) {
    const said = customerLineOf(undefined, list, today).cars;
    if (said.length) byCustomer.set(id, { name: said[0].name, status: said[0].status, more: said.length - 1 });
  }
  const byChat = new Map<string, ChatCar>();
  for (const [chat, id] of groups) {
    const car = byCustomer.get(id);
    if (car) byChat.set(chat, car);
  }
  return { byCustomer, byChat };
}
