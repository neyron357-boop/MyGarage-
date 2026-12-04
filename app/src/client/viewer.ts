import type { PageMedia } from '../domain/clientPage';
import { h, icon, ICONS } from './dom';
import { w } from './strings';

/*
 * The photos and videos at full size: one after another, swiped sideways (the browser's own snapping — the finger moves them
 * 1:1); a double tap brings a photo closer at that place (dragged about while close, a double tap — back); down — closed (or ×,
 * «Back»); the count and the caption. A video plays with its controls from its picture (its file only then); the one swiped
 * away stops.
 */
export function openViewer(list: PageMedia[], start: number, src: (id: string, variant: 'thumb' | 'card' | 'blob') => string) {
  if (!list.length) return;
  let at = start;
  const counter = h('span', { class: 'cv-count' });
  const caption = h('div', { class: 'cv-caption' });
  const track = h('div', { class: 'cv-track' });
  // v1.46.3: nothing asked for until it is near — the one open and its neighbours (40 photos opened used to ask for all 40 at
  // full size at once, the one looked at waiting behind them); its small picture at once under it, the sharp one over it.
  const slides = list.map(() => h('div', { class: 'cv-slide' }));
  const filled = new Set<number>();
  const fill = (k: number) => {
    if (k < 0 || k >= list.length || filled.has(k)) return;
    filled.add(k);
    const m = list[k];
    if (m.kind === 'photo') {
      const low = h('img', { src: src(m.id, 'thumb'), alt: '', class: 'cv-low', decoding: 'async', draggable: 'false' });
      const sharp = h('img', { src: src(m.id, 'card'), alt: m.caption ?? '', decoding: 'async', draggable: 'false', fetchpriority: k === at ? 'high' : 'low' });
      sharp.addEventListener('load', () => low.remove(), { once: true });
      slides[k].append(low, sharp);
    } else slides[k].append(h('video', { src: src(m.id, 'blob'), controls: true, playsinline: true, preload: m.poster && k !== at ? 'none' : 'metadata', poster: m.poster ? src(m.id, 'thumb') : undefined }));
  };
  track.append(...slides);
  const closeBtn = h('button', { type: 'button', class: 'cv-close', 'aria-label': w('close') }, icon(ICONS.close, 24));
  const layer = h('div', { class: 'cv', role: 'dialog', 'aria-modal': 'true' }, h('div', { class: 'cv-top' }, counter, closeBtn), track, caption);
  const show = (i: number) => {
    at = i;
    fill(i);
    fill(i + 1);
    fill(i - 1);
    counter.textContent = list.length > 1 ? `${i + 1} / ${list.length}` : '';
    caption.textContent = list[i].caption ?? '';
    caption.hidden = !list[i].caption;
    slides.forEach((s, k) => {
      const v = s.querySelector('video');
      if (v && k !== i && !v.paused) v.pause();
      if (k !== i) unzoom(s);
    });
  };

  /* Closer: a double tap at a place; dragged about; a double tap again — back. */
  let zoomed: { el: HTMLElement; x: number; y: number; k: number } | undefined;
  const unzoom = (s: HTMLElement) => {
    const img = s.querySelector('img');
    if (!img || !zoomed || zoomed.el !== img) return;
    img.style.transform = '';
    zoomed = undefined;
    layer.removeAttribute('data-zoomed');
  };
  let lastTap = 0;
  track.addEventListener('click', (e) => {
    const img = (e.target as HTMLElement).closest('img');
    if (!img) return;
    const t = performance.now();
    if (t - lastTap > 320) {
      lastTap = t;
      return;
    }
    lastTap = 0;
    if (zoomed) return unzoom(img.parentElement as HTMLElement);
    const r = img.getBoundingClientRect();
    const k = 2.6;
    const ox = (e.clientX - (r.left + r.width / 2)) * (k - 1);
    const oy = (e.clientY - (r.top + r.height / 2)) * (k - 1);
    zoomed = { el: img, x: -ox, y: -oy, k };
    img.style.transform = `translate(${zoomed.x}px, ${zoomed.y}px) scale(${k})`;
    layer.setAttribute('data-zoomed', '');
  });

  /* Down — closed; while close — the photo dragged about. */
  let drag: { x: number; y: number; zx: number; zy: number; down: boolean } | undefined;
  track.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, zx: zoomed?.x ?? 0, zy: zoomed?.y ?? 0, down: false };
  });
  track.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (zoomed) {
      zoomed.x = drag.zx + dx;
      zoomed.y = drag.zy + dy;
      zoomed.el.style.transform = `translate(${zoomed.x}px, ${zoomed.y}px) scale(${zoomed.k})`;
      return;
    }
    if (!drag.down && dy > 12 && dy > Math.abs(dx) * 1.4) drag.down = true;
    if (drag.down) {
      slides[at].style.transform = `translateY(${dy}px) scale(${Math.max(0.82, 1 - dy / 1400)})`;
      layer.style.backgroundColor = `rgba(0,0,0,${Math.max(0.25, 1 - dy / 500)})`;
    }
  });
  const end = (e: PointerEvent) => {
    if (!drag) return;
    const was = drag;
    drag = undefined;
    if (!was.down) return;
    const dy = e.clientY - was.y;
    slides[at].style.transform = '';
    layer.style.backgroundColor = '';
    if (dy > 110) history.back();
  };
  track.addEventListener('pointerup', end);
  track.addEventListener('pointercancel', end);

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
