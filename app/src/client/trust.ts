import type { ClientPage, PageVisit } from '../domain/clientPage';
import { h, icon, ICONS } from './dom';
import { w } from './strings';

/*
 * What says the work was done properly (v1.46.2): the checks before handover ticked one after another, the test drive; the
 * garage's warranty on the work — until when, to what mileage, how much of it is left; the car's mileage visit by visit; its
 * regular services coming (roughly — by the garage's own history of it); and the owner's rating — the stars, a few words, the
 * garage told at once; a review on Google offered to everyone (never only to the pleased).
 */

type Fmt = { day: (iso: string) => string; month: (iso: string) => string; km: (n: number) => string };

/** Checked before the car was handed over: a tick each, the test drive. */
export function checks(v: PageVisit, fmt: Fmt): HTMLElement | null {
  const list = [...(v.checks ?? []), ...(v.testKm ? [w('testDrive', { km: fmt.km(v.testKm) })] : [])];
  if (!list.length) return null;
  return h(
    'div',
    { class: 'cp-checks', 'data-reveal': '' },
    h('div', { class: 'cp-sub' }, icon(ICONS.shield, 16), w('checksTitle')),
    h('ul', null, ...list.map((c, i) => h('li', { style: `--i:${i}` }, h('span', { class: 'cp-tick' }, icon(ICONS.check, 13)), c))),
  );
}

/** The garage's warranty on the work: until when (and to what mileage), how much of it is left. */
export function warranty(v: PageVisit, fmt: Fmt): HTMLElement | null {
  if (!v.warranty) return null;
  const from = new Date(v.until ?? v.at).getTime();
  const to = new Date(v.warranty.until).getTime();
  const left = Math.max(0, Math.ceil((to - Date.now()) / 86_400_000));
  const part = to > from ? Math.min(1, Math.max(0, (Date.now() - from) / (to - from))) : 1;
  const on = left > 0;
  return h(
    'div',
    { class: 'cp-warranty', 'data-on': on ? '' : undefined, 'data-reveal': '' },
    h('span', { class: 'cp-warranty-icon' }, icon(ICONS.shield, 22)),
    h(
      'div',
      { class: 'cp-warranty-text' },
      h('b', null, w('warranty')),
      h('span', null, [w('warrantyUntil', { date: fmt.day(v.warranty.until) }), v.warranty.km ? w('warrantyKm', { km: fmt.km(v.warranty.km) }) : ''].filter(Boolean).join(' · ')),
      h('span', { class: 'cp-warranty-bar' }, h('i', { style: `--left:${1 - part}` })),
      h('small', null, on ? w('warrantyLeft', { n: left }) : w('warrantyOver')),
    ),
  );
}

/** The car's mileage, visit by visit: a line through the visits; a tap on one says when and how much. */
export function mileage(page: ClientPage, fmt: Fmt): HTMLElement | null {
  const pts = page.visits
    .filter((v) => v.km)
    .map((v) => ({ at: v.at, km: v.km! }))
    .sort((a, b) => a.at.localeCompare(b.at));
  if (pts.length < 2) return null;
  const W = 320;
  const H = 86;
  const pad = 12;
  const t0 = new Date(pts[0].at).getTime();
  const t1 = new Date(pts[pts.length - 1].at).getTime() || t0 + 1;
  const k0 = Math.min(...pts.map((p) => p.km));
  const k1 = Math.max(...pts.map((p) => p.km));
  const x = (at: string) => pad + ((new Date(at).getTime() - t0) / Math.max(1, t1 - t0)) * (W - pad * 2);
  const y = (km: number) => H - pad - ((km - k0) / Math.max(1, k1 - k0)) * (H - pad * 2);
  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'cp-km-chart');
  const line = document.createElementNS(svgNs, 'polyline');
  line.setAttribute('points', pts.map((p) => `${x(p.at).toFixed(1)},${y(p.km).toFixed(1)}`).join(' '));
  line.setAttribute('pathLength', '1');
  svg.append(line);
  const say = h('div', { class: 'cp-km-say' }, `${fmt.day(pts[pts.length - 1].at)} · ${fmt.km(pts[pts.length - 1].km)}`);
  pts.forEach((p, i) => {
    const c = document.createElementNS(svgNs, 'circle');
    c.setAttribute('cx', x(p.at).toFixed(1));
    c.setAttribute('cy', y(p.km).toFixed(1));
    c.setAttribute('r', i === pts.length - 1 ? '5' : '4');
    if (i === pts.length - 1) c.setAttribute('data-on', '');
    c.addEventListener('click', () => {
      svg.querySelectorAll('circle').forEach((o) => o.removeAttribute('data-on'));
      c.setAttribute('data-on', '');
      say.textContent = `${fmt.day(p.at)} · ${fmt.km(p.km)}`;
    });
    svg.append(c);
  });
  const perYear = (pts[pts.length - 1].km - pts[0].km) / Math.max(1, (t1 - t0) / (365 * 86_400_000));
  return h(
    'div',
    { class: 'cp-km', 'data-reveal': '' },
    h('div', { class: 'cp-sub' }, icon(ICONS.gauge, 16), w('mileageTitle'), t1 - t0 > 60 * 86_400_000 ? h('span', { class: 'cp-km-rate' }, w('perYear', { km: fmt.km(Math.round(perYear / 100) * 100) })) : null),
    svg,
    say,
  );
}

