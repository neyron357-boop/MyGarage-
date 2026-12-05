import { clearTimer, idOf, now, push, r0, s, timer } from './core';
import { CONTROL_SELECTOR, DIALOG_SELECTOR, appClasses, classesOf, controlOf, fieldOf, sheetName, sigOf, zoneOf } from './names';
import type { IssueKind, Value } from './schema';
import { keyOfControl, keyOfWords } from './uiKeys';

/*
 * The look of the screens (v1.42, владелец: «искажения самого дизайна приложения, UI элементов… чтобы автоматически
 * работал в фоне и всё это учитывал»): when a screen or a sheet has settled — opened, scrolled, a tab, a toast, a save, the
 * keyboard — what is on the screen is looked over once, from sizes and styles only, never from words: a label cut short,
 * texts on top of each other, a control under something else, something off the screen or wider than it, text smaller or
 * of a size not on the app's scale, a control too small to hit, a picture that did not load, an empty screen, the field
 * being typed in under the keyboard. Each finding is one `ui.issue` with what the element is (its control name, the
 * dictionary key of its words if they are exactly one, its signature and its classes of the app's own styles) and its box.
 *
 * Cost: never while a finger is down, a list moves or a sheet slides; only the visible part of the screen (what is above
 * or below it is not walked); ~14 ms at most (cut short then — the rest next time); a slow scan makes the next ones wait.
 * Nothing on the page is changed.
 */

const PHONE_SIZES = new Set([10, 11, 12, 13, 15, 16, 17, 20, 22, 28, 34]);
// The PC: its own row (v0.42) and the calm layer's roles on it (DESIGN.md v1.26: a sum in a row 15, a total 17, a header 20).
const DESK_SIZES = new Set([11, 12, 13, 14, 15, 16, 17, 20, 22]);
const WEIGHTS = new Set([400, 500, 600, 700, 800]);
/** Found once for the whole recording (a style is the same on every visit): sizes, weights, small controls. */
const ONCE: ReadonlySet<IssueKind> = new Set<IssueKind>(['tinyText', 'offScale', 'offWeight', 'smallTarget', 'spill']);
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'SVG', 'svg', 'CANVAS', 'VIDEO', 'NOSCRIPT', 'IFRAME', 'OPTION']);
/** Not the app's look: the haptic labels and switch, the keyboard holder, the feedback tool, things hidden on purpose. */
// v1.53.1: the iPhone's switch laid over a segment on purpose (ui/haptics.ts — the tap's click reaches the segment) is not
// «something covering it» (five in the recording of 05/12).
const SKIP_SEL = 'label[for="mg-haptic"], #mg-haptic, input.haptic-switch, [data-fb-ui], .visually-hidden, .sr-only, [hidden], .mantine-VisuallyHidden-root';
const BUDGET_MS = 14;
const MAX_LEAVES = 400;
const MAX_CONTROLS = 200;
const MIN_TARGET = 44;

interface Look {
  timer: number;
  tries: number;
  visit: string;
  visitAt: number;
  seenVisit: Set<string>;
  seenAll: Set<string>;
  blankDone: boolean;
  scans: number;
  ms: number;
  max: number;
  cut: number;
  slowUntil: number;
  scrollScanAt: number;
}

let L: Look | null = null;

type Rect = { l: number; t: number; r: number; b: number };
const rectOf = (b: DOMRect): Rect => ({ l: b.left, t: b.top, r: b.right, b: b.bottom });
const cut = (a: Rect, b: Rect): Rect => ({ l: Math.max(a.l, b.l), t: Math.max(a.t, b.t), r: Math.min(a.r, b.r), b: Math.min(a.b, b.b) });
const area = (a: Rect) => Math.max(0, a.r - a.l) * Math.max(0, a.b - a.t);
const boxOf = (a: Rect): Value => [r0(a.l), r0(a.t), r0(a.r - a.l), r0(a.b - a.t)];

/** What an ancestor does to what is inside it: clips (overflow), scrolls sideways or up and down. */
interface Clip {
  rect: Rect;
  x: 'visible' | 'cut' | 'scroll';
  y: 'visible' | 'cut' | 'scroll';
  lineClamp: boolean;
}

export function startLook(): void {
  L = { timer: 0, tries: 0, visit: '', visitAt: now(), seenVisit: new Set(), seenAll: new Set(), blankDone: false, scans: 0, ms: 0, max: 0, cut: 0, slowUntil: 0, scrollScanAt: -Infinity };
  // The app's classes are read in a quiet moment, never in a tap — before the first look (a screen opened at once).
  timer(() => appClasses(), 300);
}

