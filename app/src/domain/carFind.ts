import { paintOf } from './carColor';
import { leftWithOriginal } from './jobCopy';
import { EMIRATES, hasPlate, normalizePlate, PLATE_NAME } from './plates';
import { normalizeText, type Term } from './search';
import type { Customer, Order, Stage, Vehicle } from './types';

/*
 * Which car — or customer — money is for (v1.111, the owner's note №126 on «Новая запись»: «переделай этот модуль поиска нормально и
 * расширенно с фото автомобилями, чтобы сразу узнал»). The search before it took the whole query as one piece of text, gave the first
 * six cars in no order («hiace» — any six of the garage's Hiaces, the one standing here maybe not among them), and knew no job's
 * number, year, colour or driver.
 *
 * Here every word typed is found on its own, in any order: the plate (its number, the code with it), a part of the VIN, the make and the
 * model, the year, the colour, a job's number, the customer — the name, the company, the TRN, the phone as it is said — and who drove
 * the car in. What is found is put in the order a manager means it: the very plate or job typed, the cars in the garage now, then by the
 * last visit; the customers themselves after their cars. Nothing is cut. Pure: the records come from services/carFind.ts.
 */

/** A job of a car, as the finder needs it. */
export interface FindJob {
  id: string;
  number: number;
  stage: Stage;
  vehicleId: string;
  customerId: string;
  arrivedAt?: string;
  createdAt: string;
  /** The day of the visit. */
  day: string;
  /** When the job last changed, as far as its own record says. */
  changed: string;
  /** Open: money can be linked to it by itself. */
  open: boolean;
  /** The car is in the garage with it now. */
  here: boolean;
  driver?: string;
}

interface Words {
  words: string[];
  sounds: string[];
}

export interface FindPerson {
  id: string;
  who: Customer;
  /** How many cars of theirs the garage knows. */
  cars: number;
  /** Their last visit — with any car. */
  lastAt: string;
  /** A car of theirs is in the garage now. */
  here: boolean;
  /** @internal */
  name: Words;
  /** @internal */
  phone: string;
  /** @internal */
  trn: string;
}

export interface FindCar {
  id: string;
  car: Vehicle;
  who?: Customer;
  /** Its jobs, the latest visit first. */
  jobs: FindJob[];
  /** The open ones, the last changed first. */
  open: FindJob[];
  /** The job it is in the garage with. */
  here?: FindJob;
  /** Its last visit (a car never here — when it was put in the base). */
  lastAt: string;
  /** @internal */
  person?: FindPerson;
  /** @internal */
  model: Words;
  /** @internal */
  code: string;
  /** @internal */
  num: string;
  /** @internal */
  emirate: Words;
  /** @internal */
  vin: string;
  /** @internal */
  paint?: string;
  /** @internal */
  drivers: { name: string; words: Words; phone: string }[];
}

export interface CarIndex {
  cars: FindCar[];
  people: FindPerson[];
}

/** What of a car the query found that its row does not show by itself (a colour — the paint's key, domain/carColor.ts). */
export type FoundBy = { kind: 'phone' | 'vin' | 'driver' | 'trn' | 'color' | 'contact'; text: string };

export interface CarHit {
  car: FindCar;
  /** Found by this job's number: the job meant. */
  job?: FindJob;
  why?: FoundBy;
  /** The words found, to be seen in the row. */
  marks: Term[];
}

export interface PersonHit {
  person: Pick<FindPerson, 'id' | 'who' | 'cars'>;
  why?: FoundBy;
  marks: Term[];
}

/** The jobs money goes to by itself: a car in work or booked. Gone with money due (`delivered`), closed — not. */
export const OPEN_STAGES = new Set<Stage>(['booked', 'intake', 'diagnostics', 'awaiting_approval', 'awaiting_parts', 'in_progress', 'quality_check', 'ready']);

const digits = (s: string) => s.replace(/\D/g, '');
const later = (a: string, b: string) => b.localeCompare(a);

