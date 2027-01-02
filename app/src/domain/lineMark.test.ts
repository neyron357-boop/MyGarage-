import { describe, expect, it } from 'vitest';
import { lineMark } from './lineMark';

describe('one mark on a line (v1.166, note №9)', () => {
  it('nothing to say — no mark', () => {
    expect(lineMark({})).toBeUndefined();
    expect(lineMark({ time: '', doer: undefined, off: false })).toBeUndefined();
  });
  it('what waits for a tap goes before what is only good to know', () => {
    expect(lineMark({ time: '2 h', twin: 'again', off: true })).toBe('twin');
    expect(lineMark({ askAgain: 'GEAR OIL 4LTR', qty: 2, twin: 'again' })).toBe('askAgain');
    expect(lineMark({ coming: 'tomorrow', stock: true })).toBe('stock');
  });
  it('of the rest — the first, one only', () => {
    expect(lineMark({ noVat: true, who: 'A', coming: 'tomorrow' })).toBe('coming');
    expect(lineMark({ shelf: true, off: '−10 %' })).toBe('shelf');
    expect(lineMark({ noVat: true })).toBe('noVat');
  });
  it('the pill says «Ждём» or «Спросить»: it is the mark — only what waits for a tap is said beside it', () => {
    expect(lineMark({ noVat: true, coming: 'tomorrow', part: 'x' }, true)).toBeUndefined();
    expect(lineMark({ noVat: true, qty: 2 }, true)).toBe('qty');
  });
});
