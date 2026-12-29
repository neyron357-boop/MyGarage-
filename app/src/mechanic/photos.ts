import { h } from '../client/dom';
import { NoFile, pic, type Size } from './net';
import { t, type Key } from './strings';
import type { Photo } from './types';
import { ico, openLayer, round } from './ui';

/* Pictures: in a card, over the whole screen, and made small enough to send. None of them invented: no picture — the words say so. */

const KINDS: Record<string, Key> = { old: 'kOld', place: 'kPlace', damage: 'kDamage', diagram: 'kDiagram', marked: 'kMarked', part: 'kPart', box: 'kBox', label: 'kLabel', compare: 'kCompare', catalogue: 'kCatalogue', sample: 'kSample' };
export const kindWord = (kind: string) => (KINDS[kind] ? t(KINDS[kind]) : '');

export const unavailable = (small = false) => h('div', { class: `nopic${small ? ' small' : ''}` }, ico('photoOff', small ? 18 : 28), h('span', null, t('noImage')));

const SVG = 'http://www.w3.org/2000/svg';
/** What the manager outlined on the diagram, and the points with a word. */
function overlay(p: Photo): (Node | null)[] {
  let ovals: Node | null = null;
  if (p.marks?.length) {
    const s = document.createElementNS(SVG, 'svg');
    s.setAttribute('viewBox', '0 0 100 100');
    s.setAttribute('preserveAspectRatio', 'none');
    s.setAttribute('class', 'marks');
    s.setAttribute('aria-hidden', 'true');
    for (const m of p.marks)
      for (const cls of ['under', 'over']) {
        const e = document.createElementNS(SVG, 'ellipse');
        for (const [k, v] of Object.entries({ cx: m.x * 100, cy: m.y * 100, rx: m.rx * 100, ry: m.ry * 100 })) e.setAttribute(k, String(v));
        e.setAttribute('class', cls);
        s.append(e);
      }
    ovals = s;
  }
  return [ovals, ...(p.spots ?? []).map((s) => h('span', { class: `spot${s.x > 0.6 ? ' end' : ''}`, dir: 'ltr', style: `left:${s.x * 100}%;top:${s.y * 100}%` }, h('i', null), s.label))];
}

/** A picture in its box, never cut: a part's edge may be what tells it. `ratio` — the box's width to its height. */
export function picture(p: Photo, size: Size, ratio: number, onopen?: () => void): HTMLElement {
  const box = h('div', { class: 'pic' });
  const bring = () => {
    box.replaceChildren();
    box.classList.add('wait');
    pic(p.media, size).then(
      ({ url, type }) => {
        box.classList.remove('wait');
        if (type.startsWith('audio/')) return box.replaceChildren(h('audio', { controls: true, src: url }));
        const img = h('img', { src: url, alt: kindWord(p.kind) || t('photo'), draggable: 'false' });
        const frame = h('div', { class: 'frame' }, img, ...overlay(p));
        img.addEventListener('load', () => {
          const r = img.naturalWidth / img.naturalHeight || 1;
          frame.style.aspectRatio = String(r);
          frame.style.width = `${Math.min(100, (100 * r) / ratio)}%`;
          frame.classList.add('on');
        });
        img.addEventListener('error', () => box.replaceChildren(unavailable(size === 'thumb')));
        box.replaceChildren(onopen ? h('button', { type: 'button', class: 'open', 'aria-label': t('openPhoto'), onclick: onopen }, frame) : frame);
      },
      (e) => {
        box.classList.remove('wait');
        // The garage has no such file — or it was not reached: then a tap asks again.
        box.replaceChildren(e instanceof NoFile ? unavailable(size === 'thumb') : h('button', { type: 'button', class: 'open', onclick: bring }, unavailable(size === 'thumb')));
      },
    );
  };
  bring();
  return box;
}

/** A card's pictures: swiped, with what each one is under it. */
export function carousel(list: Photo[], onopen: (i: number) => void): HTMLElement {
  const track = h('div', { class: 'track', 'data-n': list.length }, ...list.map((p, i) => h('div', { class: 'slide' }, i < 2 ? picture(p, 'card', 4 / 3, () => onopen(i)) : null)));
  const cap = h('div', { class: 'cap' });
  const dots = h('div', { class: 'dots', 'aria-hidden': 'true' }, ...(list.length > 1 && list.length < 13 ? list.map(() => h('i', null)) : []));
  let now = -1;
  const show = (i: number) => {
    if (i === now) return;
    now = i;
    [...dots.children].forEach((d, k) => d.classList.toggle('on', k === i));
    cap.replaceChildren(h('span', null, [kindWord(list[i].kind), list[i].note].filter(Boolean).join(' · ')), list.length > 1 ? h('span', { class: 'num', dir: 'ltr' }, `${i + 1}/${list.length}`) : '');
    // The next one is asked for before it is swiped to.
    for (const k of [i, i + 1]) {
      const slide = track.children[k];
      if (slide && !slide.firstChild) slide.append(picture(list[k], 'card', 4 / 3, () => onopen(k)));
    }
  };
  track.addEventListener('scroll', () => show(Math.max(0, Math.min(list.length - 1, Math.round(Math.abs(track.scrollLeft) / (track.clientWidth || 1))))), { passive: true });
  show(0);
  return h('div', { class: 'photos' }, h('div', { class: 'stage' }, track), h('div', { class: 'under' }, cap, dots));
}

/* ---------- Over the whole screen: two fingers, a double tap, a swipe ---------- */

