import { describe, expect, it } from 'vitest';
import { frameClip, stopOf, zoomCrop, zoomRange, zoomStops, zoomWords } from './cameraZoom';

describe('v1.132 (№155): the camera’s zoom', () => {
  it('an iPhone: its main lens from 1×, the lenses joined in one from 0.5× — 1 is the main lens whatever it stands at', () => {
    expect(zoomRange({ zoom: { min: 1, max: 123 } })).toEqual({ one: 1, min: 1, max: 10 });
    expect(zoomRange({ zoom: { min: 0.5, max: 60 } })).toEqual({ one: 1, min: 0.5, max: 10 });
  });
  it('another scale — from its least; no zoom of its own — none', () => {
    expect(zoomRange({ zoom: { min: 100, max: 400 } })).toEqual({ one: 100, min: 1, max: 4 });
    expect(zoomRange({})).toBeUndefined();
    expect(zoomRange(undefined)).toBeUndefined();
    expect(zoomRange({ zoom: { min: 1, max: 1 } })).toBeUndefined();
  });
  it('the buttons: the wide one where the phone has it, up to 3×', () => {
    expect(zoomStops({ min: 0.5, max: 10 })).toEqual([0.5, 1, 2, 3]);
    expect(zoomStops({ min: 1, max: 10 }, true)).toEqual([0.5, 1, 2, 3]);
    expect(zoomStops({ min: 1, max: 2.5 })).toEqual([1, 2]);
    expect(zoomStops({ min: 1, max: 1 })).toEqual([1]);
    expect([0.5, 0.9, 1, 1.9, 2.98, 7].map((z) => stopOf(z, [0.5, 1, 2, 3]))).toEqual([0.5, 0.5, 1, 1, 3, 3]);
    expect([zoomWords(0.5, 'ru'), zoomWords(0.5, 'en'), zoomWords(2, 'ru')]).toEqual(['0,5', '0.5', '2']);
  });
  it('the picture’s middle, that many times closer', () => {
    expect(zoomCrop(1920, 1440, 2)).toEqual({ x: 480, y: 360, w: 960, h: 720 });
    // the finder shows the very same: 390×520 of the frame in a box of 390×650, twice closer — 195×260 of it
    expect(frameClip(390, 650, 1440, 1920, 2)).toBe('inset(195px 97.5px)');
    expect(zoomCrop(1920, 1440, 1)).toEqual({ x: 0, y: 0, w: 1920, h: 1440 });
  });
});
