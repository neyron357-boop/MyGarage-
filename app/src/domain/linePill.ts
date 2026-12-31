import { partsToPrice, silentFrom } from './autopilot';
import type { OrderItem, PartAsk } from './types';

/*
 * A line's pill while it has no price (v1.152, the owner's №17: «Умная пилюля»): the word on it is what is true of this very part —
 *   wait  — asked about and answers may still come (or its request waits in «Проверить и отправить», or a queue goes on): «Ждём»;
 *   ask   — nobody named a price and there is somebody not asked about it yet: «Спросить»;
 *   price — nobody to ask, or nothing to ask of anybody (work, a service, the customer's own part): «+ Цена».
 * Never by the job: one part of three may be silent while the others wait. Pure.
 */

export type PillWord = 'wait' | 'ask' | 'price';

type Line = Parameters<typeof partsToPrice>[0][number];

export interface PillFacts {
  /** The job's requests to suppliers. */
  asks: Pick<PartAsk, 'items' | 'at' | 'supplierId' | 'heard'>[];
  now: number;
  /** A request about it is on its way: prepared and not sent yet, or a queue of suppliers goes on by itself. */
  busy?: boolean;
  /** How many suppliers there are to ask about it who were not asked. */
  others?: number;
  /** The job's prices are asked of suppliers (made of a request in WhatsApp, or somebody was asked): a part nobody was asked about is asked too. */
  asking?: boolean;
}

export function linePill(i: Line, f: PillFacts): PillWord {
  // (A part of the draft's or another group's tab is asked about as any; one in the archive is not.)
  if (i.unconfirmed === true || !partsToPrice([{ ...i, unconfirmed: undefined }]).length) return 'price';
  if (f.busy) return 'wait';
  const at = silentFrom(i, f.asks);
  if (at === undefined) return f.asking && !i.unconfirmed && f.others ? 'ask' : 'price';
  if (at > f.now) return 'wait';
  return f.others ? 'ask' : 'price';
}

/** When a pill's word may change by itself: the first of the lines asked about to become silent. */
export function nextPill(items: OrderItem[], asks: PillFacts['asks'], now: number): number | undefined {
  const at = items.map((i) => (linePill(i, { asks, now }) === 'wait' ? silentFrom(i, asks) : undefined)).filter((x): x is number => x !== undefined && x > now);
  return at.length ? Math.min(...at) : undefined;
}
