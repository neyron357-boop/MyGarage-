import { useContext, useEffect, useRef } from 'react';
import { activePaneId, DeskPaneContext, sheetOpen } from '../../ui/desk';
import { DeskTabContext, deskTabs } from '../../ui/deskTabs';

/*
 * WhatsApp's keys on a PC (v1.57, the WhatsApp audit 08/12, package 3 — the owner: «столько лет привык к ватсап веб»): the keys
 * of WhatsApp Web on the screen of the garage's chats, in front of the app's own.
 *
 * - Alt+↑ / Alt+↓ (and Ctrl+Alt+Shift+[ / ]) — the chat above / below in the list as it is shown;
 * - Ctrl+Alt+/ and / — the chats' search; in it ↑ ↓ — the chats found, Enter — to the message field, Esc — cleared;
 * - Ctrl+Alt+N — a new chat; Ctrl+Shift+U — the open chat marked unread (and closed, as the mark waits for it);
 * - Esc by steps: the answer being written, then the chat itself;
 * - a letter typed outside a field — into the message field (no chat open: into the search), never the app's N;
 * - ← → and Backspace outside a field do nothing here (they went to the tab beside, back out of WhatsApp).
 *
 * One listener on the window in its capture phase: it is first, and a key it takes goes nowhere else (Mantine's hotkeys and
 * the tabs' arrows listen on the document). Only in the tab in front and the half last clicked, never under a sheet.
 */

/** What the screen shows now — the list's rows in order, the search field — kept by the list as it draws. */
export const waDeskList = { ids: [] as string[], search: null as HTMLInputElement | null, setQuery: (_: string) => {} };

const FIELD = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
/** What ← → move themselves: the line between the list and the chat, a menu, a slider. */
const OWN_KEYS = '[role="separator"], [role="slider"], [role="menu"], [role="menuitem"], [role="listbox"], [role="option"], video, audio';

export interface WaKeyActions {
  /** The chat open now (undefined — none). */
  chat: () => string | undefined;
  open: (id: string) => void;
  close: () => void;
  newChat: () => void;
  markUnread: (id: string) => void;
  /** Ctrl+Shift+F — the chat's own search in the panel beside it (v1.58.1, П1). */
  searchChat?: () => void;
  /** Esc: the panel beside the chat closed first (v1.58.1) — `true` when there was one. */
  closeSide?: () => boolean;
}

/** The step from the open chat: `dir` 1 — the one below, −1 — above; none open — the first (or the last). */
export function stepChat(ids: string[], open: string | undefined, dir: 1 | -1): string | undefined {
  if (!ids.length) return undefined;
  const at = open ? ids.indexOf(open) : -1;
  if (at < 0) return dir === 1 ? ids[0] : ids[ids.length - 1];
  return ids[Math.min(ids.length - 1, Math.max(0, at + dir))];
}

const field = () => document.querySelector<HTMLTextAreaElement>('.wa-desk [data-wa-field]');

export function useWaDeskKeys(on: boolean, actions: WaKeyActions) {
  const pane = useContext(DeskPaneContext)?.id;
  const tab = useContext(DeskTabContext);
  const act = useRef(actions);
  act.current = actions;
  useEffect(() => {
    if (!on) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (tab !== deskTabs().active) return;
      if (pane && pane !== activePaneId()) return;
      if (sheetOpen() || document.documentElement.hasAttribute('data-client-lock')) return;
      const a = act.current;
      const target = e.target instanceof HTMLElement ? e.target : null;
      const inField = !!target?.closest(FIELD);
      const inSearch = !!target && target === waDeskList.search;
      const take = () => {
        e.preventDefault();
        e.stopImmediatePropagation();
      };
      const go = (dir: 1 | -1) => {
        const next = stepChat(waDeskList.ids, a.chat(), dir);
        if (next && next !== a.chat()) a.open(next);
      };
      const mods = e.ctrlKey || e.metaKey || e.altKey;
      // The chat above / below — from anywhere, the message field too.
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        take();
        go(e.key === 'ArrowDown' ? 1 : -1);
        return;
      }
      if (e.ctrlKey && e.altKey && e.shiftKey && (e.code === 'BracketRight' || e.code === 'BracketLeft')) {
        take();
        go(e.code === 'BracketRight' ? 1 : -1);
        return;
      }
      // The search: Ctrl+Alt+/ anywhere, / outside a field.
      if ((e.ctrlKey && e.altKey && e.code === 'Slash') || (!mods && !inField && e.code === 'Slash' && !e.shiftKey)) {
        take();
        waDeskList.search?.focus();
        waDeskList.search?.select();
        return;
      }
      if (e.ctrlKey && e.altKey && !e.shiftKey && e.code === 'KeyN') {
        take();
        a.newChat();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyF' && a.searchChat && a.chat()) {
        take();
        a.searchChat();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === 'KeyU') {
        const id = a.chat();
        if (!id) return;
        take();
        a.markUnread(id);
        return;
      }
      if (inSearch && !mods) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          take();
          go(e.key === 'ArrowDown' ? 1 : -1);
          return;
        }
        if (e.key === 'Enter') {
          take();
          if (!a.chat() && waDeskList.ids[0]) a.open(waDeskList.ids[0]);
          else field()?.focus();
          return;
        }
        if (e.key === 'Escape') {
          take();
          if (waDeskList.search?.value) waDeskList.setQuery('');
          else waDeskList.search?.blur();
          return;
        }
      }
      if (e.key === 'Escape' && !mods) {
        // v1.58.2: what is open over the field goes first — the emoji panel, an edit, picked messages, then an answer.
        const x =
          document.querySelector<HTMLButtonElement>('.wa-desk [data-wa-emoji][aria-expanded="true"]') ??
          document.querySelector<HTMLButtonElement>('.wa-desk [data-wa-edit-x]') ??
          document.querySelector<HTMLButtonElement>('.wa-desk [data-wa-select-x]') ??
          document.querySelector<HTMLButtonElement>('.wa-desk [data-wa-reply-x]');
        if (x) {
          take();
          x.click();
          field()?.focus();
          return;
        }
        if (a.closeSide?.()) {
          take();
          return;
        }
        if (a.chat()) {
          take();
          a.close();
        }
        return;
      }
      if (inField || mods) return;
      // «?» — the list of keys (ui/desk.tsx DeskKeys), these among them.
      if (e.code === 'Slash' && e.shiftKey) return;
      // ← → and Backspace: nothing leaves the chats by a key that edits text everywhere else.
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Backspace') {
        if (target?.closest(OWN_KEYS)) return;
        e.stopImmediatePropagation();
        if (e.key === 'Backspace') e.preventDefault();
        return;
      }
      // A letter typed with no field — where WhatsApp Web puts it: the message field (none open — the search). The key is not
      // stopped from typing: the field takes the focus now, and the letter lands in it.
      if (e.key.length === 1 && e.key !== ' ' && !target?.closest(OWN_KEYS)) {
        const to = (a.chat() && field()) || waDeskList.search;
        if (!to) return;
        e.stopImmediatePropagation();
        to.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [on, pane, tab]);
}
