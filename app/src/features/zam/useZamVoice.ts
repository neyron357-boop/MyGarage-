import { useCallback, useEffect, useRef, useState } from 'react';
import type { Lang } from '../../domain/types';
import { aiOn } from '../../services/ai';
import { zamVoice } from '../../services/zam';
import { canSpeak, playAudio, speakParts, wakeAudio, wakeSpeech } from '../../ui/speak';
import { useScreen } from '../../ui/stack';

/**
 * «Рассказать»: the assistant says its stories one after another (v1.82) — Gemini's own voice, asked for only in this tap, each
 * story's made while the one before it is said; no AI, no voice, a slow one (6 s) — the device's own. iPhone plays only what a tap
 * started: the player and the speech are woken in the tap, the voice comes to them later.
 */
const SLOW_MS = 6000;

export interface Telling {
  /** The story being said (its index), or none. */
  at: number | null;
  /** Its voice is being made. */
  preparing: boolean;
  start: (from: number) => void;
  stop: () => void;
}

export function useZamVoice(texts: () => string[], lang: Lang, onAt: (i: number) => void): Telling {
  const [at, setAt] = useState<number | null>(null);
  const [preparing, setPreparing] = useState(false);
  const turn = useRef(0);
  const hush = useRef<(() => void) | null>(null);
  const live = useRef({ texts, onAt });
  live.current = { texts, onAt };
  const screen = useScreen();

  const stop = useCallback(() => {
    turn.current++;
    hush.current?.();
    hush.current = null;
    setAt(null);
    setPreparing(false);
  }, []);

  const start = useCallback(
    (from: number) => {
      stop();
      const mine = turn.current;
      const player = wakeAudio();
      wakeSpeech();
      const say = async (i: number): Promise<void> => {
        const list = live.current.texts();
        if (mine !== turn.current) return;
        if (i >= list.length) return stop();
        const text = list[i];
        setAt(i);
        live.current.onAt(i);
        let voice: Blob | undefined;
        if (aiOn()) {
          setPreparing(true);
          const made = zamVoice(text, lang);
          if (list[i + 1]) void made.then(() => void (mine === turn.current && zamVoice(list[i + 1], lang)));
          voice = await Promise.race([made, new Promise<undefined>((r) => setTimeout(() => r(undefined), SLOW_MS))]);
          if (mine !== turn.current) return;
          setPreparing(false);
        }
        const next = () => mine === turn.current && window.setTimeout(() => void say(i + 1), 380);
        const own = () => {
          if (mine !== turn.current) return;
          if (!canSpeak()) return void next();
          hush.current = speakParts([{ text }], { fallback: lang, onEnd: next });
        };
        if (voice) hush.current = playAudio(player, voice, { onEnd: next, onFail: own });
        else own();
      };
      void say(from);
    },
    [lang, stop],
  );

  useEffect(
    () => () => {
      turn.current++;
      hush.current?.();
    },
    [],
  );
  // the screen stepped under another one, or the app went away — silent
  const talking = at !== null;
  useEffect(() => {
    if (!talking) return;
    const timer = window.setInterval(() => screen && !screen.front() && stop(), 700);
    const hide = () => document.visibilityState !== 'visible' && stop();
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [talking, screen, stop]);

  return { at, preparing, start, stop };
}
