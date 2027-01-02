import 'fake-indexeddb/auto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import product from '../product.json';
import { phoneStart, phoneTyped } from './domain/countries';

/*
 * A garage that installs the candidate never sees the details of the one the app was first made for: not in the sources, not in a new
 * base, not put into settings that are there (the build itself — `npm run clean:check`). What is looked for is kept as hashes only
 * (scripts/clean-marks.cjs).
 */
type Marks = { marksIn: (text: string, o?: { code?: boolean }) => string[]; hash: (s: string) => string; tokens: (s: string) => Iterable<string>; MARKS: Set<string> };
const { marksIn, hash, tokens, MARKS } = createRequire(import.meta.url)('../scripts/clean-marks.cjs') as Marks;

const app = join(__dirname, '..');
const walk = (at: string): string[] => (statSync(at).isDirectory() ? readdirSync(at).flatMap((f) => walk(join(at, f))) : [at]);
const files = ['src', 'public', 'owner', 'scripts', 'e2e', 'index.html', 'car.html', 'owner.html', 'mechanic.html', 'product.json', 'vite.config.ts']
  .flatMap((f) => walk(join(app, f)))
  .filter((f) => /\.(tsx?|[cm]?js|html|json|svg|css|webmanifest|md|txt|csv)$/.test(f) && !/public\/ocr\/|[\\/]shots[\\/]/.test(f))
  .map((f) => ({ name: relative(app, f).replace(/\\/g, '/'), text: readFileSync(f, 'utf8') }));
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('the first garage’s details', () => {
  it('the search finds what it looks for, however it is written', () => {
    expect(MARKS.size).toBeGreaterThan(10);
    for (const x of ['Some Garage', 'ꜱᴏᴍᴇ ɢᴀʀᴀɢᴇ', "'SOME  GARAGE',"]) expect([...tokens(x)].map(hash)).toContain(hash('some garage'));
    for (const x of ['+971 50 000 0101', '050-000-0101', '(971)500000101']) expect([...tokens(x)]).toContain('500000101');
    expect([...tokens('mail: Hello@Example.com, x')]).toContain('hello@example.com');
  });

  it('are in no file of the app', () => {
    expect(files.length).toBeGreaterThan(1000);
    expect(files.filter((f) => marksIn(f.text).length).map((f) => f.name)).toEqual([]);
    // (the names of its people — in what the app itself says; a designer of that name may be thanked in a comment)
    expect(files.filter((f) => f.name.startsWith('src/') && marksIn(code(f.text), { code: true }).length).map((f) => f.name)).toEqual([]);
  }, 60_000);

  it('its logo is gone', () => expect(existsSync(join(app, 'src/services/brandLogo.ts'))).toBe(false));
});

