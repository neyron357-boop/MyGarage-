/*
 * The garage's place in a chat (v1.93, the owner: «быстрая отправка локации гаража через команду "/" в любом чате: фото гаража и
 * ориентиров, точный адрес, ссылки на Google Maps, 2GIS, Waze и Apple Maps, короткий аккуратный шаблон, фиксированная локация
 * гаража независимо от текущего местоположения»). The place is the garage's own, kept in «Настройки → Мастерская» (`Settings.place`:
 * the point, the landmarks, a photo) — never where the phone is. Pure: what the point is, its links, the message's words.
 */

import type { Lang, Settings } from './types';

export interface Point {
  lat: number;
  lng: number;
}

const ok = (lat: number, lng: number): Point | undefined => (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0) ? { lat, lng } : undefined);

/**
 * A point said in words: a Google Maps link (…/@25.28,55.38,17z, …!3d25.28!4d55.38, ?q=25.28,55.38, ll=, destination=…) or the two
 * numbers themselves («25.2854, 55.3843»). A short link (maps.app.goo.gl/…) says none — the numbers are typed then.
 */
export function pointIn(text: string | undefined): Point | undefined {
  const s = String(text ?? '').trim();
  if (!s) return undefined;
  const num = '(-?\\d{1,3}\\.\\d+)';
  const tries = [new RegExp(`!3d${num}!4d${num}`), new RegExp(`@${num},${num}`), new RegExp(`[?&](?:q|query|ll|sll|destination|daddr|center)=${num}(?:,|%2C)\\s*${num}`, 'i'), new RegExp(`^${num}\\s*[,;\\s]\\s*${num}$`)];
  for (const re of tries) {
    const m = s.match(re);
    const p = m && ok(Number(m[1]), Number(m[2]));
    if (p) return p;
  }
  return undefined;
}

/** A point as kept and typed: 6 decimals (about 10 cm). */
export const pointText = (p: Point): string => `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;

export interface PlaceLinks {
  google?: string;
  gis?: string;
  waze?: string;
  apple?: string;
}

/** The four maps' links to the garage: by its point; without one — only the Google Maps link kept in the settings. */
export function placeLinks(p: Point | undefined, opts: { name?: string; maps?: string } = {}): PlaceLinks {
  if (!p) return opts.maps?.trim() ? { google: opts.maps.trim() } : {};
  const at = `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
  const name = opts.name?.trim();
  return {
    // The link the owner keeps (a place with its reviews) — better than bare numbers; numbers otherwise.
    google: opts.maps?.trim() || `https://www.google.com/maps/search/?api=1&query=${at}`,
    gis: `https://2gis.ae/geo/${p.lng.toFixed(6)},${p.lat.toFixed(6)}`,
    waze: `https://waze.com/ul?ll=${at}&navigate=yes`,
    apple: `https://maps.apple.com/?ll=${at}${name ? `&q=${encodeURIComponent(name)}` : ''}`,
  };
}

export interface PlaceWords {
  /** «Our location», «Наш адрес»… */
  title: string;
  landmarks: string;
}

/**
 * The message: a pin and the garage's name in bold, the address, the landmarks, then each map's link — a paragraph of its own
 * (v1.101.1, замечание №102: «разделить каждую ссылку локации абзацами, чтобы не прилипли»; links one under another ran together
 * in the chat). No phone (the same: «убрать номер телефона вовсе») — the chat is the number. What is not known is not written.
 */
export function placeMessage(g: { name?: string; address?: string; landmarks?: string }, links: PlaceLinks, words: PlaceWords): string {
  const lines: string[] = [];
  lines.push(`📍 *${(g.name || words.title).trim()}*`);
  if (g.address?.trim()) lines.push(g.address.trim());
  if (g.landmarks?.trim()) lines.push(`${words.landmarks}: ${g.landmarks.trim()}`);
  const maps = [
    ['Google Maps', links.google],
    ['2GIS', links.gis],
    ['Waze', links.waze],
    ['Apple Maps', links.apple],
  ].filter(([, url]) => !!url);
  for (const [name, url] of maps) lines.push('', `${name}: ${url}`);
  return lines.join('\n');
}

/** The message's own words, in the language of the person it goes to (the server says them too — it has no dictionary of the app's). */
export const PLACE_WORDS: Record<Lang, PlaceWords> = {
  en: { title: 'Our location', landmarks: 'Landmarks' },
  ru: { title: 'Наш адрес', landmarks: 'Ориентиры' },
};

export interface GaragePlace {
  text: string;
  /** What the garage's place is sent with: its photo (a data URL), WhatsApp's own pin. */
  photo?: string;
  pin?: Point & { name?: string; address?: string; url?: string };
}

/**
 * The garage's place as it is sent (v1.120: one for «/» and for the server that answers «send location» by itself — the same words,
 * photo and pin). Nothing known of it in the settings (no point, no link, no address) — none.
 */
export function garagePlaceOf(s: Partial<Pick<Settings, 'name' | 'address' | 'googleMapsUrl' | 'place'>> | undefined, lang: Lang): GaragePlace | undefined {
  if (!s) return undefined;
  const point = s.place?.point ?? pointIn(s.googleMapsUrl);
  if (!point && !s.googleMapsUrl?.trim() && !s.address?.trim()) return undefined;
  const links = placeLinks(point, { name: s.name, maps: s.googleMapsUrl });
  return {
    text: placeMessage({ name: s.name, address: s.address, landmarks: s.place?.landmarks }, links, PLACE_WORDS[lang]),
    photo: s.place?.photo || undefined,
    pin: point && { lat: point.lat, lng: point.lng, name: s.name, address: s.address, url: links.google },
  };
}

/** A «/» typed at the start of an empty field: the commands it may mean (only the garage's place now). */
export const SLASH_WORDS: Record<'place', string[]> = {
  place: ['place', 'location', 'loc', 'map', 'maps', 'address', 'where', 'geo', 'garage', 'локация', 'место', 'адрес', 'где', 'карта', 'гараж', 'мастерская', 'гео'],
};

/** The command a field's words call: «/», «/лок», «/map» — the place; anything else (a space, a second word) — none. */
export function slashOf(text: string): string | null {
  const m = /^\/(\S*)$/.exec(text);
  if (!m) return null;
  const w = m[1].toLowerCase();
  return SLASH_WORDS.place.some((x) => x.startsWith(w) || (w.length >= 3 && w.startsWith(x))) ? 'place' : null;
}
