import { Kbd, Menu, Modal, Text } from '@mantine/core';
import { useHotkeys, type HotkeyItem } from '@mantine/hooks';
import type { Icon } from '@tabler/icons-react';
import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { DeskTabContext, deskTabs } from './deskTabs';
import { useLocation, useNavigate } from 'react-router-dom';

/*
 * The computer (v0.41): the PC's own layout and keys. Everything here runs in the PC shell only (`DesktopShell` in
 * App.tsx); every style of it is under `html.desk` (styles.css, «Desk»), which the phone never has — the phone does
 * not change by a pixel.
 */

/**
 * Inside the PC shell (provided by `DesktopShell`): a shared component that has something of the computer's own (a
 * row's swipes as buttons under the mouse) asks this — no media query per row; the phone's shell never provides it.
 */
export const DeskContext = createContext(false);
export const useDesk = () => useContext(DeskContext);

/**
 * Two jobs side by side on a PC (v0.80, the owner: «создать новый другой заказ, не переходя в другой экран — справа
 * новая вкладка, чтобы в одном экране видел оба заказа и управлял»): the window's screen is the main pane, the job beside
 * it — the side pane with its own history. A screen in a pane asks which it is in; outside the two — null.
 */
/** `main` and `side` — the window's screen and the one beside it; a tab of its own (v0.89) — its id. */
export type DeskPaneId = string;
export interface DeskPaneInfo {
  id: DeskPaneId;
  /** «Назад» of a screen in the pane: a step back in its own history; at its first screen it closes the pane. */
  back?: () => void;
  /** At the pane's first screen: «Назад» closes it (an × then). */
  closes?: boolean;
  /** The tab's second screen (v1.43: every tab may have one) — its title is not the tab's. */
  side?: boolean;
  /**
   * The job at the right of the board's list (v1.125, features/board/BoardSplit.tsx): no bar of its own, a head, its lines and a
   * foot; `open` — the same job as a screen of its own in this window, `choose` — another job in its place (a copy just made).
   */
  panel?: { open: () => void; choose: (id: string) => void };
}
export const DeskPaneContext = createContext<DeskPaneInfo | null>(null);
export const useDeskPane = () => useContext(DeskPaneContext);
/** The pane last clicked or typed in: its screen's keys (1 · 2 · 3) are the ones that act. */
let activePane: DeskPaneId = 'main';
export const setActivePane = (id: DeskPaneId) => {
  activePane = id;
};
/** The pane last clicked (a screen's own keys — WhatsApp's, v1.57 — act only there). */
export const activePaneId = () => activePane;

/** Marks the document as the PC's while the PC shell is on (before the first paint: no frame without its layout). */
export function useDeskShell() {
  useLayoutEffect(() => {
    document.documentElement.classList.add('desk');
    return () => document.documentElement.classList.remove('desk');
  }, []);
}

/**
 * A sideways row of chips or tabs (car makes, suppliers, the steps) scrolls with the mouse's wheel on a PC: an ordinary
 * wheel only goes up and down, and the chips past the edge could not be reached. At the row's end the wheel scrolls
 * the page again. Any sideways row of chips — `.fade-row` too (v1.40.4, feedback #36: «в пк я не могу скролить рабочие
 * чаты» — WhatsApp's own chats over the folders, a `.fade-row` but not a `.chip-row`, did not move), if it scrolls sideways.
 */
export function useDeskWheel() {
  useLayoutEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const row = (e.target as Element | null)?.closest?.<HTMLElement>('.chip-row:not(.wrap), .scroll-tabs, .fade-row');
      if (!row || row.scrollWidth <= row.clientWidth + 1) return;
      const ox = getComputedStyle(row).overflowX;
      if (ox !== 'auto' && ox !== 'scroll') return;
      const dy = e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY;
      const max = row.scrollWidth - row.clientWidth;
      if ((dy > 0 && row.scrollLeft >= max - 1) || (dy < 0 && row.scrollLeft <= 0)) return;
      e.preventDefault();
      row.scrollLeft = Math.max(0, Math.min(max, row.scrollLeft + dy));
    };
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => window.removeEventListener('wheel', onWheel);
  }, []);
}

/**
 * Which screen is open, for the PC's widths (`.page-shell[data-page]` in styles.css): the board takes the whole
 * window, a job two columns, the lists their tables, a form a readable column.
 */
export function deskPage(pathname: string): string {
  // (Two jobs side by side — 'twin' — is decided by the shell: the address's `side`, see App.tsx.)
  const seg = pathname.split('/').filter(Boolean);
  if (!seg.length) return 'board';
  if (seg[0] === 'orders') return seg[1] === 'new' ? 'new' : seg[2] === 'claim' || seg[2] === 'suppliers' ? seg[2] : 'job';
  return seg[1] ? `${seg[0]}-one` : seg[0];
}

/**
 * The screen an address is, for the PC's shell (its key — a new key, a new screen made from nothing). WhatsApp's list and
 * its chats are one screen (v0.89, the owner: «каждый раз, когда переключаю чат… эта панель обновляется, как будто заново
 * отрисовывается»): choosing another chat changes the address, the list beside it stays as it is — its place, its pictures.
 */
