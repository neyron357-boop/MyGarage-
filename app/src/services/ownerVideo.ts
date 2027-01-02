import { db } from '../db/db';
import { dubaiDate, formatDate } from '../domain/dates';
import { voucherAtOnce, type LedgerSource } from '../domain/ledger';
import { fitWords, nameParts, spokenLines, sum2, type Story, type StoryStep } from '../video/story';
import { aiOn, askAi } from './ai';
import { SyncError } from './sync/error';
import { sendWaFile } from './whatsapp';
import { loadDay } from './dayReport';
import { dayStory, type Told } from './dayVideo';
import { AppError } from './errors';
import { loadTrailData, trailKey, trailMark, words } from './moneyTrail';
import { trailCars, trailStory } from './trailVideo';

/*
 * The owner's video (v1.142, the manager: «ежедневный отчёт и также отчёт по каждому поступлению как видео… шаг за шагом объясняет… каждый раз
 * показывает остаток… голосовая озвучка — с помощью ИИ мастерской»): the program draws it (src/video) off the money book; the AI only says
 * each step shorter (its figures checked) and lends its voice. Made by a tap, on this device; nothing goes anywhere by itself. No voice
 * (no link, the AI's limit) — the same video without one, and it says so.
 */

export interface VideoPlan {
  /** What it tells: the same — the video made of it is still right. */
  mark: string;
  filename: string;
  caption: string;
  /** Nothing to tell. */
  empty?: boolean;
  story(): Promise<Told>;
}

export interface OwnerVideo {
  mark: string;
  file: File;
  caption: string;
  voiced: boolean;
  /** Photos that could not be had now. */
  missing: number;
}

export type VideoStage = 'read' | 'voice' | 'draw';

const owesText = (s: Story) => (s.owes?.length ? `\n${s.owes.map((o) => `${o.label}: ${sum2(o.fils)}`).join('\n')}` : '');

export async function dayPlan(day: string): Promise<VideoPlan> {
  const d = await loadDay(day);
  const owners = [...d.r.moves, ...d.r.credits].flatMap((x) => [x.e.id, ...(x.e.salary ? [x.e.salary.paymentId] : []), ...(x.e.credit ? [x.e.credit.expenseId] : [])]);
  const photos = await db.media.where('ownerId').anyOf(owners).primaryKeys();
  const c = d.r.cash;
  const { story } = await dayStory(day, d, { photos: false });
  return {
    mark: `day ${day} ${JSON.stringify(story)}${photos.sort().join()}`,
    filename: `Daily report ${formatDate(day).replace(/\//g, '-')}.mp4`,
    caption: `🎬 *Daily report · ${formatDate(day)}*\nCash in +${sum2(c.inFils)} · out −${sum2(c.outFils)}${story.notes.length ? `\n${story.notes.join('\n').replace(/ {3}/g, ' · ').replace(/ {2}/g, ' ')}` : ''}\n*Left in cash: ${c.end < 0 ? '−' : ''}${sum2(c.end)}*${owesText(story)}`,
    empty: d.r.credits.every((x) => voucherAtOnce(x.e)) && !d.r.moves.some((x) => x.e.source !== 'closing'),
    story: () => dayStory(day, d),
  };
}

