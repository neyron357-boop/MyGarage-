/*
 * «Меню вместо экрана» (v1.156, the owner's choice №31, option 5): the round button on top of a phone's tabs opens the app's sections as a
 * menu over the screen. Which section an address is, and «Недавно» — the two opened last.
 */
export const MORE_KEYS = ['todo', 'queue', 'archive', 'customers', 'service', 'warranties', 'docs', 'diagnostics', 'parts', 'suppliers', 'settings'] as const;
export type MoreKey = (typeof MORE_KEYS)[number];

/** Where each section opens. */
export const MORE_TO: Record<MoreKey, string> = {
  todo: '/todo/all',
  queue: '/?list=queue',
  archive: '/?list=archive',
  customers: '/customers',
  service: '/service',
  warranties: '/warranties',
  docs: '/docs',
  diagnostics: '/diagnostics',
  parts: '/parts',
  suppliers: '/parts?tab=suppliers',
  settings: '/settings',
};

/** The section an address opens; none — a job, a customer's card, one customer's services, a tab of the bar. */
export function sectionOf(pathname: string, search = ''): MoreKey | undefined {
  const q = new URLSearchParams(search);
  if (pathname === '/') return MORE_KEYS.find((k) => MORE_TO[k] === `/?list=${q.get('list')}`);
  if (pathname === '/parts' && q.get('tab') === 'suppliers') return 'suppliers';
  if (pathname === '/service' && q.get('customer')) return undefined;
  return MORE_KEYS.find((k) => MORE_TO[k] === pathname);
}

/** «Поставщики» are a tab inside «Запчасти»: one place of «Недавно» between them — the one left open. */
const family = (k: MoreKey): MoreKey => (k === 'suppliers' ? 'parts' : k);

export interface RecentSections {
  /** At most two, each in its place. */
  slots: MoreKey[];
  /** The place of the one opened last. */
  last: number;
}

/**
 * A section was opened. Its place does not jump under the finger: one of the two opened again stays where it is, another one takes the
 * place of the one left longer ago. Nothing changed — the same object.
 */
export function recentPut(r: RecentSections, key: MoreKey): RecentSections {
  const at = r.slots.findIndex((k) => family(k) === family(key));
  if (at >= 0) return r.slots[at] === key && r.last === at ? r : { slots: r.slots.map((k, i) => (i === at ? key : k)), last: at };
  if (r.slots.length < 2) return { slots: [...r.slots, key], last: r.slots.length };
  const old = r.last === 0 ? 1 : 0;
  return { slots: r.slots.map((k, i) => (i === old ? key : k)), last: old };
}

/** What was kept on the device, as it may be by now: unknown or twice said sections are left out. */
export function recentFrom(raw: unknown): RecentSections {
  const o = (raw && typeof raw === 'object' ? raw : {}) as { slots?: unknown; last?: unknown };
  const known = (Array.isArray(o.slots) ? o.slots : []).filter((k): k is MoreKey => (MORE_KEYS as readonly unknown[]).includes(k));
  const slots = known.filter((k, i) => known.findIndex((x) => family(x) === family(k)) === i).slice(0, 2);
  return { slots, last: o.last === 1 && slots.length === 2 ? 1 : 0 };
}
