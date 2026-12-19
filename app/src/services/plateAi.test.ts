import { afterEach, describe, expect, it } from 'vitest';
import { setAiTransport } from './ai';
import { checkPlateByAi, readPhonePlate } from './plateAi';
import type { PlateFound } from './plateReader';

// Invented plates (v1.99), none of them a customer's.
const photo = (fill = 7) => new Blob([new Uint8Array(3000).fill(fill)], { type: 'image/jpeg' });
const held: PlateFound = { emirate: 'DXB', code: 'D', number: '35729', sure: true, codeSure: true, box: { x: 0.4, y: 0.6, w: 0.2, h: 0.05 } };
const read = (code: string, number: string, more: Record<string, unknown> = {}) => ({ emirate: 'DXB', code, number, unsure: [], confidence: 0.95, model: 'a', ...more });

afterEach(() => setAiTransport(undefined));

describe('the plate: the phone alone, the AI by its button (v1.99.1)', () => {
  it('the phone’s reading as sure as it says — no question to the AI', async () => {
    let calls = 0;
    setAiTransport(async () => {
      calls++;
      return {};
    });
    expect(await readPhonePlate(photo(), held)).toEqual({ ...held, by: 'phone' });
    // a code not read is never sure
    expect(await readPhonePlate(photo(), { ...held, code: '' })).toMatchObject({ sure: true, codeSure: false });
    expect(calls).toBe(0);
  });

  it('«Проверить ИИ»: one model asked; the same as the phone — sure; another, sure of itself — its plate, sure; the ring only where the phone found it', async () => {
    const asked: [string, { image: { type: string; data: string }; one?: boolean }][] = [];
    setAiTransport(async (path, body) => {
      asked.push([path, body as { image: { type: string; data: string }; one?: boolean }]);
      return { reads: [read('D', '35729')] };
    });
    expect(await checkPlateByAi(photo(), held)).toEqual({ found: { emirate: 'DXB', code: 'D', number: '35729', sure: true, codeSure: true, by: 'both', box: held.box } });
    expect(asked.map(([p, b]) => [p, b.one, b.image.type])).toEqual([['plate', true, 'image/jpeg']]);
    expect(asked[0][1].image.data.length).toBeGreaterThan(1000);
    setAiTransport(async () => ({ reads: [read('J', '35720')] }));
    expect(await checkPlateByAi(photo(8), held)).toEqual({ found: { emirate: 'DXB', code: 'J', number: '35720', sure: true, codeSure: true, by: 'ai' } });
    // a model in doubt of a character — to be checked
    setAiTransport(async () => ({ reads: [read('J', '35720', { unsure: [3] })] }));
    expect(await checkPlateByAi(photo(9), held)).toMatchObject({ found: { number: '35720', sure: false, codeSure: false } });
  });

  it('the AI away — undefined (the form keeps what it has), asked again next time; an answer not the plate question’s — the same', async () => {
    let calls = 0;
    setAiTransport(async () => {
      calls++;
      throw new Error('no network');
    });
    const p = photo(10);
    expect(await checkPlateByAi(p, held)).toBeUndefined();
    await checkPlateByAi(p, held);
    expect(calls).toBe(2);
    setAiTransport(async () => ({ ok: true }));
    expect(await checkPlateByAi(photo(11), held)).toBeUndefined();
  });

  it('the AI saw no plate — what the phone read stays, to be checked; nothing read by either — nothing; one photo asked once', async () => {
    let calls = 0;
    setAiTransport(async () => {
      calls++;
      return { reads: [{ emirate: '', code: '', number: '', unsure: [], confidence: 0 }] };
    });
    const p = photo(12);
    expect(await checkPlateByAi(p, held)).toEqual({ found: { emirate: 'DXB', code: 'D', number: '35729', sure: false, codeSure: false, by: 'phone', box: held.box } });
    expect(await checkPlateByAi(p, undefined)).toEqual({ found: undefined });
    expect(calls).toBe(1);
  });
});
