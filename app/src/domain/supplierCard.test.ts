import { describe, expect, it } from 'vitest';
import { cardFill, cardNotes, cardNumber, cardRead, cardSite, cardTwin, type AiSupplierCard } from './supplierCard';
import type { Supplier } from './types';

// Made-up cards (no real card of the garage's suppliers): what the AI may say, and what the app takes of it.
const card: AiSupplierCard = {
  isCard: true,
  name: 'SAND FALCON AUTO SPARE PARTS TR. LLC',
  nameAr: 'صقر الرمال لتجارة قطع غيار السيارات',
  person: 'Mohammed Saleem',
  role: 'Sales Manager',
  phones: [
    { number: '06 534 1122', label: 'tel' },
    { number: '+971 55 123 4567', label: 'whatsapp' },
    { number: '06 534 1123', label: 'fax' },
    { number: '050-765-4321', label: 'mobile' },
  ],
  email: 'Info@SandFalcon-Parts.ae',
  website: 'https://www.sandfalcon-parts.ae/',
  address: 'Industrial Area 12',
  emirate: 'Sharjah',
  makes: ['nissan', 'TOYOTA', 'Lexus', 'Nisan Motors'],
  parts: 'new & used japanese parts, engines, gearboxes',
  condition: 'both',
  service: false,
  trn: '100 3456 7890 0003',
  confidence: 0.92,
};

describe('v1.74: a supplier off its business card', () => {
  it('takes a sure read: the name, the WhatsApp number first, then mobiles, then the landline; the fax apart', () => {
    const r = cardRead(card)!;
    expect(r.name).toBe('SAND FALCON AUTO SPARE PARTS TR. LLC');
    expect(r.nameAr).toBe('صقر الرمال لتجارة قطع غيار السيارات');
    expect(r.phones).toEqual(['+971551234567', '+971507654321', '+97165341122']);
    expect(r.whatsapp).toBe('+971551234567');
    expect(r.fax).toBe('+97165341123');
    expect(r.person).toBe('Mohammed Saleem — Sales Manager');
    expect(r.email).toBe('info@sandfalcon-parts.ae');
    expect(r.website).toBe('www.sandfalcon-parts.ae');
    expect(r.address).toBe('Industrial Area 12, Sharjah');
    expect(r.makes).toEqual(['Nissan', 'Toyota', 'Lexus']);
    expect(r.condition).toBe('both');
    expect(r.service).toBeUndefined();
    expect(r.trn).toBe('100345678900003');
  });

  it('takes nothing when not sure, not a card, or nothing to keep', () => {
    expect(cardRead({ ...card, confidence: 0.3 })).toBeUndefined();
    expect(cardRead({ ...card, isCard: false })).toBeUndefined();
    expect(cardRead({ isCard: true, name: '', phones: [{ number: '12', label: 'tel' }], confidence: 0.9 })).toBeUndefined();
    expect(cardRead(undefined)).toBeUndefined();
  });

  it('a name only in Arabic — its English form; no business name — the person’s', () => {
    const ar = cardRead({ isCard: true, name: 'ورشة النجمة الذهبية', phones: [{ number: '052 987 6543', label: 'mobile' }], service: true, confidence: 0.8 })!;
    expect(ar.nameAr).toBe('ورشة النجمة الذهبية');
    expect(ar.name).toMatch(/[A-Za-z]{3}/);
    expect(ar.service).toBe(true);
    const dealer = cardRead({ isCard: true, name: '', person: 'Rashid Khan', role: 'Used parts', phones: [{ number: '0551112233', label: 'mobile' }], confidence: 0.8 })!;
    expect(dealer.name).toBe('Rashid Khan');
    expect(dealer.person).toBeUndefined();
  });

  it('numbers: a UAE one however printed; abroad only with its code; toll-free, short, a TRN — none', () => {
    expect(cardNumber('+971 (0)55 123 4567')).toBe('+971551234567');
    expect(cardNumber('00971 4 333 4455')).toBe('+97143334455');
    expect(cardNumber('055-1234567')).toBe('+971551234567');
    expect(cardNumber('+86 138 0013 8000')).toBe('+8613800138000');
    expect(cardNumber('800 4455')).toBeUndefined();
    expect(cardNumber('5341122')).toBeUndefined();
    expect(cardNumber('100345678900003')).toBeUndefined();
    expect(cardSite('www.example.ae')).toBe('www.example.ae');
    expect(cardSite('not a site')).toBeUndefined();
  });

  it('writes the TRN and the e-mail as a paper writes them, who to ask for, the site and the fax', () => {
    expect(cardNotes(cardRead(card)!)).toEqual(['Mohammed Saleem — Sales Manager', 'TRN 100345678900003 · info@sandfalcon-parts.ae', 'www.sandfalcon-parts.ae', 'Fax +971 6 534 1123']);
  });

  it('fills only what is empty: what was typed stays, the other numbers join, the notes get only new lines', () => {
    const r = cardRead(card)!;
    const fresh = cardFill<Partial<Supplier>>({}, r);
    expect(fresh.next.name).toBe('SAND FALCON AUTO SPARE PARTS TR. LLC');
    expect(fresh.next.phone).toBe('+971551234567');
    expect(fresh.next.phones).toEqual(['+971507654321', '+97165341122']);
    expect(fresh.next.makes).toEqual(['Nissan', 'Toyota', 'Lexus']);
    expect(fresh.filled).toEqual(['name', 'nameAr', 'phone', 'phones', 'address', 'makes', 'parts', 'condition', 'notes']);

    const typed = cardFill<Partial<Supplier>>({ name: 'Sand Falcon', phone: '050 765 4321', makes: ['Mazda'], condition: 'used', notes: 'TRN 100345678900003 · info@sandfalcon-parts.ae' }, r);
    expect(typed.next.name).toBe('Sand Falcon');
    expect(typed.next.phone).toBe('050 765 4321');
    expect(typed.next.phones).toEqual(['+971551234567', '+97165341122']);
    expect(typed.next.makes).toEqual(['Mazda']);
    expect(typed.next.condition).toBe('used');
    expect(typed.next.notes).toBe('TRN 100345678900003 · info@sandfalcon-parts.ae\nMohammed Saleem — Sales Manager\nwww.sandfalcon-parts.ae\nFax +971 6 534 1123');
    expect(typed.filled).not.toContain('name');
    expect(typed.filled).not.toContain('makes');
  });

  it('finds the supplier already in the base by any of its numbers, else by its name without the company words', () => {
    const r = cardRead(card)!;
    const base = [
      { id: 'a', name: 'Other', phone: '+971501112233', createdAt: '' },
      { id: 'b', name: 'Falcon Two', phones: ['06 534 1122'], createdAt: '' },
      { id: 'c', name: 'Sand Falcon Auto Spare Parts', createdAt: '' },
    ] as Supplier[];
    expect(cardTwin(base, r)?.id).toBe('b');
    expect(cardTwin(base.filter((s) => s.id !== 'b'), r)?.id).toBe('c');
    expect(cardTwin([{ ...base[2], archivedAt: '2026-12-01' }], r)).toBeUndefined();
    expect(cardTwin(base, r, 'b')?.id).toBe('c');
  });
});
