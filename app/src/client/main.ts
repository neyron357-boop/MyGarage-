import '@fontsource/oswald/latin-600.css';
import './client.css';
import type { ClientPage, ClientState, PageAdvice, PageLine, PageMedia, PageQuote, PageVisit } from '../domain/clientPage';
import { SERVER } from '../server';
import { readRelay, RELAY } from '../services/sync/relay';
import { assistant } from './chat';
import { circleList, playCircles, type CircleGroup } from './circles';
import { h, icon, ICONS } from './dom';
import { picture, still, tile, type MediaCtx } from './media';
import { guessLang, setWords, w, type WordKey } from './strings';
import { agoWords, liveMark, steps, team, timeline } from './live';
import { agoTicker, counters, reveal } from './motion';
import { checks, mileage, nextService, rating } from './trust';
import { DAMAGE_COLORS } from '../ui/car3d/colors';
import { openViewer } from './viewer';

/*
 * The customer's page of their car (v1.46; v1.46.1 — the owner: «ссылка слишком длинная… если клиент удалит последние строки,
 * он может перейти на само приложение… кружочки адаптированы плохо… сделай ещё качественнее по UX/UI и интерактивнее»).
 *
 * A light page of its own (no React, no app), on a site of its own: `<the page's address>#<garage's code><link's id>`
 * — the app is not there. After «#» (no server ever sees it): the garage's code (6 letters — the key of the server's address left
 * on ntfy.sh, services/sync/relay.ts) and the link's id (10 letters); a link made before — `#<secret>.<id>`. The page last read is
 * kept on the phone: it shows at once, and when the garage's computer is off; it looks again every minute and a half while it is
 * open, and when the phone comes back to it — what changed shows by itself.
 *
 * What it shows (domain/clientPage.ts — never a price, a cost or a supplier): the car's photos (swiped), its facts; the visit now
 * and its steps; the round videos of the repair — a list, the circle on the left and the work it shows on the right (v1.59); the
 * history, a visit a card that opens — its lines' words on the left, their photos on the right, the check-in's points as a list;
 * the garage's assistant; WhatsApp, a call and a question always at the bottom. v1.59 (the owner: «из веб стоит убрать галерею и
 * 3D-модель»): no gallery of every photo, no car in 3D.
 *
 * v1.63 (the owner 09/12, his walk through the page): the whole name in «Здравствуйте»; the garage's WhatsApp number and a call in
 * the head (the number of the garage's WhatsApp — the app puts it); the circles — the work on the left, the circle on the right;
 * under them every photo of the job's notes, then the quotes the customer agreed to (each version, what changed, the discount, paid
 * and left, its PDF), then the garage's recommendations; «Service history» — gone; the rating — at the very bottom.
 */

const root = document.getElementById('app')!;
const hash = location.hash.replace(/^#/, '');
const [g, id] = hash.includes('.') ? hash.split('.') : [hash.slice(0, 6), hash.slice(6)];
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
const fmtTime = (iso: string) => new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Dubai' }).format(new Date(iso));
const dubaiDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai' }).format(d);
/** When, short: today — the time; this year — the day and time; before — the day. */
const fmtWhen = (iso: string) => {
  const d = new Date(iso);
  if (dubaiDay(d) === dubaiDay(new Date())) return fmtTime(iso);
  const thisYear = dubaiDay(d).slice(0, 4) === dubaiDay(new Date()).slice(0, 4);
  return new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'short', ...(thisYear ? { hour: '2-digit', minute: '2-digit' } : { year: 'numeric' }), timeZone: 'Asia/Dubai' }).format(d);
};
const fmtKm = (n: number) => w('km', { n: new Intl.NumberFormat('en-US').format(Math.round(n)) });
/** An amount (fils) as the garage writes it in both languages: «1,240.00 AED». */
const fmtAed = (fils: number) => `${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(fils / 100)} AED`;
/** A phone number to read: the UAE's «+971 50 123 4567», else «+digits». */
const fmtPhone = (digits: string) => (digits.startsWith('971') && digits.length === 12 ? `+971 ${digits.slice(3, 5)} ${digits.slice(5, 8)} ${digits.slice(8)}` : `+${digits}`);

/* ---------- Plain notes (no page) ---------- */