export function deskScreenKey(pathname: string): string {
  return /^\/whatsapp(\/chat\/[^/]+)?\/?$/.test(pathname) ? '/whatsapp' : pathname;
}

/**
 * Is a sheet, a dialog or a menu open? Keys of the page wait while one is (they would act behind it). A closed modal
 * keeps its root in the page; an open one has its content (as `ui/escapeTop.ts` finds the top one). v1.43: a layer of its
 * own over the window (a photo, a video, a PDF, the Job card, the camera) too — Backspace and ← → are its, not the page's.
 */
export const sheetOpen = () => !!document.querySelector('.mantine-Modal-content, .mantine-Menu-dropdown, .mantine-Popover-dropdown, [aria-modal="true"]');

/**
 * What ← → act on themselves (v1.43): a field, a slider, a list of choices, a player, the line between the two screens.
 * Over anything else ← → go to the tab beside (App.tsx `useTabArrows`).
 */
export const OWN_ARROWS =
  'input, textarea, select, [contenteditable]:not([contenteditable="false"]), video, audio, [role="slider"], [role="separator"], [role="listbox"], [role="option"], [role="menu"], [role="menuitem"], [role="radiogroup"], [role="radio"], [role="grid"], [role="tree"], [role="combobox"], [role="spinbutton"], [role="tablist"]:not(.desk-tabs)';

/**
 * Keys on a PC: what the hand on the keyboard reaches without the mouse. Not in a field (Mantine skips inputs),
 * not while a sheet is open. Letters by their place on the keyboard: N is N in the Russian layout too.
 */
export function useDeskHotkeys(keys: [string, () => void][], enabled = true) {
  // Two jobs side by side (v0.80): a screen's keys act in the pane last clicked only — not in both jobs at once.
  const pane = useContext(DeskPaneContext)?.id;
  // The PC's tabs (v0.89): a screen's keys act only while its tab is in front.
  const tab = useContext(DeskTabContext);
  const items: HotkeyItem[] = enabled
    ? keys.map(([key, fn]) => [
        key,
        () => {
          if (tab !== deskTabs().active) return;
          if (pane && pane !== activePane) return;
          // A job shown to its customer (v0.67): the keys do nothing — no new job, no search over the lock.
          if (!sheetOpen() && !document.documentElement.hasAttribute('data-client-lock')) fn();
        },
        // Letters and signs by their place (KeyN, Slash — the same keys in the Russian layout); digits by what they
        // type (a digit is a digit in every layout, and Mantine names their places Digit1…).
        { preventDefault: true, usePhysicalKeys: !/\d$/.test(key) },
      ])
    : [];
  useHotkeys(items);
}

/** The key that goes with a letter, as this computer's keyboard names it (v0.72): ⌘ on a Mac, Ctrl elsewhere. */
export const MOD_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform) ? '⌘' : 'Ctrl';

