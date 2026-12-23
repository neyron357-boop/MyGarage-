import { describe, expect, it } from 'vitest';
import type { Feed, FeedOp } from './types';
import { dayMessage, factsOf, MANY, messagesOf, MOST_MS, QUIET_MS, wasOf, whatIsNew, type Told, type Waiting } from './tell';
import { countWord, sum as said } from './words';
import { calm, calmName, dayHead, signed, sum } from './words';

const op = (k: string, x: Partial<FeedOp> = {}): FeedOp => ({ k, d: '2027-03-10', t: '10:00', at: '2027-03-10T06:00:00.000Z', dir: 'out', kind: 'expense', f: 12_600, way: 'cash', cat: 'c1', ...x });
const feedOf = (ops: FeedOp[], cash = 100_000): Feed => ({
  head: { v: 1, garage: 'Test', owner: '', today: '2027-03-10', cash: { f: cash }, months: [], cats: { c1: { en: 'Spare parts', ru: 'Запчасти' } }, debts: { toUs: { f: 0, list: [] }, weOwe: { f: 0, list: [] } } },
  ops: { '2027-03': ops },
  inv: {},
});

/** The server's loop, played: what is said as time goes. */
function player(start: FeedOp[] = []) {
  const told = new Map<string, Told>(start.map((o) => [o.k, { k: o.k, facts: factsOf(o), op: o }]));
  const waiting = new Map<string, Waiting>();
  return (ops: FeedOp[], now: number) => {
    const f = feedOf(ops);
    const { news, next } = whatIsNew(f, told, waiting, now);
    for (const o of news.fresh) told.set(o.k, { k: o.k, facts: factsOf(o), op: o });
    for (const { op: o, was } of news.changed) told.set(o.k, { k: o.k, facts: factsOf(o), op: o, first: told.get(o.k)?.first ?? was, fixedAt: new Date(now).toISOString() });
    for (const o of news.gone) told.delete(o.k);
    return { said: messagesOf(news, f.head, 'en'), next, told };
  };
}

