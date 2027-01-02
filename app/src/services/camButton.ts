import { newPress, PRESS_SECONDS } from '../domain/camSignal';
import { uid } from '../db/db';
import { syncConfig } from './sync/config';
import { RELAY } from './sync/relay';

/*
 * The camera from the iPhone's Lock Screen (v1.121, the owner: «кнопка, которая по нажатию сразу открывает камеру в самом приложении…
 * для оформления заказа»; «но открывается главный экран приложения, не сразу камера»). The button is a shortcut of Apple's «Команды»
 * with two steps: «Получить содержимое URL» — a word left on the public relay (ntfy.sh, where the server leaves its address too) under
 * this phone's own name; «Открыть URL» — the app. The app, opened or brought back, looks there; a press of the last minute, not
 * answered yet, opens the camera. The word says nothing (no data goes out), the name is random; who learnt it could only open the
 * camera on the app's next start. Set on this phone only (localStorage): off — the relay is not asked at all.
 */

const KEY = 'mygarage.camButton';
const OFF = 'mygarage.camButton.off';
const ANSWERED = 'mygarage.camButton.answered';
const EVENT = 'mygarage:camButton';

const read = (k: string): string => {
  try {
    return localStorage.getItem(k) ?? '';
  } catch {
    return '';
  }
};
const write = (k: string, v: string | null) => {
  try {
    if (v === null) localStorage.removeItem(k);
    else localStorage.setItem(k, v);
  } catch {
    // a refused storage: no button on this device
  }
};

/** The button is set up on this phone. */
export const camButtonOn = (): boolean => camButtonCan() && !!read(KEY) && !read(OFF);
/** With the commercial server the public relay is never asked: no such button there. */
export const camButtonCan = (): boolean => !syncConfig()?.cloud;

/** Turned on, or off. Off keeps its name on the relay: on again, the shortcut made before works as it is. */
export function setCamButton(on: boolean): void {
  if (on) {
    if (!read(KEY)) write(KEY, `mgcam-${uid().replace(/-/g, '')}`);
    write(OFF, null);
  } else write(OFF, '1');
  window.dispatchEvent(new Event(EVENT));
}

export function subscribeCamButton(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

/** What the shortcut's first step asks (a plain GET leaves the word). The button turned on — its name is made with it. */
export function camButtonSignal(): string {
  if (!camButtonOn()) setCamButton(true);
  return `${RELAY}/${read(KEY)}/trigger`;
}

/** What the shortcut's second step opens: the app on the home screen, not Safari. */
export const camButtonApp = (): string => `webapp://${location.origin}${location.pathname}`;

async function ask(): Promise<string> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 5000);
  try {
    const res = await fetch(`${RELAY}/${read(KEY)}/json?poll=1&since=${PRESS_SECONDS}s`, { signal: ctl.signal, cache: 'no-store' });
    return res.ok ? await res.text() : '';
  } catch {
    // no net yet (the phone just woke): the next look
    return '';
  } finally {
    clearTimeout(timer);
  }
}

/** Looked at once, and twice more: the net wakes after the phone, and the relay may keep a word a moment late. */
const LOOKS = [0, 900, 1800];

/**
 * From now on: the app opened, or back in front — was it the button? `open` — the camera. A finger on the screen first: the person is
 * at something already, the press is taken as answered and nothing opens.
 */
export function watchCamButton(open: () => void): () => void {
  let turn = 0;
  const look = async () => {
    const mine = ++turn;
    if (!camButtonOn()) return;
    let busy = false;
    const touch = () => (busy = true);
    window.addEventListener('pointerdown', touch, true);
    try {
      for (const wait of LOOKS) {
        if (wait) await new Promise((r) => setTimeout(r, wait));
        if (mine !== turn || document.hidden) return;
        const press = newPress(await ask(), read(ANSWERED));
        if (mine !== turn || document.hidden) return;
        if (!press) continue;
        write(ANSWERED, press);
        if (!busy) open();
        return;
      }
    } finally {
      window.removeEventListener('pointerdown', touch, true);
    }
  };
  const onVis = () => {
    if (!document.hidden) void look();
  };
  document.addEventListener('visibilitychange', onVis);
  void look();
  return () => {
    turn++;
    document.removeEventListener('visibilitychange', onVis);
  };
}
