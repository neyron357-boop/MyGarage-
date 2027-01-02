import product from '../product.json';

/*
 * The commercial server's address, said at build — VITE_SERVER, or `server` of ../product.json: the app and the pages beside it (the
 * customer's, the mechanic's, the owner's) go there and nowhere else. Not said — the address is typed once (Settings), and the pages
 * find the single garage's server as before (services/sync/relay.ts). No address is in the code.
 */
export function serverSaid(said: string | undefined): string {
  const s = (said ?? '').trim().replace(/\/+$/, '');
  return /^https:\/\/[^/?#\s]+$/i.test(s) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(s) ? s : '';
}
export const SERVER = serverSaid((import.meta.env as unknown as { VITE_SERVER?: string }).VITE_SERVER || product.server);
