import { h } from '../client/dom';
import { carousel, picture, unavailable, viewer } from './photos';
import type { Cmd } from './queue';
import { confirmSheet, correctSheet, gotSheet, installedSheet, photoSheet, qtyText, rejectSheet, type Ctx } from './sheets';
import { t, type Key } from './strings';
import type { Option, Part, Photo, Question } from './types';
import { button, ico, ltr, type IconName } from './ui';
import { allSaid, answers, attrsShown, numbersDiffer, toneOf, wantOf, when } from './util';

/* One part: its picture, its name, what is not said yet, where it stands and what may be said of it. */

const FACE: Record<Part['status'], [IconName, Key]> = {
  legacy: ['doc', 'stDraft'],
  draft: ['doc', 'stDraft'],
  clarify: ['question', 'stClarify'],
  awaiting: ['clock', 'stAwaiting'],
  confirmed: ['check', 'stConfirmed'],
  oem: ['check', 'stConfirmed'],
  ready: ['check', 'stConfirmed'],
  ordered: ['cart', 'stOrdered'],
  received: ['box', 'stReceived'],
  verified: ['check', 'stVerified'],
  installed: ['tool', 'stInstalled'],
  correction: ['pencil', 'stCorrection'],
  rejected: ['close', 'stRejected'],
  wrong: ['alert', 'stWrong'],
  returned: ['back', 'stReturned'],
  cancelled: ['close', 'stReturned'],
};
const plate = (tone: string, name: IconName, word: string) => h('span', { class: `state ${tone}` }, ico(name, 16), h('span', null, word));
const face = (p: Part) => {
  const [name, word] = FACE[p.status] ?? FACE.draft;
  return plate(toneOf(p), name, t(word));
};

/** A received part: what came first, the old one after — to hold one against the other. */
const NEW = ['part', 'label', 'box', 'compare'];
export function photosOf(p: Part): Photo[] {
  const all: Photo[] = [...p.photos, ...p.diagrams];
  return p.got ? [...all.filter((x) => NEW.includes(x.kind)), ...all.filter((x) => !NEW.includes(x.kind))] : all;
}

export interface CardState {
  said: Record<string, string>;
  /** «Change my answer» was tapped. */
  open: boolean;
  /** What the garage said no to, in words; gone by a tap. */
  notice?: string;
  pending?: Cmd;
  stuck: boolean;
}
export interface CardOps {
  reopen: () => void;
  forget: () => void;
  resend: () => void;
}

const VIN: Record<Part['vin'], Key> = { ok: 'vinOk', open: 'vinOpen', bad: 'vinBad', none: 'vinNone' };
/** The numbers, only when the garage gives them (it gives a checked one). */
function numbers(p: Part): HTMLElement | null {
  if (p.got && (p.got.pn || p.got.orderedPn)) {
    const differ = numbersDiffer(p.got.pn, p.got.orderedPn);
    const row = (word: string, pn: string) => h('div', null, h('span', null, word), pn ? ltr(pn, 'pn') : h('span', { class: 'none' }, t('noNumber')));
    return h('div', { class: `numbers${differ ? ' differ' : ''}` }, row(t('orderedNo'), p.got.orderedPn), row(t('receivedNo'), p.got.pn), differ ? h('p', null, ico('alert', 16), t('numbersDiffer')) : null);
  }
  if (!p.pn) return null;
  return h('div', { class: 'numbers' }, h('div', null, h('span', null, t('partNo')), ltr(p.pn, 'pn')), h('p', { class: p.vin }, ico(p.vin === 'ok' ? 'check' : p.vin === 'bad' ? 'alert' : 'question', 16), t(VIN[p.vin])));
}

function optionCard(o: Option, any: boolean, pick: () => void): HTMLButtonElement {
  return h(
    'button',
    { type: 'button', class: 'opt', role: 'radio', 'data-v': o.v, onclick: pick },
    // (none of the choices has a photo — the words stand in a low strip, not in an empty picture)
    h('span', { class: `optpic${any ? '' : ' low'}` }, o.photo ? picture({ media: o.photo, kind: 'sample' }, 'card', 4 / 3) : unavailable(true)),
    h('span', { class: 'optword' }, ltr(o.label, 'name'), o.labelIn && o.labelIn !== o.label ? h('span', { class: 'in' }, o.labelIn) : null, o.where ? h('span', { class: 'where' }, o.whereIn || o.where) : null),
  );
}

