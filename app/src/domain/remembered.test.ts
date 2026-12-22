import { describe, expect, it, vi } from 'vitest';
import { carsOfLine, partWithoutCar, setGarageModels } from './papers';
import { remembered } from './remembered';

describe('domain/remembered — an answer about the same words is worked out once (v1.108)', () => {
  it('asked again, it is not worked out again; an empty answer is kept too', () => {
    const read = vi.fn((w: string) => (w === 'none' ? '' : w.toUpperCase()));
    const ask = remembered(read);
    expect([ask('a'), ask('a'), ask('none'), ask('none')]).toEqual(['A', 'A', '', '']);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('keeps no more than it is told to, the last asked first', () => {
    const read = vi.fn((w: string) => w.length);
    const ask = remembered(read, 10);
    for (let i = 0; i < 25; i++) ask(`w${i}`);
    read.mockClear();
    ask('w24');
    expect(read).not.toHaveBeenCalled();
    ask('w0');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('what it gave cannot be changed by who asked', () => {
    const ask = remembered(() => ({ words: [1, 2] }));
    expect(() => ask('x').words.push(3)).toThrow();
    expect(ask('x')).toEqual({ words: [1, 2] });
  });

  it('a part’s name is read anew once the garage’s own models change', () => {
    setGarageModels([]);
    expect(carsOfLine('XA7 FRONT BUMPER').model).toBeUndefined();
    expect(partWithoutCar('XA7 FRONT BUMPER')).toBe('XA7 FRONT BUMPER');
    setGarageModels([{ make: 'Toyota', model: 'XA7' }]);
    expect(carsOfLine('XA7 FRONT BUMPER')).toMatchObject({ make: 'Toyota', model: 'XA7' });
    expect(partWithoutCar('XA7 FRONT BUMPER')).toBe('FRONT BUMPER');
    setGarageModels([]);
    expect(partWithoutCar('XA7 FRONT BUMPER')).toBe('XA7 FRONT BUMPER');
  });
});
