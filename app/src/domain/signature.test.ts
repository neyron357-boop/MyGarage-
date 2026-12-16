import { describe, expect, it } from 'vitest';
import { garageLine, garageSigner, isSignatureLine, shortAddress, signatureLine, signed, smallCaps } from './signature';
import { parseReply } from './supplierReply';
import { partsRequestText } from '../services/messages';
import { supplierOrderText } from './supplierOrder';

describe('the garage signed under its requests, small (v1.19)', () => {
  it('small capitals of the name, in WhatsApp italics', () => {
    expect(smallCaps('Rukn Zamzam Garage LLC')).toBe('ʀᴜᴋɴ ᴢᴀᴍᴢᴀᴍ ɢᴀʀᴀɢᴇ ʟʟᴄ');
    expect(signatureLine('RUKN ZAMZAM GARAGE LLC')).toBe('_ʀᴜᴋɴ ᴢᴀᴍᴢᴀᴍ ɢᴀʀᴀɢᴇ ʟʟᴄ_');
    expect(signatureLine('  ')).toBe('');
    expect(signed('Hi', undefined)).toBe('Hi');
    expect(signed('Hi\n', 'Rukn')).toBe('Hi\n\n_ʀᴜᴋɴ_');
  });

  it('every request to a supplier ends with it; a supplier pasting it back is not read as an answer', () => {
    const text = partsRequestText({ make: 'Toyota', model: 'Camry', year: 2019 }, [{ titleEn: 'BRAKE PAD', qty: 1 }, { titleEn: 'OIL FILTER', qty: 1 }], { from: 'RUKN ZAMZAM GARAGE LLC' });
    const lines = text.split('\n');
    expect(lines.at(-1)).toBe('_ʀᴜᴋɴ ᴢᴀᴍᴢᴀᴍ ɢᴀʀᴀɢᴇ ʟʟᴄ_');
    expect(lines.at(-2)).toBe('');
    expect(isSignatureLine(lines.at(-1)!)).toBe(true);
    expect(isSignatureLine('BRAKE PAD 120')).toBe(false);
    expect(isSignatureLine('ok')).toBe(false);
    // the supplier copies the list with prices in it
    const answer = ['*Toyota Camry 2019*', '', '1. BRAKE PAD 120', '2. OIL FILTER 25', '', 'Price and availability, please: original / aftermarket?', '', '_ʀᴜᴋɴ ᴢᴀᴍᴢᴀᴍ ɢᴀʀᴀɢᴇ ʟʟᴄ_'].join('\n');
    const parsed = parseReply(answer, [{ name: 'BRAKE PAD', qty: 1 }, { name: 'OIL FILTER', qty: 1 }]);
    expect(parsed.lines.length).toBe(2);
    expect(parsed.unmatched ?? []).toEqual([]);
  });

  it('an order to a supplier is signed too', () => {
    const text = supplierOrderText({ title: 'Toyota Camry' }, [{ name: 'BRAKE PAD', qty: 1 }], { by: 'deliver' }, 'RUKN ZAMZAM GARAGE LLC');
    expect(text.endsWith('\n\n_ʀᴜᴋɴ ᴢᴀᴍᴢᴀᴍ ɢᴀʀᴀɢᴇ ʟʟᴄ_')).toBe(true);
  });
});

describe('the TRN and the address under the name (v1.88, note #67)', () => {
  const garage = { name: 'RUKN ZAMZAM GARAGE LLC', trn: '100 123 456 700 003', address: 'AL QUSAIS INDUSTRIAL 4, Dubai Uae' };

  it('the address short and written properly', () => {
    expect(shortAddress('AL QUSAIS INDUSTRIAL 4, Dubai Uae')).toBe('Al Qusais Industrial Area 4, Dubai');
    expect(shortAddress('al quoz industrial area 3, dubai, dubai, United Arab Emirates')).toBe('Al Quoz Industrial Area 3, Dubai');
    expect(shortAddress('Shop 12, JLT, Dubai, U.A.E.')).toBe('Shop 12, JLT, Dubai');
    expect(shortAddress('')).toBe('');
    expect(shortAddress(undefined)).toBe('');
  });

  it('every request ends with the name, then the TRN and the address', () => {
    const text = partsRequestText({ make: 'Mitsubishi', model: 'ASX', year: 2021 }, [{ titleEn: 'AC EVAPORATOR', qty: 1 }], { from: garageSigner(garage) });
    const lines = text.split('\n');
    expect(lines.at(-2)).toBe('_ʀᴜᴋɴ ᴢᴀᴍᴢᴀᴍ ɢᴀʀᴀɢᴇ ʟʟᴄ_');
    expect(lines.at(-1)).toBe('_TRN 100123456700003 · Al Qusais Industrial Area 4, Dubai_');
    expect(garageLine({ trn: '100123456700003' })).toBe('_TRN 100123456700003_');
    expect(garageLine({ address: 'Dubai' })).toBe('_Dubai_');
    expect(garageLine('RUKN')).toBe('');
    // the order and «ask again» too
    expect(supplierOrderText({ title: 'Toyota Camry' }, [{ name: 'BRAKE PAD', qty: 1 }], { by: 'deliver' }, garageSigner(garage))).toMatch(/_TRN 100123456700003 · Al Qusais Industrial Area 4, Dubai_$/);
  });

  it('a supplier pasting it back: the TRN is no price', () => {
    expect(isSignatureLine('_TRN 100123456700003 · Al Qusais Industrial Area 4, Dubai_')).toBe(true);
    expect(isSignatureLine('TRN: 100123456700003')).toBe(true);
    const answer = ['*Toyota Camry 2019*', '', '1. BRAKE PAD 120', '2. OIL FILTER 25', '', '_ʀᴜᴋɴ ᴢᴀᴍᴢᴀᴍ ɢᴀʀᴀɢᴇ ʟʟᴄ_', '_TRN 100123456700003 · Al Qusais Industrial Area 4, Dubai_'].join('\n');
    const parsed = parseReply(answer, [{ name: 'BRAKE PAD', qty: 1 }, { name: 'OIL FILTER', qty: 1 }]);
    expect(parsed.lines.length).toBe(2);
    expect(parsed.unmatched ?? []).toEqual([]);
  });
});
