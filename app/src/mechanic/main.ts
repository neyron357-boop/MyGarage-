import { h } from '../client/dom';
import { partCard, type CardState } from './card';
import { gate, shut } from './gate';
import { ask, hasVisit, keep, NoNet, OldGarage, putPic, setAskLang, setLink, setVisit, type Reply } from './net';
import { picture, viewer } from './photos';
import { createQueue, type Cmd } from './queue';
import { addSheet, allSheet, langSheet, type Ctx } from './sheets';
import { isLang, LANGS, RTL, setWords, t, type Key, type Lang } from './strings';
import type { Job, Part, View } from './types';
import { button, holdBack, ico, layerOpen, ltr, onBack, round, toast } from './ui';
import { inOrder, parseLink, simple, wantOf, when } from './util';
import './mechanic.css';

/*
 * The mechanic's page (v1.133): the parts of his job, each to be confirmed, corrected or refused — and, when it came, checked. It is
 * opened by a link of his own and his PIN. Everything is decided by the garage's server; the page shows what it answered and never says
 * «confirmed» before that.
 */

const app = document.getElementById('app')!;
const link = parseLink(location.hash);
addEventListener('hashchange', () => location.reload());

/* ---------- His language ---------- */

const saved = keep.get('mg.mech.lang');
let lang: Lang = isLang(saved) ? saved : 'en';
function useLang(l: Lang) {
  lang = l;
  setWords(l);
  setAskLang(l);
  document.documentElement.lang = l;
  document.documentElement.dir = RTL.includes(l) ? 'rtl' : 'ltr';
  document.title = t('pageTitle');
}
function pickLang(l: Lang) {
  if (l === lang || !LANGS.includes(l)) return;
  keep.set('mg.mech.lang', l);
  useLang(l);
  cards.clear();
  draw();
  void again();
}

/* ---------- What is on the screen ---------- */

type Dead = 'cut' | 'link_off' | 'link_expired' | 'no_link' | 'too_many' | 'old' | 'net';
let view: View | undefined;
let seenAt = '';
let locked: { need: 'pin' | 'newpin'; name: string; garage: string } | undefined;
let dead: Dead | undefined;
let offline = false;
/** A link of his own, not of one job: the job opened from the list. */
let openJob = '';
let myJobs: View | undefined;
/** The order of the parts stays as it was while he looks through them: a card he has answered does not jump away from under his eyes. */
let order: string[] = [];
const said = new Map<string, { ver: number; v: Record<string, string> }>();
const opened = new Set<string>();
const notices = new Map<string, string>();
/** Looked at on the screen: the part and its version. */
const seen = new Set<string>();
const KEPT = `mg.mech.view.${link?.k.slice(0, 6) ?? ''}`;

const jobNow = () => view?.job;
const own = new Map<string, Blob>();
const queue = createQueue(`mg.mech.queue.${link?.k.slice(0, 6) ?? ''}`, keep, {
  send: async (body) => {
    const r = await ask(body, typeof body.data === 'string' ? 120_000 : 25_000);
    const blob = own.get(String(body.op));
    if (blob && typeof r.body.media === 'string') {
      putPic(r.body.media, blob);
      own.delete(String(body.op));
    }
    return r;
  },
  change: () => draw(),
  done,
  refused,
  need: (r) => lock(r),
});
const ctx: Ctx = { view: () => view!, job: () => view!.job!, queue, own };

/* ---------- Asking the garage ---------- */

let asked = 0;
let shown = 0;
let mores = 0;
function take(r: Reply, n: number) {
  const v = r.body as unknown as View;
  // An answer older than what is on the screen is not shown.
  if (!v.ok || n < shown || (!v.job && !v.jobs)) return;
  // (an answer about another job than the one that is open)
  if ((v.job && !v.one && v.job.id !== openJob) || (v.jobs && openJob)) return;
  if (v.jobs) myJobs = v;
  shown = n;
  const other = view?.job?.id !== v.job?.id;
  view = v;
  locked = dead = undefined;
  offline = false;
  seenAt = new Date().toISOString();
  keep.set(KEPT, JSON.stringify({ at: seenAt, view: v }));
  if (v.job) sort(other);
  if (v.more && mores < 4) {
    mores += 1;
    setTimeout(() => void refresh(), 3500);
  }
}
function sort(anew: boolean) {
  const parts = inOrder(view?.job?.parts ?? []);
  if (anew) order = parts.map((p) => p.id);
  else {
    const fresh = parts.filter((p) => !order.includes(p.id));
    order = [...fresh.filter((p) => wantOf(p) !== 'none').map((p) => p.id), ...order, ...fresh.filter((p) => wantOf(p) === 'none').map((p) => p.id)];
  }
}
function lock(r: Reply) {
  setVisit(undefined);
  locked = { need: r.body.need === 'newpin' ? 'newpin' : 'pin', name: String(r.body.name ?? ''), garage: String(r.body.garage ?? '') };
  draw();
}
const DEAD = ['link_off', 'link_expired', 'no_link', 'too_many'];

