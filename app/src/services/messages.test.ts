import { describe, expect, it } from 'vitest';
import type { Customer, EstimateVersion, Order, OrderItem, SnapshotItem, Vehicle } from '../domain/types';
import { chatGreeting, fullName, invoiceSend, invoiceTemplate, jobShareText, linesText, offerWhen, optionsText, partNamesText, quoteReminder, reportText, telegramChatUrl, versionMessage, whatsappUrl } from './messages';

describe('quotation message', () => {
  it('names the discount once, right before the total', () => {
    const line = (title: string, gross: number, kind: SnapshotItem['kind'] = 'labor'): SnapshotItem => ({ itemId: title, kind, block: 'A', title, qty: 1, unit: 'pcs', net: gross, vat: 0, gross });
    const v = {
      number: 1,
      language: 'en',
      items: [line('Oil change', 21000), line('Discount 10%', -2730, 'discount'), line('Brake pads', 6300, 'part'), line('Discount 10%', -500, 'discount')],
      fixedGross: 24070,
      maxGross: 24070,
      recommendedGross: 0,
      validUntil: '2026-11-17T08:00:00.000Z',
    } as EstimateVersion;
    const ctx = { customer: { name: 'Musa Khan' } as Customer, vehicle: { make: 'Nissan', model: 'Sunny', plate: { emirate: 'DXB', code: 'A', number: '12345' } } as Vehicle, order: { number: 7 } as Order, garageName: 'G' };
    const text = versionMessage(ctx, v);
    expect(text).toContain('• OIL CHANGE × 1 — 210.00 AED\n• BRAKE PADS × 1 — 63.00 AED\n\nDiscount 10%: -32.30 AED\nTotal: 240.70 AED');
  });
  it('v1.93: each line says how many, the price of one and its total; the Russian one too', () => {
    const v = { number: 1, language: 'en', items: [{ itemId: 'p', kind: 'part', block: 'A', title: 'Front brake pads', qty: 2, unit: 'pcs', net: 28571, vat: 1429, gross: 30000 }], fixedGross: 30000, maxGross: 30000, recommendedGross: 0, validUntil: '2026-11-17T08:00:00.000Z' } as unknown as EstimateVersion;
    const ctx = { customer: { name: 'Musa Khan' } as Customer, vehicle: { make: 'Nissan', model: 'Sunny', plate: { emirate: 'DXB', code: 'A', number: '12345' } } as Vehicle, order: { number: 7 } as Order, garageName: 'G' };
    expect(versionMessage(ctx, v)).toContain('• FRONT BRAKE PADS × 2 — 150.00 AED each = 300.00 AED');
    expect(versionMessage(ctx, { ...v, language: 'ru' })).toContain('× 2 — 150.00 AED за шт. = 300.00 AED');
  });
  it('a reminder is short: the job, its sum, how to answer (v0.99, audit С7)', () => {
    const v = { number: 1, language: 'en', items: [], fixedGross: 24070, maxGross: 24070, recommendedGross: 0, validUntil: '2026-11-17T08:00:00.000Z' } as unknown as EstimateVersion;
    const ctx = { customer: { name: 'Musa Khan' } as Customer, vehicle: { make: 'Nissan', model: 'Sunny', plate: { emirate: 'DXB', code: 'A', number: '12345' } } as Vehicle, order: { number: 7 } as Order, garageName: 'G' };
    expect(quoteReminder(ctx, v)).toBe('Musa Khan, a reminder about the quotation for your Nissan Sunny, job no. 7: 240.70 AED. If you agree, reply “Yes”. Thank you!');
  });
});

describe('the customer’s name (v1.63)', () => {
  it('is said whole — never cut at the first space («Mr Ahmed», not «Mr»)', () => {
    const v = { number: 1, language: 'en', items: [], fixedGross: 10500, maxGross: 10500, recommendedGross: 0, validUntil: '2026-11-17T08:00:00.000Z' } as unknown as EstimateVersion;
    const ctx = { customer: { name: ' Mr   Ahmed  Ali ' } as Customer, vehicle: { make: 'Nissan', model: 'Sunny', plate: { emirate: 'DXB', code: 'A', number: '12345' } } as Vehicle, order: { number: 7 } as Order, garageName: 'G' };
    expect(quoteReminder(ctx, v)).toMatch(/^Mr Ahmed Ali, a reminder/);
    expect(fullName('Mr  Ahmed')).toBe('Mr Ahmed');
    expect(fullName(undefined)).toBe('');
  });
});

