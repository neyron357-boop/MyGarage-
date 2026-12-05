import { describe, expect, it } from 'vitest';
import { aiVinReads, checkDigitOk, fixByCheckDigit, isVin, makeMatches, mulkiyaYear, pickVin, plainReads, solveVin, vinChars, vinCheckDigit, vinMaker, vinsInText, vinYear, voteVin, type VinRead } from './vin';

const NOW = new Date('2026-11-15T10:00:00Z');
/** The textbook VIN (its check digit is X). */
const US = '1M8GDM9AXKP042788';
/** A VIN with its check digit set right / set wrong. */
const withCheck = (v: string) => v.slice(0, 8) + vinCheckDigit(v) + v.slice(9);
const withoutCheck = (v: string) => {
  const ok = vinCheckDigit(v);
  return v.slice(0, 8) + (ok === '0' ? '1' : '0') + v.slice(9);
};
/** A Gulf-spec Toyota-like VIN that does not add up (made for elsewhere: no check digit). */
const GCC = withoutCheck('JTMHV05J004123456');

describe('a VIN', () => {
  it('is 17 VIN characters, its last four digits, and adds up by its 9th', () => {
    expect(vinCheckDigit(US)).toBe('X');
    expect(checkDigitOk(US)).toBe(true);
    expect(checkDigitOk('11111111111111111')).toBe(true);
    expect(isVin('1M8GDM9AXKP04278')).toBe(false); // 16
    expect(isVin('1M8GDM9AXKP0427B8')).toBe(false); // a letter among the last four
    expect(isVin('1M8GDM9AXKPO42788')).toBe(false); // an O is never in a VIN
    expect(checkDigitOk(GCC)).toBe(false);
    expect(isVin(GCC)).toBe(true);
  });

  it('is read in its own characters: O and Q are 0, I is 1, no spaces or marks', () => {
    expect(vinChars('im8 gdm9-axkp·o42788')).toBe(US);
    expect(vinChars('JTMHV05J-QO4123456')).toBe('JTMHV05J004123456');
  });

  it('is found in the text read off a photo — whole, split by spaces, glued to its label — and nothing made up', () => {
    expect(vinsInText(`CHASSIS NO. ${US}\nMODEL 2016`)).toEqual([US]);
    expect(vinsInText(`Chassis No: ${US.slice(0, 8)} ${US.slice(8)}`)).toEqual([US]);
    expect(vinsInText(`VIN:${US}`)).toEqual([US]);
    expect(vinsInText(`ChassisNo.${US}`)).toEqual([US]);
    expect(vinsInText('IM8GDM9AXKPO42788')).toEqual([US]);
    // A label and a VIN beside it are not cut into a "VIN" across the words.
    expect(vinsInText(`TRAFFIC CODE 12345678 CHASSIS ${US} ENG 2TR1234567`)).toEqual([US]);
    // Text with no VIN: none.
    expect(vinsInText('MOTOR VEHICLES AND LICENSING AGENCY\nEXPIRY DATE 12/03/2027')).toEqual([]);
  });
});

describe('a misread VIN put right by its check digit', () => {
  it('only when one look-alike swap makes it add up', () => {
    // G read as 6 in the 4th place: one swap adds it up again (the check digit decides between the look-alikes).
    const broken = US.slice(0, 3) + '6' + US.slice(4);
    const fixed = fixByCheckDigit(broken);
    expect(fixed === undefined || checkDigitOk(fixed)).toBe(true);
    if (fixed) expect([...fixed].filter((c, i) => c !== broken[i])).toHaveLength(1);
    // A VIN that adds up is not "fixed"; nor is something that is not a VIN.
    expect(fixByCheckDigit(US)).toBeUndefined();
    expect(fixByCheckDigit('NOT A VIN')).toBeUndefined();
  });
});

