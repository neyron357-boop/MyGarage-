import { canonicalMake, modelsFor } from './carCatalog';
import { STOCK_CAR_FILES } from './stockCarIndex';

/*
 * The model's reference photo (v1.23, the owner: «если заказ создан без реального фото авто — должно вставиться готовое
 * фото такого же авто и модели»): one photo per make and model of the catalogue in public/cars (made by
 * scripts/car-photos.cjs, credits in public/cars/README.md). Only shown — where the car has no photo of its own — never
 * kept as the car's photo, sent or printed. A car whose model is not the catalogue's (or has no photo) — nothing:
 * another model's photo would be a different car.
 */

/** How makes are written besides the catalogue's spelling. */
const MAKES: Record<string, string> = {
  benz: 'Mercedes-Benz',
  mercedes: 'Mercedes-Benz',
  merc: 'Mercedes-Benz',
  mercedesbenz: 'Mercedes-Benz',
  chevy: 'Chevrolet',
  vw: 'Volkswagen',
  infinity: 'Infiniti',
  landrover: 'Land Rover',
  greatwall: 'GWM',
  mitsubishifuso: 'Fuso',
  lynkco: 'Lynk & Co',
  citroën: 'Citroen',
};

/** Models written the way people say them. */
const MODELS: Record<string, Record<string, string>> = {
  Toyota: { prado: 'Land Cruiser Prado', lc: 'Land Cruiser', fj: 'FJ Cruiser' },
  Nissan: { safari: 'Patrol Safari' },
};

const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** The words of a name, letters and digits apart («LX570» — lx · 570). */
const tokens = (s: string) => s.toLowerCase().match(/\p{L}+|\p{N}+/gu) ?? [];

const known = new Map<string, string>();
/** The make as the catalogue spells it, however it was written («MERCEDES», «VW»); one it does not know — as it is, its spelling evened out. */
export function catalogueMake(make: string): string {
  let m = known.get(make);
  if (m === undefined) {
    m = canonicalMake(make);
    if (!modelsFor(m).length) m = MAKES[flat(make)] ?? m;
    known.set(make, m);
  }
  return m;
}

/** The catalogue's make and model of a car as written («mercedes» · «C200» → Mercedes-Benz · C-Class); undefined — not the catalogue's. */
export function catalogueCar(make: string, model: string): { make: string; model: string } | undefined {
  let m = catalogueMake(make);
  let typed = model.trim();
  const mk = flat(make);
  if (mk === 'rangerover') [m, typed] = ['Land Rover', `Range Rover ${typed}`.trim()];
  const models = modelsFor(m);
  if (!models.length || !typed) return undefined;
  const words = tokens(typed);
  // The longest of the catalogue's models the name begins with, whole words («Land Cruiser 300» — Land Cruiser,
  // «LX 570 Sport» — LX 570, not LX; «Landcruiser» is «Land Cruiser» written together).
  const starts = new Set(words.map((_, i) => words.slice(0, i + 1).join('')));
  let best: string | undefined;
  for (const x of models) {
    const k = flat(x);
    if (k && starts.has(k) && (!best || k.length > flat(best).length)) best = x;
  }
  if (best) return { make: m, model: best };
  const said = MODELS[m]?.[words[0] ?? ''];
  if (said) return { make: m, model: said };
  // Mercedes by its badge («C 200», «E300», «S 580») — its class; BMW by its number («530i», «M340i») — its series.
  const badge = words[0] ?? '';
  if (m === 'Mercedes-Benz' && /^[acegsv]$/.test(badge) && /^\d{2,3}$/.test(words[1] ?? '')) {
    const cls = `${badge.toUpperCase()}-Class`;
    if (models.includes(cls)) return { make: m, model: cls };
  }
  const num = m === 'BMW' ? [words[0], words[0] === 'm' ? words[1] : undefined].find((w) => /^[1-8]\d\d$/.test(w ?? '')) : undefined;
  if (num) {
    const series = `${num[0]} Series`;
    if (models.includes(series)) return { make: m, model: series };
  }
  return undefined;
}

/** The photo's file in public/cars (without ".jpg") for this car, if its model has one. */
export function stockCarFile(make: string, model: string): string | undefined {
  const car = catalogueCar(make, model);
  return car ? STOCK_CAR_FILES[`${car.make}|${car.model}`] : undefined;
}
