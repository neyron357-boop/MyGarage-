import { describe, expect, it } from 'vitest';
import { MAIN_TAB } from './deskTabs';
import { clampTwinAt, closeTwin, forgetTwins, halfKey, handTwin, keepTwinPath, openBeside, openTwin, setHalfGo, setTwinAt, twinNow, useTwinAt } from './deskTwin';

/*
 * v1.43, the owner: «так же как и вкладки, при нажатии правой кнопки мыши можно было открыть второй экран, разделив экран для
 * мультиработы»; note #39: «между ними должна быть линия, которую можно было бы двигать, меняя ширину».
 */
describe('the PC’s window in two', () => {
  it('every tab has its own second screen; a tab gone — its second screen is forgotten', () => {
    openTwin(MAIN_TAB, '/customers');
    openTwin('t1', '/money');
    // Open already: nothing changes.
    openTwin('t1', '/parts');
    expect(twinNow(MAIN_TAB)).toBe('/customers');
    expect(twinNow('t1')).toBe('/money');
    keepTwinPath('t1', '/money?tab=cash');
    expect(twinNow('t1')).toBe('/money?tab=cash');
    forgetTwins([MAIN_TAB]);
    expect(twinNow('t1')).toBeNull();
    expect(twinNow(MAIN_TAB)).toBe('/customers');
    closeTwin(MAIN_TAB);
    expect(twinNow(MAIN_TAB)).toBeNull();
  });

  it('the window’s own tab closed: it takes the next tab’s second screen', () => {
    openTwin(MAIN_TAB, '/');
    openTwin('t2', '/whatsapp');
    keepTwinPath('t2', '/whatsapp/chat/1');
    handTwin('t2', MAIN_TAB);
    expect(twinNow(MAIN_TAB)).toBe('/whatsapp/chat/1');
    expect(twinNow('t2')).toBeNull();
    // The next tab had none: the window's own closes.
    handTwin('t3', MAIN_TAB);
    expect(twinNow(MAIN_TAB)).toBeNull();
  });

  it('«Открыть рядом»: from the tab’s screen — on the right (opened, or the right one goes there); from the right — on the left', () => {
    const went: string[] = [];
    openBeside('/orders/1', { tab: 't4', side: false });
    expect(twinNow('t4')).toBe('/orders/1');
    const right = setHalfGo(halfKey('t4', true), (to) => went.push(`right ${to}`));
    const left = setHalfGo(halfKey('t4', false), (to) => went.push(`left ${to}`));
    openBeside('/orders/2', { tab: 't4', side: false });
    openBeside('/customers/7', { tab: 't4', side: true });
    expect(went).toEqual(['right /orders/2', 'left /customers/7']);
    right();
    left();
    closeTwin('t4');
  });

  it('the line: each half at least 360 px; a narrow window — the middle', () => {
    expect(clampTwinAt(0.1, 1600)).toBeCloseTo(360 / 1600);
    expect(clampTwinAt(0.95, 1600)).toBeCloseTo(1 - 360 / 1600);
    expect(clampTwinAt(0.62, 1600)).toBe(0.62);
    expect(clampTwinAt(0.3, 700)).toBe(0.5);
    expect(clampTwinAt(Number.NaN, 1600)).toBe(0.5);
    expect(typeof useTwinAt).toBe('function');
    setTwinAt(0.5);
  });
});
