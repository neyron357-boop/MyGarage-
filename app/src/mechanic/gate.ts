import { h } from '../client/dom';
import type { Reply } from './net';
import { LANGS, NAMES, t, type Lang } from './strings';
import { button, ico, ltr } from './ui';
import { clock, weakPin } from './util';

/* Before the job: whose page it is, his language, his PIN — keys of the page's own, large enough for a hand in a glove. */

export interface GateOps {
  lang: Lang;
  pickLang: (l: Lang) => void;
  /** The PIN sent; the answer — or none, when the garage was not reached. */
  send: (what: 'pin' | 'newpin', pin: string) => Promise<Reply | undefined>;
  /** Let in. */
  inn: (session: string) => void;
}

export const langRow = (now: Lang, pick: (l: Lang) => void) =>
  h('div', { class: 'langrow', role: 'radiogroup', 'aria-label': 'Language' }, ...LANGS.map((l) => h('button', { type: 'button', role: 'radio', class: 'chip', lang: l, 'data-lang': l, 'aria-checked': String(l === now), onclick: () => pick(l) }, NAMES[l])));

export function gate(o: GateOps, who: { need: 'pin' | 'newpin'; name: string; garage: string }): HTMLElement {
  let need = who.need;
  let pin = '';
  let first = '';
  let busy = false;
  let until = 0;
  let timer = 0;
  const title = h('h1');
  const hint = h('p', { class: 'hint' });
  const dots = h('div', { class: 'pins', dir: 'ltr', role: 'img' });
  const wrong = h('p', { class: 'hint bad', role: 'alert' });
  const go = button('main', undefined, '', () => void enter(), { 'data-pin': 'ok' });
  const keys: HTMLButtonElement[] = [];

  const draw = () => {
    title.textContent = t(need === 'pin' ? 'enterPin' : first ? 'repeatPin' : 'makePin');
    hint.textContent = need === 'pin' ? '' : t(first ? 'repeatHint' : 'makeHint');
    dots.replaceChildren(...Array.from({ length: Math.max(4, pin.length) }, (_, i) => h('i', { class: i < pin.length ? 'on' : '' })));
    dots.setAttribute('aria-label', `${t('pin')}: ${pin.length}`);
    const shut = busy || until > Date.now();
    keys.forEach((k) => (k.disabled = shut));
    go.disabled = shut || pin.length < 4;
    go.lastElementChild!.textContent = t(busy ? 'wait' : need === 'newpin' && !first ? 'next' : 'open');
  };
  const say = (text: string) => (wrong.textContent = text);
  const press = (d: string) => {
    if (busy || until > Date.now()) return;
    if (d === '<') pin = pin.slice(0, -1);
    else if (pin.length < 6) pin += d;
    say('');
    draw();
  };
  function hold(sec: number) {
    until = Date.now() + sec * 1000;
    clearInterval(timer);
    const tick = () => {
      const left = Math.ceil((until - Date.now()) / 1000);
      if (left > 0 && el.isConnected) return say(t('pinWait', { t: clock(left) }));
      clearInterval(timer);
      until = 0;
      say('');
      draw();
    };
    timer = window.setInterval(tick, 500);
    tick();
  }
  async function enter() {
    if (busy || pin.length < 4) return;
    if (need === 'newpin' && !first) {
      if (weakPin(pin)) {
        pin = '';
        draw();
        return say(t('pinWeak'));
      }
      first = pin;
      pin = '';
      return draw();
    }
    if (need === 'newpin' && first !== pin) {
      first = pin = '';
      draw();
      return say(t('pinDiffer'));
    }
    busy = true;
    draw();
    const r = await o.send(need, pin);
    busy = false;
    if (r?.body.ok && typeof r.body.s === 'string') return o.inn(r.body.s);
    if (r) pin = '';
    const code = r?.body.code;
    if (!r) say(t('noNet'));
    else if (code === 'pin_set' || code === 'pin_none') {
      // Made meanwhile on another phone — or opened anew by the manager.
      need = code === 'pin_set' ? 'pin' : 'newpin';
      first = '';
      say(code === 'pin_set' ? t('pinSet') : '');
    } else if (code === 'pin_blocked') say(t('pinBlocked'));
    else if (typeof r.body.wait === 'number') hold(r.body.wait);
    else if (code === 'pin_wrong') say(t('pinWrong', { n: Number(r.body.left ?? 0) }));
    else if (code === 'pin_weak' || code === 'pin_short') {
      first = '';
      say(t('pinWeak'));
    } else say(t('tryLater'));
    draw();
  }

  const key = (d: string, kid: Node | string, label?: string) => {
    const b = h('button', { type: 'button', class: 'key', 'data-key': d, 'aria-label': label, onclick: () => press(d) }, kid);
    keys.push(b);
    return b;
  };
  const pad = h('div', { class: 'pad', dir: 'ltr' }, ...'123456789'.split('').map((d) => key(d, d)), h('span'), key('0', '0'), key('<', ico('erase', 26), t('erase')));
  const el = h(
    'main',
    { class: 'gate' },
    langRow(o.lang, o.pickLang),
    h('div', { class: 'hello' }, h('div', { class: 'garage' }, ltr(who.garage)), h('div', { class: 'me' }, h('bdi', null, who.name))),
    title,
    hint,
    dots,
    wrong,
    pad,
    go,
    h('p', { class: 'hint low' }, t('nothingYet')),
  );
  const typed = (e: KeyboardEvent) => {
    if (!el.isConnected) return document.removeEventListener('keydown', typed);
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('<');
    else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) void enter();
  };
  document.addEventListener('keydown', typed);
  draw();
  return el;
}

/** Nothing to show, and why. */
export function shut(o: { icon: 'link' | 'clock' | 'refresh' | 'alert'; title: string; text?: string; again?: () => void; lang: Lang; pickLang: (l: Lang) => void }): HTMLElement {
  return h('main', { class: 'gate shut' }, langRow(o.lang, o.pickLang), h('div', { class: 'why' }, ico(o.icon, 44), h('h1', null, o.title), o.text ? h('p', { class: 'hint' }, o.text) : null, o.again ? button('main', 'refresh', t('tryAgain'), o.again, { 'data-do': 'again' }) : null));
}