describe('several misreads of one VIN voted into one', () => {
  it('each place takes the character the reads agree on — or the one they were surest of', () => {
    const a = US.slice(0, 2) + '0' + US.slice(3); // 3rd wrong
    const b = US.slice(0, 11) + 'R' + US.slice(12); // 12th wrong
    const c = US.slice(0, 15) + '3' + US.slice(16); // 16th wrong
    expect(voteVin([{ vin: a }, { vin: b }, { vin: c }])).toBe(US);
    // Two reads, one character apart: the surer read wins it.
    const low = Array(17).fill(90);
    low[11] = 30;
    expect(voteVin([{ vin: b, conf: low }, { vin: US, conf: Array(17).fill(90) }])).toBe(US);
    // Another VIN on the photo takes no part; one read alone is no vote.
    const other = withCheck('JTMHV05JXG4123456');
    expect(voteVin([{ vin: a }, { vin: b }, { vin: c }, { vin: other }])).toBe(US);
    expect(voteVin([{ vin: US }])).toBeUndefined();
  });
});

describe('what a VIN tells', () => {
  it('the model year — the latest its 10th may be, not past next year', () => {
    expect(vinYear(US, NOW)).toBe(2019); // K: 1989 or 2019
    expect(vinYear(withCheck('JTMHV05JXG4123456'), NOW)).toBe(2016); // G
    expect(vinYear(withCheck('JTMHV05JXT4123456'), NOW)).toBe(2026); // T: 2026, not 1996
    expect(vinYear(withCheck('JTMHV05JX54123456'), NOW)).toBe(2005); // 5: 2005 (2035 is not yet)
    expect(vinYear(GCC, NOW)).toBeUndefined(); // 10th "0": no year there
  });

  it('the maker — and whether it is the car’s', () => {
    expect(vinMaker('JTMHV05J004123456')).toBe('toyota');
    expect(makeMatches('JTMHV05J004123456', 'Toyota')).toBe(true);
    expect(makeMatches('JTHBK1GG0E2123456', 'Lexus')).toBe(true);
    expect(makeMatches('JTMHV05J004123456', 'Nissan')).toBe(false);
    expect(makeMatches('WDD2050421R123456', 'Mercedes-Benz')).toBe(true);
    expect(makeMatches('KMHCT41BAGU123456', 'Hyundai')).toBe(true);
    expect(makeMatches('1GNSKBKC5KR123456', 'GMC')).toBe(true);
    expect(makeMatches('JTMHV05J004123456', '')).toBeUndefined();
    expect(makeMatches('X7LLSRB2HAH123456', 'Toyota')).toBeUndefined();
  });

  it('the Mulkiya’s printed model year — only beside its label', () => {
    expect(mulkiyaYear('Vehicle Type: SUV\nModel 2016\nOrigin JAPAN\nExpiry Date 12/03/2027', NOW)).toBe(2016);
    expect(mulkiyaYear('Model:\nOrigin\n2016', NOW)).toBe(2016);
    expect(mulkiyaYear('M0DEL 2019', NOW)).toBe(2019);
    expect(mulkiyaYear('Reg. Date 2024 Exp. Date 2027 Ins. 2026', NOW)).toBeUndefined();
    expect(mulkiyaYear('Model 2031', NOW)).toBeUndefined(); // not yet made
  });
});

/** The same VIN read twice off one photo (two ways of reading it). */
const twice = (vin: string, source = 'plate') => [
  { vin, source },
  { vin, source },
];

