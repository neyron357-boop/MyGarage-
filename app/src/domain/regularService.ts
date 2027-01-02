/*
 * The regular services of a car (v1.16, the owner: «постоянные клиенты — компании, у которых много водителей, много
 * автомобилей… масло заменили — приложение должно анализировать, через сколько этот автомобиль обычно меняет масло, и… до
 * окончания одной недели должно отправляться уведомление… колодки, масло… сам подумай, что там обычно меняют часто и
 * необходимо»).
 *
 * Which lines of a job (or of an invoice from before the app) are a regular service — engine oil, gearbox oil, brake pads,
 * brake fluid, coolant, the AC, the cabin and air filters, spark plugs, the battery, tyres, the alignment — when each was done
 * on the car, how often this car has it done (its own history; else its company's cars'; else the garage's usual for the
 * UAE), and when it is due next. Nothing is stored here: the plan is read from the jobs each time (services/regularService.ts).
 */

export type ServiceKey = 'oil' | 'atf' | 'brakes' | 'brakeFluid' | 'coolant' | 'ac' | 'cabin' | 'air' | 'plugs' | 'battery' | 'tyres' | 'align' | 'check';
/** v1.169: a car whose oil was never changed here — asked in to be looked over this long after its last visit. */
export const CHECK_DAYS = 180;

export interface RegularService {
  key: ServiceKey;
  /** The usual time between two (days): a car in the UAE — heat, dust, the AC on all year. */
  days: number;
  /** …or the km between two, when the car's pace is known. */
  km?: number;
  /** A line's words that say it (English, Russian; the parts trade's shorthand). */
  words: RegExp;
  /** …unless they say this (an oil seal is not an oil change). */
  not?: RegExp;
}

export const REGULAR: RegularService[] = [
  {
    key: 'oil',
    days: 180,
    km: 10_000,
    words: /\b(engine\s*)?oil\b|\bmotor\s*oil|\boil\s*(change|service|filter)|\bmobil\b|\b(5|10|0)w-?\d0\b|масл/i,
    not: /\b(oil\s*(cooler|seal|leak|pump|pressure|pan|sensor|cap|level|line|hose|gasket))|\bcompressor\s*oil|\b(gear|transmission|gearbox|atf|brake|diff|differential|power\s*steering|steering|shock)\s*oil|коробк|трансмисс|гур|тормозн|сальник|прокладк|поддон/i,
  },
  { key: 'atf', days: 730, km: 40_000, words: /\batf\b|\b(gear|gearbox|transmission|cvt)\s*(oil|fluid|filter)|масл\w*\s*(в\s*)?коробк|трансмиссионн/i, not: /\b(oil|fluid)\s*cooler/i },
  { key: 'brakes', days: 365, km: 30_000, words: /\b(brake|break|brakd|brak)\s*pads?\b|\bpads?\b.*\bbrake|\b(front|rear|frt|rr)\s*(brake\s*)?pads?\b|\bbrake\s*shoes?\b|колодк/i },
  { key: 'brakeFluid', days: 730, words: /\bbrake\s*(fluid|oil)\b|\bdot\s*[34]\b|тормозн\w*\s*жидк/i },
  { key: 'coolant', days: 730, km: 40_000, words: /\bcoolant\b|\bradiator\s*(flush|water|fluid)\b|антифриз|охлаждающ\w*\s*жидк/i, not: /\bcoolant\s*(pipe|hose|tank|bottle|leak\w*|sensor|temp\w*|reservoir)|\bleak/i },
  { key: 'ac', days: 365, words: /\b(ac|a\/c|aircon|air\s*con(dition\w*)?)\s*(service|gas|refill|recharge|charge|check)\b|\bfreon\b|\bgas\s*(refill|charging)\b|заправк\w*\s*кондиц|кондиционер\w*\s*(сервис|обслуж)/i },
  { key: 'cabin', days: 365, km: 15_000, words: /\b(ac|a\/c|cabin|pollen)\s*filter\b|салонн\w*\s*фильтр|фильтр\w*\s*салона/i, not: /\bfilter\s*(drier|dryer)/i },
  { key: 'air', days: 365, km: 20_000, words: /\bair\s*filter\b|\bair\s*cleaner\b|воздушн\w*\s*фильтр/i, not: /\b(ac|a\/c|cabin)\s*air\s*filter/i },
  { key: 'plugs', days: 730, km: 40_000, words: /\bspark\s*plugs?\b|\bplugs?\s*(set|change)|свеч/i, not: /\bglow\s*plug|\bclean\w*|\bseal/i },
  { key: 'battery', days: 730, words: /\bbattery\b|аккумулятор|\bакб\b/i, not: /\bbattery\s*(terminal|clamp|cable|check|test|charge)|клемм/i },
  { key: 'tyres', days: 1095, km: 40_000, words: /\btyres?\b|\btires?\b|шин[аыу]?\b|резин/i, not: /\b(tyre|tire)\s*(repair|puncture|pressure|rotation)|прокол|давлени/i },
  { key: 'align', days: 365, km: 15_000, words: /\b(wheel\s*)?alignment\b|\balign\b|развал/i },
];
const BY_KEY = new Map(REGULAR.map((s) => [s.key, s]));
export const regularOf = (key: ServiceKey): RegularService => BY_KEY.get(key)!;

