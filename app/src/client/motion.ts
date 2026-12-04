/*
 * The page alive, quietly (v1.46.2): each part comes up into place as it comes into sight; numbers count up to themselves;
 * «updated 3 min ago» keeps itself true. Nothing moves for a person who asked the phone for less motion.
 */

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Parts that come up into place when they come into sight (once each). */
export function reveal(root: ParentNode) {
  const els = [...root.querySelectorAll<HTMLElement>('[data-reveal]:not([data-in]):not([data-seen-by])')];
  els.forEach((e) => e.setAttribute('data-seen-by', ''));
  if (still() || typeof IntersectionObserver === 'undefined') {
    els.forEach((e) => e.setAttribute('data-in', ''));
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        (e.target as HTMLElement).setAttribute('data-in', '');
        io.unobserve(e.target);
      }
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.05 },
  );
  els.forEach((e) => io.observe(e));
}

/** A number that counts up to itself when it comes into sight (`data-count`). */
export function counters(root: ParentNode, fmt: (n: number) => string = String) {
  const els = [...root.querySelectorAll<HTMLElement>('[data-count]:not([data-counted])')];
  els.forEach((e) => e.setAttribute('data-counted', ''));
  const run = (el: HTMLElement) => {
    const to = Number(el.dataset.count);
    if (!Number.isFinite(to) || still() || to <= 0) return void (el.textContent = fmt(to));
    const t0 = performance.now();
    const ms = Math.min(1100, 500 + to * 40);
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms);
      const eased = 1 - Math.pow(1 - k, 3);
      el.textContent = fmt(Math.round(to * eased));
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  if (typeof IntersectionObserver === 'undefined') return els.forEach(run);
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      run(e.target as HTMLElement);
      io.unobserve(e.target);
    }
  });
  els.forEach((e) => {
    e.textContent = fmt(0);
    io.observe(e);
  });
}

/** «just now», «3 min ago», «2 h ago» — kept true every half a minute (`data-ago` holds the moment). */
export function agoTicker(root: ParentNode, words: (mins: number) => string) {
  const draw = () => {
    for (const el of root.querySelectorAll<HTMLElement>('[data-ago]')) {
      const mins = Math.max(0, Math.round((Date.now() - new Date(el.dataset.ago!).getTime()) / 60_000));
      el.textContent = words(mins);
    }
  };
  draw();
  return window.setInterval(draw, 30_000);
}