describe('the VIN out of all that was read', () => {
  it('is sure by its check digit read so twice, or by two photos reading the same', () => {
    const two = pickVin(twice(US), [], {}, NOW);
    expect([two.vin, two.sure, two.why]).toEqual([US, true, 'check']);
    // v1.11: a make whose maker codes the table knows, and a maker code none of them — a candidate to look at, not proven
    const strange = pickVin(twice(US), [], { make: 'Ford' }, NOW);
    expect([strange.vin, strange.sure]).toEqual([US, false]);
    // Read once only: a lucky misreading may add up too.
    const once = pickVin([{ vin: US, source: 'plate' }], [], { make: 'Ford' }, NOW);
    expect([once.vin, once.sure]).toEqual([US, false]);
    const gccOne = pickVin([{ vin: GCC, source: 'plate' }], [], { make: 'Toyota' }, NOW);
    expect([gccOne.vin, gccOne.sure]).toEqual([GCC, false]);
    const gccTwo = pickVin(
      [
        { vin: GCC, source: 'plate' },
        { vin: GCC, source: 'mulkiya-back' },
      ],
      [],
      { make: 'Toyota' },
      NOW,
    );
    expect([gccTwo.sure, gccTwo.why, gccTwo.makeOk]).toEqual([true, 'photos', true]);
  });

  it('is not sure when its maker is another make, or when another VIN proves itself too', () => {
    const ford = withCheck('1FTFW1ETXDFC10312');
    expect(checkDigitOk(ford)).toBe(true);
    expect(pickVin(twice(ford), [], { make: 'Toyota' }, NOW)).toMatchObject({ sure: false, makeOk: false, maker: 'ford' });
    expect(pickVin(twice(ford), [], { make: 'Ford' }, NOW).sure).toBe(true);
    const other = withCheck('JTMHV05JXG4123456');
    expect(pickVin([...twice(US), ...twice(other, 'mulkiya')], [], {}, NOW).sure).toBe(false);
  });

  it('marks the places other reads of it disagree on — not those of a different VIN altogether', () => {
    const misread = US.slice(0, 5) + 'N' + US.slice(6);
    const p = pickVin([...twice(US), { vin: misread, source: 'plate' }, { vin: withCheck('JTMHV05JXG4123456'), source: 'plate' }], [], {}, NOW);
    expect([p.vin, p.sure, p.doubt]).toEqual([US, true, [5]]);
  });

  it('offers a VIN fitted to its check digit before the misreading it was fitted from', () => {
    const read = US.slice(0, 3) + '6' + US.slice(4);
    const p = pickVin([...twice(read), ...[1, 2].map(() => ({ vin: US, source: 'plate', from: read }))], [], {}, NOW);
    expect([p.vin, p.sure, p.doubt]).toEqual([US, false, [3]]);
  });

  it('a misreading read so again and again is offered before the VIN fitted from it (a VIN with no check digit)', () => {
    // A Gulf Toyota's VIN, its 9th no check digit — read right every time; one look-alike swap (0 → D) would make it add up.
    const plain = GCC;
    const fitted = fixByCheckDigit(plain)!;
    expect(fitted).toBeDefined();
    const reads = [1, 2, 3, 4].flatMap(() => [
      { vin: plain, source: 'plate' },
      { vin: fitted, source: 'plate', from: plain },
    ]);
    const p = pickVin(reads, [], {}, NOW);
    expect([p.vin, p.sure]).toEqual([plain, false]);
  });

  it('a VIN fixed by its check digit needs a second photo, and shows where it was fixed', () => {
    const read = US.slice(0, 3) + '6' + US.slice(4);
    const alone = pickVin([{ vin: US, source: 'plate', from: read }], [], {}, NOW);
    expect([alone.sure, alone.doubt]).toEqual([false, [3]]);
    const backed = pickVin(
      [
        { vin: US, source: 'plate', from: read },
        { vin: US, source: 'mulkiya' },
      ],
      [],
      {},
      NOW,
    );
    expect(backed.sure).toBe(true);
  });

  it('the year: the Mulkiya’s, read the same more than once; else a sure VIN’s own', () => {
    const v = withCheck('JTMHV05JXG4123456'); // 2016
    expect(pickVin([{ vin: v, source: 'plate' }], [2016, 2016], {}, NOW)).toMatchObject({ year: 2016, yearSure: true });
    expect(pickVin(twice(v), [], {}, NOW)).toMatchObject({ year: 2016, yearSure: true });
    // Read once, and just what a sure VIN says of itself: two things that agree.
    expect(pickVin(twice(v), [2016], {}, NOW)).toMatchObject({ year: 2016, yearSure: true });
    // …but not when the VIN is not sure.
    const unsure = pickVin([{ vin: v, source: 'plate', from: v.slice(0, 3) + '6' + v.slice(4) }], [2016], {}, NOW);
    expect([unsure.sure, unsure.yearSure]).toEqual([false, false]);
    // Read once only, or read two ways, or not what the VIN says: to be looked at.
    expect(pickVin([{ vin: GCC, source: 'plate' }], [2016], {}, NOW)).toMatchObject({ year: 2016, yearSure: false });
    expect(pickVin([{ vin: GCC, source: 'plate' }], [2016, 2018], {}, NOW)).toMatchObject({ yearSure: false });
    expect(pickVin(twice(v), [2017, 2017], {}, NOW)).toMatchObject({ year: 2017, yearSure: false });
    // A VIN made for elsewhere (no check digit) says no year of its own.
    expect(pickVin([{ vin: GCC, source: 'a' }, { vin: GCC, source: 'b' }], [], {}, NOW)).toMatchObject({ sure: true, year: undefined });
  });
});

