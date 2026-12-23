import { parseReply } from '../domain/supplierReply';
import { describe, expect, it } from 'vitest';
import { chatLinkNumber } from '../domain/supplierBook';
import { partsRequestText, whatsappUrl } from './messages';

// v0.61.1: the list to a supplier goes by lines and lands in WhatsApp by itself (not pasted into a caption).
describe('the parts request to a supplier', () => {
  const car = { make: 'Toyota', model: 'Camry', year: 2018, vin: 'JTNB11HK5J3012345' };
  const parts = [
    { titleEn: 'front brake pads', partNumber: ' 04465-33471 ', qty: 1 },
    { titleEn: '', titleRu: 'Наконечник рулевой тяги', qty: 2 },
  ];

  it('a line a part, the car in bold, the question last', () => {
    expect(partsRequestText(car, parts)).toBe(
      [
        '*Toyota Camry 2018*',
        'VIN: JTNB11HK5J3012345',
        // v1.11: where it was built — a Toyota's maker code, so sure
        'Made in Japan',
        '',
        '1. FRONT BRAKE PADS (04465-33471)',
        '2. НАКОНЕЧНИК РУЛЕВОЙ ТЯГИ × 2',
        '',
        'PRICE ONLY — not an order yet.',
        'Price and availability, please: original / aftermarket?',
      ].join('\n'),
    );
  });

  it('with the sheets — their numbers are the list’s', () => {
    const text = partsRequestText(car, parts, { diagrams: true });
    expect(text.split('\n').slice(-3)).toEqual(['Diagrams in the photos — the same numbers.', 'PRICE ONLY — not an order yet.', 'Price and availability, please: original / aftermarket?']);
  });

  it('no car known — the list first, no blank line before it', () => {
    expect(partsRequestText({ make: '', model: '' }, parts.slice(0, 1))).toBe('1. FRONT BRAKE PADS (04465-33471)\n\nPRICE ONLY — not an order yet.\nPrice and availability, please: original / aftermarket?');
  });

  it('no line where it was built unless sure: a maker code of another make', () => {
    expect(partsRequestText({ ...car, vin: 'MMBJNKB40FD123456' }, parts)).not.toMatch(/Made in/);
    expect(partsRequestText({ ...car, vin: 'KMHD35LE2JU123456', make: 'Hyundai' }, parts)).toMatch(/^Made in Korea$/m);
  });

  // v1.110 (the calm-decisions audit, Н2): a tyre is priced by its size, year and country — asked at once
  it('a tyre among the parts: its size, year and country asked, before the question', () => {
    const tyre = { titleEn: 'tyre 205/55r16', qty: 4 };
    expect(partsRequestText({ make: '', model: '' }, [...parts.slice(0, 1), tyre]).split('\n')).toEqual(['1. FRONT BRAKE PADS (04465-33471)', '2. TYRE 205/55R16 × 4', '', 'Tyres: size, year (DOT), country?', 'PRICE ONLY — not an order yet.', 'Price and availability, please: original / aftermarket?']);
    expect(partsRequestText(car, [tyre], { used: true })).toMatch(/^Tyres: size, year \(DOT\), country\?$/m);
    expect(partsRequestText(car, [{ titleEn: 'TYRE PRESSURE SENSOR', qty: 1 }])).not.toMatch(/Tyres:/);
  });

  it('the link keeps the lines', () => {
    const url = whatsappUrl('+971501234567', partsRequestText(car, parts));
    expect(url).toMatch(/^https:\/\/wa\.me\/971501234567\?text=/);
    expect(decodeURIComponent(url.split('?text=')[1]).split('\n')).toHaveLength(9);
  });

  // v1.113 (the calm-decisions audit, A5, A21, Н8)
  it('says it is no order; both sides asked at once; the photos that go with it', () => {
    const both = { titleEn: 'LINK ROD LEFT AND RIGHT', qty: 2 };
    const text = partsRequestText(car, [both, { titleEn: 'FRONT BRAKE PADS', qty: 2 }], { photos: true });
    expect(text).toMatch(/^1\. LINK ROD LEFT AND RIGHT × 2 \(both sides in stock\?\)$/m);
    expect(text).toMatch(/^2\. FRONT BRAKE PADS × 2$/m);
    expect(text).toMatch(/^Photos of the parts attached\.\nPRICE ONLY — not an order yet\.\nPrice and availability/m);
    expect(partsRequestText(car, [both], { used: true })).toMatch(/^PRICE ONLY — not an order yet\.\nUsed parts/m);
    // sent back whole, none of it is his answer
    const ask = [{ name: 'LINK ROD LEFT AND RIGHT', qty: 2 }, { name: 'FRONT BRAKE PADS', qty: 2 }];
    expect(parseReply(text, ask, { make: 'Toyota' })).toMatchObject({ lines: [], unmatched: [] });
    const r = parseReply('1. LINK ROD LEFT AND RIGHT × 2 (both sides in stock?) 65x2 org', ask);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0].offers[0]).toMatchObject({ kind: 'oem', unitFils: 6500 });
    expect(r.lines[0].offers[0].note ?? '').toBe('');
  });

  it('a supplier’s own WhatsApp link: its number, so the list can go with it', () => {
    expect(chatLinkNumber('https://wa.me/971551112233')).toBe('+971551112233');
    expect(chatLinkNumber('https://wa.me/message/ABCDEF')).toBeUndefined();
  });
});
