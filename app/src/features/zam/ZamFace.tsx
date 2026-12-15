import { memo, useEffect, useId, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { useScreen } from '../../ui/stack';
import { subscribeZamAlive, zamAlive } from '../../ui/zamAlive';
import { eyeOf, holdFor, nextAct, POSES, reactionTo, REST, restFor, tickled, type Pose, type PoseId, type ZamMood } from './zamMimic';

export type { ZamMood } from './zamMimic';

/**
 * «Зам»'s face (v1.82): a hex nut whose hole is a dark little screen with two eyes — the garage's own, not a robot out of a
 * picture bank. Flat steel, two facets, no glow (docs/design/DESIGN.md).
 *
 * Alive (v1.84, замечание владельца №63: «хочу, чтобы персонаж был живым, анимированным, с живыми и постоянными мимиками»): its lids come
 * down, slant and smile, its eyes grow, wink, look about (on a PC — after the mouse; on a phone — at a finger), its mouth smiles, rounds,
 * goes flat, its head tilts and hops, a big face breathes, asleep it nods and lets a «z» go; a touch makes it laugh. What it does — only
 * `zamMimic.ts`; its mood — amber eyes when a thing is late.
 *
 * Moved by hand: a timer sets a pose (`transform`, `data-shut`, `data-mouth`), a short transition carries it. An endless CSS animation
 * would keep the screen's layers awake on the phone (and e2e's pictures wait for every animation to end); nothing of it runs while the
 * page is not seen or its screen is not in front. The system's «less motion» does not stop it (the garage's PC has Windows' animations
 * off — the face stood dead); «Оформление → Мимика Зама» does (`ui/zamAlive.ts`; the transitions — `--zt` in calm.css).
 */

const between = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (x: number) => Math.max(-1, Math.min(1, x));
/** The eye's height in the face's units: the lids' way. */
const EYE_H = 12.6;
/** A face this big plays all of it (breath, the eyes after the pointer, a touch); a small one in a corner — the expressions, calmer. */
const STAGE = 60;
const mark = (el: Element, name: string, v: string | undefined) => (v ? el.setAttribute(name, v) : el.removeAttribute(name));

/** A pose on a face: its eyes, lids, head, shut eyes and mouth (where it looks — the caller's). */
export function paintPose(svg: SVGSVGElement, p: Pose): void {
  for (const side of ['l', 'r'] as const) {
    const e = eyeOf(p, side);
    const s = side === 'l' ? 1 : -1;
    svg.querySelector<SVGGElement>(`.zf-eye-${side}`)!.style.transform = `translate(0px, ${e.y}px) scale(${e.sx}, ${e.sy})`;
    svg.querySelector<SVGRectElement>(`.zf-lid-${side}`)!.style.transform = `translateY(${(e.lid * EYE_H).toFixed(2)}px) rotate(${e.tilt * s}deg)`;
    svg.querySelector<SVGEllipseElement>(`.zf-low-${side}`)!.style.transform = `translateY(${(-e.low * EYE_H).toFixed(2)}px)`;
  }
  svg.querySelector<SVGGElement>('.zf-head')!.style.transform = `translate(0px, ${p.y ?? 0}px) rotate(${p.tilt ?? 0}deg)`;
  mark(svg, 'data-shut', p.shut);
  mark(svg, 'data-mouth', p.mouth);
}

export const ZamFace = memo(function ZamFace({ size = 40, mood = 'calm', talking, look = 0 }: { size?: number; mood?: ZamMood; talking?: boolean; /** Where the eyes rest: −1 left … 1 right. */ look?: number }) {
  const root = useRef<SVGSVGElement>(null);
  const mouth = useRef<SVGRectElement>(null);
  const was = useRef<ZamMood>();
  const screen = useScreen();
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const stage = size >= STAGE;
  const alive = useSyncExternalStore(subscribeZamAlive, zamAlive);

  // its expressions, its eyes, its breath
  useLayoutEffect(() => {
    const svg = root.current;
    if (!svg) return;
    const $ = (s: string) => svg.querySelector<SVGGraphicsElement>(s)!;
    const float = $('.zf-float');
    const gaze = $('.zf-gaze');
    const blinks = [$('.zf-blink-l'), $('.zf-blink-r')];
    const z = svg.querySelector<SVGGraphicsElement>('.zf-z');
    /** Its screen is the one looked at, and the face is on it. */
    const seen = () => document.visibilityState === 'visible' && (!screen || screen.front()) && ((svg as Element & { checkVisibility?: () => boolean }).checkVisibility?.() ?? true);

    let shown: PoseId = REST[mood];
    const now = (): Pose => POSES[shown];
    let looked = false;
    /** Till when the eyes are after the mouse or a finger: no expression moves them meanwhile. */
    let followed = 0;
    const lookAt = (x: number, y: number) => {
      gaze.style.transform = `translate(${((clamp(x) + look) * 3.4).toFixed(2)}px, ${(clamp(y) * 2.8).toFixed(2)}px)`;
    };
    const show = (pid: PoseId) => {
      const p: Pose = POSES[pid];
      shown = pid;
      paintPose(svg, p);
      mark(svg, 'data-pose', pid);
      if (performance.now() < followed) return;
      if (p.gaze) lookAt(p.gaze[0], p.gaze[1]);
      else if (looked) lookAt(between(-0.2, 0.2), between(-0.15, 0.15));
      looked = !!p.gaze;
    };

    const rest = REST[mood];
    const react = reactionTo(was.current, mood);
    was.current = mood;
    if (!alive) {
      show(rest);
      lookAt(...((POSES[rest] as Pose).gaze ?? [0, 0]));
      float.style.transform = '';
      return;
    }

    const timers = new Set<number>();
    const later = (f: () => void, ms: number) => {
      const t = window.setTimeout(() => {
        timers.delete(t);
        f();
      }, ms);
      timers.add(t);
    };
    // one expression, then its rest, then another — never two the same in a row
    let acting = false;
    let last: PoseId | undefined;
    let stepAt = 0;
    const next = (ms: number) => {
      window.clearTimeout(stepAt);
      stepAt = window.setTimeout(step, ms);
    };
    const act = (pid: PoseId) => {
      show(pid);
      acting = true;
      last = pid;
      next(holdFor(pid));
    };
    function step() {
      if (!seen()) return next(1500);
      if (acting) {
        show(rest);
        acting = false;
        return next(restFor(mood, !!talking, stage));
      }
      act(nextAct(mood, !!talking, last));
    }
    if (react) act(react);
    else {
      show(rest);
      next(restFor(mood, !!talking, stage) / 2);
    }

    // the blink — now and then twice
    const blink = () => {
      if (seen() && !now().shut) {
        for (const b of blinks) b.style.transform = 'scaleY(0.08)';
        window.setTimeout(() => blinks.forEach((b) => (b.style.transform = '')), 100);
      }
      later(blink, Math.random() < 0.18 ? 240 : between(2200, 5200));
    };
    later(blink, between(700, 2200));

    // the eyes never stand still: little moves about where they look, now and then a glance away
    const saccade = () => {
      const p = now();
      if (seen() && !p.shut && performance.now() > followed) {
        const [bx, by] = p.gaze ?? [0, 0];
        const far = !p.gaze && Math.random() < 0.24;
        lookAt(bx + (far ? between(-0.9, 0.9) : between(-0.22, 0.22)), by + (far ? between(-0.5, 0.45) : between(-0.16, 0.16)));
        looked = looked || far;
      }
      later(saccade, stage ? between(700, 2600) : between(1600, 4800));
    };
    later(saccade, between(500, 1500));

    if (!stage) {
      return () => {
        window.clearTimeout(stepAt);
        timers.forEach((t) => window.clearTimeout(t));
      };
    }

    // a big face breathes; asleep — slower, with a «z» now and then
    let up = false;
    const breathe = () => {
      if (seen()) {
        up = !up;
        float.style.transform = `translate(0px, ${up ? -0.7 : 0.5}px)`;
      }
      later(breathe, mood === 'sleep' ? 2600 : 1800);
    };
    breathe();
    const snore = () => {
      if (seen() && z && now().shut === 'sleep')
        z.animate(
          [
            { opacity: 0, transform: 'translate(0px, 0px) scale(0.6)' },
            { opacity: 1, offset: 0.3 },
            { opacity: 0, transform: 'translate(5px, -8px) scale(1.1)' },
          ],
          { duration: 2400, easing: 'ease-out' },
        );
      later(snore, between(2600, 3800));
    };
    if (mood === 'sleep') later(snore, 1200);

    // the eyes after the mouse (a PC), at a finger (a phone); a touch on it — it laughs
    const hover = typeof matchMedia === 'function' && matchMedia('(hover: hover)').matches;
    let px = 0;
    let py = 0;
    let frame = 0;
    const toward = () => {
      frame = 0;
      if (!seen() || now().shut) return;
      const r = svg.getBoundingClientRect();
      const dx = px - (r.left + r.width / 2);
      const dy = py - (r.top + r.height / 2);
      const k = 1.4 / (Math.hypot(dx, dy) + r.width);
      lookAt(dx * k, dy * k * 0.9);
      looked = true;
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || !hover) return;
      px = e.clientX;
      py = e.clientY;
      followed = performance.now() + 2500;
      if (!frame) frame = requestAnimationFrame(toward);
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      px = e.clientX;
      py = e.clientY;
      followed = performance.now() + 900;
      if (!frame) frame = requestAnimationFrame(toward);
    };
    const onTouchIt = () => seen() && act(tickled(mood));
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true, capture: true });
    svg.addEventListener('pointerdown', onTouchIt);
    return () => {
      window.clearTimeout(stepAt);
      timers.forEach((t) => window.clearTimeout(t));
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown, { capture: true });
      svg.removeEventListener('pointerdown', onTouchIt);
    };
  }, [mood, talking, look, stage, alive]); // eslint-disable-line react-hooks/exhaustive-deps

  // the mouth while it talks
  useEffect(() => {
    const m = mouth.current;
    if (!m || !talking) return;
    if (!alive) {
      m.style.transform = 'scaleY(1)';
      return;
    }
    const timer = window.setInterval(() => (m.style.transform = `scaleY(${between(0.3, 1.5).toFixed(2)})`), 110);
    return () => {
      window.clearInterval(timer);
      m.style.transform = 'scaleY(0.25)';
    };
  }, [talking, alive]);

  const eye = (side: 'l' | 'r', x: number) => (
    <g className={`zf-eye zf-eye-${side}`}>
      <g className={`zf-blink zf-blink-${side}`}>
        <rect className="zf-ball" x={x} y="25" width="6.6" height={EYE_H} rx="3.3" />
        <g clipPath={`url(#${id}${side})`}>
          <rect className={`zf-lid zf-lid-${side}`} x={x - 2.7} y="12" width="12" height="13" />
          <ellipse className={`zf-low zf-low-${side}`} cx={x + 3.3} cy="43.6" rx="4.8" ry="6" />
        </g>
      </g>
    </g>
  );
  return (
    <svg ref={root} className="zam-face" width={size} height={size} viewBox="0 0 64 64" data-mood={mood} data-talking={talking || undefined} data-stage={stage || undefined} data-alive={alive || undefined} aria-hidden focusable="false">
      {/* the lids' room: the eye and half a unit round it (dark on the dark screen — unseen); cut to the eye exactly, its white edge
          showed round a lid as a thin ring */}
      <defs>
        <clipPath id={`${id}l`}>
          <rect x="20.9" y="24.5" width="7.6" height={EYE_H + 1} rx="3.8" />
        </clipPath>
        <clipPath id={`${id}r`}>
          <rect x="35.5" y="24.5" width="7.6" height={EYE_H + 1} rx="3.8" />
        </clipPath>
      </defs>
      <g className="zf-float">
        <g className="zf-head">
          {/* the nut: its corners rounded by the stroke */}
          <path className="zam-nut" d="M18.4 8.6h27.2L59.2 32 45.6 55.4H18.4L4.8 32z" />
          <path className="zam-nut-shade" d="M4.8 32 18.4 55.4h27.2L59.2 32z" />
          <circle className="zam-chamfer" cx="32" cy="32" r="23.4" />
          <circle className="zam-hole" cx="32" cy="32" r="19.4" />
          <g className="zf-gaze">
            <g className="zf-eyes">
              {eye('l', 21.4)}
              {eye('r', 36)}
            </g>
            <g className="zf-shut zf-shut-sleep">
              <path d="M20.6 32.4q4.2 3 8.4 0" />
              <path d="M35 32.4q4.2 3 8.4 0" />
            </g>
            <g className="zf-shut zf-shut-laugh">
              <path d="M20.4 33.4q4.4-7 8.8 0" />
              <path d="M34.8 33.4q4.4-7 8.8 0" />
            </g>
            <path className="zf-m zf-m-smile" d="M27 40.4q5 4.4 10 0" />
            <path className="zf-m zf-m-grin" d="M26.2 39.6h11.6q0 5.8-5.8 5.8t-5.8-5.8z" />
            <ellipse className="zf-m zf-m-o" cx="32" cy="42.6" rx="2.3" ry="2.7" />
            <path className="zf-m zf-m-flat" d="M29.2 42.4h5.6" />
            {talking && <rect ref={mouth} className="zam-mouth" x="27.4" y="39" width="9.2" height="6" rx="3" />}
          </g>
        </g>
      </g>
      {stage && mood === 'sleep' && <path className="zf-z" d="M49 5.5h5l-5 5.5h5" />}
    </svg>
  );
});