describe('a new base', () => {
  // As a person's device starts: without the checks' own garage (services/newGarage.ts).
  const fresh = async () => {
    vi.resetModules();
    delete (globalThis as { testGarage?: unknown }).testGarage;
    const dbm = await import('./db/db');
    dbm.setDb(new dbm.GarageDB(`clean-${dbm.uid()}`));
    return { dbm, seed: await import('./services/seed'), settings: await import('./services/settings'), first: await import('./services/firstStart'), sync: await import('./services/sync/config'), product: await import('./product') };
  };
  let m: Awaited<ReturnType<typeof fresh>>;
  beforeEach(async () => {
    m = await fresh();
  });

  it('has nobody’s name, tax number, logo or Arabic name; its lists name no one', async () => {
    await m.seed.ensureSeed();
    const row = (await m.dbm.db.settings.get('main'))!;
    expect([row.name, row.trn, row.address, row.phone, row.email, row.bankDetails, row.googleMapsUrl]).toEqual(['', '', '', '', '', '', '']);
    expect([row.nameAr, row.addressAr, row.logoDataUrl, row.country, row.owner]).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(await m.settings.getSettings()).toEqual(row);
    const all = JSON.stringify(await Promise.all(m.dbm.db.tables.map((t) => t.toArray())));
    expect(marksIn(all)).toEqual([]);
    expect(marksIn(all, { code: true })).toEqual([]);
    expect((await m.dbm.db.incomeCategories.toArray()).map((c) => c.code).sort()).toEqual(['other', 'sales', 'service']);
  });

  it('settings that are there are not touched by a start — a placeholder name, none, one’s own', async () => {
    const { DEFAULT_SETTINGS } = m.settings;
    for (const was of [{ name: 'MyGarage' }, { name: '' }, { name: 'Other Garage', trn: '100000000000003' }]) {
      const row = { ...DEFAULT_SETTINGS, ...was, docFooter: { en: 'Thank you for choosing us!' } };
      delete (row as { docFooterAr?: string }).docFooterAr;
      await m.dbm.db.settings.put(row);
      await m.seed.ensureSeed();
      expect(await m.dbm.db.settings.get('main')).toEqual(row);
    }
  });

  it('the first step: asked of an empty base with no name; the name, the country, the phone kept, the rules as they were', async () => {
    await m.seed.ensureSeed();
    expect(await m.first.firstStepNeeded()).toBe(true);
    const { vatRateBp } = await m.settings.getSettings();
    await expect(m.first.createGarage({ name: '  ', country: 'KZ', phone: '' })).rejects.toThrow('err.garageName');
    await expect(m.first.createGarage({ name: product.name, country: 'KZ', phone: '' })).rejects.toThrow('err.garageName');
    await m.first.createGarage({ name: '  Test   Auto Service ', country: 'KZ', phone: '+7 701 000 00 01' });
    expect(await m.settings.getSettings()).toMatchObject({ name: 'Test Auto Service', country: 'KZ', phone: '+7 701 000 00 01', setupDone: true, trn: '', vatRateBp });
    expect(await m.first.firstStepNeeded()).toBe(false);
  });

  it('the first step: never over work that is here, nor on a garage’s other device — and nothing is written there', async () => {
    await m.seed.ensureSeed();
    await m.dbm.db.orders.add({ id: 'o1', number: 1, customerId: 'c', vehicleId: 'v', stage: 'booked', createdAt: '2027-01-01T08:00:00.000Z' } as never);
    expect(await m.first.firstStepNeeded()).toBe(false);
    await m.dbm.db.orders.clear();
    expect(await m.first.firstStepNeeded()).toBe(true);
    // Connected, its data on the way: no step, and a name typed somewhere all the same is not written over the garage's.
    m.sync.setSyncConfig({ url: 'https://garage.example', token: 't', deviceId: 'd', deviceName: 'PC', pairedAt: '2027-01-01T08:00:00.000Z' });
    expect(await m.first.firstStepNeeded()).toBe(false);
    m.sync.setSyncState({ refill: true });
    await expect(m.first.nameGarage('Test Auto Service')).rejects.toThrow('err.dataComing');
    await m.dbm.db.settings.clear();
    m.sync.setSyncState({ refill: false });
    await expect(m.first.nameGarage('Test Auto Service')).rejects.toThrow('err.dataComing');
    expect(await m.dbm.db.settings.count()).toBe(0);
    // Left half way through: what is here is a part of a garage's data.
    m.sync.setSyncConfig(null);
    await m.seed.ensureSeed();
    m.sync.setSyncState({ part: true });
    expect(await m.first.firstStepNeeded()).toBe(false);
  });

  it('an invoice in nobody’s name is not made; named — it is the garage’s', async () => {
    await m.seed.ensureSeed();
    const { createCustomer, createVehicle } = await import('./services/customers');
    const { createOrder } = await import('./services/orders');
    const { addItem } = await import('./services/estimate');
    const { quickInvoice } = await import('./services/money');
    const c = await createCustomer({ name: 'Test Driver', phone: '', preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual' });
    const v = await createVehicle(c.id, { plate: { emirate: 'DXB', code: 'A', number: '11111' }, make: 'Toyota', model: 'Camry' });
    const o = await createOrder({ customerId: c.id, vehicleId: v.id, complaint: '', arrivedNow: true });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', qty: 1, unitPriceFils: 10000 });
    await expect(quickInvoice(o.id)).rejects.toThrow('err.garageName');
    expect([await m.dbm.db.invoices.count(), await m.dbm.db.versions.count()]).toEqual([0, 0]);
    await m.first.nameGarage('Test Auto Service');
    const inv = await quickInvoice(o.id);
    expect(inv.seller).toMatchObject({ name: 'Test Auto Service', trn: '' });
    // No tax number — no tax invoice, and no empty place for the number.
    const { invoicePageOf } = await import('./domain/invoicePage');
    const page = (trn: string, credit = false) =>
      invoicePageOf({ invoice: { ...inv, seller: { ...inv.seller, trn }, ...(credit ? { type: 'credit_note' as const } : {}) }, invoices: [inv], payments: [], customer: c, vehicle: v, settings: m.settings.DEFAULT_SETTINGS }).codes!.qrText.split('\n');
    expect(page('').slice(0, 2)).toEqual(['Test Auto Service', `Invoice ${inv.number}`]);
    expect(page('', true)[1]).toBe(`Credit Note ${inv.number}`);
    expect(page('100000000000003').slice(0, 3)).toEqual(['Test Auto Service', 'TRN 100000000000003', `Tax Invoice ${inv.number}`]);
    expect(page('100000000000003', true)[2]).toBe(`Tax Credit Note ${inv.number}`);
  });

  it('a quote in nobody’s name does not go to a customer and is not drawn; a yes given in person is still written down', async () => {
    await m.seed.ensureSeed();
    const { checkIn } = await import('./services/orders');
    const { addItem, previewVersion, sendVersion } = await import('./services/estimate');
    const docs = await import('./services/documents');
    const o = await checkIn({ plate: { emirate: 'DXB', code: 'A', number: '11111' }, make: 'Toyota', model: 'Camry', name: 'Test Driver', phone: '', docLanguage: 'en', complaint: '', arrivedNow: true });
    await addItem(o.id, { kind: 'labor', block: 'A', titleEn: 'LABOUR CHARGE', qty: 1, unitPriceFils: 10000 });
    const stop = 'err.garageName';
    await expect(previewVersion(o.id, { via: 'whatsapp' })).rejects.toThrow(stop);
    for (const via of ['whatsapp', 'telegram', 'phone'] as const) await expect(sendVersion(o.id, { via })).rejects.toThrow(stop);
    await expect(docs.quotationPdf(o.id)).rejects.toThrow(stop);
    await expect(docs.quotationGroupsPdf(o.id)).rejects.toThrow(stop);
    await expect(docs.quoteOptionsPdf(o.id)).rejects.toThrow(stop);
    expect(await m.dbm.db.versions.count()).toBe(0);
    const v = await sendVersion(o.id, { via: 'in_person' });
    await expect(docs.versionPdf(v.id)).rejects.toThrow(stop);
    await expect(docs.keptVersionPdf(v.id)).rejects.toThrow(stop);
    expect(await m.dbm.db.media.count()).toBe(0);
    await m.first.nameGarage('Test Auto Service');
    await addItem(o.id, { kind: 'part', block: 'A', titleEn: 'FRONT BRAKE PADS', qty: 1, unitPriceFils: 24000 });
    expect((await sendVersion(o.id, { via: 'whatsapp' })).status).toBe('sent'); // (drawn — e2e/rc02.cjs)
  });

  it('the demo is an invented garage’s; a garage with a name keeps it', async () => {
    await m.seed.ensureSeed();
    const demo = await import('./services/demo');
    expect(marksIn(JSON.stringify(demo.DEMO_GARAGE))).toEqual([]);
    await demo.nameDemo();
    expect((await m.settings.getSettings()).name).toBe(demo.DEMO_GARAGE.name);
    await m.settings.saveSettings({ name: 'Other Garage', phone: '+77010000001' });
    await demo.nameDemo();
    expect(await m.settings.getSettings()).toMatchObject({ name: 'Other Garage', phone: '+77010000001' });
  });

  it('what only the first garage needs is off', () => {
    expect(Object.values(product.features)).toEqual(Object.values(product.features).map(() => false));
    expect(Object.keys(product.features)).toContain('feedbackPencil');
    for (const k of Object.keys(product.features)) expect(m.product.feature(k as never), k).toBe(false);
  });

  it('a message with no garage name has no hole in it', async () => {
    const { simpleMessage } = await import('./services/messages');
    const ctx = { customer: { name: 'Ahmed' }, vehicle: { make: 'Kia', model: 'Rio', plate: { emirate: 'DXB', code: 'A', number: '11111' } }, order: { number: 7 }, garageName: '' } as never;
    for (const lang of ['ru', 'en'] as const)
      for (const tpl of ['booked', 'carReceived', 'carReady', 'pickUp', 'followUp', 'reviewRequest', 'bookedTomorrow'] as const)
        expect(simpleMessage(tpl, ctx, lang, { amount: '1', link: 'x', time: '10:00' }), `${tpl} ${lang}`).not.toMatch(/ (Это|This is|в|at|for choosing)[.,!]| [.,!]| {2}/);
  });
});

describe('the phone of the first step', () => {
  it('starts with the country’s code and is not taken for a number without one', () => {
    expect(phoneStart('', 'KZ')).toBe('+7 ');
    expect(phoneStart('+7 ', 'UZ')).toBe('+998 ');
    expect(phoneStart('+7 701', 'AE')).toBe('+7 701');
    expect(phoneTyped('+998 ')).toBe('');
    expect(phoneTyped(' +7 701  000 00 01 ')).toBe('+7 701 000 00 01');
  });
});
