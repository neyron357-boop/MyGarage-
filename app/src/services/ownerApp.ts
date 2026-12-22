import { callJson, SyncError } from './sync/api';
import { syncConfig } from './sync/config';

/*
 * The owner's money app, as the manager sees it (v1.109): its link — made once, sent, turned off, made anew — and the phones it is on.
 * The app itself, its money and its notifications are made by the garage's server (server/src/owner.mjs) from the records; nothing is
 * kept here: the link is the server's, asked each time.
 */

export interface OwnerCopy {
  id: string;
  /** «iPhone», «Android», «Windows»… */
  name: string;
  /** On the Home Screen — an app; else a page in a browser. */
  app: boolean;
  push: boolean;
  at: string;
  seenAt: string;
}
export interface OwnerAppState {
  link: { key: string; at: string; off: boolean } | null;
  page: string;
  copies: OwnerCopy[];
}
type Do = { do: 'make'; again?: boolean } | { do: 'off' } | { do: 'on' } | { do: 'drop' | 'keep'; id: string };

type Transport = (what?: Do) => Promise<OwnerAppState>;
let transport: Transport | undefined;
/** The server played by a test (and by the browser scenario). */
export function setOwnerTransport(t: Transport | undefined) {
  transport = t;
}

export const ownerAppOn = (): boolean => !!transport || !!syncConfig();

export async function ownerApp(what?: Do): Promise<OwnerAppState> {
  if (transport) return transport(what);
  const cfg = syncConfig();
  if (!cfg) throw new SyncError(0, 'no server');
  return callJson<OwnerAppState>(cfg, '/api/owner', what ? { method: 'POST', body: what, timeout: 20_000 } : { timeout: 20_000 });
}

/** The link as it is sent: the key after «#» — the site it opens never sees it. */
export const ownerUrl = (s: OwnerAppState): string => (s.link ? `${s.page}#${s.link.key}` : '');
