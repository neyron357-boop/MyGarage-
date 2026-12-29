import { h } from '../client/dom';
import { photoField, pickers, takePhoto, type Taken } from './draw';
import { ask, NoNet } from './net';
import { base64 } from './photos';
import type { Queue, Step } from './queue';
import { LANGS, NAMES, t, type Key, type Lang } from './strings';
import type { Heard, Job, Part, View } from './types';
import { button, chips, field, ico, ltr, round, sheet, stepper, toast, words } from './ui';
import { qtyOf, saidOf, SPOTS, spotsIn, uid, withSpots } from './util';
import { recorder } from './voice';

/*
 * What he says of a part, each in a sheet of its own. A sheet speaks of the part as it was on the screen (`ver`, `mark`): changed
 * meanwhile — the garage does not take it and shows the new one.
 */

export interface Ctx {
  view: () => View;
  job: () => Job;
  queue: Queue;
  /** Files he sent, by their step: shown from the phone, not asked back. */
  own: Map<string, Blob>;
}

const base = (ctx: Ctx, p: Part) => ({ job: ctx.job().id, label: p.name, parts: [p.id] });
const of = (p: Part) => ({ part: p.id, ver: p.ver, mark: p.mark });
export const unitWord = (u: string) => ({ pcs: t('uPcs'), set: t('uSet'), l: t('uL'), h: t('uH') })[u.toLowerCase()] ?? u;
export const qtyText = (p: { qty: number; unit: string }) => h('span', { class: 'qty' }, t('qty'), ' ', h('b', { dir: 'ltr' }, String(p.qty)), ` ${unitWord(p.unit)}`);
const title = (p: Part) => h('div', { class: 'who' }, ltr(p.name, 'name'), p.nameIn && p.nameIn !== p.name ? h('span', { class: 'in' }, p.nameIn) : null);
/** The words he says «yes» with, exactly as they are kept — and what they mean in his language. */
const statement = (ctx: Ctx) => h('blockquote', null, h('p', { dir: 'ltr', lang: 'en' }, ctx.view().statement), t('statement') !== ctx.view().statement ? h('p', { class: 'in' }, t('statement')) : null);

/** The steps that send these photos; `media` — what the command names them by; `after` — the drawn ones beside their originals. */
function photoSteps(ctx: Ctx, list: Taken[], part: string, kind?: string) {
  const up: Step[] = [];
  const media: { ref: string; kind: string }[] = [];
  const after: Step[] = [];
  const job = ctx.job().id;
  for (const x of list) {
    const a = uid();
    up.push({ op: a, do: 'upload', job, kind: kind ?? x.kind, data: x.orig.data, thumb: x.orig.thumb });
    ctx.own.set(a, x.orig.blob);
    media.push({ ref: `@${a}`, kind: kind ?? x.kind });
    if (!x.drawn) continue;
    const b = uid();
    up.push({ op: b, do: 'upload', job, kind: 'marked', data: x.drawn.data, thumb: x.drawn.thumb });
    ctx.own.set(b, x.drawn.blob);
    after.push({ op: uid(), do: 'proof', part, media: [`@${b}`], kind: 'marked', of: `@${a}` });
  }
  return { up, media, after };
}

export function confirmSheet(ctx: Ctx, p: Part, said: Record<string, string>) {
  const answers = saidOf(p, said);
  const s = sheet({
    title: t('confirmTitle'),
    cls: 'confirm',
    body: [
      title(p),
      ...p.questions.filter((q) => answers[q.k]).map((q) => {
        const o = q.options?.find((x) => x.v === answers[q.k]);
        return h('div', { class: 'said' }, h('span', null, q.labelIn || q.label), h('b', null, ltr(o ? o.label : [answers[q.k], q.unit].filter(Boolean).join(' '))));
      }),
      qtyText(p),
      h('div', { class: 'car' }, [ctx.job().car.title, ctx.job().car.plate].filter(Boolean).join(' · ')),
      statement(ctx),
    ],
    foot: [
      button('main', 'check', t('confirm'), () => {
        void ctx.queue.add({ ...base(ctx, p), id: uid(), kind: 'confirm', steps: [{ op: uid(), do: 'confirm', ...of(p), ...(Object.keys(answers).length ? { answers } : {}) }] });
        s.close();
      }, { 'data-do': 'yes' }),
    ],
  });
}

