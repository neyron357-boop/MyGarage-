import { useSyncExternalStore } from 'react';

/*
 * The PC's menu a strip of its icons everywhere (v1.88, the owner's note #68 on WhatsApp's strip: «оставить такой бар везде,
 * свернутый по умолчанию»): the strip by default, opened to its words by its own button at the foot — on this computer
 * (`mygarage.deskSide`), not the garage's data. WhatsApp's chats keep the strip whatever was chosen (v1.57, v1.60.1: no wide
 * menu over the chats).
 */

const KEY = 'mygarage.deskSide';
const listeners = new Set<() => void>();

function read(): boolean {
  try {
    return localStorage.getItem(KEY) === 'open';
  } catch {
    return false;
  }
}

let open = read();

/** The menu opened to its words (by its button) — else the strip. */
export function deskSideOpen(): boolean {
  return open;
}

export function setDeskSideOpen(next: boolean): void {
  open = next;
  try {
    if (next) localStorage.setItem(KEY, 'open');
    else localStorage.removeItem(KEY);
  } catch {
    // a private window: for this visit only
  }
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY) return;
    open = read();
    l();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener('storage', onStorage);
  };
}

export function useDeskSideOpen(): boolean {
  return useSyncExternalStore(subscribe, deskSideOpen, () => false);
}