let going: Promise<void> | undefined;
function refresh(anew = false): Promise<void> {
  going ??= (async () => {
    const n = ++asked;
    try {
      const r = await ask({ do: 'view', ...(openJob ? { job: openJob } : {}) });
      if (r.body.need) return lock(r);
      if (r.body.ok) {
        take(r, n);
        if (anew) sort(true);
        if (queue.stuck()) void queue.run();
      } else if (r.body.code === 'no_job' && openJob) {
        openJob = '';
        view = undefined;
        setTimeout(() => void refresh(), 0);
      } else if (DEAD.includes(String(r.body.code))) die(r.body.code as Dead);
      else throw new NoNet(String(r.status));
    } catch (e) {
      if (e instanceof OldGarage) dead = 'old';
      else {
        offline = true;
        if (!view) dead = 'net';
      }
    }
    draw();
  })().finally(() => (going = undefined));
  return going;
}
/** Asked now, not with the question already on its way: another job, another language. */
const again = () => (going ?? Promise.resolve()).then(() => refresh());
/** The link does not open any more: nothing of the job stays on the phone. */
function die(code: Dead) {
  dead = code;
  if (code === 'too_many') return;
  view = undefined;
  keep.set(KEPT, undefined);
}

/* ---------- What became of his words ---------- */

