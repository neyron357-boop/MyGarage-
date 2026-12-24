// Made by app/scripts/owner-server.cjs from app/src/domain/garagePlace.ts (`npm run owner:server`). Not edited by hand.

// src/domain/garagePlace.ts
var ok = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0) ? { lat, lng } : void 0;
function pointIn(text) {
  const s = String(text ?? "").trim();
  if (!s) return void 0;
  const num = "(-?\\d{1,3}\\.\\d+)";
  const tries = [new RegExp(`!3d${num}!4d${num}`), new RegExp(`@${num},${num}`), new RegExp(`[?&](?:q|query|ll|sll|destination|daddr|center)=${num}(?:,|%2C)\\s*${num}`, "i"), new RegExp(`^${num}\\s*[,;\\s]\\s*${num}$`)];
  for (const re of tries) {
    const m = s.match(re);
    const p = m && ok(Number(m[1]), Number(m[2]));
    if (p) return p;
  }
  return void 0;
}
var pointText = (p) => `${p.lat.toFixed(6)}, ${p.lng.toFixed(6)}`;
function placeLinks(p, opts = {}) {
  if (!p) return opts.maps?.trim() ? { google: opts.maps.trim() } : {};
  const at = `${p.lat.toFixed(6)},${p.lng.toFixed(6)}`;
  const name = opts.name?.trim();
  return {
    // The link the owner keeps (a place with its reviews) — better than bare numbers; numbers otherwise.
    google: opts.maps?.trim() || `https://www.google.com/maps/search/?api=1&query=${at}`,
    gis: `https://2gis.ae/geo/${p.lng.toFixed(6)},${p.lat.toFixed(6)}`,
    waze: `https://waze.com/ul?ll=${at}&navigate=yes`,
    apple: `https://maps.apple.com/?ll=${at}${name ? `&q=${encodeURIComponent(name)}` : ""}`
  };
}
function placeMessage(g, links, words) {
  const lines = [];
  lines.push(`📍 *${(g.name || words.title).trim()}*`);
  if (g.address?.trim()) lines.push(g.address.trim());
  if (g.landmarks?.trim()) lines.push(`${words.landmarks}: ${g.landmarks.trim()}`);
  const maps = [
    ["Google Maps", links.google],
    ["2GIS", links.gis],
    ["Waze", links.waze],
    ["Apple Maps", links.apple]
  ].filter(([, url]) => !!url);
  for (const [name, url] of maps) lines.push("", `${name}: ${url}`);
  return lines.join("\n");
}
var PLACE_WORDS = {
  en: { title: "Our location", landmarks: "Landmarks" },
  ru: { title: "Наш адрес", landmarks: "Ориентиры" }
};
function garagePlaceOf(s, lang) {
  if (!s) return void 0;
  const point = s.place?.point ?? pointIn(s.googleMapsUrl);
  if (!point && !s.googleMapsUrl?.trim() && !s.address?.trim()) return void 0;
  const links = placeLinks(point, { name: s.name, maps: s.googleMapsUrl });
  return {
    text: placeMessage({ name: s.name, address: s.address, landmarks: s.place?.landmarks }, links, PLACE_WORDS[lang]),
    photo: s.place?.photo || void 0,
    pin: point && { lat: point.lat, lng: point.lng, name: s.name, address: s.address, url: links.google }
  };
}
var SLASH_WORDS = {
  place: ["place", "location", "loc", "map", "maps", "address", "where", "geo", "garage", "локация", "место", "адрес", "где", "карта", "гараж", "мастерская", "гео"]
};
function slashOf(text) {
  const m = /^\/(\S*)$/.exec(text);
  if (!m) return null;
  const w = m[1].toLowerCase();
  return SLASH_WORDS.place.some((x) => x.startsWith(w) || w.length >= 3 && w.startsWith(x)) ? "place" : null;
}
export {
  PLACE_WORDS,
  SLASH_WORDS,
  garagePlaceOf,
  placeLinks,
  placeMessage,
  pointIn,
  pointText,
  slashOf
};
