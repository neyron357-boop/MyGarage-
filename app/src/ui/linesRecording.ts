import { useEffect, useRef, useState } from 'react';
import { hearSoon } from '../services/heardNotes';
import { addNote } from '../services/notes';
import { canRecord, letMicIn } from './recorder';

/*
 * The talk while lines are added (v1.62, the owner: «как только нажимаю плюс и открывается окно для добавления, сразу в фоне
 * должна включиться запись голоса… для оспаривания, когда механик говорит, что я этого говорил во время диагностики, а ты не
 * заказал эту деталь… просто записывать, не обрабатывать, не транскрибировать… хранился в заметке этого заказа, только для
 * гаража»). While «Добавить позицию» is open the microphone records; the sheet closed — the recording is a voice note of the
 * job («Запись при добавлении позиций», `JobNote.heard`). It is not on the customer's page (no voice note is), adding lines does
 * not wait for it. v1.78 (the owner's note #55): the garage's AI writes it down once it is on the server (services/heardNotes.ts);
 * one with no words to make out is taken off. A recording shorter than `MIN_SECONDS` is dropped; the app going to the
 * background, a call taking the microphone, `MAX_SECONDS` — what was recorded is kept (and, the sheet still open, a new one
 * begins). A «no» to the microphone (or none on this device) is not asked again until the app starts anew. Off on this device —
 * «Ещё → Оформление → Запись при добавлении позиций».
 */

const KEY = 'mygarage.linesRec';
/** Shorter — a sheet opened by mistake. */
export const MIN_SECONDS = 3;
/** Half an hour a note: a longer talk goes on in the next one. */
export const MAX_SECONDS = 30 * 60;
/** Speech only, kept for a dispute: ~360 KB a minute. */
const BITS = 48_000;
const VOICE: MediaTrackConstraints = { channelCount: { ideal: 1 }, echoCancellation: false, noiseSuppression: true, autoGainControl: true };

let on = read();
const subs = new Set<() => void>();
function read(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}
export const linesRecOn = (): boolean => on;
export function setLinesRecOn(v: boolean): void {
  on = v;
  try {
    localStorage.setItem(KEY, v ? '1' : '0');
  } catch {
    // ignore
  }
  subs.forEach((f) => f());
}
export function subscribeLinesRec(f: () => void): () => void {
  subs.add(f);
  return () => subs.delete(f);
}

/** The microphone refused (or missing) once — not asked again while the app runs. */
let refused = false;

function pickMime(): string | undefined {
  const MR = typeof MediaRecorder !== 'undefined' ? MediaRecorder : undefined;
  if (!MR?.isTypeSupported) return undefined;
  return ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'].find((m) => MR.isTypeSupported(m));
}

interface Take {
  orderId: string;
  stream: MediaStream;
  rec?: MediaRecorder;
  chunks: Blob[];
  started: number;
  cap?: number;
  ended: boolean;
}

/** The recording's end: kept as the job's note when it is long enough (in the background — nothing waits for it). */
function finish(take: Take): void {
  if (take.ended) return;
  take.ended = true;
  window.clearTimeout(take.cap);
  const r = take.rec;
  const keep = () => {
    take.stream.getTracks().forEach((t) => t.stop());
    const seconds = (Date.now() - take.started) / 1000;
    const blob = new Blob(take.chunks, { type: r?.mimeType || pickMime() || 'audio/webm' });
    if (seconds < MIN_SECONDS || !blob.size) return;
    // v1.78: written down by the garage's AI as soon as its file is on the server (none to make out — taken off)
    addNote(take.orderId, { voice: blob, seconds, heard: true })
      .then((n) => hearSoon(n.id))
      .catch((e) => console.error('lines recording', e));
  };
  if (r && r.state !== 'inactive') {
    r.onstop = keep;
    try {
      r.stop();
    } catch {
      keep();
    }
  } else keep();
}

/**
 * Records while `open` (and the switch of this device is on): the time it began (for the sheet's red dot) and `stream()` — the
 * microphone it holds, for the sheet's dictation to record from too (one microphone: an iPhone may silence the first when a second
 * is asked for).
 */
export function useLinesRecording(orderId: string, open: boolean): { since?: number; stream: () => MediaStream | undefined } {
  const [since, setSince] = useState<number>();
  const take = useRef<Take | null>(null);
  useEffect(() => {
    if (!open || !on || refused || !canRecord() || !orderId) return;
    let gone = false;
    const begin = async () => {
      letMicIn();
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: VOICE }).catch((e: unknown) => ((e as Error)?.name === 'OverconstrainedError' || (e as Error)?.name === 'TypeError' ? navigator.mediaDevices.getUserMedia({ audio: true }) : Promise.reject(e)));
      } catch {
        refused = true;
        return;
      }
      if (gone) return stream.getTracks().forEach((t) => t.stop());
      const t: Take = { orderId, stream, chunks: [], started: Date.now(), ended: false };
      const mime = pickMime();
      try {
        try {
          t.rec = new MediaRecorder(stream, { ...(mime ? { mimeType: mime } : {}), audioBitsPerSecond: BITS });
        } catch {
          t.rec = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
        }
        t.rec.ondataavailable = (e) => e.data.size && t.chunks.push(e.data);
        // A recording that broke off (an error, the microphone taken) keeps what it has.
        t.rec.onerror = () => restart();
        t.rec.start(1000);
      } catch {
        stream.getTracks().forEach((x) => x.stop());
        return;
      }
      stream.getAudioTracks().forEach((x) => (x.onended = () => restart()));
      t.cap = window.setTimeout(() => restart(), MAX_SECONDS * 1000);
      take.current = t;
      setSince(t.started);
    };
    /** What there is — kept; the sheet still open and the app in sight — a new one. */
    const restart = () => {
      const t = take.current;
      if (!t) return;
      take.current = null;
      setSince(undefined);
      finish(t);
      if (!gone && document.visibilityState === 'visible') void begin();
    };
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        const t = take.current;
        take.current = null;
        setSince(undefined);
        if (t) finish(t);
      } else if (!take.current) void begin();
    };
    document.addEventListener('visibilitychange', onHide);
    void begin();
    return () => {
      gone = true;
      document.removeEventListener('visibilitychange', onHide);
      const t = take.current;
      take.current = null;
      setSince(undefined);
      if (t) finish(t);
    };
  }, [open, orderId]);
  return { since, stream: () => (take.current && !take.current.ended ? take.current.stream : undefined) };
}
