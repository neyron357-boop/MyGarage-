import type { Phase } from './flow';
import type { Order } from './types';

/*
 * The board's few tabs (v0.70, the user: «не так уж много вкладок — достаточно пары самых важных… выбрать несколько
 * заказов и присваивать им статусы, например в ожидании, в работе — я сам, и они попадали в те вкладки… в работе,
 * ожидания, архив, все… и вкладку заявки — те заказы, где физически автомобиль не приехал, а просто удалённо спросили про
 * цены»). Each job on the board is in one of three: in work, waiting, a request — where the manager put it
 * (`Order.boardTab`), else by its step: a car booked and not here yet — a request; one waiting for the customer's
 * answer — waiting; the rest — in work. Pure.
 */

export type BoardStatus = NonNullable<Order['boardTab']>;
export const BOARD_STATUSES: BoardStatus[] = ['work', 'wait', 'request'];

/** The tab a job on the board is in. */
export function boardStatusOf(order: Pick<Order, 'boardTab'>, phase: Phase): BoardStatus {
  if (order.boardTab) return order.boardTab;
  return phase === 'booked' ? 'request' : phase === 'wait' ? 'wait' : 'work';
}

/** Each tab in a step's colours and symbol (its glow too): in work — work's, waiting — the wait's, a request — a booking's. */
export const STATUS_PHASE: Record<BoardStatus, Phase> = { work: 'work', wait: 'wait', request: 'booked' };

/*
 * v1.19 — the phone's board is its tabs, «Все» gone (the owner: «если заказы ждут оплаты — не показывать их во вкладке «Все»,
 * только во вкладке «Оплата»; можно вообще убрать вкладку «Все», показать заказы в своих вкладках»; «сейчас менять статусы
 * заказов, например из «Ждёт цены» на «В работе», нельзя… чтобы каждый отображался в своей вкладке правильно»). Each job on
 * the board is in exactly one place:
 *   - «Оплата» — its invoice waits for its money (the step `pay`): whatever tab it was put in by hand, it is here till paid;
 *   - the tab the manager put it in (`boardTab`: в работе, ожидание, заявка);
 *   - else by its step: a car booked and not here yet — «Запись»; waiting for the customer's answer — «Ожидание»; the rest
 *     (looked at, priced, in work, paid and to hand over) — «В работе».
 */
export type BoardPlace = BoardStatus | 'booked' | 'pay';
export const BOARD_PLACES: BoardPlace[] = ['work', 'wait', 'request', 'booked', 'pay'];

export function boardPlaceOf(order: Pick<Order, 'boardTab'>, phase: Phase): BoardPlace {
  if (phase === 'pay') return 'pay';
  if (order.boardTab) return order.boardTab;
  return phase === 'booked' ? 'booked' : phase === 'wait' ? 'wait' : 'work';
}

/** The place's colours and symbol: as its step's. */
export const PLACE_PHASE: Record<BoardPlace, Phase> = { work: 'work', wait: 'wait', request: 'booked', booked: 'booked', pay: 'pay' };

/**
 * v1.19 (the owner: «на главном экране, если у одного клиента больше одного заказа, — отдельная вкладка с заказами клиента»): the
 * customers with two jobs or more on the board, the most jobs first (then the freshest), each with its jobs' ids.
 */
export function customersWithMany<J>(jobs: J[], customerOf: (j: J) => string | undefined): { customerId: string; jobs: J[] }[] {
  const by = new Map<string, J[]>();
  for (const j of jobs) {
    const c = customerOf(j);
    if (!c) continue;
    by.set(c, [...(by.get(c) ?? []), j]);
  }
  return [...by.entries()].filter(([, list]) => list.length >= 2).map(([customerId, list]) => ({ customerId, jobs: list })).sort((a, b) => b.jobs.length - a.jobs.length);
}
