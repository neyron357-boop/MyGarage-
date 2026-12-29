import { h, icon, ICONS as SHARED } from '../client/dom';
import { t } from './strings';

/* The page's few common pieces: icons, buttons, sheets, short news. */

export const ICONS = {
  ...SHARED,
  minus: '<path d="M5 12l14 0"/>',
  plus: '<path d="M12 5l0 14"/><path d="M5 12l14 0"/>',
  pencil: '<path d="M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4"/><path d="M13.5 6.5l4 4"/>',
  question: '<path d="M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0"/><path d="M12 17v.01"/><path d="M12 13.5a1.5 1.5 0 0 1 1 -1.5a2.6 2.6 0 1 0 -3 -4"/>',
  clock: '<path d="M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0"/><path d="M12 7v5l3 3"/>',
  alert: '<path d="M12 9v4"/><path d="M10.363 3.591l-8.106 13.534a1.914 1.914 0 0 0 1.636 2.871h16.214a1.914 1.914 0 0 0 1.636 -2.87l-8.106 -13.536a1.914 1.914 0 0 0 -3.274 0z"/><path d="M12 16h.01"/>',
  cart: '<path d="M6 19m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M17 19m-2 0a2 2 0 1 0 4 0a2 2 0 1 0 -4 0"/><path d="M17 17h-11v-14h-2"/><path d="M6 5l14 1l-1 7h-13"/>',
  back: '<path d="M15 6l-6 6l6 6"/>',
  forward: '<path d="M9 6l6 6l-6 6"/>',
  globe: '<path d="M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0"/><path d="M3.6 9h16.8"/><path d="M3.6 15h16.8"/><path d="M11.5 3a17 17 0 0 0 0 18"/><path d="M12.5 3a17 17 0 0 1 0 18"/>',
  erase: '<path d="M20 6a1 1 0 0 1 1 1v10a1 1 0 0 1 -1 1h-11l-5 -5a1.5 1.5 0 0 1 0 -2l5 -5z"/><path d="M12 10l4 4m0 -4l-4 4"/>',
  mic: '<path d="M9 2m0 3a3 3 0 0 1 3 -3h0a3 3 0 0 1 3 3v5a3 3 0 0 1 -3 3h0a3 3 0 0 1 -3 -3z"/><path d="M5 10a7 7 0 0 0 14 0"/><path d="M8 21l8 0"/><path d="M12 17l0 4"/>',
  stop: '<path d="M6 6h12v12h-12z"/>',
  photo: '<path d="M15 8h.01"/><path d="M3 6a3 3 0 0 1 3 -3h12a3 3 0 0 1 3 3v12a3 3 0 0 1 -3 3h-12a3 3 0 0 1 -3 -3v-12z"/><path d="M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5"/><path d="M14 14l1 -1c.928 -.893 2.072 -.893 3 0l3 3"/>',
  photoOff: '<path d="M15 8h.01"/><path d="M7 3h11a3 3 0 0 1 3 3v11m-.856 3.099a2.991 2.991 0 0 1 -2.144 .901h-12a3 3 0 0 1 -3 -3v-12c0 -.845 .349 -1.608 .91 -2.153"/><path d="M3 16l5 -5c.928 -.893 2.072 -.893 3 0l5 5"/><path d="M16.33 12.338c.574 -.054 1.155 .166 1.67 .662l3 3"/><path d="M3 3l18 18"/>',
  arrow: '<path d="M17 7l-10 10"/><path d="M8 7l9 0l0 9"/>',
  circle: '<path d="M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0 -18 0"/>',
  draw: '<path d="M3 15c2 3 4 4 7 4s7 -3 7 -7s-3 -7 -6 -7s-5 1.5 -5 4s2 5 6 5s8.408 -2.453 10 -5"/>',
  undo: '<path d="M9 14l-4 -4l4 -4"/><path d="M5 10h11a4 4 0 1 1 0 8h-1"/>',
  refresh: '<path d="M20 11a8.1 8.1 0 0 0 -15.5 -2m-.5 -4v4h4"/><path d="M4 13a8.1 8.1 0 0 0 15.5 2m.5 4v-4h-4"/>',
} as const;
export type IconName = keyof typeof ICONS;
export const ico = (name: IconName, size = 20, filled = false) => icon(ICONS[name], size, filled);

