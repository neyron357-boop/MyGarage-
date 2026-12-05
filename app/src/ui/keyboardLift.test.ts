import { describe, expect, it } from 'vitest';
import { KEYBOARD_ROOM, liftBy } from './keyboardLift';

describe('a field low on the screen comes up over the keyboard', () => {
  it('«Новый заказ» after «Фото номера»: the plate field at 501–551 of 797 goes up over the keyboard', () => {
    const by = liftBy(551, 797, 626);
    expect(by).toBe(551 - (797 - KEYBOARD_ROOM));
    expect(551 - by).toBeLessThanOrEqual(797 - KEYBOARD_ROOM);
  });

  it('a field over the keyboard already, or nearly — nothing moves', () => {
    expect(liftBy(300, 797, 600)).toBe(0);
    expect(liftBy(797 - KEYBOARD_ROOM + 8, 797, 600)).toBe(0);
  });

  it('only as far as the list goes', () => {
    expect(liftBy(700, 797, 40)).toBe(40);
    expect(liftBy(700, 797, 0)).toBe(0);
  });
});