function note(title: WordKey, hint: WordKey, garage?: { name?: string; phone?: string } | null) {
  root.replaceChildren(
    h(
      'main',
      { class: 'cp cp-note' },
      h('div', { class: 'cp-note-icon' }, icon(ICONS.car, 30)),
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

/** What stays as it was when the page is drawn again (a newer page came): the visits opened, the circles' groups opened or folded. */
const kept = { open: new Set<string>(), folds: new Map<string, boolean>() };

let ticker = 0;
/** Which drawing of the page is the latest (a newer page drawn meanwhile — the older one's rest is not added). */
let drawing = 0;
function render(page: ClientPage, base: string, stale: boolean) {
  lang = page.lang === 'ru' ? 'ru' : 'en';
  setWords(lang);
  document.documentElement.lang = lang;
  document.title = [page.car.title, page.garage.name].filter(Boolean).join(' · ') || w('title');
  const byId = new Map(page.media.map((m) => [m.id, m]));
  const src = (mid: string, variant: 'thumb' | 'card' | 'blob') => `${base}/api/c/${id}/f/${encodeURIComponent(mid)}/${variant}`;
  const ctx: MediaCtx = {
    byId,
    src,
    when: fmtWhen,
    open: (list, start) => {
      const target = byId.get(list[start]);
      if (target?.round) {
        const rounds = list.filter((x) => byId.get(x)?.round);
        return playCircles(ctx, rounds, rounds.indexOf(target.id));
      }
      const flat = list.filter((x) => !byId.get(x)?.round);
      openViewer(flat.map((x) => byId.get(x)).filter((x): x is PageMedia => !!x), Math.max(0, flat.indexOf(list[start])), src);
    },
  };
  const fmt = {
    day: (iso: string) => fmtDay(iso),
    time: (iso: string) => fmtTime(iso),
    month: (iso: string) => new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Dubai' }).format(new Date(iso)),
    km: (n: number) => fmtKm(n),
  };
  const digits = (page.garage.phone ?? '').replace(/\D/g, '');
  /** WhatsApp to the garage with the words already written (the car and its plate in them). */
  const wa = (key: WordKey, extra: Record<string, string | number> = {}) =>
    digits ? `https://wa.me/${digits}?text=${encodeURIComponent(w(key, { car: page.car.title, plate: page.car.plateText ?? '', ...extra }).replace(/\s+\(\)/, ''))}` : undefined;
  const pill = (state: ClientState, v?: PageVisit) => h('span', { class: 'cp-pill', 'data-state': state }, w(`state.${state}` as WordKey, { when: v ? fmtDay(v.at, true) : '' }));
  const c = page.car;
  const live = page.visits.find((v) => v.state !== 'done');
  const past = page.visits.filter((v) => v !== live);

  /* ----- The head: the car's photos swiped, its name, plate, facts. ----- */
  // The car's photo first, then the visit's now, then the newest others — eight at most.
  const photosNow = page.media.filter((m) => m.kind === 'photo' && m.id !== c.cover);
  const heroIds = [c.cover, ...photosNow.filter((m) => live && m.visit === live.id), ...photosNow.filter((m) => !live || m.visit !== live.id)].map((m) => (typeof m === 'string' ? m : m?.id)).filter((x): x is string => !!x).slice(0, 8);
  const heroTrack = h(
    'div',
    { class: 'cp-hero-track' },
    ...heroIds.map((x, i) =>
      h('button', { type: 'button', class: 'cp-hero-slide', 'aria-label': `${i + 1} / ${heroIds.length}`, onclick: () => ctx.open(heroIds, i) }, i === 0 ? picture(src(x, 'thumb'), '', { eager: true, cls: 'cp-low' }) : null, picture(src(x, 'card'), c.title, { eager: i === 0 })),
    ),
  );
  const heroDots = h('div', { class: 'cp-hero-dots' }, ...heroIds.map((_, i) => h('i', { 'data-on': i === 0 ? '' : undefined })));
  heroTrack.addEventListener(
    'scroll',
    () => {
      const i = Math.round(heroTrack.scrollLeft / Math.max(1, heroTrack.clientWidth));
      [...heroDots.children].forEach((d, k) => d.toggleAttribute('data-on', k === i));
    },
    { passive: true },
  );
  const hero = h('div', { class: 'cp-photo' }, heroIds.length ? heroTrack : h('div', { class: 'cp-photo-none' }, icon(ICONS.car, 64)), heroIds.length > 1 ? heroDots : null);

  const facts: [WordKey, string, boolean?][] = [];
  if (c.year) facts.push(['year', String(c.year)]);
  if (c.color) facts.push(['colour', c.color]);
  if (c.km) facts.push(['mileage', fmtKm(c.km)]);
  facts.push(['visits', String(page.visits.length)]);
  if (c.vin) facts.push(['vin', c.vin, true]);
  const copyBtn = (v: string) =>
    h(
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
    );
  const g = page.garage;
  const brand = h(
    'div',
    { class: 'cp-brand' },
    h('span', { class: 'cp-logo' }, g.logo ? h('img', { src: g.logo, alt: '', 'data-in': '' }) : (g.name || 'G').trim().slice(0, 1).toUpperCase()),
    h('span', { class: 'cp-brand-name' }, h('b', null, g.name), g.nameAr ? h('small', { dir: 'rtl', lang: 'ar' }, g.nameAr) : null),
    g.maps ? h('a', { class: 'cp-brand-map', href: g.maps, target: '_blank', rel: 'noopener', 'aria-label': w('directions') }, icon(ICONS.map, 18), h('span', null, w('directions'))) : null,
  );
  const head = h(
    'header',
    { class: 'cp-head' },
    hero,
    h(
      'div',
      { class: 'cp-head-text' },
      h('h1', null, c.title || w('title')),
      h('div', { class: 'cp-head-row' }, c.plate ? plateChip(c.plate) : null, live ? pill(live.state, live) : null),
      h('p', { class: 'cp-hello' }, page.customer.name ? w('hello', { name: page.customer.name.replace(/\s+/g, ' ').trim() }) : w('helloNone')),
    ),
    h('dl', { class: 'cp-facts' }, ...facts.map(([k, v, copy]) => h('div', { class: 'cp-fact', 'data-wide': copy ? '' : undefined }, h('dt', null, w(k)), h('dd', null, copy ? copyBtn(v) : k === 'visits' ? h('span', { 'data-count': v }, v) : v)))),
    // v1.63 (the owner: «WhatsApp номер и прямой звонок, мой номер, тот же номер, который у меня в WhatsApp»): the number, both ways.
    digits
      ? h(
          'div',
          { class: 'cp-reach' },
          h('a', { class: 'cp-reach-btn', 'data-kind': 'wa', href: `https://wa.me/${digits}`, target: '_blank', rel: 'noopener' }, icon(ICONS.whatsapp, 22), h('span', null, h('b', null, w('whatsapp')), h('small', null, fmtPhone(digits)))),
          h('a', { class: 'cp-reach-btn', 'data-kind': 'call', href: `tel:+${digits}` }, icon(ICONS.phone, 22), h('span', null, h('b', null, w('call')), h('small', null, fmtPhone(digits)))),
        )
      : null,
    mileage(page, fmt),
  );

  /* ----- The round videos of the repair (v1.59; v1.63 — the work it shows on the left, the circle on the right); a visit a group. ----- */
  // A visit's circles in the order they were recorded (the repair as it went); the visit now first, then the newest.
  const groups: CircleGroup[] = [...(live ? [live] : []), ...past]
    .map((v) => ({ v, ids: page.media.filter((m) => m.round && m.visit === v.id).sort((a, b) => a.at.localeCompare(b.at)).map((m) => m.id) }))
    .filter((x) => x.ids.length)
    .map(({ v, ids }, i, all) => ({
      id: v.id,
      ids,
      ...(all.length > 1 ? { head: v === live ? `${w('now')} · №${v.number}` : `${fmtDay(v.at)} · №${v.number}` } : {}),
      open: kept.folds.get(v.id) ?? i === 0,
    }));
  const roundsN = groups.reduce((n, g) => n + g.ids.length, 0);
  const circles = roundsN
    ? h('section', { class: 'cp-section', id: 'circles' }, h('h2', null, w('circles'), h('span', { class: 'cp-count' }, String(roundsN))), circleList(ctx, groups, (gid, open) => kept.folds.set(gid, open)))
    : null;

  /* ----- v1.63 (the owner: «под кружочками все фотографии из заметки этого заказа»): every photo and video of the notes, a visit a group. ----- */
  const shots = [...(live ? [live] : []), ...past]
    .map((v) => ({ v, ids: page.media.filter((m) => m.note && !m.round && m.visit === v.id).sort((a, b) => a.at.localeCompare(b.at)).map((m) => m.id) }))
    .filter((x) => x.ids.length);
  const shotsN = shots.reduce((n, x) => n + x.ids.length, 0);
  const photos = shotsN
    ? h(
        'section',
        { class: 'cp-section', id: 'photos' },
        h('h2', null, w('photos'), h('span', { class: 'cp-count' }, String(shotsN))),
        ...shots.map(({ v, ids }) =>
          h(
            'div',
            { class: 'cp-shots' },
            shots.length > 1 ? h('div', { class: 'cp-sub' }, v === live ? `${w('now')} · №${v.number}` : `${fmtDay(v.at)} · №${v.number}`) : null,
            h('div', { class: 'cp-grid' }, ...ids.map((x) => tile(ctx, x, ids))),
          ),
        ),
      )
    : null;

  /* ----- A visit: when, state, what was asked, in short; each line — its words left, its photos right. ----- */
  const line = (l: PageLine) => {
    // A line's round videos are in its visit's row above it (not twice).
    const media = l.media.filter((x) => !byId.get(x)?.round);
    return h(
      'li',
      { class: 'cp-line', 'data-state': l.state },
      h(
        'div',
        { class: 'cp-line-text' },
        h('div', { class: 'cp-line-name' }, h('span', { class: 'cp-kind', 'data-kind': l.kind }, w(l.kind === 'part' ? 'part' : 'work')), l.state !== 'done' ? h('span', { class: 'cp-line-state' }, w(`line.${l.state}` as WordKey)) : h('span', { class: 'cp-line-done', 'aria-label': w('line.done') }, '✓')),
        h('b', null, l.name, l.qty ? h('span', { class: 'cp-qty' }, ` ×${l.qty}`) : null),
        l.detail ? h('span', { class: 'cp-detail' }, l.detail) : null,
        l.text ? h('p', null, l.text) : null,
      ),
      media.length ? h('div', { class: 'cp-line-media', 'data-n': Math.min(media.length, 2) }, ...media.slice(0, 2).map((x) => tile(ctx, x, media)), media.length > 2 ? h('button', { type: 'button', class: 'cp-th-more', onclick: () => ctx.open(media, 2) }, w('more', { n: media.length - 2 })) : null) : null,
    );
  };
  /** The damage noted at check-in (v1.59 — a list; the car in 3D is gone): a point's number in its colour, the part, the kind, its photos. */
  const marks = (v: PageVisit) =>
    v.marks.length
      ? h(
          'div',
          { class: 'cp-marks-block' },
          h('div', { class: 'cp-sub' }, w('marksOf')),
          h(
            'div',
            { class: 'cp-marks' },
            ...v.marks.map((m) =>
              h(
                m.media.length ? 'button' : 'div',
                { ...(m.media.length ? { type: 'button', onclick: () => ctx.open(m.media, 0) } : {}), class: 'cp-mark' },
                h('span', { class: 'cp-mark-n', style: `background:${DAMAGE_COLORS[m.type]}` }, String(m.n)),
                h('span', { class: 'cp-mark-text' }, h('b', null, m.partWords), h('span', null, m.typeWords)),
                m.media.length ? h('span', { class: 'cp-mark-photos' }, ...m.media.slice(0, 2).map((x) => still(ctx, x))) : null,
              ),
            ),
          ),
        )
      : null;
  const visitBody = (v: PageVisit, now: boolean) => {
    // v1.63: the notes' photos have their own section below — not twice.
    const loose = v.media.filter((x) => !byId.get(x)?.round && !byId.get(x)?.note);
    return [
      now && v.state !== 'booked' ? steps(v.state) : null,
      team(v),
      now ? timeline(v, true, fmt) : null,
      now && digits
        ? h(
            'div',
            { class: 'cp-chips cp-quick' },
            h('a', { class: 'cp-chip', href: wa('waStatus', { n: v.number }), target: '_blank', rel: 'noopener' }, icon(ICONS.message, 15), w('askStatus')),
            h('a', { class: 'cp-chip', href: wa('waAsk', { n: v.number }), target: '_blank', rel: 'noopener' }, icon(ICONS.whatsapp, 15), w('askMaster')),
          )
        : null,
      v.complaint ? h('p', { class: 'cp-asked' }, h('span', null, w('asked')), `«${v.complaint}»`) : null,
      v.summary ? h('p', { class: 'cp-summary' }, h('span', { class: 'cp-ai cp-ai-s' }, icon(ICONS.sparkle, 12)), h('span', null, v.summary)) : null,
      v.lines.length ? h('ul', { class: 'cp-lines' }, ...v.lines.map(line)) : null,
      loose.length ? h('div', { class: 'cp-strip' }, ...loose.map((x) => tile(ctx, x, loose))) : null,
      marks(v),
      checks(v, fmt),
      now ? null : timeline(v, false, fmt),
    ];
  };
  const visitHead = (v: PageVisit) =>
    h(
      'div',
      { class: 'cp-visit-head' },
      h('div', null, h('b', null, v.state === 'booked' ? fmtDay(v.at, true) : v.until && fmtDay(v.until) !== fmtDay(v.at) ? `${fmtDay(v.at)} – ${fmtDay(v.until)}` : fmtDay(v.at)), h('span', { class: 'cp-muted' }, [w('visitNo', { n: `№${v.number}` }), v.km ? fmtKm(v.km) : ''].filter(Boolean).join(' · '))),
      pill(v.state, v),
    );

  const nowSection = live
    ? h(
        'section',
        { class: 'cp-section', id: 'now' },
        h('h2', null, w('now'), liveMark(page.made)),
        h('article', { class: 'cp-visit', 'data-now': '' }, visitHead(live), ...visitBody(live, true)),
      )
    : null;

  /** The parts below the first screen: made a frame after it (the car, its visit now, its videos and photos are on the screen first). */
  const later = () => {
    // v1.63: «Service history» is gone (the owner: «непонятно… полностью убрать этот блок»).
    const visitsBy = [...(live ? [live] : []), ...past];
    const vHead = (v: PageVisit, many: boolean) => (many ? h('div', { class: 'cp-sub' }, v === live ? `${w('now')} · №${v.number}` : `${fmtDay(v.at)} · №${v.number}`) : null);

    /* ----- v1.63: the quotes the customer agreed to — each version, what changed since the one before, its money, its PDF. ----- */
    const quoted = visitsBy.filter((v) => v.quotes?.length);
    const quoteCard = (v: PageVisit, q: PageQuote, last: boolean) => {
      const key = `q:${q.id}`;
      const open = kept.folds.get(key) ?? last;
      const changes: [string, string][] = [...(q.added ?? []).map((x): [string, string] => ['add', x]), ...(q.removed ?? []).map((x): [string, string] => ['off', x]), ...(q.repriced ?? []).map((x): [string, string] => ['price', x])];
      const body = h(
        'div',
        { class: 'cp-fold-in' },
        changes.length
          ? h(
              'div',
              { class: 'cp-q-changes' },
              h('div', { class: 'cp-sub' }, w('quoteChanged')),
              h('ul', null, ...changes.map(([kind, name]) => h('li', { 'data-sign': kind }, h('span', { class: 'cp-q-sign', 'aria-hidden': 'true' }, kind === 'add' ? '+' : kind === 'off' ? '−' : '≈'), h('span', null, kind === 'price' ? w('quotePrice', { name }) : kind === 'off' ? w('quoteOff', { name }) : name)))),
            )
          : null,
        h(
          'ul',
          { class: 'cp-q-lines' },
          ...q.lines.map((l) => h('li', null, h('span', { class: 'cp-q-name' }, h('b', null, l.name, l.qty > 1 ? h('span', { class: 'cp-qty' }, ` ×${l.qty}`) : null), l.detail ? h('small', null, l.detail) : null), h('span', { class: 'cp-q-sum' }, fmtAed(l.gross)))),
        ),
        h(
          'dl',
          { class: 'cp-q-totals' },
          q.discount ? [h('div', null, h('dt', null, w('quoteBefore')), h('dd', null, fmtAed(q.before ?? q.total + q.discount))), h('div', { 'data-off': '' }, h('dt', null, w('quoteDiscount')), h('dd', null, `−${fmtAed(q.discount)}`))] : [],
          h('div', { 'data-total': '' }, h('dt', null, w('quoteTotal')), h('dd', null, fmtAed(q.total))),
          q.vat ? h('div', { 'data-vat': '' }, h('dt', null, w('quoteVat')), h('dd', null, fmtAed(q.vat))) : null,
        ),
        q.file ? h('a', { class: 'cp-btn cp-q-pdf', href: src(q.file, 'blob'), target: '_blank', rel: 'noopener' }, icon(ICONS.doc, 18), w('quotePdf')) : null,
      );
      const card = h(
        'article',
        { class: 'cp-quote', 'data-open': open ? '' : undefined, 'data-quote': q.n },
        h(
          'button',
          {
            type: 'button',
            class: 'cp-quote-head',
            'aria-expanded': String(open),
            onclick: (e: Event) => {
              const now = !card.hasAttribute('data-open');
              card.toggleAttribute('data-open', now);
              (e.currentTarget as HTMLElement).setAttribute('aria-expanded', String(now));
              kept.folds.set(key, now);
            },
          },
          h('span', { class: 'cp-quote-name' }, h('b', null, (v.quotes?.length ?? 0) > 1 ? w('quoteN', { n: q.n }) : w('quoteOne')), h('small', null, w('quoteAgreed', { when: fmtDay(q.at, true) }))),
          h('span', { class: 'cp-quote-total' }, fmtAed(q.total)),
          h('span', { class: 'cp-chevron', 'aria-hidden': 'true' }, icon(ICONS.chevron, 18)),
        ),
        h('div', { class: 'cp-fold' }, body),
      );
      return card;
    };
    /** Under a visit's quotes: what was paid (an advance, or more) and what is left to pay. */
    const moneyOf = (v: PageVisit) =>
      v.paid || v.left
        ? h(
            'dl',
            { class: 'cp-q-money' },
            v.paid ? h('div', null, h('dt', null, w('paid')), h('dd', null, fmtAed(v.paid))) : null,
            v.left ? h('div', { 'data-left': '' }, h('dt', null, w('leftToPay')), h('dd', null, fmtAed(v.left))) : h('div', { 'data-done': '' }, h('dt', null, w('paidAll')), h('dd', null, '✓')),
          )
        : null;
    const quotesSection = quoted.length
      ? h(
          'section',
          { class: 'cp-section', id: 'quotes' },
          h('h2', null, w('quotes')),
          ...quoted.map((v) => h('div', { class: 'cp-q-visit' }, vHead(v, quoted.length > 1), ...(v.quotes ?? []).map((q, k, all) => quoteCard(v, q, k === all.length - 1)), moneyOf(v))),
        )
      : null;

    /* ----- v1.63: the garage's recommendations — what it advises for the car (a price only when the garage put one). ----- */
    const advised = visitsBy.filter((v) => v.advice?.length);
    const adviceRow = (a: PageAdvice) => h('li', null, h('span', { class: 'cp-q-name' }, h('b', null, a.name, a.qty ? h('span', { class: 'cp-qty' }, ` ×${a.qty}`) : null), a.detail ? h('small', null, a.detail) : null), a.gross ? h('span', { class: 'cp-q-sum' }, fmtAed(a.gross)) : null);
    const adviceSection = advised.length
      ? h(
          'section',
          { class: 'cp-section', id: 'advice' },
          h('h2', null, w('advice'), h('span', { class: 'cp-count' }, String(advised.reduce((n, v) => n + (v.advice?.length ?? 0), 0)))),
          h('p', { class: 'cp-hint' }, w('adviceHint')),
          ...advised.map((v) => h('div', { class: 'cp-q-visit' }, vHead(v, advised.length > 1), h('ul', { class: 'cp-q-lines cp-advice' }, ...(v.advice ?? []).map(adviceRow)))),
          digits ? h('div', { class: 'cp-chips' }, h('a', { class: 'cp-chip', href: wa('waAdvice'), target: '_blank', rel: 'noopener' }, icon(ICONS.whatsapp, 15), w('adviceAsk'))) : null,
        )
      : null;
    return { quotesSection, adviceSection };
  };

  // (a server with no AI says so: no assistant is offered that would only refuse)
  const helps = (page as ClientPage & { ai?: boolean }).ai !== false;
  const helper = assistant(page, async (q, talk) => {
    const r = await fetchJson(`${base}/api/c/${id}/ask`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ q, h: talk }) }, 40_000);
    return { status: r.status, a: (r.body as { a?: string } | undefined)?.a };
  });

  /* ----- The sections' links: the one in sight marked. ----- */
  const sections = (
    [
      [!!nowSection, 'now', 'nav.now'],
      [!!circles, 'circles', 'nav.circles'],
      [!!photos, 'photos', 'nav.photos'],
      [page.visits.some((v) => v.quotes?.length), 'quotes', 'nav.quotes'],
      [page.visits.some((v) => v.advice?.length), 'advice', 'nav.advice'],
      [helps, 'ask', 'nav.ask'],
    ] as [boolean, string, WordKey][]
  ).filter(([on]) => on);
  const nav = h('nav', { class: 'cp-nav', 'aria-label': c.title }, ...sections.map(([, to, k]) => h('a', { href: `#${to}`, class: 'cp-nav-a', 'data-to': to, onclick: (e: Event) => (e.preventDefault(), document.getElementById(to)?.scrollIntoView({ behavior: 'smooth', block: 'start' })) }, w(k))));
  const spy = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const a = nav.querySelector(`[data-to="${e.target.id}"]`) as HTMLElement | null;
        nav.querySelectorAll('[data-on]').forEach((x) => x.removeAttribute('data-on'));
        a?.setAttribute('data-on', '');
        a && nav.scrollTo({ left: a.offsetLeft - 16, behavior: 'smooth' });
      }
    },
    { rootMargin: '-45% 0px -50% 0px' },
  );

  /* ----- Always at the bottom: WhatsApp, a call, a question. ----- */
  const bar = h(
    'div',
    { class: 'cp-bar' },
    h(
      'div',
      { class: 'cp-bar-in' },
      digits ? h('a', { class: 'cp-bar-btn', href: `https://wa.me/${digits}`, target: '_blank', rel: 'noopener' }, icon(ICONS.whatsapp, 20), w('whatsapp')) : null,
      digits ? h('a', { class: 'cp-bar-btn', href: `tel:+${digits}` }, icon(ICONS.phone, 20), w('call')) : null,
      helps ? h('button', { type: 'button', class: 'cp-bar-btn cp-bar-ask', onclick: () => helper.open() }, icon(ICONS.sparkle, 18), w('askShort')) : null,
    ),
  );

  const lastDone = !live ? past.find((v) => v.state === 'done') : undefined;
  const rateCard =
    lastDone && lastDone.lines.length && Date.now() - new Date(lastDone.until ?? lastDone.at).getTime() < 45 * 86_400_000
      ? rating(page, lastDone, async (stars, text) => {
          const r = await fetchJson(`${base}/api/c/${id}/rate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ visit: lastDone.id, stars, text }) }, 20_000);
          if (r.status !== 200) toast(w('rateFailed'));
          return r.status === 200;
        })
      : null;
  const next = nextService(page, fmt, wa('waBook'));

  const footer = h(
    'footer',
    { class: 'cp-foot' },
    h('span', { class: 'cp-logo cp-logo-l' }, g.logo ? h('img', { src: g.logo, alt: '', 'data-in': '' }) : (g.name || 'G').trim().slice(0, 1).toUpperCase()),
    h('b', null, page.garage.name),
    g.nameAr ? h('span', { class: 'cp-muted', dir: 'rtl', lang: 'ar' }, g.nameAr) : null,
    page.garage.address ? h('span', { class: 'cp-muted' }, page.garage.address) : null,
    h('div', { class: 'cp-chips cp-foot-chips' }, g.maps ? h('a', { class: 'cp-chip', href: g.maps, target: '_blank', rel: 'noopener' }, icon(ICONS.map, 15), w('directions')) : null, digits ? h('a', { class: 'cp-chip', href: wa('waBook'), target: '_blank', rel: 'noopener' }, icon(ICONS.calendar, 15), w('nextBook')) : null),
    h('span', { class: 'cp-muted cp-foot-time' }, w('updated', { at: fmtDay(page.made, true) })),
  );

  const y = window.scrollY;
  // v1.63: the rating at the very bottom (the owner: «этот опрос… перенести на самый вниз»).
  const main = h('main', { class: 'cp' }, brand, stale ? h('div', { class: 'cp-stale' }, w('saved')) : null, head, nav, nowSection, circles, photos);
  for (const el of [nowSection, circles, photos]) el?.setAttribute('data-reveal', '');
  root.replaceChildren(main, ...(digits || helps ? [bar] : []));
  // Alive: parts come up into place, numbers count, «updated N min ago» stays true.
  reveal(main);
  counters(main);
  window.clearInterval(ticker);
  ticker = agoTicker(main, agoWords);
  // The rest a frame later — the first screen is not kept waiting for the quotes.
  const drawn = ++drawing;
  requestAnimationFrame(() =>
    setTimeout(() => {
      if (drawn !== drawing) return;
      const rest = later();
      for (const el of [rest.quotesSection, rest.adviceSection, helps ? helper.card : null, rateCard]) el?.setAttribute('data-reveal', '');
      main.append(...[rest.quotesSection, rest.adviceSection, next, helps ? helper.card : null, rateCard, footer].filter((x): x is HTMLElement => !!x));
      for (const [, to] of sections) {
        const el = document.getElementById(to);
        if (el) spy.observe(el);
      }
      reveal(main);
      counters(main);
      if (y) window.scrollTo(0, y);
    }, 0),
  );
}

/** The plate as the emirate's: its code and number (the emirate's name small). */
function plateChip(p: { emirate: string; code: string; number: string }) {
  return h('span', { class: 'cp-plate' }, p.code ? h('span', { class: 'cp-plate-code' }, p.code) : null, h('span', { class: 'cp-plate-no' }, p.number), h('span', { class: 'cp-plate-em' }, p.emirate));
}

/* ---------- Start, and the page kept up to date ---------- */

let shown = '';
let base = '';
async function look(first: boolean, keptPage?: { page: ClientPage; base: string }) {
  let got: Got = base ? await fetchJson(`${base}/api/c/${id}`) : { status: 0 };
  // Not there (the garage's computer restarted — its address changed): the address it left, sealed with the code.
  if (got.status === 0 || got.status >= 500) {
    // (the commercial server is where the build says: no relay is asked)
    const found = SERVER ? undefined : await readRelay(RELAY, g);
    if (found?.u && found.u !== base) {
      base = found.u;
      warm(base);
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
    const { made: _made, ...same } = page;
    const now = JSON.stringify([same, base]);
    // The same page as shown: nothing drawn again under the finger.
    if (now !== shown) {
      const was = shown;
      shown = now;
      render(page, base, false);
      if (was && !first) toast(w('fresh'));
    }
    return;
  }
  // v1.143.5 (the audit Б-07): the link turned off while the page is open — it goes from the screen and from this phone's memory at once
  // (from the start: whatever is open over the page goes too).
  const gone = got.status === 410 || (got.status === 404 && (got.body as { ok?: boolean } | undefined)?.ok === false);
  if (!first) {
    if (gone) {
      localStorage.removeItem(PAGE_KEY);
      location.reload();
    }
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
  if (got.status === 429) return note('away', 'awayHint');
  if (keptPage?.page) render(keptPage.page, keptPage.base, true);
  else note('away', 'awayHint');
}

/** A connection to the garage's server opened ahead (for its data and for its pictures). */
const warmed = new Set<string>();
function warm(url: string) {
  let origin = '';
  try {
    origin = new URL(url).origin;
  } catch {
    return;
  }
  if (!origin || warmed.has(origin)) return;
  warmed.add(origin);
  document.head.append(h('link', { rel: 'preconnect', href: origin, crossorigin: '' }), h('link', { rel: 'preconnect', href: origin }));
}

function toast(text: string) {
  const t = h('div', { class: 'cp-toast', role: 'status' }, text);
  document.body.append(t);
  setTimeout(() => t.setAttribute('data-out', ''), 2200);
  setTimeout(() => t.remove(), 2600);
}

async function start() {
  setWords(lang);
  if (!g || !id || !/^[\w-]{8,64}$/.test(id) || g.length < 6) return note('broken', 'brokenHint');
  let keptPage: { page: ClientPage; base: string } | undefined;
  try {
    keptPage = JSON.parse(localStorage.getItem(PAGE_KEY) ?? 'null') ?? undefined;
  } catch {
    keptPage = undefined;
  }
  if (keptPage?.page) {
    const { made: _made, ...same } = keptPage.page;
    shown = JSON.stringify([same, keptPage.base]);
    render(keptPage.page, keptPage.base, false);
  } else root.replaceChildren(h('main', { class: 'cp cp-note' }, h('div', { class: 'cp-spin' }), h('p', { class: 'cp-muted' }, w('loading'))));
  base = devServer() ?? (SERVER || (localStorage.getItem(ADDR_KEY) ?? keptPage?.base ?? ''));
  // The way to the garage's server opened before anything is asked of it (its name, TLS — a tunnel's few hundred ms saved).
  warm(base);
  await look(true, keptPage);
  // Kept up to date while it is open: every minute and a half, and when the phone comes back to it.
  setInterval(() => document.visibilityState === 'visible' && void look(false), 90_000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void look(false));
}

// Another link opened in the same tab: that page, from the start.
window.addEventListener('hashchange', () => location.reload());

void start();
