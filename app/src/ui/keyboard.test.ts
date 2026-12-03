import { describe, expect, it } from 'vitest';
import { waitsForHold } from './keyboard';

/*
 * v1.40.4 (the owner's second iPhone recording of 03/12): WebKit tells the keyboard about a focused field at the end of the
 * next rendering update. A sheet's field that took the focus from the tap's holder inside that frame lost the tap — no
 * keyboard. While the hold's first frame is not drawn, a field's focus() waits; the holder's own and a button's do not.
 */
type Fake = { matches: (s: string) => boolean };
const field: Fake = { matches: () => true };
const button: Fake = { matches: () => false };
const holder: Fake = { matches: () => true };
const as = (x: Fake) => x as unknown as Element;

describe('waitsForHold', () => {
  it('a field while the hold waits for its first frame — waits', () => {
    expect(waitsForHold(as(field), as(holder), true)).toBe(true);
  });
  it('the holder itself — never', () => {
    expect(waitsForHold(as(holder), as(holder), true)).toBe(false);
  });
  it('a button or a row — never (only what brings the keyboard waits)', () => {
    expect(waitsForHold(as(button), as(holder), true)).toBe(false);
  });
  it('no hold, or its frame drawn — at once', () => {
    expect(waitsForHold(as(field), as(holder), false)).toBe(false);
    expect(waitsForHold(as(field), null, false)).toBe(false);
  });
});