type Kid = Node | string | false | null | undefined;
type Look = 'main' | 'soft' | 'danger' | 'text';
/** A button with a word, 52 px high; the icon stands before the word. */
export function button(look: Look, name: IconName | undefined, word: Kid | Kid[], onclick: () => void, attrs: Record<string, string | boolean | undefined> = {}): HTMLButtonElement {
  return h('button', { type: 'button', class: `btn ${look}`, onclick, ...attrs }, name ? ico(name, 22) : null, h('span', null, ...[word].flat()));
}
export const round = (name: IconName, label: string, onclick: () => void, cls = '') => h('button', { type: 'button', class: `round ${cls}`, 'aria-label': label, onclick }, ico(name, 22));

/** A part's name, a number: English, left to right, whatever the page's language. */
export const ltr = (text: string, cls?: string) => h('bdi', { dir: 'ltr', lang: 'en', class: cls }, text);

/* ---------- Layers: sheets and whole-screen views over the page ---------- */

interface Layer {
  el: HTMLElement;
  close: () => void;
}
const layers: Layer[] = [];
export const layerOpen = () => layers.length > 0;
const root = () => document.getElementById('app')!;
/** The page under the sheets, by itself a step for the phone's «back»: the job opened from the list of jobs. */
let under: (() => boolean) | undefined;
export const onBack = (f: () => boolean) => (under = f);
let guard = false;
const here = location.hash;
export function holdBack() {
  if (guard) return;
  guard = true;
  history.pushState({ mech: 1 }, '');
}
addEventListener('popstate', () => {
  const mine = guard && location.hash === here; // (another link opened in the same tab is no «back»)
  guard = false;
  if (!mine) return;
  const top = layers[layers.length - 1];
  if (top) top.close();
  else if (!under?.()) return history.back(); // (the step was left by a sheet closed by hand: nothing to close — on, out of the page)
  if (layers.length) holdBack();
});

const settle = () => {
  const top = layers[layers.length - 1];
  document.documentElement.classList.toggle('held', !!top);
  root().inert = !!top;
  layers.forEach((l) => (l.el.inert = l !== top));
};
const within = (el: HTMLElement) => [...el.querySelectorAll<HTMLElement>('button, input, textarea, audio, [tabindex="0"]')].filter((x) => !(x as HTMLButtonElement).disabled && x.getClientRects().length);

/** Something over the page: the focus stays in it, Escape and the phone's «back» close it, the focus goes back where it was. */
export function openLayer(el: HTMLElement, label: string, onClose?: () => void): () => void {
  const from = document.activeElement as HTMLElement | null;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', label);
  el.tabIndex = -1;
  let open = true;
  bar?.replaceChildren();
  const close = () => {
    if (!open) return;
    open = false;
    layers.splice(layers.indexOf(me), 1);
    el.remove();
    settle();
    onClose?.();
    if (from?.isConnected) from.focus({ preventScroll: true });
  };
  const me: Layer = { el, close };
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
    if (e.key !== 'Tab') return;
    const all = within(el);
    if (!all.length) return;
    const first = all[0];
    const last = all[all.length - 1];
    const now = document.activeElement;
    if (e.shiftKey && (now === first || now === el)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && now === last) {
      e.preventDefault();
      first.focus();
    }
  });
  layers.push(me);
  document.body.append(el);
  settle();
  holdBack();
  el.focus({ preventScroll: true });
  return close;
}