export async function trailPlan(ref: { source: LedgerSource; id: string }, till = dubaiDate()): Promise<VideoPlan | undefined> {
  const d = await loadTrailData(ref, till);
  if (!d) return undefined;
  const { entry, outFils, leftFils, purse } = d.trail;
  const w = words(d);
  const credits = d.trail.credits.map(({ e, leftFils: owed, own }) => [e.id, e.date, e.amountFils, owed, own, e.category, e.vendor, e.owedTo, e.orderId, e.vehicleId, e.expenseNote, e.lines, w.title(e), w.who(e), d.onCredit.wholes.get(trailKey(e)), (d.onCredit.photos.get(trailKey(e)) ?? []).map((m) => m.id + (d.onCredit.edges.get(m.id) ?? ''))]);
  const taken = d.trail.credits.reduce((n, x) => n + x.e.amountFils, 0);
  const owed = d.trail.credits.reduce((n, x) => n + x.leftFils, 0);
  return {
    mark: `trail ${till} ${trailMark(d)}${(await trailCars(d)).ids}${JSON.stringify(credits)}`,
    filename: `Where the money went - ${sum2(entry.amountFils)} - ${formatDate(entry.date).replace(/\//g, '-')}.mp4`,
    caption: `🎬 *Received ${sum2(entry.amountFils)} · ${formatDate(entry.date)}*\nPaid out by ${formatDate(till)}: ${sum2(outFils)}\n*${purse === 'cash' ? 'Left in cash' : 'Left of it'}: ${leftFils < 0 ? '−' : ''}${sum2(leftFils)}*${taken ? `\nTaken on credit: ${sum2(taken)} · not paid: ${sum2(owed)}` : ''}`,
    story: () => trailStory(d),
  };
}

const bytesOf = (b64: string): ArrayBuffer => Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)).buffer;

/** Said in pieces of so many lines at once: the wait is a piece's, not the whole story's. */
const PIECE = 9;
/** The tunnel holds an answer 100 seconds: past it — asked again, the server has it by then. */
const WAIT = 95_000;

/** The server's own «no» (no such question, no key, the day's limit): asked again, it would say the same. Anything else is the line. */
const refused = (e: unknown) => e instanceof SyncError && [400, 401, 403, 404, 413, 429, 503].includes(e.status);
const pause = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

async function sayLines(lines: string[], signal: AbortSignal): Promise<AudioBuffer[]> {
  const { clipsOf } = await import('../video/sound');
  const ask = async (tries: number): Promise<{ data?: string }> => {
    signal.throwIfAborted();
    try {
      return await askAi<{ data?: string }>('story-voice', { lines }, 'video', WAIT);
    } catch (e) {
      // (the line was lost, or an answer long in the making was cut off by it: the server goes on and has it by then)
      if (tries < 2 || refused(e)) throw e;
      await shown();
      await pause(1500);
      return ask(tries - 1);
    }
  };
  const r = await ask(3);
  if (!r?.data) throw new Error('no voice');
  const clips = await clipsOf(bytesOf(r.data), lines);
  if (clips) return clips;
  // Where a line ends could not be heard: the halves, down to a line alone.
  const half = Math.ceil(lines.length / 2);
  return [...(await sayLines(lines.slice(0, half), signal)), ...(await sayLines(lines.slice(half), signal))];
}

async function voiceOf(lines: string[], signal: AbortSignal): Promise<AudioBuffer[] | undefined> {
  if (!aiOn()) return undefined;
  const pieces: string[][] = [];
  const n = Math.ceil(lines.length / PIECE);
  for (let i = 0; i < n; i++) pieces.push(lines.slice(Math.round((i * lines.length) / n), Math.round(((i + 1) * lines.length) / n)));
  try {
    return (await Promise.all(pieces.map((p) => sayLines(p, signal)))).flat();
  } catch (e) {
    signal.throwIfAborted();
    console.warn('video: no voice', e);
    return undefined;
  }
}

/** So many movements in one question to the AI. */
const ASK = 40;

/** The steps' words said shorter by the AI — of those told together too, a name each —, each only when its figures are the book's (`fitWords`). */
async function told(story: Story): Promise<Story> {
  // (what is told on its own first; a story of hundreds of small ones — as many as five questions hold)
  const asked = [...story.steps, ...story.steps.flatMap((s) => s.many?.parts ?? [])].filter((s) => s.facts).slice(0, ASK * 5);
  if (!asked.length || !aiOn()) return story;
  const pieces = Array.from({ length: Math.ceil(asked.length / ASK) }, (_, i) => asked.slice(i * ASK, (i + 1) * ASK));
  const words = new Map<StoryStep, { title?: string; say?: string }>();
  await Promise.all(
    pieces.map(async (piece) => {
      const got = await askAi<{ steps?: { title?: string; say?: string }[] }>('day-video', { steps: piece.map((s) => s.facts) }, 'video', 60_000).catch(() => undefined);
      if (got?.steps?.length === piece.length) piece.forEach((s, i) => words.set(s, got.steps![i]));
    }),
  );
  return { ...story, steps: story.steps.map((s) => nameParts(fitWords(s, words.get(s)), (p) => words.get(p))) };
}

