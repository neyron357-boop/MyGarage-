import type { InvoicePaper } from '../feed';
import type { FeedInvoice } from '../types';
import { live } from './live';
import { motion } from './motion';
import { invoiceFile, invoicePaper } from './net';
import { newestApp } from './renew';

/*
 * The invoices' papers on this phone (v1.112): an invoice opened — its PDF is made ready while he looks, so «Share» opens the phone's sheet
 * in the very tap (a sheet asked for later than that an iPhone refuses). Kept while the app is open, the last few; the garage is asked at
 * each opening whether the paper still says the same — an app on the Home Screen lives for days, and an invoice can be put right.
 */

export interface Paper {
  file: File;
  pages: () => Promise<string[]>;
  /** Its pictures, let go of. */
  drop: () => void;
}
interface Entry {
  of: string;
  at: number;
  /** What the garage said of it: the same said again — the same paper. */
  said: { text?: string };
  made: Promise<Paper>;
  paper?: Paper;
}
const KEEP = 6;
/** Looked at and shared one after another: not asked each time. */
const FRESH = 60_000;
const ready = new Map<string, Entry>();

/** Everything of an invoice that is on the screen: changed — its paper is asked for anew. */
export const paperKey = (i: FeedInvoice | undefined): string => (i ? JSON.stringify(i) : '');

/** Fingers on the glass, and when one was last heard of. (A list still rolling is not waited for: an iPhone rolls it by itself.) */
let down = 0;
let touched = 0;
for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'] as const)
  addEventListener(
    type,
    (e: Event) => {
      touched = performance.now();
      down = (e as TouchEvent).touches.length;
    },
    { capture: true, passive: true },
  );
const REST = 400;
const LONGEST = 2500;
/** The papers he has asked for by now: they are not put off for his fingers. */
const wanted = new Set<string>();
export const wantPaper = (id: string) => void wanted.add(id);
/**
 * No screen on its way, no finger on the glass (v1.114): what draws a paper is 5 MB of code and then the drawing itself — on the page's own
 * thread. Begun with the invoice's screen, it stood that screen still half-way. `until` — one end for the whole paper: he reads the invoice
 * with his finger, and «Share» needs it ready.
 */
async function quiet(id: string, until: number) {
  for (;;) {
    await motion.still();
    const now = performance.now();
    const left = Math.min((down ? now : touched) + REST, until) - now;
    if (left <= 0 || wanted.has(id)) return;
    await new Promise((ok) => setTimeout(ok, Math.min(left, 100)));
  }
}

/** The part that draws it; not there any more — the app was published anew: the page is opened again, on this very invoice. */
async function load(id: string) {
  try {
    return await import('./paper');
  } catch (e) {
    await newestApp({ p: 'invoice', id });
    throw e;
  }
}

async function make(key: string, id: string, said: InvoicePaper): Promise<Paper> {
  // (the very file the customer was given, where the garage has it)
  const kept = said.kept ? await invoiceFile(key, id).catch(() => undefined) : undefined;
  const until = performance.now() + LONGEST;
  await quiet(id, until);
  const draw = await load(id);
  if (!kept) await quiet(id, until);
  wanted.delete(id);
  const file = kept ? new File([kept], said.name, { type: 'application/pdf' }) : await draw.drawPdf(said);
  let pages: Promise<string[]> | undefined;
  return {
    file,
    pages: () => (pages ??= motion.still().then(() => draw.drawPages(file)).catch((e) => ((pages = undefined), Promise.reject(e)))),
    drop: () => void pages?.then((l) => l.forEach((u) => URL.revokeObjectURL(u)), () => undefined),
  };
}

/** `of` — `paperKey` of the invoice as it is now. */
export function paperOf(key: string, id: string, of: string): Promise<Paper> {
  const had = ready.get(id);
  const same = had?.of === of ? had : undefined;
  if (same && (Date.now() - same.at < FRESH || (same.paper && !live().online))) return same.made;
  const text: Entry['said'] = {};
  const made = (async () => {
    let said: InvoicePaper;
    try {
      said = await invoicePaper(key, id);
    } catch (e) {
      // (out of reach: the one he saw, while nothing says it is another)
      if (same?.paper) return same.paper;
      throw e;
    }
    text.text = JSON.stringify(said);
    return had?.paper && had.said.text === text.text ? had.paper : make(key, id, said);
  })();
  const entry: Entry = { of, at: Date.now(), said: text, made };
  ready.delete(id);
  ready.set(id, entry);
  entry.made.then(
    (p) => (entry.paper = p),
    () => ready.get(id) === entry && ready.delete(id),
  );
  if (ready.size > KEEP) {
    const [first, old] = [...ready][0];
    ready.delete(first);
    old.paper?.drop();
  }
  return entry.made;
}
/** Made already: what a tap can share at once. */
export const paperNow = (id: string, of: string) => {
  const e = ready.get(id);
  return e?.of === of ? e.paper : undefined;
};

/** To the phone's own sheet (WhatsApp, Files, Print); a computer — into its downloads. False — not let: a tap is asked for again. */
export async function sharePaper(file: File): Promise<boolean> {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (e) {
      return (e as Error).name === 'AbortError';
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  return true;
}
