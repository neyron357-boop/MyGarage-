/*
 * The zoom of the app's cameras (v1.132, note №155: «не работает Zoom, как у обычной камеры не могу приближать, увеличивать, поставить
 * на 0.5»; the round video's since v1.59.1): what the phone's camera says it can, in the words of a phone's camera — 1× is the
 * main lens. Pure.
 */

export interface ZoomRange {
  /** The camera's own zoom at «1×». */
  one: number;
  /** The least and the most, in «×». */
  min: number;
  max: number;
}

/** The closest by the camera's own zoom: past it — mush. */
export const ZOOM_OWN_MAX = 10;
/** The closest by the picture's middle (a camera with no zoom of its own). */
export const ZOOM_CROP_MAX = 4;

type Zoomed = { zoom?: { min?: number; max?: number } };

/** What the camera's own zoom can (`caps` of its track); none — it has none. */
export function zoomRange(caps: unknown): ZoomRange | undefined {
  const { min, max } = (caps as Zoomed | undefined)?.zoom ?? {};
  if (typeof min !== 'number' || typeof max !== 'number' || !(min > 0) || !(max > 0)) return undefined;
  // An iPhone's cameras joined in one (0.5–…): 1 is the main lens, whatever it stands at now (kept from the last
  // time, it may stand at 3×). Another scale (Android's 100–800) — its least.
  const one = min <= 1 && max >= 1 ? 1 : min;
  if (max / one <= 1.1 && min / one >= 0.95) return undefined;
  return { one, min: min / one, max: Math.min(max / one, ZOOM_OWN_MAX) };
}

/** The buttons: the wide lens (when there is one), 1×, 2×, 3× — those the camera reaches. */
export function zoomStops(r: Pick<ZoomRange, 'min' | 'max'>, wide = false): number[] {
  const least = r.min < 0.95 ? Math.round(r.min * 10) / 10 : wide ? 0.5 : undefined;
  return [...(least !== undefined ? [least] : []), ...[1, 2, 3].filter((x) => x <= r.max + 0.01)];
}

/** The button lit for a zoom: the last one not past it. */
export function stopOf(z: number, stops: readonly number[]): number {
  return [...stops].reverse().find((s) => s <= z + 0.03) ?? stops[0];
}

/** «0,5» · «1» · «2,4» — said with «×» on the lit one. */
export function zoomWords(z: number, lang: string): string {
  const s = String(Math.round(z * 10) / 10);
  return lang.startsWith('ru') ? s.replace('.', ',') : s;
}

/** The middle of a frame taken `zoom` times closer. */
export function zoomCrop(w: number, h: number, zoom: number): { x: number; y: number; w: number; h: number } {
  const cw = Math.round(w / Math.max(1, zoom));
  const ch = Math.round(h / Math.max(1, zoom));
  return { x: Math.round((w - cw) / 2), y: Math.round((h - ch) / 2), w: cw, h: ch };
}

/**
 * What of the finder's video is the photo (a clip in its own box, before it is made `zoom` times bigger about its middle): the box is
 * `w` × `h`, the frame `fw` × `fh` stands whole in it — so what is seen is `zoomCrop` of the frame, no more.
 */
export function frameClip(w: number, h: number, fw: number, fh: number, zoom: number): string {
  if (!(w > 0) || !(h > 0) || !(fw > 0) || !(fh > 0)) return '';
  const fit = Math.min(w / fw, h / fh);
  const side = (box: number, f: number) => Math.round(((box - (f * fit) / Math.max(1, zoom)) / 2) * 100) / 100;
  return `inset(${side(h, fh)}px ${side(w, fw)}px)`;
}
