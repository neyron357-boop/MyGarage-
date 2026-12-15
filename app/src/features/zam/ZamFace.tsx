import { memo, useEffect, useRef } from 'react';
import { useScreen } from '../../ui/stack';

/**
 * «Зам»'s face (v1.82): a hex nut whose hole is a dark little screen with two eyes — the garage's own, not a robot out of a
 * picture bank. Flat steel, two facets, no glow (docs/design/DESIGN.md). It blinks, looks aside, talks while the voice speaks; its
 * mood is in the eyes alone: amber — something is late, two arcs — all done, two lines — asleep.
 *
 * Moved by hand (a timer sets `transform`, a short transition carries it): an endless CSS animation would keep the screen's
 * layers awake on the phone, and nothing of it runs with «Уменьшение движения» or while the page is not seen.
 */
export type ZamMood = 'calm' | 'alert' | 'happy' | 'sleep' | 'think';

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const between = (a: number, b: number) => a + Math.random() * (b - a);

export const ZamFace = memo(function ZamFace({ size = 40, mood = 'calm', talking, look = 0 }: { size?: number; mood?: ZamMood; talking?: boolean; /** Where the eyes rest: −1 left … 1 right. */ look?: number }) {
  const eyes = useRef<SVGGElement>(null);
  const gaze = useRef<SVGGElement>(null);
  const mouth = useRef<SVGRectElement>(null);
  const screen = useScreen();
  /** Its screen is the one looked at. */
  const seen = () => document.visibilityState === 'visible' && (!screen || screen.front());
  const open = mood === 'calm' || mood === 'alert' || mood === 'think';

  // the blink, and a look aside now and then
  useEffect(() => {
    if (!open || still()) return;
    let timer = 0;
    const blink = () => {
      if (seen() && eyes.current) {
        eyes.current.style.transform = 'scaleY(0.08)';
        window.setTimeout(() => eyes.current && (eyes.current.style.transform = ''), 110);
      }
      timer = window.setTimeout(blink, Math.random() < 0.18 ? 260 : between(2600, 6200));
    };
    timer = window.setTimeout(blink, between(900, 2600));
    return () => window.clearTimeout(timer);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const g = gaze.current;
    if (!g) return;
    const rest = `translate(${look * 3}px, 0px)`;
    g.style.transform = rest;
    if (!open || still()) return;
    let timer = 0;
    let side = 1;
    const go = () => {
      if (seen()) {
        if (mood === 'think') {
          side = -side;
          g.style.transform = `translate(${side * 3}px, -2.4px)`;
        } else {
          g.style.transform = `translate(${(Math.random() < 0.5 ? -1 : 1) * between(1.6, 3)}px, ${between(-1, 1)}px)`;
          window.setTimeout(() => (g.style.transform = rest), between(500, 1100));
        }
      }
      timer = window.setTimeout(go, mood === 'think' ? 620 : between(3800, 8200));
    };
    timer = window.setTimeout(go, mood === 'think' ? 60 : between(1800, 5000));
    return () => window.clearTimeout(timer);
  }, [open, mood, look]); // eslint-disable-line react-hooks/exhaustive-deps
  // the mouth while it talks
  useEffect(() => {
    const m = mouth.current;
    if (!m || !talking) return;
    if (still()) {
      m.style.transform = 'scaleY(1)';
      return;
    }
    const timer = window.setInterval(() => (m.style.transform = `scaleY(${between(0.3, 1.5).toFixed(2)})`), 110);
    return () => {
      window.clearInterval(timer);
      m.style.transform = 'scaleY(0.25)';
    };
  }, [talking]);

  return (
    <svg className="zam-face" width={size} height={size} viewBox="0 0 64 64" data-mood={mood} data-talking={talking || undefined} aria-hidden focusable="false">
      {/* the nut: its corners rounded by the stroke */}
      <path className="zam-nut" d="M18.4 8.6h27.2L59.2 32 45.6 55.4H18.4L4.8 32z" />
      <path className="zam-nut-shade" d="M4.8 32 18.4 55.4h27.2L59.2 32z" />
      <circle className="zam-chamfer" cx="32" cy="32" r="23.4" />
      <circle className="zam-hole" cx="32" cy="32" r="19.4" />
      <g ref={gaze} className="zam-gaze">
        {open ? (
          <g ref={eyes} className="zam-eyes">
            <rect x="21.4" y={talking ? 22.4 : 25} width="6.6" height="12.6" rx="3.3" />
            <rect x="36" y={talking ? 22.4 : 25} width="6.6" height="12.6" rx="3.3" />
          </g>
        ) : mood === 'happy' ? (
          <g className="zam-arcs">
            <path d="M20.4 33.4q4.4-7 8.8 0" />
            <path d="M34.8 33.4q4.4-7 8.8 0" />
          </g>
        ) : (
          <g className="zam-arcs">
            <path d="M20.6 32.4q4.2 3 8.4 0" />
            <path d="M35 32.4q4.2 3 8.4 0" />
          </g>
        )}
        {talking && <rect ref={mouth} className="zam-mouth" x="27.4" y="39" width="9.2" height="6" rx="3" />}
        {!talking && mood === 'happy' && <path className="zam-smile" d="M27 40.4q5 4.4 10 0" />}
      </g>
    </svg>
  );
});