function question(q: Question, said: Record<string, string>, changed: () => void, none: () => void): HTMLElement {
  const head = h('div', { class: 'ask' }, h('b', { dir: 'auto' }, q.labelIn || q.label), q.labelIn && q.labelIn !== q.label ? h('span', { class: 'in', dir: 'ltr' }, q.label) : null, q.need ? null : h('span', { class: 'in' }, t('ifKnown')));
  if (q.kind === 'pick') {
    const list = q.options ?? [];
    const any = list.some((o) => o.photo);
    const cards = list.map((o) =>
      optionCard(o, any, () => {
        // Needed — another choice only; not needed — may be left unsaid again.
        if (said[q.k] === o.v && !q.need) delete said[q.k];
        else said[q.k] = o.v;
        mark();
        changed();
      }),
    );
    const mark = () => cards.forEach((c, i) => c.setAttribute('aria-checked', String(said[q.k] === list[i].v)));
    mark();
    return h(
      'div',
      { class: 'q', 'data-q': q.k },
      head,
      h('div', { class: 'opts', role: 'radiogroup', 'aria-label': q.labelIn || q.label }, ...cards, q.need ? h('button', { type: 'button', class: 'opt noneof', 'data-none': true, onclick: none }, ico('camera', 26), h('span', null, t('noneOf'))) : null),
    );
  }
  const bad = h('div', { class: 'hint bad', role: 'alert' });
  const input = h('input', {
    type: 'text',
    inputmode: q.kind === 'number' ? 'decimal' : 'text',
    value: said[q.k] ?? '',
    maxlength: q.kind === 'number' ? 10 : 120,
    dir: q.kind === 'number' ? 'ltr' : 'auto',
    'aria-label': q.labelIn || q.label,
    oninput: () => {
      said[q.k] = input.value;
      const wrong = !!input.value.trim() && !answers(q, input.value);
      bad.textContent = wrong && q.kind === 'number' ? (q.min !== undefined && q.max !== undefined ? t('fromTo', { a: q.min, b: q.max }) : t('aNumber')) : '';
      changed();
    },
  });
  return h('div', { class: 'q', 'data-q': q.k }, head, h('div', { class: 'typed' }, input, q.unit ? ltr(q.unit) : null), bad, q.need ? button('text', 'camera', t('noneOf'), none) : null);
}

