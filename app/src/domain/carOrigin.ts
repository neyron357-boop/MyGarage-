import { canonicalMake } from './carCatalog';
import { remembered } from './remembered';
import type { Supplier } from './types';

/*
 * Where a car's make is from, and so its parts (v1.15, the owner: «проверить всех поставщиков и сделать так, чтобы у них ещё был
 * статус страны… японские автозапчасти, корейские, американские и так далее… при запросе, если сама машина производитель,
 * например, Корея или Америка, то поставщики предлагались соответственно»): the make's maker's country — as the parts trade of
 * the UAE splits its shops (a Toyota built in Thailand is a Japanese car, its parts — Japanese parts). Not where the car was
 * assembled (that is the VIN's, domain/vin.ts `vinCountry`).
 *
 * A supplier's countries: set by hand on its card (`Supplier.origins`), else what its name says («JAPANESE AUTO SPARE PARTS»,
 * «قطع غيار كورية»), with the makes it is known for — on its card, in its chat, bought from it. Read when shown, not stored.
 */

export type Origin = 'jp' | 'kr' | 'us' | 'de' | 'eu' | 'cn' | 'in';
/** In the order shops are spoken of here. */
export const ORIGINS: Origin[] = ['jp', 'kr', 'us', 'de', 'eu', 'cn', 'in'];

const BY_ORIGIN: Record<Origin, string[]> = {
  jp: ['Toyota', 'Lexus', 'Nissan', 'Infiniti', 'Datsun', 'Honda', 'Acura', 'Mitsubishi', 'Mazda', 'Subaru', 'Suzuki', 'Isuzu', 'Daihatsu', 'Hino', 'Fuso', 'UD Trucks', 'Scion'],
  kr: ['Hyundai', 'Kia', 'Genesis', 'SsangYong', 'KGM', 'Daewoo'],
  us: ['Ford', 'Chevrolet', 'GMC', 'Cadillac', 'Dodge', 'RAM', 'Jeep', 'Chrysler', 'Lincoln', 'Hummer', 'Buick', 'Tesla', 'Mercury', 'Pontiac', 'Lucid', 'Rivian'],
  de: ['Mercedes-Benz', 'BMW', 'Audi', 'Volkswagen', 'Porsche', 'Opel', 'Mini', 'Smart', 'Maybach', 'MAN'],
  eu: ['Land Rover', 'Jaguar', 'Bentley', 'Rolls-Royce', 'Aston Martin', 'McLaren', 'Lotus', 'Bedford', 'Volvo', 'Polestar', 'Scania', 'Peugeot', 'Renault', 'Citroen', 'DS', 'Dacia', 'Fiat', 'Alfa Romeo', 'Ferrari', 'Lamborghini', 'Maserati', 'Iveco', 'Skoda', 'Seat', 'Cupra', 'DAF'],
  cn: ['MG', 'Geely', 'Chery', 'Omoda', 'Jaecoo', 'Haval', 'GWM', 'Great Wall', 'Tank', 'Changan', 'JAC', 'Jetour', 'Exeed', 'Hongqi', 'GAC', 'BAIC', 'Bestune', 'FAW', 'BYD', 'Zeekr', 'Lynk & Co', 'Dongfeng', 'Foton', 'JMC', 'Maxus', 'Avatr', 'Kaiyi', 'Soueast', 'Forthing', 'Voyah', 'NIO', 'Xpeng', 'Li Auto', 'BAW', 'iCAR', 'Rox', 'Riddara', 'Poer'],
  in: ['Tata', 'Ashok Leyland', 'Mahindra', 'Eicher'],
};

const key = (make: string) => canonicalMake(make).toLowerCase().replace(/[^a-z0-9]+/g, '');
/** As makes are written besides the catalogue's names. */
const ALIASES: Record<string, Origin> = { mercedes: 'de', benz: 'de', vw: 'de', chevy: 'us', rangerover: 'eu', landcruiser: 'jp', mitsubishifuso: 'jp', greatwall: 'cn' };
let byMake: Map<string, Origin> | undefined;

/** The country a make is from (its maker's); undefined — not known. */
export function originOfMake(make: string | undefined): Origin | undefined {
  return make?.trim() ? ofMake(make) || undefined : undefined;
}
// (v1.108: asked for every supplier's every make at each look at the suppliers — a make read once; '' — not known)
const ofMake = remembered((make): Origin | '' => {
  if (!byMake) {
    byMake = new Map();
    for (const o of ORIGINS) for (const m of BY_ORIGIN[o]) byMake.set(key(m), o);
    for (const [a, o] of Object.entries(ALIASES)) if (!byMake.has(a)) byMake.set(a, o);
  }
  return byMake.get(key(make)) ?? '';
});