/* ---------------- both alphabets ---------------- */

const CYR: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'j', з: 's', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's',
  т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 's', ш: 's', щ: 's', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'iu', я: 'ia',
};

/**
 * How a word sounds, the same for both alphabets: «камри» and «Camry», «ахмед» and «Ahmed», «шевроле» and «Chevrolet». Crude on purpose:
 * it is asked only of a word in the other alphabet than the one typed.
 */
export function soundOf(word: string): string {
  const w = /[а-я]/.test(word)
    ? word.replace(/дж/g, 'j').replace(/кс/g, 'x').replace(/[а-я]/g, (c) => CYR[c] ?? c)
    : word
        .replace(/sch|sh|ch/g, 's')
        .replace(/kh/g, 'h')
        .replace(/ph/g, 'f')
        .replace(/ck/g, 'k')
        .replace(/c(?=[eiy])/g, 's')
        .replace(/[cq]/g, 'k')
        .replace(/z/g, 's')
        .replace(/w/g, 'v')
        .replace(/ee/g, 'i')
        .replace(/o[ou]/g, 'u')
        .replace(/y/g, 'i');
  return w.replace(/(.)\1+/g, '$1');
}

/** Names said in Russian in their own way — not by the sound of their letters. The beginning typed is enough. */
const SAID: [RegExp, string][] = [
  [/^(хендай|хендэ|хундай|хюндай|хендаи|хьюндай)/, 'hyundai'],
  [/^(хайс|хаис|хиас|хайас)/, 'hiace'],
  [/^(хайл(ю|у|$)|хилю)/, 'hilux'],
  [/^хайлен/, 'highlander'],
  [/^(л[еэ]нд)/, 'land'],
  [/^круз/, 'cruiser'],
  [/^(рендж|рейндж|р[еэ]йн)/, 'range'],
  [/^фольк/, 'volkswagen'],
  [/^(пежо|пижо)/, 'peugeot'],
  [/^рено/, 'renault'],
  [/^(санни|сани)$/, 'sunny'],
  [/^(джимс|гмс)/, 'gmc'],
];

const emirates = new Map<string, Words>();
/** The words a plate's emirate is said with («Dubai Q 12345» out of a message). */
function emirateWords(code: string): Words {
  let w = emirates.get(code);
  if (!w) {
    const e = EMIRATES.find((x) => x.code === code);
    emirates.set(code, (w = wordsOf(e?.en, e?.ru, e && PLATE_NAME[e.code].lat)));
  }
  return w;
}

const isCyr = (s: string) => /[а-я]/.test(s);
const isLat = (s: string) => /[a-z]/.test(s);

function wordsOf(...parts: (string | undefined)[]): Words {
  const words = normalizeText(parts.filter(Boolean).join(' ')).split(' ').filter(Boolean);
  return { words, sounds: words.map((w) => (isCyr(w) || isLat(w) ? soundOf(w) : '')) };
}

/** A car's make and model: a name written with its figure is found by either of them too («rav 4», «mg 5», «gx 460», «460»). */
function modelWords(make?: string, model?: string): Words {
  const x = wordsOf(make, model);
  const parts = x.words.flatMap((w) => (/[a-zа-я]\d|\d[a-zа-я]/.test(w) ? (w.match(/\d+|[a-zа-я]+/g) ?? []) : []));
  return parts.length ? { words: [...x.words, ...parts], sounds: [...x.sounds, ...parts.map((w) => (/\d/.test(w) ? '' : soundOf(w)))] } : x;
}