const shown = () => new Promise<void>((ok) => {
  if (document.visibilityState !== 'hidden') return ok();
  const on = () => {
    if (document.visibilityState === 'hidden') return;
    document.removeEventListener('visibilitychange', on);
    ok();
  };
  document.addEventListener('visibilitychange', on);
});

/** The phone does not fall asleep over it. The system drops the lock whenever the app is put away: taken again when it is back. */
function keepAwake(): { again: () => Promise<void>; stop: () => void } {
  let lock: WakeLockSentinel | undefined;
  let over = false;
  let asking: Promise<void> | undefined;
  const take = async () => {
    if (over || document.visibilityState === 'hidden' || (lock && !lock.released)) return;
    const got = await navigator.wakeLock?.request('screen').catch(() => undefined);
    if (over) void got?.release().catch(() => undefined);
    else lock = got ?? lock;
  };
  // (one request at a time: two granted — only one would be given back)
  const again = () => (asking ??= take().finally(() => (asking = undefined)));
  const on = () => void again();
  document.addEventListener('visibilitychange', on);
  on();
  return {
    again,
    stop: () => {
      over = true;
      document.removeEventListener('visibilitychange', on);
      void lock?.release().catch(() => undefined);
    },
  };
}

/** On its way now: a large file goes for minutes, and the sheet may be closed and opened again meanwhile — not a second one. */
const going = new Map<string, Promise<void>>();
export const videoGoing = (v: OwnerVideo): Promise<void> | undefined => going.get(v.mark);
export function sendOwnerVideo(chat: string, v: OwnerVideo): Promise<void> {
  const was = going.get(v.mark);
  if (was) return was;
  const p = sendWaFile(chat, v.file, { name: v.file.name, caption: v.caption })
    .then(() => undefined)
    .finally(() => going.delete(v.mark));
  going.set(v.mark, p);
  return p;
}

/** The last ones made, by what they tell: opened again — there at once, nothing asked or paid twice. */
const made = new Map<string, OwnerVideo>();

export async function makeOwnerVideo(plan: VideoPlan, onProgress: (stage: VideoStage, part: number) => void, signal: AbortSignal): Promise<OwnerVideo> {
  const had = made.get(plan.mark);
  if (had) return had;
  const { canMakeVideo, loadFonts, reelOf, renderVideo, silent } = await import('../video/render');
  if (!(await canMakeVideo())) throw new AppError('ownerVideo.cannot');
  const awake = keepAwake();
  try {
    onProgress('read', 0);
    const { story: raw, missing, late } = await plan.story();
    signal.throwIfAborted();
    onProgress('voice', 0);
    const story = await told(raw);
    signal.throwIfAborted();
    const lines = spokenLines(story);
    await loadFonts();
    const clips = await voiceOf(lines, signal);
    signal.throwIfAborted();
    const reel = await reelOf(story, clips ?? silent(lines));
    const draw = () => renderVideo(reel, (p) => onProgress('draw', p), signal);
    let hid = false;
    const watch = () => (hid ||= document.visibilityState === 'hidden');
    document.addEventListener('visibilitychange', watch);
    let blob: Blob;
    try {
      // An iPhone stops the encoder of an app put away: once more when it is back.
      blob = await draw().catch(async (e) => {
        if (signal.aborted || !hid) throw e;
        await shown();
        await awake.again();
        return draw();
      });
    } finally {
      document.removeEventListener('visibilitychange', watch);
    }
    const video: OwnerVideo = { mark: plan.mark, file: new File([blob], plan.filename, { type: 'video/mp4' }), caption: plan.caption, voiced: !!clips, missing };
    if (video.voiced && !missing && !late) {
      made.set(plan.mark, video);
      while (made.size > 2) made.delete(made.keys().next().value!);
    }
    return video;
  } finally {
    awake.stop();
  }
}
