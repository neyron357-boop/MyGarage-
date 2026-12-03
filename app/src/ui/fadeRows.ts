/**
 * A sideways row of chips or tabs (`.fade-row`, a phone's `.scroll-tabs`) fades at its right edge always; scrolled away
 * from its start — at its left edge too (К8, the design audit of 02/12: a row scrolled to its chosen chip showed a broken
 * chip, «(» or «0», at the left edge). One listener on the document for all of them: `data-scrolled` while not at the start.
 */
const ROWS = '.fade-row, .scroll-tabs:not([data-segmented])';

function mark(el: Element) {
  const scrolled = (el as HTMLElement).scrollLeft > 4;
  if (scrolled !== el.hasAttribute('data-scrolled')) el.toggleAttribute('data-scrolled', scrolled);
}

export function installFadeRows() {
  document.addEventListener(
    'scroll',
    (e) => {
      const el = e.target;
      if (el instanceof Element && el.matches(ROWS)) mark(el);
    },
    { capture: true, passive: true },
  );
}
