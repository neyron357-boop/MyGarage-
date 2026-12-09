import type { PageMedia } from '../domain/clientPage';
import { h, icon, ICONS } from './dom';

/*
 * The page's photos and videos small (v1.46.1): a photo — its preview, faded in when it is here; a video with its first frame
 * (`poster`) — that picture, the video itself only when it plays (the owner: «кружочки загружаются долго»); a round one — a
 * circle with its length. A tap opens them full size (a round one — in its own player).
 */

export interface MediaCtx {
  byId: Map<string, PageMedia>;
  src(id: string, variant: 'thumb' | 'card' | 'blob'): string;
  /** Full size from `start` (a round one — its player with the round ones of `list`). */
  open(list: string[], start: number): void;
  /** When a photo or video was taken, short (v1.59: under a circle's title). */
  when?: (iso: string) => string;
}

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;

/**
 * A picture that shows itself only when it has come (no half-drawn picture, no broken one). `eager` — on the first screen: asked
 * for at once and first (the others when they come near).
 */
export function picture(src: string, alt = '', { eager = false, cls }: { eager?: boolean; cls?: string } = {}): HTMLImageElement {
  const img = h('img', { src, alt, loading: eager ? 'eager' : 'lazy', fetchpriority: eager ? 'high' : undefined, decoding: 'async', draggable: 'false', class: cls }) as HTMLImageElement;
  const shown = () => img.setAttribute('data-in', '');
  if (img.complete && img.naturalWidth) shown();
  else img.addEventListener('load', shown, { once: true });
  img.addEventListener('error', () => img.setAttribute('data-broken', ''), { once: true });
  return img;
}

/** What shows of a photo or video before it opens: its picture (a video without one — its first frame, read off the file). */
export function face(ctx: MediaCtx, m: PageMedia): HTMLElement {
  if (m.kind === 'photo' || m.poster) return picture(ctx.src(m.id, 'thumb'), m.caption ?? '');
  const v = h('video', { src: `${ctx.src(m.id, 'blob')}#t=0.001`, muted: true, playsinline: true, preload: 'metadata', tabindex: '-1', 'aria-hidden': 'true' }) as HTMLVideoElement;
  v.addEventListener('loadeddata', () => v.setAttribute('data-in', ''), { once: true });
  return v;
}

/** A photo or a video small, as a button: a tap — `list` full size from it. */
export function tile(ctx: MediaCtx, id: string, list: string[] = [id], cls = 'cp-th'): HTMLElement {
  const m = ctx.byId.get(id);
  if (!m) return h('span');
  return h(
    'button',
    { type: 'button', class: cls, 'data-kind': m.kind, 'data-round': m.round ? '' : undefined, 'aria-label': m.caption || (m.round ? 'Video circle' : m.kind === 'video' ? 'Video' : 'Photo'), onclick: () => ctx.open(list, Math.max(0, list.indexOf(id))) },
    face(ctx, m),
    m.kind === 'video' ? h('span', { class: 'cp-th-play' }, icon(ICONS.play, m.round ? 16 : 12, true)) : null,
    m.round && m.secs ? h('span', { class: 'cp-th-len' }, clock(m.secs)) : null,
  );
}

/** The same small, not a button (inside a row that is one). */
export function still(ctx: MediaCtx, id: string): HTMLElement {
  const m = ctx.byId.get(id);
  return h('span', { class: 'cp-th', 'data-kind': m?.kind ?? 'photo', 'data-round': m?.round ? '' : undefined }, m ? face(ctx, m) : null);
}
