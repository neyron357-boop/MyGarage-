import { describe, expect, it } from 'vitest';
import { LANGS, setWords, t, WORDS, type Key } from './strings';

const keys = Object.keys(WORDS.en) as Key[];
const holes = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('the words of the mechanic’s page', () => {
  it.each(LANGS)('%s: every word, no other, none empty, the same places for numbers', (l) => {
    const words = WORDS[l];
    expect(Object.keys(words).sort()).toEqual([...keys].sort());
    for (const k of keys) {
      expect(words[k].trim(), k).not.toBe('');
      expect(holes(words[k]), k).toEqual(holes(WORDS.en[k]));
    }
  });
  it('each language is written in its own letters', () => {
    const own = { ru: /[а-яё]/i, hi: /[\u0900-\u097f]/, ur: /[\u0600-\u06ff]/, ar: /[\u0600-\u06ff]/ };
    for (const [l, re] of Object.entries(own)) {
      const strange = keys.filter((k) => WORDS.en[k].replace(/\{\w+\}|PIN|VIN/g, '').match(/[a-z]{3}/i) && !re.test(WORDS[l as keyof typeof own][k]));
      expect(strange, l).toEqual([]);
    }
  });
  it('numbers go into their places', () => {
    setWords('en');
    expect(t('confirmAll', { n: 3 })).toContain('3');
    expect(t('confirmAll', { n: 3 })).not.toContain('{');
  });
});