export function partCard(ctx: Ctx, p: Part, st: CardState, ops: CardOps): HTMLElement {
  const want = wantOf(p);
  const photos = photosOf(p);
  const wide = want === 'confirm' || want === 'check' || st.open;
  const addPhoto = () => photoSheet(ctx, p);
  const open = (i: number) => viewer(photos, i);
  const correct = () => correctSheet(ctx, p);
  const line = (...x: (Node | string | null)[]) => h('p', { class: 'line' }, ...x);

  const what = h('div', { class: 'what' }, h('h3', null, ltr(p.name, 'name')), p.nameIn && p.nameIn !== p.name ? h('div', { class: 'in big' }, p.nameIn) : null, qtyText(p));
  const tags = [p.kind ? t(`kind_${p.kind}` as Key) : '', ...attrsShown(p)].filter(Boolean);
  const facts = [
    tags.length ? h('div', { class: 'tags' }, ...tags.map((x) => h('span', { dir: 'auto' }, x))) : null,
    numbers(p),
    // (on a card he is done with — only when it was asked in other words)
    !wide && p.first.text.trim().toUpperCase() === p.name ? null : line(t('askedAs'), ' ', h('bdi', null, `“${p.first.text}”`), ' · ', p.first.by === 'Manager' ? t('manager') : h('bdi', null, p.first.by)),
  ];

  // What was said, by whom and when (the garage's clock).
  const story: (Node | null)[] = [
    p.conf ? h('div', { class: 'stamp green' }, ico('check', 20), h('div', null, h('b', null, t('confirmedBy'), ' ', h('bdi', null, p.conf.by)), h('span', { dir: 'ltr' }, when(p.conf.at)))) : null,
    p.again && want === 'confirm' ? h('div', { class: 'stamp orange' }, ico('refresh', 20), h('div', null, h('b', null, t('again')))) : null,
    p.refusal ? h('div', { class: 'stamp red' }, ico('close', 20), h('div', null, h('b', { dir: 'auto' }, p.refusal.reason || t('stRejected')), h('span', { dir: 'ltr' }, when(p.refusal.at)))) : null,
    p.correction ? h('div', { class: 'stamp red' }, ico('pencil', 20), h('div', null, h('b', { dir: 'auto' }, p.correction.note || t('stCorrection')), h('span', { dir: 'ltr' }, when(p.correction.at)))) : null,
    p.check ? h('div', { class: `stamp ${p.check.ok ? 'green' : 'red'}` }, ico(p.check.ok ? 'check' : 'alert', 20), h('div', null, h('b', null, t(p.check.ok ? 'rightPart' : 'wrongPart'), ' · ', h('bdi', null, p.check.by)), h('span', { dir: 'ltr' }, when(p.check.at)))) : null,
    p.installed ? h('div', { class: 'stamp green' }, ico('tool', 20), h('div', null, h('b', null, t('stInstalled')), h('span', { dir: 'ltr' }, when(p.installed)))) : null,
  ];

  const acts = h('div', { class: 'acts' });
  const pair = (...x: HTMLElement[]) => h('div', { class: 'pair' }, ...x);
  const fix = () => button('soft', 'pencil', t('correct'), correct, { 'data-do': 'correct' });
  const no = () => button('soft', 'close', t('reject'), () => rejectSheet(ctx, p), { 'data-do': 'reject', class: 'btn soft red' });
  const drawActs = () => {
    if (st.pending) {
      acts.replaceChildren(
        st.stuck
          ? h('div', { class: 'wait stuck', role: 'status' }, ico('clock', 20), h('span', null, t('notSent')), button('text', undefined, t('sendNow'), ops.resend, { 'data-do': 'resend' }))
          : h('div', { class: 'wait', role: 'status' }, t('sending')),
      );
      return;
    }
    const out: (Node | null)[] = [];
    if (p.got && p.status !== 'installed') {
      if (want === 'check' || st.open)
        out.push(
          pair(
            button('main', 'check', t('rightPart'), () => gotSheet(ctx, p, true, numbers(p)), { 'data-do': 'right' }),
            button('soft', 'close', t('wrongPart'), () => gotSheet(ctx, p, false, numbers(p)), { 'data-do': 'wrong', class: 'btn soft red' }),
          ),
        );
      if (want === 'install') out.push(button('main', 'tool', t('installed'), () => installedSheet(ctx, p), { 'data-do': 'installed' }));
    } else if (!p.got) {
      const may = !p.conf && (want === 'confirm' || p.status === 'ordered' || st.open);
      if (may) out.push(allSaid(p, st.said) ? button('main', 'check', t('confirm'), () => confirmSheet(ctx, p, { ...st.said }), { 'data-do': 'confirm' }) : h('div', { class: 'first' }, ico('question', 18), t('answerFirst')));
      if (may || st.open) out.push(pair(fix(), no()));
    }
    const quiet = [
      wide && photos.length ? button('text', 'camera', t('addPhoto'), addPhoto, { 'data-do': 'photo' }) : null,
      !st.open && want !== 'confirm' && want !== 'check' && !p.installed && p.status !== 'returned' && !(p.status === 'ordered' && !p.conf) ? button('text', 'pencil', t('change'), ops.reopen, { 'data-do': 'change' }) : null,
    ].filter(Boolean) as Node[];
    if (quiet.length) out.push(h('div', { class: 'quiet' }, ...quiet));
    acts.replaceChildren(...(out.filter(Boolean) as Node[]));
  };
  drawActs();

  const asked = p.conf || p.got ? [] : p.questions;
  const notice = st.notice ? h('div', { class: 'notice', role: 'alert' }, ico('alert', 20), h('span', null, st.notice), h('button', { type: 'button', class: 'x', 'aria-label': t('close'), onclick: ops.forget }, ico('close', 18))) : null;
  const empty = () => h('div', { class: 'stage none' }, unavailable(), button('text', 'camera', t('addPhoto'), addPhoto, { 'data-do': 'photo' }));

  return h(
    'article',
    { class: `part ${wide ? 'wide' : 'low'}`, 'data-part': p.id, 'data-status': p.status, 'aria-label': p.name },
    notice,
    wide
      ? [photos.length ? carousel(photos, open) : empty(), h('div', { class: 'in-card' }, face(p), what, ...facts, ...story, ...asked.map((q) => question(q, st.said, drawActs, correct)), acts)]
      : h('div', { class: 'in-card' }, h('div', { class: 'top' }, h('div', { class: 'mini' }, photos.length ? picture(photos[0], 'thumb', 88 / 66, () => open(0)) : unavailable(true)), h('div', { class: 'side' }, face(p), what)), ...facts, ...story, acts),
  );
}