describe('the greeting put into the customer’s chat (v1.108, note №116)', () => {
  const ctx = (o: object, v: object = {}) => ({ order: { docLanguage: 'en' }, customer: { name: '' }, vehicle: { make: 'Toyota', model: 'Camry', plate: { emirate: 'DXB', code: 'Q', number: '12345' }, ...v }, garageName: 'Test Garage', ...o }) as never;
  it('who writes and about which car; the name as typed, no name — none', () => {
    expect(chatGreeting(ctx({ customer: { name: 'Mr Ahmed Test' } }))).toBe('Hello Mr Ahmed Test! This is Test Garage. About your Toyota Camry (Dubai Q 12345): ');
    expect(chatGreeting(ctx({}))).toBe('Hello! This is Test Garage. About your Toyota Camry (Dubai Q 12345): ');
    expect(chatGreeting(ctx({ customer: { name: 'Мария' }, order: { docLanguage: 'ru' } }))).toMatch(/^Здравствуйте, Мария! Это Test Garage\. По вашей машине Toyota Camry \(/);
  });
  it('a car without a plate — no empty brackets', () => {
    expect(chatGreeting(ctx({}, { plate: { emirate: 'DXB', code: '', number: '' } }))).toBe('Hello! This is Test Garage. About your Toyota Camry: ');
  });
});

describe('the lines as text (copy)', () => {
  it('lists the car, the numbered lines with amounts, the discount and the total', () => {
    const item = (o: Partial<OrderItem>) => ({ kind: 'labor', qty: 1, unitPriceFils: 0, vatRateBp: 500, approvalState: 'draft', ...o }) as OrderItem;
    const text = linesText({ make: 'Honda', model: 'Accord', year: 2017, plate: { emirate: 'DXB', code: 'R', number: '7720' } }, [
      item({ titleEn: 'Front brake pads replacement', unitPriceFils: 10000 }),
      item({ kind: 'part', titleEn: 'Front brake pads (set)', qty: 2, unitPriceFils: 3000 }),
      item({ kind: 'part', titleEn: 'Oil filter' }),
    ], 'en');
    expect(text).toBe('Honda Accord 2017 · Dubai R 7720\n\n1. FRONT BRAKE PADS REPLACEMENT — 105.00 AED\n2. FRONT BRAKE PADS (SET) (2 × 31.50 AED) — 63.00 AED\n3. OIL FILTER — ?\n\nTotal: 168.00 AED (VAT 8.00 AED)');
  });
});

describe('the parts as text (copy)', () => {
  const item = (o: Partial<OrderItem>) => ({ kind: 'part', qty: 1, unitPriceFils: 5000, vatRateBp: 500, approvalState: 'draft', ...o }) as OrderItem;
  const lines = [item({ titleEn: 'Engine belt' }), item({ kind: 'labor', titleEn: 'Belt replacement' }), item({ titleEn: 'Spark plug', qty: 4 }), item({ titleRu: 'Ролик натяжителя' })];
  it('the car and its VIN on top, then the part names numbered, how many when more than one — no prices, no work', () => {
    expect(partNamesText(lines, 'en', { make: 'Honda', model: 'Civic', year: 2010, vin: 'jhmfd1671as402297' })).toBe(
      'Honda Civic 2010\nVIN JHMFD1671AS402297\n\n1. ENGINE BELT\n2. SPARK PLUG × 4\n3. РОЛИК НАТЯЖИТЕЛЯ',
    );
  });
  it('without a VIN or a year: what is known; with nothing known of the car — the parts alone', () => {
    expect(partNamesText(lines, 'en', { make: 'Honda', model: 'Civic' })).toBe('Honda Civic\n\n1. ENGINE BELT\n2. SPARK PLUG × 4\n3. РОЛИК НАТЯЖИТЕЛЯ');
    expect(partNamesText(lines, 'en', { make: '', model: '' })).toBe('1. ENGINE BELT\n2. SPARK PLUG × 4\n3. РОЛИК НАТЯЖИТЕЛЯ');
  });
});

describe('the job for the garage group', () => {
  it('the car, the customer by name only, the lines — no prices (v0.99, audit З35)', () => {
    const item = (o: Partial<OrderItem>) => ({ kind: 'labor', qty: 1, unitPriceFils: 0, vatRateBp: 500, approvalState: 'draft', ...o }) as OrderItem;
    const car = { make: 'Toyota', model: 'Camry', plate: { emirate: 'DXB', code: 'B', number: '213131' } } as Vehicle;
    const lines = [item({ titleEn: 'Oil change', unitPriceFils: 8000 }), item({ kind: 'part', titleEn: 'Brake pads', qty: 2, unitPriceFils: 5000 })];
    expect(jobShareText(car, { name: 'Nakash', type: 'individual' } as Customer, lines, 'ru')).toBe(
      'Toyota Camry · Дубай B 213131\nКлиент: Nakash\n\n1. OIL CHANGE\n2. BRAKE PADS × 2',
    );
    // A company by its name; no name — no line for it (and never the phone).
    expect(jobShareText(car, { name: 'Ali', type: 'company', companyName: 'Jaggie Trading' } as Customer, lines, 'en').split('\n')[1]).toBe('Customer: Jaggie Trading');
    expect(jobShareText(car, { name: '', type: 'individual', phone: '+971501234567' } as Customer, lines, 'en')).not.toMatch(/Customer|971/);
    // What the customer complains of, under the name — when it was written down.
    expect(jobShareText(car, { name: 'Nakash', type: 'individual' } as Customer, lines, 'ru', '  Стук спереди при торможении ').split('\n').slice(0, 4)).toEqual([
      'Toyota Camry · Дубай B 213131',
      'Клиент: Nakash',
      'Жалоба: Стук спереди при торможении',
      '',
    ]);
    expect(jobShareText(car, { name: '', type: 'individual' } as Customer, lines, 'en', 'AC not cooling').split('\n')[1]).toBe('Complaint: AC not cooling');
    expect(jobShareText(car, { name: 'Nakash', type: 'individual' } as Customer, lines, 'en', '   ')).not.toMatch(/Complaint/);
  });
});

describe('contact links', () => {
  it('opens the customer chat in Telegram by username or phone', () => {
    expect(telegramChatUrl('+971501234567', '@ivan_petrov')).toBe('https://t.me/ivan_petrov');
    expect(telegramChatUrl('+971501234567', 'ivan_petrov')).toBe('https://t.me/ivan_petrov');
    expect(telegramChatUrl('+971501234567')).toBe('https://t.me/+971501234567');
    expect(telegramChatUrl('+971501234567', '+971 55 987 6543')).toBe('https://t.me/+971559876543');
  });

  it('builds WhatsApp links with digits only', () => {
    expect(whatsappUrl('+971501234567', 'Привет')).toBe('https://wa.me/971501234567?text=%D0%9F%D1%80%D0%B8%D0%B2%D0%B5%D1%82');
  });
});

describe('the words with the invoice (audit 27/11)', () => {
  it('nothing to pay — the documents; the car here — ready; the car gone on debt — a payment reminder, never «ready»', () => {
    expect(invoiceTemplate('ready', 0)).toBe('documents');
    expect(invoiceTemplate('ready', 12500)).toBe('carReady');
    expect(invoiceTemplate('in_progress', 12500)).toBe('carReady');
    expect(invoiceTemplate('delivered', 12500)).toBe('paymentReminder');
    expect(invoiceTemplate('closed', 12500)).toBe('paymentReminder');
    expect(invoiceTemplate('delivered', 0)).toBe('documents');
  });

  it('v1.56.1: the car here — «ready» or only the invoice, chosen when sending; otherwise one message', () => {
    const ctx = { customer: { name: 'Musa Khan' } as Customer, vehicle: { make: 'Nissan', model: 'Sunny', plate: { emirate: 'DXB', code: 'A', number: '12345' } } as Vehicle, order: { number: 7 } as Order, garageName: 'G' };
    const inv = { number: 'INV-2026-7', buyer: { name: 'Musa Khan' } };
    const r = invoiceSend('ready', 12500, ctx, 'en', inv, 'AED 125.00');
    expect(r.template).toBe('carReady');
    expect(r.variants?.map((v) => v.template)).toEqual(['carReady', 'invoice']);
    expect(r.variants?.[1].text).toContain('INV-2026-7');
    expect(r.variants?.[1].text).not.toMatch(/ready/i);
    expect(invoiceSend('delivered', 12500, ctx, 'en', inv, 'AED 125.00').variants).toBeUndefined();
  });

  it('v1.135 (№160): a company is named as on its invoice, whatever its card says; a person — as on the card', () => {
    const say = (customer: Partial<Customer>, buyer: string, stage: Order['stage'] = 'ready') => {
      const ctx = { customer: customer as Customer, vehicle: { make: 'Nissan', model: 'Sunny', plate: { emirate: 'DXB', code: 'A', number: '12345' } } as Vehicle, order: { number: 7 } as Order, garageName: 'G' };
      const r = invoiceSend(stage, 12500, ctx, 'en', { number: 'INV-2026-7', buyer: { name: buyer } }, 'AED 125.00');
      return [r.text, ...(r.variants ?? []).map((v) => v.text)];
    };
    // the card shortened after the invoice was issued: every wording names what the PDF bears
    const texts = say({ type: 'company', name: 'EX Tours' }, 'EXAMPLE DESERT TOURS LLC');
    expect(texts).toHaveLength(3);
    for (const x of texts) expect(x.startsWith('EXAMPLE DESERT TOURS LLC, ')).toBe(true);
    expect(say({ type: 'company', name: 'EX Tours' }, 'EXAMPLE DESERT TOURS LLC', 'closed')[0]).toContain('EXAMPLE DESERT TOURS LLC');
    // a trade name beside the legal one; a card still a person's by its type
    expect(say({ type: 'company', name: 'EX Tours', companyName: 'EXAMPLE DESERT TOURS LLC' }, 'EXAMPLE DESERT TOURS LLC')[0]).toMatch(/^EXAMPLE DESERT TOURS LLC, /);
    expect(say({ type: 'individual', name: 'EX Tours' }, 'EXAMPLE DESERT TOURS LLC')[0]).toMatch(/^EXAMPLE DESERT TOURS LLC, /);
    expect(say({ type: 'company', name: 'EX Tours' }, '')[0]).toMatch(/^EX Tours, /);
    expect(say({ type: 'individual', name: 'Mr Examplov' }, 'Examplov')[0]).toMatch(/^Mr Examplov, /);
  });
});

describe('the PC audit of 11/12 (v1.69): what the customer reads', () => {
  const ctx = { customer: { name: 'Musa Khan' } as Customer, vehicle: { make: 'Nissan', model: 'Sunny', plate: { emirate: 'DXB', code: 'A', number: '12345' } } as Vehicle, order: { number: 353 } as Order, garageName: 'G' };
  it('«Отчёт» before «Готово» says the car is in work — what is done, what is left, no warranty (З3)', () => {
    const working = reportText(ctx, 'ru', { ready: false, done: ['Замена масла'], left: ['Замена колодок'], checks: [], warrantyMonths: 3 });
    expect(working).toContain('Заказ №353 в работе');
    expect(working).not.toMatch(/готов/);
    expect(working).toContain('✓ Замена масла');
    expect(working).toContain('Ещё делаем:\n• Замена колодок');
    expect(working).not.toContain('Гарантия');
    const ready = reportText(ctx, 'ru', { ready: true, done: ['Замена масла'], checks: [], warrantyMonths: 3 });
    expect(ready).toContain('Заказ №353 готов ✅');
    expect(ready).toContain('Гарантия на работу: 3 месяца');
    expect(reportText(ctx, 'en', { ready: false, done: [], left: ['Brake pads'], checks: [] })).toContain('Job no. 353 — in progress');
  });
  it('days of an offer in the words a person says them (C13)', () => {
    expect(offerWhen(2, 'ru')).toBe('через 2 дня');
    expect(offerWhen(5, 'ru')).toBe('через 5 дней');
    expect(offerWhen(21, 'ru')).toBe('через 21 день');
    expect(offerWhen(2, 'en')).toBe('in 2 days');
  });
  it('options name the part once, after the car (C6)', () => {
    expect(optionsText(ctx, 'ru', 'FRONT BUMPER', [{ kind: 'oem', gross: 100000 }])).toContain('Для Nissan Sunny (Дубай A 12345) есть варианты детали FRONT BUMPER:');
    expect(optionsText(ctx, 'en', 'FRONT BUMPER', [{ kind: 'oem', gross: 100000 }])).toContain('We have a few options for the FRONT BUMPER on your Nissan Sunny');
  });
  it('v1.160 (№40): two of a kind are told apart — the brand, the country, the warranty', () => {
    const ctx = { customer: { name: 'Musa Khan' } as Customer, vehicle: { make: 'Nissan', model: 'Sunny', plate: { emirate: 'DXB', code: 'A', number: '12345' } } as Vehicle, order: { number: 7 } as Order, garageName: 'G' };
    const text = optionsText(ctx, 'en', 'ALTERNATOR', [{ kind: 'aftermarket', months: 6, gross: 30450 }, { kind: 'aftermarket', country: 'KOREA', gross: 35700 }, { kind: 'aftermarket', brand: 'KYB', gross: 32000 }]);
    expect(text).toContain('1) Aftermarket, 6-month warranty — 304.50 AED');
    expect(text).toContain('2) Aftermarket, Korea — 357.00 AED');
    expect(text).toMatch(/3\) Aftermarket,? KYB — 320\.00 AED/);
  });
});
