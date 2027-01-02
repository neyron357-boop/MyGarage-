import { useTranslation } from 'react-i18next';
import { SyncError } from '../../services/sync/api';

/** What the commercial server refused, in the app's words (the server's own are for a log). */
const CODES = ['wrong_login', 'weak_password', 'wrong_password', 'bad_login', 'login_taken', 'already_member', 'no_garage', 'signup_off', 'suspended', 'last_owner', 'forbidden', 'bad_name', 'has_login'] as const;
export function useAccountError() {
  const { t } = useTranslation();
  return (e: unknown): string => {
    const s = e instanceof SyncError ? e : null;
    const code = CODES.find((c) => c === s?.body.code);
    if (code) return t(`account.err.${code}`);
    if (s?.body.code === 'wrong_code') return t('sync.err.wrongCode');
    if (s?.status === 429) return t('account.err.too_many', { count: Math.max(1, Math.ceil((s.body.wait ?? 600) / 60)) });
    if (s?.status === 401) return t('account.again');
    if (s?.message === 'address') return t('sync.err.address');
    if (s?.status === 0 || s?.status === 503) return t('sync.err.offline');
    return t('sync.err.other', { message: (e as Error)?.message ?? String(e) });
  };
}

/** What this device is called among the team's. */
export function deviceName(): string {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad|Macintosh.*Mobile/.test(ua)) return 'iPad';
  if (/Android/.test(ua)) return 'Android';
  if (/Windows/.test(ua)) return 'Windows PC';
  if (/Mac OS X/.test(ua)) return 'Mac';
  return 'Device';
}
/** A phone (or a tablet): its data may become the garage's. */
export const isMobileDevice = (name: string) => /^(iPhone|iPad|Android)$/.test(name);
