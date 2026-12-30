import { expect, it } from 'vitest';
import { cutWords } from './cutWords';
import { limitWords } from './overLimit';

it('v1.140 (№44): a long text ends between words', () => {
  expect(cutWords('  short   text ', 40)).toBe('short text');
  expect(cutWords('genuine only, delivery tomorrow morning', 24)).toBe('genuine only, delivery…');
  expect(cutWords('genuine, tomorrow', 12)).toBe('genuine…');
  expect(cutWords('A'.repeat(30), 10)).toBe(`${'A'.repeat(9)}…`);
  expect(cutWords('😀'.repeat(10), 6)).toBe('😀😀…');
});

it('v1.140 (№42): over the limit — a person’s words only', () => {
  expect(limitWords({ note: '', overLimitComment: 'receipt' })).toBeUndefined();
  expect(limitWords({ note: '', overLimitComment: 'Money Tracker' })).toBeUndefined();
  expect(limitWords({ note: 'tyres', overLimitComment: ' tyres ' })).toBeUndefined();
  expect(limitWords({ note: '', overLimitComment: ' the season ' })).toBe('the season');
  expect(limitWords({ note: '' })).toBeUndefined();
});
