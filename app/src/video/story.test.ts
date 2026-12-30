import { describe, expect, it } from 'vitest';
import { few, fitWords, fold, leftWords, LINES, nameParts, partLines, saidDiff, saidLeft, saidSum, sayDays, spokenLines, STEPS, timeline, type Story, type StoryStep } from './story';

/* The owner's video: what is told (invented figures). */

const step = (o: Partial<StoryStep> = {}): StoryStep => ({ key: 'x', kind: 'out', way: 'cash', icon: 'parts', fils: 43_500, cashFils: 100_000, title: 'Parts', sub: '', say: '435 dirhams went on parts.', facts: 'MONEY OUT: 435 dirhams, cash\nbought: OIL x5', docs: [], what: 'Parts', ...o });

describe('the AI’s words are taken only with the book’s figures', () => {
  it('takes a short sentence with the step’s own sum, once', () => {
    const s = fitWords(step(), { title: 'Front brakes.', say: 'We paid 435 dirhams for the front brakes' });
    expect([s.title, s.say]).toEqual(['Front brakes', 'We paid 435 dirhams for the front brakes.']);
  });
  it('keeps the program’s words: another sum, the sum twice, no sum, a number the books do not have, too long', () => {
    for (const say of ['We paid 453 dirhams for brakes.', 'We paid 435, yes 435 dirhams.', 'We paid for brakes.', 'We paid 435 dirhams for 7 filters.', `We paid 435 dirhams ${'and so on '.repeat(20)}`]) expect(fitWords(step(), { title: 'x', say }).say).toBe('435 dirhams went on parts.');
    expect(fitWords(step(), { title: 'Oil 9 litres', say: '' }).title).toBe('Parts');
  });
  it('a number the books have may be said', () => {
    expect(fitWords(step(), { say: 'We paid 435 dirhams for 5 litres of oil.' }).say).toContain('5 litres');
  });
});

describe('what is left is said', () => {
  it('cash, a card’s money, nothing left, below zero, money past the cash box', () => {
    expect(leftWords(step(), 0)).toBe('1,000 left in cash.');
    expect(leftWords(step(), 0, 'bank')).toBe('1,000 is left.');
    expect(leftWords(step({ cashFils: 0 }), 0, 'bank')).toBe('Nothing is left of it.');
    expect(leftWords(step({ cashFils: 0, earlier: 43_500 }), 0, 'bank')).toBe('It was paid from earlier money.');
    expect(leftWords(step({ cashFils: 0, earlier: 20_000 }), 0, 'bank')).toBe('200 of it came from earlier money. Nothing is left of this one.');
    expect(leftWords(step({ cashFils: -5000 }), 0)).toContain('minus 50');
    expect(leftWords(step({ cashFils: undefined }), 0)).toBe('The cash stays the same.');
  });
  it('below zero, a single dirham, fils', () => {
    expect([saidLeft(-70_000), saidLeft(-20), saidSum(100), saidSum(25), saidSum(0), saidDiff(-25), saidDiff(1000)]).toEqual(['minus 700', '0', '1 dirham', '25 fils', '0 dirhams', '25 fils short', '10 over']);
    expect(fitWords(step({ fils: 40 }), { say: 'We paid 40 fils for a stamp.' }).say).toBe('We paid 40 fils for a stamp.');
  });
  it('a new day is said before its first step', () => {
    const story = { purse: 'cash', intro: 'A.', outro: 'Z.', steps: [step(), step({ when: 'Tuesday, 29 December' })] } as unknown as Story;
    expect(spokenLines(story)[2]).toBe('Tuesday, 29 December. 435 dirhams went on parts. That leaves 1,000.');
  });
});

