import { IconMicrophone, IconMusic, IconPlayerPauseFilled, IconPlayerPlayFilled } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { WAVE_BARS } from '../../domain/waveform';
import { clock, type WaMessage } from '../../domain/whatsapp';
import { waFileBlob, waFileSrc } from '../../services/whatsapp';
import { haptic } from '../../ui/haptics';
import { useLang } from '../../ui/hooks';
import { peaksOfBlob, rateLabel, savedVoiceRate, saveVoiceRate, VOICE_RATES, type VoiceRate } from '../../ui/voice';

/*
 * A voice message or a sound (v0.83; v1.83 — one compact block): a round ▶ · the recording's own bars with the dot at the place (a tap or
 * a drag moves it there) · the speed once it has been played (1× → 1.5× → 2×, kept on this device) or the microphone; under the bars, on
 * one line — how long, «Текст», the time and the ticks. The bars are read from the recording itself, one recording at a time, a moment
 * after the chat shows (`waveOf`); until then they lie flat. One plays at a time; played to its end, the voice message right after it
 * plays on (v1.83, as WhatsApp) — by the same sound element: an iPhone lets only one that a finger started play by itself.
 */
let playing: HTMLAudioElement | null = null;
/** The voice messages on the screen: each plays with the element given to it. */
const voices = new Map<string, (a: HTMLAudioElement) => void>();
const waves = new Map<string, number[]>();
let waveQueue: Promise<unknown> = Promise.resolve();
function waveOf(m: WaMessage): Promise<number[] | undefined> {
  const known = waves.get(m.id);
  if (known) return Promise.resolve(known);
  const p = waveQueue.then(async () => {
    const blob = await waFileBlob(m).catch(() => undefined);
    const bars = blob ? await peaksOfBlob(blob) : undefined;
    if (bars) waves.set(m.id, bars);
    return bars;
  });
  waveQueue = p.catch(() => undefined);
  return p;
}
const FLAT = Array.from({ length: WAVE_BARS }, () => 0.12);

/** The voice message right after this one in the chat (the same side's or not — what follows it, nothing between). */
function nextVoice(el: HTMLElement | null): ((a: HTMLAudioElement) => void) | undefined {
  const row = el?.closest('[data-wa-id]');
  const next = row?.nextElementSibling;
  return next instanceof HTMLElement && next.dataset.waId ? voices.get(next.dataset.waId) : undefined;
}

