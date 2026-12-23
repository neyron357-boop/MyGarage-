import { describe, expect, it } from 'vitest';
import { buildCarIndex, carsBefore, carsHere, findCars, linksOfCar, plateShort, readQuery, soundOf, type CarIndex } from './carFind';
import type { Customer, Emirate, Order, Stage, Vehicle } from './types';

/* Every name, plate and phone here is made up. */

const person = (id: string, name: string, phone = '', more: Partial<Customer> = {}): Customer => ({ id, name, phone, preferredChannel: 'whatsapp', docLanguage: 'en', type: 'individual', createdAt: '2026-01-01T08:00:00.000Z', ...more });
const car = (id: string, customerId: string, plate: [Emirate, string, string], make: string, model: string, more: Partial<Vehicle> = {}): Vehicle => ({
  id,
  customerId,
  plate: { emirate: plate[0], code: plate[1], number: plate[2] },
  plateSearch: plate[1] + plate[2],
  make,
  model,
  createdAt: '2026-01-01T08:00:00.000Z',
  ...more,
});
const job = (id: string, number: number, v: Vehicle, stage: Stage, day: string, more: Partial<Order> = {}): Order =>
  ({ id, number, vehicleId: v.id, customerId: v.customerId, stage, outcome: 'none', complaint: '', docLanguage: 'en', arrivedAt: `${day}T08:00:00.000Z`, createdAt: `${day}T08:00:00.000Z`, stageChangedAt: `${day}T08:00:00.000Z`, ...more }) as unknown as Order;

const ahmed = person('ahmed', 'Ahmed Saleh', '+971501234567');
const fleet = person('fleet', 'Rami Test', '+971529876543', { type: 'company', companyName: 'Al-Futura Transport LLC', trn: '100234567800003' });
const sergey = person('sergey', 'Сергей Белов', '+971561112233');
const alone = person('alone', 'Huda Alone', '+971503334455');
const abroad = person('abroad', 'Farid Far', '+447700900123');

const camry = car('camry', 'ahmed', ['DXB', 'Q', '61404'], 'Toyota', 'Camry', { year: 2019, color: 'White', vin: 'JTNB11HK5K3012345' });
const patrol = car('patrol', 'ahmed', ['AUH', '5', '77120'], 'Nissan', 'Patrol', { year: 2021, color: 'Black' });
const hiace1 = car('hiace1', 'fleet', ['DXB', 'K', '20001'], 'Toyota', 'Hiace', { color: 'White' });
const hiace2 = car('hiace2', 'fleet', ['DXB', 'K', '20002'], 'Toyota', 'Hiace');
const hiace3 = car('hiace3', 'fleet', ['SHJ', '3', '20003'], 'Toyota', 'Hiace');
const mazda = car('mazda', 'sergey', ['DXB', 'M', '61101'], 'Mazda', 'CX-5', { year: 2020 });
const cruiser = car('cruiser', 'abroad', ['DXB', 'AA', '7'], 'Toyota', 'Land Cruiser 300');
const accent = car('accent', 'abroad', ['DXB', '', ''], 'Hyundai', 'Accent');
const gone = car('gone', 'ahmed', ['DXB', 'Q', '99999'], 'Toyota', 'Camry', { archivedAt: '2026-02-01T00:00:00.000Z' });

const base = (): CarIndex =>
  buildCarIndex(
    [ahmed, fleet, sergey, alone, abroad],
    [camry, patrol, hiace1, hiace2, hiace3, mazda, cruiser, accent, gone],
    [
      job('o1', 598, camry, 'closed', '2026-10-02'),
      job('o2', 621, camry, 'in_progress', '2026-12-20', { updatedAt: '2026-12-21T10:00:00.000Z' }),
      job('o3', 540, patrol, 'closed', '2026-11-14', { driver: { id: 'd1', name: 'Yusuf Driver', phone: '+971508887766' } }),
      job('o4', 601, hiace1, 'closed', '2026-12-01'),
      job('o5', 620, hiace3, 'awaiting_approval', '2026-12-19', { updatedAt: '2026-12-22T10:00:00.000Z' }),
      job('o6', 622, hiace3, 'in_progress', '2026-12-21'),
      job('o7', 610, mazda, 'booked', '2026-12-10', { arrivedAt: undefined, bookedFor: '2026-12-25T06:00:00.000Z' }),
      job('o8', 611, cruiser, 'delivered', '2026-12-05'),
    ],
  );
const ix = base();
const cars = (q: string) => findCars(ix, q).cars.map((h) => h.car.id);
const people = (q: string) => findCars(ix, q).people.map((h) => h.person.id);

