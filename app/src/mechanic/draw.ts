import { h } from '../client/dom';
import { canvasOf, shotOf, type Shot } from './photos';
import { t } from './strings';
import { button, chips, ico, openLayer, round, toast, type IconName } from './ui';

/*
 * A photo before it goes: what it shows, and what he draws on it — an arrow, a circle, a line of the hand. Two files go: the photo as it
 * was taken and the drawn one beside it; the first is never replaced by the second.
 */

export interface Taken {
  kind: 'old' | 'place' | 'damage';
  orig: Shot;
  drawn?: Shot;
  url: string;
}
type Tool = 'arrow' | 'circle' | 'free';
interface Shape {
  tool: Tool;
  pts: [number, number][];
}

/** The drawing in the picture's own pixels: red with a white edge — seen on black metal and on a white rag. */
export function paint(g: CanvasRenderingContext2D, shapes: Shape[], side: number) {
  g.lineCap = g.lineJoin = 'round';
  for (const s of shapes) {
    const [a] = s.pts;
    const b = s.pts[s.pts.length - 1];
    const path = new Path2D();
    if (s.tool === 'free') s.pts.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y)));
    else if (s.tool === 'circle') path.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2, 0, 0, Math.PI * 2);
    else {
      const w = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const head = Math.min(side / 14, Math.hypot(b[0] - a[0], b[1] - a[1]) / 2);
      path.moveTo(...a);
      path.lineTo(...b);
      for (const d of [-0.5, 0.5]) {
        path.moveTo(...b);
        path.lineTo(b[0] - head * Math.cos(w + d), b[1] - head * Math.sin(w + d));
      }
    }
    for (const [color, wide] of [['#ffffff', 1.9], ['#e5231b', 1]] as const) {
      g.strokeStyle = color;
      g.lineWidth = (side / 130) * wide;
      g.stroke(path);
    }
  }
}

/** `ask` — what it shows is chosen here (a received part's photo is always of that part). */
export async function takePhoto(file: File, ask = true): Promise<Taken | undefined> {
  let photo: HTMLCanvasElement;
  try {
    photo = await canvasOf(file);
  } catch {
    toast(t('badPhoto'), 'bad');
    return undefined;
  }
  return new Promise((done) => {
    let kind: Taken['kind'] = 'old';
    let tool: Tool = 'circle';
    const shapes: Shape[] = [];
    const side = Math.max(photo.width, photo.height);
    const view = h('canvas', { width: photo.width, height: photo.height, 'aria-label': t('drawHere') });
    const g = view.getContext('2d')!;
    const undo = round('undo', t('undo'), () => {
      shapes.pop();
      draw();
    });
    const draw = () => {
      g.drawImage(photo, 0, 0);
      paint(g, shapes, side);
      undo.disabled = !shapes.length;
    };
    const tools = h('div', { class: 'tools', role: 'radiogroup', 'aria-label': t('drawHere') });
    const toolButtons = ([['circle', 'circle', 'tCircle'], ['arrow', 'arrow', 'tArrow'], ['free', 'draw', 'tFree']] as [Tool, IconName, 'tCircle' | 'tArrow' | 'tFree'][]).map(([v, i, word]) =>
      h('button', { type: 'button', role: 'radio', 'data-tool': v, 'aria-label': t(word), 'aria-checked': String(v === tool), onclick: () => ((tool = v), toolButtons.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.tool === v)))) }, ico(i, 24)),
    );
    tools.append(...toolButtons, undo);

    let now: Shape | undefined;
    const at = (e: PointerEvent): [number, number] => {
      const r = view.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * view.width, ((e.clientY - r.top) / r.height) * view.height];
    };
    view.addEventListener('pointerdown', (e) => {
      if (now) return;
      view.setPointerCapture(e.pointerId);
      now = { tool, pts: [at(e)] };
      shapes.push(now);
    });
    view.addEventListener('pointermove', (e) => {
      if (!now) return;
      if (now.tool === 'free') now.pts.push(at(e));
      else now.pts[1] = at(e);
      draw();
    });
    const lift = () => {
      if (!now) return;
      // A touch without a line is not a drawing.
      const xs = now.pts.map((p) => p[0]);
      const ys = now.pts.map((p) => p[1]);
      if (Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys) < side / 40) shapes.pop();
      now = undefined;
      draw();
    };
    view.addEventListener('pointerup', lift);
    view.addEventListener('pointercancel', lift);

    let out: Taken | undefined;
    const send = button('main', 'check', t('usePhoto'), async () => {
      send.disabled = true;
      try {
        const orig = await shotOf(photo);
        const drawn = shapes.length ? await shotOf(view) : undefined;
        out = { kind, orig, drawn, url: URL.createObjectURL((drawn ?? orig).blob) };
        close();
      } catch {
        send.disabled = false;
        toast(t('badPhoto'), 'bad');
      }
    });
    const el = h(
      'div',
      { class: 'layer editor' },
      h('header', null, h('h2', null, t('drawHere')), round('close', t('close'), () => close())),
      h('div', { class: 'canvas' }, view),
      h(
        'div',
        { class: 'foot' },
        tools,
        ask ? chips([{ v: 'old', word: t('kOld') }, { v: 'place', word: t('kPlace') }, { v: 'damage', word: t('kDamage') }], () => [kind], (v) => (kind = v), { label: t('whatShows') }) : null,
        send,
      ),
    );
    const close = openLayer(el, t('drawHere'), () => done(out));
    draw();
  });
}

/** The camera or the pictures of the phone: two buttons, each a file chooser of its own. */
export function pickers(onpick: (f: File) => void): HTMLElement {
  const one = (name: IconName, word: string, capture: boolean) => {
    const input = h('input', { type: 'file', accept: 'image/*', ...(capture ? { capture: 'environment' } : {}), class: 'sr', tabindex: -1, 'aria-hidden': 'true' });
    input.addEventListener('change', () => {
      const f = input.files?.[0];
      input.value = '';
      if (f) onpick(f);
    });
    return h('div', { class: 'picker', 'data-pick': capture ? 'camera' : 'gallery' }, button('soft', name, word, () => input.click()), input);
  };
  return h('div', { class: 'pickers' }, one('camera', t('takePhoto'), true), one('photo', t('fromGallery'), false));
}

/** The photos of a form: taken one by one, looked at, taken away. */
export function photoField(list: Taken[], onchange: () => void, ask = true): HTMLElement {
  const row = h('div', { class: 'taken' });
  const draw = () => {
    row.replaceChildren(
      ...list.map((x) =>
        h('div', { class: 'tk' }, h('img', { src: x.url, alt: t('photo') }), round('close', t('remove'), () => {
          list.splice(list.indexOf(x), 1);
          draw();
          onchange();
        })),
      ),
    );
    row.hidden = !list.length;
  };
  draw();
  return h('div', null, row, pickers((f) => {
    void takePhoto(f, ask).then((x) => {
      if (!x) return;
      list.push(x);
      draw();
      onchange();
    });
  }));
}