/** A sheet: its name, what it holds, its buttons always in sight. A tap beside it closes it — not when something is written in it. */
export function sheet(o: { title: string; cls?: string; body: Kid[]; foot: Kid[]; keeps?: () => boolean; onClose?: () => void }): { close: () => void; el: HTMLElement } {
  const box = h(
    'div',
    { class: `sheet ${o.cls ?? ''}` },
    h('header', null, h('h2', null, o.title), round('close', t('close'), () => close())),
    h('div', { class: 'body' }, ...o.body),
    h('div', { class: 'foot' }, ...o.foot),
  );
  const el = h('div', { class: 'layer dim' }, box);
  el.addEventListener('click', (e) => {
    if (e.target === el && !o.keeps?.()) close();
  });
  const close = openLayer(el, o.title, o.onClose);
  return { close, el: box };
}

/* The keyboard of an iPhone covers what stands at the bottom: a layer is as high as what is left of the screen. */
const vv = window.visualViewport;
if (vv) {
  const fit = () => {
    const s = document.documentElement.style;
    s.setProperty('--vh', `${Math.round(vv.height * vv.scale)}px`);
    s.setProperty('--vt', `${Math.round(vv.offsetTop)}px`);
  };
  vv.addEventListener('resize', fit);
  vv.addEventListener('scroll', fit);
  fit();
}

/* ---------- Short news at the top: the buttons are at the bottom ---------- */

let bar: HTMLElement | undefined;
let timer = 0;
export function toast(text: string, tone: 'plain' | 'good' | 'bad' = 'plain') {
  bar ??= document.body.appendChild(h('div', { class: 'news', role: 'status', 'aria-live': 'polite' }));
  clearTimeout(timer);
  bar.replaceChildren(h('div', { class: `toast ${tone}` }, tone === 'good' ? ico('check', 18) : tone === 'bad' ? ico('alert', 18) : null, h('span', null, text)));
  timer = window.setTimeout(() => bar?.replaceChildren(), tone === 'bad' ? 6000 : 3500);
}

/* ---------- Pieces of forms ---------- */

export function stepper(value: string, label: string, onchange: (v: string) => void): HTMLElement {
  const input = h('input', { type: 'text', inputmode: 'decimal', value, 'aria-label': label, dir: 'ltr', maxlength: 6, oninput: () => onchange(input.value) });
  const by = (d: number) => {
    const n = Number(input.value.replace(',', '.')) || 0;
    input.value = String(Math.min(999, Math.max(1, Math.round((n + d) * 100) / 100)));
    onchange(input.value);
  };
  return h('div', { class: 'stepper', dir: 'ltr' }, round('minus', t('less'), () => by(-1)), input, round('plus', t('more'), () => by(1)));
}

/** Chips: one of them, or several. */
export function chips<T extends string>(items: { v: T; word: Kid; under?: string }[], on: () => T[], tap: (v: T) => void, o: { label: string; many?: boolean; cls?: string }): HTMLElement & { redraw: () => void } {
  const el = h('div', { class: `chips ${o.cls ?? ''}`, role: o.many ? 'group' : 'radiogroup', 'aria-label': o.label }) as unknown as HTMLElement & { redraw: () => void };
  const buttons = items.map((x) =>
    h('button', { type: 'button', class: 'chip', ...(o.many ? {} : { role: 'radio' }), 'data-v': x.v, onclick: () => (tap(x.v), el.redraw()) }, x.word ?? null, x.under ? h('small', null, x.under) : null),
  );
  el.append(...buttons);
  el.redraw = () => {
    const now = on();
    buttons.forEach((b, i) => b.setAttribute(o.many ? 'aria-pressed' : 'aria-checked', String(now.includes(items[i].v))));
  };
  el.redraw();
  return el;
}

export const field = (label: string, el: Node, hint?: string) => h('div', { class: 'field' }, h('div', { class: 'label' }, label), el, hint ? h('div', { class: 'hint' }, hint) : null);
/** A box for words, as high as what is in it. */
export function words(value: string, placeholder: string, oninput: (v: string) => void): HTMLTextAreaElement {
  const el = h('textarea', { rows: 2, maxlength: 1000, placeholder, 'aria-label': placeholder, dir: 'auto' });
  el.value = value;
  el.addEventListener('input', () => {
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + 2}px`;
    oninput(el.value);
  });
  return el;
}
