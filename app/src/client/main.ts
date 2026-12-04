import '@fontsource/oswald/latin-600.css';
import './client.css';
import type { ClientPage, ClientState, PageLine, PageMedia, PageVisit } from '../domain/clientPage';
import { readRelay, RELAY } from '../services/sync/relay';
import { chatSection } from './chat';
import { h, icon, ICONS } from './dom';
import { guessLang, setWords, w, type WordKey } from './strings';
import { car3dSection } from './view3d';
import { openViewer } from './viewer';

/*
 * The customer's page of their car (v1.46): a light page of its own (car.html — no React, no app), opened by the link the
 * garage sends: `car.html#<garage's secret>.<the link's id>` — after «#», so no server ever sees it in an address. The page
 * finds the garage's server as the garage's devices do (its address left on ntfy.sh, sealed with the secret — services/sync/
 * relay.ts), reads the page there (`/api/c/:id`) and its photos and videos (only those the page names). The page last read is
 * kept on the phone: it shows at once, and when the garage's computer is off.
 *
 * What it shows (domain/clientPage.ts — never a price, a cost or a supplier): the car's photo and facts, the visit now and
 * its steps, every photo and video, the car in 3D with the check-in's points, the history of visits — each line with its
 * words on the left and its photos and videos on the right — and the garage's assistant; the garage's WhatsApp and number.
 */

const root = document.getElementById('app')!;

