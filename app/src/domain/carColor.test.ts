import { describe, expect, it } from 'vitest';
import { PAINT_KEYS, PAINTS, paintLight, paintOf, photoPaint } from './carColor';

describe('v1.38: the car\'s colour as a paint of the 3D car', () => {
  it('each paint\'s English name (as the AI and the hand write it) reads back as that paint', () => {
    for (const k of PAINT_KEYS) expect(paintOf(PAINTS[k].en)).toBe(k);
    for (const k of PAINT_KEYS) expect(paintOf(k)).toBe(k);
  });

  it('reads the words of the card in English, Russian and Arabic — the longer name first', () => {
    expect(paintOf('White')).toBe('white');
    expect(paintOf('Pearl white')).toBe('pearl');
    expect(paintOf('silver metallic')).toBe('silver');
    expect(paintOf('Dark Blue')).toBe('navy');
    expect(paintOf('Gun metal')).toBe('darkgrey');
    expect(paintOf('Белый')).toBe('white');
    expect(paintOf('серебристая')).toBe('silver');
    expect(paintOf('Серый')).toBe('grey');
    expect(paintOf('тёмно-синий')).toBe('navy');
    expect(paintOf('Синяя')).toBe('blue');
    expect(paintOf('чёрный')).toBe('black');
    expect(paintOf('бордовый')).toBe('maroon');
    expect(paintOf('أبيض')).toBe('white');
    expect(paintOf('فضي')).toBe('silver');
    expect(paintOf('أسود')).toBe('black');
  });

  it('nothing for words the palette does not know, or none', () => {
    expect(paintOf(undefined)).toBeUndefined();
    expect(paintOf('  ')).toBeUndefined();
    expect(paintOf('Matte wrap')).toBeUndefined();
    // «Серебристый» is silver, not grey; «синтетика» is no colour.
    expect(paintOf('серебристый')).toBe('silver');
    expect(paintOf('синтетика')).toBeUndefined();
  });

  it('the AI\'s colour only of a car', () => {
    expect(photoPaint({ isCar: true, color: 'red' })).toBe('red');
    expect(photoPaint({ isCar: false, color: 'red' })).toBeUndefined();
    expect(photoPaint({ isCar: true, color: '' })).toBeUndefined();
    expect(photoPaint(undefined)).toBeUndefined();
  });

  it('light paints are light, dark ones dark (the seams drawn to show on both)', () => {
    expect(paintLight('white')).toBeGreaterThan(0.85);
    expect(paintLight('black')).toBeLessThan(0.1);
    expect(paintLight(undefined)).toBeGreaterThan(0.8);
  });
});
