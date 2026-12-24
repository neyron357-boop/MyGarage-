import { describe, expect, it } from 'vitest';
import { garagePlaceOf, placeLinks, placeMessage, pointIn, pointText, slashOf } from './garagePlace';

describe('the garage’s place (v1.93)', () => {
  it('finds the point in a Google Maps link or in two numbers', () => {
    expect(pointIn('https://www.google.com/maps/place/Garage/@25.2854,55.3843,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d25.285412!4d55.384356')).toEqual({ lat: 25.285412, lng: 55.384356 });
    expect(pointIn('https://www.google.com/maps/@25.2854,55.3843,17z')).toEqual({ lat: 25.2854, lng: 55.3843 });
    expect(pointIn('https://maps.google.com/?q=25.2854,55.3843')).toEqual({ lat: 25.2854, lng: 55.3843 });
    expect(pointIn('25.285400, 55.384300')).toEqual({ lat: 25.2854, lng: 55.3843 });
    expect(pointIn('25.2854 55.3843')).toEqual({ lat: 25.2854, lng: 55.3843 });
    expect(pointIn('https://maps.app.goo.gl/AbCdEf123')).toBeUndefined();
    expect(pointIn('95.1, 55.3')).toBeUndefined();
    expect(pointIn('')).toBeUndefined();
    expect(pointText({ lat: 25.2854, lng: 55.3843 })).toBe('25.285400, 55.384300');
  });

  it('gives the four maps by the point, the kept Google link first', () => {
    const p = { lat: 25.2854, lng: 55.3843 };
    const l = placeLinks(p, { name: 'Test Garage', maps: 'https://maps.app.goo.gl/AbCdEf123' });
    expect(l.google).toBe('https://maps.app.goo.gl/AbCdEf123');
    expect(l.gis).toBe('https://2gis.ae/geo/55.384300,25.285400');
    expect(l.waze).toBe('https://waze.com/ul?ll=25.285400,55.384300&navigate=yes');
    expect(l.apple).toBe('https://maps.apple.com/?ll=25.285400,55.384300&q=Test%20Garage');
    expect(placeLinks(p).google).toBe('https://www.google.com/maps/search/?api=1&query=25.285400,55.384300');
    expect(placeLinks(undefined, { maps: 'https://maps.app.goo.gl/x' })).toEqual({ google: 'https://maps.app.goo.gl/x' });
    expect(placeLinks(undefined)).toEqual({});
  });

  it('writes a short message: what is known only, each link a paragraph, no phone (v1.101.1)', () => {
    const text = placeMessage({ name: 'Test Garage LLC', address: 'Industrial Area 4, Dubai', landmarks: 'behind the petrol station' }, placeLinks({ lat: 25.2854, lng: 55.3843 }), { title: 'Our location', landmarks: 'Landmarks' });
    expect(text.split('\n')).toEqual([
      '📍 *Test Garage LLC*',
      'Industrial Area 4, Dubai',
      'Landmarks: behind the petrol station',
      '',
      'Google Maps: https://www.google.com/maps/search/?api=1&query=25.285400,55.384300',
      '',
      '2GIS: https://2gis.ae/geo/55.384300,25.285400',
      '',
      'Waze: https://waze.com/ul?ll=25.285400,55.384300&navigate=yes',
      '',
      'Apple Maps: https://maps.apple.com/?ll=25.285400,55.384300',
    ]);
    // v1.101.1 (замечание №102): no phone, whatever the settings hold.
    expect(text).not.toMatch(/Phone|📞|\+971/);
    expect(placeMessage({ name: '', address: 'Dubai' }, {}, { title: 'Our location', landmarks: 'Landmarks' })).toBe('📍 *Our location*\nDubai');
  });

  it('v1.120: the place as it is sent — one for «/» and for the server: words, photo, pin; nothing known — none', () => {
    const g = { name: 'Test Garage LLC', address: 'Industrial Area 4, Dubai', googleMapsUrl: '', place: { point: { lat: 25.2854, lng: 55.3843 }, landmarks: 'behind the petrol station', photo: 'data:image/jpeg;base64,AAAA' } };
    const en = garagePlaceOf(g, 'en')!;
    expect(en.text).toContain('Landmarks: behind the petrol station\n\nGoogle Maps: ');
    expect(en.photo).toBe(g.place.photo);
    expect(en.pin).toEqual({ lat: 25.2854, lng: 55.3843, name: g.name, address: g.address, url: 'https://www.google.com/maps/search/?api=1&query=25.285400,55.384300' });
    expect(garagePlaceOf({ ...g, name: '' }, 'ru')!.text).toMatch(/^📍 \*Наш адрес\*\n.*\nОриентиры: /);
    // the point out of the kept link; only an address — the words, no pin
    expect(garagePlaceOf({ name: 'G', address: '', googleMapsUrl: 'https://maps.google.com/?q=25.2,55.3' }, 'en')!.pin).toMatchObject({ lat: 25.2, lng: 55.3 });
    expect(garagePlaceOf({ name: 'G', address: 'Dubai', googleMapsUrl: '' }, 'en')).toEqual({ text: '📍 *G*\nDubai', photo: undefined, pin: undefined });
    expect(garagePlaceOf({ name: 'G', address: ' ', googleMapsUrl: '' }, 'en')).toBeUndefined();
    expect(garagePlaceOf(undefined, 'en')).toBeUndefined();
  });

  it('«/» at the start of the field is the place; words after a space are not a command', () => {
    expect(slashOf('/')).toBe('place');
    expect(slashOf('/лок')).toBe('place');
    expect(slashOf('/map')).toBe('place');
    expect(slashOf('/location')).toBe('place');
    expect(slashOf('/xyz')).toBeNull();
    expect(slashOf('/ hello')).toBeNull();
    expect(slashOf('a/b')).toBeNull();
    expect(slashOf('')).toBeNull();
  });
});
