import { describe, expect, it } from 'vitest';
import { placeOfShop, shopRoute } from './shopRoute';

const at = (name: string, lat: number, lng: number) => ({ name, locationUrl: `https://www.google.com/maps/place/${name}/@${lat},${lng},17z` });
const stops = (url: string) => {
  const q = new URL(url).searchParams;
  return [...(q.get('waypoints')?.split('|') ?? []), q.get('destination')];
};

describe('v1.159 (№33): «Маршрут» of a purchase', () => {
  const garage = { lat: 25.1, lng: 55.1 };
  const near = at('Near', 25.11, 55.11);
  const mid = at('Mid', 25.2, 55.2);
  const end = at('End', 25.4, 55.4);

  it('every shop a stop: the nearest to the garage first, then on', () => {
    const r = shopRoute([end, near, mid], garage)!;
    expect(stops(r.url)).toEqual(['25.11,55.11', '25.2,55.2', '25.4,55.4']);
    expect([r.known, r.of]).toEqual([3, 3]);
    expect(r.url).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&waypoints=[^ ]+&destination=[^ ]+&travelmode=driving$/);
  });
  it('the garage not known — from the first of the purchase', () => {
    expect(stops(shopRoute([end, near, mid])!.url)).toEqual(['25.4,55.4', '25.2,55.2', '25.11,55.11']);
  });
  it('one shop — the way to it', () => {
    expect(shopRoute([near], garage)).toEqual({ url: 'https://www.google.com/maps/dir/?api=1&destination=25.11%2C55.11&travelmode=driving', known: 1, of: 1 });
  });
  it('a shop with no address is not in it — and counted', () => {
    const r = shopRoute([{ name: 'Nowhere' }, near], garage)!;
    expect([stops(r.url), r.known, r.of]).toEqual([['25.11,55.11'], 1, 2]);
  });
  it('none known — no route', () => {
    expect(shopRoute([{ name: 'A' }, { name: 'B', address: '  ', locationUrl: '' }], garage)).toBeUndefined();
    expect(shopRoute([], garage)).toBeUndefined();
  });
  it('by words: the link’s own, or the address with the shop’s name; after the points', () => {
    expect(placeOfShop({ name: 'Demo', locationUrl: 'https://maps.google.com/?q=Al+Test+Industrial+Area+3' })).toEqual({ words: 'Al Test Industrial Area 3' });
    expect(placeOfShop({ name: 'Demo Parts', address: 'Test Area 4, shop 2' })).toEqual({ words: 'Demo Parts, Test Area 4, shop 2' });
    expect(placeOfShop({ name: 'Demo', locationUrl: 'https://www.google.com/maps/place/Demo+Parts+LLC/data=x' })).toEqual({ words: 'Demo Parts LLC' });
    expect(placeOfShop({ name: 'Demo', address: '25.2048, 55.2708' })).toEqual({ point: { lat: 25.2048, lng: 55.2708 } });
    expect(stops(shopRoute([{ name: 'W', address: 'Area 1' }, near], garage)!.url)).toEqual(['25.11,55.11', 'W, Area 1']);
  });
  it('a short link names no place: alone it opens itself, among others it is not counted in', () => {
    const short = { name: 'S', locationUrl: 'https://maps.app.goo.gl/Ab1' };
    expect(placeOfShop(short)).toBeUndefined();
    expect(shopRoute([short, { name: 'X' }])).toEqual({ url: short.locationUrl, known: 1, of: 2 });
    expect(shopRoute([short, near])).toMatchObject({ known: 1, of: 2 });
  });
  it('a site that is no map, a broken link — no words made up', () => {
    expect(placeOfShop({ name: 'D', locationUrl: 'https://example.com/?q=parts' })).toBeUndefined();
    expect(placeOfShop({ name: 'D', locationUrl: 'https://maps.google.com/?q=%E0%A4%A' })).toBeUndefined();
  });
  it('two cards of one place — one stop, both counted; no more than the maps take', () => {
    expect(stops(shopRoute([near, { ...near, name: 'Same' }], garage)!.url)).toEqual(['25.11,55.11']);
    expect(shopRoute([near, { ...near, name: 'Same' }], garage)).toMatchObject({ known: 2, of: 2 });
    const many = Array.from({ length: 12 }, (_, k) => at(`S${k}`, 25.2 + k / 100, 55.2));
    expect(shopRoute(many, garage)).toMatchObject({ known: 10, of: 12 });
  });
});
