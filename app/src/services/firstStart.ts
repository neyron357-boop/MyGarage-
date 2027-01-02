import { db } from '../db/db';
import type { Country } from '../domain/countries';
import { phoneTyped } from '../domain/countries';
import { garageNamed } from '../product';
import { dataWhole } from './customers';
import { AppError } from './errors';
import { getSettings, saveSettings } from './settings';
import { syncConfig, syncState } from './sync/config';
import { accountNow } from './sync/identity';

/*
 * The first step of a new garage (features/start/GarageStep.tsx): an empty base with no name asks who it is. Never on a device left half
 * way through taking a garage's data. On one connected to a server the name comes from there: asked only once its data is all here, taken
 * since the app was opened, and there is still no name — a server just set up. Work already here is not stopped for a name: the first paper
 * asks for it (`err.garageName`: the invoice — services/money.ts, a quote — `garageNameOnPaper`).
 */
export type FirstStep = 'ask' | 'wait' | undefined;
// (not `nowIso`: it only goes up, and a module's load is not a record)
const opened = new Date().toISOString();

/** `wait` — connected, whether the garage has a name is not known yet. */
export async function firstStep(): Promise<FirstStep> {
  const { refill, part, lastAt, replacing } = syncState();
  // (a garage of the commercial server has its name from there: services/sync/account.ts)
  if (refill || part || accountNow()) return undefined;
  const s = await db.settings.get('main');
  if (!s || garageNamed(s.name) || (await db.orders.count()) > 0) return undefined;
  return syncConfig() && (!dataWhole() || !!replacing || lastAt! < opened) ? 'wait' : 'ask';
}
export const firstStepNeeded = async (): Promise<boolean> => (await firstStep()) === 'ask';

/** A quote goes out in the garage's name; none — the screens ask for it and go on (ui/hooks.ts `useAction`). */
export async function garageNameOnPaper(): Promise<void> {
  if (!garageNamed((await getSettings()).name)) throw new AppError('err.garageName');
}

let atStart = false;
/** Looked at before the app is drawn: the board never flashes under the first step, the step never over a garage's board. */
export async function lookFirstStep(): Promise<void> {
  atStart = await firstStepNeeded();
}
export const firstStepAtStart = (): boolean => atStart;

/** The garage as its first step says it; the tax number, the address and the logo — later, in Settings. */
export async function createGarage({ name, country, phone }: { name: string; country: Country; phone: string }): Promise<void> {
  await nameGarage(name, { country, phone: phoneTyped(phone) });
}

/** The name alone (an invoice asked for it). */
export async function nameGarage(name: string, more: { country?: Country; phone?: string } = {}): Promise<void> {
  const said = name.replace(/\s+/g, ' ').trim();
  if (!garageNamed(said)) throw new AppError('err.garageName');
  await saveSettings({ ...more, name: said, setupDone: true });
}
