import { useEffect, useRef, useState } from 'react';
import { Velocity } from '../../ui/fling';
import { paperKey, paperOf, sharePaper, type Paper } from './papers';
import { Photo, Sign, useMoney, type Route } from './parts';
import { useNav } from './stack';

/*
 * A receipt at full size (v1.109): two fingers or a double tap — closer, dragged about while close; sideways — the next; down — closed.
 * Close — its original comes: the small print of a paper is read.
 */
const MAX = 6;

/** `ids` — photos; `pages` — pictures already here (an invoice's paper), and what sends it. */
export function Viewer({ ids, at: first, titles, pages, share }: { ids: string[]; at: number; titles: string[]; pages?: string[]; share?: () => void }) {
  const { t } = useMoney();
  const nav = useNav<Route>();
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(first);
  const [sharp, setSharp] = useState<ReadonlySet<number>>(new Set());
  const now = useRef(at);
  now.current = at;

  useEffect(() => {
    const el = track.current!;
    const page = el.closest('.page') as HTMLElement;
    el.scrollLeft = first * el.clientWidth;
    const slide = () => el.children[now.current].firstElementChild as HTMLElement;
    let k = 1;
    let x = 0;
    let y = 0;
    const put = (smooth = false) => {
      const s = slide();
      s.style.transition = smooth ? 'transform .28s cubic-bezier(.32,.72,0,1)' : 'none';
      s.style.transform = k === 1 && !x && !y ? '' : `translate3d(${x}px,${y}px,0) scale(${k})`;
      el.toggleAttribute('data-close', k > 1);
      if (k > 1.25) setSharp((had) => (had.has(now.current) ? had : new Set(had).add(now.current)));
    };
    /** Not further than its edges. */
    const within = () => {
      const s = slide();
      const mx = Math.max(0, (s.offsetWidth * k - el.clientWidth) / 2);
      const my = Math.max(0, (s.offsetHeight * k - el.clientHeight) / 2);
      x = Math.min(mx, Math.max(-mx, x));
      y = Math.min(my, Math.max(-my, y));
    };
    /** Closer by \`f\`, the place under (px, py) staying where it is. */
    const zoom = (to: number, px: number, py: number) => {
      const r = el.getBoundingClientRect();
      const cx = px - (r.left + r.width / 2);
      const cy = py - (r.top + r.height / 2);
      const next = Math.min(MAX, Math.max(1, to));
      x = cx - ((cx - x) * next) / k;
      y = cy - ((cy - y) * next) / k;
      k = next;
    };
    const reset = () => {
      k = 1;
      x = y = 0;
    };

    let mode: 'none' | 'wait' | 'side' | 'down' | 'pan' | 'pinch' = 'none';
    let sx = 0;
    let sy = 0;
    let ox = 0;
    let oy = 0;
    let dist = 0;
    let k0 = 1;
    let tap = { t: 0, x: 0, y: 0 };
    const speed = new Velocity();
    const mid = (e: TouchEvent) => [(e.touches[0].clientX + e.touches[1].clientX) / 2, (e.touches[0].clientY + e.touches[1].clientY) / 2, Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY)];
    const start = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        mode = 'pinch';
        dist = mid(e)[2];
        k0 = k;
        [sx, sy] = mid(e);
        return;
      }
      if (e.touches.length > 1) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      ox = x;
      oy = y;
      speed.reset(0, e.timeStamp);
      mode = k > 1 ? 'pan' : 'wait';
    };
    const move = (e: TouchEvent) => {
      if (mode === 'pinch' && e.touches.length >= 2) {
        e.preventDefault();
        const [mx, my, d] = mid(e);
        x += mx - sx;
        y += my - sy;
        [sx, sy] = [mx, my];
        zoom((k0 * d) / dist, mx, my);
        put();
        return;
      }
      const dx = e.touches[0].clientX - sx;
      const dy = e.touches[0].clientY - sy;
      if (mode === 'pan') {
        e.preventDefault();
        x = ox + dx;
        y = oy + dy;
        put();
      } else if (mode === 'wait') {
        if (Math.hypot(dx, dy) < 8) return;
        mode = dy > 0 && dy > Math.abs(dx) * 1.2 ? 'down' : 'side';
        if (mode === 'down') sy = e.touches[0].clientY;
      }
      if (mode === 'down') {
        e.preventDefault();
        const d = Math.max(0, e.touches[0].clientY - sy);
        speed.add(d, e.timeStamp);
        slide().style.transition = 'none';
        slide().style.transform = `translate3d(0,${d}px,0) scale(${Math.max(0.86, 1 - d / 1600)})`;
        page.style.setProperty('--dark', String(Math.max(0.3, 1 - d / 500)));
      }
    };
    const end = (e: TouchEvent) => {
      if (mode === 'pinch') {
        if (e.touches.length) {
          // One finger still down: it goes on dragging from here.
          sx = e.touches[0].clientX;
          sy = e.touches[0].clientY;
          ox = x;
          oy = y;
          mode = k > 1 ? 'pan' : 'none';
          return;
        }
        if (k < 1.05) reset();
        within();
        put(true);
      } else if (mode === 'pan') {
        within();
        put(true);
      } else if (mode === 'down') {
        const d = Math.max(0, e.changedTouches[0].clientY - sy);
        page.style.removeProperty('--dark');
        if (d + speed.now(e.timeStamp) * 200 > 130) {
          mode = 'none';
          return nav.back();
        }
        put(true);
      }
      const p = e.changedTouches[0];
      if ((mode === 'wait' || mode === 'pan') && Math.hypot(p.clientX - sx, p.clientY - sy) < 10) {
        if (e.timeStamp - tap.t < 320 && Math.hypot(p.clientX - tap.x, p.clientY - tap.y) < 30) {
          e.preventDefault();
          closer(p.clientX, p.clientY);
          tap = { t: 0, x: 0, y: 0 };
        } else tap = { t: e.timeStamp, x: p.clientX, y: p.clientY };
      }
      mode = 'none';
    };
    const closer = (px: number, py: number) => {
      if (k > 1) reset();
      else zoom(2.8, px, py);
      within();
      put(true);
    };
    // A computer: a double click, the wheel.
    const dbl = (e: MouseEvent) => closer(e.clientX, e.clientY);
    const wheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      zoom(k * Math.exp(-e.deltaY / 400), e.clientX, e.clientY);
      if (k === 1) reset();
      within();
      put();
    };
    let raf = 0;
    const scrolled = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const i = Math.min(ids.length - 1, Math.max(0, Math.round(el.scrollLeft / Math.max(1, el.clientWidth))));
        if (i === now.current) return;
        reset();
        put();
        now.current = i;
        setAt(i);
      });
    };
    const keys = (e: KeyboardEvent) => {
      const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (by) el.scrollTo({ left: (now.current + by) * el.clientWidth, behavior: 'smooth' });
    };
    el.addEventListener('touchstart', start, { passive: false });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end);
    el.addEventListener('touchcancel', end);
    el.addEventListener('dblclick', dbl);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('scroll', scrolled, { passive: true });
    addEventListener('keydown', keys);
    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('keydown', keys);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="viewer">
      <div className="track" ref={track}>
        {ids.map((id, i) => (
          <div className="slide" key={id}>
            <div className="shot">{Math.abs(i - at) < 2 && (pages ? <img src={pages[i]} alt="" draggable={false} /> : <Photo id={id} size={sharp.has(i) ? 'blob' : 'card'} />)}</div>
          </div>
        ))}
      </div>
      <ViewerBar title={titles[at] ?? ''} n={ids.length > 1 ? `${at + 1} / ${ids.length}` : undefined} share={share} close={t.close} say={t.share} />
    </div>
  );
}
const ViewerBar = ({ title, n, share, close, say }: { title: string; n?: string; share?: () => void; close: string; say: string }) => {
  const nav = useNav<Route>();
  return (
    <header className="bar">
      <button className="ic" aria-label={close} onClick={() => nav.back()} data-close>
        <span>{Sign.close}</span>
      </button>
      <h1>
        <span>{title}</span>
        {n && <small>{n}</small>}
      </h1>
      <span className="end">
        {share && (
          <button className="ic" aria-label={say} onClick={share} data-share-paper>
            <span>{Sign.share}</span>
          </button>
        )}
      </span>
    </header>
  );
};

