import { describe, expect, it } from 'vitest';
import { countLines, narrowRequest, requestParts } from './requestEdit';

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

it('v1.164.1: a line taken out, the numbers left — counted from one again', () => expect(countLines('Salam\n1. PADS\n 3) RADIATOR\n2 cars wait')).toBe('Salam\n1. PADS\n 2) RADIATOR\n2 cars wait'));

describe('the parts his words ask about', () => {
  const parts = [{ id: 'oil', name: 'OIL' }, { id: 'filter', name: 'OIL FILTER' }, { id: 'pads', name: 'FRONT BRAKE PADS' }];
  const of = (text: string, list = parts) => {
    const r = requestParts(text, list);
    return r.unclear ?? r.parts.map((p) => p.id);
  };
  const job = [{ id: 'pads', name: 'FRONT BRAKE PADS' }, { id: 'oil', name: 'OIL FILTER' }, { id: 'rad', name: 'RADIATOR' }];
  it('in the order he numbered them; one taken out is not asked about', () => {
    expect(of('1. Front brake pads\n2. oil filter (genuine)\n3. OIL')).toEqual(['pads', 'filter', 'oil']);
    expect(of('1. OIL FILTER')).toEqual(['filter']);
    expect(of('1. OIL')).toEqual(['oil']);
  });
  it('no list at all — the parts as they were', () => expect(of('please prices for my car')).toEqual(['oil', 'filter', 'pads']));
  it('v1.164.1: one out, another in his own words or with a letter wrong — each its own part', () => {
    expect(of('1. FRONT PADS ORIGINAL\n2. RADIATOR', job)).toEqual(['pads', 'rad']);
    expect(of('1. FRONT BRAKE PAD\n2. RADIATOR', job)).toEqual(['pads', 'rad']);
    expect(of('1. FRONT BRAKE PADS\n2. RADIATR x1', job)).toEqual(['pads', 'rad']);
    expect(of('1. OIL FILTRE', parts)).toEqual(['filter']);
  });
  it('…swapped and one in his own words', () => {
    expect(of('1. RADIATOR\n2. OIL FILTER\n3. front pads, original', job)).toEqual(['rad', 'oil', 'pads']);
    expect(of('1. DISC original\n2. PADS original', [{ id: 'pads', name: 'FRONT BRAKE PADS' }, { id: 'disc', name: 'FRONT BRAKE DISC' }])).toEqual(['disc', 'pads']);
  });
  it('as many lines as parts — a name of his own stands in the same place', () => {
    expect(of('1. that round thing\n2. OIL FILTER\n3. cooler', job)).toEqual(['pads', 'oil', 'rad']);
  });
  it('which part it is is not plain — the line is said, nothing is guessed', () => {
    expect(of('1. that round thing')).toBe('1. that round thing');
    expect(of('1. FRONT BRAKE PADS\n2) cooler', job)).toBe('2) cooler');
    // another part, near by its words
    expect(of('1. AIR FILTER\n2. RADIATOR', job)).toBe('1. AIR FILTER');
    expect(of('1. BRAKE FLUID\n2. RADIATOR', job)).toBe('1. BRAKE FLUID');
    // two it could be
    const shocks = [{ id: 'l', name: 'SHOCK ABSORBER LEFT' }, { id: 'r', name: 'SHOCK ABSORBER RIGHT' }, { id: 'oil', name: 'OIL FILTER' }];
    expect(of('1. SHOCK ABSORBER\n2. OIL FILTER', shocks)).toBe('1. SHOCK ABSORBER');
    expect(of('1. RH shock absorber\n2. OIL FILTER', shocks)).toEqual(['r', 'oil']);
    // two parts in one line — one price for both
    expect(of('1. FRONT BRAKE PADS + OIL FILTER\n2. RADIATOR', job)).toBe('1. FRONT BRAKE PADS + OIL FILTER');
    // one more than there are parts, one out and a new one at the end, a number with nothing after it
    expect(of('1. FRONT BRAKE PADS\n2. OIL FILTER\n3. RADIATOR\n4. COOLANT', job)).toBe('4. COOLANT');
    expect(of('1. OIL FILTER\n2. RADIATOR\n3. COOLANT', job)).toBe('3. COOLANT');
    expect(of('1. FRONT BRAKE PADS\n2. \n3. RADIATOR', job)).toBe('2.');
  });
  it('two lines of one name — in their order', () => {
    const two = [{ id: 'a', name: 'HOSE' }, { id: 'b', name: 'HOSE' }, { id: 'c', name: 'PUMP' }];
    expect(of('1. HOSE\n2. HOSE\n3. PUMP', two)).toEqual(['a', 'b', 'c']);
    expect(of('1. HOSE\n2. PUMP', two)).toEqual(['a', 'c']);
  });
});
