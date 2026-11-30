import { describe, expect, it } from 'vitest';
import { anyCountryPart, originFit, originOfMake, originsInName, originsOf } from './carOrigin';
import { rankForJob, supplierUse } from './supplierRank';
import type { Supplier } from './types';

/*
 * v1.15 — the countries of the parts: a make's (its maker's), a supplier's (by hand, its name, its makes), and a request's order —
 * the car's country first, a shop of other countries only after the rest. Every name is made up.
 */
const NOW = '2026-11-29T08:00:00.000Z';
const sup = (id: string, extra: Partial<Supplier> = {}): Supplier => ({ id, name: id, createdAt: '2026-01-01T00:00:00.000Z', ...extra });

describe('v1.15: a make’s country', () => {
  it('the maker’s, as the trade splits its shops; written any way', () => {
    expect(originOfMake('Toyota')).toBe('jp');
    expect(originOfMake('lexus')).toBe('jp');
    expect(originOfMake('KIA')).toBe('kr');
    expect(originOfMake('Genesis')).toBe('kr');
    expect(originOfMake('GMC')).toBe('us');
    expect(originOfMake('Dodge')).toBe('us');
    expect(originOfMake('Mercedes')).toBe('de');
    expect(originOfMake('Mercedes-Benz')).toBe('de');
    expect(originOfMake('Land Rover')).toBe('eu');
    expect(originOfMake('MG')).toBe('cn');
    expect(originOfMake('Ashok Leyland')).toBe('in');
    expect(originOfMake('Zil')).toBeUndefined();
    expect(originOfMake('')).toBeUndefined();
  });

  it('a shop’s name says its countries — English or Arabic; «Indian Ocean» is not India', () => {
    expect(originsInName('AL NOOR JAPANESE AUTO SPARE PARTS')).toEqual(['jp']);
    expect(originsInName('Korea Motors Parts Trading')).toEqual(['kr']);
    expect(originsInName('American & German Spare Parts LLC')).toEqual(['us', 'de']);
    expect(originsInName('STAR AUTO', 'قطع غيار سيارات كورية')).toEqual(['kr']);
    expect(originsInName('EURO CARS SERVICE')).toEqual(['eu']);
    expect(originsInName('INDIAN OCEAN TRADING')).toEqual([]);
    expect(originsInName('AL QUOZ AUTO PARTS')).toEqual([]);
  });
});

describe('v1.15: a supplier’s countries', () => {
  it('set by hand first; else its name, then its makes — the most spoken of first; a contractor has none', () => {
    expect(originsOf(sup('a', { origins: ['us', 'kr'], makes: ['Toyota'] }))).toEqual({ list: ['kr', 'us'], by: 'hand' });
    expect(originsOf(sup('JAPANESE PARTS HOUSE', { makes: ['Hyundai'] }))).toEqual({ list: ['jp', 'kr'], by: 'name' });
    expect(originsOf(sup('b', { makes: ['Kia'] }), ['Toyota', 'Nissan', 'Lexus'])).toEqual({ list: ['jp', 'kr'], by: 'makes' });
    expect(originsOf(sup('c', { makes: ['Zil'] }))).toEqual({ list: [], by: 'none' });
    expect(originsOf(sup('d', { service: true, makes: ['Toyota'] }))).toEqual({ list: [], by: 'none' });
  });

  it('how a supplier meets a car: its country, only others, nothing known', () => {
    expect(originFit(originsOf(sup('a', { makes: ['Hyundai'] })), 'kr')).toBe('yes');
    expect(originFit(originsOf(sup('a', { makes: ['Toyota'] })), 'kr')).toBe('other');
    expect(originFit(originsOf(sup('a')), 'kr')).toBe('unknown');
    expect(originFit(originsOf(sup('a', { makes: ['Toyota'] })), undefined)).toBe('unknown');
  });
});

describe('v1.15: a request’s order by the car’s country', () => {
  const list = [sup('japan only', { makes: ['Toyota', 'Nissan'] }), sup('nobody knows'), sup('KOREAN AUTO PARTS'), sup('kia shop', { makes: ['Kia'] })];
  const use = supplierUse([]);
  const job = (make: string) => ({ make, parts: [{ name: 'HEADLIGHT LH', title: 'Headlight LH' }], onJob: new Set<string>() });

  it('a Korean car: the Korean shops first (said why), a Japanese-only one last', () => {
    const r = rankForJob(list, use, [], job('Hyundai'), NOW);
    expect(r.map((x) => x.supplier.id)).toEqual(['KOREAN AUTO PARTS', 'kia shop', 'nobody knows', 'japan only']);
    expect(r[0].why).toContainEqual({ kind: 'origin', origin: 'kr' });
    expect(r.at(-1)!.why.some((w) => w.kind === 'origin')).toBe(false);
  });

  it('a Japanese car: the other way round; a car of no known make — as before', () => {
    expect(rankForJob(list, use, [], job('Lexus'), NOW)[0].supplier.id).toBe('japan only');
    const none = rankForJob(list, use, [], job('Zil'), NOW);
    expect(none.every((x) => !x.why.some((w) => w.kind === 'origin'))).toBe(true);
  });

  it('the history still comes first: the part bought for this car from a Japanese shop outranks a Korean one', () => {
    const history = [{ supplierId: 'japan only', orderId: 'o1', title: 'Headlight LH', name: 'HEADLIGHT LH', make: 'Hyundai', model: 'Tucson', at: '2026-11-01T08:00:00.000Z' }];
    const r = rankForJob(list, supplierUse(history as never), history as never, { ...job('Hyundai'), model: 'Tucson' }, NOW);
    expect(r[0].supplier.id).toBe('japan only');
  });
});

