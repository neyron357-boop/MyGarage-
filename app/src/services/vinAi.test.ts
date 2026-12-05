import { afterEach, describe, expect, it } from 'vitest';
import { setAiTransport } from './ai';
import { aiVinOfPhoto } from './vinAi';

// v1.55: the photo of a VIN asked of the garage's AI (the server played here) — what goes and what comes back.
describe('the VIN off a photo by the garage’s AI (v1.55)', () => {
  afterEach(() => setAiTransport(undefined));
  const photo = () => new Blob([new Uint8Array(2000).fill(7)], { type: 'image/jpeg' });

  it('sends the photo and its kind, takes the two models’ readings and the card’s year', async () => {
    const asked: { path: string; body: { image: { type: string; data: string }; kind: string } }[] = [];
    setAiTransport(async (path, body) => {
      asked.push({ path, body: body as never });
      return { reads: [{ vin: 'jtmhv05j004123456', model: 'm1', year: 2016 }, { vin: 'JTMHV05J004123456', unsure: [12], model: 'm2', year: 2016 }] };
    });
    const r = await aiVinOfPhoto(photo(), 'media-1', 'card');
    expect(asked).toHaveLength(1);
    expect(asked[0].path).toBe('vin-photo');
    expect(asked[0].body.kind).toBe('card');
    expect(asked[0].body.image.type).toBe('image/jpeg');
    expect(asked[0].body.image.data.length).toBeGreaterThan(1000);
    expect(r?.reads.map((x) => [x.vin, x.source, x.ai])).toEqual([
      ['JTMHV05J004123456', 'media-1', 'm1'],
      ['JTMHV05J004123456', 'media-1', 'm2'],
    ]);
    expect(r?.reads[1].conf![11]).toBeLessThan(80);
    expect(r?.years).toEqual([2016, 2016]);
  });

  it('no AI, no answer or not a picture — nothing, quietly', async () => {
    expect(await aiVinOfPhoto(photo(), 'x', 'plate')).toBeUndefined();
    setAiTransport(async () => {
      throw new Error('down');
    });
    expect(await aiVinOfPhoto(photo(), 'x', 'plate')).toBeUndefined();
    setAiTransport(async () => ({ reads: [] }));
    expect(await aiVinOfPhoto(new Blob(['x'], { type: 'application/pdf' }), 'x', 'plate')).toBeUndefined();
  });
});