/** An invoice's paper (v1.112): drawn on this phone, looked at as a photo is. */
export function PaperView({ id }: { id: string }) {
  const { bills, fileKey, t } = useMoney();
  const i = bills?.find((x) => x.id === id);
  const [got, setGot] = useState<{ paper: Paper; pages: string[] }>();
  const [bad, setBad] = useState(false);
  const [n, setN] = useState(0);
  const of = paperKey(i);
  useEffect(() => {
    let alive = true;
    setBad(false);
    paperOf(fileKey, id, of)
      .then(async (paper) => ({ paper, pages: await paper.pages() }))
      .then(
        (x) => alive && setGot(x),
        () => alive && setBad(true),
      );
    return () => {
      alive = false;
    };
  }, [fileKey, id, of, n]);
  const title = i?.n ?? '';
  if (got) return <Viewer ids={got.pages} pages={got.pages} at={0} titles={got.pages.map(() => title)} share={() => void sharePaper(got.paper.file)} />;
  return (
    <div className="viewer">
      <div className="making">
        {bad ? (
          <>
            <p>{t.paperFailed}</p>
            <button className="main small" onClick={() => setN((x) => x + 1)}>
              {t.again}
            </button>
          </>
        ) : (
          <span className="spin" role="status" aria-label={t.paperMaking} />
        )}
      </div>
      <ViewerBar title={title} close={t.close} say={t.share} />
    </div>
  );
}
