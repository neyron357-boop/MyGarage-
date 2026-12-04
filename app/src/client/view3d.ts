import type { ClientPage, PageMark, PageVisit } from '../domain/clientPage';
import type { DamageMark } from '../domain/types';
import type { CarScene } from '../ui/car3d/scene';
import { DAMAGE_COLORS } from '../ui/car3d/colors';
import { h } from './dom';
import { w } from './strings';

/*
 * The job card's car in 3D on the page (the app's own scene, ui/car3d/scene.ts — three.js comes only when the section is
 * near the screen): the car's body and colour, its plate; the check-in's points on it. The owner turns it with a finger;
 * a tap on a point (or its row below) turns the car to it and shows its photos. Nothing is put on the car here (`locked`).
 * Several visits with points — chips choose whose.
 */

const asMark = (m: PageMark): DamageMark => ({ id: m.id, inspectionId: '', view: m.view, x: m.x, y: m.y, type: m.type, part: m.part, at: m.at }) as DamageMark;

export function car3dSection(page: ClientPage, onPhotos: (ids: string[], start: number) => void, thumb: (id: string) => HTMLElement, when: (iso: string) => string): HTMLElement | undefined {
  const withMarks = page.visits.filter((v) => v.marks.length);
  const host = h('div', { class: 'car3d', 'data-loading': '' });
  const list = h('div', { class: 'cp-marks' });
  const chips = h('div', { class: 'cp-chips' });
  let scene: CarScene | undefined;
  let visit: PageVisit | undefined = withMarks[0];
  let picked: string | null = null;

  const drawList = () => {
    list.replaceChildren();
    if (!visit) {
      list.append(h('p', { class: 'cp-muted' }, w('car3dNone')));
      return;
    }
    for (const m of visit.marks) {
      const photos = m.media;
      const row = h(
        'button',
        {
          type: 'button',
          class: 'cp-mark',
          'data-picked': picked === m.id ? '' : undefined,
          onclick: () => {
            picked = m.id;
            scene?.setMarks(visit!.marks.map(asMark), picked);
            scene?.face(asMark(m));
            drawList();
            if (photos.length) onPhotos(photos, 0);
          },
        },
        h('span', { class: 'cp-mark-n', style: `background:${DAMAGE_COLORS[m.type]}` }, String(m.n)),
        h('span', { class: 'cp-mark-text' }, h('b', null, m.partWords), h('span', null, m.typeWords)),
        photos.length ? h('span', { class: 'cp-mark-photos' }, ...photos.slice(0, 2).map(thumb)) : null,
      );
      list.append(row);
    }
  };

  const pick = (v: PageVisit) => {
    visit = v;
    picked = null;
    scene?.setMarks(v.marks.map(asMark), null);
    scene?.turnTo('3d');
    chips.querySelectorAll('button').forEach((b) => b.toggleAttribute('data-on', b.dataset.visit === v.id));
    drawList();
  };
  if (withMarks.length > 1)
    for (const v of withMarks) chips.append(h('button', { type: 'button', class: 'cp-chip', 'data-visit': v.id, 'data-on': v === visit ? '' : undefined, onclick: () => pick(v) }, w('marksOf', { when: when(v.at) })));

  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    import('../ui/car3d/scene')
      .then(({ createCarScene, webglOk }) => {
        if (!webglOk()) {
          host.remove();
          return;
        }
        scene = createCarScene(host, {
          shape: page.car.shape,
          look: { paint: page.car.paint, plate: page.car.plate },
          onTap: () => undefined,
          onPick: (id) => {
            const m = visit?.marks.find((x) => x.id === id);
            if (!m) return;
            picked = id;
            scene?.setMarks(visit!.marks.map(asMark), picked);
            scene?.face(asMark(m));
            drawList();
            list.querySelector('[data-picked]')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          },
          onTurn: () => undefined,
          locked: true,
        });
        scene.setMarks((visit?.marks ?? []).map(asMark), null);
        host.removeAttribute('data-loading');
      })
      .catch(() => host.remove());
  };
  // Only when the section comes near: the rest of the page never waits for three.js.
  const io = new IntersectionObserver(
    (entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        start();
      }
    },
    { rootMargin: '400px 0px' },
  );
  io.observe(host);
  drawList();
  return h('section', { class: 'cp-section', id: 'car3d' }, h('h2', null, w('car3d')), h('p', { class: 'cp-hint' }, w('car3dHint')), withMarks.length > 1 ? chips : null, host, list);
}
