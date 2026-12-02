import { describe, expect, it } from 'vitest';
import { cleanDetail, detailCaps, detailChips, detailInName, tidyDetail, withChip } from './lineDetail';

describe('a line’s description (v1.19.4)', () => {
  it('chips: one of each group, the words typed kept after them', () => {
    expect(withChip(undefined, 'kind', 'used')).toBe('USED');
    expect(withChip('Used', 'warranty', 'w3')).toBe('USED · WARRANTY 3 MONTHS');
    expect(withChip('Used · Warranty 3 months · from Sharjah', 'kind', 'copy')).toBe('AFTERMARKET · WARRANTY 3 MONTHS · FROM SHARJAH');
    expect(withChip('Used · Warranty 3 months', 'warranty', null)).toBe('USED');
    expect(detailChips('Aftermarket · No warranty')).toEqual({ kind: 'copy', warranty: 'w0' });
    expect(detailChips('AFTERMARKET · NO WARRANTY')).toEqual({ kind: 'copy', warranty: 'w0' });
    expect(cleanDetail('   ')).toBeUndefined();
  });

  it('taken out of the name where it was written', () => {
    expect(detailInName('BRAKE PADS USED 3 MONTHS WARRANTY')).toEqual({ name: 'BRAKE PADS', detail: 'USED · WARRANTY 3 MONTHS' });
    expect(detailInName('ALTERNATOR (USED) WARRANTY 1 MONTH')).toEqual({ name: 'ALTERNATOR', detail: 'USED · WARRANTY 1 MONTH' });
    expect(detailInName('RADIATOR COPY')).toEqual({ name: 'RADIATOR', detail: 'AFTERMARKET' });
    expect(detailInName('HEADLIGHT LH GENUINE 12 MONTHS WARRANTY')).toEqual({ name: 'HEADLIGHT LH', detail: 'GENUINE · WARRANTY 1 YEAR' });
    expect(detailInName('ГЕНЕРАТОР Б/У ГАРАНТИЯ 3 МЕС')).toEqual({ name: 'ГЕНЕРАТОР', detail: 'USED · WARRANTY 3 MONTHS' });
    expect(detailInName('GEARBOX NO WARRANTY')).toEqual({ name: 'GEARBOX', detail: 'NO WARRANTY' });
    // nothing to take: none; only the words — left as it is
    expect(detailInName('FRONT BRAKE PADS')).toBeUndefined();
    expect(detailInName('USED')).toBeUndefined();
    // a word inside another is not one («ORGANIC», «COPYING»)
    expect(detailInName('ORGANIC COOLANT')).toBeUndefined();
  });

  it('v1.24.2: «not original» said no more — the old chip’s words read as the copy chip and shown, sent, kept as «Aftermarket»', () => {
    expect(detailChips('Aftermarket (not original) · No warranty')).toEqual({ kind: 'copy', warranty: 'w0' });
    expect(withChip('Aftermarket (not original) · from Sharjah', 'warranty', 'w3')).toBe('AFTERMARKET · WARRANTY 3 MONTHS · FROM SHARJAH');
    expect(withChip('Aftermarket (not original)', 'kind', 'used')).toBe('USED');
    expect(tidyDetail('Aftermarket (not original) · Warranty 6 months')).toBe('AFTERMARKET · WARRANTY 6 MONTHS');
    expect(tidyDetail(' aftermarket ( not original ) ')).toBe('AFTERMARKET');
    expect(tidyDetail('  ')).toBeUndefined();
    expect(cleanDetail('Aftermarket (not original)')).toBe('AFTERMARKET');
  });

  it('v1.33: always in capitals — kept, shown and sent so, also those typed before', () => {
    expect(tidyDetail('Used · from Sharjah')).toBe('USED · FROM SHARJAH');
    expect(cleanDetail('  genuine   from dubai ')).toBe('GENUINE FROM DUBAI');
    // a version or an invoice keeps its words; shown in capitals
    expect(detailCaps('Aftermarket (not original)')).toBe('AFTERMARKET (NOT ORIGINAL)');
    expect(detailCaps(' б/у ')).toBe('Б/У');
    expect(detailCaps(undefined)).toBeUndefined();
  });
});
