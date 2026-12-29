import { describe, expect, it } from 'vitest';
import { detailFix, editDistance, nameFix, onlyTypos, siteOf, typosOf, vinFill } from './ai';

const NOW = new Date('2026-11-19T08:00:00Z');
const VIN = 'JTDBR42E39J016456'; // a Toyota (JT…), model year 2009 (10th: 9)
const empty = { make: '', model: '' };

describe('a VIN read by the AI', () => {
  const ai = { vin: VIN, make: 'TOYOTA', model: 'corolla', year: 2009, engine: '1.8L 4-cyl', body: 'sedan', confidence: 0.95, facts: { make: 'TOYOTA', year: '2009' } };
  it('fills what the card is missing, in the catalogue’s spelling', () => {
    expect(vinFill(empty, VIN, ai, NOW)).toEqual({ make: 'Toyota', model: 'Corolla', year: 2009, engine: '1.8L 4-cyl', type: 'sedan' });
  });
  it('never over what is typed; the same make typed — the rest filled', () => {
    expect(vinFill({ make: 'Toyota', model: 'Auris', year: 2010, engine: '2.0', type: 'suv' }, VIN, ai, NOW)).toEqual({});
    expect(vinFill({ make: 'toyota', model: '' }, VIN, ai, NOW)).toEqual({ model: 'Corolla', year: 2009, engine: '1.8L 4-cyl', type: 'sedan' });
  });
  it('takes nothing that disagrees with the VIN itself', () => {
    // A make not the VIN's maker (JT… is Toyota's).
    expect(vinFill(empty, VIN, { ...ai, make: 'Nissan' }, NOW)).toEqual({});
    // The card says another make: one of them is wrong — the model is not taken either.
    expect(vinFill({ make: 'Lexus', model: '' }, VIN, ai, NOW)).toEqual({});
    // A year the 10th character cannot be, or not the official decoder’s.
    expect(vinFill(empty, VIN, { ...ai, year: 2012 }, NOW).year).toBeUndefined();
    expect(vinFill(empty, VIN, { ...ai, year: 2009, facts: { year: '2010' } }, NOW).year).toBeUndefined();
    expect(vinFill(empty, VIN, { ...ai, year: 1979 }, NOW).year).toBeUndefined();
    // Not sure enough, another VIN, not a VIN, a body not one of the app's.
    expect(vinFill(empty, VIN, { ...ai, confidence: 0.4 }, NOW)).toEqual({});
    // v1.48 (the garage's own cars: the AI's wrong models came at 0.85–0.9): not surest — the VIN's own maker and year only
    expect(vinFill(empty, VIN, { ...ai, confidence: 0.9 }, NOW)).toEqual({ make: 'Toyota', year: 2009 });
    expect(vinFill(empty, VIN, { ...ai, confidence: 0.94 }, NOW).model).toBeUndefined();
    expect(vinFill(empty, VIN, { ...ai, vin: 'JTDBR42E39J016457' }, NOW)).toEqual({});
    expect(vinFill(empty, 'JTDBR42E39J01645', { ...ai, vin: 'JTDBR42E39J01645' }, NOW)).toEqual({});
    expect(vinFill(empty, VIN, { ...ai, body: 'hatchback' }, NOW).type).toBeUndefined();
  });
  it('v0.88: the card says another model (typed, or the garage’s own car of the same VIN): the AI’s engine and body are another car’s', () => {
    expect(vinFill({ make: 'Toyota', model: 'Auris' }, VIN, ai, NOW)).toEqual({ year: 2009 });
    // The same model under another spelling: the rest is taken.
    expect(vinFill({ make: 'Toyota', model: 'COROLLA' }, VIN, ai, NOW)).toEqual({ year: 2009, engine: '1.8L 4-cyl', type: 'sedan' });
  });
});

