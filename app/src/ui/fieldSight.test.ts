import { describe, expect, it } from 'vitest';
import { sightBy } from './fieldSight';

describe('the field typed into is seen', () => {
  // «Новая запись» on the owner's iPhone: the title's end at 70, «Записать расход» from 280.
  const free = { top: 70, bottom: 280 };

  it('the note under «Записать расход» comes up over it', () => {
    expect(sightBy({ top: 300, bottom: 370 }, free)).toBe(90);
    expect(sightBy({ top: 250, bottom: 320 }, free)).toBe(40);
  });

  it('a field gone under the title comes down', () => {
    expect(sightBy({ top: 20, bottom: 90 }, free)).toBe(-50);
  });

  it('in sight already — nothing moves, to the very edges', () => {
    expect(sightBy({ top: 100, bottom: 170 }, free)).toBe(0);
    expect(sightBy({ top: 70, bottom: 280 }, free)).toBe(0);
  });

  it('a long text taller than the place — its end', () => {
    expect(sightBy({ top: 60, bottom: 400 }, free)).toBe(120);
    expect(sightBy({ top: -200, bottom: 280 }, free)).toBe(0);
  });
});