/** At «Стоп»: how much it looked and what it cost. */
export function stopLook(): { scans: number; lookMs: number; lookMax: number; lookCut: number } {
  const x = L;
  L = null;
  if (!x) return { scans: 0, lookMs: 0, lookMax: 0, lookCut: 0 };
  clearTimer(x.timer);
  return { scans: x.scans, lookMs: r0(x.ms), lookMax: r0(x.max), lookCut: x.cut };
}

export type LookWhy = 'open' | 'tab' | 'scroll' | 'toast' | 'save' | 'viewport';

/** Look over the screen once it settled (ms from now; a later ask moves it on). */
export function lookSoon(why: LookWhy, ms: number): void {
  if (!L || !s) return;
  const t = now();
  if (why === 'scroll' && (t < L.slowUntil || t - L.scrollScanAt < 2000)) return;
  if (why === 'scroll') L.scrollScanAt = t;
  clearTimer(L.timer);
  L.tries = 0;
  L.timer = timer(scan, ms);
}

/** Something is going on now: a finger, a moving list, a sheet sliding (tried again a moment later). */
function busy(): boolean {
  if (!s) return true;
  const t = now();
  if (s.fingers > 0 || t - s.doing.scroll < 300 || t - s.doing.touch < 200 || t - s.doing.panel < 400) return true;
  if (typeof document.getAnimations !== 'function') return false;
  for (const a of document.getAnimations()) {
    if (a.playState !== 'running') continue;
    const it = a.effect?.getTiming?.().iterations;
    if (it === Infinity) continue;
    return true;
  }
  return false;
}

function topSheet(): Element | null {
  const ds = Array.from(document.querySelectorAll(DIALOG_SELECTOR)).filter((d) => !d.parentElement?.closest(DIALOG_SELECTOR));
  return ds[ds.length - 1] ?? null;
}

/**
 * What is seen, in the coordinates of `getBoundingClientRect` — the visible area's place on the page less the page's scroll.
 * Not `offsetTop` (v1.53.1, the owner's recording of 05/12): when an iPhone scrolls the page for a field low on the screen
 * it says offsetTop 369 and the page's scroll 369 too, while the boxes are measured from the visible area's top (the sheet
 * at 0) — the field typed in was «under the keyboard» three times though the finger was on it, and the scan left out
 * everything above 369.
 */
function visibleArea(): Rect {
  const vv = window.visualViewport;
  if (!vv) return { l: 0, t: 0, r: window.innerWidth, b: window.innerHeight };
  const l = vv.pageLeft - window.scrollX;
  const t = vv.pageTop - window.scrollY;
  return { l, t, r: l + vv.width, b: t + vv.height };
}

function scan(): void {
  if (!L || !s) return;
  L.timer = 0;
  if (document.visibilityState !== 'visible') return;
  if (busy()) {
    if (L.tries++ < 8) L.timer = timer(scan, 350);
    return;
  }
  L.tries = 0;
  const t0 = performance.now();
  const sheet = topSheet();
  const screenEl = document.querySelector('.screen[data-role="top"]');
  // A new visit: a new screen, sheet or tab — its findings are told again.
  const visit = `${screenEl ? idOf('p', screenEl) : location.hash.split('?')[0].length}|${sheet ? idOf('p', sheet) : ''}|${location.hash.split('tab=')[1] ?? ''}`;
  if (visit !== L.visit) {
    L.visit = visit;
    L.visitAt = now();
    L.seenVisit = new Set();
    L.blankDone = false;
  }
  try {
    lookAt(sheet, screenEl, t0);
  } finally {
    const ms = performance.now() - t0;
    L.scans++;
    L.ms += ms;
    L.max = Math.max(L.max, ms);
    if (s) s.selfMs += ms;
    // A slow page: scrolling is not looked at for a while.
    if (ms > 24) L.slowUntil = now() + 15_000;
  }
}

