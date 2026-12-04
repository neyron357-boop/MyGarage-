import type { ClientPage } from '../domain/clientPage';
import { h, icon, ICONS } from './dom';
import { w, type WordKey } from './strings';

/*
 * The garage's assistant (POST /api/c/:id/ask — the server answers from the page's own facts, a few questions a minute). On
 * the page — a card with questions to tap and a field; the talk itself — a sheet over the page (from below on a phone, a window
 * on a computer), as a messenger: the answer comes word by word; the keyboard never covers the field. The talk stays in this
 * tab only; nothing of it is kept anywhere.
 */

type Turn = { r: 'u' | 'a'; t: string };

export function assistant(page: ClientPage, ask: (q: string, talk: Turn[]) => Promise<{ a?: string; status?: number }>) {
  const KEY = `mg.car.talk.${location.hash.slice(-8)}`;
  let talk: Turn[] = [];
  try {
    talk = JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as Turn[];
  } catch {
    talk = [];
  }
  const keep = () => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(talk.slice(-30)));
    } catch {
      // the talk goes with the tab
    }
  };
  const live = page.visits.some((v) => v.state !== 'done');
  const questions: WordKey[] = live ? ['q.now', 'q.ready', 'q.photos', 'q.last'] : ['q.last', 'q.next', 'q.photos', 'q.damage'];

  /* ---------- The sheet ---------- */
  const log = h('div', { class: 'cs-log', 'aria-live': 'polite' });
  const field = h('textarea', { class: 'cs-field', rows: 1, placeholder: w('askPlaceholder'), 'aria-label': w('askPlaceholder'), maxlength: 500, enterkeyhint: 'send' }) as HTMLTextAreaElement;
  const sendBtn = h('button', { type: 'submit', class: 'cs-send', 'aria-label': w('askSend') }, icon(ICONS.send, 20));
  const chips = h('div', { class: 'cs-chips' }, ...questions.map((q) => h('button', { type: 'button', class: 'cp-chip', onclick: () => void send(w(q)) }, w(q))));
  const form = h('form', { class: 'cs-form', onsubmit: (e: Event) => (e.preventDefault(), void send(field.value)) }, field, sendBtn);
  const closeBtn = h('button', { type: 'button', class: 'cs-close', 'aria-label': w('close'), onclick: () => history.back() }, icon(ICONS.close, 22));
  const head = h(
    'div',
    { class: 'cs-head' },
    h('span', { class: 'cp-ai' }, icon(ICONS.sparkle, 16)),
    h('div', { class: 'cs-title' }, h('b', null, w('assistant')), h('span', null, page.garage.name)),
    closeBtn,
  );
  const panel = h('div', { class: 'cs-panel', role: 'dialog', 'aria-modal': 'true', 'aria-label': w('assistant') }, h('div', { class: 'cs-grab' }), head, log, chips, form);
  const layer = h('div', { class: 'cs' }, h('div', { class: 'cs-back', onclick: () => history.back() }), panel);
  let busy = false;
  let opened = false;

  const bubble = (t: Turn) => h('div', { class: 'cp-msg', 'data-who': t.r }, t.t);
  const draw = () => {
    log.replaceChildren(h('div', { class: 'cp-msg', 'data-who': 'a' }, w('askHello', { car: page.car.title || w('title') })), ...talk.map(bubble));
    chips.hidden = talk.length > 0;
    log.scrollTop = log.scrollHeight;
  };
  const fit = () => {
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, 120)}px`;
  };
  /** The answer word by word (quick: a long one in about a second). */
  const typeOut = (el: HTMLElement, text: string) =>
    new Promise<void>((resolve) => {
      const words = text.split(/(\s+)/);
      const step = Math.max(1, Math.ceil(words.length / 60));
      let i = 0;
      const tick = () => {
        i = Math.min(words.length, i + step);
        el.textContent = words.slice(0, i).join('');
        log.scrollTop = log.scrollHeight;
        if (i < words.length) setTimeout(tick, 16);
        else resolve();
      };
      tick();
    });
  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    if (!opened) open();
    busy = true;
    field.value = '';
    fit();
    const before = talk.slice(-6);
    talk.push({ r: 'u', t: q });
    draw();
    const wait = h('div', { class: 'cp-msg', 'data-who': 'a', 'data-wait': '' }, h('span', { class: 'cp-dots' }, h('i'), h('i'), h('i')));
    log.append(wait);
    log.scrollTop = log.scrollHeight;
    const r = await ask(q, before).catch(() => ({ status: 0 }) as { a?: string; status?: number });
    const answer = r.a || w(r.status === 429 ? 'askLimit' : 'askError');
    wait.removeAttribute('data-wait');
    await typeOut(wait, answer);
    talk.push({ r: 'a', t: answer });
    keep();
    busy = false;
  };
  field.addEventListener('input', fit);
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void send(field.value);
    }
  });

  /* The keyboard: the sheet stands above it (the visible part of the screen). */
  const vv = window.visualViewport;
  const lift = () => {
    if (!vv) return;
    const under = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    panel.style.setProperty('--kb', `${under}px`);
    panel.style.setProperty('--vh', `${vv.height}px`);
  };
  const onPop = () => close();
  const close = () => {
    if (!opened) return;
    opened = false;
    window.removeEventListener('popstate', onPop);
    vv?.removeEventListener('resize', lift);
    vv?.removeEventListener('scroll', lift);
    field.blur();
    layer.setAttribute('data-closing', '');
    setTimeout(() => {
      layer.remove();
      layer.removeAttribute('data-closing');
      document.documentElement.classList.remove('cv-open');
    }, 220);
  };
  function open(q?: string) {
    if (!opened) {
      opened = true;
      draw();
      document.body.append(layer);
      document.documentElement.classList.add('cv-open');
      history.pushState({ cs: true }, '', location.href);
      window.addEventListener('popstate', onPop);
      vv?.addEventListener('resize', lift);
      vv?.addEventListener('scroll', lift);
      lift();
    }
    if (q) void send(q);
    else setTimeout(() => field.focus(), 60);
  }
  // Down on the sheet's top — closed.
  let y0: number | undefined;
  head.addEventListener('pointerdown', (e) => (y0 = e.clientY));
  head.addEventListener('pointermove', (e) => {
    if (y0 === undefined) return;
    const dy = Math.max(0, e.clientY - y0);
    panel.style.transform = dy ? `translateY(${dy}px)` : '';
  });
  head.addEventListener('pointerup', (e) => {
    if (y0 === undefined) return;
    const dy = e.clientY - y0;
    y0 = undefined;
    panel.style.transform = '';
    if (dy > 90) history.back();
  });

  /* ---------- On the page: a card that opens it ---------- */
  const card = h(
    'section',
    { class: 'cp-section cp-ask-card', id: 'ask' },
    h('h2', { class: 'cp-ask-title' }, h('span', { class: 'cp-ai' }, icon(ICONS.sparkle, 16)), w('ask')),
    h('p', { class: 'cp-hint' }, w('askHint')),
    h('div', { class: 'cp-chips' }, ...questions.slice(0, 3).map((q) => h('button', { type: 'button', class: 'cp-chip', onclick: () => open(w(q)) }, w(q)))),
    h('button', { type: 'button', class: 'cp-ask-open', onclick: () => open() }, h('span', null, talk.length ? w('askGoOn') : w('askPlaceholder')), h('span', { class: 'cp-ask-go' }, icon(ICONS.send, 18))),
  );
  return { card, open };
}
