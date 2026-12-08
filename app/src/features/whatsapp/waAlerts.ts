/**
 * A new message, said on a PC (v1.58.2, the WhatsApp audit М2: «заголовок вкладки и значок не говорят о непрочитанных; нет
 * звука и уведомления рабочего стола»): «(3) …» before the window's title and a green dot on its icon; a short sound and a
 * Windows notification — only of a customer's or a supplier's message, only while the window is not in front («новости, а не
 * состояния», v0.97). On this computer only (`mygarage.waDesk.alerts`); the notification — after the person allowed it.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { chatPath, chatRole, kindOf, type WaMessage, type Who } from '../../domain/whatsapp';
import { loadChatRoles, loadPeople, onWaIncoming, waUnread } from '../../services/whatsapp';
import { openRoute } from '../../ui/openRoute';
import { waPing } from '../../ui/sound';
import { useWaSel } from '../../ui/waSel';
import { setTitleCount } from '../../ui/windowTitle';

/* ---------- The window's icon ---------- */

let count = 0;

let iconHref: string | null = null;
let iconDot: string | null = null;
function drawDot(on: boolean) {
  const link = document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
  if (!link) return;
  if (iconHref === null) iconHref = link.href;
  if (!on) {
    if (link.href !== iconHref) link.href = iconHref;
    return;
  }
  if (iconDot) {
    link.href = iconDot;
    return;
  }
  const img = new Image();
  img.onload = () => {
    try {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      if (!g) return;
      g.drawImage(img, 0, 0, 64, 64);
      g.beginPath();
      g.arc(50, 14, 13, 0, Math.PI * 2);
      g.fillStyle = '#25d366';
      g.fill();
      g.lineWidth = 3;
      g.strokeStyle = '#ffffff';
      g.stroke();
      iconDot = c.toDataURL('image/png');
      if (count > 0) link.href = iconDot;
    } catch {
      // the title says it alone
    }
  };
  img.src = iconHref;
}

/* ---------- The person's choice on this computer ---------- */

const KEY = 'mygarage.waDesk.alerts';
export interface WaAlerts {
  sound: boolean;
  notice: boolean;
}
function readAlerts(): WaAlerts {
  try {
    const got = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '{}') as Partial<WaAlerts>;
    return { sound: got.sound !== false, notice: !!got.notice };
  } catch {
    return { sound: true, notice: false };
  }
}
let alerts = readAlerts();
const subs = new Set<() => void>();
export function setWaAlerts(next: Partial<WaAlerts>) {
  alerts = { ...alerts, ...next };
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(alerts));
  } catch {
    // for this session
  }
  subs.forEach((f) => f());
}
export function useWaAlerts(): WaAlerts {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => alerts,
  );
}
/** Windows notifications switched on — asked of the browser in the click itself (it allows it only so). */
export async function allowWaNotices(): Promise<boolean> {
  if (typeof Notification === 'undefined') return false;
  const ok = Notification.permission === 'granted' || (await Notification.requestPermission()) === 'granted';
  setWaAlerts({ notice: ok });
  return ok;
}

/* ---------- What comes ---------- */

let people: Map<string, Who> | null = null;
let peopleAt = 0;
let roles: Awaited<ReturnType<typeof loadChatRoles>> | null = null;
async function whose(m: WaMessage): Promise<'customer' | 'supplier' | undefined> {
  if (!people || !roles || Date.now() - peopleAt > 10 * 60_000) {
    [people, roles] = await Promise.all([loadPeople(), loadChatRoles()]);
    peopleAt = Date.now();
  }
  const role = chatRole({ id: m.chat, phone: m.chat.endsWith('@c.us') ? m.chat.split('@')[0] : '', group: m.chat.endsWith('@g.us') }, people, roles);
  return role === 'customer' ? 'customer' : role === 'supplier' || role === 'service' ? 'supplier' : undefined;
}
const away = () => document.visibilityState !== 'visible' || !document.hasFocus();

function nameOf(m: WaMessage, who: Who | undefined): string {
  return who?.name || m.from?.name || (m.chat.endsWith('@c.us') ? `+${m.chat.split('@')[0]}` : 'WhatsApp');
}

/** On a PC's shell: the count in the title and on the icon, a sound and a notification of what is news. */
export function useWaDeskAlerts(t: (key: string) => string) {
  const n = useWaSel(waUnread);
  useEffect(() => {
    count = n;
    setTitleCount(n);
    drawDot(n > 0);
  }, [n]);
  useEffect(
    () => () => {
      count = 0;
      setTitleCount(0);
      drawDot(false);
    },
    [],
  );
  useEffect(
    () =>
      onWaIncoming((m) => {
        if (!away() || m.me) return;
        const a = alerts;
        if (!a.sound && !a.notice) return;
        void whose(m).then((role) => {
          if (!role) return;
          if (a.sound) waPing();
          if (a.notice && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            const who = people?.get(m.chat.split('@')[0]);
            try {
              const note = new Notification(nameOf(m, who), { body: (m.text || t(`wa.kind.${kindOf(m.type)}`)).slice(0, 160), tag: `wa:${m.chat}`, silent: true });
              note.onclick = () => {
                window.focus();
                openRoute(chatPath(m.chat));
                note.close();
              };
            } catch {
              // the sound said it
            }
          }
        });
      }),
    [t],
  );
}
