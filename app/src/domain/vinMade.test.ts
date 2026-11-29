import { describe, expect, it } from 'vitest';
import { parseReply } from './supplierReply';
import { builtIn, checkDigitOk, makeMatches, pickVin, vinCountry, type VinRead } from './vin';

/*
 * v1.11 — where a car was built, by its VIN (ISO 3780), said only when sure; and what the garage's own VIN photos taught
 * (their maker codes; a «VIN» with no country is never proven). Every VIN here is made up.
 */

/** A made-up VIN with its check digit put right. */
const adding = (v: string) => [...'0123456789X'].map((c) => v.slice(0, 8) + c + v.slice(9)).find(checkDigitOk)!;

describe('v1.11: the country a VIN was built in', () => {
  it('ISO 3780: the first character and the range of the second', () => {
    expect(vinCountry('JTMHV05J604123456')).toBe('JP');
    expect(vinCountry('KMHD35LE2JU123456')).toBe('KR');
    expect(vinCountry('5NPE24AF6GH123456')).toBe('US');
    expect(vinCountry('2CTALDEW5A6123456')).toBe('CA');
    expect(vinCountry('MR0FZ22G1J1123456')).toBe('TH');
    expect(vinCountry('MMBJNKB40FD123456')).toBe('TH');
    expect(vinCountry('MALA841CBJM123456')).toBe('IN');
    expect(vinCountry('LJ12EKS17L4123456')).toBe('CN');
    // the ranges the old table had wrong: Tesla's USA (7F–70), Taiwan (RF–RK), the UAE (RA–RE), Slovakia (U5–U7)
    expect(vinCountry('7SAYGDEE1NF123456')).toBe('US');
    expect(vinCountry('RKLBB9HE1J5123456')).toBe('TW');
    expect(vinCountry('RA1AB2CD3EF123456')).toBe('AE');
    expect(vinCountry('U5YPB81ABHL123456')).toBe('SK');
    // no country has these
    expect(vinCountry('E2123456789012345')).toBeUndefined();
    expect(vinCountry('IA123')).toBeUndefined();
  });
  it('said only when sure: the maker code its make — or, not known, the VIN adding up', () => {
    // a Gulf Mitsubishi: no check digit, its maker code a Mitsubishi's — Japan
    expect(builtIn('JMYLRV93W5J123456', 'Mitsubishi')).toBe('JP');
    // the card says Toyota, the VIN is a Mitsubishi's — not said
    expect(builtIn('MMBJNKB40FD123456', 'Toyota')).toBeUndefined();
    // a maker the table does not know: only when it adds up
    const unknown = adding('KNMAB12CD3E123456');
    expect(builtIn(unknown, '')).toBe('KR');
    expect(builtIn(unknown.slice(0, 8) + (unknown[8] === '1' ? '2' : '1') + unknown.slice(9), '')).toBeUndefined();
    expect(builtIn('', 'Toyota')).toBeUndefined();
  });
  it('the maker codes of the garage’s own cars: Mazda’s SUVs, JAC, GM’s Canadian plant', () => {
    expect(makeMatches('JM7KF4WLAG0123456', 'Mazda')).toBe(true);
    expect(makeMatches('JM8KE4W77E0123456', 'Mazda')).toBe(true);
    expect(makeMatches('LJ12EKS17L4123456', 'JAC')).toBe(true);
    expect(makeMatches('2CTALDEW5A6123456', 'GMC')).toBe(true);
  });
});

describe('v1.11: a «VIN» of no country is never proven', () => {
  it('a card’s other numbers read twice as one, adding up by chance — not sure', () => {
    const fake = adding('E2A10B20C7RD15000');
    expect(vinCountry(fake)).toBeUndefined();
    const reads: VinRead[] = [
      { vin: fake, source: 'p1:a' },
      { vin: fake, source: 'p1:b' },
    ];
    expect(pickVin(reads, [], {}).sure).toBe(false);
    // a country's code, but no maker's — and the card is a make the table knows: not proven (a candidate to look at)
    const another = adding('EA2B0C1D7RD150000');
    expect(vinCountry(another)).toBe('ET');
    expect(pickVin(reads.map((r) => ({ ...r, vin: another })), [], { make: 'Suzuki' }).sure).toBe(false);
    expect(pickVin(reads.map((r) => ({ ...r, vin: another })), [], { make: 'Suzuki' }).vin).toBe(another);
    // the same reads of a real one are
    const real = adding('JTMHV05J004123456');
    expect(pickVin(reads.map((r) => ({ ...r, vin: real })), [], { make: 'Toyota' }).sure).toBe(true);
  });
});

describe('v1.11: «Made in …» in a supplier’s answer is our own line', () => {
  it('copied back with the prices — not taken for a part', () => {
    const r = parseReply('*Toyota Camry 2018*\nVIN: JTNB11HK5J3012345\nMade in Japan\n1. FRONT BRAKE PADS 180', [{ name: 'FRONT BRAKE PADS', qty: 1 }]);
    expect(r.lines.map((l) => l.index)).toEqual([0]);
    expect(r.unmatched).toEqual([]);
  });
});
