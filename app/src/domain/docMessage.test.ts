import { describe, expect, it } from 'vitest';
import { CAPTION_MAX, hasDocWays, partsOfWay, soloWords, withWords } from './docMessage';

const pdf = { data: 'JVBERi0=', name: 'Invoice INV-1.pdf', mime: 'application/pdf', doc: true };
const xls = { data: 'UEs=', name: 'Money.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', doc: true };

describe('a document with its words (v1.107)', () => {
  it('the words are the PDF’s caption — one message', () => {
    expect(withWords('Invoice INV-1', [pdf])).toEqual([{ ...pdf, caption: 'Invoice INV-1' }]);
    expect(withWords('Invoice INV-1', [pdf, xls, { media: 'p1' }])).toEqual([{ ...pdf, caption: 'Invoice INV-1' }, xls, { media: 'p1' }]);
  });
  it('too long for a caption — the PDF first, then the words; no PDF — the words first', () => {
    const long = 'x'.repeat(CAPTION_MAX + 1);
    expect(withWords(long, [pdf, { media: 'p1' }])).toEqual([pdf, { text: long }, { media: 'p1' }]);
    expect(withWords('x'.repeat(CAPTION_MAX), [pdf])).toHaveLength(1);
    expect(withWords('hi', [{ media: 'p1' }])).toEqual([{ text: 'hi' }, { media: 'p1' }]);
    expect(withWords('hi', [])).toEqual([{ text: 'hi' }]);
  });
  it('only the file, only the words — whichever way they are put together', () => {
    for (const parts of [withWords('Hello', [pdf]), [{ text: 'Hello' }, pdf], [pdf, { text: 'Hello' }]]) {
      expect(partsOfWay(parts, 'file')).toEqual([{ ...pdf, caption: undefined }]);
      expect(partsOfWay(parts, 'text')).toEqual([{ text: 'Hello' }]);
      expect(partsOfWay(parts)).toBe(parts);
    }
    // the car's photos stay with the words, a file made again when it goes is a PDF too
    expect(partsOfWay([{ media: 'p1', caption: 'Work' }, { name: 'q.pdf', remake: {} } as never], 'text')).toEqual([{ media: 'p1', caption: 'Work' }]);
  });
  it('v1.170 (note №18): the words alone do not speak of the file', () => {
    const full = 'Mr. Test, a reminder: your total balance due is 1,300.00 AED. The statement is attached. Thank you!';
    const solo = { full, plain: 'Mr. Test, a reminder: your total balance due is 1,300.00 AED. Thank you!' };
    expect(soloWords(full, solo)).toBe(solo.plain);
    // put right by hand: theirs stays, only the sentence about the file goes
    expect(soloWords('Mr. Test, please pay 900.00 AED today. The statement is attached. Thank you!', solo)).toBe('Mr. Test, please pay 900.00 AED today. Thank you!');
    // the file is in the main sentence: that one is said otherwise, what was added stays; changed itself — as typed
    const st = { full: 'Test, please find attached the statement. Balance due: 900.00 AED. Thank you!', plain: 'Test, your balance due is 900.00 AED. Thank you!' };
    expect(soloWords(`${st.full}\nCall me.`, st)).toBe(`${st.plain}\nCall me.`);
    expect(soloWords(st.full.replace('900', '800'), st)).toBe(st.full.replace('900', '800'));
    expect(partsOfWay([{ ...pdf, caption: full, solo: { ...solo, said: ' ' } }], 'text')).toEqual([]);
    expect(soloWords(full, { ...solo, said: 'Hi' })).toBe('Hi');
    expect(soloWords(full)).toBe(full);
    const item = { ...pdf, solo };
    expect(partsOfWay(withWords(full, [item]), 'text')).toEqual([{ text: solo.plain }]);
    expect(partsOfWay([item, { text: full }], 'text')).toEqual([{ text: solo.plain }]);
    expect(partsOfWay(withWords(full, [item]))[0]).toMatchObject({ caption: full });
  });
  it('nothing to pick without a PDF or without words', () => {
    expect(hasDocWays([pdf])).toBe(false);
    expect(hasDocWays([{ text: 'x' }, { media: 'p' }])).toBe(false);
    expect(partsOfWay([pdf], 'text')).toEqual([pdf]);
  });
});