export function Sound({ m, busy, line }: { m: WaMessage; /** Going up (v0.84): the ring stands in the play button's place. */ busy?: ReactNode; /** After how long it is: «Текст», the time, the ticks. */ line?: ReactNode }) {
  const { t } = useTranslation();
  const lang = useLang();
  const audio = useRef<HTMLAudioElement | null>(null);
  const heard = useRef<AbortController | null>(null);
  const [on, setOn] = useState(false);
  const [pos, setPos] = useState(0);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [rate, setRate] = useState<VoiceRate>(savedVoiceRate);
  const [bars, setBars] = useState<number[] | undefined>(() => waves.get(m.id));
  const [dur, setDur] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const press = useRef<{ x: number; at: number } | null>(null);
  const wave = useRef<HTMLDivElement>(null);
  const length = m.file?.sec || dur || 0;
  useEffect(
    () => () => {
      heard.current?.abort();
      audio.current?.pause();
      if (playing === audio.current) playing = null;
    },
    [],
  );
  useEffect(() => {
    if (bars || !(m.local || waFileSrc(m.id))) return undefined;
    let alive = true;
    const later = window.setTimeout(() => void waveOf(m).then((p) => alive && p && setBars(p)), 500);
    return () => {
      alive = false;
      window.clearTimeout(later);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id]);
  /** The element that plays it: its own, or the one the voice message before it has just finished with. */
  const player = (given?: HTMLAudioElement): HTMLAudioElement | null => {
    if (audio.current && !given) return audio.current;
    const src = m.local ?? waFileSrc(m.id);
    if (!src) return null;
    const a = given ?? new Audio();
    heard.current?.abort();
    const { signal } = (heard.current = new AbortController());
    a.addEventListener('timeupdate', () => setPos(a.currentTime), { signal });
    a.addEventListener('loadedmetadata', () => Number.isFinite(a.duration) && setDur(a.duration), { signal });
    a.addEventListener(
      'ended',
      () => {
        setOn(false);
        setPos(0);
        const next = nextVoice(wave.current);
        if (!next) return;
        // The element goes on to the next one; this one makes its own when it is played again.
        heard.current?.abort();
        audio.current = null;
        next(a);
      },
      { signal },
    );
    a.addEventListener('pause', () => setOn(false), { signal });
    a.addEventListener('play', () => setOn(true), { signal });
    a.addEventListener('error', () => setFailed(true), { signal });
    a.preload = 'auto';
    a.src = src;
    a.playbackRate = rate;
    audio.current = a;
    return a;
  };
  const start = (a: HTMLAudioElement) => {
    setStarted(true);
    if (playing && playing !== a) playing.pause();
    playing = a;
    a.playbackRate = rate;
    void a.play().catch(() => setFailed(true));
  };
  const toggle = () => {
    const a = player();
    if (!a) return;
    if (a.paused) start(a);
    else a.pause();
  };
  // The one before it has ended: this one plays on.
  const carry = useRef<(a: HTMLAudioElement) => void>(() => undefined);
  carry.current = (given) => {
    const a = player(given);
    if (a) start(a);
  };
  useEffect(() => {
    const go = (a: HTMLAudioElement) => carry.current(a);
    voices.set(m.id, go);
    return () => {
      if (voices.get(m.id) === go) voices.delete(m.id);
    };
  }, [m.id]);
  const seek = (frac: number) => {
    const a = player();
    const whole = length || a?.duration || 0;
    if (!a || !whole || !Number.isFinite(whole)) return;
    a.currentTime = Math.min(whole, Math.max(0, frac * whole));
    setPos(a.currentTime);
    setStarted(true);
  };
  const cycle = () => {
    const next = VOICE_RATES[(VOICE_RATES.indexOf(rate) + 1) % VOICE_RATES.length];
    setRate(next);
    saveVoiceRate(next);
    if (audio.current) audio.current.playbackRate = next;
    haptic('selection');
  };
  const fracAt = (x: number) => {
    const r = wave.current?.getBoundingClientRect();
    return r && r.width ? Math.max(0, Math.min(1, (x - r.left) / r.width)) : 0;
  };
  const shown = drag ?? (length ? Math.min(1, pos / length) : 0);
  const seconds = drag !== null ? drag * length : on || pos ? pos : length;
  const drawn = useMemo(() => (bars ?? FLAT).map((h, k) => <i key={k} style={{ '--h': h } as React.CSSProperties} />), [bars]);
  const Sign = m.type === 'audio' ? IconMusic : IconMicrophone;
  return (
    <span className="note-voice wa-voice" data-active={started || undefined} data-failed={failed || undefined}>
      {busy ?? (
        <button type="button" className="wa-sound-play note-play tap" aria-label={t(on ? 'wa.pause' : 'wa.play')} onClick={toggle} data-repeat>
          {on ? <IconPlayerPauseFilled size={20} /> : <IconPlayerPlayFilled size={20} />}
        </button>
      )}
      <div
        ref={wave}
        className="voice-wave"
        role="slider"
        tabIndex={0}
        aria-label={t('wa.kind.voice')}
        aria-valuemin={0}
        aria-valuemax={Math.round(length)}
        aria-valuenow={Math.round(seconds)}
        aria-valuetext={clock(seconds)}
        data-drag={drag !== null || undefined}
        data-playing={(on && drag === null) || undefined}
        style={{ '--p': shown } as React.CSSProperties}
        onPointerDown={(e) => {
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          press.current = { x: e.clientX, at: e.timeStamp };
          setDrag(fracAt(e.clientX));
        }}
        onPointerMove={(e) => {
          if (drag !== null) setDrag(fracAt(e.clientX));
        }}
        onPointerUp={(e) => {
          if (drag === null) return;
          setDrag(null);
          const p = press.current;
          press.current = null;
          // A long press without a move opened the message's menu: lifting the finger does not move the place.
          if (p && e.timeStamp - p.at > 450 && Math.abs(e.clientX - p.x) < 8) return;
          seek(fracAt(e.clientX));
        }}
        onPointerCancel={() => setDrag(null)}
        onKeyDown={(e) => {
          if (!length || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
          e.preventDefault();
          seek(Math.max(0, Math.min(1, (pos + (e.key === 'ArrowRight' ? 5 : -5)) / length)));
        }}
      >
        <span className="voice-bars" aria-hidden>
          {drawn}
        </span>
        <span className="voice-bars voice-played" aria-hidden>
          {drawn}
        </span>
        <span className="voice-dot-rail" aria-hidden>
          <span className="voice-dot" />
        </span>
      </div>
      {started && !failed ? (
        // Its words change with each tap, yet it is the same control: taps in a row all count (ui/tapGuard).
        <button type="button" className="voice-rate" data-repeat aria-label={t('notes.speed')} onClick={cycle}>
          {rateLabel(rate, lang)}
        </button>
      ) : (
        <span className="voice-mic" aria-hidden>
          <Sign size={18} stroke={2} />
        </span>
      )}
      <span className="wa-voice-line">
        <span className="tnum voice-len">{failed ? t('wa.fileGone') : clock(seconds)}</span>
        {line}
      </span>
    </span>
  );
}
