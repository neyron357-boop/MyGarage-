import { useCallback, useEffect, useRef, useState } from 'react';
import type { Lang } from '../../domain/types';
import { canSpeak, speakParts, voicesReady } from '../../ui/speak';
import { useScreen } from '../../ui/stack';
import { soundMs, zamSound } from './zamSound';
import type { ZamSound } from './zamSounds';

/**
 * «Зам» says its stories (v1.92, замечание №81: «убери эту кнопку, озвучка автоматическим должна быть, и сделай покачественнее
 * озвучку без ИИ, живым»). No AI: the device's own best voice (ui/speak.ts). A session: from the moment its screen opens (or its face
 * is tapped) it greets, says the story in front, a little chirp, turns to the next one and says it, to the end — then it is quiet.
 * While a session goes the voice follows what is in front: a story swiped to — that one; a story dealt with — the one that came in
 * its place. From then on the person leads: it says the story in front and waits there, it does not turn the pages under their finger
 * (a tap on its face — it tells on by itself again). Its face tapped, or its screen gone under another — the session ends.
 */

export interface ZamScript {
  hello: string;
  stories: { key: string; text: string }[];
  /** The words of its end page. */
  end: string;
}

export interface Telling {
  /** The story the session is on (`stories.length` — the end words); none — no session. */
  at: number | null;
  /** A session is on. */
  active: boolean;
  /** Sound is coming out now (its mouth moves). */
  talking: boolean;
  /** The key of what is being said ('end' — the end words). */
  saying: () => string | undefined;
  /** A session from this story (`hello` — greeting first). */
  begin: (from: number, o?: { hello?: boolean }) => void;
  /** The session ends: silent. */
  stop: () => void;
  /** Silent now, the session goes on (a story dealt with — the one that comes in its place is said). */
  hush: () => void;
  /** The session on: this story now — the person turned to it (or dealt with the one before): said, and the voice waits there. */
  sayAt: (i: number) => void;
}

/** A pause between two stories, after the one said. */
const BETWEEN_MS = 380;

export function useZamVoice(script: () => ZamScript, lang: Lang, onAt: (i: number) => void): Telling {
  const [at, setAt] = useState<number | null>(null);
  const [active, setActive] = useState(false);
  const [talking, setTalking] = useState(false);
  const turn = useRef(0);
  const quiet = useRef<(() => void) | null>(null);
  const timer = useRef(0);
  const sayingKey = useRef<string>();
  const live = useRef({ script, onAt, lang });
  live.current = { script, onAt, lang };
  const on = useRef(false);
  /** The person turned the stories themselves — the voice says the one in front and does not turn on. */
  const led = useRef(false);
  const screen = useScreen();

  const silence = useCallback(() => {
    turn.current++;
    window.clearTimeout(timer.current);
    quiet.current?.();
    quiet.current = null;
    sayingKey.current = undefined;
    setTalking(false);
  }, []);

  const end = useCallback(
    (sound?: ZamSound) => {
      silence();
      on.current = false;
      setActive(false);
      setAt(null);
      if (sound) zamSound(sound);
    },
    [silence],
  );

  const say = useCallback(
    (i: number, hello: boolean) => {
      silence();
      const mine = turn.current;
      const sc = live.current.script();
      const n = sc.stories.length;
      const k = Math.max(0, Math.min(i, n));
      const item = k < n ? sc.stories[k] : { key: 'end', text: sc.end };
      sayingKey.current = item.key;
      setAt(k);
      live.current.onAt(k);
      // its own chirp first: a greeting, or «слушай» before the next story
      const chirp: ZamSound = hello ? 'hello' : 'talk';
      const wait = zamSound(chirp) ? soundMs(chirp) + 120 : 60;
      timer.current = window.setTimeout(() => {
        if (mine !== turn.current) return;
        quiet.current = speakParts([{ text: hello ? `${sc.hello} ${item.text}` : item.text }], {
          fallback: live.current.lang,
          onVoice: (v) => mine === turn.current && setTalking(v),
          onBlocked: () => mine === turn.current && end(),
          onEnd: () => {
            if (mine !== turn.current) return;
            setTalking(false);
            if (k >= n) return end('bye');
            if (led.current) return;
            timer.current = window.setTimeout(() => mine === turn.current && say(k + 1, false), BETWEEN_MS);
          },
        });
      }, wait);
    },
    [silence, end],
  );

  const begin = useCallback(
    (from: number, o: { hello?: boolean } = {}) => {
      if (!canSpeak()) return;
      silence();
      const mine = turn.current;
      on.current = true;
      led.current = false;
      // what it is about to say — the screen does not ask it for this story again while its voices are looked up
      const sc = live.current.script();
      sayingKey.current = from < sc.stories.length ? sc.stories[from].key : 'end';
      setActive(true);
      setAt(from);
      // Chrome tells its voices a moment after the page opens — the best one is not known before
      void voicesReady().then(() => mine === turn.current && on.current && say(from, !!o.hello));
    },
    [silence, say],
  );

  const stop = useCallback(() => end(), [end]);
  const hush = useCallback(() => silence(), [silence]);
  const sayAt = useCallback(
    (i: number) => {
      if (!on.current) return;
      led.current = true;
      say(i, false);
    },
    [say],
  );
  const saying = useCallback(() => sayingKey.current, []);

  useEffect(
    () => () => {
      turn.current++;
      window.clearTimeout(timer.current);
      quiet.current?.();
    },
    [],
  );
  // the screen stepped under another one, or the app went away — the session ends
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => screen && !screen.front() && end(), 700);
    const hide = () => document.visibilityState !== 'visible' && end();
    document.addEventListener('visibilitychange', hide);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [active, screen, end]);

  return { at, active, talking, saying, begin, stop, hush, sayAt };
}