describe('the finder of a car money is for (v1.110, the owner’s note №126)', () => {
  it('the plate: the number, the code before it, together or apart, a dash, the emirate said too', () => {
    for (const q of ['61404', 'Q 61404', 'q61404', 'Q-61404', '61404 q', 'Dubai Q 61404', 'Дубай 61404', '6140', '404']) expect([q, cars(q)[0]]).toEqual([q, 'camry']);
    expect(cars('5 77120')).toEqual(['patrol']);
    expect(cars('577120')).toEqual(['patrol']);
    // the code remembered wrong: the number alone, the photo tells; the car with that very code — first
    expect(cars('Z 61404')).toEqual(['camry']);
    expect(cars('Z 61999')).toEqual([]);
    const two = buildCarIndex([ahmed, fleet], [camry, { ...hiace2, plate: { emirate: 'DXB', code: 'A', number: '61404' } }], [job('o', 1000, camry, 'in_progress', '2026-12-20')]);
    expect(findCars(two, 'A 61404').cars.map((h) => h.car.id)).toEqual(['hiace2', 'camry']);
    expect(findCars(two, 'a61404').cars[0].car.id).toBe('hiace2');
    expect(findCars(two, '61404').cars[0].car.id).toBe('camry');
    // the emirate alone finds nothing: half the base has it
    expect(cars('dubai')).toEqual([]);
  });
  it('every word, in any order: the make, the model, the year, the colour, whose it is', () => {
    expect(cars('camry ahmed')).toEqual(['camry']);
    expect(cars('ahmed camry 2019')).toEqual(['camry']);
    expect(cars('white 61404')).toEqual(['camry']);
    expect(cars('hiace белый')).toEqual(['hiace1']);
    expect(cars('ahmed 2021')).toEqual(['patrol']);
    expect(cars('cx5')).toEqual(['mazda']);
    expect(cars('cx-5')).toEqual(['mazda']);
    expect(cars('landcruiser')).toEqual(['cruiser']);
    expect(cars('camry nissan')).toEqual([]);
  });
  it('a name typed in the other alphabet', () => {
    expect(cars('камри')).toEqual(['camry']);
    expect(cars('тойота ахмед')).toEqual(['camry']);
    expect(cars('хайс 20003')).toEqual(['hiace3']);
    expect(cars('хендай')).toEqual(['accent']);
    expect(cars('ленд крузер')).toEqual(['cruiser']);
    expect(cars('sergey')).toEqual(['mazda']);
    expect([soundOf('шевроле'), soundOf('chevrolet')]).toEqual(['sevrole', 'sevrolet']);
    // a surname that begins as a colour is a surname
    expect(cars('белов')).toEqual(['mazda']);
  });
  it('a job’s number — «621», «№621», «#621»: that car, that job', () => {
    for (const q of ['621', '№621', '#621', '№ 621']) {
      const r = findCars(ix, q).cars[0];
      expect([q, r.car.id, r.job?.id]).toEqual([q, 'camry', 'o2']);
    }
    // an old, closed one too: the job meant is the one typed
    expect(findCars(ix, '№598').cars.map((h) => [h.car.id, h.job?.id])).toEqual([['camry', 'o1']]);
    // «№» is a job and nothing else
    expect(cars('№61404')).toEqual([]);
    // figures that are in the car's own plate as well: the job is not said to be meant
    const twin = buildCarIndex([ahmed], [{ ...camry, plate: { emirate: 'DXB', code: 'Q', number: '621' } }], [job('x', 621, camry, 'closed', '2026-10-02')]);
    expect(findCars(twin, '621').cars[0].job).toBeUndefined();
  });
  it('the VIN from four signs, the driver, the TRN, the contact of a company — and what was found is said', () => {
    const one = (q: string) => findCars(ix, q).cars.map((h) => [h.car.id, h.why?.kind, h.why?.text])[0];
    expect(one('3012345')).toEqual(['camry', 'vin', 'JTNB11HK5K3012345']);
    expect(one('jtnb11hk5k3012345')).toEqual(['camry', 'vin', 'JTNB11HK5K3012345']);
    expect(one('yusuf')).toEqual(['patrol', 'driver', 'Yusuf Driver']);
    expect(one('юсуф')).toEqual(['patrol', 'driver', 'Yusuf Driver']);
    expect(one('10023456')?.slice(1)).toEqual(['trn', '100234567800003']);
    expect(one('rami')?.slice(1)).toEqual(['contact', 'Rami Test']);
    expect(one('black')).toEqual(['patrol', 'color', 'black']);
    expect(one('alfutura')?.[1]).toBeUndefined();
  });
  it('the phone as it is said: 050…, 50…, +971…, 00971…, with spaces; a part of three figures or more', () => {
    for (const q of ['0501234567', '050 123 4567', '50 123 4567', '+971 50 123 4567', '00971501234567', '971501234567', '050 123', '4567', '1234567']) expect([q, cars(q).includes('camry')]).toEqual([q, true]);
    expect(findCars(ix, '050 123 4567').cars[0].why).toEqual({ kind: 'phone', text: '+971501234567' });
    expect(cars('050 999')).toEqual([]);
    expect(people('7700 900')).toEqual(['abroad']);
    // as it is typed, letter by letter: never «nothing found» on the way
    for (const q of ['+', '+9', '+97', '+971', '05', '050']) expect([q, q === '+' || cars(q).includes('camry')]).toEqual([q, true]);
  });
  it('the order: the very plate or job, the cars here (the last changed first), then by the last visit', () => {
    // 20003 is here; 20001 was here after 20002 (never)
    expect(cars('hiace')).toEqual(['hiace3', 'hiace1', 'hiace2']);
    expect(cars('toyota')).toEqual(['hiace3', 'camry', 'cruiser', 'hiace1', 'hiace2']);
    // opened on this device a moment ago — first, as on the board
    expect(findCars(ix, 'toyota', (j) => (j.id === 'o2' ? '2026-12-23T00:00:00.000Z' : undefined)).cars[0].car.id).toBe('camry');
    // the very plate before a car here with the figures somewhere in it
    expect(cars('7')[0]).toBe('cruiser');
    // a car taken out of the base is not offered
    expect(cars('99999')).toEqual([]);
  });
  it('a customer: his cars, and he himself — by his name, the company’s, his phone; without a car too', () => {
    expect(cars('ahmed')).toEqual(['camry', 'patrol']);
    expect(findCars(ix, 'ahmed').people.map((h) => [h.person.id, h.person.cars])).toEqual([['ahmed', 2]]);
    expect(people('futura')).toEqual(['fleet']);
    expect(people('huda')).toEqual(['alone']);
    expect(cars('huda')).toEqual([]);
    expect(people('0503334')).toEqual(['alone']);
    // found by the car — the customer is not a hit of his own
    expect(people('camry')).toEqual([]);
    expect(people('ahmed camry')).toEqual([]);
  });
  it('nothing typed: the cars here, the last changed first; then the others by the last visit. A booking, a car gone — not here', () => {
    expect(carsHere(ix).map((c) => c.id)).toEqual(['hiace3', 'camry']);
    expect(carsHere(ix, (j) => (j.id === 'o2' ? '2026-12-23T00:00:00.000Z' : undefined)).map((c) => c.id)).toEqual(['camry', 'hiace3']);
    expect(carsBefore(ix).map((c) => c.id)).toEqual(['mazda', 'cruiser', 'hiace1', 'patrol', 'accent', 'hiace2']);
    expect(findCars(ix, '  ')).toEqual({ cars: [], people: [] });
  });
  it('what a pick links: the only open job; two open — none by itself; the job typed by its number — it', () => {
    const by = (id: string) => ix.cars.find((c) => c.id === id)!;
    expect(linksOfCar(by('camry'))).toEqual({ vehicleId: 'camry', customerId: 'ahmed', orderId: 'o2' });
    expect(linksOfCar(by('hiace3'))).toEqual({ vehicleId: 'hiace3', customerId: 'fleet', orderId: undefined });
    expect(linksOfCar(by('mazda')).orderId).toBe('o7');
    expect(linksOfCar(by('cruiser')).orderId).toBeUndefined();
    const old = findCars(ix, '№598').cars[0];
    expect(linksOfCar(old.car, old.job).orderId).toBe('o1');
  });
  it('the query as the words to find', () => {
    expect(readQuery('Q-12345 camry')).toEqual([[{ kind: 'word', text: 'q' }, { kind: 'word', text: '12345' }, { kind: 'word', text: 'camry' }]]);
    expect(readQuery('5 12345')).toHaveLength(2);
    expect(readQuery('+971 50 123')).toEqual([[{ kind: 'phone', text: '97150123' }]]);
    expect([plateShort(camry), plateShort(accent)]).toEqual(['Q 61404', '']);
  });

  it('a model written with its figure is found by its letters, by its figure, together or apart', () => {
    const rav = car('rav', 'ahmed', ['DXB', 'R', '31555'], 'Toyota', 'RAV4');
    const mg = car('mg', 'ahmed', ['DXB', 'S', '31666'], 'MG', 'MG5');
    const lexus = car('lexus', 'ahmed', ['DXB', 'T', '31777'], 'Lexus', 'GX460');
    const more = buildCarIndex([ahmed], [rav, mg, lexus], []);
    const by = (q: string) => findCars(more, q).cars.map((h) => h.car.id);
    for (const q of ['rav4', 'rav 4', 'рав 4', 'toyota rav 4']) expect([q, by(q)]).toEqual([q, ['rav']]);
    for (const q of ['mg5', 'mg 5']) expect([q, by(q)]).toEqual([q, ['mg']]);
    for (const q of ['gx460', 'gx 460', '460', 'lexus 460']) expect([q, by(q)]).toEqual([q, ['lexus']]);
  });
});
