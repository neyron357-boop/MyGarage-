import { deviceKv, staleWindow } from './config';

/* Whose the base on this device is: the commercial server's garage, person and role (sync/account.ts). None — a garage's own server, or no server. */

export type Role = 'owner' | 'admin' | 'mechanic';
export interface Account {
  garage: string;
  garageName: string;
  country?: string;
  user: string;
  userName: string;
  login?: string;
  role: Role;
}
const KEY = 'mygarage.account';

let cache: { said: string | null; account: Account | undefined } | undefined;
export function accountNow(): Account | undefined {
  const said = deviceKv.get(KEY);
  if (cache?.said !== said) {
    let account: Account | undefined;
    try {
      account = (JSON.parse(said ?? 'null') as Account | null) ?? undefined;
    } catch {
      account = undefined;
    }
    cache = { said, account };
  }
  return cache!.account;
}
export function setAccount(a: Account | undefined) {
  if (!staleWindow()) deviceKv.set(KEY, a ? JSON.stringify(a) : null);
}

/** A mechanic's device: the work alone — no money, no customers; the server takes nothing else from it (server/src/cloud/mechanic.mjs). */
export const isMechanic = (): boolean => accountNow()?.role === 'mechanic';
/** The tables of which a mechanic's device sends anything. */
const MECHANIC_SENDS = new Set(['orders', 'items', 'notes', 'media', 'events']);
export const sends = (table: string): boolean => !isMechanic() || MECHANIC_SENDS.has(table);
