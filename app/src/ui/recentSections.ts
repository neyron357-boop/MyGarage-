import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { recentFrom, recentPut, sectionOf, type RecentSections } from '../domain/moreMenu';

/*
 * The sections opened last on this phone (v1.156, №31): «Недавно» of the menu behind «≡» (features/more/MoreMenu.tsx). On the device only,
 * as the jobs opened lately (ui/recentJobs.ts) — not the garage's data.
 */
const KEY = 'mygarage.more.recent';
let cache: RecentSections | undefined;

export function recentSections(): RecentSections {
  if (cache) return cache;
  try {
    cache = recentFrom(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    cache = recentFrom(undefined);
  }
  return cache;
}

/** Notes each section as it opens, whichever way it was opened. Draws nothing. */
export function NoteSections() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    const key = sectionOf(pathname, search);
    if (!key) return;
    const was = recentSections();
    const now = recentPut(was, key);
    if (now === was) return;
    cache = now;
    try {
      localStorage.setItem(KEY, JSON.stringify(now));
    } catch {
      // private mode: remembered while the app is open
    }
  }, [pathname, search]);
  return null;
}
