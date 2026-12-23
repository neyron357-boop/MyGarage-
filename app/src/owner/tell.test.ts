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
    expect(r.said).toEqual([{ title: '⚙️ −130.00 AED · Cash', body: 'Front brake pads\u00a0×\u00a02 · Toyota Camry', tag: 'expense:a', open: 'expense:a' }]);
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
    expect(at([], 400_000 + QUIET_MS).said).toEqual([{ title: '❌ Cancelled · −126.00 AED', body: 'Spare parts', tag: 'expense:b' }]);
  });
  it('put right after it was said — said again, with what it was; its line says it too', () => {
    const at = player([op('expense:a')]);
    at([op('expense:a', { f: 10_000 })], 0);
    const r = at([op('expense:a', { f: 10_000 })], QUIET_MS);
    expect(r.said).toEqual([{ title: '✏️ Corrected · −100.00 AED', body: 'Spare parts\nCash · was 126.00', tag: 'expense:a', open: 'expense:a' }]);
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
    expect(at(parts, QUIET_MS).said).toEqual([{ title: '⚙️ −100.00 AED · Cash', body: 'Spare parts\n100.00 cash + 200.00 on credit', tag: 's', open: 'expense:1' }]);
  });
  it('bought at one shop and owed to another (v1.111, note №127): each named for what he is', () => {
    const say = (g: FeedOp[]) => messagesOf({ fresh: g, changed: [], gone: [] }, feedOf([]).head, 'en')[0];
    const credit = { way: 'credit', dir: 'none', kind: 'credit_buy', lines: [['FRONT BRAKE PADS', 2]], who: 'Al Noor Auto', owe: 'Ahmad', f: 20_000 } as Partial<FeedOp>;
    expect(say([op('expense:1', credit)]).body).toBe('Front brake pads\u00a0×\u00a02 · Al Noor Auto\nOwed to Ahmad');
    expect(say([op('expense:1', { split: 's', f: 10_000, who: 'Al Noor Auto' }), op('expense:2', { ...credit, split: 's' })]).body).toBe('Spare parts · Al Noor Auto\n100.00 cash + 200.00 on credit · owed to Ahmad');
    // The shop itself is owed: he is not said twice.
    expect(say([op('expense:1', { ...credit, owe: undefined })]).body).toBe('Front brake pads\u00a0×\u00a02\nOwed to Al Noor Auto');
    expect(say([op('expense:1', { split: 's', f: 10_000, who: 'Al Noor Auto' }), op('expense:2', { ...credit, split: 's', owe: undefined })]).body).toBe('Spare parts · Al Noor Auto\n100.00 cash + 200.00 on credit');
    // Nobody is named: that it is not paid is said still.
    expect(say([op('expense:1', { way: 'credit', dir: 'none', kind: 'credit_buy' })]).body).toBe('Spare parts\nNot paid yet');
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
    expect(said[0]).toMatchObject({ title: '📋 12 operations', body: 'Came in 100.00 · Went out 70.00' });
    expect(said[0].open).toBeUndefined();
  });
  it('the words of each kind', () => {
    const say = (o: FeedOp) => messagesOf({ fresh: [o], changed: [], gone: [] }, feedOf([]).head, 'en')[0];
    const ahmed = { kind: 'customer', dir: 'in', way: 'card', who: 'Ahmed Saleh', f: 124_000, cat: undefined, job: { n: 412, car: 'Toyota Camry', plate: 'A 11111', who: 'Ahmed Saleh' } } as const;
    expect(say(op('p', { ...ahmed, inv: { total: 124_000, due: 0 } }))).toMatchObject({ title: '💰 +1,240.00 AED · Card', body: 'Ahmed Saleh · Toyota Camry' });
    expect(say(op('p', { ...ahmed, inv: { total: 154_000, due: 30_000 } })).body).toBe('Ahmed Saleh · Toyota Camry\n300.00 still to pay');
    expect(say(op('p', { ...ahmed, pre: 1, inv: undefined })).body).toBe('Ahmed Saleh · Toyota Camry\nPrepayment');
    expect(say(op('p', { ...ahmed, who: undefined, job: { n: 412, car: 'Toyota Camry' } })).body).toBe('Toyota Camry');
    expect(say(op('p', { ...ahmed, way: 'you' }))).toMatchObject({ title: '💰 +1,240.00 AED · Paid to you', body: 'Ahmed Saleh · Toyota Camry' });
    expect(say(op('p', { way: 'you', note: 'WORKSHOP RENT' }))).toMatchObject({ title: '⚙️ −126.00 AED · Paid by you', body: 'Workshop rent' });
    expect(say(op('p', { kind: 'credit_buy', way: 'credit', dir: 'none', who: 'Star', note: 'RADIATOR' }))).toMatchObject({ title: '⏳ 126.00 AED · On credit', body: 'Radiator\nOwed to Star' });
    expect(say(op('c', { kind: 'count', dir: 'none', cat: undefined, after: 50_000, count: { actual: 50_000, diff: -500, why: 'change given wrong' } }))).toMatchObject({ title: '🧮 5.00 short · Cash counted', body: 'Change given wrong\nCash in the garage: 1,000.00' });
    expect(say(op('t', { kind: 'to_you', after: 1_000 }))).toMatchObject({ title: '👤 126.00 AED · Cash handed to you', body: 'Cash in the garage: 1,000.00' });
    expect(say(op('p', { d: '2027-03-08' })).body).toBe('Spare parts\nOn 8 March');
    expect(say(op('p', { kind: 'salary', who: 'Rustam', pay: { kind: 'salary', month: '2027-02' } })).body).toBe('Rustam · Salary for February');
    expect(say(op('p', { kind: 'debt_paid', who: 'Star Spares', note: 'RADIATOR' })).body).toBe('Star Spares · Debt paid back');
  });
  it('the cash is said only where the cash itself is what it is about — and it is the cash of now', () => {
    const head = feedOf([], 190_000).head;
    const say = (n: Partial<Parameters<typeof messagesOf>[0]>) => messagesOf({ fresh: [], changed: [], gone: [], ...n }, head, 'en')[0].body;
    const given = op('income:o', { d: '2027-03-08', t: undefined, dir: 'in', kind: 'from_you', cat: undefined, f: 50_000, after: 160_000 });
    expect(say({ fresh: [given] })).toBe('On 8 March\nCash in the garage: 1,900.00');
    // An ordinary operation: not a word about the cash.
    expect(say({ fresh: [op('expense:c', { after: 160_000 })] })).toBe('Spare parts');
    expect(say({ gone: [given] })).toBe('Money from you\nOn 8 March');
  });
  it('his own money: by the bank it is said so, there is no cash of it (v1.114)', () => {
    const head = feedOf([]).head;
    const say = (n: Partial<Parameters<typeof messagesOf>[0]>, lang: 'en' | 'ru' = 'en') => messagesOf({ fresh: [], changed: [], gone: [], ...n }, head, lang)[0];
    const cash = op('income:1', { dir: 'in', kind: 'from_you', cat: undefined, f: 500_000, after: 600_000 });
    const bank: FeedOp = { ...cash, way: 'transfer', after: undefined };
    expect(say({ fresh: [bank] })).toMatchObject({ title: '👤 5,000.00 AED · Money from you', body: 'Bank transfer' });
    expect(say({ changed: [{ op: bank, was: cash }] })).toMatchObject({ title: '✏️ Corrected · 5,000.00 AED', body: 'Money from you · Bank transfer · was Cash' });
    expect(say({ changed: [{ op: bank, was: cash }] }, 'ru').body).toBe('Деньги от вас · Перевод · раньше: наличные');
  });
  it('a debt: whom the garage owes is said when it is made by a correction, and when it is no more', () => {
    const say = (n: Partial<Parameters<typeof messagesOf>[0]>) => messagesOf({ fresh: [], changed: [], gone: [], ...n }, feedOf([]).head, 'en')[0];
    const paid = op('expense:1', { f: 24_000, who: 'Al Noor Auto', note: 'RADIATOR' });
    const owed: FeedOp = { ...paid, kind: 'credit_buy', way: 'credit', dir: 'none' };
    expect(say({ changed: [{ op: owed, was: paid }] })).toMatchObject({ title: '✏️ Corrected · 240.00 AED', body: 'Radiator\nOn credit · owed to Al Noor Auto · was Cash' });
    expect(say({ gone: [owed] })).toMatchObject({ title: '❌ Cancelled · 240.00 AED', body: 'Radiator\nOn credit · owed to Al Noor Auto' });
    const parts = [op('expense:1', { split: 's', f: 10_000, who: 'Star', note: 'RADIATOR' }), op('expense:2', { split: 's', f: 20_000, who: 'Star', note: 'RADIATOR', kind: 'credit_buy', way: 'credit', dir: 'none' })];
    expect(say({ gone: parts })).toMatchObject({ title: '❌ Cancelled · −100.00 AED', body: 'Radiator · Star\n100.00 cash + 200.00 on credit' });
    const job = { n: 1, car: 'Toyota Camry' };
    expect(say({ fresh: parts.map((o) => ({ ...o, job })) }).body).toBe('Radiator · Toyota Camry\n100.00 cash + 200.00 on credit · owed to Star');
  });
  it('many at once: his own money, a debt and a cash that did not match are not hidden behind the sums', () => {
    const list = [
      ...Array.from({ length: 3 }, (_, i) => op(`expense:${i}`, { f: 1_000 })),
      op('income:1', { dir: 'in', kind: 'from_you', cat: undefined, f: 500_000 }),
      op('movement:1', { kind: 'to_you', cat: undefined, f: 300_000 }),
      op('expense:9', { kind: 'credit_buy', way: 'credit', dir: 'none', f: 240_000 }),
      op('closing:1', { kind: 'count', dir: 'none', cat: undefined, f: 500, count: { actual: 1, diff: -500 } }),
    ];
    expect(messagesOf({ fresh: list, changed: [], gone: [] }, feedOf([]).head, 'en')).toMatchObject([
      { title: '📋 7 operations', body: 'Went out 30.00\nMoney from you: 5,000.00\nCash handed to you: 3,000.00\nBought on credit: 2,400.00\nCash counted · 5.00 short' },
    ]);
  });
  it('what it was for is not lost, nor said twice', () => {
    const say = (x: Partial<FeedOp>, lang: 'en' | 'ru' = 'en') => messagesOf({ fresh: [op('p', x)], changed: [], gone: [] }, { ...feedOf([]).head, cats: { c1: { en: 'Car wash', ru: 'Мойка машин' } } }, lang)[0];
    expect(say({ kind: 'customer', dir: 'in', cat: undefined, note: 'old tyres sold' }).body).toBe('Old tyres sold');
    expect(say({ kind: 'refund', cat: undefined, job: { n: 1, car: 'Kia Rio' } }).body).toBe('Kia Rio · Refund to customer');
    expect(say({ who: 'Car Wash' })).toMatchObject({ title: '💧 −126.00 AED · Cash', body: 'Car wash' });
    // Russian: the line of facts begins as a line does.
    expect(say({ kind: 'customer', dir: 'in', cat: undefined, who: 'Ahmed', inv: { total: 2, due: 10_000 } }, 'ru').body).toBe('Ahmed\nОсталось доплатить 100.00');
  });
  it('a car taken in by its plate alone is named by it; one word is not said twice', () => {
    const say = (x: Partial<FeedOp>) => messagesOf({ fresh: [op('p', x)], changed: [], gone: [] }, feedOf([]).head, 'en')[0].body;
    const job = { n: 501, plate: 'Dubai L 11111' };
    expect(say({ kind: 'customer', dir: 'in', cat: undefined, pre: 1, job })).toBe('Prepayment · Dubai L 11111');
    expect(say({ kind: 'customer', dir: 'in', cat: undefined, job })).toBe('Customer payment · Dubai L 11111');
    expect(say({ kind: 'refund', cat: undefined, job })).toBe('Refund to customer · Dubai L 11111');
    expect(say({ note: 'RADIATOR', who: 'Star', job })).toBe('Radiator · Dubai L 11111');
    // With its make and model — by them, not by the plate too.
    expect(say({ note: 'RADIATOR', job: { ...job, car: 'Toyota Camry' } })).toBe('Radiator · Toyota Camry');
  });
  it('parts of a purchase told at different moments: neither takes the place of the other', () => {
    const a = op('expense:1', { split: 's', f: 31_000 });
    const b = op('expense:2', { split: 's', f: 76_000, way: 'card' });
    const at = player();
    at([a, { ...b, f: 71_000 }], 0);
    at([a, b], 12_000);
    expect([...at([a, b], QUIET_MS).said, ...at([a, b], 12_000 + QUIET_MS).said].map((m) => [m.title, m.tag])).toEqual([['⚙️ −310.00 AED · Cash', 'expense:1'], ['⚙️ −760.00 AED · Card', 'expense:2']]);
  });
  it('a purchase in parts put right: as its parts were, money and debt not added together', () => {
    const p = (cash: number, credit: number) => [op('expense:1', { split: 's', f: cash }), op('expense:2', { split: 's', f: credit, way: 'credit', dir: 'none', kind: 'credit_buy' })];
    const say = (was: FeedOp[], now: FeedOp[]) => messagesOf({ fresh: [], changed: now.map((o, i) => ({ op: o, was: was[i] })), gone: [] }, feedOf([]).head, 'en')[0];
    expect(say(p(40_000, 70_000), p(45_000, 75_000))).toMatchObject({ title: '✏️ Corrected · −450.00 AED', body: 'Spare parts\n450.00 cash + 750.00 on credit · was 400.00 cash + 700.00 on credit' });
    expect(say(p(30_000, 70_000), p(35_000, 65_000)).body).toBe('Spare parts\n350.00 cash + 650.00 on credit · was 300.00 cash + 700.00 on credit');
  });
  it('of the cash itself: why and which day in one line, the cash of now under it', () => {
    const say = (n: Partial<Parameters<typeof messagesOf>[0]>) => messagesOf({ fresh: [], changed: [], gone: [], ...n }, feedOf([]).head, 'en')[0].body;
    const d = '2027-03-08';
    expect(say({ fresh: [op('t', { kind: 'to_you', cat: undefined, after: 1, note: 'Handed to him at the office', d })] })).toBe('Handed to him at the office · on 8 March\nCash in the garage: 1,000.00');
    const count = (diff: number) => op('c', { kind: 'count', dir: 'none', cat: undefined, after: 1, d, count: { actual: 1, diff, why: 'change given wrong' } });
    expect(say({ fresh: [count(-500)] })).toBe('Change given wrong · on 8 March\nCash in the garage: 1,000.00');
    expect(say({ changed: [{ op: count(-300), was: count(-500) }] })).toBe('Corrected · was 5.00 short · Change given wrong · on 8 March\nCash in the garage: 1,000.00');
  });
  it('the evening: a debt made that day is said, a day of only that too', () => {
    const debt = op('a', { kind: 'credit_buy', way: 'credit', dir: 'none', f: 300_000, who: 'Star' });
    expect(dayMessage(feedOf([debt]), '2027-03-10', 'en')).toMatchObject({ title: '🌙 Today', body: 'Bought on credit: 3,000.00\nCash in the garage: 1,000.00' });
  });
  it('every kind of operation has its own sign first; two lines under it at the most', () => {
    const cats = { c1: { en: 'Spare parts', ru: 'Запчасти' }, c2: { en: 'Fuel', ru: 'Топливо' }, c3: { en: 'Rent', ru: 'Аренда' }, c4: { en: 'Something of theirs', ru: 'Своё' } };
    const head = { ...feedOf([]).head, cats };
    const say = (x: Partial<FeedOp>, lang: 'en' | 'ru' = 'en') => messagesOf({ fresh: [op('p', x)], changed: [], gone: [] }, head, lang)[0];
    const job = { n: 412, car: 'Toyota Camry', plate: 'A 11111', who: 'Ahmed Saleh' };
    const all: Partial<FeedOp>[] = [
      { kind: 'customer', dir: 'in', who: 'Ahmed Saleh', cat: undefined, job, inv: { total: 2, due: 1 }, d: '2027-03-01', after: 1 },
      { who: 'Star Spares', job, note: 'RADIATOR', after: 1 },
      { cat: 'c2' },
      { cat: 'c3' },
      { cat: 'c4' },
      { kind: 'salary', who: 'Rustam', cat: undefined, pay: { kind: 'advance', month: '2027-03' } },
      { kind: 'credit_buy', dir: 'none', way: 'credit', who: 'Star Spares', job, d: '2027-03-01' },
      { kind: 'debt_paid', who: 'Star Spares', cat: undefined },
      { kind: 'from_you', dir: 'in', cat: undefined, after: 1, note: 'For the rent', d: '2027-03-01' },
      { kind: 'move', dir: 'out', cat: undefined, after: 1 },
      { kind: 'fix', dir: 'in', cat: undefined, after: 1 },
      { kind: 'count', dir: 'none', cat: undefined, after: 1, count: { actual: 1, diff: 0 } },
    ];
    expect(all.map((x) => say(x).title)).toEqual([
      '💰 +126.00 AED · Cash',
      '⚙️ −126.00 AED · Cash',
      '⛽ −126.00 AED · Cash',
      '🏢 −126.00 AED · Cash',
      '🏷️ −126.00 AED · Cash',
      '👷 −126.00 AED · Cash',
      '⏳ 126.00 AED · On credit',
      '↩️ −126.00 AED · Cash',
      '👤 126.00 AED · Money from you',
      '🏦 126.00 AED · Cash put in the bank',
      '✏️ +126.00 AED · Cash correction',
      '🧮 Matched · Cash counted',
    ]);
    expect(all.map((x) => say(x, 'ru').title)).toEqual([
      '💰 +126.00 AED · Наличные',
      '⚙️ −126.00 AED · Наличные',
      '⛽ −126.00 AED · Наличные',
      '🏢 −126.00 AED · Наличные',
      '🏷️ −126.00 AED · Наличные',
      '👷 −126.00 AED · Наличные',
      '⏳ 126.00 AED · В долг',
      '↩️ −126.00 AED · Наличные',
      '👤 126.00 AED · Деньги от вас',
      '🏦 126.00 AED · Наличные отданы в банк',
      '✏️ +126.00 AED · Поправка наличных',
      '🧮 Сошлось · Наличные пересчитаны',
    ]);
    for (const lang of ['en', 'ru'] as const) for (const x of all) expect(say(x, lang).body.split('\n').length).toBeLessThanOrEqual(2);
    // As on his phone: four lines of words before v1.114.
    expect(say({ kind: 'customer', dir: 'in', way: 'cash', f: 124_000, who: 'Ahmed Saleh', cat: undefined, job: { n: 1, car: 'Toyota Camry', plate: 'A 11111', who: 'Ahmed Saleh' }, inv: { total: 124_000, due: 0 }, after: 142_600 })).toMatchObject({ title: '💰 +1,240.00 AED · Cash', body: 'Ahmed Saleh · Toyota Camry' });
  });
  it('a count whose difference is another one now: the count is said, not a «sum» of it', () => {
    const count = (diff: number) => op('closing:1', { kind: 'count', dir: 'none', cat: undefined, f: Math.abs(diff), after: 190_000, count: { actual: 190_000, diff } });
    const at = player([count(-10_000)]);
    at([count(0)], 0);
    const r = at([count(0)], QUIET_MS);
    expect(r.said).toEqual([{ title: '✏️ Matched · Cash counted', body: 'Corrected · was 100.00 short\nCash in the garage: 1,000.00', tag: 'closing:1', open: 'closing:1' }]);
    expect(wasOf({ ...r.told.get('closing:1')!, first: count(-10_000) }, count(0))).toMatchObject({ diff: -10_000 });
  });
  it('its parts taken back one by one: each said, neither in the place of the other', () => {
    const parts = [op('expense:1', { split: 's', f: 20_000 }), op('expense:2', { split: 's', f: 10_000, way: 'card' })];
    const at = player(parts);
    at([parts[1]], 0);
    at([], 12_000);
    const tags = [...at([], QUIET_MS).said, ...at([], 12_000 + QUIET_MS).said].map((m) => `${m.title} ${m.tag}`);
    expect(tags).toEqual(['❌ Cancelled · −200.00 AED expense:1', '❌ Cancelled · −100.00 AED expense:2']);
  });
  it('partly from the cash, partly by himself — «went out», whichever part comes first', () => {
    const parts = [op('expense:1', { split: 's', f: 20_000 }), op('expense:2', { split: 's', f: 10_000, way: 'you' })];
    for (const list of [parts, [...parts].reverse()]) expect(messagesOf({ fresh: list, changed: [], gone: [] }, feedOf([]).head, 'en')).toMatchObject([{ title: '⚙️ −300.00 AED', body: 'Spare parts\n200.00 cash + 100.00 by you' }]);
  });
  it('a purchase in parts taken back or moved whole — one word about all of it', () => {
    const parts = [op('expense:1', { split: 's', f: 20_000 }), op('expense:2', { split: 's', f: 10_000, way: 'card' })];
    const say = (n: Partial<Parameters<typeof messagesOf>[0]>) => messagesOf({ fresh: [], changed: [], gone: [], ...n }, feedOf([]).head, 'en');
    expect(say({ gone: parts })).toEqual([{ title: '❌ Cancelled · −300.00 AED', body: 'Spare parts', tag: 's' }]);
    expect(say({ changed: parts.map((was) => ({ was, op: { ...was, d: '2027-03-09' } })) })).toEqual([{ title: '✏️ Corrected · −300.00 AED', body: 'Spare parts\n200.00 cash + 100.00 card · on 9 March · was 10 March', tag: 's', open: 'expense:1' }]);
  });
  it('taken back, put right: which way the money went — and nothing of the invoice as it was; a refund says to whom', () => {
    const say = (n: Partial<Parameters<typeof messagesOf>[0]>) => messagesOf({ fresh: [], changed: [], gone: [], ...n }, feedOf([]).head, 'en')[0];
    const paid = op('p', { kind: 'customer', dir: 'in', way: 'you', who: 'Ahmed Saleh', f: 124_000, cat: undefined, inv: { total: 124_000, due: 0 } });
    expect(say({ gone: [paid] })).toMatchObject({ title: '❌ Cancelled · +1,240.00 AED', body: 'Ahmed Saleh' });
    expect(say({ changed: [{ op: { ...paid, way: 'card' }, was: paid }] })).toMatchObject({ title: '✏️ Corrected · +1,240.00 AED', body: 'Ahmed Saleh\nCard · was Paid to you' });
    expect(say({ gone: [op('c', { kind: 'count', dir: 'none', cat: undefined, f: 0, after: 50_000, count: { actual: 50_000, diff: 0 } })] })).toMatchObject({ title: '❌ Cancelled · Cash counted', body: 'Cash in the garage: 1,000.00' });
    expect(say({ fresh: [op('r', { kind: 'refund', cat: undefined, f: 20_000, job: { n: 412, car: 'Toyota Camry', who: 'Ahmed Saleh' }, inv: { total: 124_000, due: 20_000 } })] })).toMatchObject({ title: '💸 −200.00 AED · Cash', body: 'Ahmed Saleh · Refund to customer' });
  });
  it('many put right or taken back at once — said once, never in silence', () => {
    const list = Array.from({ length: MANY + 1 }, (_, i) => op(`expense:${i}`, { f: 1_000, after: 1 }));
    const say = (n: Partial<Parameters<typeof messagesOf>[0]>) => messagesOf({ fresh: [], changed: [], gone: [], ...n }, feedOf([]).head, 'en');
    expect(say({ gone: list })).toMatchObject([{ title: '❌ Cancelled · 6 operations', body: 'Spare parts' }]);
    expect(say({ gone: list.map((o, i) => ({ ...o, note: `PART ${'ABCDEFGH'[i]}` })) })[0].body).toBe('Part A · Part B · and\u00a04\u00a0more');
    expect(say({ changed: list.map((o) => ({ op: o, was: { ...o, f: 2_000 } })) })).toMatchObject([{ title: '✏️ Corrected · 6 operations' }]);
  });
  it('the evening: what was written down after the last one for earlier days is said too', () => {
    const since = '2027-03-09T18:00:00.000Z';
    const late = op('l', { d: '2027-03-09', at: '2027-03-09T18:20:00.000Z', f: 200_000 });
    expect(dayMessage(feedOf([late, op('a')]), '2027-03-10', 'en', since)).toMatchObject({ title: '🌙 Today', body: 'Went out 126.00\nFor earlier days: went out 2,000.00\nCash in the garage: 1,000.00' });
    expect(dayMessage(feedOf([late]), '2027-03-10', 'en', since)).toMatchObject({ title: '🌙 Today', body: 'For earlier days: went out 2,000.00\nCash in the garage: 1,000.00' });
    // Counted late in the evening, and it did not match.
    expect(dayMessage(feedOf([op('c', { kind: 'count', dir: 'none', cat: undefined, f: 5_000, d: '2027-03-09', at: '2027-03-09T18:20:00.000Z', after: 1, count: { actual: 50_000, diff: -5_000 } })]), '2027-03-10', 'en', since)?.body).toBe('Cash in the garage: 1,000.00 · 50.00 short');
    // Said the evening before already.
    expect(dayMessage(feedOf([{ ...late, at: '2027-03-09T10:00:00.000Z' }]), '2027-03-10', 'en', since)).toBeUndefined();
  });
  it('the evening in one; an empty day says nothing', () => {
    expect(dayMessage(feedOf([op('a'), op('b', { dir: 'in', kind: 'customer', f: 50_000 })]), '2027-03-10', 'en')).toMatchObject({ title: '🌙 Today', body: 'Came in 500.00 · Went out 126.00\nCash in the garage: 1,000.00' });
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
    expect(calm('RIGHT WHEEL BEARING (), FRONT BRAKE PADS')).toBe('Right wheel bearing, front brake pads');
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
