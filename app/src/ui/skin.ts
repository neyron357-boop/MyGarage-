import { useSyncExternalStore } from 'react';

/*
 * The look of the whole app, chosen on this device («Оформление» → «Тема», v1.165): the app's own look ('base') or one of ten skins the
 * owner picked out of twenty (01/01/2027). A skin is CSS only — src/skins/kit.css (the --s-* values laid over the app's tokens) and
 * src/skins/<id>.css, every rule under `html[data-skin]`: without the attribute the app is drawn exactly as before. A skin has one
 * ground of its own, light or dark, so «Светлая · Тёмная · Авто» belongs to the app's own look alone.
 * The files and fonts of a skin are loaded when it is first worn; all of them are kept by the service worker, so it works offline.
 */

export const SKINS = ['swiss', 'glass', 'clay', 'hazard', 'rally', 'arabesque', 'pixel', 'dash', 'comic', 'order'] as const;
export type Skin = (typeof SKINS)[number];
export type SkinPref = 'base' | Skin;

/** What the page needs to know of a skin: whether its ground is light or dark, and the colour of its header (the phone's status bar). */
export const SKIN_LOOK: Record<Skin, { scheme: 'light' | 'dark'; bar: string }> = {
  swiss: { scheme: 'light', bar: '#ffffff' },
  glass: { scheme: 'light', bar: '#cfe9ea' },
  clay: { scheme: 'light', bar: '#e6effd' },
  hazard: { scheme: 'light', bar: '#ffc400' },
  rally: { scheme: 'light', bar: '#a9d5ea' },
  arabesque: { scheme: 'light', bar: '#17337a' },
  pixel: { scheme: 'dark', bar: '#0e0c2b' },
  dash: { scheme: 'dark', bar: '#17110d' },
  comic: { scheme: 'light', bar: '#ffe100' },
  order: { scheme: 'light', bar: '#fdfdfb' },
};

const FILES = import.meta.glob<string>('../skins/*.css', { eager: true, query: '?url', import: 'default' });

const KEY = 'mygarage.skin';
const EVENT = 'mygarage:skin';

export const isSkin = (v: unknown): v is Skin => (SKINS as readonly unknown[]).includes(v);

function read(): SkinPref {
  try {
    const v = localStorage.getItem(KEY);
    return isSkin(v) ? v : 'base';
  } catch {
    return 'base';
  }
}

/** What is worn now. Not what is asked for: a skin whose files have not come yet is not on. */
let worn: SkinPref = 'base';
/** The one on its way, for its card to say so. */
let coming: SkinPref | null = null;
/** The last one asked for: a slow skin does not come over the one tapped after it. */
let asked = 0;

/** A file that neither comes nor fails is given up after this: the next tap asks for it again. */
const GIVE_UP_MS = 20_000;

/**
 * A skin's sheet, as a link of our own. Not `import('….css')`: a file that did not come counts there as one that did (the app answers
 * `vite:preloadError` itself, ui/pwa.tsx, and the loader never asks for it again) — the attribute would be on with nothing behind it.
 * It comes as a sheet for print: Safari draws nothing while a sheet of the screen's own is on its way, and a file that hangs would
 * keep the whole app blank.
 */
const sheets = new Map<string, Promise<void>>();
function sheet(name: string): Promise<void> {
  const before = sheets.get(name);
  if (before) return before;
  const promise = new Promise<void>((done, fail) => {
    const link = document.createElement('link');
    const gone = () => {
      clearTimeout(late);
      link.onload = link.onerror = null;
      link.remove();
      sheets.delete(name);
      fail(new Error(`skin: ${name}`));
    };
    const late = setTimeout(gone, GIVE_UP_MS);
    link.rel = 'stylesheet';
    link.media = 'print';
    link.dataset.skinSheet = name;
    link.onload = () => {
      clearTimeout(late);
      link.onload = link.onerror = null;
      done();
    };
    link.onerror = gone;
    link.href = FILES[`../skins/${name}.css`];
    // the kit stands before every skin, also when it came second: of two equal rules the later one wins
    const first = name === 'kit' ? document.head.querySelector('link[data-skin-sheet]') : null;
    if (first) first.before(link);
    else document.head.append(link);
  });
  sheets.set(name, promise);
  return promise;
}
async function load(s: Skin): Promise<void> {
  await Promise.all([sheet('kit'), sheet(s)]);
}