/** The word of `x` that begins with `tk` — its own letters, words written apart or together («cx5», «landcruiser»), else by its sound. */
function wordFound(tk: string, x: Words): Term | undefined {
  const { words } = x;
  for (let i = 0; i < words.length; i++) {
    if (words[i].startsWith(tk)) return { text: tk, exact: false };
  }
  if (tk.length < 3) return undefined;
  for (let i = 0; i < words.length - 1; i++) if (tk.startsWith(words[i]) && words.slice(i).join('').startsWith(tk)) return { text: words[i], exact: true };
  const cyr = isCyr(tk);
  if (!cyr && !isLat(tk)) return undefined;
  const sound = soundOf(tk);
  const said = cyr ? SAID.filter(([re]) => re.test(tk)).map(([, w]) => w) : [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (cyr ? !isLat(w) : !isCyr(w)) continue;
    if ((sound.length > 1 && x.sounds[i].startsWith(sound)) || said.includes(w)) return { text: w, exact: true };
  }
  return undefined;
}

/* ---------------- the index ---------------- */

const jobOf = (o: Order, byId: ReadonlyMap<string, Order>): FindJob => {
  const open = OPEN_STAGES.has(o.stage);
  const day = o.arrivedAt ?? o.createdAt;
  const changed = [o.updatedAt, o.stageChangedAt].reduce<string>((a, b) => (b && b > a ? b : a), o.createdAt);
  // (as the board has it, domain/jobStatus.ts: a booking and a request have no car here; one taken off the board by hand is done with; a copy's car left with its original — v1.139)
  const here = open && o.stage !== 'booked' && o.boardTab !== 'request' && !o.archivedAt && !(o.copyOf && o.boardTab !== 'here' && leftWithOriginal(o, byId));
  return { id: o.id, number: o.number, stage: o.stage, vehicleId: o.vehicleId, customerId: o.customerId, arrivedAt: o.arrivedAt, createdAt: o.createdAt, day, changed, open, here, driver: o.driver?.name };
};

/** Everything the finder looks through, prepared once: a word typed is then only compared. */
export function buildCarIndex(customers: Customer[], vehicles: Vehicle[], orders: Order[]): CarIndex {
  const byCar = new Map<string, Order[]>();
  const byId = new Map(orders.map((o) => [o.id, o]));
  const lastOf = new Map<string, string>();
  for (const o of orders) {
    const list = byCar.get(o.vehicleId);
    if (list) list.push(o);
    else byCar.set(o.vehicleId, [o]);
    const day = o.arrivedAt ?? o.createdAt;
    if (day > (lastOf.get(o.customerId) ?? '')) lastOf.set(o.customerId, day);
  }
  const personBy = new Map<string, FindPerson>();
  for (const c of customers) {
    personBy.set(c.id, { id: c.id, who: c, cars: 0, lastAt: lastOf.get(c.id) ?? c.createdAt, here: false, name: wordsOf(c.name, c.companyName), phone: digits(c.phone ?? ''), trn: digits(c.trn ?? '') });
  }
  const cars: FindCar[] = [];
  for (const v of vehicles) {
    if (v.archivedAt) continue;
    const person = personBy.get(v.customerId);
    const own = byCar.get(v.id) ?? [];
    const jobs = own.map((o) => jobOf(o, byId)).sort((a, b) => later(a.day, b.day) || b.number - a.number);
    const open = jobs.filter((j) => j.open).sort((a, b) => later(a.changed, b.changed));
    const here = open.find((j) => j.here);
    const plate = normalizePlate(v.plate ?? { emirate: 'DXB', code: '', number: '' });
    const seen = new Set<string>();
    const drivers = own.flatMap((o) => {
      const d = o.driver;
      if (!d?.name || seen.has(d.name)) return [];
      seen.add(d.name);
      return [{ name: d.name, words: wordsOf(d.name), phone: digits(d.phone ?? '') }];
    });
    if (person) {
      person.cars++;
      if (here) person.here = true;
    }
    cars.push({
      id: v.id,
      car: v,
      who: person?.who,
      jobs,
      open,
      here,
      lastAt: jobs[0]?.day ?? v.createdAt,
      person,
      model: modelWords(v.make, v.model),
      code: plate.code.toLowerCase(),
      num: plate.number.toLowerCase(),
      emirate: emirateWords(plate.emirate),
      vin: (v.vin ?? '').toLowerCase(),
      paint: paintOf(v.color),
      drivers,
    });
  }
  return { cars, people: [...personBy.values()].filter((p) => !p.who.archivedAt) };
}