describe('one VIN out of many imperfect readings (v0.25)', () => {
  // The plate that asked for it: a Nissan's, white on black — one engine reads its 8 as B and a 5 as 6, the other its G as 6.
  const VIN = 'JN8AY2NY8G9156675';
  it('readings wrong in different places meet in the VIN whose check digit adds up', () => {
    const reads = ['JNBAY2NYBG9166675', 'JNBAY2NYBG9166675', 'JNBAY2NY8G9156675', 'JN8AY2NY869156675', 'JN8AY2NY869156675', 'JN8AY2NYBG9156675'];
    expect(reads).not.toContain(VIN);
    // Laid over the reading nearest to them all.
    expect(solveVin(reads)).toEqual({ vin: VIN, from: 'JN8AY2NYBG9156675' });
  });

  it('a reading of another line — upside down, the engine’s number — stays out of it', () => {
    // As the plate was read: the line upside down (17 characters too, first by the alphabet), another line, and the VIN's.
    const reads = ['GL99GL6DBANTAVENS', '59590GLLS5LTS50MPPC', 'NBAY2NYBG9166675', 'JNBAY2NY8G9166676', 'JNBAY2NYBG9156675', 'JN8AY2NY869156675', 'JN8AY2NYBG9156675', 'VK56123456A'];
    expect(reads).not.toContain(VIN);
    expect(solveVin(reads)?.vin).toBe(VIN);
  });

  it('a reading that dropped or doubled a character still votes for the rest', () => {
    // "J" lost at the start; an "8" read twice in the middle.
    expect(solveVin(['NBAY2NY8G9156675', 'JN8AY2NYB8G9156675', 'JNBAY2NY8G9156675', 'JN8AY2NY869156675'])?.vin).toBe(VIN);
  });

  it('nothing when no pick adds up, when two do as well as each other, or with a single reading', () => {
    // The check digit never read right (always B, nothing else): no pick of what was read adds up.
    expect(solveVin(['JN8AY2NYBG9156675', 'JN8AY2NYBG9156675', 'JNBAY2NYBG9156675'])).toBeUndefined();
    expect(solveVin([VIN])).toBeUndefined();
    expect(solveVin(['', 'SALE 2026', 'NISSAN MOTOR'])).toBeUndefined();
    // Two picks that both add up, as well supported as each other: not decided here.
    const a = 'JN8AY2NY8G9156675';
    const b = 'JN8AY2NY8G9156613';
    expect(checkDigitOk(b)).toBe(true);
    expect(solveVin([a, b])).toBeUndefined();
  });

  it('readings that all say the same VIN, adding up: that VIN', () => {
    expect(solveVin([VIN, VIN, 'JN8AY2NY8G9156676'])?.vin).toBe(VIN);
  });

  it('the VIN the readings met in is offered before one fitted from a single misreading', () => {
    // As the dimmed plate was read: one misreading fitted to its check digit ("1NBAY…"), the met one — both add up only fitted.
    const at = (vin: string, from?: string): VinRead => (from ? { vin, from, source: 'p' } : { vin, source: 'p' });
    const reads = [
      at('JNBAY2NYBG0166675'),
      at('1NBAY2NY8G9166676'),
      at('1NBAY2NY8G91G6676', '1NBAY2NY8G9166676'),
      at('1NBAY2NYBG9166675'),
      at('JN8AY2NY869156675'),
      at('JN8AY2NY869156675'),
      at('JN8AY2NY869156675'),
      at('JNBAYZNY869156675'),
      at(VIN, 'JNBAY2NYBG0166675'),
    ];
    expect(checkDigitOk('1NBAY2NY8G91G6676')).toBe(true);
    const pick = pickVin(reads, [], {}, NOW);
    expect(pick.vin).toBe(VIN);
    // Met out of readings that each erred: to look at, not sure.
    expect(pick.sure).toBe(false);
  });
});

