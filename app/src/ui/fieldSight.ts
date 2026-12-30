/*
 * The field typed into stands where it is seen (v1.135.1, the owner, 30/12: «в расходах в заметках пишу текст — я не вижу, что пишу,
 * нижний блок перекрывает»). With the keyboard up a sheet has some 400 px, and its buttons stick to its foot over the list
 * (`.sheet-footer`), its title over the top. `scrollIntoView({ block: 'nearest' })` knows neither: the note of «Расход» was brought to
 * the sheet's very bottom — exactly under «Записать расход». Here what is really free is measured — under the title, over the
 * buttons (on a screen: over its bar) — and the list goes only as far as the field needs; a field in sight already does not move.
 */

export interface Span {
  top: number;
  bottom: number;
}

/** A little air between the field and what stands over it. */
const AIR = 8;
const SHEET = '.mantine-Modal-content, .mantine-Drawer-content';

/** How far the list scrolls (down — more than 0) so `field` is within `free`; taller than what is free — its end (it is typed there). */
export function sightBy(field: Span, free: Span): number {
  const under = field.bottom - free.bottom;
  const over = field.top - free.top;
  if (field.bottom - field.top > free.bottom - free.top) return under;
  return under > 0 ? under : over < 0 ? over : 0;
}

/** The line of a long text the caret is in (a word put right in its middle): the text up to it laid out unseen, as wide as the field. */
function caretLine(field: HTMLTextAreaElement): Span {
  const s = getComputedStyle(field);
  const m = document.createElement('div');
  for (const p of ['box-sizing', 'padding', 'border-width', 'border-style', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-indent', 'direction']) m.style.setProperty(p, s.getPropertyValue(p));
  m.style.cssText += `position:fixed;top:0;left:0;width:${field.offsetWidth}px;visibility:hidden;pointer-events:none;white-space:pre-wrap;overflow-wrap:break-word;`;
  m.textContent = field.value.slice(0, field.selectionEnd);
  const mark = document.createElement('span');
  // The rest of its word with it: it wraps as in the field.
  mark.textContent = /^\S*/.exec(field.value.slice(field.selectionEnd))?.[0] || '\u200b';
  m.append(mark);
  document.body.append(m);
  const top = field.getBoundingClientRect().top + (mark.getClientRects()[0]?.top ?? 0) - m.getBoundingClientRect().top - field.scrollTop;
  const height = mark.getClientRects()[0]?.height ?? 24;
  m.remove();
  return { top, bottom: top + height };
}

/** It does not move with the list (a search stuck to the top): nothing to scroll for it. */
function stuck(el: Element, box: Element): boolean {
  for (let e: Element | null = el; e && e !== box; e = e.parentElement) {
    const p = getComputedStyle(e).position;
    if (p === 'sticky' || p === 'fixed') return true;
  }
  return false;
}

/** What stands over the list's end: the sheet's buttons, the screen's bar. */
export function coversOf(field: Element): Element[] {
  const sheet = field.closest(SHEET);
  return [...(sheet?.querySelectorAll('.sheet-footer') ?? field.closest('.screen-scroll')?.parentElement?.querySelectorAll(':scope > .screen-bottom') ?? [])];
}

/** The list that scrolls the field, and what of it is not covered. */
function freeFor(field: HTMLElement): { box: HTMLElement; free: Span } | null {
  const sheet = field.closest<HTMLElement>(SHEET);
  const box = sheet ?? field.closest<HTMLElement>('.screen-scroll');
  if (!box) return null;
  const r = box.getBoundingClientRect();
  let { top, bottom } = r;
  const head = sheet ? sheet.querySelector('.mantine-Modal-header, .mantine-Drawer-header') : box.parentElement?.querySelector(':scope > .screen-nav');
  if (head) top = Math.max(top, head.getBoundingClientRect().bottom);
  // A job's tabs stuck under its bar.
  const tabs = sheet ? null : box.querySelector('.job-tabs[data-stuck]');
  if (tabs && !tabs.contains(field)) top = Math.max(top, tabs.getBoundingClientRect().bottom);
  for (const c of coversOf(field)) {
    const f = c.getBoundingClientRect();
    // Only what comes after the field: a foot at rest stands under it anyway. (A screen's bar is laid over its list wherever it is written.)
    if (f.height && !c.contains(field) && (!sheet || field.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING)) bottom = Math.min(bottom, f.top);
  }
  return { box, free: { top, bottom } };
}

/** The field into sight, with its label when there is room for both. False — it is in no list of ours. */
export function bringFieldInSight(field: HTMLElement): boolean {
  const at = freeFor(field);
  if (!at) return false;
  const { box, free } = at;
  if (stuck(field, box)) return true;
  const own = field.getBoundingClientRect();
  const whole = field.closest('.mantine-InputWrapper-root')?.getBoundingClientRect();
  const room = free.bottom - free.top;
  const mid = own.height > room && field instanceof HTMLTextAreaElement && field.selectionEnd < field.value.length;
  const r: Span = mid ? caretLine(field) : whole && whole.height + 2 * AIR <= room ? whole : own;
  const air = r.bottom - r.top + 2 * AIR <= room ? AIR : 0;
  const by = Math.round(sightBy({ top: r.top - air, bottom: r.bottom + air }, free));
  if (by) box.scrollBy({ top: by, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  return true;
}
