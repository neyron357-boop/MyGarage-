import { describe, expect, it } from 'vitest';
import { keyboardRose, waitsForHold } from './keyboard';

/*
 * v1.40.5 (the owner's second iPhone recording of 03/12): WebKit tells the keyboard about a focused field at the end of the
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

/*
 * v1.61.1 (the owner's shift of 09/12, iOS 18.7): one frame was not enough — the keyboard came only when the field took over
 * ~150 ms after the holder, never at 26–103 ms. The field now waits for the keyboard seen coming (the visible area shrinks).
 */
describe('keyboardRose', () => {
  it('the visible area shrank by a keyboard (iPhone: 797 → 427, 401 with the bar)', () => {
    expect(keyboardRose(797, 427, 797)).toBe(true);
    expect(keyboardRose(797, 401, 797)).toBe(true);
  });
  it('a keyboard short of the window already (field to field, the hold sees it up)', () => {
    expect(keyboardRose(undefined, 428, 797)).toBe(true);
  });
  it('no keyboard: the same height, a bar, a rounding', () => {
    expect(keyboardRose(797, 797, 797)).toBe(false);
    expect(keyboardRose(797, 770, 797)).toBe(false);
    expect(keyboardRose(undefined, 797, 797)).toBe(false);
  });
  it('the window shrunk with the keyboard (797 → 401 both): only the base tells', () => {
    expect(keyboardRose(undefined, 401, 401)).toBe(false);
    expect(keyboardRose(797, 401, 401)).toBe(true);
  });
});