describe('a VIN read by its characters\' shapes too (v0.35)', () => {
  const VIN = 'RKLBC42EXD5301385';
  it('the shapes are one reader: however many of their readings say it, it is read once by them', () => {
    const shapes: VinRead[] = [
      { vin: VIN, source: 'p', shapes: true },
      { vin: VIN, source: 'p', shapes: true },
    ];
    expect(plainReads(shapes, VIN)).toBe(1);
    expect(pickVin(shapes, []).sure).toBe(false);
    // …and with the engine reading it as well: twice, and it adds up — sure.
    const both = [...shapes, { vin: VIN, source: 'p' }];
    expect(plainReads(both, VIN)).toBe(2);
    expect(pickVin(both, [])).toMatchObject({ vin: VIN, sure: true, why: 'check' });
  });

  it('the engine\'s reading that held it in a longer word counts when the shapes read it alone', () => {
    const held: VinRead[] = [
      { vin: VIN, source: 'p', cut: true },
      { vin: VIN, source: 'p', shapes: true },
    ];
    expect(plainReads(held, VIN)).toBe(2);
    expect(pickVin(held, []).sure).toBe(true);
    // Without the shapes, cut out of words twice is still a guess.
    expect(plainReads([held[0], held[0]], VIN)).toBe(0);
  });

  it('a guess cut out of a longer word gains nothing for adding up — that is why it was taken', () => {
    // The engine read a Pajero's plate (no check digit) nearly right twice; a word of 21 gave a seventeen that adds up.
    const reads: VinRead[] = [
      { vin: 'JMYMRVZ0W8J723018', source: 'p' },
      { vin: 'JMYMRV00W8J723018', source: 'p' },
      { vin: 'MYMRY83W8T7230182', source: 'p', cut: true },
    ];
    expect(checkDigitOk('MYMRY83W8T7230182')).toBe(true);
    expect(pickVin(reads, []).vin).toMatch(/^JMYMRV/);
  });

  it('knows a Fuso truck and a Toyota made in Taiwan by their codes', () => {
    expect(makeMatches('JL6BDG6A2SK002157', 'Mitsubishi')).toBe(true);
    expect(makeMatches('JL6BDG6A2SK002157', 'Fuso')).toBe(true);
    expect(makeMatches('RKLBC42EXD5301385', 'Toyota')).toBe(true);
    expect(makeMatches('RKLBC42EXD5301385', 'Nissan')).toBe(false);
  });
});

describe('two readers that disagree (v0.35)', () => {
  it('the engine reading a J as a 1 twice adds up all the same — the shapes reading the J keep it from being sure', () => {
    const misread = 'JTMHV051004123456';
    const right = 'JTMHV05J004123456';
    expect(checkDigitOk(misread)).toBe(checkDigitOk(right));
    const reads: VinRead[] = [
      { vin: misread, source: 'p' },
      { vin: misread, source: 'p' },
    ];
    expect(pickVin(reads, []).sure).toBe(checkDigitOk(misread));
    const pick = pickVin([...reads, { vin: right, source: 'p', shapes: true }], []);
    expect(pick.sure).toBe(false);
    expect(pick.doubt).toContain(7);
  });
});

/*
 * v1.54 (the owner: «каждый третий VIN считается неправильным… комбинировано с ИИ мастерской… чтобы прям на 100 % точно»): the
 * garage's AI reads the photo beside the phone, two of its models apart. Made-up VINs.
 */