const [g, id] = location.hash.replace(/^#/, '').split('.');
const PAGE_KEY = `mg.car.page.${id}`;
const ADDR_KEY = `mg.car.server.${(g ?? '').slice(0, 8)}`;

/** On this computer while developing: the server given in the address (`?server=`), never on the public page. */
function devServer(): string | undefined {
  if (!/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return undefined;
  return new URLSearchParams(location.search).get('server') ?? undefined;
}

type Got = { status: number; body?: unknown };
async function fetchJson(url: string, init: RequestInit = {}, ms = 9000): Promise<Got> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...init, signal: ctl.signal, cache: 'no-store' });
    let body: unknown;
    try {
      body = await r.json();
    } catch {
      body = undefined;
    }
    return { status: r.status, body };
  } catch {
    return { status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

/* ---------- Words of the page ---------- */

let lang: 'ru' | 'en' = guessLang();
const fmtDay = (iso: string, time = false) =>
  new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric', ...(time ? { hour: '2-digit', minute: '2-digit' } : {}), timeZone: 'Asia/Dubai' }).format(new Date(iso));
const fmtKm = (n: number) => w('km', { n: new Intl.NumberFormat('en-US').format(Math.round(n)) });

/* ---------- Plain notes (no page) ---------- */

function note(title: WordKey, hint: WordKey, garage?: { name?: string; phone?: string } | null) {
  root.replaceChildren(
    h(
      'main',
      { class: 'cp cp-note' },
      h('div', { class: 'cp-note-icon' }, icon(ICONS.link, 28)),
      h('h1', null, w(title)),
      h('p', { class: 'cp-muted' }, w(hint)),
      garage?.name ? h('p', { class: 'cp-note-garage' }, garage.name) : null,
      garage?.phone ? contacts(garage.phone) : null,
    ),
  );
}

function contacts(phone: string) {
  const digits = phone.replace(/\D/g, '');
  return h(
    'div',
    { class: 'cp-contacts' },
    h('a', { class: 'cp-btn cp-btn-ink', href: `https://wa.me/${digits}`, target: '_blank', rel: 'noopener' }, icon(ICONS.whatsapp, 20), w('whatsapp')),
    h('a', { class: 'cp-btn', href: `tel:+${digits}` }, icon(ICONS.phone, 20), w('call')),
  );
}

/* ---------- The page ---------- */

const STEP_OF: Record<ClientState, number> = { booked: 0, in: 1, wait: 2, parts: 3, work: 3, ready: 4, done: 5 };
const STEPS: WordKey[] = ['step.in', 'step.check', 'step.agree', 'step.work', 'step.ready'];

function render(page: ClientPage, base: string, stale: boolean) {
  lang = page.lang === 'ru' ? 'ru' : 'en';
  setWords(lang);
  document.documentElement.lang = lang;
  document.title = [page.car.title, page.garage.name].filter(Boolean).join(' — ') || w('title');
  const byId = new Map(page.media.map((m) => [m.id, m]));
  const src = (mid: string, variant: 'thumb' | 'card' | 'blob') => `${base}/api/c/${id}/f/${encodeURIComponent(mid)}/${variant}`;

  /** A photo or video small, a tap — all of `list` full size from it. */
  const thumb = (mid: string, list: string[] = [mid]) => {
    const m = byId.get(mid);
    if (!m) return h('span');
    const media =
      m.kind === 'photo'
        ? h('img', { src: src(mid, 'thumb'), alt: m.caption ?? '', loading: 'lazy', decoding: 'async', draggable: 'false' })
        : h('video', { src: `${src(mid, 'blob')}#t=0.001`, muted: true, playsinline: true, preload: 'metadata', tabindex: '-1', 'aria-hidden': 'true' });
    media.addEventListener('error', () => el.setAttribute('data-broken', ''));
    const el = h(
      'button',
      { type: 'button', class: 'cp-th', 'data-kind': m.kind, 'data-round': m.round ? '' : undefined, 'aria-label': m.caption || (m.kind === 'video' ? 'Video' : 'Photo'), onclick: () => view(list, list.indexOf(mid)) },
      media,
      m.kind === 'video' ? h('span', { class: 'cp-th-play' }, icon(ICONS.play, 14, true)) : null,
    );
    return el;
  };
  const view = (ids: string[], start: number) => {
    const list = ids.map((x) => byId.get(x)).filter((x): x is PageMedia => !!x);
    openViewer(list, Math.max(0, start), (mid, v) => src(mid, v));
  };

  const pill = (state: ClientState, v?: PageVisit) => h('span', { class: 'cp-pill', 'data-state': state }, w(`state.${state}` as WordKey, { when: v ? fmtDay(v.at, true) : '' }));

  /* The head: the car's photo, its name, plate, the facts. */
  const c = page.car;
  const live = page.visits.find((v) => v.state !== 'done');
  const visitsDone = page.visits.filter((v) => v !== live);
  const facts: [WordKey, string, boolean?][] = [];
  if (c.year) facts.push(['year', String(c.year)]);
  if (c.color) facts.push(['colour', c.color]);
  if (c.km) facts.push(['mileage', fmtKm(c.km)]);
  facts.push(['visits', String(page.visits.length)]);
  if (c.vin) facts.push(['vin', c.vin, true]);
  const head = h(
    'header',
    { class: 'cp-head' },
    h('div', { class: 'cp-photo' }, c.cover ? h('img', { src: src(c.cover, 'card'), alt: c.title, decoding: 'async', fetchpriority: 'high', onclick: () => view([c.cover!], 0) }) : h('div', { class: 'cp-photo-none' }, icon(ICONS.car, 56))),
    h(
      'div',
      { class: 'cp-head-text' },
      page.garage.name ? h('div', { class: 'cp-garage' }, page.garage.name) : null,
      h('h1', null, c.title || w('title')),
      c.plate ? plateChip(c.plate) : null,
      h('p', { class: 'cp-hello' }, page.customer.name ? w('hello', { name: page.customer.name }) : w('helloNone')),
      live ? pill(live.state, live) : null,
    ),
    h(
      'dl',
      { class: 'cp-facts' },
      ...facts.map(([k, v, copy]) =>
        h(
          'div',
          { class: 'cp-fact', 'data-wide': copy ? '' : undefined },
          h('dt', null, w(k)),
          h(
            'dd',
            null,
            copy
              ? h(
                  'button',
                  {
                    type: 'button',
                    class: 'cp-copy',
                    onclick: (e: Event) => {
                      const b = e.currentTarget as HTMLElement;
                      void navigator.clipboard?.writeText(v).then(() => {
                        b.setAttribute('data-done', w('copied'));
                        setTimeout(() => b.removeAttribute('data-done'), 1400);
                      });
                    },
                  },
                  v,
                  icon(ICONS.copy, 14),
                )
              : v,
          ),
        ),
      ),
    ),
  );

  /* A visit: when, its state, what was asked, its summary; each line — words left, photos right. */
  const line = (l: PageLine) => {
    const media = l.media;
    return h(
      'li',
      { class: 'cp-line', 'data-state': l.state },
      h(
        'div',
        { class: 'cp-line-text' },
        h('div', { class: 'cp-line-name' }, h('span', { class: 'cp-kind', 'data-kind': l.kind }, w(l.kind === 'part' ? 'part' : 'work')), l.state !== 'done' ? h('span', { class: 'cp-line-state' }, w(`line.${l.state}` as WordKey)) : null),
        h('b', null, l.name, l.qty ? h('span', { class: 'cp-qty' }, ` ×${l.qty}`) : null),
        l.detail ? h('span', { class: 'cp-detail' }, l.detail) : null,
        l.text ? h('p', null, l.text) : null,
      ),
      media.length ? h('div', { class: 'cp-line-media', 'data-n': Math.min(media.length, 2) }, ...media.slice(0, 2).map((x) => thumb(x, media)), media.length > 2 ? h('button', { type: 'button', class: 'cp-th-more', onclick: () => view(media, 2) }, w('more', { n: media.length - 2 })) : null) : null,
    );
  };
  const visitCard = (v: PageVisit, now: boolean) => {
    const loose = v.media;
    return h(
      'article',
      { class: 'cp-visit', 'data-now': now ? '' : undefined },
      h(
        'div',
        { class: 'cp-visit-head' },
        h('div', null, h('b', null, v.state === 'booked' ? fmtDay(v.at, true) : v.until && fmtDay(v.until) !== fmtDay(v.at) ? `${fmtDay(v.at)} – ${fmtDay(v.until)}` : fmtDay(v.at)), h('span', { class: 'cp-muted' }, [w('visitNo', { n: `№${v.number}` }), v.km ? fmtKm(v.km) : ''].filter(Boolean).join(' · '))),
        now ? null : pill(v.state, v),
      ),
      now && v.state !== 'booked' ? steps(v.state) : null,
      v.complaint ? h('p', { class: 'cp-asked' }, h('span', null, w('asked')), `«${v.complaint}»`) : null,
      v.summary ? h('p', { class: 'cp-summary' }, icon(ICONS.sparkle, 14), h('span', null, v.summary)) : null,
      v.lines.length ? h('ul', { class: 'cp-lines' }, ...v.lines.map(line)) : null,
      loose.length ? h('div', { class: 'cp-strip' }, ...loose.map((x) => thumb(x, loose))) : null,
    );
  };
  const steps = (s: ClientState) => {
    const at = STEP_OF[s];
    return h('ol', { class: 'cp-steps', 'aria-label': w(`state.${s}` as WordKey, { when: '' }) }, ...STEPS.map((k, i) => h('li', { 'data-done': i < at ? '' : undefined, 'data-now': i === at ? '' : undefined }, h('i'), h('span', null, w(k)))));
  };

  /* The gallery: every photo and video, the newest first — twelve, then all. */
  const all = page.media.map((m) => m.id);
  const grid = h('div', { class: 'cp-grid' }, ...all.slice(0, 12).map((x) => thumb(x, all)));
  const gallery = all.length
    ? h(
        'section',
        { class: 'cp-section', id: 'photos' },
        h('h2', null, w('photos'), h('span', { class: 'cp-count' }, String(all.length))),
        grid,
        all.length > 12
          ? h(
              'button',
              {
                type: 'button',
                class: 'cp-btn cp-more',
                onclick: (e: Event) => {
                  grid.append(...all.slice(12).map((x) => thumb(x, all)));
                  (e.currentTarget as HTMLElement).remove();
                },
              },
              w('showAll', { n: all.length }),
            )
          : null,
      )
    : null;

  const nowSection = live ? h('section', { class: 'cp-section', id: 'now' }, h('h2', null, w('now')), visitCard(live, true)) : null;
  /** A photo small, not a button (inside a row that is one). */
  const still = (mid: string) => {
    const m = byId.get(mid);
    const el = h('span', { class: 'cp-th', 'data-kind': m?.kind ?? 'photo' });
    if (m?.kind === 'photo') el.append(h('img', { src: src(mid, 'thumb'), alt: '', loading: 'lazy', decoding: 'async' }));
    else if (m) el.append(h('video', { src: `${src(mid, 'blob')}#t=0.001`, muted: true, playsinline: true, preload: 'metadata', 'aria-hidden': 'true' }));
    return el;
  };
  const car3d = car3dSection(page, (ids, start) => view(ids, start), still, (iso) => fmtDay(iso));
  const historySection = h('section', { class: 'cp-section', id: 'history' }, h('h2', null, w('history')), visitsDone.length ? h('div', { class: 'cp-visits' }, ...visitsDone.map((v) => visitCard(v, false))) : h('p', { class: 'cp-muted' }, w('historyNone')));
  const chat = chatSection(page, async (q, talk) => {
    const r = await fetchJson(`${base}/api/c/${id}/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q, h: talk }) }, 40_000);
    return { status: r.status, a: (r.body as { a?: string } | undefined)?.a };
  });

  const nav = h(
    'nav',
    { class: 'cp-nav', 'aria-label': c.title },
    ...(
      [
        [live, 'now', 'now'],
        [gallery, 'photos', 'photos'],
        [car3d, 'car3d', 'car3d'],
        [true, 'history', 'history'],
        [true, 'ask', 'ask'],
      ] as [unknown, string, WordKey][]
    )
      .filter(([on]) => !!on)
      .map(([, to, k]) => h('a', { href: `#${to}`, class: 'cp-nav-a', onclick: (e: Event) => (e.preventDefault(), document.getElementById(to)?.scrollIntoView({ behavior: 'smooth', block: 'start' })) }, w(`nav.${k}` as WordKey))),
  );

  const footer = h(
    'footer',
    { class: 'cp-foot' },
    h('b', null, page.garage.name),
    page.garage.address ? h('span', { class: 'cp-muted' }, page.garage.address) : null,
    page.garage.phone ? contacts(page.garage.phone) : null,
  );

  root.replaceChildren(h('main', { class: 'cp' }, stale ? h('div', { class: 'cp-stale' }, w('saved')) : null, head, nav, nowSection, gallery, car3d, historySection, chat, footer));
}

/** The plate as the emirate's: its code and number (the emirate's name small). */
function plateChip(p: { emirate: string; code: string; number: string }) {
  return h('span', { class: 'cp-plate' }, p.code ? h('span', { class: 'cp-plate-code' }, p.code) : null, h('span', { class: 'cp-plate-no' }, p.number), h('span', { class: 'cp-plate-em' }, p.emirate));
}

/* ---------- Start ---------- */

async function start() {
  setWords(lang);
  if (!g || !id || !/^[\w-]{16,64}$/.test(id)) return note('broken', 'brokenHint');
  let kept: { page: ClientPage; base: string } | undefined;
  try {
    kept = JSON.parse(localStorage.getItem(PAGE_KEY) ?? 'null') ?? undefined;
  } catch {
    kept = undefined;
  }
  if (kept?.page) render(kept.page, kept.base, false);
  else root.replaceChildren(h('main', { class: 'cp cp-note' }, h('div', { class: 'cp-spin' }), h('p', { class: 'cp-muted' }, w('loading'))));

  let base = devServer() ?? localStorage.getItem(ADDR_KEY) ?? kept?.base ?? '';
  let got: Got = base ? await fetchJson(`${base}/api/c/${id}`) : { status: 0 };
  // Not there (the garage's computer restarted — its address changed): the address it left, sealed with the secret.
  if (got.status === 0 || got.status >= 500) {
    const found = await readRelay(RELAY, g);
    if (found?.u && found.u !== base) {
      base = found.u;
      got = await fetchJson(`${base}/api/c/${id}`);
    }
  }
  if (got.status === 200 && got.body && typeof got.body === 'object') {
    const page = got.body as ClientPage;
    try {
      localStorage.setItem(ADDR_KEY, base);
      localStorage.setItem(PAGE_KEY, JSON.stringify({ page, base }));
    } catch {
      // read again next time
    }
    // The same page as shown: nothing redrawn under the finger.
    if (!kept || JSON.stringify(kept.page) !== JSON.stringify(page) || kept.base !== base) render(page, base, false);
    return;
  }
  if (got.status === 410) {
    localStorage.removeItem(PAGE_KEY);
    const garage = (got.body as { garage?: { name?: string; phone?: string } } | undefined)?.garage;
    return note('off', 'offHint', garage);
  }
  if (got.status === 404) {
    localStorage.removeItem(PAGE_KEY);
    return note('broken', 'brokenHint');
  }
  if (kept?.page) render(kept.page, kept.base, true);
  else note('away', 'awayHint');
}

// Another link opened in the same tab: that page, from the start.
window.addEventListener('hashchange', () => location.reload());

void start();
