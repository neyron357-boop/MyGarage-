import { dubaiDate } from './dates';
import type { PayMethod } from './types';

/*
 * A transfer in: promised, or on the account? (v1.163, №37 вариант 2: «перевод спрашивает: „Пришёл на счёт?“ Пока не нажали „Да“, он
 * помечен в „Учёте“ — обещанное не спутать с пришедшим».) A reminder on the operation, not a state of its money: no sum, debt, profit or
 * cash box reads it.
 */

/** On a payment and an income: `false` — asked, nobody said «Да» yet; a moment (ISO) — when it was said. None — never asked. */
export type Arrived = string | false;

/** A transfer written down later than this after its day is written from the account itself: it is there, there is nothing to ask. */
export const ARRIVES_DAYS = 7;

/** Whether an operation that becomes a transfer now is asked about: money in, by a bank transfer, of these days. */
export const asksArrival = (o: { method: PayMethod; kind: 'in' | 'out'; date: string }, today = dubaiDate()): boolean =>
  o.kind === 'in' && o.method === 'transfer' && (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${o.date}T00:00:00Z`)) / 86_400_000 <= ARRIVES_DAYS;

/** Still asked: a transfer nobody said has come. (One made by another way since keeps nothing to ask.) */
export const awaitsArrival = (o: { method?: string; arrived?: Arrived }): boolean => o.method === 'transfer' && o.arrived === false;

/** What is kept once the way of an operation was changed: a transfer before and after — as it was; become one now — asked; no transfer — nothing. */
export const arrivalAfter = (was: { method: PayMethod; arrived?: Arrived }, now: { method: PayMethod; kind: 'in' | 'out'; date: string }, today?: string): Arrived | undefined =>
  now.method === was.method ? was.arrived : asksArrival(now, today) ? false : undefined;