function lookAt(sheet: Element | null, screenEl: Element | null, t0: number): void {
  if (!L || !s) return;
  const phone = document.documentElement.classList.contains('phone-shell') || !!screenEl;
  const vis = visibleArea();
  const roots: Element[] = [];
  if (sheet) roots.push(sheet);
  else {
    roots.push(screenEl ?? document.querySelector('.desk-shell, .page-shell') ?? document.getElementById('root') ?? document.body);
    for (const sel of ['.tab-bar-wrap', '.tab-plus', '.mantine-Notifications-root'])
      document.querySelectorAll(sel).forEach((el) => {
        if (!roots.some((r) => r.contains(el))) roots.push(el);
      });
  }
  const sheetWord = sheet ? sheetName(sheet) : null;

  /* ---- walk what is visible ---- */
  const rects = new Map<Element, Rect>();
  const leaves: Element[] = [];
  const controls: Element[] = [];
  const imgs: HTMLImageElement[] = [];
  let partial = false;
  for (const root of roots) {
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
      acceptNode(node) {
        const el = node as Element;
        if (SKIP_TAGS.has(el.tagName) || el.matches(SKIP_SEL)) return NodeFilter.FILTER_REJECT;
        if (!el.getClientRects().length) return getComputedStyle(el).display === 'contents' ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_REJECT;
        // Not shown now (opacity 0 or hidden — the PC's buttons under the mouse, a strip waiting for a swipe): not looked at.
        if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return NodeFilter.FILTER_REJECT;
        const b = el.getBoundingClientRect();
        // Above or below what is visible: neither it nor what is inside it.
        if (b.bottom <= vis.t || b.top >= vis.b) return NodeFilter.FILTER_REJECT;
        rects.set(el, rectOf(b));
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (performance.now() - t0 > BUDGET_MS * 0.6) {
        partial = true;
        break;
      }
      const el = n as Element;
      if (el instanceof HTMLImageElement) imgs.push(el);
      if (controls.length < MAX_CONTROLS && el.matches(CONTROL_SELECTOR) && !el.matches('.mantine-Modal-overlay, .mantine-Drawer-overlay, input')) controls.push(el);
      if (leaves.length < MAX_LEAVES && ownText(el)) leaves.push(el);
    }
    if (partial) break;
  }
  if (partial) L.cut++;

  /* ---- what clips what (computed once per element) ---- */
  const clips = new Map<Element, Clip | null>();
  const clipOwn = (el: Element): Clip | null => {
    if (clips.has(el)) return clips.get(el)!;
    const cs = getComputedStyle(el);
    const kind = (o: string): Clip['x'] => (o === 'auto' || o === 'scroll' ? 'scroll' : o === 'hidden' || o === 'clip' ? 'cut' : 'visible');
    const x = kind(cs.overflowX);
    const y = kind(cs.overflowY);
    const clamp = (cs as CSSStyleDeclaration & { webkitLineClamp?: string }).webkitLineClamp;
    const c = x !== 'visible' || y !== 'visible' ? { rect: rects.get(el) ?? rectOf(el.getBoundingClientRect()), x, y, lineClamp: !!clamp && clamp !== 'none' } : null;
    clips.set(el, c);
    return c;
  };
  /** The visible box of an element: inside its clipping parents and the screen; whether a parent scrolls it sideways. */
  const seen = (el: Element, rect: Rect): { box: Rect; sideways: boolean; cutBy: Element | null; layer: Element | null } => {
    let box = cut(rect, vis);
    let sideways = false;
    let cutBy: Element | null = null;
    let layer: Element | null = null;
    for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
      const c = clipOwn(a);
      if (!c) continue;
      if (c.x === 'scroll') sideways = true;
      if (!layer && c.y === 'scroll') layer = a;
      const nb = cut(box, { l: c.x === 'visible' ? -1e6 : c.rect.l, r: c.x === 'visible' ? 1e6 : c.rect.r, t: c.y === 'visible' ? -1e6 : c.rect.t, b: c.y === 'visible' ? 1e6 : c.rect.b });
      if (c.x === 'cut' && !cutBy && (nb.l > box.l + 1 || nb.r < box.r - 1)) cutBy = a;
      box = nb;
      if (area(box) <= 0) break;
    }
    return { box, sideways, cutBy, layer };
  };

  /** Something that stays put over a scrolling list (sticky tabs, a fixed bar) — the control was scrolled under it. */
  const stays = new Map<Element, boolean>();
  const floating = (hit: Element, el: Element): boolean => {
    for (let a: Element | null = hit, up = 0; a && up < 10 && !a.contains(el); a = a.parentElement, up++) {
      let v = stays.get(a);
      if (v === undefined) {
        const p = getComputedStyle(a).position;
        v = p === 'sticky' || p === 'fixed';
        stays.set(a, v);
      }
      if (v) return true;
    }
    return false;
  };

  const report = (kind: IssueKind, el: Element, rect: Rect, extra: Record<string, Value> = {}, keyExtra = '') => {
    if (!L || !s) return;
    const sig = sigOf(el);
    const k = `${kind}|${sig}|${keyExtra}`;
    if (ONCE.has(kind)) {
      if (L.seenAll.has(k)) return;
      L.seenAll.add(k);
    } else {
      if (L.seenVisit.has(k)) return;
      L.seenVisit.add(k);
    }
    const c = controlOf(el);
    push('ui.issue', {
      kind,
      screen: s.screen,
      sheet: sheetWord,
      zone: zoneOf(el),
      ctl: c?.name ?? null,
      key: c ? keyOfControl(c.el) : keyOfWords(el.textContent),
      sig,
      cls: classesOf(el),
      box: boxOf(rect),
      ...extra,
    });
  };

  const range = document.createRange();
  const textRect = (el: Element): Rect | null => {
    range.selectNodeContents(el);
    const b = range.getBoundingClientRect();
    return b.width || b.height ? rectOf(b) : null;
  };

  /* ---- texts: size, weight, cut, out of the box, off the screen ---- */
  const texts: { el: Element; box: Rect; layer: Element | null; zone: string }[] = [];
  for (const el of leaves) {
    if (performance.now() - t0 > BUDGET_MS) {
      L.cut++;
      break;
    }
    const rect = rects.get(el)!;
    const v = seen(el, rect);
    if (area(v.box) < 4) continue;
    const vis2 = el as Element & { checkVisibility?: (o: object) => boolean };
    if (vis2.checkVisibility && !vis2.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const cs = getComputedStyle(el);
    const size = parseFloat(cs.fontSize);
    const weight = parseInt(cs.fontWeight, 10);
    const zone = zoneOf(el);
    // The plate's own type (Oswald, its own sizes), a sum (Money: fitted to its cell, the fils and «AED» a step quieter
    // by design) and the initials of an avatar (a picture, sized by it) are not held to the scale.
    const own = /oswald/i.test(cs.fontFamily) || !!el.closest('.plate, .plate-text, .money, .person-avatar');
    if (Number.isFinite(size) && !own) {
      if (size < 11 && !(size >= 10 && zone === 'tabbar')) report('tinyText', el, rect, { size: Math.round(size * 10) / 10 }, String(size));
      else if (phone ? size <= 24 : size <= 22) {
        const scale = phone ? PHONE_SIZES : DESK_SIZES;
        if (Math.abs(size - Math.round(size)) > 0.05 || !scale.has(Math.round(size))) report('offScale', el, rect, { size: Math.round(size * 10) / 10 }, String(size));
      }
    }
    if (Number.isFinite(weight) && !WEIGHTS.has(weight) && !own) report('offWeight', el, rect, { weight }, String(weight));
    const tr = textRect(el);
    if (!tr) continue;
    // Cut: the words go on past the box that clips them (the leaf or a parent up to two up) — «…» or simply cut off.
    let clippedBy: { el: Element; lines: boolean; over: number } | null = null;
    for (let x: Element | null = el, up = 0; x && up < 3; x = x.parentElement, up++) {
      const c = clipOwn(x);
      if (!c) continue;
      const box = c.rect;
      if (c.x === 'cut' && (tr.r > box.r + 1 || tr.l < box.l - 1)) {
        clippedBy = { el: x, lines: false, over: r0(Math.max(tr.r - box.r, box.l - tr.l)) };
        break;
      }
      if (c.lineClamp && tr.b > box.b + 1) {
        clippedBy = { el: x, lines: true, over: r0(tr.b - box.b) };
        break;
      }
      if (c.x === 'scroll' || c.y === 'scroll') break;
    }
    if (clippedBy) {
      const ctlEl = controlOf(el)?.el ?? null;
      // `ell` — cut with «…» (text-overflow: ellipsis — meant to be cut there); otherwise simply cut off.
      const ell = getComputedStyle(clippedBy.el).textOverflow === 'ellipsis' || cs.textOverflow === 'ellipsis' || clippedBy.lines;
      report(clippedBy.lines ? 'clippedLines' : 'clipped', ctlEl ?? clippedBy.el, rects.get(clippedBy.el) ?? rect, { n: clippedBy.over, ell });
    } else if (cs.display !== 'inline' && cs.overflowX === 'visible' && (tr.r > rect.r + 2 || tr.l < rect.l - 2) && !v.cutBy) report('spill', el, rect, { n: r0(Math.max(tr.r - rect.r, rect.l - tr.l)) });
    // Off the screen sideways, with nothing to scroll it into view.
    if (!v.sideways && (tr.r > vis.r + 1 || tr.l < vis.l - 1) && !clippedBy) report('offscreen', el, tr, { n: r0(Math.max(tr.r - vis.r, vis.l - tr.l)) });
    // (the PC's strip of buttons under the mouse lies over the row's words on purpose)
    if (!el.closest('.row-hover')) texts.push({ el, box: cut(tr, v.box), layer: v.layer, zone });
  }

  /* ---- texts on top of each other (in the same layer: a bar's words over a scrolled list are not) ---- */
  for (let i = 0; i < texts.length; i++) {
    const a = texts[i];
    const aa = area(a.box);
    if (aa < 20) continue;
    for (let j = i + 1; j < texts.length; j++) {
      const b = texts[j];
      if (a.layer !== b.layer || a.zone !== b.zone) continue;
      const bb = area(b.box);
      if (bb < 20) continue;
      const x = area(cut(a.box, b.box));
      if (x < 24 || x < 0.25 * Math.min(aa, bb)) continue;
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      // v1.53.1: words scrolled under what stays put in the same list (the job's sticky tabs, a sheet's header and its bar of
      // buttons) — hidden under it, not on top of each other (about 135 of the 151 in the recording of 05/12).
      if (floating(a.el, b.el) || floating(b.el, a.el)) continue;
      report('overlap', a.el, cut(a.box, b.box), { bCls: classesOf(b.el), bSig: sigOf(b.el) }, sigOf(b.el));
    }
  }

  /* ---- controls: under something else, off the screen, too small ---- */
  for (const el of controls) {
    if (performance.now() - t0 > BUDGET_MS) {
      L.cut++;
      break;
    }
    const rect = rects.get(el)!;
    const v = seen(el, rect);
    const visibleShare = area(v.box) / Math.max(1, area(rect));
    if (visibleShare <= 0) continue;
    if (!v.sideways && (rect.r > vis.r + 1 || rect.l < vis.l - 1) && rect.r - rect.l < vis.r - vis.l) report('offscreen', el, rect, { n: r0(Math.max(rect.r - vis.r, vis.l - rect.l)) });
    else if (v.cutBy && !v.sideways && visibleShare < 0.9 && (rect.r - rect.l) < (vis.r - vis.l)) report('clipped', el, rect, { n: r0((1 - visibleShare) * 100) }, 'box');
    if (visibleShare >= 0.6) {
      const cx = (v.box.l + v.box.r) / 2;
      const cy = (v.box.t + v.box.b) / 2;
      const hit = document.elementFromPoint(cx, cy);
      if (hit && !el.contains(hit) && !hit.contains(el) && !hit.matches(SKIP_SEL) && !hit.closest(SKIP_SEL)) {
        const z = zoneOf(el);
        const hz = zoneOf(hit);
        const chrome = (x: string) => x === 'nav' || x === 'bottom' || x === 'tabbar';
        const inSheetBar = !!hit.closest('.sheet-footer, .qa-kinds, .mantine-Modal-header') || floating(hit, el);
        // A list scrolled under the bars, «＋» or a sheet's own bar is how it is meant to be; anything else on a control is not.
        // The PC's strip of buttons under the mouse covers the row's own on purpose (v0.41, `.row-hover`).
        const fine = !!hit.closest('.row-hover') || (z === 'screen' && (chrome(hz) || !!hit.closest('.tab-plus') || floating(hit, el))) || (z === 'sheet' && inSheetBar && !el.closest('.sheet-footer, .qa-kinds, .mantine-Modal-header')) || (hz === 'toast' && !chrome(z));
        if (!fine) {
          const hc = controlOf(hit);
          report('covered', el, rect, { byZone: hz, byCtl: hc?.name ?? null, byCls: classesOf(hc?.el ?? hit) }, sigOf(hc?.el ?? hit));
        }
      }
    }
    // The segments of a screen's tabs are 40 pt on purpose (v1.18.9: the iOS control, raised from 32); everything else 44.
    const min = el.closest('.scroll-tabs[data-segmented]') ? 40 : MIN_TARGET;
    if (phone && (rect.r - rect.l < min || rect.b - rect.t < min)) {
      const grown = touchArea(el, rect);
      if (grown.r - grown.l < min - 0.5 || grown.b - grown.t < min - 0.5) report('smallTarget', el, rect, { n: r0(Math.min(grown.r - grown.l, grown.b - grown.t)), w: r0(grown.r - grown.l), h: r0(grown.b - grown.t) });
    }
  }

  /* ---- pictures that did not load ---- */
  for (const img of imgs) {
    if (img.complete && img.naturalWidth === 0 && (img.getAttribute('src') ?? '').length > 0) report('brokenImage', img, rects.get(img)!, {});
  }

  /* ---- the screen wider than the phone ---- */
  const sc = screenEl?.querySelector('.screen-scroll') ?? (screenEl ? null : document.scrollingElement);
  if (sc && !sheet && sc.scrollWidth > sc.clientWidth + 1) report('overflowX', sc, rectOf(sc.getBoundingClientRect()), { n: sc.scrollWidth - sc.clientWidth });

  /* ---- a screen with nothing on it (once a visit, a second after it opened) ---- */
  if (!sheet && screenEl && !L.blankDone && now() - L.visitAt >= 1000 && !partial) {
    L.blankDone = true;
    const inBody = texts.filter((x) => !!x.el.closest('.screen-scroll')).length;
    const pics = imgs.length + screenEl.querySelectorAll('.screen-scroll svg, .screen-scroll canvas').length;
    const waiting = !!screenEl.querySelector('.mantine-Loader-root, .skeleton-page');
    if (!inBody && !pics && !waiting && screenEl.querySelector('.screen-scroll')) report('blank', screenEl, rectOf(screenEl.getBoundingClientRect()), {});
  }
}

