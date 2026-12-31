/*
 * The developer's visual feedback tool (v0.39, temporary): notes on the interface — an element tapped, a few words,
 * a screenshot with marks — kept on the device and exported in one ZIP for an AI agent. Everything of it lives in
 * `src/devtools/feedback/` and its own database; the app knows of it only by two lines (`App.tsx`, `ui/Appearance.tsx`).
 */

/**
 * What a place feels like when the owner cannot say what is wrong with it (v1.144) — a tap instead of a sentence, none needed:
 * cramped, too much at once, dull, far for the thumb, slow, unclear, too loud, lost among the rest.
 */
export const FEELS = ['tight', 'much', 'dull', 'far', 'slow', 'unclear', 'loud', 'lost'] as const;
export type FbFeel = (typeof FEELS)[number];

/** A rectangle on the screen, CSS px. */
export interface FbRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * A mark on a screenshot, numbered: a box, an arrow, a pin. Coordinates are fractions of the image (0–1): a box —
 * its corners; an arrow — from its tail (x1, y1) to its head (x2, y2); a pin — the point (x1, y1).
 */
export interface FbMark {
  n: number;
  kind: 'rect' | 'arrow' | 'pin';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** The owner's words for this mark. */
  comment?: string;
  /** The frame the tool drew around the picked element (redrawn when the pick is widened or narrowed). */
  auto?: boolean;
}

/** Where the note was made. */
export interface FbPage {
  /** The screen in words ("Заказ · Заметки"). */
  name: string;
  /** Its large title and the line over it, as shown. */
  title?: string;
  /** The title of the sheet that was open over it. */
  sheet?: string;
  /** The app's route (the address after #). */
  route: string;
  url: string;
}

/** The element picked. */
export interface FbElement {
  /** In words: «Кнопка «Сохранить»». */
  description: string;
  tag: string;
  /** Its text as shown (cut to 200). */
  text?: string;
  id?: string;
  role?: string;
  ariaLabel?: string;
  classes: string[];
  /** A CSS selector that found it alone on the page when it was picked. */
  selector: string;
  /** Its ancestors down from the screen: `section.screen > … > button.chip`. */
  path: string;
  /** React components around it, nearest first (the dev server only: a built app has no names). */
  components?: string[];
  /** Where it was on the screen, CSS px. */
  rect: FbRect;
}

/** An area drawn round: its box on the screen, and what stands in it, top to bottom. */
export interface FbArea {
  rect: FbRect;
  inside: { description: string; selector: string }[];
}

/** The controls of a place, by the sign their taps are counted under. */
export interface FbUses {
  page: string;
  items: { sig: string; description: string }[];
}
interface Count {
  n: number;
  /** On how many days. */
  days: number;
  last?: string;
}
/** How often they were tapped, on this device. */
export interface FbUsed {
  /** The first day counted; none — nothing is counted yet. */
  since?: string;
  screen: Count;
  items: ({ sig: string; description: string } & Count)[];
  most: { sig: string; n: number }[];
}

export interface FbViewport {
  width: number;
  height: number;
  dpr: number;
  standalone: boolean;
  scheme: 'light' | 'dark';
  lang: string;
  userAgent: string;
}

export interface FbNote {
  id: string;
  /** Its number: unique, never given again; its screenshot in the export is `screenshots/<n>.png`. */
  n: number;
  /** An element picked, an area drawn round with the finger (v1.144), or the whole screen marked. */
  kind: 'element' | 'area' | 'screen';
  /** The owner's words, as typed. */
  comment: string;
  /** v1.144 — nothing to fix: ten other ways this place could stand, look and behave, shown before a line of code is changed. */
  ask?: 'variants';
  /** Its controls, for their taps to be counted when it goes out (`ask` only; usage.ts). */
  uses?: FbUses;
  /** What it feels like, when a chip was tapped (`ask` only). */
  feel?: FbFeel[];
  status: 'new' | 'fixed';
  createdAt: string;
  updatedAt: string;
  /** When it last went out in an export (it stays). */
  exportedAt?: string;
  page: FbPage;
  /** An area's `element` is what holds all of it. */
  element?: FbElement;
  area?: FbArea;
  viewport: FbViewport;
  /** Its screenshot (`FbShot`). */
  shotId?: string;
  marks: FbMark[];
  appVersion: string;
}

/** A screenshot: taken by the tool, or picked from the phone's photos. Kept as JPEG; the marks are drawn on export. */
export interface FbShot {
  id: string;
  blob: Blob;
  width: number;
  height: number;
  source: 'auto' | 'gallery';
  /** Image px per CSS px (the screen it shows), when known. */
  scale?: number;
  /** A small picture with its marks, for the list. */
  thumb?: Blob;
}

/** A screenshot in hand (not yet kept). */
export interface Shot {
  blob: Blob;
  width: number;
  height: number;
  source: 'auto' | 'gallery';
  scale?: number;
}