describe('what the owner is told (v1.109)', () => {
  it('an operation once, when nobody types it any more', () => {
    const at = player([op('expense:old')]);
    const old = op('expense:old');
    const a = op('expense:a', { lines: [['FRONT BRAKE PADS', 2]], who: 'Star Spares', job: { n: 412, car: 'Toyota Camry', who: 'Ahmed' }, after: 87_000 });
    expect(at([old, a], 0)).toMatchObject({ said: [], next: QUIET_MS });
    // The job added 20 s later: the quiet begins again.
    expect(at([old, { ...a, f: 13_000 }], 20_000)).toMatchObject({ said: [], next: QUIET_MS });
    const r = at([old, { ...a, f: 13_000 }], 20_000 + QUIET_MS);
    expect(r.said).toEqual([{ title: 'Went out 130.00 AED, cash', body: 'Front brake pads\u00a0×\u00a02, Star Spares\nToyota Camry\nCash in the garage: 1,000.00', tag: 'expense:a', open: 'expense:a' }]);
    expect(at([old, { ...a, f: 13_000 }], 100_000).said).toEqual([]);
  });
  it('typed for long — said at the latest after three minutes', () => {
    const at = player();
    let said = 0;
    for (let t = 0; t <= MOST_MS; t += 20_000) said += at([op('expense:a', { f: 1_000 + t })], t).said.length;
    expect(said).toBe(1);
  });
  it('taken back before it was said — silence; after — cancelled', () => {
    const at = player();
    at([op('expense:a')], 0);
    expect(at([], 8_000).said).toEqual([]);
    expect(at([], 200_000).said).toEqual([]);
    at([op('expense:b')], 300_000);
    expect(at([op('expense:b')], 300_000 + QUIET_MS).said).toHaveLength(1);
    at([], 400_000);
    expect(at([], 400_000 + QUIET_MS).said).toEqual([{ title: 'Cancelled: went out 126.00 AED', body: 'Spare parts, cash\nIt is out of the totals now', tag: 'expense:b' }]);
  });
  it('put right after it was said — said again, with what it was; its line says it too', () => {
    const at = player([op('expense:a')]);
    at([op('expense:a', { f: 10_000 })], 0);
    const r = at([op('expense:a', { f: 10_000 })], QUIET_MS);
    expect(r.said).toEqual([{ title: 'Corrected: went out 100.00 AED, was 126.00', body: 'Spare parts, cash', tag: 'expense:a', open: 'expense:a' }]);
    expect(wasOf(r.told.get('expense:a'), op('expense:a', { f: 10_000 }))).toMatchObject({ f: 12_600 });
    // Put back as it was: nothing is left to say on its line.
    expect(wasOf(r.told.get('expense:a'), op('expense:a'))).toBeUndefined();
    // The note, the job, a photo — not a correction.
    expect(at([op('expense:a', { f: 10_000, note: 'x', pics: ['p'] })], 10 * QUIET_MS).said).toEqual([]);
  });
  it('one purchase paid two ways is one notification: the money that went', () => {
    const at = player();
    const parts = [op('expense:1', { split: 's', f: 10_000 }), op('expense:2', { split: 's', f: 20_000, way: 'credit', dir: 'none', kind: 'credit_buy' })];
    at(parts, 0);
    expect(at(parts, QUIET_MS).said).toEqual([{ title: 'Went out 100.00 AED, cash', body: 'Spare parts\n100.00 cash + 200.00 on credit', tag: 's', open: 'expense:1' }]);
  });
  it('bought at one shop and owed to another (v1.111, note №127): each named for what he is', () => {
    const say = (g: FeedOp[]) => messagesOf({ fresh: g, changed: [], gone: [] }, feedOf([]).head, 'en')[0];
    const credit = { way: 'credit', dir: 'none', kind: 'credit_buy', lines: [['FRONT BRAKE PADS', 2]], who: 'Al Noor Auto', owe: 'Ahmad', f: 20_000 } as Partial<FeedOp>;
    expect(say([op('expense:1', credit)]).body).toBe('Front brake pads\u00a0×\u00a02, Al Noor Auto\nSpare parts\nNot paid yet, owed to Ahmad');
    expect(say([op('expense:1', { split: 's', f: 10_000, who: 'Al Noor Auto' }), op('expense:2', { ...credit, split: 's' })]).body).toBe('Spare parts, Al Noor Auto\n100.00 cash + 200.00 on credit, owed to Ahmad');
    // The shop itself is owed: he is not said twice.
    expect(say([op('expense:1', { ...credit, owe: undefined })]).body).toMatch(/\nNot paid yet$/);
  });
  it('a flood is one notification, once all of it is in', () => {
    const at = player();
    const first = Array.from({ length: MANY + 2 }, (_, i) => op(`expense:${i}`, { f: 1_000 }));
    const more = [...first, ...Array.from({ length: 5 }, (_, i) => op(`payment:${i}`, { f: 2_000, dir: 'in', kind: 'customer', who: `Customer ${i}` }))];
    at(first, 0);
    at(more, 10_000);
    expect(at(more, QUIET_MS).said).toEqual([]);
    const said = at(more, 10_000 + QUIET_MS).said;
    expect(said).toHaveLength(1);
    expect(said[0].title).toBe('12 operations');
    expect(said[0].body.split('\n')[0]).toBe('Came in 100.00 · Went out 70.00');
    expect(said[0].body).toContain('Came in 20.00 AED, cash · Customer 4\nand\u00a09\u00a0more');
    expect(said[0].open).toBeUndefined();
  });
  it('the words of each kind', () => {
    const say = (o: FeedOp) => messagesOf({ fresh: [o], changed: [], gone: [] }, feedOf([]).head, 'en')[0];
    const ahmed = { kind: 'customer', dir: 'in', way: 'card', who: 'Ahmed Saleh', f: 124_000, cat: undefined, job: { n: 412, car: 'Toyota Camry', plate: 'A 11111', who: 'Ahmed Saleh' } } as const;
    expect(say(op('p', { ...ahmed, inv: { total: 124_000, due: 0 } }))).toMatchObject({ title: 'Came in 1,240.00 AED, card', body: 'Ahmed Saleh, paid in full\nToyota Camry · A 11111' });
    expect(say(op('p', { ...ahmed, inv: { total: 154_000, due: 30_000 } })).body).toMatch(/^Ahmed Saleh, 300\.00 still to pay\n/);
    expect(say(op('p', { ...ahmed, way: 'you' }))).toMatchObject({ title: 'You received 1,240.00 AED', body: 'Ahmed Saleh\nToyota Camry · A 11111' });
    expect(say(op('p', { way: 'you', note: 'WORKSHOP RENT' }))).toMatchObject({ title: 'You paid 126.00 AED', body: 'Workshop rent\nSpare parts' });
    expect(say(op('p', { kind: 'credit_buy', way: 'credit', dir: 'none', who: 'Star', note: 'RADIATOR' }))).toMatchObject({ title: 'Bought on credit 126.00 AED', body: 'Radiator, Star\nSpare parts\nNot paid yet' });
    expect(say(op('c', { kind: 'count', dir: 'none', cat: undefined, after: 50_000, count: { actual: 50_000, diff: -500, why: 'change given wrong' } }))).toMatchObject({ title: 'Cash counted: 5.00 short', body: 'Change given wrong\nCash in the garage: 1,000.00' });
    expect(say(op('t', { kind: 'to_you', after: 1_000 }))).toMatchObject({ title: 'Handed to you 126.00 AED, cash', body: 'Cash in the garage: 1,000.00' });
    expect(say(op('p', { d: '2027-03-08' })).body).toBe('Spare parts\nOn 8 March');
    expect(say(op('p', { kind: 'salary', who: 'Rustam', pay: { kind: 'salary', month: '2027-02' } })).body).toBe('Rustam, salary for February');
    expect(say(op('p', { kind: 'debt_paid', who: 'Star Spares', note: 'RADIATOR' })).body).toBe('Star Spares, debt paid back\nRadiator');
  });
  it('the cash is the cash of now — of an operation of another day, put right, taken back', () => {
    const head = feedOf([], 190_000).head;
    const old = op('expense:o', { d: '2027-03-08', t: undefined, after: 160_000 });
    const say = (n: Partial<Parameters<typeof messagesOf>[0]>) => messagesOf({ fresh: [], changed: [], gone: [], ...n }, head, 'en')[0].body.split('\n').at(-1);
    expect([say({ fresh: [old] }), say({ changed: [{ op: old, was: { ...old, f: 1 } }] })]).toEqual(['Cash in the garage: 1,900.00', 'Cash in the garage: 1,900.00']);
    expect(messagesOf({ fresh: [], changed: [], gone: [old] }, head, 'en')[0].body).toBe('Spare parts, cash\nOn 8 March\nCash in the garage: 1,900.00\nIt is out of the totals now');
    // By card: the cash is not said.
    expect(messagesOf({ fresh: [op('expense:c', { way: 'card' })], changed: [], gone: [] }, head, 'en')[0].body).toBe('Spare parts');
  });
  it('a count whose difference is another one now: the count is said, not a «sum» of it', () => {
    const count = (diff: number) => op('closing:1', { kind: 'count', dir: 'none', cat: undefined, f: Math.abs(diff), after: 190_000, count: { actual: 190_000, diff } });
    const at = player([count(-10_000)]);
    at([count(0)], 0);
    const r = at([count(0)], QUIET_MS);
    expect(r.said).toEqual([{ title: 'Cash counted: it matched', body: 'Corrected, was 100.00 short\nCash in the garage: 1,000.00', tag: 'closing:1', open: 'closing:1' }]);
    expect(wasOf({ ...r.told.get('closing:1')!, first: count(-10_000) }, count(0))).toMatchObject({ diff: -10_000 });
  });
  it('its parts taken back one by one: each said, neither in the place of the other', () => {
    const parts = [op('expense:1', { split: 's', f: 20_000 }), op('expense:2', { split: 's', f: 10_000, way: 'card' })];
    const at = player(parts);
    at([parts[1]], 0);
    at([], 12_000);
    const tags = [...at([], QUIET_MS).said, ...at([], 12_000 + QUIET_MS).said].map((m) => `${m.title} ${m.tag}`);
    expect(tags).toEqual(['Cancelled: went out 200.00 AED expense:1', 'Cancelled: went out 100.00 AED expense:2']);
  });
  it('partly from the cash, partly by himself — «went out», whichever part comes first', () => {
    const parts = [op('expense:1', { split: 's', f: 20_000 }), op('expense:2', { split: 's', f: 10_000, way: 'you' })];
    for (const list of [parts, [...parts].reverse()]) expect(messagesOf({ fresh: list, changed: [], gone: [] }, feedOf([]).head, 'en')).toMatchObject([{ title: 'Went out 300.00 AED', body: 'Spare parts\n200.00 cash + 100.00 by you' }]);
  });
  it('a purchase in parts taken back or moved whole — one word about all of it', () => {
    const parts = [op('expense:1', { split: 's', f: 20_000 }), op('expense:2', { split: 's', f: 10_000, way: 'card' })];
    const say = (n: Partial<Parameters<typeof messagesOf>[0]>) => messagesOf({ fresh: [], changed: [], gone: [], ...n }, feedOf([]).head, 'en');
    expect(say({ gone: parts })).toEqual([{ title: 'Cancelled: went out 300.00 AED', body: 'Spare parts\n200.00 cash + 100.00 card\nIt is out of the totals now', tag: 's' }]);
    expect(say({ changed: parts.map((was) => ({ was, op: { ...was, d: '2027-03-09' } })) })).toEqual([{ title: 'Corrected: went out 300.00 AED', body: 'Spare parts\n200.00 cash + 100.00 card\nOn 9 March\nwas 10 March', tag: 's', open: 'expense:1' }]);
  });
  it('taken back, put right: which way the money went — and nothing of the invoice as it was; a refund says to whom', () => {
    const say = (n: Partial<Parameters<typeof messagesOf>[0]>) => messagesOf({ fresh: [], changed: [], gone: [], ...n }, feedOf([]).head, 'en')[0];
    const paid = op('p', { kind: 'customer', dir: 'in', way: 'you', who: 'Ahmed Saleh', f: 124_000, cat: undefined, inv: { total: 124_000, due: 0 } });
    expect(say({ gone: [paid] })).toMatchObject({ title: 'Cancelled: you received 1,240.00 AED', body: 'Ahmed Saleh\nIt is out of the totals now' });
    expect(say({ changed: [{ op: { ...paid, way: 'card' }, was: paid }] })).toMatchObject({ title: 'Corrected: came in 1,240.00 AED', body: 'Ahmed Saleh, card\nwas Paid to you' });
    expect(say({ gone: [op('c', { kind: 'count', dir: 'none', cat: undefined, f: 0, after: 50_000, count: { actual: 50_000, diff: 0 } })] })).toMatchObject({ title: 'Cancelled: cash counted, 500.00 AED', body: 'Cash in the garage: 1,000.00' });
    expect(say({ fresh: [op('r', { kind: 'refund', cat: undefined, f: 20_000, job: { n: 412, car: 'Toyota Camry', who: 'Ahmed Saleh' }, inv: { total: 124_000, due: 20_000 } })] })).toMatchObject({ title: 'Went out 200.00 AED, cash', body: 'Ahmed Saleh, refund to customer\nToyota Camry' });
  });
  it('many put right or taken back at once — said once, never in silence', () => {
    const list = Array.from({ length: MANY + 1 }, (_, i) => op(`expense:${i}`, { f: 1_000, after: 1 }));
    const say = (n: Partial<Parameters<typeof messagesOf>[0]>) => messagesOf({ fresh: [], changed: [], gone: [], ...n }, feedOf([]).head, 'en');
    expect(say({ gone: list })).toMatchObject([{ title: 'Cancelled: 6 operations', body: 'Went out 60.00\nThey are out of the totals now\nCash in the garage: 1,000.00' }]);
    expect(say({ changed: list.map((o) => ({ op: o, was: { ...o, f: 2_000 } })) })).toMatchObject([{ title: 'Corrected: 6 operations' }]);
  });
  it('the evening: what was written down after the last one for earlier days is said too', () => {
    const since = '2027-03-09T18:00:00.000Z';
    const late = op('l', { d: '2027-03-09', at: '2027-03-09T18:20:00.000Z', f: 200_000 });
    expect(dayMessage(feedOf([late, op('a')]), '2027-03-10', 'en', since)).toMatchObject({ title: 'Today: out 126.00 AED', body: 'For earlier days: out 2,000.00 AED\nCash in the garage: 1,000.00' });
    expect(dayMessage(feedOf([late]), '2027-03-10', 'en', since)).toMatchObject({ title: 'For earlier days: out 2,000.00 AED', body: 'Cash in the garage: 1,000.00' });
    // Counted late in the evening, and it did not match.
    expect(dayMessage(feedOf([op('c', { kind: 'count', dir: 'none', cat: undefined, f: 5_000, d: '2027-03-09', at: '2027-03-09T18:20:00.000Z', after: 1, count: { actual: 50_000, diff: -5_000 } })]), '2027-03-10', 'en', since)?.body).toMatch(/50\.00 short/);
    // Said the evening before already.
    expect(dayMessage(feedOf([{ ...late, at: '2027-03-09T10:00:00.000Z' }]), '2027-03-10', 'en', since)).toBeUndefined();
  });
  it('the evening in one; an empty day says nothing', () => {
    expect(dayMessage(feedOf([op('a'), op('b', { dir: 'in', kind: 'customer', f: 50_000 })]), '2027-03-10', 'en')).toMatchObject({ title: 'Today: in 500.00, out 126.00 AED', body: 'Cash in the garage: 1,000.00' });
    expect(dayMessage(feedOf([]), '2027-03-10', 'en')).toBeUndefined();
  });
});