const NEWS: Record<string, Key> = { all: 'nConfirmed', correct: 'nSent', reject: 'nSent', right: 'nChecked', wrong: 'nSent', installed: 'nInstalled', photo: 'nPhoto', add: 'nAdded' };
function done(c: Cmd, r: Reply) {
  c.parts.forEach((id) => (opened.delete(id), notices.delete(id), said.delete(id)));
  take(r, ++asked);
  const did = r.body.did as { conf?: boolean } | undefined;
  // Answered, and something more came of the answer: not confirmed yet, and it is said so.
  // (his answer may have changed the name)
  const name = (c.parts.length === 1 && view?.job?.parts?.find((p) => p.id === c.parts[0])?.name) || c.label;
  if (c.kind === 'confirm' && !did?.conf) toast(t('nMore'));
  else toast(`${t(did?.conf && ['confirm', 'correct', 'add'].includes(c.kind) ? 'nConfirmed' : (NEWS[c.kind] ?? 'nSent'))} · ${name}`, 'good');
}
const WHY: Record<string, Key> = { stale: 'eStale', clarify: 'eClarify', off: 'eOff', gone: 'eOff', no_job: 'eOff', file: 'eFile', name: 'eName', reason: 'eReason', installed: 'eInstalled', not_received: 'eStale', not_checked: 'eStale' };
function refused(c: Cmd, r: Reply) {
  const code = String(r.body.code ?? '');
  if (DEAD.includes(code)) {
    queue.clear();
    die(code as Dead);
    toast(t('eLink'), 'bad');
    return;
  }
  const text = t(code === 'stale' && c.kind === 'all' ? 'eStaleAll' : (WHY[code] ?? 'eOther'));
  const n = ++asked;
  if (code === 'stale') c.parts.forEach((id) => said.delete(id));
  const fresh = r.body.view as View | undefined;
  if (fresh?.job) take({ status: 200, body: fresh as unknown as Reply['body'] }, n);
  else void refresh();
  const here = c.kind === 'all' ? [] : c.parts.filter((id) => view?.job?.parts?.some((p) => p.id === id));
  here.forEach((id) => notices.set(id, text));
  if (!here.length) toast(`${c.label}: ${text}`, 'bad');
  else requestAnimationFrame(() => document.querySelector(`[data-part="${CSS.escape(here[0])}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }));
}

/* ---------- Drawing ---------- */

const cards = new Map<string, { key: string; el: HTMLElement }>();

function cardOf(p: Part): HTMLElement {
  let mine = said.get(p.id);
  // His choices belong to the version they were made on.
  if (!mine || mine.ver !== p.ver) said.set(p.id, (mine = { ver: p.ver, v: {} }));
  const pending = queue.of(p.id);
  const st: CardState = { said: mine.v, open: opened.has(p.id), notice: notices.get(p.id), pending, stuck: !!pending && queue.stuck() };
  const key = JSON.stringify([lang, p, st.open, st.notice, pending?.id, st.stuck, mine.ver]);
  const had = cards.get(p.id);
  if (had?.key === key) return had.el;
  const el = partCard(ctx, p, st, {
    reopen: () => (opened.add(p.id), draw()),
    forget: () => (notices.delete(p.id), draw()),
    resend: () => void queue.run(),
  });
  cards.set(p.id, { key, el });
  if (simple(p)) look(el, p);
  return el;
}

/** A part is seen when its name and quantity were on the screen whole: only then it may be confirmed together with the others. */
const eye = new IntersectionObserver(
  (all) => {
    let more = false;
    for (const x of all) {
      const id = (x.target as HTMLElement).dataset.seen;
      if (!id || !x.isIntersecting || seen.has(id)) continue;
      // Under a sheet it is not looked at: asked again a little later.
      if (layerOpen()) {
        eye.unobserve(x.target);
        setTimeout(() => eye.observe(x.target), 1000);
        continue;
      }
      seen.add(id);
      more = true;
    }
    if (more) drawBar();
  },
  // (0.9: a whole one counts 0.99 when it lies on half a pixel)
  { threshold: 0.9 },
);
const seenKey = (p: Part) => `${p.id}:${p.ver}:${p.mark}`;
function look(el: HTMLElement, p: Part) {
  const what = el.querySelector<HTMLElement>('.what');
  if (!what) return;
  what.dataset.seen = seenKey(p);
  eye.observe(what);
}

const bar = h('div', { class: 'bar' });
function drawBar() {
  const parts = (jobNow()?.parts ?? []).filter((p) => simple(p) && !queue.of(p.id));
  const ready = parts.length > 1 && parts.every((p) => seen.has(seenKey(p)));
  bar.hidden = !ready;
  bar.replaceChildren(...(ready ? [button('main', 'check', t('confirmAll', { n: parts.length }), () => allSheet(ctx, order.map((id) => parts.find((p) => p.id === id)).filter((p): p is Part => !!p)), { 'data-do': 'all' })] : []));
  document.documentElement.classList.toggle('barred', ready);
}

const count = (n: number, word: string, tone: string, want: 'confirm' | 'check') =>
  n ? h('button', { type: 'button', class: `state ${tone}`, 'data-count': want, onclick: () => document.querySelector(`[data-want="${want}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }) }, h('b', { dir: 'ltr' }, String(n)), ' ', word) : null;

function top(v: View): HTMLElement {
  const back = () => {
    openJob = '';
    view = myJobs;
    order = [];
    mores = 0;
    draw();
    void again();
  };
  return h(
    'header',
    { class: 'top' },
    v.job && !v.one ? round('back', t('myJobs'), back, 'flip') : null,
    h('div', { class: 'names' }, h('b', null, h('bdi', null, v.garage)), h('span', null, h('bdi', null, v.me.name))),
    h('button', { type: 'button', class: 'round', 'aria-label': 'Language', 'data-do': 'lang', onclick: () => langSheet(lang, pickLang, signOut) }, ico('globe', 22)),
  );
}
const plate = (x: string) => (x ? h('span', { class: 'plate', dir: 'ltr' }, x) : null);

function head(j: Job): HTMLElement {
  const photo = j.car.photo;
  return h(
    'section',
    { class: 'job' },
    h(
      'div',
      { class: 'carrow' },
      h('div', { class: 'carpic' }, photo ? picture({ media: photo, kind: '' }, 'thumb', 112 / 78, () => viewer([{ media: photo, kind: '' }], 0)) : h('div', { class: 'nopic', 'aria-hidden': 'true' }, ico('car', 30))),
      h('div', { class: 'carwords' }, h('h1', null, ltr(j.car.title)), h('div', { class: 'carline' }, plate(j.car.plate), h('span', { class: 'num' }, t('jobNo'), ' ', h('bdi', { dir: 'ltr' }, String(j.number))))),
    ),
    j.car.vin ? h('p', { class: 'vin' }, 'VIN ', ltr(j.car.vin)) : null,
    j.complaint ? h('p', { class: 'complaint' }, h('span', null, t('complaint')), ' ', h('bdi', null, j.complaint)) : null,
    j.count.wait || j.count.check ? h('div', { class: 'counts' }, count(j.count.wait, t('toConfirm'), 'yellow', 'confirm'), count(j.count.check, t('toCheck'), 'blue', 'check')) : null,
  );
}

function jobPage(v: View, j: Job): HTMLElement[] {
  const parts = order.map((id) => j.parts?.find((p) => p.id === id)).filter((p): p is Part => !!p);
  const list = h('section', { class: 'parts', 'aria-label': t('parts') }, ...parts.map((p) => {
    const el = cardOf(p);
    el.dataset.want = wantOf(p);
    return el;
  }));
  // A part he asked for that has not gone yet: it is not among the parts, and he sees that.
  const waiting = queue.list().filter((c) => c.kind === 'add' && c.job === j.id);
  return [
    top(v),
    head(j),
    parts.length ? list : h('p', { class: 'nothing' }, t(j.parts ? 'noParts' : 'loading')),
    ...waiting.map((c) => h('div', { class: 'part low adding' }, h('div', { class: 'in-card' }, ltr(c.label, 'name'), h('div', { class: 'wait', role: 'status' }, queue.stuck() ? t('notSent') : t('sending'))))),
    button('soft', 'plus', t('addPart'), () => addSheet(ctx), { 'data-do': 'add', class: 'btn soft add' }),
    h('p', { class: 'hint low' }, t('until'), ' ', h('bdi', { dir: 'ltr' }, when(v.until))),
  ];
}

function jobsPage(v: View): HTMLElement[] {
  const list = v.jobs ?? [];
  const go = (j: Job) => {
    openJob = j.id;
    order = [];
    mores = 0;
    view = { ...v, jobs: undefined, job: { ...j, parts: undefined } };
    holdBack();
    draw();
    scrollTo(0, 0);
    void again();
  };
  return [
    top(v),
    h('h1', { class: 'myjobs' }, t('myJobs')),
    list.length
      ? h('div', { class: 'jobs' }, ...list.map((j) => {
          const p = j.car.photo;
          return h(
            'button',
            { type: 'button', class: 'jobrow', 'data-job': j.id, onclick: () => go(j) },
            h('span', { class: 'carpic' }, p ? picture({ media: p, kind: '' }, 'thumb', 88 / 60) : h('span', { class: 'nopic', 'aria-hidden': 'true' }, ico('car', 26))),
            h('span', { class: 'side' }, h('b', null, ltr(j.car.title)), h('span', { class: 'carline' }, plate(j.car.plate), h('span', { class: 'num', dir: 'ltr' }, `#${j.number}`)), j.count.wait || j.count.check ? h('span', { class: 'counts' }, j.count.wait ? h('span', { class: 'state yellow' }, h('b', null, String(j.count.wait)), ' ', t('toConfirm')) : null, j.count.check ? h('span', { class: 'state blue' }, h('b', null, String(j.count.check)), ' ', t('toCheck')) : null) : null),
          );
        }))
      : h('p', { class: 'nothing' }, t('noJobs')),
  ];
}

const DEADS: Record<Dead, { icon: 'link' | 'clock' | 'refresh' | 'alert'; title: Key; text?: Key; again?: boolean }> = {
  cut: { icon: 'link', title: 'dCut', text: 'dCutText' },
  no_link: { icon: 'link', title: 'dCut', text: 'dCutText' },
  link_off: { icon: 'link', title: 'dOff', text: 'dAskNew' },
  link_expired: { icon: 'clock', title: 'dExpired', text: 'dAskNew' },
  too_many: { icon: 'clock', title: 'dMany', text: 'tryLater', again: true },
  old: { icon: 'alert', title: 'oldGarage', again: true },
  net: { icon: 'refresh', title: 'noNet', text: 'dNetText', again: true },
};

let gateKey = '';
function draw() {
  const lost = queue.stuck() && !locked;
  let kids: HTMLElement[];
  let cls = 'page';
  if (dead) {
    const d = DEADS[dead];
    kids = [shut({ icon: d.icon, title: t(d.title), text: d.text && t(d.text), again: d.again ? () => void refresh() : undefined, lang, pickLang })];
    cls = 'page still';
  } else if (locked) {
    // (his PIN half-typed is not thrown away by a drawing of the same screen)
    const key = JSON.stringify([locked, lang]);
    if (gateKey === key && app.querySelector('.gate')) return;
    gateKey = key;
    kids = [gate({ lang, pickLang, send: sendPin, inn: letIn }, locked)];
    cls = 'page still';
  } else if (view?.job) kids = jobPage(view, view.job);
  else if (view?.jobs) kids = jobsPage(view);
  else {
    kids = [h('div', { class: 'loading', role: 'status' }, t('loading'))];
    cls = 'page still';
  }
  if (!locked) gateKey = '';
  if (!dead && !locked && view) {
    if (lost) kids.splice(1, 0, h('div', { class: 'strip orange', role: 'status', 'data-strip': 'unsent' }, ico('clock', 20), h('span', null, t('notSent')), button('text', undefined, t('sendNow'), () => void queue.run())));
    else if (offline) kids.splice(1, 0, h('div', { class: 'strip', role: 'status', 'data-strip': 'offline' }, ico('refresh', 20), h('span', null, t('offline'), ' ', h('bdi', { dir: 'ltr' }, when(seenAt))), button('text', undefined, t('tryAgain'), () => void refresh())));
  }
  const y = scrollY;
  const had = document.activeElement;
  const page = h('div', { class: cls }, ...kids);
  // The places of the swiped pictures are kept: an element taken out and put back starts from the first one.
  const at = [...app.querySelectorAll<HTMLElement>('.track')].filter((x) => x.scrollLeft).map((x) => [x, x.scrollLeft] as const);
  app.replaceChildren(page, bar);
  for (const [x, left] of at) if (x.isConnected) x.scrollLeft = left;
  if (scrollY !== y) scrollTo(0, y);
  if (had instanceof HTMLElement && had !== document.activeElement && had.isConnected && app.contains(had)) had.focus({ preventScroll: true });
  drawBar();
}

/* ---------- In and out ---------- */

async function sendPin(what: 'pin' | 'newpin', pin: string): Promise<Reply | undefined> {
  try {
    const r = await ask({ do: what, pin });
    if (DEAD.includes(String(r.body.code)) && r.body.code !== 'too_many') {
      die(r.body.code as Dead);
      draw();
    }
    return r;
  } catch (e) {
    if (e instanceof OldGarage) {
      dead = 'old';
      draw();
    }
    return undefined;
  }
}
function letIn(session: string) {
  setVisit(session);
  locked = undefined;
  draw();
  void refresh(true).then(() => queue.run());
}
async function signOut() {
  await ask({ do: 'out' }).catch(() => undefined);
  setVisit(undefined);
  keep.set(KEPT, undefined);
  view = undefined;
  openJob = '';
  draw();
  await refresh();
}

/* ---------- By itself ---------- */

/** Written in, or something open over the page: nothing is asked and nothing moves. */
const busy = () => layerOpen() || document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
function wake(back: boolean) {
  if (document.visibilityState !== 'visible' || (dead && dead !== 'net') || !link) return;
  if (queue.list().length) void queue.run();
  if (locked || busy()) return;
  void refresh(back);
}
document.addEventListener('visibilitychange', () => wake(true));
addEventListener('online', () => wake(false));
window.addEventListener('pageshow', (e: PageTransitionEvent) => e.persisted && wake(true));
setInterval(() => wake(false), 60_000);
// What was not sent is tried again more often than the page looks for news.
setInterval(() => {
  if (queue.stuck() && document.visibilityState === 'visible' && !locked && !dead) void queue.run();
  else if (dead === 'net') wake(false);
}, 15_000);
addEventListener('beforeunload', (e) => {
  // A photo not sent yet would be lost with the page.
  if (queue.heavy()) e.preventDefault();
});
onBack(() => {
  if (!openJob || !view?.job) return false;
  app.querySelector<HTMLElement>('.top .flip')?.click();
  return true;
});

/* ---------- The start ---------- */

useLang(lang);
if (!link) {
  dead = 'cut';
  draw();
} else {
  setLink(link);
  keep.drop('mg.mech.view.', KEPT);
  // What was here last time, at once — for the one who has let himself in on this phone.
  try {
    const was = JSON.parse(keep.get(KEPT) || 'null') as { at: string; view: View } | null;
    if (was?.view && hasVisit()) {
      view = was.view;
      seenAt = was.at;
      if (view.job && !view.one) openJob = view.job.id;
      if (view.job) sort(true);
    }
  } catch {
    // asked anew
  }
  draw();
  void refresh(true);
}
