import { describe, expect, it } from 'vitest';
import { CAPTION_MAX, hasDocWays, partsOfWay, withWords } from './docMessage';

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
  it('nothing to pick without a PDF or without words', () => {
    expect(hasDocWays([pdf])).toBe(false);
    expect(hasDocWays([{ text: 'x' }, { media: 'p' }])).toBe(false);
    expect(partsOfWay([pdf], 'text')).toEqual([pdf]);
  });
});
