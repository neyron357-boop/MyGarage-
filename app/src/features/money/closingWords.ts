import type { TFunction } from 'i18next';
import type { ClosingShift } from '../../domain/closingMoves';
import { formatDate } from '../../domain/dates';
import { formatAed } from '../../domain/money';
import type { ClosingMove } from '../../domain/types';

/** «−10.00», «+10.00», «0.00». */
const signed = (fils: number) => `${fils > 0 ? '+' : fils < 0 ? '−' : ''}${formatAed(Math.abs(fils), undefined, false)}`;
const day = (d: string) => formatDate(d).slice(0, 5);

/** «Касса 27/12: 0.00 → −10.00» — a day counted already, its difference moved by what was just changed (v1.140). */
export const shiftWords = (t: TFunction, shifts: ClosingShift[] | undefined): string[] =>
  (shifts ?? []).map((s) => t('cash.shift', { day: day(s.date), was: signed(s.was), now: signed(s.now) }));

/** «Правка 28/12 · Test Shop · −10.00» — why the count differs, kept with it. */
export const moveWords = (t: TFunction, moved: ClosingMove[] | undefined): string[] =>
  (moved ?? []).map((m) => t('cash.moved', { day: day(m.at), what: m.what ?? '', sum: signed(m.byFils) }).replace(' ·  · ', ' · '));