describe('a long story is told in few steps', () => {
  /** An invented book: the balance follows from the sums. */
  const book = (n: number, seed: number) => {
    let r = seed;
    const rnd = () => (r = (r * 1103515245 + 12345) % 2147483648) / 2147483648;
    let cash = 500_000;
    return Array.from({ length: n }, (_, i) => {
      const kind = rnd() < 0.3 ? 'in' : 'out';
      const fils = 100 + Math.floor(rnd() * 90_000);
      const past = rnd() < 0.1;
      if (!past) cash += kind === 'in' ? fils : -fils;
      return step({ key: String(i), kind, fils, cashFils: past ? undefined : cash, days: Array(2).fill(`2027-03-${String(1 + Math.floor(i / 9)).padStart(2, '0')}`) as [string, string], what: ['Parts', 'Fuel', 'Rent', 'Staff'][Math.floor(rnd() * 4)] });
    });
  };
  it('nothing is skipped: the sums and what is left are the book’s, whatever the book', () => {
    for (let seed = 1; seed < 60; seed++) {
      const steps = book(10 + seed * 3, seed);
      const out = fold(steps, STEPS, 1);
      expect(out[0]).toBe(steps[0]);
      const moved = (l: StoryStep[]) => l.reduce((s, x) => s + (x.kind === 'in' ? x.fils : -x.fils), 0);
      expect(moved(out)).toBe(moved(steps));
      let cash = 500_000;
      for (const x of out) {
        if (x.cashFils === undefined) continue;
        cash += x.kind === 'in' ? x.fils : -x.fils;
        expect(x.cashFils).toBe(cash);
      }
      expect(out.reduce((s, x) => s + (x.many?.n ?? 1), 0)).toBe(steps.length);
    }
  });
  it('a short one is left as it is; the large and this car’s own stay on their own', () => {
    const few = book(12, 3);
    expect(fold(few)).toEqual(few);
    const many = [step({ fils: 1 }), ...Array.from({ length: 30 }, (_, i) => step({ key: `k${i}`, fils: 1000 + i, title: `t${i}` }))];
    many[10] = step({ key: 'big', fils: 900_000, title: 'Engine' });
    many[20] = step({ key: 'mine', fils: 4000, title: 'Mine', keep: true });
    const out = fold(many, 10, 1);
    expect(out).toHaveLength(10);
    expect(out.map((x) => x.title)).toContain('Engine');
    expect(out.map((x) => x.title)).toContain('Mine');
  });
  it('several told as one say how many, how much, on what', () => {
    const [x] = fold([step({ fils: 10_000, what: 'Parts' }), step({ fils: 5000, what: 'Fuel', cashFils: 85_000 })], 1);
    expect([x.title, x.sub, x.say, x.cashFils]).toEqual(['2 payments', 'Parts, Fuel', '2 payments, 150 dirhams in all: parts and fuel.', 85_000]);
    // each of them is shown: its own words, car, sum; the AI's name for it only with the book's figures
    expect(partLines(x).map((l) => [l.title, l.kind, l.fils])).toEqual([['Parts', 'out', 10_000], ['Fuel', 'out', 5000]]);
    const named = nameParts(x, (p) => ({ title: p.what === 'Parts' ? 'Oil pump' : 'Fuel for 99 cars' }));
    expect(partLines(named).map((l) => l.title)).toEqual(['Oil pump', 'Fuel']);
    expect([named.title, named.sub, named.say, named.fils, named.cashFils]).toEqual(['2 payments', 'Parts, Fuel', '2 payments, 150 dirhams in all: oil pump and fuel.', 15_000, 85_000]);
    const [m] = fold([step({ fils: 10_000 }), step({ kind: 'in', fils: 30_000, cashFils: 120_000 })], 1);
    expect([m.kind, m.fils, m.sub]).toEqual(['in', 20_000, 'In 300.00 · Out 100.00']);
  });
  it('the lines under a sum add up to it, however many; a count is one of them; no more words than a breath', () => {
    for (let seed = 1; seed < 60; seed++) {
      for (const s of fold(book(20 + seed * 4, seed), STEPS, 1)) {
        if (!s.many) continue;
        const lines = partLines(s);
        expect(lines.length).toBeLessThanOrEqual(LINES);
        expect(lines.reduce((n, l) => n + (l.kind === 'in' ? l.fils : -l.fils), 0)).toBe(s.kind === 'in' ? s.fils : -s.fils);
        expect(s.many.parts.some((p) => p.many || p.docs.length)).toBe(false);
      }
    }
    const count = step({ kind: 'count', fils: 99_500, diffFils: -500, cashFils: 99_500 });
    expect(partLines(fold([step({ fils: 10_000 }), count], 1)[0]).map((l) => [l.title, l.kind, l.fils])).toEqual([['Parts', 'out', 10_000], ['Cash counted', 'out', 500]]);
    const long = fold(['Suspension bushing front lower', 'Compressor clutch and gas', 'Cylinder head skimming', 'Oil'].map((what, i) => step({ what, fils: 9000 - i })), 1)[0];
    expect(long.say).toBe('4 payments, 360 dirhams in all: suspension bushing front lower, compressor clutch and gas and more.');
  });
  it('a count short or over is not one more payment', () => {
    const count = step({ kind: 'count', fils: 99_500, diffFils: -500, cashFils: 99_500, what: 'Cash count', facts: '' });
    const [x] = fold([step({ fils: 10_000 }), count, step({ fils: 5000, cashFils: 94_500 })], 1);
    expect([x.title, x.sub, x.say, x.fils]).toEqual(['2 payments', 'Parts · Count −5.00', '2 payments, 150 dirhams in all: parts. The count was 5 short.', 15_500]);
    const [y] = fold([step({ fils: 10_000 }), count], 1);
    expect(y.say).toBe('1 payment, 100 dirhams: parts. The count was 5 short.');
    const [z] = fold([count, { ...count, diffFils: 700, cashFils: 100_200 }], 1);
    const got = step({ kind: 'in', fils: 10_000, cashFils: 100_000 });
    const [w] = fold([got, { ...count, diffFils: -50_000, cashFils: 50_000 }], 1);
    expect([w.title, w.sub, w.kind, w.fils]).toEqual(['1 payment and a count', 'In 100.00 · Count −500.00', 'out', 40_000]);
    const [m] = fold([step({ fils: 5000, cashFils: 0, earlier: 5000 }), step({ kind: 'in', fils: 50_000, cashFils: 50_000 })], 1);
    expect(leftWords(m, 0, 'bank')).toBe('50 of it came from earlier money. Now 500 is left.');
    expect(leftWords(step({ cashFils: 0, earlier: 30 }), 0, 'bank')).toContain('30 fils of it');
    expect([z.title, z.kind, z.fils, z.say]).toEqual(['Cash counted', 'in', 200, 'The cash was counted: 2 over.']);
  });
  it('whatever is told together, every day the money is of is said', () => {
    const word = (a: string, b: string) => (a === b ? a.slice(-2) : `${a.slice(-2)} to ${b.slice(-2)}`);
    for (let seed = 1; seed < 60; seed++) {
      const out = sayDays(fold(book(30 + seed * 2, seed), STEPS, 1), word);
      let now = out[0].days![1];
      for (const s of out.slice(1)) {
        const [a, b] = s.days!;
        if (a === b) expect(s.when).toBe(a === now ? undefined : word(a, a));
        else expect(s.when).toBe(a === now ? `Up to ${word(b, b)}` : word(a, b));
        now = b;
      }
    }
  });
  it('the smallest groups together', () => {
    expect(few([5, 4, 3, 2].map((fils) => ({ label: `g${fils}`, fils })), 3)).toEqual([{ label: 'g5', fils: 5 }, { label: 'g4', fils: 4 }, { label: 'The rest', fils: 5 }]);
  });
});

it('a scene lasts as long as its words, its papers long enough to be looked at', () => {
  const story = { steps: [step(), step({ docs: ['a', 'b', 'c'] })] } as unknown as Story;
  const { scenes, total } = timeline(story, [{ dur: 5 }, { dur: 6 }, { dur: 1 }, { dur: 9 }]);
  expect(scenes.map((s) => Math.round(s.dur * 10) / 10)).toEqual([6.1, 7, 8.4, 11.6]);
  expect(total).toBeCloseTo(33.1);
});