/*
 * v1.16.1 (the owner: «спецификация авто / страна производителя играет очень важную роль для точности подбора… если авто
 * китайская, нужны поставщики, занимающиеся китайскими автозапчастями»): the car's country is the first thing a request's
 * order goes by — before the main ones and the manager's good ones. Every name is made up.
 */
describe('v1.16.1: the car’s country first', () => {
  const at = '2026-11-20T08:00:00.000Z';
  const list = [
    sup('JAPAN MAIN', { makes: ['Toyota'] }), // a main one, Japanese by its card
    sup('japan good', { makes: ['Nissan'], mark: 'good' }), // the manager's good one, Japanese by its card
    sup('sold pads once'), // sold brake pads for a Toyota
    sup('CHINA AUTO PARTS'), // Chinese by its name, nothing else known
    sup('chat main'), // a main one whose chat answered Toyota requests only
    sup('mg silent', { makes: ['MG'], mark: 'silent' }),
    sup('plain'),
  ];
  const top = new Map([
    ['JAPAN MAIN', 0],
    ['chat main', 1],
  ]);
  const know = new Map([['chat main', { seen: {}, makes: [{ make: 'Toyota', by: 'seen', n: 9 }] }]]) as never;
  const history = [{ supplierId: 'sold pads once', orderId: 'o1', title: 'Brake pads front', name: 'BRAKE PADS FRONT', make: 'Toyota', model: 'Camry', at }];
  const use = supplierUse(history as never);
  const job = (make: string, title = 'Brake pads front') => ({ make, parts: [{ name: title.toUpperCase(), title }], onJob: new Set<string>() });
  const ids = (make: string, title?: string) => rankForJob(list, use, history as never, job(make, title), NOW, know, top).map((r) => r.supplier.id);

  it('a Chinese car: the Chinese shop first; the main and good Japanese ones after those nothing is known of; silent last', () => {
    const r = ids('MG');
    expect(r[0]).toBe('CHINA AUTO PARTS');
    // a main one whose chat answered Toyotas only — not main for an MG, nor are the pads it sold for a Toyota anything: with
    // those nothing is known of (not after them: the garage asked it about Toyotas)
    expect(r.slice(1, 4)).toEqual(['sold pads once', 'plain', 'chat main']);
    expect(r.slice(4)).toEqual(['japan good', 'JAPAN MAIN', 'mg silent']);
    const first = rankForJob(list, use, history as never, job('MG'), NOW, know, top)[0];
    expect(first.fit).toBe('yes');
    expect(first.why).toContainEqual({ kind: 'origin', origin: 'cn' });
  });

  it('a Japanese car: the Japanese ones (by card, chat, history) first, the Chinese shop after the unknown', () => {
    const r = ids('Toyota');
    expect(new Set(r.slice(0, 4))).toEqual(new Set(['japan good', 'sold pads once', 'JAPAN MAIN', 'chat main']));
    expect(r.slice(4)).toEqual(['plain', 'CHINA AUTO PARTS', 'mg silent']);
  });

  it('on this job, the part sold for this car — of its country whatever its card says', () => {
    // on this job (it priced this car's part) — of its country whatever its card says: a main one stays first
    const onJob = rankForJob(list, use, history as never, { ...job('MG'), onJob: new Set(['JAPAN MAIN']) }, NOW, know, top);
    expect(onJob.map((r) => r.supplier.id).slice(0, 2)).toEqual(['JAPAN MAIN', 'CHINA AUTO PARTS']);
    expect(onJob[0].fit).toBe('yes');
    const mg = [{ supplierId: 'japan good', orderId: 'o2', title: 'Brake pads front', name: 'BRAKE PADS FRONT', make: 'MG', model: 'ZS', at }];
    const r = rankForJob(list, supplierUse(mg as never), mg as never, { ...job('MG'), model: 'ZS' }, NOW, know, top);
    expect(r[0].supplier.id).toBe('japan good');
  });

  it('a good one nothing is known of stays first (the manager’s mark), a main one nothing is known of — above the country’s shops', () => {
    const r = rankForJob([sup('CHINA AUTO PARTS'), sup('trusted', { mark: 'good' }), sup('busy main')], use, [], job('MG'), NOW, undefined, new Map([['busy main', 0]]));
    expect(r.map((x) => x.supplier.id)).toEqual(['trusted', 'busy main', 'CHINA AUTO PARTS']);
  });

  it('tyres, batteries, oils — any shop’s: no country, the order as before', () => {
    const r = rankForJob(list, use, history as never, job('MG', 'Tyre 205/55R16'), NOW, know, top);
    expect(r.every((x) => !x.fit)).toBe(true);
    expect(r[0].supplier.id).toBe('japan good');
    expect(r.at(-1)!.supplier.id).toBe('mg silent');
  });

  it('which parts any shop sells: not the car’s own named alike', () => {
    for (const p of ['TYRE 205/55R16', 'ENGINE OIL 5W30', 'GEAR OIL', 'BATTERY 70AH', 'COOLANT', 'BRAKE FLUID DOT4', 'Масло моторное', 'Шины', 'Аккумулятор'])
      expect(anyCountryPart(p), p).toBe(true);
    for (const p of ['TYRE PRESSURE SENSOR', 'HYBRID BATTERY', 'OIL FILTER', 'OIL COOLER', 'OIL SEAL', 'BRAKE PADS', 'WHEEL BEARING', 'Маслосъёмные колпачки', 'Датчик давления в шинах', 'Масляный насос'])
      expect(anyCountryPart(p), p).toBe(false);
  });
});
