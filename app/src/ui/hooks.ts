import type { ComboboxItem, OptionsFilter } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { useLiveQuery } from 'dexie-react-hooks';
import { IconAlertTriangle, IconCheck } from '@tabler/icons-react';
import { createElement, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { ImmutableError } from '../db/db';
import { dubaiDate, untilNextDay } from '../domain/dates';
import type { Lang } from '../domain/types';
import { AppError } from '../services/errors';
import { loadOrderBundle, seenBundle, watchSeen, type OrderBundle } from '../services/orders';
import { getSettings } from '../services/settings';
import { isDbLost, reopenForDb } from './dbLost';
import { askGarageName } from './garageAsk';
import { haptic } from './haptics';
import { actionStart, tapSettled } from './tapGuard';
import { useScreen } from './stack';

export const PHONE_QUERY = '(max-width: 48em)';

/** True on phone-sized screens (the layout switches at 768 px). */
export function usePhone(): boolean {
  return useMediaQuery(PHONE_QUERY, true, { getInitialValueInEffect: false }) ?? true;
}

export function useLang(): Lang {
  const { i18n } = useTranslation();
  return i18n.language === 'en' ? 'en' : 'ru';
}

export function useSettings() {
  return useLiveQuery(getSettings, []);
}

/** Who shows something «of today», one look at the clock for all of them. */
const dayWatchers = new Set<() => void>();
let dayTimer = 0;
const lookAtDay = () => {
  window.clearTimeout(dayTimer);
  dayTimer = window.setTimeout(lookAtDay, untilNextDay() + 50);
  for (const changed of [...dayWatchers]) changed();
};
function watchDay(changed: () => void): () => void {
  const first = !dayWatchers.size;
  dayWatchers.add(changed);
  if (first) {
    dayTimer = window.setTimeout(lookAtDay, untilNextDay() + 50);
    document.addEventListener('visibilitychange', lookAtDay);
    window.addEventListener('pageshow', lookAtDay);
    window.addEventListener('focus', lookAtDay);
  }
  return () => {
    dayWatchers.delete(changed);
    if (dayWatchers.size) return;
    window.clearTimeout(dayTimer);
    document.removeEventListener('visibilitychange', lookAtDay);
    window.removeEventListener('pageshow', lookAtDay);
    window.removeEventListener('focus', lookAtDay);
  };
}

/**
 * Today in Dubai (YYYY-MM-DD) for what stays on the screen past midnight (v1.164.1: in the morning the cash still said yesterday's «с утра» —
 * the installed app had only slept, and nothing in the base had changed). At midnight by a timer, on a phone — as the app comes back.
 */
export function useDubaiDay(): string {
  return useSyncExternalStore(watchDay, () => dubaiDate());
}

/**
 * useLiveQuery that rests while its screen is not in front (the board under a job, a job under its
 * details): nothing is read or re-rendered for a screen nobody sees. Back in front it reads again;
 * meanwhile its last result stands (and shows under the finger during the swipe back).
 *
 * `wakeAfter` (ms) — a heavy read (every past job, the search index) waits that long after the screen is
 * back in front: the way back slides on, the read follows.
 */
export function useScreenLiveQuery<T>(query: () => Promise<T> | T, deps: unknown[], wakeAfter = 0, startAfter = 0): T | undefined {
  const screen = useScreen() ?? ALWAYS_FRONT;
  // `startAfter` (v0.37): what is secondary on a screen is first read a moment after it — the screen's own reads go first.
  const [started, setStarted] = useState(!startAfter);
  useEffect(() => {
    if (started) return;
    const t = window.setTimeout(() => setStarted(true), startAfter);
    return () => window.clearTimeout(t);
  }, [started, startAfter]);
  // Renders again only when the screen comes back to the front (stepping back renders nothing).
  const wakes = useSyncExternalStore(screen.watch, screen.wakes);
  const [caught, setCaught] = useState(wakes);
  useEffect(() => {
    if (!wakeAfter || caught === wakes) return;
    const t = window.setTimeout(() => setCaught(wakes), wakeAfter);
    return () => window.clearTimeout(t);
  }, [wakeAfter, wakes, caught]);
  const turn = wakeAfter ? caught : wakes;
  const last = useRef<T | undefined>(undefined);
  // Behind another screen a change in the database runs this once more: it reads nothing (so it is
  // not run again) and keeps what it had. A screen first mounted behind (after going back) reads once.
  const live = useLiveQuery(() => (!started ? undefined : screen.front() || last.current === undefined ? query() : last.current), [turn, started, ...deps]);
  if (live !== undefined) last.current = live;
  return live ?? last.current;
}
const ALWAYS_FRONT = { front: () => true, wakes: () => 0, watch: () => () => {} };

/**
 * The job whole, as its screen shows it: what was read a moment ago (by the board, by the last visit) at once, the live read after.
 *
 * v1.65 (the deep pass over adding a line): Dexie's live query drops a read that a write came in the middle of and starts again —
 * a line added writes four or five times in a row (the line, the labour line, its place, its name, the AI's name), and the new
 * line stood off the screen until a read after the last of them finished. Now the live read only hears the job's changes and
 * reads it; every read of the job that finished — its own, a dropped one, a service's — is kept (services/orders.ts `seen`, the
 * one started last wins) and shown from there, while the screen is in front.
 *
 * `undefined` — not read yet (the screen's skeleton); `null` — read, and there is no such job (v1.66.1: deleted on this
 * device or another while its screen was open, a link to a job that is no more). v1.65 gave `undefined` for good then: the
 * deleted job's screen, kept in the stack under the next one, shimmered its skeleton forever (an animation that never ends —
 * the e2e smoke waited for it and hung, then the page crashed).
 */
export function useOrderBundle(orderId: string | undefined): OrderBundle | null | undefined {
  const screen = useScreen() ?? ALWAYS_FRONT;
  const there = useScreenLiveQuery(async () => (orderId ? ((await loadOrderBundle(orderId)) ? 1 : 0) : 0), [orderId]);
  const watch = useCallback((changed: () => void) => (orderId ? watchSeen(orderId, () => void (screen.front() && changed())) : () => {}), [orderId, screen]);
  const b = useSyncExternalStore(watch, () => (orderId ? seenBundle(orderId) : undefined));
  return b ?? (orderId && there === 0 ? null : undefined);
}

/** Translate any thrown error into a user message. */
export function useErrorText() {
  const { t } = useTranslation();
  return useCallback(
    (e: unknown): string => {
      if (e instanceof AppError) {
        const missing = (e.params?.missing as string[] | undefined)?.map((m) => t(`missing.${m}`)).join(', ');
        return t(e.code, { ...e.params, missing });
      }
      if (e instanceof ImmutableError) return t('err.immutable');
      if (e instanceof Error && e.message === 'video_too_large') return t('err.videoTooLarge');
      if (e instanceof Error && /dynamically imported module|Importing a module script failed|error loading dynamically/i.test(e.message)) return t('crash.updateText');
      return t('err.unexpected', { message: e instanceof Error ? e.message : String(e) });
    },
    [t],
  );
}

/**
 * Run an async action with a busy flag and error/success notifications.
 *
 * `exclusive`: for actions whose repeat makes a second record (a job, a payment, a debt) — while one
 * runs, another call of this hook does nothing (a double tap, Enter and a tap together). Not for hooks
 * that serve several actions or saves that overlap on purpose (a field's blur-save and the chip tapped
 * in the same touch, keystrokes): there a dropped call would lose the user's input.
 */
export function useAction({ exclusive = false }: { exclusive?: boolean } = {}) {
  const errorText = useErrorText();
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  // In flight right now: set at once, not on the next render.
  const inflight = useRef(false);
  const run = useCallback(
    async <T,>(fn: () => Promise<T>, successKey?: string): Promise<T | undefined> => {
      if (exclusive && inflight.current) return undefined;
      inflight.current = true;
      setBusy(true);
      const started = actionStart();
      try {
        const r = await fn().catch(async (e: unknown) => {
          // A paper with nobody's name on it: the name asked, and the same thing done again (ui/garageAsk.ts).
          if (e instanceof AppError && e.code === 'err.garageName' && (await askGarageName())) return fn();
          throw e;
        });
        if (successKey) notifications.show({ color: 'green', message: t(successKey), icon: createElement(IconCheck, { size: 18, stroke: 2.6 }) });
        return r;
      } catch (e) {
        console.error(e);
        // The database lost under the page (iPhone after the background, запись 08/12): open it again, no red words.
        if (isDbLost(e) && reopenForDb()) return undefined;
        notifications.show({ color: 'red', title: t('common.error'), message: errorText(e), autoClose: 7000, icon: createElement(IconAlertTriangle, { size: 18 }) });
        haptic('error');
        return undefined;
      } finally {
        inflight.current = false;
        setBusy(false);
        // The screen may change only now (a slow save): a second tap from the finger that started it is judged from here.
        tapSettled(started);
      }
    },
    [errorText, t, exclusive],
  );
  return { run, busy };
}

/**
 * Autocomplete filter: suggestions appear only once something is typed (an empty field must not
 * cover the phone screen with a list), best matches — those starting with the text — first.
 */
export const typedOnly: OptionsFilter = ({ options, search, limit }) => {
  const q = search.trim().toLowerCase();
  if (!q) return [];
  // What is already typed in full is not offered again (the list would only cover the form).
  const items = options.filter((o): o is ComboboxItem => 'value' in o && o.label.toLowerCase() !== q);
  const starts = items.filter((o) => o.label.toLowerCase().startsWith(q));
  const contains = items.filter((o) => !o.label.toLowerCase().startsWith(q) && o.label.toLowerCase().includes(q));
  return [...starts, ...contains].slice(0, limit);
};
