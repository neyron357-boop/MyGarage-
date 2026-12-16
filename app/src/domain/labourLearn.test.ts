import { describe, expect, it } from 'vitest';
import { learnRates, likeJobs, type LearnJob } from './labourLearn';

/* v1.85: the price list follows the garage's newest jobs — only when the last two of a work say the same. Every job is made up. */

const job = (no: string, at: string, net: number, over: Partial<LearnJob> = {}): LearnJob => ({ orderId: `o${no}`, no, at, cls: 'suv', lines: [{ title: 'FRONT BRAKE PADS', qty: 1 }], net, car: 'Toyota Hilux', final: true, ...over });

describe('the list learns from the newest jobs', () => {
  it('one other price is a one-off; two running — the price', () => {
    expect(learnRates([job('601', '2026-12-20', 15_000)])).toEqual({});
    expect(learnRates([job('601', '2026-12-20', 15_000), job('604', '2026-12-22', 15_000)])).toEqual({ 'padsFront|suv': { fils: 15_000, jobs: ['601', '604'] } });
    // A friend's price among the usual ones — nothing.
    expect(learnRates([job('601', '2026-12-20', 10_000), job('604', '2026-12-22', 20_000)])).toEqual({});
    // Back to the list's twice — the list's.
    expect(learnRates([job('601', '2026-12-20', 15_000), job('604', '2026-12-22', 15_000), job('610', '2026-12-25', 20_000), job('611', '2026-12-26', 20_000)])).toEqual({});
  });

  it('only finished jobs since the list was made, only a work that is the job, only its kind of car; the owner’s price stays', () => {
    const two = (over: Partial<LearnJob>) => [job('601', '2026-12-20', 15_000, over), job('604', '2026-12-22', 15_000, over)];
    expect(learnRates(two({ final: false }))).toEqual({});
    expect(learnRates([job('501', '2026-12-01', 15_000), job('502', '2026-12-02', 15_000)])).toEqual({});
    expect(learnRates(two({ lines: [{ title: 'SUNROOF MOTOR', qty: 1 }] }))).toEqual({});
    expect(learnRates(two({ lines: [{ title: 'FRONT BRAKE PADS', qty: 1 }, { title: 'ENGINE MOUNT', qty: 2 }] }))).toEqual({});
    expect(Object.keys(learnRates(two({ cls: 'premium' })))).toEqual(['padsFront|premium']);
    expect(learnRates(two({}), { padsFront: [15_000, 20_000, 25_000, 25_000] })).toEqual({});
  });

  it('never moved further than twice or half', () => {
    expect(learnRates([job('601', '2026-12-20', 90_000), job('604', '2026-12-22', 90_000)])['padsFront|suv'].fils).toBe(40_000);
  });
});

describe('what was charged for this work before', () => {
  it('the same works first, then the work with others; the same kind of car; not this job', () => {
    const past = [
      job('500', '2026-11-01', 20_000),
      job('510', '2026-12-01', 22_000, { lines: [{ title: 'FRONT BRAKE PADS', qty: 1 }, { title: 'LINK ROD', qty: 1 }] }),
      job('520', '2026-12-05', 20_000, { lines: [{ title: 'FRONT BRAKE PADS ORIGINAL', qty: 1 }, { title: 'BRAKE FLUID', qty: 1 }] }),
      job('530', '2026-12-06', 25_000, { cls: 'premium' }),
      job('540', '2026-12-07', 45_000, { lines: [{ title: 'STEERING RACK', qty: 1 }] }),
      job('600', '2026-12-20', 1),
    ];
    const like = likeJobs({ orderId: 'o600', cls: 'suv', lines: [{ title: 'FRONT BRAKE PADS', qty: 1 }] }, past);
    expect(like.map((j) => [j.no, j.same])).toEqual([
      ['520', true],
      ['500', true],
      ['510', false],
    ]);
    expect(likeJobs({ orderId: 'x', cls: 'suv', lines: [{ title: 'BATTERY', qty: 1 }] }, past)).toEqual([]);
  });
});
