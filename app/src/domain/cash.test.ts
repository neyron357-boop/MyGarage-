import { expect, it } from 'vitest';
import { cashLeft } from './cash';

it('v1.147: what an entry leaves in the cash box — or how much is not there', () => {
  expect(cashLeft(1246857, 6000)).toEqual({ leftFils: 1240857, shortFils: 0 });
  expect(cashLeft(6000, 6000)).toEqual({ leftFils: 0, shortFils: 0 });
  expect(cashLeft(5000, 6000)).toEqual({ leftFils: 0, shortFils: 1000 });
  // (below zero already: all that is missing after it)
  expect(cashLeft(-2000, 6000)).toEqual({ leftFils: 0, shortFils: 8000 });
});
