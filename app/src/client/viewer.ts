import type { PageMedia } from '../domain/clientPage';
import { h, icon, ICONS } from './dom';
import { w } from './strings';

/*
 * The photos and videos at full size: one after another, swiped (the browser's own snapping — the finger moves them 1:1), the
 * count, a caption, × or «Back» closes. A video plays with its controls; the one swiped away stops.
 */
export function openViewer(list: PageMedia[], start: number, src: (id: string, variant: 'card' | 'blob') => string) {
  if (!list.length) return;
  const counter = h('span', { class: 'cv-count' });
  const caption = h('div', { class: 'cv-caption' });
  const track = h('div', { class: 'cv-track' });
  const slides = list.map((m) => {
    const media =
      m.kind === 'photo'
        ? h('img', { src: src(m.id, 'card'), alt: m.caption ?? '', loading: 'lazy', decoding: 'async', draggable: 'false' })
        : h('video', { src: src(m.id, 'blob'), controls: true, playsinline: true, preload: 'metadata', class: m.round ? 'cv-round' : undefined });
    return h('div', { class: 'cv-slide', 'data-round': m.round ? '' : undefined }, media);
  });
  track.append(...slides);
  const closeBtn = h('button', { type: 'button', class: 'cv-close', 'aria-label': w('close') }, icon(ICONS.close, 24));
  const layer = h('div', { class: 'cv', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'cv-top' }, counter, closeBtn), track, caption);
  let at = start;
  const show = (i: number) => {
    at = i;
    counter.textContent = `${i + 1} / ${list.length}`;
    caption.textContent = list[i].caption ?? '';
    caption.hidden = !list[i].caption;
    slides.forEach((s, k) => {
      const v = s.querySelector('video');
      if (v && k !== i && !v.paused) v.pause();
    });
  };
  let raf = 0;
  track.addEventListener(
    'scroll',
    () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
        if (i !== at && i >= 0 && i < list.length) show(i);
      });
    },
    { passive: true },
  );
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') history.back();
    if (e.key === 'ArrowRight' && at < list.length - 1) track.scrollTo({ left: (at + 1) * track.clientWidth, behavior: 'smooth' });
    if (e.key === 'ArrowLeft' && at > 0) track.scrollTo({ left: (at - 1) * track.clientWidth, behavior: 'smooth' });
  };
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    window.removeEventListener('popstate', onPop);
    window.removeEventListener('keydown', keys);
    slides.forEach((s) => s.querySelector('video')?.pause());
    layer.remove();
    document.documentElement.classList.remove('cv-open');
  };
  const onPop = () => close();
  closeBtn.addEventListener('click', () => history.back());
  // «Back» of the phone closes it (its own step of history).
  history.pushState({ cv: true }, '', location.href);
  window.addEventListener('popstate', onPop);
  window.addEventListener('keydown', keys);
  document.body.append(layer);
  document.documentElement.classList.add('cv-open');
  track.scrollLeft = start * track.clientWidth;
  show(start);
  // A video opened as the first: it starts at once (the tap that opened it lets it play with sound).
  const first = slides[start].querySelector('video');
  if (first) void first.play().catch(() => undefined);
}
