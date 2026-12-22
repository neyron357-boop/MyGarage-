import { useSyncExternalStore } from 'react';
import { DESK_FOLDERS, type DeskFolder } from '../domain/whatsapp';

/*
 * The order of WhatsApp's tabs as this device's owner put them (v1.108, his note №111: «нажатие и удерживание на вкладки — можно менять
 * местами, перетаскивать»): kept on the device, as the board's view. The first one is the tab the chats open on.
 */

const KEY = 'mygarage.waTabs';

/** The kept order made whole: a tab it does not know — in its usual place at the end, one that is no more — out. */
export function orderFolders(kept: unknown): DeskFolder[] {
  const known = (Array.isArray(kept) ? kept : []).filter((x, i, all): x is DeskFolder => DESK_FOLDERS.includes(x as DeskFolder) && all.indexOf(x) === i);
  return [...known, ...DESK_FOLDERS.filter((f) => !known.includes(f))];
}

let order: DeskFolder[] | undefined;
const listeners = new Set<() => void>();

export function waFolders(): DeskFolder[] {
  if (!order) {
    let kept: unknown;
    try {
      kept = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    } catch {
      kept = null;
    }
    order = orderFolders(kept);
  }
  return order;
}

export function setWaFolders(next: string[]): void {
  order = orderFolders(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(order));
  } catch {
    // (kept while the app is open)
  }
  listeners.forEach((f) => f());
}

export function useWaFolders(): DeskFolder[] {
  return useSyncExternalStore((f) => {
    listeners.add(f);
    return () => listeners.delete(f);
  }, waFolders);
}