/** What a shop's name says of its countries: «JAPANESE», «KOREA», «AMERICAN», «GERMAN», «EUROPEAN», «CHINA» — English or Arabic. */
const NAME_WORDS: [Origin, RegExp][] = [
  ['jp', /\bjapan(?:ese)?\b|ياباني|اليابان/i],
  ['kr', /\bkorea(?:n)?\b|كوري|كوريا/i],
  ['us', /\bamerican?\b|\bamerica\b|\busa\b|أمريكي|امريكي|اميركي|أميركي|امريكا|أمريكا/i],
  ['de', /\bgerman(?:y)?\b|ألماني|الماني|المانيا|ألمانيا/i],
  ['eu', /\beuro(?:pean)?\b|أوروبي|اوروبي|اوروبا|أوروبا/i],
  ['cn', /\bchin(?:a|ese)\b|صيني|الصين/i],
  ['in', /\bindian?\b(?!\s*ocean)|هندي/i],
];
export function originsInName(...names: (string | undefined)[]): readonly Origin[] {
  return inName(names.filter(Boolean).join(' '));
}
const inName = remembered((text): readonly Origin[] => NAME_WORDS.filter(([, re]) => re.test(text)).map(([o]) => o));

export interface SupplierOrigins {
  /** Its countries, the surest and the most spoken of first. */
  list: Origin[];
  /** Where they come from: set by hand · its name · its makes (card, chat, bought) · nothing known. */
  by: 'hand' | 'name' | 'makes' | 'none';
}

/**
 * A supplier's countries. `seen` — makes it is known for besides its card (its chat's, those bought from it); each counts as
 * one more of its country.
 */
export function originsOf(s: Pick<Supplier, 'origins' | 'name' | 'nameAr' | 'makes' | 'service'>, seen: string[] = []): SupplierOrigins {
  if (s.origins?.length) return { list: ORIGINS.filter((o) => s.origins!.includes(o)), by: 'hand' };
  if (s.service) return { list: [], by: 'none' };
  const named = originsInName(s.name, s.nameAr);
  const count = new Map<Origin, number>();
  for (const m of [...(s.makes ?? []), ...seen]) {
    const o = originOfMake(m);
    if (o) count.set(o, (count.get(o) ?? 0) + 1);
  }
  const byMakes = [...count.entries()].sort((a, b) => b[1] - a[1] || ORIGINS.indexOf(a[0]) - ORIGINS.indexOf(b[0])).map(([o]) => o);
  const list = [...new Set([...named, ...byMakes])];
  return { list, by: named.length ? 'name' : list.length ? 'makes' : 'none' };
}

/*
 * Parts any shop sells whatever the car's country (v1.16.1): tyres, batteries, oils and fluids, paint — a tyre shop has no
 * country. Not what is the car's own though named alike: a tyre pressure sensor, a hybrid battery, an oil filter, cooler, seal.
 */
// (Cyrillic is not a \b word: its own edges)
const ANY_PART = /\b(?:tyres?|tires?|batter(?:y|ies)|coolant|antifreeze|atf|brake fluid|oils?|paint)\b|(?:^|[^а-яё])шин[аыу]?(?![а-яё])|покрышк|аккумулятор|антифриз|(?:^|[^а-яё])масл[оа](?![а-яё])|тормозн\S* жидкост|краск/i;
const OWN_PART = /\b(?:sensor|valve|cover|bracket|tray|hybrid|pressure|tpms|caps?|seals?|cooler|pump|filter|pan|gaskets?|hoses?|tank|level|switch|cables?|terminals?|clamps?|lamp|light|indicator|dipstick)\b|датчик|клапан|крышк|кронштейн|гибрид|фильтр|насос|сальник|прокладк|радиатор|шланг|бачок|щуп|колпач/i;
export const anyCountryPart = (text: string): boolean => ANY_PART.test(text) && !OWN_PART.test(text);

/**
 * How a supplier's countries meet a car's (a request's ranking): `yes` — it deals with the car's country; `other` — it deals only
 * with others (a shop of Japanese parts for a Korean car); `unknown` — nothing known of it, or of the car.
 */
export function originFit(o: SupplierOrigins, car: Origin | undefined): 'yes' | 'other' | 'unknown' {
  if (!car || !o.list.length) return 'unknown';
  return o.list.includes(car) ? 'yes' : 'other';
}

/** v1.16.1: a supplier's chip for a car's line — by what the supplier says of itself (hand, name, card makes). */
export const fitForMake = (s: Pick<Supplier, 'origins' | 'name' | 'nameAr' | 'makes' | 'service'>, make: string | undefined) => originFit(originsOf(s), originOfMake(make));