/** The regular services coming, roughly — and booking one in WhatsApp. */
export function nextService(page: ClientPage, fmt: Fmt, book: string | undefined): HTMLElement | null {
  if (!page.next?.length) return null;
  return h(
    'section',
    { class: 'cp-section', id: 'next', 'data-reveal': '' },
    h('h2', null, w('nextTitle')),
    h('p', { class: 'cp-hint' }, w('nextHint')),
    h(
      'ul',
      { class: 'cp-next' },
      ...page.next.map((n) =>
        h(
          'li',
          { 'data-state': n.state },
          h('span', { class: 'cp-next-icon' }, icon(ICONS.calendar, 16)),
          h('span', { class: 'cp-next-text' }, h('b', null, n.name), n.lastAt ? h('small', null, w('nextLast', { date: fmt.day(n.lastAt) })) : null),
          h('span', { class: 'cp-next-when' }, n.state === 'ok' ? w('nextAround', { month: fmt.month(n.at) }) : w('nextSoon')),
        ),
      ),
    ),
    book ? h('a', { class: 'cp-btn cp-btn-ink cp-wide', href: book, target: '_blank', rel: 'noopener' }, icon(ICONS.whatsapp, 20), w('nextBook')) : null,
  );
}

/**
 * The owner's rating of the visit (stars 1–5, a few words): sent to the garage — said here once sent; a review on Google offered
 * to everyone who rated (whatever the stars).
 */
export function rating(page: ClientPage, v: PageVisit, send: (stars: number, text: string) => Promise<boolean>): HTMLElement {
  const KEY = `mg.car.rated.${v.id}`;
  const was = Number(localStorage.getItem(KEY) || v.rating || 0);
  let stars = was;
  const box = h('section', { class: 'cp-section cp-rate', id: 'rate', 'data-reveal': '' });
  const google = page.garage.maps ? h('a', { class: 'cp-btn cp-wide', href: page.garage.maps, target: '_blank', rel: 'noopener' }, icon(ICONS.star, 18), w('rateGoogle')) : null;
  const thanks = () =>
    box.replaceChildren(
      h('h2', null, w('rateThanks')),
      h('div', { class: 'cp-stars', 'data-done': '' }, ...[1, 2, 3, 4, 5].map((i) => h('span', { class: 'cp-star', 'data-on': i <= stars ? '' : undefined }, icon(ICONS.star, 26, true)))),
      h('p', { class: 'cp-hint' }, w('rateThanksHint')),
      ...(google ? [google] : []),
    );
  if (was) {
    thanks();
    return box;
  }
  const field = h('textarea', { class: 'cp-rate-text', rows: 2, maxlength: 500, placeholder: w('rateComment'), 'aria-label': w('rateComment') }) as HTMLTextAreaElement;
  const sendBtn = h('button', { type: 'button', class: 'cp-btn cp-btn-ink cp-wide', disabled: true }, w('rateSend')) as HTMLButtonElement;
  const starsRow = h('div', { class: 'cp-stars', role: 'radiogroup', 'aria-label': w('rateTitle') });
  const draw = () => starsRow.querySelectorAll('button').forEach((b, i) => b.toggleAttribute('data-on', i < stars));
  for (let i = 1; i <= 5; i++)
    starsRow.append(
      h(
        'button',
        {
          type: 'button',
          class: 'cp-star',
          role: 'radio',
          'aria-label': `${i}`,
          onclick: (e: Event) => {
            stars = i;
            draw();
            const b = e.currentTarget as HTMLElement;
            b.removeAttribute('data-pop');
            void b.offsetWidth;
            b.setAttribute('data-pop', '');
            sendBtn.disabled = false;
            box.setAttribute('data-picked', '');
          },
        },
        icon(ICONS.star, 30, true),
      ),
    );
  sendBtn.addEventListener('click', async () => {
    sendBtn.disabled = true;
    const ok = await send(stars, field.value.trim());
    if (!ok) {
      sendBtn.disabled = false;
      return;
    }
    try {
      localStorage.setItem(KEY, String(stars));
    } catch {
      // said again next time
    }
    thanks();
  });
  box.append(h('h2', null, w('rateTitle')), h('p', { class: 'cp-hint' }, w('rateHint', { date: v.until ? new Date(v.until).toLocaleDateString() : '' })), starsRow, h('div', { class: 'cp-rate-more' }, h('div', { class: 'cp-rate-in' }, field, sendBtn)));
  return box;
}
