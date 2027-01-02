import product from '../product.json';

/*
 * The product's name and its developer: ../product.json is the only place they are written (vite.config.ts, the pages' titles, the
 * manifests, the workers and scripts/site.cjs read the same file). The garage's own name is another thing (Settings): the product's
 * never stands for it on a customer's paper or in a message. Not renamed with it: the device's database, the storage keys, the
 * `.mygarage` file and its format, the server's folders — the data would be lost. src/product.test.ts keeps watch.
 */
export type Feature = 'eaglecartImport' | 'garagePdfImport' | 'oldInvoicesImport' | 'contractorImport' | 'launchScanner' | 'feedbackPencil';

export const PRODUCT: {
  name: string;
  /** Under the icon on a home screen. */
  shortName: string;
  developer: string;
  description: { ru: string; en: string };
  /**
   * Switches of the commercial build. Off — what only the first garage needs: what came from its program of before
   * (`eaglecartImport`, `garagePdfImport`, `oldInvoicesImport`), its tyre shop's invoices (`contractorImport`), its scanner's own
   * channel (`launchScanner`), the pencil of notes to its developer (`feedbackPencil`, src/devtools/feedback). The code and its tests stay; the screens do not show it (`feature`).
   */
  features: Readonly<Record<Feature, boolean>>;
} = product;

/** The owner's money app (src/owner/app). */
export const OWNER_APP = `${product.name} ${product.ownerAppWord}`;

/** The name as a file's name may hold it. */
export const PRODUCT_FILE = product.name.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

/** Whether the build has it. The dev server under an automated browser shows all of them (services/newGarage.ts): their checks go on. */
export function feature(name: Feature): boolean {
  if (PRODUCT.features[name]) return true;
  return import.meta.env.DEV && !!globalThis.navigator?.webdriver && globalThis.localStorage?.getItem('dev.clean') !== '1';
}

/** The garage has said its own name (not empty, not the placeholder of a new install — 'MyGarage' in settings from before). */
export const garageNamed = (name: string | undefined): boolean => !!name?.trim() && !['MyGarage', product.name].includes(name.trim());