describe('a part’s name looked at by the AI', () => {
  it('counts a swap of two letters as one mistake', () => {
    expect(editDistance('ПЕЕРДНИЕ', 'ПЕРЕДНИЕ')).toBe(1);
    expect(editDistance('ALTERNATER', 'ALTERNATOR')).toBe(1);
  });
  it('only typing mistakes: the same words in the same order, numbers as typed', () => {
    expect(onlyTypos('КОЛОДКИ ТОРМАЗНЫЕ ПЕРДНИЕ', 'КОЛОДКИ ТОРМОЗНЫЕ ПЕРЕДНИЕ')).toBe(true);
    expect(onlyTypos('ALTERNATER BELT', 'ALTERNATOR BELT')).toBe(true);
    expect(onlyTypos('PADS', 'FRONT BRAKE PADS')).toBe(false);
    expect(onlyTypos('OIL FILTER', 'AIR FILTER')).toBe(false);
    expect(onlyTypos('TYRE 265/65 R17', 'TYRE 265/60 R17')).toBe(false);
    // v1.19: a word split or two joined — the same letters
    expect(onlyTypos('SHOCKABSORBER FRONT', 'SHOCK ABSORBER FRONT')).toBe(true);
    expect(onlyTypos('SHOKABSORBER', 'SHOCK ABSORBER')).toBe(true);
    expect(onlyTypos('AIR CON FILTER', 'AIRCON FILTER')).toBe(true);
    expect(onlyTypos('BRAKEPADS', 'FRONT BRAKE PADS')).toBe(false);
    expect(onlyTypos('TYRE 26565R17', 'TYRE 265 65 R17')).toBe(false);
  });
  it('puts the spelling right when sure; the English name for a name typed in Russian', () => {
    const r = nameFix('колодки тормазные пердние', { fixed: 'колодки тормозные передние', english: 'Front brake pads', isPart: true, confidence: 0.95 }, false);
    expect(r).toEqual({ title: 'КОЛОДКИ ТОРМОЗНЫЕ ПЕРЕДНИЕ', english: 'FRONT BRAKE PADS' });
    // Typed in English: the spelling only; an English name already there stays.
    expect(nameFix('alternater belt', { fixed: 'alternator belt', english: 'ALTERNATOR BELT', isPart: true, confidence: 0.98 }, false)).toEqual({ title: 'ALTERNATOR BELT' });
    expect(nameFix('колодки', { fixed: 'колодки', english: 'BRAKE PADS', isPart: true, confidence: 0.9 }, true)).toEqual({});
  });
  it('v1.132 (№156): a word the AI said its own way does not lose the typing mistakes beside it', () => {
    expect(nameFix('FROMT LOW ARM LEFT AND RIGHT', { fixed: 'FRONT LOWER ARM LEFT AND RIGHT', english: '', isPart: true, confidence: 0.95 }, false)).toEqual({ title: 'FRONT LOW ARM LEFT AND RIGHT' });
    expect(typosOf('FROMT LOW ARM', 'FRONT LOWER CONTROL ARM')).toBe('FRONT LOW ARM');
    // Its rewording alone changes nothing; another part is never put for a near one; numbers and short words as typed.
    expect(typosOf('LOW ARM BUSH BOTH SIDE', 'LOWER ARM BUSH BOTH SIDES')).toBe('LOW ARM BUSH BOTH SIDE');
    expect(nameFix('low  arm', { fixed: 'lower arm', english: '', isPart: true, confidence: 0.95 }, false)).toEqual({});
    expect(typosOf('OIL FILTER', 'AIR FILTER HOUSING')).toBe('OIL FILTER');
    expect(typosOf('TYRE 265/65R17', 'TIRES 265/60R17')).toBe('TYRE 265/65R17');
    // A side or a place glued to the word is never lost.
    for (const [typed, said] of [['FRBUMPER CLIPS', 'FRONT BUMPER CLIPS'], ['L/MIRROR COVER', 'LEFT MIRROR COVER'], ['LHDOR HANDLE', 'LEFT DOOR HANDLE'], ['FFENDR LINER', 'FRONT FENDER LINER'], ['DORRH GLASS', 'RIGHT DOOR GLASS'], ['ПБАМПЕР КЛИПСЫ', 'ПЕРЕДНИЙ БАМПЕР КЛИПСЫ']]) expect(typosOf(typed, said)).toBe(typed);
    expect(typosOf('RFONT MIRORR LOW', 'LOWER FRONT MIRROR')).toBe('FRONT MIRROR LOW');
    // The manager's own form of a word is not a mistake.
    expect(typosOf('ФАРА ПЕРЕДНИЙ', 'ПЕРЕДНЯЯ ФАРА В СБОРЕ')).toBe('ФАРА ПЕРЕДНИЙ');
  });
  it('changes nothing it is not sure of, or that is more than a typing mistake', () => {
    expect(nameFix('alternater', { fixed: 'alternator', english: 'ALTERNATOR', isPart: true, confidence: 0.5 }, false)).toEqual({});
    expect(nameFix('blah', { fixed: 'blah', english: 'BLAH', isPart: false, confidence: 0.9 }, false)).toEqual({});
    expect(nameFix('pads', { fixed: 'front brake pads', english: 'FRONT BRAKE PADS', isPart: true, confidence: 0.9 }, false)).toEqual({});
  });
});

describe('a picture’s site', () => {
  it('the host it came from, without www; nothing for what is not an address', () => {
    expect(siteOf('https://www.amayama.com/p/1')).toBe('amayama.com');
    expect(siteOf('IMG_0042.jpg')).toBe('');
  });
});

describe('v1.33: a line’s description looked at by the AI', () => {
  it('its spelling put right — only typing mistakes, sure; in capitals', () => {
    expect(detailFix('usd · waranty 3 monts', { fixed: 'used · warranty 3 months', english: 'USED · WARRANTY 3 MONTHS', confidence: 0.9 }, true)).toBe('USED · WARRANTY 3 MONTHS');
    expect(detailFix('genuin from japan', { fixed: 'genuine from japan', confidence: 0.9 }, true)).toBe('GENUINE FROM JAPAN');
    // not sure, nothing to put right, other words — none
    expect(detailFix('genuin from japan', { fixed: 'genuine from japan', confidence: 0.5 }, true)).toBeUndefined();
    expect(detailFix('FROM SHARJAH', { fixed: 'from Sharjah', confidence: 0.95 }, true)).toBeUndefined();
    expect(detailFix('from sharjah', { fixed: 'new from dubai warehouse', confidence: 0.95 }, true)).toBeUndefined();
    // a number is kept as typed
    expect(detailFix('waranty 3 months', { fixed: 'warranty 6 months', confidence: 0.95 }, true)).toBeUndefined();
  });

  it('typed in Russian for documents in English — its English words; for documents in Russian — its spelling only', () => {
    expect(detailFix('б/у гарантя 3 мес', { fixed: 'б/у гарантия 3 мес', english: 'Used · Warranty 3 months', confidence: 0.9 }, true)).toBe('USED · WARRANTY 3 MONTHS');
    expect(detailFix('б/у гарантя 3 мес', { fixed: 'б/у гарантия 3 мес', english: 'Used · Warranty 3 months', confidence: 0.9 }, false)).toBe('Б/У ГАРАНТИЯ 3 МЕС');
    // English said in Russian letters, or far longer than typed — none
    expect(detailFix('б/у', { english: 'б/у', confidence: 0.9 }, true)).toBeUndefined();
    expect(detailFix('б/у', { english: 'USED PART TAKEN FROM A JAPANESE CAR, CHECKED, WITH A WARRANTY OF THREE MONTHS', confidence: 0.9 }, true)).toBeUndefined();
  });
});
