import type { ClientState, EventKind, PageEvent, PageVisit } from '../domain/clientPage';
import { h, icon, ICONS } from './dom';
import { w, type WordKey } from './strings';

/*
 * The visit now, alive (v1.46.2 — the owner: «чтобы клиент ощущал, что тут работают профессионалы»): a dot that breathes while
 * the car is in, «updated N min ago» kept true; where it stands — five steps, the line between them filling up to now; who works
 * on it; and what happened, minute by minute — the car received, its photos, the damage noted, the quote, the yes, the parts, the
 * repair, each line done, the photos of the work, the quality check, ready.
 */

const EVENT_ICON: Record<EventKind, keyof typeof ICONS> = {
  in: 'key',
  photos: 'camera',
  marks: 'pin',
  check: 'search',
  quote: 'doc',
  agreed: 'check',
  partsOrdered: 'box',
  partsIn: 'box',
  work: 'tool',
  done: 'check',
  media: 'camera',
  circle: 'video',
  qc: 'shield',
  ready: 'flag',
  out: 'key',
};

const STEP_OF: Record<ClientState, number> = { booked: 0, in: 1, wait: 2, parts: 3, work: 3, ready: 4, done: 5 };
const STEPS: WordKey[] = ['step.in', 'step.check', 'step.agree', 'step.work', 'step.ready'];

/** Where the visit stands: five steps, the line filling up to now (`--at`). */
export function steps(s: ClientState): HTMLElement {
  const at = STEP_OF[s];
  return h(
    'ol',
    { class: 'cp-steps', style: `--at:${Math.min(at, 4) / 4}`, 'data-reveal': '', 'aria-label': w(`state.${s}` as WordKey, { when: '' }) },
    ...STEPS.map((k, i) => h('li', { 'data-done': i < at ? '' : undefined, 'data-now': i === at ? '' : undefined, style: `--i:${i}` }, h('i'), h('span', null, w(k)))),
  );
}

/** Who works on the car: initials in a circle, the first name, the position. */
export function team(v: PageVisit): HTMLElement | null {
  if (!v.team?.length) return null;
  return h(
    'div',
    { class: 'cp-team', 'data-reveal': '' },
    h('span', { class: 'cp-team-label' }, w(v.state === 'done' ? 'teamDone' : 'teamNow')),
    ...v.team.map((m) => h('span', { class: 'cp-person' }, h('span', { class: 'cp-avatar' }, m.name.slice(0, 1).toUpperCase()), h('span', null, h('b', null, m.name), m.role ? h('small', null, m.role) : null))),
  );
}

const eventWords = (e: PageEvent) => {
  const key = `ev.${e.kind}` as WordKey;
  return w(key, { n: e.n ?? '', name: e.name ?? '' });
};

/**
 * What happened, the newest first (`live`) or in order; five, then all. A time each — the hour today, else the day.
 */
export function timeline(v: PageVisit, live: boolean, fmt: { day: (iso: string) => string; time: (iso: string) => string }): HTMLElement | null {
  if (!v.events.length) return null;
  const list = live ? [...v.events].reverse() : v.events;
  const today = fmt.day(new Date().toISOString());
  const row = (e: PageEvent, i: number) =>
    h(
      'li',
      { class: 'cp-ev', 'data-kind': e.kind, 'data-first': live && i === 0 ? '' : undefined, style: `--i:${Math.min(i, 8)}` },
      h('span', { class: 'cp-ev-icon' }, icon(ICONS[EVENT_ICON[e.kind]], 15)),
      h('span', { class: 'cp-ev-text' }, eventWords(e)),
      h('time', { class: 'cp-ev-time', datetime: e.at }, fmt.day(e.at) === today ? fmt.time(e.at) : fmt.day(e.at)),
    );
  const ol = h('ol', { class: 'cp-events' }, ...list.slice(0, 5).map(row));
  const more =
    list.length > 5
      ? h(
          'button',
          {
            type: 'button',
            class: 'cp-ev-more',
            onclick: (ev: Event) => {
              ol.append(...list.slice(5).map((e, i) => row(e, i + 5)));
              (ev.currentTarget as HTMLElement).remove();
            },
          },
          w('showAllEvents', { n: list.length }),
        )
      : null;
  return h('div', { class: 'cp-timeline-live', 'data-reveal': '' }, h('div', { class: 'cp-sub' }, w('timeline')), ol, more);
}

/** The «live» mark: a dot that breathes, «updated N min ago» (kept true by `agoTicker`). */
export function liveMark(made: string): HTMLElement {
  return h('span', { class: 'cp-live' }, h('i', { class: 'cp-live-dot' }), h('span', { 'data-ago': made }, ''));
}

export const agoWords = (mins: number) => (mins < 1 ? w('agoNow') : mins < 60 ? w('agoMin', { n: mins }) : mins < 60 * 24 ? w('agoHour', { n: Math.round(mins / 60) }) : w('agoDay', { n: Math.round(mins / 1440) }));
