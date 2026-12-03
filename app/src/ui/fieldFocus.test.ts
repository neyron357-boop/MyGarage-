import { describe, expect, it } from 'vitest';
import { takenFromField } from './fieldFocus';

/*
 * v1.40.2 (the owner's iPhone recording of 03/12): a sheet's focus trap took the focus from the field the sheet had just
 * focused (the amount of «+ Цена» → the ×), and the keyboard never came. The guard gives it back — only when no finger or
 * key moved the focus, and only inside one sheet.
 */
type Fake = { matches: (s: string) => boolean; closest: (s: string) => unknown; isConnected: boolean };
const sheetA = { id: 'a' };
const sheetB = { id: 'b' };
const el = (typing: boolean, sheet: unknown, isConnected = true): Fake => ({ matches: () => typing, closest: () => sheet, isConnected });
const as = (x: Fake | null) => x as unknown as Element | null;

describe('takenFromField', () => {
  it('a field of a sheet losing the focus to a control of the same sheet, by code — taken', () => {
    expect(takenFromField(as(el(true, sheetA)), as(el(false, sheetA)), 5_000)).toBe(true);
  });
  it('a finger or a key just now — their own move', () => {
    expect(takenFromField(as(el(true, sheetA)), as(el(false, sheetA)), 30)).toBe(false);
  });
  it('field to field — not taken', () => {
    expect(takenFromField(as(el(true, sheetA)), as(el(true, sheetA)), 5_000)).toBe(false);
  });
  it('another sheet (a question over it), a screen, or no sheet at all — not taken', () => {
    expect(takenFromField(as(el(true, sheetA)), as(el(false, sheetB)), 5_000)).toBe(false);
    expect(takenFromField(as(el(true, sheetA)), as(el(false, null)), 5_000)).toBe(false);
    expect(takenFromField(as(el(true, null)), as(el(false, null)), 5_000)).toBe(false);
  });
  it('a control losing it, a field gone from the page, nothing before — not taken', () => {
    expect(takenFromField(as(el(false, sheetA)), as(el(false, sheetA)), 5_000)).toBe(false);
    expect(takenFromField(as(el(true, sheetA, false)), as(el(false, sheetA)), 5_000)).toBe(false);
    expect(takenFromField(null, as(el(false, sheetA)), 5_000)).toBe(false);
  });
});