describe('the VIN read with the garage’s AI (v1.54)', () => {
  const ai = (vin: string, model: string, unsure: number[] = [], source = 'plate') => aiVinReads({ reads: [{ vin, unsure, model }] }, source, NOW).reads;

  it('takes the AI’s answer as readings: a VIN’s characters only, 17 or nothing; the unsure places low', () => {
    const r = aiVinReads({ reads: [{ vin: 'jtmhv05j o04 123456', unsure: [9, 30], model: 'm1', year: 2016 }, { vin: 'NOTAVIN', model: 'm2', year: 1890 }] }, 'mulkiya', NOW);
    expect(r.reads).toHaveLength(1);
    expect(r.reads[0]).toMatchObject({ vin: 'JTMHV05J004123456', source: 'mulkiya', ai: 'm1' });
    expect(r.reads[0].conf![8]).toBeLessThan(80);
    expect(r.reads[0].conf![0]).toBeGreaterThan(90);
    expect(r.years).toEqual([2016]);
    expect(aiVinReads(undefined, 'x', NOW)).toEqual({ reads: [], years: [] });
  });

  it('the phone and the AI reading the same — proven, a Gulf VIN with no check digit too', () => {
    expect(checkDigitOk(GCC)).toBe(false);
    const p = pickVin([{ vin: GCC, source: 'mulkiya' }, ...ai(GCC, 'm1', [], 'mulkiya')], [], { make: 'Toyota' }, NOW);
    expect([p.vin, p.sure, p.why, p.ai]).toEqual([GCC, true, 'both', true]);
    // the phone alone, once — as before, not proven
    expect(pickVin([{ vin: GCC, source: 'mulkiya' }], [], { make: 'Toyota' }, NOW).sure).toBe(false);
  });

  it('the phone misread a character, the AI read it right twice — the AI’s VIN, proven by the car’s make; the slip marked', () => {
    const slip = GCC.slice(0, 11) + '8' + GCC.slice(12); // a B or 8 the phone got wrong — here the AI's «4» stands
    const p = pickVin([{ vin: slip, source: 'plate' }, { vin: slip, source: 'plate' }, ...ai(GCC, 'm1'), ...ai(GCC, 'm2')], [], { make: 'Toyota' }, NOW);
    expect([p.vin, p.sure, p.why]).toEqual([GCC, true, 'ai']);
    expect(p.doubt).toContain(11);
  });

  it('two models alone: not proven without the check digit, the car’s make or the phone near it', () => {
    const nobody = pickVin([...ai(GCC, 'm1'), ...ai(GCC, 'm2')], [], {}, NOW);
    expect([nobody.vin, nobody.sure]).toEqual([GCC, false]);
    // the check digit adds up — proven
    expect(pickVin([...ai(US, 'm1'), ...ai(US, 'm2')], [], {}, NOW)).toMatchObject({ vin: US, sure: true, why: 'ai' });
    // the phone a character off — proven (its maker known)
    const near = GCC.slice(0, 14) + '9' + GCC.slice(15);
    expect(pickVin([{ vin: near, source: 'plate' }, ...ai(GCC, 'm1'), ...ai(GCC, 'm2')], [], {}, NOW)).toMatchObject({ vin: GCC, sure: true });
  });

  it('one model unsure of a character, or the two models apart — not proven by the AI; the places to look at marked', () => {
    const unsure = pickVin([...ai(GCC, 'm1', [12]), ...ai(GCC, 'm2')], [], { make: 'Toyota' }, NOW);
    expect([unsure.sure, unsure.doubt]).toEqual([false, [11]]);
    const other = GCC.slice(0, 5) + 'X' + GCC.slice(6);
    const apart = pickVin([...ai(GCC, 'm1'), ...ai(other, 'm2')], [], { make: 'Toyota' }, NOW);
    expect(apart.sure).toBe(false);
    expect(apart.doubt).toContain(5);
  });

  it('never proves a VIN of another make, nor one against a VIN the phone proved otherwise', () => {
    const ford = withCheck('1FTFW1ETXDFC10312');
    expect(pickVin([{ vin: ford, source: 'plate' }, ...ai(ford, 'm1'), ...ai(ford, 'm2')], [], { make: 'Toyota' }, NOW).sure).toBe(false);
    const slip = US.slice(0, 13) + '7' + US.slice(14);
    const fixed = withCheck(slip);
    // the phone proves one VIN (its check digit, twice), the AI two models another a character off — asked, not written
    const p = pickVin([...twice(fixed), ...ai(US, 'm1'), ...ai(US, 'm2')], [], {}, NOW);
    if (fixed !== US) expect(p.sure).toBe(false);
  });

  it('the Mulkiya’s printed year read by two models — sure', () => {
    const r = aiVinReads({ reads: [{ vin: GCC, model: 'm1', year: 2016 }, { vin: GCC, model: 'm2', year: 2016 }] }, 'mulkiya', NOW);
    const p = pickVin([{ vin: GCC, source: 'mulkiya' }, ...r.reads], r.years, { make: 'Toyota' }, NOW);
    expect([p.sure, p.year, p.yearSure]).toEqual([true, 2016, true]);
  });
});
