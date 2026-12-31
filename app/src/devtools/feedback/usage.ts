import { dubaiDate } from '../../domain/dates';
import { keyOfControl } from '../diag/uiKeys';
import { clean, describe, MEANINGFUL, OURS, pageKey, stableClasses } from './context';
import { fbDb, type FbUseRow } from './store';
import type { FbStrings } from './strings';
import type { FbUsed, FbUses } from './types';

/*
 * How often each control is tapped (v1.144; the owner: «исследовать историю моих взаимодействий, насколько часто взаимодействую в
 * выделенной области»). A count by screen, control and day — kept on the device, in the tool's own database, and gone out only in the
 * ZIP the owner sends. Never what was written on a control: a word of the app's own dictionary is kept by its key, anything else (a
 * customer, a plate, a sum) — only by its classes. The taps themselves are gathered in `tapCount.ts`; this part comes to write them down.
 */

const KEEP_DAYS = 120;

/** A control by itself, the same at the tap and when its place is picked: its dictionary key, else its tag, classes and data names. */
export function signOf(el: Element): string {
  const key = keyOfControl(el);
  if (key) return `k:${key}`;
  const data = Array.from(el.attributes)
    .map((a) => a.name)
    .filter((n) => n.startsWith('data-') && !/^data-(active|variant|size|with|disabled|loading|block|expanded|in|state|hovered|pressed|zero)/.test(n))
    .sort()
    .slice(0, 3);
  return `c:${[el.tagName.toLowerCase(), ...stableClasses(el).slice(0, 4)].join('.')}${data.map((n) => `[${n}]`).join('')}`;
}

/** The control a tap was on; a tap on nothing is not counted. */
export function controlOf(hit: Element): Element | null {
  // The iPhone's tick is a label laid over the control.
  const from = hit.closest('.haptic-hit')?.parentElement ?? hit;
  return from.closest(OURS) ? null : from.closest(MEANINGFUL);
}

export const placeOf = (path: string, sheet: boolean) => `${pageKey(path)}${sheet ? '/sheet' : ''}`;

export interface Tap {
  el: Element;
  path: string;
  sheet: boolean;
  at: number;
}

let pruned = false;
export async function writeTaps(taps: Tap[]): Promise<void> {
  const add = new Map<string, FbUseRow>();
  for (const t of taps) {
    const el = controlOf(t.el);
    if (!el) continue;
    const [day, page, sig] = [dubaiDate(new Date(t.at)), placeOf(t.path, t.sheet), signOf(el)];
    const id = `${day}|${page}|${sig}`;
    const row = add.get(id) ?? { id, day, page, sig, n: 0 };
    row.n++;
    add.set(id, row);
  }
  const db = fbDb();
  await db.transaction('rw', db.uses, async () => {
    for (const row of add.values()) {
      const was = await db.uses.get(row.id);
      await db.uses.put(was ? { ...was, n: was.n + row.n } : row);
    }
    if (!pruned) {
      pruned = true;
      await db.uses.where('day').below(dubaiDate(new Date(Date.now() - KEEP_DAYS * 86400000))).delete();
    }
  });
}

/** The controls of a place picked (itself, and what is in it), to be counted when it goes out. */
export function usesOf(els: Element[], s: FbStrings): FbUses {
  const seen = new Map<string, string>();
  let sheet = false;
  for (const root of els) {
    sheet ||= !!root.closest('[role="dialog"]');
    const own = root.closest(MEANINGFUL);
    for (const el of [...(own ? [own] : []), ...Array.from(root.querySelectorAll(MEANINGFUL)).slice(0, 300)]) {
      if (seen.size >= 40) break;
      // Words and pictures are not tapped by themselves.
      if (el.matches('h1, h2, h3, th, td, img, video, canvas, label:not(.search-field)')) continue;
      const sig = signOf(el);
      if (!seen.has(sig)) seen.set(sig, clean(describe(el, s), 90));
    }
  }
  return { page: placeOf(location.hash.replace(/^#/, '').split('?')[0] || '/', sheet), items: [...seen].map(([sig, description]) => ({ sig, description })) };
}

/** The counts of a place, as they are now: each of its controls, and how much the whole screen is tapped. Pure. */
export function countUses(uses: FbUses, rows: FbUseRow[]): FbUsed {
  const page = rows.filter((r) => r.page === uses.page);
  const by = (list: FbUseRow[]) => ({
    n: list.reduce((a, r) => a + r.n, 0),
    days: new Set(list.map((r) => r.day)).size,
    last: list.reduce<string | undefined>((a, r) => (!a || r.day > a ? r.day : a), undefined),
  });
  const totals = new Map<string, number>();
  for (const r of page) totals.set(r.sig, (totals.get(r.sig) ?? 0) + r.n);
  return {
    since: rows.reduce<string | undefined>((a, r) => (!a || r.day < a ? r.day : a), undefined),
    screen: by(page),
    items: uses.items.map((x) => ({ ...x, ...by(page.filter((r) => r.sig === x.sig)) })).sort((a, b) => b.n - a.n),
    // What the screen is opened for, the place aside: the ten tapped most.
    most: [...totals].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([sig, n]) => ({ sig, n })),
  };
}
