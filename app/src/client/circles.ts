import { h, icon, ICONS } from './dom';
import { clock, picture, type MediaCtx } from './media';
import { w } from './strings';

/*
 * The round videos («кружочки», v1.46.1 — the owner: «видео кружочки адаптированы плохо для просмотра, также загружаются
 * долго»). In a row, as messengers show them: each a small circle with its first frame (the video is not loaded), a ring while
 * not yet watched. A tap — the player: the circle large in the middle, it plays with sound at once, the minute runs round it;
 * a tap pauses, one ends — the next starts; a swipe sideways — the next or the one before, down (or ×, «Back») — closed.
 */

const SEEN = 'mg.car.seen';
const seen = (): Set<string> => {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
};
const markSeen = (id: string) => {
  const s = seen();
  s.add(id);
  try {
    localStorage.setItem(SEEN, JSON.stringify([...s].slice(-400)));
  } catch {
    // a ring again next time
  }
};

/** A row of round videos. */
export function circlesRow(ctx: MediaCtx, ids: string[]): HTMLElement {
  const known = seen();
  const row = h(
    'div',
    { class: 'cp-circles', role: 'list' },
    ...ids.map((id, i) => {
      const m = ctx.byId.get(id);
      const b = h(
        'button',
        { type: 'button', class: 'cp-circle', role: 'listitem', 'data-id': id, 'data-seen': known.has(id) ? '' : undefined, 'aria-label': m?.caption || w('circle'), onclick: () => playCircles(ctx, ids, i, (x) => document.querySelectorAll(`.cp-circle[data-id="${x}"]`).forEach((e) => e.setAttribute('data-seen', ''))) },
        h('span', { class: 'cp-circle-face' }, m && (m.poster ? picture(ctx.src(id, 'thumb')) : h('video', { src: `${ctx.src(id, 'blob')}#t=0.001`, muted: true, playsinline: true, preload: 'metadata', 'aria-hidden': 'true' }))),
        h('span', { class: 'cp-circle-len' }, m?.secs ? clock(m.secs) : icon(ICONS.play, 10, true)),
      );
      return b;
    }),
  );
  return row;
}

/** The player of round videos, from `start`. */
export function playCircles(ctx: MediaCtx, ids: string[], start: number, onSeen?: (id: string) => void) {
  const list = ids.filter((id) => ctx.byId.get(id));
  if (!list.length) return;
  let at = Math.max(0, Math.min(start, list.length - 1));
  const video = h('video', { playsinline: true, preload: 'auto', class: 'rp-video' }) as HTMLVideoElement;
  const ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ring.setAttribute('viewBox', '0 0 100 100');
  ring.setAttribute('class', 'rp-ring');
  ring.innerHTML = '<circle class="rp-ring-track" cx="50" cy="50" r="49" pathLength="1"/><circle class="rp-ring-run" cx="50" cy="50" r="49" pathLength="1"/>';
  const run = ring.querySelector('.rp-ring-run') as SVGCircleElement;
  const state = h('span', { class: 'rp-state' });
  const circle = h('button', { type: 'button', class: 'rp-circle', 'aria-label': w('circle') }, video, ring, state);
  const caption = h('div', { class: 'rp-caption' });
  const dots = h('div', { class: 'rp-dots' }, ...list.map(() => h('i')));
  const close = h('button', { type: 'button', class: 'rp-close', 'aria-label': w('close') }, icon(ICONS.close, 24));
  const stage = h('div', { class: 'rp-stage' }, circle, caption, list.length > 1 ? dots : null);
  const layer = h('div', { class: 'rp', role: 'dialog', 'aria-modal': 'true' }, close, stage);

  let raf = 0;
  const follow = () => {
    if (video.duration) run.style.strokeDashoffset = String(1 - video.currentTime / video.duration);
    raf = requestAnimationFrame(follow);
  };
  const show = (i: number) => {
    at = i;
    const m = ctx.byId.get(list[i])!;
    layer.setAttribute('data-state', 'loading');
    run.style.strokeDashoffset = '1';
    video.poster = m.poster ? ctx.src(m.id, 'thumb') : '';
    video.src = ctx.src(m.id, 'blob');
    caption.textContent = m.caption ?? '';
    caption.hidden = !m.caption;
    [...dots.children].forEach((d, k) => d.toggleAttribute('data-on', k === i));
    void video.play().catch(() => layer.setAttribute('data-state', 'paused'));
    markSeen(m.id);
    onSeen?.(m.id);
  };
  video.addEventListener('playing', () => layer.setAttribute('data-state', 'playing'));
  video.addEventListener('waiting', () => layer.setAttribute('data-state', 'loading'));
  video.addEventListener('pause', () => !video.ended && layer.setAttribute('data-state', 'paused'));
  video.addEventListener('ended', () => {
    if (at < list.length - 1) setTimeout(() => show(at + 1), 250);
    else layer.setAttribute('data-state', 'ended');
  });
  circle.addEventListener('click', () => {
    if (moved) return;
    if (video.ended) {
      video.currentTime = 0;
      void video.play();
    } else if (video.paused) void video.play();
    else video.pause();
  });

  // Sideways — the next or the one before; down — closed. The finger moves the circle with it.
  let x0 = 0;
  let y0 = 0;
  let moved = false;
  let dragging = false;
  stage.addEventListener('pointerdown', (e) => {
    dragging = true;
    moved = false;
    x0 = e.clientX;
    y0 = e.clientY;
  });
  stage.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - x0;
    const dy = e.clientY - y0;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) moved = true;
    if (dy > 0 && dy > Math.abs(dx)) {
      stage.style.transform = `translateY(${dy}px) scale(${Math.max(0.85, 1 - dy / 1200)})`;
      layer.style.backgroundColor = `rgba(0,0,0,${Math.max(0.3, 0.92 - dy / 600)})`;
    } else stage.style.transform = `translateX(${dx * 0.6}px)`;
  });
  const up = (e: PointerEvent) => {
    if (!dragging) return;
    dragging = false;
    const dx = e.clientX - x0;
    const dy = e.clientY - y0;
    stage.style.transform = '';
    layer.style.backgroundColor = '';
    if (dy > 110 && dy > Math.abs(dx)) return history.back();
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0 && at < list.length - 1) show(at + 1);
      else if (dx > 0 && at > 0) show(at - 1);
    }
    setTimeout(() => (moved = false), 0);
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);

  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') history.back();
    if (e.key === 'ArrowRight' && at < list.length - 1) show(at + 1);
    if (e.key === 'ArrowLeft' && at > 0) show(at - 1);
    if (e.key === ' ') {
      e.preventDefault();
      circle.click();
    }
  };
  let closed = false;
  const onPop = () => {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    video.pause();
    video.removeAttribute('src');
    video.load();
    window.removeEventListener('popstate', onPop);
    window.removeEventListener('keydown', keys);
    layer.remove();
    document.documentElement.classList.remove('cv-open');
  };
  close.addEventListener('click', () => history.back());
  history.pushState({ rp: true }, '', location.href);
  window.addEventListener('popstate', onPop);
  window.addEventListener('keydown', keys);
  document.body.append(layer);
  document.documentElement.classList.add('cv-open');
  follow();
  show(at);
}