export function allSheet(ctx: Ctx, parts: Part[]) {
  const s = sheet({
    title: t('allTitle', { n: parts.length }),
    cls: 'confirm',
    body: [h('ul', { class: 'names' }, ...parts.map((p) => h('li', null, title(p), qtyText(p)))), statement(ctx)],
    foot: [
      button('main', 'check', t('confirmAll', { n: parts.length }), () => {
        void ctx.queue.add({ id: uid(), kind: 'all', job: ctx.job().id, label: t('partsN', { n: parts.length }), parts: parts.map((p) => p.id), steps: [{ op: uid(), do: 'all', parts: parts.map(of) }] });
        s.close();
      }, { 'data-do': 'yes' }),
    ],
  });
}

export function correctSheet(ctx: Ctx, p: Part) {
  let name = p.name;
  let qty = String(p.qty);
  let note = '';
  const photos: Taken[] = [];
  const voice = recorder(() => draw());
  const input = h('input', { type: 'text', value: name, maxlength: 120, dir: 'ltr', lang: 'en', autocapitalize: 'characters', autocomplete: 'off', class: 'caps', 'aria-label': t('partName') });
  const spots = chips(SPOTS.map((v) => ({ v: v as string, word: ltr(v), under: t(`s${v}` as Key) === v ? undefined : t(`s${v}` as Key) })), () => spotsIn(name), (v) => {
    const now = spotsIn(name);
    name = withSpots(name, now.includes(v) ? now.filter((x) => x !== v) : [...now, v]);
    input.value = name;
    draw();
  }, { label: t('place'), many: true, cls: 'spots' });
  input.addEventListener('input', () => {
    name = input.value;
    spots.redraw();
    draw();
  });
  const clean = () => name.trim().toUpperCase().replace(/\s+/g, ' ');
  const anew = () => clean() !== p.name || qtyOf(qty) !== p.qty;
  const some = () => anew() || !!note.trim() || photos.length > 0 || !!voice.blob();
  const send = button('main', 'check', t('send'), () => void go(), { 'data-do': 'yes' });
  const yes = h('div', { class: 'also' }, h('p', null, t('correctYes')), statement(ctx));
  const draw = () => {
    send.disabled = !some() || clean().length < 2 || !qtyOf(qty);
    yes.hidden = !anew();
  };
  async function go() {
    send.disabled = true;
    const { up, media, after } = photoSteps(ctx, photos, p.id);
    const steps = [...up];
    // What it shows is kept with the photo; an old part's photo goes with the correction itself, a voice is never put among the photos.
    for (const m of media) if (m.kind !== 'old') steps.push({ op: uid(), do: 'proof', part: p.id, media: [m.ref], kind: m.kind });
    const v = voice.blob();
    if (v) {
      const a = uid();
      steps.push({ op: a, do: 'upload', job: ctx.job().id, kind: 'old', data: await base64(v) }, { op: uid(), do: 'proof', part: p.id, media: [`@${a}`], kind: 'voice' });
    }
    const old = media.filter((m) => m.kind === 'old').map((m) => m.ref);
    const text = note.trim() || (!anew() && !old.length ? (v ? 'See the voice message' : 'See the photo') : '');
    steps.push({ op: uid(), do: 'correct', ...of(p), ...(clean() !== p.name ? { name: clean() } : {}), ...(qtyOf(qty) !== p.qty ? { qty: qtyOf(qty) } : {}), ...(text ? { note: text } : {}), ...(old.length ? { media: old } : {}) }, ...after);
    void ctx.queue.add({ ...base(ctx, p), id: uid(), kind: 'correct', steps });
    s.close();
  }
  draw();
  const s = sheet({
    title: t('correctTitle'),
    keeps: some,
    onClose: () => voice.stop(),
    body: [
      field(t('partName'), input),
      field(t('place'), spots),
      field(t('quantity'), h('div', { class: 'inline' }, stepper(qty, t('quantity'), (v) => ((qty = v), draw())), h('span', null, unitWord(p.unit)))),
      field(t('photo'), photoField(photos, () => draw())),
      field(t('voice'), voice.el),
      field(t('comment'), words('', t('commentHint'), (v) => ((note = v), draw()))),
      yes,
    ],
    foot: [send],
  });
}

