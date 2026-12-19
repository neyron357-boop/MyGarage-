import { afterEach, describe, expect, it } from 'vitest';
import { setAiTransport } from './ai';
import { readCarPlate } from './plateAi';
import type { PlateFound } from './plateReader';

// Invented plates (v1.99), none of them a customer's.
const photo = (fill = 7) => new Blob([new Uint8Array(3000).fill(fill)], { type: 'image/jpeg' });
const held: PlateFound = { emirate: 'DXB', code: 'D', number: '35729', sure: true, codeSure: true, box: { x: 0.4, y: 0.6, w: 0.2, h: 0.05 } };
const read = (code: string, number: string, model: string) => ({ emirate: 'DXB', code, number, unsure: [], confidence: 0.95, model });

afterEach(() => setAiTransport(undefined));

describe('readCarPlate (v1.99)', () => {
  it('the phone’s reading at once; the two models agreeing — their plate, sure; the ring only where the phone found that number', async () => {
    const asked: [string, { image: { type: string; data: string } }][] = [];
    setAiTransport(async (path, body) => {
      asked.push([path, body as { image: { type: string; data: string } }]);
      return { reads: [read('J', '35729', 'a'), read('J', '35729', 'b')] };
    });
    const heard: (PlateFound | undefined)[] = [];
    const r = await readCarPlate(photo(), { held, onPhone: (p) => heard.push(p) });
    expect(heard).toEqual([held]);
    expect(r).toEqual({ emirate: 'DXB', code: 'J', number: '35729', sure: true, codeSure: true, by: 'both', box: held.box });
    expect(asked.map(([p]) => p)).toEqual(['plate']);
    expect(asked[0][1].image.type).toBe('image/jpeg');
    expect(asked[0][1].image.data.length).toBeGreaterThan(1000);
    // another number than the phone's — no ring where the phone looked
    setAiTransport(async () => ({ reads: [read('J', '35720', 'a'), read('J', '35720', 'b')] }));
    expect(await readCarPlate(photo(8), { held })).toEqual({ emirate: 'DXB', code: 'J', number: '35720', sure: true, codeSure: true, by: 'ai' });
  });

  it('the AI away — the phone’s reading, to be checked; asked again next time', async () => {
    let calls = 0;
    setAiTransport(async () => {
      calls++;
      throw new Error('no network');
    });
    const p = photo(9);
    expect(await readCarPlate(p, { held })).toMatchObject({ number: '35729', sure: false, codeSure: false, by: 'phone' });
    await readCarPlate(p, { held });
    expect(calls).toBe(2);
  });

  it('the AI saw no plate — a sure phone reading kept, to be checked; one photo asked once', async () => {
    let calls = 0;
    setAiTransport(async () => {
      calls++;
      return { reads: [{ emirate: '', code: '', number: '', unsure: [], confidence: 0 }] };
    });
    const p = photo(10);
    expect(await readCarPlate(p, { held })).toMatchObject({ number: '35729', sure: false, codeSure: false, by: 'phone' });
    expect(await readCarPlate(p, { held: { ...held, sure: false } })).toBeUndefined();
    expect(calls).toBe(1);
  });

  it('an answer that is not the plate question’s (a server before v1.99) — the phone alone, to be checked', async () => {
    setAiTransport(async () => undefined);
    expect(await readCarPlate(photo(11), { held })).toMatchObject({ number: '35729', sure: false, codeSure: false, by: 'phone' });
    setAiTransport(async () => ({ ok: true }));
    expect(await readCarPlate(photo(12), { held })).toMatchObject({ number: '35729', by: 'phone', box: held.box });
  });
});
