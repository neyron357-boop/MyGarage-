import { live, setMe } from './live';
import { installed, isIos } from './link';
import { answer, type Me } from './net';

/*
 * Notifications of the owner's app (v1.109). An iPhone gives them only to an app on its Home Screen, only on a tap; the permission given,
 * the subscription is looked at each time the app opens: one lost (it happens without a word) is made again.
 */

export type PushState = 'on' | 'can' | 'denied' | 'install' | 'none';

export function pushState(): PushState {
  const s = live();
  if (isIos() && !installed()) return 'install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'none';
  if (Notification.permission === 'denied') return 'denied';
  return Notification.permission === 'granted' && s.me?.on ? 'on' : 'can';
}

const bytes = (s: string) => {
  const raw = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

export async function registerWorker() {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' });
    void reg.update().catch(() => undefined);
  } catch {
    // without it the app works, only not without the internet
  }
}

async function subscribe(hello: boolean): Promise<Me | undefined> {
  const s = live();
  if (!s.key || !s.push) return undefined;
  // (its files did not all come the first time, the internet being weak: asked again — and not waited for without end)
  await registerWorker();
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, no) => setTimeout(() => no(new Error('no worker')), 20_000))]);
  let sub = await reg.pushManager.getSubscription();
  const key = bytes(s.push);
  const same = (a: ArrayBuffer | null | undefined) => !!a && new Uint8Array(a).every((x, i) => x === key[i]);
  if (sub && !same(sub.options.applicationServerKey)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { me } = await answer(s.key, { do: 'sub', sub: sub.toJSON(), ...(hello ? { hello: 1 } : {}) });
  setMe(me);
  return me;
}

/** Straight from his tap: the permission is asked first, nothing before it (an iPhone asks only in the tap itself). */
export async function turnOn(): Promise<'on' | 'denied' | 'failed'> {
  const said = await Notification.requestPermission();
  if (said !== 'granted') return 'denied';
  try {
    if ((await subscribe(true))?.mode === 'off') await setMode('all');
    return live().me?.on ? 'on' : 'failed';
  } catch {
    return 'failed';
  }
}

let checked = false;
let checking = false;
/** Allowed before: still there, and the server has it — looked at when the app opens, and whenever the server says it has none (another link pasted, taken off the garage's list). */
export async function checkPush() {
  if (checking || (checked && live().me?.on) || !('Notification' in window) || Notification.permission !== 'granted' || !live().push || !('serviceWorker' in navigator)) return;
  checking = true;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return;
    const sub = await reg.pushManager.getSubscription();
    if (!sub || !live().me?.on) await subscribe(false);
    checked = true;
  } catch {
    checked = false;
  } finally {
    checking = false;
  }
}

export async function setMode(mode: Me['mode']) {
  const s = live();
  if (!s.key) return;
  const was = s.me;
  setMe({ mode, on: s.me?.on ?? false });
  try {
    setMe((await answer(s.key, { do: 'set', mode })).me);
  } catch {
    setMe(was);
    throw new Error('not saved');
  }
}

/** On his screen: nothing is unread on the icon. */
export const clearBadge = () => void (navigator as { clearAppBadge?: () => Promise<void> }).clearAppBadge?.().catch(() => undefined);