/** The PC's own keys, everywhere: a new job, the search, this list («?»). */
export function DeskKeys() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [help, setHelp] = useState(false);
  useDeskHotkeys([
    ['n', () => pathname !== '/orders/new' && navigate('/orders/new')],
    ['shift+/', () => setHelp(true)],
  ]);
  const rows: [ReactNode, string][] = [
    [<Kbd key="n">N</Kbd>, t('nav.newOrder')],
    [
      <>
        <Kbd>/</Kbd> {t('desk.keyOr')} <Kbd>{MOD_KEY}</Kbd>+<Kbd>K</Kbd>
      </>,
      t('nav.search'),
    ],
    [
      <>
        <Kbd>1</Kbd> <Kbd>2</Kbd> <Kbd>3</Kbd> <Kbd>4</Kbd>
      </>,
      t('desk.keyLines'),
    ],
    [<Kbd key="esc">Esc</Kbd>, t('desk.keyClose')],
    // v1.43 (the owner's notes #37, #38): Backspace — «Назад»; ← → — the tab beside.
    [<Kbd key="bs">Backspace</Kbd>, t('common.back')],
    [
      <>
        <Kbd>←</Kbd> <Kbd>→</Kbd>
      </>,
      t('desk.keyTabs'),
    ],
    // v1.125: the board's list with the job beside it.
    [
      <>
        <Kbd>↑</Kbd> <Kbd>↓</Kbd>
      </>,
      t('desk.keyCars'),
    ],
    // v1.70 (PC audit М1): two keys that work and were not in the list.
    [
      <>
        <Kbd>{MOD_KEY}</Kbd>+<Kbd>Shift</Kbd>+<Kbd>←</Kbd> <Kbd>→</Kbd>
      </>,
      t('desk.keyMoveTab'),
    ],
    [
      <>
        <Kbd>{MOD_KEY}</Kbd>+<Kbd>Z</Kbd>
      </>,
      t('desk.keyUndo'),
    ],
    [<Kbd key="q">?</Kbd>, t('desk.keys')],
  ];
  // On the chats (v1.57, WhatsApp audit К4): WhatsApp Web's own keys, which these screens keep (features/whatsapp/waKeys.ts).
  const wa: [ReactNode, string][] = /^\/whatsapp(\/chat\/|\/?$)/.test(pathname)
    ? [
        [
          <>
            <Kbd>{MOD_KEY}</Kbd>+<Kbd>Alt</Kbd>+<Kbd>/</Kbd> {t('desk.keyOr')} <Kbd>/</Kbd>
          </>,
          t('wa.keys.search'),
        ],
        [
          <>
            <Kbd>Alt</Kbd>+<Kbd>↑</Kbd> <Kbd>↓</Kbd>
          </>,
          t('wa.keys.chats'),
        ],
        [
          <>
            <Kbd>{MOD_KEY}</Kbd>+<Kbd>Alt</Kbd>+<Kbd>N</Kbd>
          </>,
          t('wa.newChat'),
        ],
        [
          <>
            <Kbd>{MOD_KEY}</Kbd>+<Kbd>Shift</Kbd>+<Kbd>U</Kbd>
          </>,
          t('wa.keys.unread'),
        ],
        [
          <>
            <Kbd>{MOD_KEY}</Kbd>+<Kbd>Shift</Kbd>+<Kbd>F</Kbd>
          </>,
          t('wa.pane.search'),
        ],
        [<Kbd key="esc">Esc</Kbd>, t('wa.keys.esc')],
        [<Kbd key="a">A…</Kbd>, t('wa.keys.type')],
      ]
    : [];
  return (
    // (Asked for by a key: it is there at once — what the keyboard opens does not travel.)
    <Modal opened={help} onClose={() => setHelp(false)} title={t('desk.keys')} size="sm" transitionProps={{ duration: 0 }}>
      <div className="desk-keys">
        {/* On the chats N, Backspace and ← → are WhatsApp's (a letter goes into the message) — not listed as the app's. */}
        {(wa.length ? rows.filter(([, label]) => label !== t('nav.newOrder') && label !== t('common.back') && label !== t('desk.keyTabs') && label !== t('desk.keyCars')) : rows).map(([k, label]) => (
          <div key={label} className="desk-keys-row">
            <span className="desk-keys-k">{k}</span>
            <Text span size="sm">
              {label}
            </Text>
          </div>
        ))}
        {wa.length > 0 && <div className="desk-keys-group">WhatsApp</div>}
        {wa.map(([k, label]) => (
          <div key={`wa-${label}`} className="desk-keys-row">
            <span className="desk-keys-k">{k}</span>
            <Text span size="sm">
              {label}
            </Text>
          </div>
        ))}
      </div>
    </Modal>
  );
}

/**
 * Two columns on a wide PC: `side` (the card of a customer, a car) beside `main` (what it has: cars, visits, money) —
 * desk.css `.desk-split`. On a phone (`desk` false) the two one after the other, as they always were: no element of
 * its own, the page exactly as before.
 */
export function DeskSplit({ desk, side, main, className }: { desk: boolean; side: ReactNode; main: ReactNode; className?: string }) {
  if (!desk)
    return (
      <>
        {side}
        {main}
      </>
    );
  return (
    <div className={className ? `desk-split ${className}` : 'desk-split'}>
      <div className="desk-split-side">{side}</div>
      <div className="desk-split-main">{main}</div>
    </div>
  );
}

export interface DeskMenuItem {
  key: string;
  label: string;
  icon?: Icon;
  color?: string;
  onClick: () => void;
  /** A line above it (the destructive ones, apart). */
  divided?: boolean;
  /** It opens another screen: a phone's menu over a row takes its own step of the history back first (features/whatsapp/FocusMenu.tsx). */
  leaves?: boolean;
}

/**
 * A right click's menu on a PC, where the mouse is (as a desktop app shows it), not a sheet in the middle. `at` —
 * the point of the click; null — closed (nothing is in the page then: a list's rows keep their neighbours). It lives
 * in the body, so a row's list never gets an element between its rows.
 */
export function DeskMenu({ at, items, onClose, label, width = 240 }: { at: { x: number; y: number } | null; items: DeskMenuItem[]; onClose: () => void; label?: string; width?: number }) {
  if (!at) return null;
  return createPortal(
    // (No fade: a right click's menu is there at once, as the system's own.)
    <Menu opened onChange={(o) => !o && onClose()} position="bottom-start" offset={2} width={width} withinPortal closeOnItemClick returnFocus={false} transitionProps={{ duration: 0 }}>
      <Menu.Target>
        <span aria-hidden className="desk-menu-anchor" style={{ left: at.x, top: at.y }} />
      </Menu.Target>
      <Menu.Dropdown aria-label={label}>
        {items.map((it) => [
          it.divided ? <Menu.Divider key={`${it.key}-d`} /> : null,
          <Menu.Item key={it.key} color={it.color} leftSection={it.icon ? <it.icon size={18} stroke={1.9} /> : undefined} onClick={it.onClick}>
            {it.label}
          </Menu.Item>,
        ])}
      </Menu.Dropdown>
    </Menu>,
    document.body,
  );
}
