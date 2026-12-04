import type { ClientPage, PageMark, PageVisit } from '../domain/clientPage';
import type { DamageMark } from '../domain/types';
import type { CarScene, CarView } from '../ui/car3d/scene';
import { DAMAGE_COLORS } from '../ui/car3d/colors';
import { h, icon, ICONS } from './dom';
import { w, type WordKey } from './strings';

/*
 * The job card's car in 3D on the page (the app's own scene, ui/car3d/scene.ts — three.js comes only when the section is
 * near the screen): the car's body and colour, its plate; the check-in's points on it. The owner turns it with a finger or
 * straight to a side (the chips under it), brings it closer with two fingers, opens it on the whole screen; a tap on a point
 * (or its row below) turns the car to it and shows its photos. Nothing is put on the car here (`locked`). Several visits with
 * points — chips choose whose.
 */

const asMark = (m: PageMark): DamageMark => ({ id: m.id, inspectionId: '', view: m.view, x: m.x, y: m.y, type: m.type, part: m.part, at: m.at }) as DamageMark;
const VIEWS: [CarView, WordKey][] = [
  ['3d', 'view.3d'],
  ['front', 'view.front'],
  ['left', 'view.left'],
  ['right', 'view.right'],
  ['rear', 'view.rear'],
  ['top', 'view.top'],
];

export function car3dSection(page: ClientPage, onPhotos: (ids: string[], start: number) => void, thumb: (id: string) => HTMLElement, when: (iso: string) => string): HTMLElement {
  const withMarks = page.visits.filter((v) => v.marks.length);
  const host = h('div', { class: 'car3d', 'data-loading': '' });
  const list = h('div', { class: 'cp-marks' });
  const chips = h('div', { class: 'cp-chips' });
  const sides = h('div', { class: 'cp-views' });
  let scene: CarScene | undefined;
  let visit: PageVisit | undefined = withMarks[0];
  let picked: string | null = null;

  const turn = (v: CarView) => {
    scene?.turnTo(v);
    sides.querySelectorAll('button').forEach((b) => b.toggleAttribute('data-on', b.dataset.view === v));
  };
  for (const [v, k] of VIEWS) sides.append(h('button', { type: 'button', class: 'cp-view', 'data-view': v, 'data-on': v === '3d' ? '' : undefined, onclick: () => turn(v) }, w(k)));

  const pickMark = (m: PageMark, photos: boolean) => {
    picked = m.id;
    scene?.setMarks(visit!.marks.map(asMark), picked);
    scene?.face(asMark(m));
    sides.querySelectorAll('button').forEach((b) => b.removeAttribute('data-on'));
    drawList();
    if (photos && m.media.length) onPhotos(m.media, 0);
  };
  const drawList = () => {
    list.replaceChildren();
    if (!visit) {
      list.append(h('p', { class: 'cp-muted cp-none' }, w('car3dNone')));
      return;
    }
    for (const m of visit.marks)
      list.append(
        h(
          'button',
          { type: 'button', class: 'cp-mark', 'data-picked': picked === m.id ? '' : undefined, onclick: () => pickMark(m, true) },
          h('span', { class: 'cp-mark-n', style: `background:${DAMAGE_COLORS[m.type]}` }, String(m.n)),
          h('span', { class: 'cp-mark-text' }, h('b', null, m.partWords), h('span', null, m.typeWords, m.media.length ? ` · ${w('photosN', { n: m.media.length })}` : '')),
          m.media.length ? h('span', { class: 'cp-mark-photos' }, ...m.media.slice(0, 2).map(thumb)) : null,
        ),
      );
  };
  const pick = (v: PageVisit) => {
    visit = v;
    picked = null;
    scene?.setMarks(v.marks.map(asMark), null);
    turn('3d');
    chips.querySelectorAll('button').forEach((b) => b.toggleAttribute('data-on', b.dataset.visit === v.id));
    drawList();
  };
  if (withMarks.length > 1)
    for (const v of withMarks) chips.append(h('button', { type: 'button', class: 'cp-chip', 'data-visit': v.id, 'data-on': v === visit ? '' : undefined, onclick: () => pick(v) }, w('marksOf', { when: when(v.at) })));

  /* The whole screen: the car alone, its sides under it; «Back» or × — back to the page. */
  const box = h('div', { class: 'cp-3d' }, host, sides);
  const full = h('button', { type: 'button', class: 'cp-3d-full', 'aria-label': w('fullScreen') }, icon(ICONS.expand, 20));
  const shut = h('button', { type: 'button', class: 'cp-3d-shut', 'aria-label': w('close') }, icon(ICONS.close, 22));
  box.append(full, shut);
  let isFull = false;
  const onPop = () => setFull(false);
  const setFull = (on: boolean) => {
    if (on === isFull) return;
    isFull = on;
    box.toggleAttribute('data-full', on);
    document.documentElement.classList.toggle('cv-open', on);
    if (on) {
      history.pushState({ c3: true }, '', location.href);
      window.addEventListener('popstate', onPop);
    } else window.removeEventListener('popstate', onPop);
  };
  full.addEventListener('click', () => setFull(true));
  shut.addEventListener('click', () => history.back());

  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    import('../ui/car3d/scene')
      .then(({ createCarScene, webglOk }) => {
        if (!webglOk()) {
          box.remove();
          return;
        }
        scene = createCarScene(host, {
          shape: page.car.shape,
          look: { paint: page.car.paint, plate: page.car.plate },
          onTap: () => undefined,
          onPick: (id) => {
            const m = visit?.marks.find((x) => x.id === id);
            if (!m) return;
            pickMark(m, false);
            list.querySelector('[data-picked]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          },
          onTurn: () => sides.querySelectorAll('button').forEach((b) => b.removeAttribute('data-on')),
          locked: true,
        });
        scene.setMarks((visit?.marks ?? []).map(asMark), null);
        host.removeAttribute('data-loading');
      })
      .catch(() => box.remove());
  };
  // Only when the section comes near — and the finger has stopped (v1.46.3: the car made in the middle of a swipe cost the swipe
  // its frames); a touch on the car — at once.
  let quiet = 0;
  const whenStill = () => {
    window.clearTimeout(quiet);
    quiet = window.setTimeout(() => {
      window.removeEventListener('scroll', whenStill);
      const idle = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
      if (idle) idle(start, { timeout: 1200 });
      else start();
    }, 260);
  };
  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        window.addEventListener('scroll', whenStill, { passive: true });
        whenStill();
      }
    },
    { rootMargin: '500px 0px' },
  );
  io.observe(host);
  host.addEventListener('pointerdown', () => start(), { once: true });
  drawList();
  const n = visit?.marks.length ?? 0;
  return h(
    'section',
    { class: 'cp-section', id: 'car3d' },
    h('h2', null, w('car3d'), n ? h('span', { class: 'cp-count' }, w('pointsN', { n })) : null),
    h('p', { class: 'cp-hint' }, w('car3dHint')),
    withMarks.length > 1 ? chips : null,
    box,
    list,
  );
}
