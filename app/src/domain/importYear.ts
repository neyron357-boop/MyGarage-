import type { Vehicle } from './types';
import { vinYear } from './vin';

/*
 * v1.140 (the audit of 30/12, №16): the previous program put the year of the import into cars whose year it did not know — «2026» went on
 * to quotes, requests to the shops, the VIN's check. The owner: «Очистить» — only where nothing says it is so.
 */
export const IMPORT_YEAR = 2026;

/** An imported car whose «2026» neither its VIN nor its registration card says. */
export function importedYearDoubt(v: Pick<Vehicle, 'id' | 'year' | 'vin' | 'vinAi' | 'yearWas'>): boolean {
  // (2026 there again after it was cleared — a person's word, or a document's)
  return !v.yearWas && v.id.startsWith('ec-v-') && v.year === IMPORT_YEAR && vinYear(v.vin ?? '') !== IMPORT_YEAR && !v.vinAi?.filled?.includes('year');
}
