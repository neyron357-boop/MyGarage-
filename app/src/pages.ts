import product from '../product.json';

/*
 * Where the pages beside the app are: the customer's page of their car, the mechanic's page, the app itself (the owner's money app
 * takes the models' photos from it). Said at build — VITE_PAGE_APP / VITE_PAGE_CAR / VITE_PAGE_MECHANIC, or `pages` of ../product.json.
 * Not said — beside the app, at the address it is opened from: no domain is in the code.
 */
type Env = Partial<Record<'VITE_PAGE_APP' | 'VITE_PAGE_CAR' | 'VITE_PAGE_MECHANIC', string>>;
const env = import.meta.env as unknown as Env;
const SAID = {
  app: env.VITE_PAGE_APP || product.pages.app,
  car: env.VITE_PAGE_CAR || product.pages.car,
  mechanic: env.VITE_PAGE_MECHANIC || product.pages.mechanic,
};
type Here = Pick<Location, 'href'>;

/** `said` — the address from the settings (this computer while developing never uses it: its own pages are looked at). */
export function pageUrl(file: string, said: string, here: Here | undefined): string {
  const dev = !!here && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])([:/]|$)/.test(here.href);
  if (said && !dev) return /\/$|\.html$/.test(said) ? said : `${said}/`;
  return here ? new URL(file, here.href.split(/[?#]/)[0]).toString() : file;
}

const now = (): Here | undefined => (typeof location !== 'undefined' ? location : undefined);
export const carPage = (here: Here | undefined = now()) => pageUrl('car.html', SAID.car, here);
export const mechanicPage = (here: Here | undefined = now()) => pageUrl('mechanic.html', SAID.mechanic, here);
/** The models' photos (public/cars), for the owner's app in `/owner/` beside the manager's. */
export const carPhotos = (): string => (import.meta.env.DEV ? '/cars/' : SAID.app ? `${SAID.app.replace(/\/$/, '')}/cars/` : '../cars/');