describe('the owner’s words', () => {
  it('money and days', () => {
    expect(sum(123_456_789)).toBe('1,234,567.89');
    expect(signed({ dir: 'none', f: 500 })).toBe('5.00');
    expect([dayHead('2027-03-10', 'en', '2027-03-10'), dayHead('2027-03-09', 'ru', '2027-03-10'), dayHead('2027-03-07', 'en', '2027-03-10'), dayHead('2026-12-31', 'en', '2027-03-10'), dayHead('2027-03-07', 'ru', '2027-03-10')]).toEqual(['Today', 'Вчера', 'Sunday, 7 March', 'Thursday, 31 December 2026', 'Воскресенье, 7 марта']);
  });
  it('the garage’s capitals read as words; a mark, a size, an abbreviation stay', () => {
    expect(calm('FRONT BRAKE PADS')).toBe('Front brake pads');
    expect(calm('AC COMPRESSOR')).toBe('AC compressor');
    expect(calm('ENGINE OIL 5W-30 4LTR')).toBe('Engine oil 5W-30 4LTR');
    expect(calm('KYB SHOCK ABSORBER')).toBe('KYB shock absorber');
    expect(calm('Oil for BMW')).toBe('Oil for BMW');
    expect(calm('OIL FILTER')).toBe('Oil filter');
  });
  it('a name in capitals is written as a name', () => {
    expect(['AL BARAKA TRADING LLC', 'MR. OMAR', 'MR SAMI', 'JOHN DE LA CRUZ', 'Al Noor Spare Parts', 'SUN AND SEA CO. L.L.C', 'KFC', 'AL-FAJR GMC PARTS', 'дмитрий', 'MISS Sara'].map(calmName)).toEqual(['Al Baraka Trading LLC', 'Mr. Omar', 'Mr Sami', 'John De La Cruz', 'Al Noor Spare Parts', 'Sun and Sea Co. L.L.C', 'KFC', 'Al-Fajr GMC Parts', 'Дмитрий', 'Miss Sara']);
    expect(['painting materials', 'SERVICE FOR CUSTOMER'].map(calm)).toEqual(['Painting materials', 'Service for customer']);
  });
  it('a cash of less than nothing is said so', () => {
    expect(said(-50)).toBe('−0.50');
    expect(countWord({ diff: -325 }, 'en')).toBe('3.25 short');
  });
});
