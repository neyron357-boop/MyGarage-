import { pointIn, type Point } from './garagePlace';
import type { Supplier } from './types';

/*
 * «Маршрут» of a purchase (v1.159, №33 «Как в банке»: «открывает в картах сразу оба магазина по порядку, если у них записан адрес»): one link
 * that opens the maps with every shop of it as a stop. Only what is kept on the shop's card — its map link, its address; nothing is looked
 * up: a shop with neither is not in the route and is said («1 из 2 адресов»), none of them known — no route at all.
 */

type Shop = Pick<Supplier, 'name' | 'locationUrl' | 'address'>;

export interface ShopRoute {
  url: string;
  /** How many of the shops are in it. */
  known: number;
  of: number;
}

/** Google Maps takes nine stops and the last one. */
const STOPS = 10;

const plain = (s: string): string => {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' ')).trim();
  } catch {
    return '';
  }
};

/** The words a map link looks for: «…/maps/?q=Al+Quoz+Industrial+Area+3», «…/maps/place/Al+Noor+Auto+Parts/…»; a short link says none. */
function wordsIn(url: string): string {
  const m = /^https?:\/\/(?:www\.|maps\.)*google\.[a-z.]+\/(?:maps)?[^\s]*$/i.test(url) ? (/[?&](?:q|query|destination|daddr)=([^&#]+)/i.exec(url) ?? /\/maps\/(?:place|search)\/([^/?#@]+)/i.exec(url)) : null;
  return m ? plain(m[1]) : '';
}

/** Where a shop is, by its card: the point its link (or address) names, else the words the maps find it by. */
export function placeOfShop(s: Shop): { point: Point } | { words: string } | undefined {
  const link = s.locationUrl?.trim() ?? '';
  const address = s.address?.trim() ?? '';
  const point = pointIn(link) ?? pointIn(address);
  if (point) return { point };
  const words = wordsIn(link);
  if (words) return { words };
  // (the book's address is often an area alone: with the shop's name the maps find the shop, not the middle of the area)
  return address ? { words: [s.name.trim(), address].filter(Boolean).join(', ') } : undefined;
}

/** Kilometres between two points. */
function far(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/**
 * The shops as they are driven to: the nearest to the garage first, then each time the nearest to the last one. Where the garage is not
 * known — from the first of the purchase. Those known by words alone have no distance: after the others, as they stand in the purchase.
 */
export function shopRoute(shops: Shop[], garage?: Point): ShopRoute | undefined {
  const places = shops.map(placeOfShop);
  const words = places.flatMap((p) => (p && 'words' in p ? [p.words] : []));
  const left = places.flatMap((p) => (p && 'point' in p ? [p.point] : []));
  const stops: string[] = [];
  for (let from = garage; left.length; ) {
    const k = from ? left.reduce((best, p, n) => (far(from!, p) < far(from!, left[best]) ? n : best), 0) : 0;
    [from] = left.splice(k, 1);
    stops.push(`${from.lat},${from.lng}`);
  }
  // (two cards of one yard — one stop)
  const all = [...new Set([...stops, ...words])].slice(0, STOPS);
  const last = all.at(-1);
  if (last) {
    const via = all.slice(0, -1);
    const known = places.filter((p) => p && all.includes('words' in p ? p.words : `${p.point.lat},${p.point.lng}`)).length;
    return { url: `https://www.google.com/maps/dir/?api=1${via.length ? `&waypoints=${encodeURIComponent(via.join('|'))}` : ''}&destination=${encodeURIComponent(last)}&travelmode=driving`, known, of: shops.length };
  }
  // A short link names no place for a route, but opens the shop itself.
  const link = shops.find((s) => /^https?:\/\//i.test(s.locationUrl?.trim() ?? ''))?.locationUrl;
  return link ? { url: link.trim(), known: 1, of: shops.length } : undefined;
}
