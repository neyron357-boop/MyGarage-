import { db } from '../db/db';
import { waAutoOf } from '../domain/waAuto';
import { getSettings } from './settings';
import { nowIso } from '../domain/dates';
import type { JobNote } from '../domain/types';
import { aiHeard, aiOn, notifyAi } from './ai';
import { aiTrust } from './aiTrust';
import { claimWork, LEASE_MS, releaseClaim } from './claim';
import { removeNote, restoreNote, setHeardText } from './notes';

/*
 * v1.78 — the talk recorded while a job's lines were added, written down (the owner's note #55: «на таких записей добавить
 * автотранскрибцию с помощью ИИ, также если в записе нет ни одного слова или не понятно, запись можно сразу удалить»; v1.62 recorded
 * it «не обрабатывать, не транскрибировать» — the owner's new word now).
 *
 * The recording is a voice note of the job (`JobNote.heard`, ui/linesRecording.ts). Its file goes to the garage's server as every
 * note's does; once it is there the server's AI hears it (server/src/ai.mjs `heard`: the strong ears first — a noisy garage, Tajik
 * mixed with Russian) and the note keeps what was said (`heardText`: word for word, its point for the job, all of it in the
 * manager's language). No speech in it, or none to make out — the note is taken off at once, as the owner said, with «Отменить» on
 * the AI's card (its file stays on the server: «Отменить» brings it back whole).
 *
 * Who does it: the device that recorded it, soon after (`hearSoon` — the file may still be on its way); and any open device now and
 * then for what is left (`sweepHeard` — the app closed before the file went), one device a note at a time (the server's claim). A note
 * older than `BACK_MS` is let go. Nothing is written down without the server and its AI; nothing leaves the garage: the words are
 * the garage's (never on the customer's page).
 *
 * v1.86 (the AI audit Н5): three tries a recording, whichever device makes them (until v1.86 a fresh claim every ten minutes — a
 * recording too long for the answer was asked again every quarter of an hour for two weeks, every time by two models): a try whose
 * AI did not answer lets the claim go counted, one whose file is not on the server yet — not counted; a device closed in the middle —
 * another takes it after `LEASE_MS`.
 */

/** A recording older than this is not written down any more (its file never came). */
export const BACK_MS = 14 * 86_400_000;
/** Tries of a recording, every device's together (v1.86). */
const HEAR_TRIES = 3;
/** This device's own count — a server before v1.86 counts nothing. */
const tried = new Map<string, number>();

/** The garage's language for what the AI writes (v1.140), not this device's. */
const lang = async () => waAutoOf((await getSettings()).waAuto).todo.lang;

/** A note still to be written down: the talk recorded while lines were added, nothing said of it yet, not too old. */
export const toHear = (n: Pick<JobNote, 'heard' | 'mediaId' | 'heardText' | 'kind' | 'createdAt'>, now = Date.now()): boolean =>
  !!n.heard && n.kind === 'voice' && !!n.mediaId && !n.heardText && now - Date.parse(n.createdAt) < BACK_MS;

/**
 * One recording written down: 'kept' — its words on the note (or «too long»); 'removed' — no words in it, the note taken off;
 * 'later' — its file not on the server yet, or the AI did not answer; 'skip' — nothing to do here (done, taken by another device).
 */
export async function hearNote(id: string): Promise<'kept' | 'removed' | 'later' | 'skip'> {
  const n = await db.notes.get(id);
  if (!n || !toHear(n)) return 'skip';
  if (!aiOn()) return 'later';
  if ((tried.get(id) ?? 0) >= HEAR_TRIES) return 'skip';
  const claim = `heard:${id}`;
  const took = await claimWork(claim, { max: HEAR_TRIES, lease: LEASE_MS });
  if (took === 'spent') tried.set(id, HEAR_TRIES);
  if (took === 'off') return 'later';
  if (took !== 'mine') return 'skip';
  const r = await aiHeard(n.mediaId!, await lang());
  // its file not on the server yet — no try; the AI silent — a try, the recording free for any device's next pass
  if (r === 'later') await releaseClaim(claim, false);
  if (!r) {
    tried.set(id, (tried.get(id) ?? 0) + 1);
    await releaseClaim(claim, true);
  }
  if (!r || r === 'later') return 'later';
  // (written down meanwhile by another device, or taken off: not twice)
  const now = await db.notes.get(id);
  if (!now || now.heardText) return 'skip';
  if (r === 'long') {
    await setHeardText(id, { long: true, at: nowIso() });
    return 'kept';
  }
  if (r.speech !== 'words') {
    const removed = await removeNote(id);
    if (!removed) return 'skip';
    const order = n.orderId ? await db.orders.get(n.orderId) : undefined;
    // the AI's card: what it did and «Отменить» (counted — taken, undone: services/aiTrust.ts)
    notifyAi({ kind: 'heard', orderId: n.orderId, ...(order ? { number: order.number } : {}), why: r.speech, undo: () => restoreNote(removed) });
    return 'removed';
  }
  const said: NonNullable<JobNote['heardText']> = { at: nowIso() };
  if (r.text) said.text = r.text;
  if (r.brief) said.brief = r.brief;
  if (r.translated && r.translated !== r.text) said.translated = r.translated;
  if (r.from) said.from = r.from;
  await setHeardText(id, said);
  aiTrust('heard', 'taken');
  return 'kept';
}

/** The tries after a recording is kept: its file goes to the server in seconds (minutes on a slow network). */
const SOON_MS = [20_000, 90_000, 5 * 60_000, 15 * 60_000];
const soon = new Map<string, ReturnType<typeof setTimeout>>();

/** Just recorded on this device: written down as soon as its file is on the server. */
export function hearSoon(id: string, step = 0): void {
  if (typeof window === 'undefined' || step >= SOON_MS.length) return;
  clearTimeout(soon.get(id));
  soon.set(
    id,
    setTimeout(() => {
      soon.delete(id);
      void hearNote(id)
        .then((r) => r === 'later' && hearSoon(id, step + 1))
        .catch(() => hearSoon(id, step + 1));
    }, SOON_MS[step]),
  );
}

let sweeping: Promise<number> | undefined;
/** What is left (recorded while the app was closed soon after, on another device): written down, one after another. */
export function sweepHeard(): Promise<number> {
  if (sweeping) return sweeping;
  sweeping = (async () => {
    if (!aiOn()) return 0;
    const now = Date.now();
    const due = (await db.notes.filter((n) => toHear(n, now)).toArray()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    let n = 0;
    for (const x of due) {
      if (soon.has(x.id)) continue;
      const r = await hearNote(x.id).catch(() => 'later' as const);
      if (r === 'kept' || r === 'removed') n++;
    }
    return n;
  })().finally(() => (sweeping = undefined));
  return sweeping;
}

let started = false;
/** Once, at the app's start: what is left — a minute after it, then every quarter of an hour while the app is in sight. */
export function startHeardNotes(): void {
  if (started || typeof window === 'undefined') return;
  started = true;
  setTimeout(() => void sweepHeard().catch(() => 0), 60_000);
  setInterval(() => document.visibilityState === 'visible' && void sweepHeard().catch(() => 0), 15 * 60_000);
}
