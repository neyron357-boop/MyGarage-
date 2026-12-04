import type { ClientPage } from '../domain/clientPage';
import { h, icon, ICONS } from './dom';
import { w, type WordKey } from './strings';

/*
 * «Ask about your car»: the garage's assistant (POST /api/c/:id/ask — the server answers from the page's own facts, a few
 * questions a minute). The talk stays in this tab only; nothing of it is kept anywhere.
 */

type Turn = { r: 'u' | 'a'; t: string };

export function chatSection(page: ClientPage, ask: (q: string, talk: Turn[]) => Promise<{ a?: string; status?: number }>): HTMLElement {
  const KEY = `mg.car.talk.${location.hash.slice(-8)}`;
  let talk: Turn[] = [];
  try {
    talk = JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as Turn[];
  } catch {
    talk = [];
  }
  const keep = () => {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(talk.slice(-20)));
    } catch {
      // the talk goes with the tab
    }
  };
  const log = h('div', { class: 'cp-talk', 'aria-live': 'polite' });
  const field = h('textarea', { class: 'cp-ask-field', rows: 1, placeholder: w('askPlaceholder'), 'aria-label': w('askPlaceholder'), maxlength: 500, enterkeyhint: 'send' }) as HTMLTextAreaElement;
  const sendBtn = h('button', { type: 'submit', class: 'cp-ask-send', 'aria-label': w('askSend') }, icon(ICONS.send, 20));
  const suggest = h('div', { class: 'cp-chips cp-suggest' });
  let busy = false;

  const bubble = (t: Turn) => h('div', { class: 'cp-msg', 'data-who': t.r }, t.t);
  const draw = () => {
    log.replaceChildren(...talk.map(bubble));
    suggest.hidden = talk.length > 0;
  };
  const live = page.visits.some((v) => v.state !== 'done');
  const qs: WordKey[] = [live ? 'q.now' : 'q.last', 'q.photos', 'q.next', ...(live ? (['q.last'] as WordKey[]) : [])];
  for (const q of qs.slice(0, 3)) suggest.append(h('button', { type: 'button', class: 'cp-chip', onclick: () => void send(w(q)) }, w(q)));

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    busy = true;
    field.value = '';
    fit();
    const before = talk.slice(-6);
    talk.push({ r: 'u', t: q });
    draw();
    const wait = h('div', { class: 'cp-msg', 'data-who': 'a', 'data-wait': '' }, h('span', { class: 'cp-dots' }, h('i'), h('i'), h('i')));
    log.append(wait);
    wait.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    const r = await ask(q, before).catch(() => ({ status: 0 }) as { a?: string; status?: number });
    talk.push({ r: 'a', t: r.a || w(r.status === 429 ? 'askLimit' : 'askError') });
    keep();
    draw();
    log.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    busy = false;
  };
  const fit = () => {
    field.style.height = 'auto';
    field.style.height = `${Math.min(field.scrollHeight, 120)}px`;
  };
  field.addEventListener('input', fit);
  field.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void send(field.value);
    }
  });
  const form = h('form', { class: 'cp-ask', onsubmit: (e: Event) => (e.preventDefault(), void send(field.value)) }, field, sendBtn);
  draw();
  return h(
    'section',
    { class: 'cp-section', id: 'ask' },
    h('h2', { class: 'cp-ask-title' }, h('span', { class: 'cp-ai' }, icon(ICONS.sparkle, 16)), w('ask')),
    h('p', { class: 'cp-hint' }, w('askHint')),
    log,
    suggest,
    form,
  );
}