const REASONS: { code: string; en: string; key: Key }[] = [
  { code: 'not_needed', en: 'Not needed', key: 'rNotNeeded' },
  { code: 'another_part', en: 'Another part is needed', key: 'rAnother' },
  { code: 'old_is_good', en: 'The old one is good', key: 'rOldGood' },
  { code: 'have_it', en: 'We have it already', key: 'rHaveIt' },
];
export function rejectSheet(ctx: Ctx, p: Part) {
  let code = '';
  let note = '';
  const send = button('danger', 'close', t('reject'), () => {
    // (the garage keeps its records in English; his own words go as he wrote them)
    const reason = [REASONS.find((r) => r.code === code)?.en, note.trim()].filter(Boolean).join(' — ');
    void ctx.queue.add({ ...base(ctx, p), id: uid(), kind: 'reject', steps: [{ op: uid(), do: 'reject', ...of(p), code: code || 'other', reason }] });
    s.close();
  }, { 'data-do': 'yes' });
  const draw = () => (send.disabled = !code && !note.trim());
  draw();
  const s = sheet({
    title: t('rejectTitle'),
    keeps: () => !!note.trim(),
    body: [title(p), chips(REASONS.map((r) => ({ v: r.code, word: t(r.key) })), () => [code], (v) => ((code = code === v ? '' : v), draw()), { label: t('why'), cls: 'col' }), field(t('comment'), words('', t('why'), (v) => ((note = v), draw())))],
    foot: [send],
  });
}

const WRONG: { code: string; key: Key }[] = [
  { code: 'other_part', key: 'wOther_part' },
  { code: 'wrong_side', key: 'wWrong_side' },
  { code: 'not_fit', key: 'wNot_fit' },
  { code: 'box_differs', key: 'wBox_differs' },
  { code: 'modified', key: 'wModified' },
  { code: 'damaged', key: 'wDamaged' },
  { code: 'incomplete', key: 'wIncomplete' },
  { code: 'other', key: 'wOther' },
];
/** The part that came: right, or wrong and why. */
export function gotSheet(ctx: Ctx, p: Part, ok: boolean, numbers: HTMLElement | null) {
  let code = '';
  let note = '';
  const photos: Taken[] = [];
  const send = button(ok ? 'main' : 'danger', ok ? 'check' : 'close', t(ok ? 'rightPart' : 'wrongPart'), () => {
    const { up, media, after } = photoSteps(ctx, photos, p.id, 'compare');
    void ctx.queue.add({ ...base(ctx, p), id: uid(), kind: ok ? 'right' : 'wrong', steps: [...up, { op: uid(), do: 'gotcheck', part: p.id, ok, ...(ok ? {} : { code: code || 'other' }), ...(note.trim() ? { note: note.trim() } : {}), ...(media.length ? { media: media.map((m) => m.ref) } : {}) }, ...after] });
    s.close();
  }, { 'data-do': 'yes' });
  // «Something else» says nothing by itself: some words with it.
  const draw = () => (send.disabled = !ok && !(note.trim() || (code && code !== 'other')));
  draw();
  const s = sheet({
    title: t(ok ? 'rightTitle' : 'wrongTitle'),
    keeps: () => !!note.trim() || photos.length > 0,
    body: [
      title(p),
      numbers,
      ok ? null : chips(WRONG.map((r) => ({ v: r.code, word: t(r.key) })), () => [code], (v) => ((code = v), draw()), { label: t('why'), cls: 'two' }),
      field(t('photo'), photoField(photos, () => draw(), false)),
      ok ? null : field(t('comment'), words('', t('why'), (v) => ((note = v), draw()))),
    ],
    foot: [send],
  });
}