const tell = () => window.dispatchEvent(new Event(EVENT));

/** Only the sheets of the skin that is on count: the others, tried on before, would slow every redraw down (the app's own look too). */
function lay(s: SkinPref): void {
  for (const link of document.head.querySelectorAll<HTMLLinkElement>('link[data-skin-sheet]')) {
    const media = s !== 'base' && (link.dataset.skinSheet === 'kit' || link.dataset.skinSheet === s) ? 'all' : 'print';
    if (link.media !== media) link.media = media;
  }
}

function put(s: SkinPref): void {
  worn = s;
  lay(s);
  const root = document.documentElement;
  if (s === 'base') delete root.dataset.skin;
  else root.dataset.skin = s;
  tell();
}

/** Puts a skin on without keeping it. 'late' — another one was asked for meanwhile: this one is nobody's any more. */
async function dress(s: SkinPref): Promise<'on' | 'late' | 'failed'> {
  const mine = ++asked;
  coming = s !== 'base' && s !== worn ? s : null;
  tell();
  const came = s === 'base' || (await load(s).then(() => true, () => false));
  if (mine !== asked) return 'late';
  coming = null;
  if (came) put(s);
  else tell();
  return came ? 'on' : 'failed';
}

/** Puts a skin on and keeps it for this device. False — its files did not come: the look stays as it was. */
export async function wearSkin(s: SkinPref): Promise<boolean> {
  const how = await dress(s);
  if (how !== 'on') return how === 'late';
  try {
    localStorage.setItem(KEY, s);
  } catch {
    // private mode: the choice lasts until the app is closed
  }
  return true;
}

/** Why the files did not come: true — the server has no such file any more (an old tab, a newer version out); false — no connection. */
export async function skinOutOfDate(s: SkinPref): Promise<boolean> {
  try {
    const all = await Promise.all(['kit', s].map((n) => fetch(FILES[`../skins/${n}.css`], { method: 'HEAD', cache: 'no-store' })));
    return all.some((r) => r.status === 404);
  } catch {
    return false;
  }
}

/** Up to date with what is kept: another window chose (the PC's second screen), or the files can come now. Never writes the choice. */
const follow = () => void dress(read());

/** The skin's own letters at once: otherwise the first screen comes in the phone's font and jumps. */
async function letters(): Promise<void> {
  const css = getComputedStyle(document.documentElement);
  const faces = new Set(['--s-font', '--s-font-head', '--s-font-num'].map((v) => css.getPropertyValue(v).trim()).filter(Boolean));
  await Promise.all([...faces].flatMap((f) => [400, 700].map((w) => document.fonts.load(`${w} 16px ${f}`, 'Aa Яя 12').catch(() => undefined))));
}

/**
 * The skin of this device before the first paint (main.tsx). A skin that does not come in time does not keep the app closed: it opens in
 * its own look and is dressed when the files are there; the choice is kept either way.
 */
export async function startSkin(wait = 2500): Promise<void> {
  window.addEventListener('storage', (e) => {
    // (a key of null — everything was cleared)
    if (e.key === KEY || e.key === null) follow();
  });
  const s = read();
  if (s === 'base') return;
  const on = dress(s).then((how) => {
    if (how === 'failed') window.addEventListener('online', follow, { once: true });
    return how === 'on' ? letters().catch(() => undefined) : undefined;
  });
  await Promise.race([on, new Promise((r) => setTimeout(r, wait))]);
}

const subscribe = (cb: () => void) => {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
};

export function useSkin(): SkinPref {
  return useSyncExternalStore(subscribe, () => worn, () => 'base' as SkinPref);
}
/** The skin whose files are on their way, if any. */
export function useComingSkin(): SkinPref | null {
  return useSyncExternalStore(subscribe, () => coming, () => null);
}
