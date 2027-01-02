import type { Settings } from '../domain/types';
import { TEST_GARAGE } from '../testGarage';

/*
 * Who a new base's garage is: nobody, until it says so itself (services/firstStart.ts). Papers leave these places empty.
 *
 * The unit tests (testSetup.ts) and the dev server under an automated browser (e2e) start with an invented garage instead — hundreds of
 * checks are of other things than its first step; `dev.clean` in localStorage, or no `testGarage`, gives them the real start
 * (cleanProfile.test.ts, e2e/rc02.cjs, e2e/smoke.cjs). None of it is in a build.
 */
type Who = Pick<Settings, 'name' | 'address' | 'phone' | 'email' | 'trn'> & Partial<Settings>;

function invented(): Partial<Settings> {
  const g = globalThis as { testGarage?: Partial<Settings> };
  if (g.testGarage) return g.testGarage;
  const played = globalThis.navigator?.webdriver && globalThis.localStorage?.getItem('dev.clean') !== '1';
  return played ? TEST_GARAGE : {};
}

export const NEW_GARAGE: Who = { name: '', address: '', phone: '', email: '', trn: '', ...(import.meta.env.DEV ? invented() : {}) };