export function installedSheet(ctx: Ctx, p: Part) {
  const s = sheet({
    title: t('installedTitle'),
    cls: 'confirm',
    body: [title(p), qtyText(p), h('div', { class: 'car' }, [ctx.job().car.title, ctx.job().car.plate].filter(Boolean).join(' · '))],
    foot: [
      button('main', 'check', t('installed'), () => {
        void ctx.queue.add({ ...base(ctx, p), id: uid(), kind: 'installed', steps: [{ op: uid(), do: 'installed', part: p.id }] });
        s.close();
      }, { 'data-do': 'yes' }),
    ],
  });
}

export function photoSheet(ctx: Ctx, p: Part) {
  const s = sheet({
    title: t('addPhoto'),
    cls: 'confirm',
    body: [
      title(p),
      pickers((f) => {
        void takePhoto(f).then((x) => {
          if (!x) return;
          const { up, media, after } = photoSteps(ctx, [x], p.id);
          void ctx.queue.add({ ...base(ctx, p), id: uid(), kind: 'photo', steps: [...up, { op: uid(), do: 'proof', part: p.id, media: media.map((m) => m.ref), kind: x.kind }, ...after] });
          s.close();
        });
      }),
    ],
    foot: [],
  });
}

/** A part he asks for himself: said aloud or written; what was heard he looks through before it goes. */
export function addSheet(ctx: Ctx) {
  interface Row {
    name: string;
    qty: string;
    note: string;
  }
  let rows: Row[] = [{ name: '', qty: '1', note: '' }];
  let heard: Heard | undefined;
  /** The recording on the server, once it is there. */
  let kept = '';
  let hearOp = uid();
  let busy = false;
  const job = ctx.job().id;

  const list = h('div', { class: 'rows' });
  const said = h('div', { class: 'heardwords' });
  const listen = h('div');
  const full = () => rows.filter((r) => r.name.trim().length > 1 && qtyOf(r.qty));
  const draw = () => {
    send.disabled = busy || !full().length || rows.some((r) => r.name.trim() && !qtyOf(r.qty));
    yes.hidden = !full().length;
  };
  const drawRows = () =>
    list.replaceChildren(
      ...rows.map((r) => {
        const input = h('input', { type: 'text', value: r.name, maxlength: 120, dir: 'auto', class: 'caps', placeholder: t('partName'), 'aria-label': t('partName'), autocomplete: 'off', oninput: () => ((r.name = input.value), draw()) });
        return h(
          'div',
          { class: 'row' },
          h('div', { class: 'top' }, input, rows.length > 1 ? round('close', t('remove'), () => ((rows = rows.filter((x) => x !== r)), drawRows(), draw())) : null),
          r.note ? h('div', { class: 'hint', dir: 'auto' }, r.note) : null,
          stepper(r.qty, t('quantity'), (v) => ((r.qty = v), draw())),
        );
      }),
    );

  const voice = recorder(() => {
    kept = '';
    heard = undefined;
    hearOp = uid();
    said.replaceChildren();
    drawListen();
  });
  async function hear() {
    const b = voice.blob();
    if (!b || busy) return;
    const op = hearOp;
    busy = true;
    draw();
    drawListen();
    try {
      const r = await ask({ do: 'hear', op, job, data: await base64(b) }, 120_000);
      if (op !== hearOp) return;
      if (r.body.ok && typeof r.body.media === 'string') {
        kept = r.body.media;
        heard = (r.body.heard as Heard | null) ?? undefined;
        if (heard?.parts.length) rows = [...rows.filter((x) => x.name.trim()), ...heard.parts.map((x) => ({ name: x.name, qty: String(x.qty), note: x.note }))];
        said.replaceChildren(heard?.text ? h('div', { class: 'quote' }, h('p', { dir: 'auto' }, heard.text), heard.english && heard.english !== heard.text ? h('p', { class: 'in', dir: 'ltr' }, heard.english) : null) : h('p', { class: 'hint' }, t('notHeard')));
        if (heard?.text && !heard.parts.length) said.append(h('p', { class: 'hint' }, t('notHeard')));
        drawRows();
      } else if (r.body.need) toast(t('enterPin'), 'bad');
      else toast(t('eFile'), 'bad');
    } catch (e) {
      toast(t(e instanceof NoNet ? 'noNet' : 'oldGarage'), 'bad');
    } finally {
      busy = false;
      draw();
      drawListen();
    }
  }
  const drawListen = () =>
    listen.replaceChildren(
      ...(busy ? [h('div', { class: 'hint wait', role: 'status' }, t('hearing'))] : voice.blob() && !kept ? [ctx.view().ai ? button('soft', 'send', t('hearIt'), () => void hear(), { 'data-do': 'hear' }) : h('p', { class: 'hint' }, t('typeIt'))] : []),
    );

  const yes = h('div', { class: 'also' }, statement(ctx));
  const send = button('main', 'send', t('sendParts'), () => void go(), { 'data-do': 'yes' });
  async function go() {
    busy = true;
    draw();
    const b = voice.blob();
    let ref = kept;
    const first: Step[] = [];
    if (b && !ref) {
      first.push({ op: hearOp, do: 'upload', job, kind: 'old', data: await base64(b) });
      ref = `@${hearOp}`;
    }
    const ready = full();
    for (const [i, r] of ready.entries()) {
      const id = uid();
      const add: Step = { op: uid(), do: 'add', job, part: id, name: r.name.trim(), qty: qtyOf(r.qty), text: heard?.text || r.name.trim(), ...(ref ? { voice: ref } : {}), ...(heard?.lang ? { said: heard.lang } : {}), ...(heard?.english ? { english: heard.english } : {}), ...(r.note ? { note: r.note } : {}) };
      // The recording and the first part are one command: what the file became is known to the others by then.
      if (i === 0 && first.length) {
        const rest = ready.slice(1).map((x): Step => ({ op: uid(), do: 'add', job, part: uid(), name: x.name.trim(), qty: qtyOf(x.qty), text: x.name.trim(), voice: ref }));
        void ctx.queue.add({ id: uid(), kind: 'add', job, label: ready.map((x) => x.name.trim().toUpperCase()).join(', '), parts: [id], steps: [...first, add, ...rest] });
        break;
      }
      void ctx.queue.add({ id: uid(), kind: 'add', job, label: r.name.trim().toUpperCase(), parts: [id], steps: [add] });
    }
    s.close();
  }
  drawRows();
  drawListen();
  draw();
  const s = sheet({
    title: t('addTitle'),
    keeps: () => rows.some((r) => r.name.trim()) || !!voice.blob(),
    onClose: () => voice.stop(),
    body: [
      field(t('sayIt'), h('div', null, voice.el, listen, said)),
      field(t('orType'), list),
      button('text', 'plus', t('oneMore'), () => {
        rows.push({ name: '', qty: '1', note: '' });
        drawRows();
        draw();
        list.querySelector<HTMLInputElement>('.row:last-child input')?.focus();
      }),
      yes,
    ],
    foot: [send],
  });
}

export function langSheet(now: Lang, pick: (l: Lang) => void, out?: () => void) {
  const s = sheet({
    title: 'Language',
    cls: 'confirm',
    body: [h('div', { class: 'langs' }, ...LANGS.map((l) => h('button', { type: 'button', class: 'lang', lang: l, 'data-lang': l, 'aria-pressed': String(l === now), onclick: () => (s.close(), pick(l)) }, h('span', { dir: 'auto' }, NAMES[l]), l === now ? ico('check', 22) : null)))],
    foot: out ? [button('text', undefined, t('signOut'), () => (s.close(), out()))] : [],
  });
}
