import { describe, expect, it } from 'vitest';
import { cleanDetail, detailChips, detailInName, tidyDetail, withChip } from './lineDetail';

describe('a line’s description (v1.19.4)', () => {
  it('chips: one of each group, the words typed kept after them', () => {
    expect(withChip(undefined, 'kind', 'used')).toBe('Used');
    expect(withChip('Used', 'warranty', 'w3')).toBe('Used · Warranty 3 months');
    expect(withChip('Used · Warranty 3 months · from Sharjah', 'kind', 'copy')).toBe('Aftermarket · Warranty 3 months · from Sharjah');
    expect(withChip('Used · Warranty 3 months', 'warranty', null)).toBe('Used');
    expect(detailChips('Aftermarket · No warranty')).toEqual({ kind: 'copy', warranty: 'w0' });
    expect(cleanDetail('   ')).toBeUndefined();
  });

  it('taken out of the name where it was written', () => {
    expect(detailInName('BRAKE PADS USED 3 MONTHS WARRANTY')).toEqual({ name: 'BRAKE PADS', detail: 'Used · Warranty 3 months' });
    expect(detailInName('ALTERNATOR (USED) WARRANTY 1 MONTH')).toEqual({ name: 'ALTERNATOR', detail: 'Used · Warranty 1 month' });
    expect(detailInName('RADIATOR COPY')).toEqual({ name: 'RADIATOR', detail: 'Aftermarket' });
    expect(detailInName('HEADLIGHT LH GENUINE 12 MONTHS WARRANTY')).toEqual({ name: 'HEADLIGHT LH', detail: 'Genuine · Warranty 1 year' });
    expect(detailInName('ГЕНЕРАТОР Б/У ГАРАНТИЯ 3 МЕС')).toEqual({ name: 'ГЕНЕРАТОР', detail: 'Used · Warranty 3 months' });
    expect(detailInName('GEARBOX NO WARRANTY')).toEqual({ name: 'GEARBOX', detail: 'No warranty' });
    // nothing to take: none; only the words — left as it is
    expect(detailInName('FRONT BRAKE PADS')).toBeUndefined();
    expect(detailInName('USED')).toBeUndefined();
    // a word inside another is not one («ORGANIC», «COPYING»)
    expect(detailInName('ORGANIC COOLANT')).toBeUndefined();
  });

  it('v1.24.2: «not original» said no more — the old chip’s words read as the copy chip and shown, sent, kept as «Aftermarket»', () => {
    expect(detailChips('Aftermarket (not original) · No warranty')).toEqual({ kind: 'copy', warranty: 'w0' });
    expect(withChip('Aftermarket (not original) · from Sharjah', 'warranty', 'w3')).toBe('Aftermarket · Warranty 3 months · from Sharjah');
    expect(withChip('Aftermarket (not original)', 'kind', 'used')).toBe('Used');
    expect(tidyDetail('Aftermarket (not original) · Warranty 6 months')).toBe('Aftermarket · Warranty 6 months');
    expect(tidyDetail(' aftermarket ( not original ) ')).toBe('Aftermarket');
    expect(tidyDetail('Used · from Sharjah')).toBe('Used · from Sharjah');
    expect(tidyDetail('  ')).toBeUndefined();
    expect(cleanDetail('Aftermarket (not original)')).toBe('Aftermarket');
  });
});
