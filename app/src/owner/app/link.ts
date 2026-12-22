/*
 * The link's key and this copy of the app (v1.109).
 *
 * The key comes in the address, after «#» (never sent to the site). On an iPhone the icon on the Home Screen opens the address the
 * page had when it was put there — the page links no manifest for it, whose `start_url` would drop the key (owner.html) — so the key
 * stays in the address always; the installed app is a storage of its own, and that address is all it gets from Safari. On Android the
 * app shares the browser's storage: the key is read from there (never in the manifest — that one goes to Google's server). And if it is
 * lost anyway — the link pasted (`keyIn`).
 */

const KEY = /^[A-Za-z0-9]{20,40}$/;
const KEPT = 'mg-owner.key';
const COPY = 'mg-owner.copy';
/** Links replaced by another one pasted here: the icon on the Home Screen still opens the address it was made of. */
const DEAD = 'mg-owner.dead';

const read = (k: string): string | undefined => {
  try {
    return localStorage.getItem(k) ?? undefined;
  } catch {
    return undefined;
  }
};
const write = (k: string, v: string | undefined) => {
  try {
    if (v === undefined) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    // the address still has it
  }
};

/** The key in a link (or alone), however it was pasted. */
export function keyIn(text: string): string | undefined {
  const s = text.trim();
  const part = s.includes('#') ? s.slice(s.lastIndexOf('#') + 1) : s;
  const key = part.split(/[/?&\s]/)[0];
  return KEY.test(key) ? key : undefined;
}

const dead = () => (read(DEAD) ?? '').split(' ').filter(Boolean);
/** The key: the address's, else the one kept here; both hold it from now on. */
export function takeKey(): string | undefined {
  const here = keyIn(location.hash || '-');
  const had = KEY.test(read(KEPT) ?? '') ? read(KEPT) : undefined;
  const key = here && !(had && dead().includes(here)) ? here : had;
  if (key) holdKey(key);
  return key;
}
/** A new link in place of this one. */
export function buryKey(old: string | undefined, key: string) {
  write(DEAD, [...dead().filter((k) => k !== key && k !== old), ...(old && old !== key ? [old] : [])].slice(-10).join(' '));
}
export function holdKey(key: string) {
  write(KEPT, key);
  // (`?open=` of a notification goes: put on the Home Screen later, the icon would open it each time)
  if (location.hash !== `#${key}` || location.search.includes('open=')) history.replaceState(history.state, '', `${location.pathname}${devQuery()}#${key}`);
}
/** On this computer while developing the server is given in the address (`?server=`): kept there. */
const devQuery = () => {
  const s = devServer();
  return s ? `?server=${encodeURIComponent(s)}` : '';
};
export function devServer(): string | undefined {
  if (!/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return undefined;
  return new URLSearchParams(location.search).get('server')?.replace(/\/+$/, '') || undefined;
}

/** This copy's own name for the server: a phone, a browser. */
export function copyId(): string {
  const had = read(COPY);
  if (had && /^[A-Za-z0-9_-]{8,40}$/.test(had)) return had;
  const b = crypto.getRandomValues(new Uint8Array(12));
  const id = [...b].map((x) => x.toString(36).padStart(2, '0')).join('').slice(0, 20);
  write(COPY, id);
  return id;
}

export const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
/** iOS's version (its major number), as Safari says it. */
export const iosVersion = () => Number(/Version\/(\d+)/.exec(navigator.userAgent)?.[1] ?? 0);
export const isAndroid = () => /Android/.test(navigator.userAgent);
/** Opened from the Home Screen — an app, not a page in a browser. */
export const installed = () => (navigator as { standalone?: boolean }).standalone === true || matchMedia('(display-mode: standalone)').matches;
