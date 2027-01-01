import { describe, expect, it } from 'vitest';
import { narrowRequest, requestParts } from './requestEdit';

/* v1.157 (№32): the request's words put right by the manager. Invented. */

const TEXT = 'Hello brother\nToyota Prado 2018\n\n1. FRONT BRAKE PADS — genuine please\n2. FRONT BRAKE DISC ×2\n3) OIL FILTER\n\nUrgent, 2 cars wait';
const ids = ['pads', 'disc', 'oil'];

describe('his words for some of the parts', () => {
  it('the other lines out, the rest counted again; his own words stay', () => {
    expect(narrowRequest(TEXT, ids, new Set(['disc', 'oil']))).toBe('Hello brother\nToyota Prado 2018\n\n1. FRONT BRAKE DISC ×2\n2) OIL FILTER\n\nUrgent, 2 cars wait');
  });
  it('all of them — as written', () => expect(narrowRequest(TEXT, ids, new Set(ids))).toBe(TEXT));
  it('none left, or the numbered lines are not the parts any more — the app writes its own', () => {
    expect(narrowRequest(TEXT, ids, new Set())).toBeUndefined();
    expect(narrowRequest('pads and disc please', ids, new Set(['disc']))).toBeUndefined();
  });
});

describe('the parts his words ask about', () => {
  const parts = [{ id: 'oil', name: 'OIL' }, { id: 'filter', name: 'OIL FILTER' }, { id: 'pads', name: 'FRONT BRAKE PADS' }];
  const of = (text: string) => requestParts(text, parts).map((p) => p.id);
  it('in the order he numbered them; one taken out is not asked about', () => {
    expect(of('1. Front brake pads\n2. oil filter (genuine)\n3. OIL')).toEqual(['pads', 'filter', 'oil']);
    expect(of('1. OIL FILTER')).toEqual(['filter']);
  });
  it('a line that names none, or no list at all — the parts as they were', () => {
    expect(of('1. that round thing')).toEqual(['oil', 'filter', 'pads']);
    expect(of('please prices for my car')).toEqual(['oil', 'filter', 'pads']);
  });
});
