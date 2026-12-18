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
 * begins). A «no» to the microphone (or none on this device) is not asked again until the app starts anew.
 *
 * v1.93 (the owner: «убрать автоматический запуск микрофона при добавлении позиций, оставить отдельную кнопку ручной записи,
 * максимально ускорить добавление позиций»): nothing is asked of the microphone as the sheet opens — the record button by its title
 * starts it (in that tap: an iPhone asks for the microphone only so), a tap again or the sheet closed ends it. The switch in
 * «Оформление» is gone with it.
 */

/** Shorter — a sheet opened by mistake. */
export const MIN_SECONDS = 3;
/** Half an hour a note: a longer talk goes on in the next one. */
export const MAX_SECONDS = 30 * 60;
/** Speech only, kept for a dispute: ~360 KB a minute. */
const BITS = 48_000;
const VOICE: MediaTrackConstraints = { channelCount: { ideal: 1 }, echoCancellation: false, noiseSuppression: true, autoGainControl: true };

/** The microphone refused (or missing) at the last tap. */
let refused = false;
export const linesMicRefused = (): boolean => refused;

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

/**
 * The recording's end: kept as the job's note when it is long enough (in the background — nothing waits for it). Says when it is
 * kept (the line-items rework, 18/12: the button shows «Сохранено»): true — a note now, false — too short, or not kept.
 */
function finish(take: Take): Promise<boolean> {
  if (take.ended) return Promise.resolve(false);
  let done: (kept: boolean) => void = () => {};
  const said = new Promise<boolean>((resolve) => (done = resolve));
  take.ended = true;
  window.clearTimeout(take.cap);
  const r = take.rec;
  const keep = () => {
    take.stream.getTracks().forEach((t) => t.stop());
    const seconds = (Date.now() - take.started) / 1000;
    const blob = new Blob(take.chunks, { type: r?.mimeType || pickMime() || 'audio/webm' });
    if (seconds < MIN_SECONDS || !blob.size) return done(false);
    // v1.78: written down by the garage's AI as soon as its file is on the server (none to make out — taken off)
    addNote(take.orderId, { voice: blob, seconds, heard: true })
      .then((n) => {
        done(true);
        hearSoon(n.id);
      })
      .catch((e) => {
        done(false);
        console.error('lines recording', e);
      });
  };
  if (r && r.state !== 'inactive') {
    r.onstop = keep;
    try {
      r.stop();
    } catch {
      keep();
    }
  } else keep();
  return said;
}

/**
 * Records once `start()` is tapped and while `open` (v1.93: never by itself): the time it began (for the sheet's red dot), `stop()` —
 * kept as the job's note, and `stream()` — the microphone it holds, for the sheet's dictation to record from too (one microphone: an
 * iPhone may silence the first when a second is asked for).
 */
/** What the record button says after a tap (the line-items rework, 18/12): being kept, kept, or the microphone refused. */
export type LinesRecAfter = 'saving' | 'saved' | 'error';

export function useLinesRecording(orderId: string, open: boolean): { since?: number; after?: LinesRecAfter; stream: () => MediaStream | undefined; can: boolean; start: () => Promise<boolean>; stop: () => void } {
  const [after, setAfter] = useState<LinesRecAfter>();
  const afterTimer = useRef<number | undefined>(undefined);
  const say = (a: LinesRecAfter | undefined, ms?: number) => {
    window.clearTimeout(afterTimer.current);
    setAfter(a);
    if (a && ms) afterTimer.current = window.setTimeout(() => setAfter(undefined), ms);
  };
  const [since, setSince] = useState<number>();
  const take = useRef<Take | null>(null);
  /** Asked for by the button: a recording goes on (and a new one after the background, a call) until stopped or closed. */
  const armed = useRef(false);
  const begun = useRef<Promise<boolean> | null>(null);
  const gone = useRef(true);

  const begin = (): Promise<boolean> => {
    if (begun.current) return begun.current;
    const go = (async () => {
      refused = false;
      letMicIn();
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: VOICE }).catch((e: unknown) => ((e as Error)?.name === 'OverconstrainedError' || (e as Error)?.name === 'TypeError' ? navigator.mediaDevices.getUserMedia({ audio: true }) : Promise.reject(e)));
      } catch {
        refused = true;
        armed.current = false;
        return false;
      }
      if (gone.current || !armed.current) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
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
        armed.current = false;
        return false;
      }
      stream.getAudioTracks().forEach((x) => (x.onended = () => restart()));
      t.cap = window.setTimeout(() => restart(), MAX_SECONDS * 1000);
      take.current = t;
      setSince(t.started);
      return true;
    })().finally(() => (begun.current = null));
    begun.current = go;
    return go;
  };
  /** What there is — kept; still asked for, the sheet open and the app in sight — a new one. */
  const restart = () => {
    const t = take.current;
    if (!t) return;
    take.current = null;
    setSince(undefined);
    finish(t);
    if (armed.current && !gone.current && document.visibilityState === 'visible') void begin();
  };
  const end = () => {
    armed.current = false;
    const t = take.current;
    take.current = null;
    setSince(undefined);
    if (!t) return;
    say('saving');
    void finish(t).then((kept) => say(kept ? 'saved' : undefined, 2500));
  };

  useEffect(() => {
    if (!open || !orderId) return;
    gone.current = false;
    const onHide = () => {
      if (document.visibilityState === 'hidden') {
        const t = take.current;
        take.current = null;
        setSince(undefined);
        if (t) finish(t);
      } else if (armed.current && !take.current) void begin();
    };
    document.addEventListener('visibilitychange', onHide);
    return () => {
      gone.current = true;
      document.removeEventListener('visibilitychange', onHide);
      end();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orderId]);
  return {
    since,
    after,
    stream: () => (take.current && !take.current.ended ? take.current.stream : undefined),
    can: open && !!orderId && canRecord(),
    start: () => {
      if (!open || !orderId || !canRecord()) return Promise.resolve(false);
      armed.current = true;
      say(undefined);
      return begin().then((ok) => (ok || say('error', 3500), ok));
    },
    stop: end,
  };
}
