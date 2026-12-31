import { gate } from '../platform/handover';

/*
 * A check never reaches a real address — the garage's server, its tunnel, the relay of its address: only this computer is answered, any other
 * is refused before it is asked and named in the check's result.
 */
export const refused: string[] = [];
/** The addresses asked of the server (its one address — by what is in `X-Path`), without their questions. */
export const asked = new Set<string>();

export function onlyLocal() {
  const real = globalThis.fetch;
  gate.ok = (url) => {
    const { hostname } = new URL(url);
    const ok = /^(localhost|127\.0\.0\.1)$/.test(hostname);
    if (!ok) refused.push(hostname);
    return ok;
  };
  const guard = (to: unknown, init?: RequestInit) => {
    const u = new URL(String((to as { url?: string })?.url ?? to));
    if (!/^(localhost|127\.0\.0\.1)$/.test(u.hostname)) {
      refused.push(u.hostname);
      return Promise.reject(new TypeError('refused by the check'));
    }
    asked.add(((init?.headers as Record<string, string>)?.['X-Path'] ?? u.pathname).split('?')[0]);
    return real(to as string, init);
  };
  Object.defineProperty(globalThis, 'fetch', { value: guard, configurable: true, writable: true });
}