/** Whether an element has words of its own (a text node with something in it) — never read further than that. */
function ownText(el: Element): boolean {
  for (let n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 3 && /\S/.test(n.nodeValue ?? '')) return true;
  return false;
}

/** A control's box with the touch area its ::before / ::after add around it (styles.css «Touch targets»). */
function touchArea(el: Element, rect: Rect): Rect {
  let out = rect;
  for (const pseudo of ['::before', '::after']) {
    const cs = getComputedStyle(el, pseudo);
    if (cs.content === 'none' || cs.content === 'normal' || cs.position !== 'absolute') continue;
    const px = (v: string) => (v.endsWith('px') ? parseFloat(v) : 0);
    const grow = { l: rect.l + Math.min(0, px(cs.left)), t: rect.t + Math.min(0, px(cs.top)), r: rect.r - Math.min(0, px(cs.right)), b: rect.b - Math.min(0, px(cs.bottom)) };
    // A pseudo sized by its own width/height (inset only on one side): its box as given.
    const w = px(cs.width);
    const h = px(cs.height);
    const sized = w && h ? { l: rect.l + px(cs.left), t: rect.t + px(cs.top), r: rect.l + px(cs.left) + w, b: rect.t + px(cs.top) + h } : grow;
    out = { l: Math.min(out.l, sized.l), t: Math.min(out.t, sized.t), r: Math.max(out.r, sized.r), b: Math.max(out.b, sized.b) };
  }
  return out;
}

/** The field being typed in, once the keyboard settled: hidden under it (more than half of it not visible). */
export function lookField(): void {
  if (!L || !s || s.cover < 120) return;
  const f = fieldOf(document.activeElement);
  if (!f || f.getAttribute('aria-hidden') === 'true') return;
  const b = f.getBoundingClientRect();
  if (!b.height) return;
  const vis = visibleArea();
  const shown = Math.max(0, Math.min(b.bottom, vis.b) - Math.max(b.top, vis.t));
  if (shown >= b.height * 0.5) return;
  const k = `underKeyboard|${sigOf(f)}`;
  if (L.seenVisit.has(k)) return;
  L.seenVisit.add(k);
  push('ui.issue', { kind: 'underKeyboard', screen: s.screen, sheet: (() => { const d = topSheet(); return d ? sheetName(d) : null; })(), zone: zoneOf(f), ctl: 'field', key: null, sig: sigOf(f), cls: classesOf(f), box: [r0(b.left), r0(b.top), r0(b.width), r0(b.height)], n: r0(b.height - shown) });
}