/* ---------------- what is typed ---------------- */

type Ask =
  /** A word, or figures: `text`. */
  | { kind: 'word'; text: string }
  /** «№621» — a job's number and nothing else. */
  | { kind: 'job'; text: string }
  /** A phone as it is said («050 123», «+971 50…»), or figures written apart, taken together. */
  | { kind: 'phone'; text: string };

/**
 * The query as the words to be found, all of them. Figures written apart are read both ways — each on its own («12345 2019», «5 12345»)
 * and together («50 123 4567»); what begins as a phone is said («0…», «+…») is a phone.
 */
export function readQuery(query: string): Ask[][] {
  const apart: Ask[] = [];
  const together: Ask[] = [];
  let run: string[] = [];
  let phone = false;
  const close = () => {
    if (!run.length) return;
    const all = run.join('');
    if (phone) {
      apart.push({ kind: 'phone', text: all });
      together.push({ kind: 'phone', text: all });
    } else {
      apart.push(...run.map((text): Ask => ({ kind: 'word', text })));
      together.push(run.length > 1 ? { kind: 'phone', text: all } : { kind: 'word', text: all });
    }
    run = [];
    phone = false;
  };
  for (const part of query.replace(/([#№])\s+(?=\d)/g, '$1').replace(/[()]/g, ' ').trim().split(/\s+/)) {
    if (!part) continue;
    const job = /^[#№](\d+)$/.exec(part);
    if (job) {
      close();
      const ask: Ask = { kind: 'job', text: job[1] };
      apart.push(ask);
      together.push(ask);
    } else if (/^\+?\d[\d.-]*$/.test(part)) {
      // (a lone «0» is only a figure yet: nothing is said by it)
      if (part.startsWith('+') || /^0\d/.test(part)) {
        close();
        phone = true;
      }
      run.push(digits(part));
    } else {
      close();
      for (const text of normalizeText(part).split(' ').filter(Boolean)) {
        apart.push({ kind: 'word', text });
        together.push({ kind: 'word', text });
      }
    }
  }
  close();
  return apart.length === together.length ? [apart] : [apart, together];
}

/** A phone's figures against the ones typed, as a phone is said here: «050…», «50…», «971 50…», «00971…», a part of it (3+). */
function phoneHas(phone: string, typed: string, said = false): boolean {
  if (!phone || (typed.length < 2 && !said)) return false;
  const home = phone.startsWith('971') ? phone.slice(3) : phone;
  const q = typed.replace(/^00/, '');
  if (said && !/^0/.test(q) && phone.startsWith(q)) return true;
  if (/^0/.test(typed) && q === typed) return home.startsWith(q.slice(1));
  if (q.startsWith('971')) return phone.startsWith(q);
  return q.length >= 3 && home.includes(q);
}

/** A colour's word whole («white», «белая»), or its short beginning («бел»): a name that begins alike («Белов») is not one. */
function paintTyped(tk: string): string | undefined {
  if (tk.length < 3 || /\d/.test(tk)) return undefined;
  if (isCyr(tk) && tk.length > 4 && !/(ый|ий|ой|ая|яя|ое|ее|ые|ие|ого|его|ую|юю)$/.test(tk)) return undefined;
  return paintOf(tk);
}

interface Found {
  /** The very plate, job or VIN typed: 2 — the plate with its code, 1 — its number alone, a job's, a VIN; 0 — only a part of something. */
  exact: 0 | 1 | 2;
  job?: FindJob;
  why?: FoundBy;
  marks: Term[];
}

const plain = (text: string): Term => ({ text, exact: false });

/** What of the customer a word is: the name (or the company's), the phone, the TRN. */
function personFound(a: Ask, p: FindPerson, shown: string): { mark?: Term; why?: FoundBy } | undefined {
  if (a.kind === 'job') return undefined;
  if (a.kind === 'word' && !/^\d+$/.test(a.text)) {
    const mark = wordFound(a.text, p.name);
    if (!mark) return undefined;
    // A company is shown by its name: found by its contact's — that name is said.
    const contact = shown !== p.who.name && !!p.who.name && !wordFound(a.text, wordsOf(shown));
    return { mark, why: contact ? { kind: 'contact', text: p.who.name } : undefined };
  }
  if (phoneHas(p.phone, a.text, a.kind === 'phone')) return { why: { kind: 'phone', text: p.who.phone } };
  if (a.text.length >= 5 && p.trn.includes(a.text)) return { mark: plain(a.text), why: { kind: 'trn', text: p.who.trn ?? '' } };
  // (figures in a name: «Garage 24»)
  const mark = a.kind === 'word' ? wordFound(a.text, p.name) : undefined;
  return mark ? { mark } : undefined;
}

/** The name a customer is shown by: a company's own, else the person's. */
export const shownName = (c: Pick<Customer, 'type' | 'name' | 'companyName'>): string => (c.type === 'company' && c.companyName ? c.companyName : c.name);

function carFound(asks: Ask[], c: FindCar): Found | undefined {
  const out: Found = { exact: 0, marks: [] };
  // Words that say only the plate's emirate: they tell two plates of one number apart, and find nothing by themselves.
  let emirate = 0;
  for (const a of asks) {
    const tk = a.text;
    const figures = /^\d+$/.test(tk);
    if (figures && a.kind !== 'phone') {
      const job = c.jobs.find((j) => String(j.number) === tk);
      if (job) {
        out.exact ||= 1;
        out.job = job;
        out.marks.push(plain(tk));
        // (the figures are in its plate too: the plate may be what is typed — the job is not said to be meant)
        if (a.kind !== 'job' && c.num.includes(tk)) out.job = undefined;
        continue;
      }
    }
    if (a.kind === 'job') return undefined;
    // The plate: its number, the code beside it or written together with it, the number begun.
    if (c.num) {
      const key = c.code + c.num;
      if (tk === c.num || tk === key) {
        out.exact = (c.code && tk === key) || asks.some((x) => x.text === c.code) ? 2 : 1;
        continue;
      }
      if (a.kind === 'word' && (tk === c.code || (/\d/.test(tk) && key.includes(tk)))) continue;
    }
    if (a.kind === 'word') {
      const mark = wordFound(tk, c.model);
      if (mark) {
        out.marks.push(mark);
        continue;
      }
      if (figures && tk.length === 4 && String(c.car.year ?? '') === tk) {
        out.marks.push(plain(tk));
        continue;
      }
    }
    const p = c.person && personFound(a, c.person, shownName(c.person.who));
    if (p) {
      if (p.mark) out.marks.push(p.mark);
      out.why ??= p.why;
      continue;
    }
    const d = c.drivers.find((x) => (a.kind === 'word' && !figures ? wordFound(tk, x.words) : phoneHas(x.phone, tk, a.kind === 'phone')));
    if (d) {
      out.marks.push(plain(tk));
      out.why ??= { kind: 'driver', text: d.name };
      continue;
    }
    if (tk.length >= 4 && c.vin.includes(tk)) {
      if (tk === c.vin) out.exact ||= 1;
      out.marks.push(plain(tk));
      out.why ??= { kind: 'vin', text: c.car.vin ?? '' };
      continue;
    }
    if (c.paint && a.kind === 'word' && paintTyped(tk) === c.paint) {
      out.why ??= { kind: 'color', text: c.paint };
      continue;
    }
    if (a.kind === 'word' && tk.length >= 2 && wordFound(tk, c.emirate)) {
      emirate++;
      continue;
    }
    return undefined;
  }
  return emirate < asks.length ? out : undefined;
}

/** When a job last had something happen to it — or was opened on this device, when that is known (`seen`): the board's order. */
export type Seen = (job: FindJob) => string | undefined;

const freshness = (j: FindJob, seen?: Seen): string => {
  const s = seen?.(j);
  return s && s > j.changed ? s : j.changed;
};

/** The cars in the garage now, the last changed first — as the board has them. */
export function carsHere(ix: CarIndex, seen?: Seen): FindCar[] {
  return ix.cars
    .filter((c) => c.here)
    .map((c) => ({ c, at: freshness(c.here!, seen) }))
    .sort((a, b) => later(a.at, b.at))
    .map((x) => x.c);
}

/** All the others, the last visit first. */
export function carsBefore(ix: CarIndex): FindCar[] {
  return ix.cars.filter((c) => !c.here).sort((a, b) => later(a.lastAt, b.lastAt) || (a.id < b.id ? -1 : 1));
}

/**
 * The cars and the customers with every word of the query. The cars: the very plate or job typed first, those in the garage now (the last
 * changed first), then by the last visit; the customers — found by themselves, those with a car here first.
 */
export function findCars(ix: CarIndex, query: string, seen?: Seen): { cars: CarHit[]; people: PersonHit[] } {
  const ways = readQuery(query).filter((w) => w.length);
  if (!ways.length) return { cars: [], people: [] };
  const found = findWays(ix, ways, seen);
  if (found.cars.length || found.people.length) return found;
  // A plate's code remembered wrong («A 61404» for «Q 61404»): the number alone — the photo says whether it is the car.
  const noCode = ways.map((w) => (w.some((a) => /^\d{3,}$/.test(a.text)) ? w.filter((a) => !/^[a-z]{1,2}$/.test(a.text)) : w));
  return noCode.some((w, i) => w.length < ways[i].length) ? findWays(ix, noCode, seen) : found;
}

function findWays(ix: CarIndex, ways: Ask[][], seen?: Seen): { cars: CarHit[]; people: PersonHit[] } {
  const cars = ix.cars.flatMap((car) => {
    let found: Found | undefined;
    for (const w of ways) if ((found = carFound(w, car))) break;
    return found ? [{ hit: { car, job: found.job, why: found.why, marks: found.marks } as CarHit, exact: found.exact, at: car.here ? freshness(car.here, seen) : car.lastAt }] : [];
  });
  cars.sort((a, b) => b.exact - a.exact || Number(!!b.hit.car.here) - Number(!!a.hit.car.here) || later(a.at, b.at) || (a.hit.car.id < b.hit.car.id ? -1 : 1));
  const people = ix.people.flatMap((person) => {
    const shown = shownName(person.who);
    for (const w of ways) {
      const each = w.map((a) => personFound(a, person, shown));
      if (each.every((x) => !!x)) return [{ person, hit: { person, why: each.find((x) => x?.why)?.why, marks: each.flatMap((x) => (x?.mark ? [x.mark] : [])) } as PersonHit }];
    }
    return [];
  });
  people.sort((a, b) => Number(b.person.here) - Number(a.person.here) || later(a.person.lastAt, b.person.lastAt) || (a.person.id < b.person.id ? -1 : 1));
  return { cars: cars.map((x) => x.hit), people: people.map((x) => x.hit) };
}

/**
 * What picking a car links the money to: the car, its owner, and its job — the one found by its number, else the only one open. Two open
 * or more — none by itself (v1.18.3, audit Д14): the manager taps which.
 */
export function linksOfCar(c: FindCar, job?: FindJob): { vehicleId: string; customerId: string; orderId?: string } {
  const one = job ?? (c.open.length === 1 ? c.open[0] : undefined);
  return { vehicleId: c.id, customerId: one?.customerId || c.car.customerId, orderId: one?.id };
}

/** The plate's number as said under a photo: «Q 12345»; none — nothing. */
export function plateShort(v: Pick<Vehicle, 'plate'>): string {
  if (!hasPlate(v.plate)) return '';
  const p = normalizePlate(v.plate);
  return [p.code, p.number].filter(Boolean).join(' ');
}