export function viewer(list: Photo[], start: number) {
  let i = start;
  let z = 1;
  let x = 0;
  let y = 0;
  const holder = h('div', { class: 'holder' });
  const cap = h('div', { class: 'cap', 'aria-live': 'polite' });
  const place = (smooth = false) => {
    holder.style.transition = smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'transform .22s ease-out' : 'none';
    holder.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
  };
  const limit = () => {
    const mx = (el.clientWidth * (z - 1)) / 2;
    const my = (el.clientHeight * (z - 1)) / 2;
    x = Math.max(-mx, Math.min(mx, x));
    y = Math.max(-my, Math.min(my, y));
  };
  const go = (k: number) => {
    if (k < 0 || k >= list.length) return place(true);
    i = k;
    z = 1;
    x = y = 0;
    holder.replaceChildren(picture(list[i], 'blob', innerWidth / innerHeight));
    place();
    cap.textContent = [kindWord(list[i].kind), list[i].note, list.length > 1 ? `${i + 1}/${list.length}` : ''].filter(Boolean).join(' · ');
    before.hidden = i === 0;
    after.hidden = i === list.length - 1;
  };
  const before = round('back', t('prev'), () => go(i - 1), 'side left');
  const after = round('forward', t('next'), () => go(i + 1), 'side right');
  const stage = h('div', { class: 'vstage' }, holder);
  const el = h('div', { class: 'layer viewer', dir: 'ltr' }, stage, cap, before, after, round('close', t('close'), () => close(), 'shut'));

  const down = new Map<number, { x: number; y: number }>();
  let from = { x: 0, y: 0, z: 1, d: 0, cx: 0, cy: 0, t: 0 };
  let moved = false;
  let tapped = 0;
  const mid = () => {
    const p = [...down.values()];
    const cx = p.reduce((s, a) => s + a.x, 0) / p.length - innerWidth / 2;
    const cy = p.reduce((s, a) => s + a.y, 0) / p.length - innerHeight / 2;
    return { cx, cy, d: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 };
  };
  const hold = () => (from = { x, y, z, ...mid(), t: Date.now() });
  stage.addEventListener('pointerdown', (e) => {
    stage.setPointerCapture(e.pointerId);
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (down.size === 1) moved = false;
    hold();
  });
  stage.addEventListener('pointermove', (e) => {
    if (!down.has(e.pointerId)) return;
    down.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const m = mid();
    if (Math.hypot(m.cx - from.cx, m.cy - from.cy) > 6 || down.size > 1) moved = true;
    if (down.size > 1 && from.d) {
      z = Math.max(1, Math.min(6, (from.z * m.d) / from.d));
      // The point under the fingers stays under them.
      x = m.cx - ((from.cx - from.x) * z) / from.z;
      y = m.cy - ((from.cy - from.y) * z) / from.z;
      limit();
    } else {
      x = from.x + m.cx - from.cx;
      y = z > 1 ? from.y + m.cy - from.cy : 0;
      if (z > 1) limit();
    }
    if (moved) place();
  });
  const up = (e: PointerEvent) => {
    if (!down.delete(e.pointerId)) return;
    if (down.size) return hold();
    if (z <= 1.02) {
      const far = x;
      z = 1;
      x = y = 0;
      const fast = Math.abs(far) > 30 && Date.now() - from.t < 260;
      if (moved && (Math.abs(far) > innerWidth / 4 || fast)) return go(far < 0 ? i + 1 : i - 1);
    }
    if (!moved && e.type === 'pointerup') {
      if (tapped && e.timeStamp - tapped < 350) {
        tapped = 0;
        const cx = e.clientX - innerWidth / 2;
        const cy = e.clientY - innerHeight / 2;
        if (z > 1) {
          z = 1;
          x = y = 0;
        } else {
          z = 2.5;
          x = -cx * 1.5;
          y = -cy * 1.5;
          limit();
        }
      } else tapped = e.timeStamp;
    }
    place(true);
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    z = Math.max(1, Math.min(6, z * (e.deltaY < 0 ? 1.15 : 0.87)));
    limit();
    place();
  });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') go(i - 1);
    if (e.key === 'ArrowRight') go(i + 1);
  });
  const close = openLayer(el, t('photo'));
  go(i);
}

/* ---------- From the phone ---------- */

export interface Shot {
  blob: Blob;
  data: string;
  thumb: string;
}
export const base64 = (b: Blob) =>
  new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(',')[1] ?? '');
    r.onerror = () => no(r.error);
    r.readAsDataURL(b);
  });
const jpeg = (c: HTMLCanvasElement, q: number) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('jpeg'))), 'image/jpeg', q));

/** A photo as it was taken: turned right, 1600 px at most. */
export async function canvasOf(file: Blob, side = 1600): Promise<HTMLCanvasElement> {
  let src: ImageBitmap | HTMLImageElement | undefined = await createImageBitmap?.(file, { imageOrientation: 'from-image' }).catch(() => undefined);
  if (!src) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    await img.decode().finally(() => setTimeout(() => URL.revokeObjectURL(url), 1000));
    src = img;
  }
  return scaled(src, src.width, src.height, side);
}
function scaled(src: CanvasImageSource, w: number, ht: number, side: number): HTMLCanvasElement {
  const k = Math.min(1, side / Math.max(w, ht));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(ht * k));
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
export async function shotOf(c: HTMLCanvasElement): Promise<Shot> {
  const blob = await jpeg(c, 0.8);
  const small = await jpeg(scaled(c, c.width, c.height, 320), 0.7);
  return { blob, data: await base64(blob), thumb: await base64(small) };
}
