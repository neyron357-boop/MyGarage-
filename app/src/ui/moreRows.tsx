import { startTransition, useEffect, useRef, useState, type ReactNode } from 'react';

/*
 * A long list drawn as it is scrolled (v0.60.1, the user: «когда добавил свыше 1000 контактов, список поставщиков начинает
 * глючить» — measured: 1200 rows drawn at once held a phone's screen for 10 s): the first thirty rows with the screen, the next
 * ones when the end comes near (an observer, 800 px ahead — the finger never reaches the end). What is shown starts over
 * when what is asked changes (a search, a filter, a sort). The next rows are made between the frames (v1.108: `startTransition` —
 * thirty rows in one task held the scroll of a phone for a quarter of a second), the finger always first.
 */

export const PAGE = 30;

/**
 * `start` (v0.84): drawn at first — as many as were in sight when the list was left (it comes back where it was). `step` (v1.108): how
 * many come at a time after that — fewer than the first page where a row is heavy and drawn once (`memo`): each step is a shorter frame.
 */
export function useMoreRows(total: number, reset: string, page = PAGE, start = 0, step = page): { limit: number; more: (as?: 'div' | 'tr', cols?: number) => ReactNode } {
  const [limit, setLimit] = useState(() => Math.max(page, start));
  const asked = useRef(reset);
  useEffect(() => {
    if (asked.current === reset) return;
    asked.current = reset;
    setLimit(page);
  }, [reset, page]);
  const more = (as: 'div' | 'tr' = 'div', cols = 1) =>
    // (keyed by what is asked too: asked anew while the next rows were still being made, the list is back at its first page — the same
    // number as before — and the end that had asked already would never ask again)
    limit < total ? <MoreRows key={`${reset}|${limit}`} as={as} cols={cols} onMore={() => startTransition(() => setLimit((l) => Math.min(total, l + step)))} /> : null;
  return { limit, more };
}

/** The end of what is drawn: in sight (or near it) — the next rows. A new one each time, so a sentinel still in sight asks again. */
function MoreRows({ onMore, as, cols }: { onMore: () => void; as: 'div' | 'tr'; cols: number }) {
  const ref = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      onMore();
      return;
    }
    // v1.13: watched against the screen's own scroll on a phone (`.screen-scroll`) — against the window the 800 px ahead do
    // not count inside a scrolling screen (a margin is the root's only), and the next rows came when the end was in sight.
    // v1.108: a sheet scrolls by itself too — its own list's next rows are made before its end is seen.
    // (once: the rows it asked for may be a few frames on their way)
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && (io.disconnect(), onMore()), { root: el.closest('.mantine-Modal-content, .screen-scroll'), rootMargin: '800px 0px' });
    io.observe(el);
    return () => io.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return as === 'tr' ? (
    <tr ref={(e) => void (ref.current = e)} className="more-rows" aria-hidden>
      <td colSpan={cols} />
    </tr>
  ) : (
    <div ref={(e) => void (ref.current = e)} className="more-rows" aria-hidden />
  );
}