/** The regular services a line is (an oil service line with its filter — one; «oil cooler» — none). */
export function servicesOfLine(title: string): ServiceKey[] {
  const t = ` ${title} `;
  return REGULAR.filter((s) => s.words.test(t) && !s.not?.test(t)).map((s) => s.key);
}

/** One time a service was done on the car: the visit's day, and its mileage when written. */
export interface Done {
  at: string;
  km?: number;
}

/** A visit of the car: its day, mileage and the words of its lines (agreed and done; an invoice's lines from before). */
export interface Visit {
  at: string;
  km?: number;
  lines: string[];
}

const DAY = 86_400_000;
/** Two visits this close are one service (the car back for the same thing, an invoice and its job). */
const SAME_SERVICE_DAYS = 20;

/** When each regular service was done on the car, oldest first. */
export function servicesDone(visits: Visit[]): Map<ServiceKey, Done[]> {
  const out = new Map<ServiceKey, Done[]>();
  for (const v of [...visits].sort((a, b) => a.at.localeCompare(b.at))) {
    const keys = new Set(v.lines.flatMap(servicesOfLine));
    for (const k of keys) {
      const list = out.get(k) ?? [];
      const last = list.at(-1);
      if (last && (Date.parse(v.at) - Date.parse(last.at)) / DAY < SAME_SERVICE_DAYS) {
        if (v.km && !last.km) last.km = v.km;
        continue;
      }
      list.push({ at: v.at, ...(v.km ? { km: v.km } : {}) });
      out.set(k, list);
    }
  }
  return out;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * How often the car has it done, its own way (days): the middle of the times between its services — from two of them; kept
 * between a third of the usual (a taxi's oil in two months) and twice it.
 */
export function ownEvery(key: ServiceKey, done: Done[]): number | undefined {
  if (done.length < 2) return undefined;
  const gaps: number[] = [];
  for (let i = 1; i < done.length; i++) gaps.push((Date.parse(done[i].at) - Date.parse(done[i - 1].at)) / DAY);
  const usual = regularOf(key).days;
  return Math.round(Math.min(usual * 2, Math.max(Math.max(30, usual / 3), median(gaps))));
}

/** A company's way with each service (its cars' own, the middle of them) — for its cars that have no history of their own. */
export function companyEvery(cars: Map<ServiceKey, Done[]>[]): Partial<Record<ServiceKey, number>> {
  const out: Partial<Record<ServiceKey, number>> = {};
  for (const s of REGULAR) {
    const own = cars.map((c) => ownEvery(s.key, c.get(s.key) ?? [])).filter((x): x is number => x !== undefined);
    if (own.length) out[s.key] = Math.round(median(own));
  }
  return out;
}

/** «Скоро» this many days before the day (the owner: «до окончания одной недели»). */
export const SOON_DAYS = 7;

export interface ServiceDue {
  key: ServiceKey;
  /** The last time it was done, and the mileage then. */
  lastAt: string;
  lastKm?: number;
  /** Every how many days: the car's own, its company's, or the usual. */
  every: number;
  by: 'car' | 'company' | 'usual';
  /** When it is due next (ISO; by the km when the car's pace says it comes sooner). */
  dueAt: string;
  byKm?: true;
  /** Whole days left (below zero — past it). */
  daysLeft: number;
  state: 'ok' | 'soon' | 'due';
}

/**
 * The car's regular services and when each is due next. `perDay` — its km a day, when its visits tell it; `company` — its
 * company's way. A service past its day longer than its own interval (and half a year) is left out: the car is serviced
 * somewhere else now, or not on the road — nobody is reminded of it for ever.
 */
export function carPlan(done: Map<ServiceKey, Done[]>, opts: { now: string; perDay?: number; company?: Partial<Record<ServiceKey, number>>; /** Its last visit with work done. */ visit?: Done }): ServiceDue[] {
  const now = Date.parse(opts.now);
  const out: ServiceDue[] = [];
  for (const s of REGULAR) {
    const list = done.get(s.key);
    const last = list?.at(-1);
    if (!list || !last) continue;
    const own = ownEvery(s.key, list);
    const fleet = own === undefined ? opts.company?.[s.key] : undefined;
    const every = own ?? fleet ?? s.days;
    let due = Date.parse(last.at) + every * DAY;
    let byKm: true | undefined;
    if (opts.perDay && s.km && last.km) {
      const kmDue = Date.parse(last.at) + Math.max(30, s.km / opts.perDay) * DAY;
      if (kmDue < due) (due = kmDue), (byKm = true);
    }
    const daysLeft = Math.floor((due - now) / DAY);
    if (-daysLeft > Math.max(180, every)) continue;
    out.push({
      key: s.key,
      lastAt: last.at,
      ...(last.km ? { lastKm: last.km } : {}),
      every,
      by: own !== undefined ? 'car' : fleet !== undefined ? 'company' : 'usual',
      dueAt: new Date(due).toISOString(),
      ...(byKm ? { byKm } : {}),
      daysLeft,
      state: daysLeft < 0 ? 'due' : daysLeft <= SOON_DAYS ? 'soon' : 'ok',
    });
  }
  // v1.169 (№14, the owner: «почему тут напоминание сервиса только для одной компании, нужны все клиенты»): a customer whose car was
  // repaired here but never had its oil changed had no plan at all, or only new tyres in three years. Half a year after the visit — a
  // check-up, when nothing else of the car comes before it.
  if (opts.visit && !done.has('oil')) {
    const due = new Date(Date.parse(opts.visit.at) + CHECK_DAYS * DAY).toISOString();
    const daysLeft = Math.floor((Date.parse(due) - now) / DAY);
    if (-daysLeft <= CHECK_DAYS && !out.some((d) => d.dueAt <= due))
      out.push({ key: 'check', lastAt: opts.visit.at, ...(opts.visit.km ? { lastKm: opts.visit.km } : {}), every: CHECK_DAYS, by: 'usual', dueAt: due, daysLeft, state: daysLeft < 0 ? 'due' : daysLeft <= SOON_DAYS ? 'soon' : 'ok' });
  }
  return out.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
}

/**
 * v1.169 (№14): who is next, nobody due yet — a customer a line, by the nearest day of their cars: one company with many cars does not
 * hide the others.
 */
export function nextByCustomer<T extends { customer: { id: string }; hereJob?: string; plan: ServiceDue[]; due: unknown[] }>(cars: T[]): { car: T; next: ServiceDue; cars: number }[] {
  const busy = new Set(cars.filter((c) => !c.hereJob && c.due.length).map((c) => c.customer.id));
  const by = new Map<string, { car: T; next: ServiceDue; cars: number }>();
  for (const c of cars) {
    const next = c.plan.find((d) => d.state === 'ok');
    if (c.hereJob || !next || busy.has(c.customer.id)) continue;
    const was = by.get(c.customer.id);
    if (!was) by.set(c.customer.id, { car: c, next, cars: 1 });
    else by.set(c.customer.id, next.dueAt < was.next.dueAt ? { car: c, next, cars: was.cars + 1 } : { ...was, cars: was.cars + 1 });
  }
  return [...by.values()].sort((a, b) => a.next.dueAt.localeCompare(b.next.dueAt));
}

/** The services due now or within the week. */
export const dueNow = (plan: ServiceDue[]): ServiceDue[] => plan.filter((d) => d.state !== 'ok');

/** Told the customer of this one since it was last done (`told` — the moment it was told, by service). */
export const toldOf = (d: Pick<ServiceDue, 'key' | 'lastAt'>, told: Partial<Record<ServiceKey, string>> | undefined): boolean => !!told?.[d.key] && told[d.key]! >= d.lastAt;
