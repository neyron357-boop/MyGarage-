import { ActionIcon, Button } from '@mantine/core';
import { IconBell, IconCheck, IconChecklist, IconChevronRight, IconClockPause, IconEraser, IconPlayerStopFilled, IconPlus, IconVolume } from '@tabler/icons-react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { nowIso } from '../../domain/dates';
import type { Lang } from '../../domain/types';
import { oldTodos, restOf, sessionDeck, type ZamStory } from '../../domain/zam';
import { aiOn } from '../../services/ai';
import { lookAtZam, markTold, upNext, wordsOf, zamNow } from '../../services/zam';
import { PageHeader, StickyBar, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, usePhone } from '../../ui/hooks';
import { canSpeak } from '../../ui/speak';
import { useStackBack } from '../../ui/stack';
import { canFinish, dropOld, useDayActions, type DayActions } from './actions';
import { partOfDay, StoryCard } from './StoryCard';
import { useZam } from './useZam';
import { useZamVoice, type Telling } from './useZamVoice';
import { ZamFace, type ZamMood } from './ZamFace';

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
/** How long a story dealt with takes to leave. */
const LEAVE_MS = 190;

/**
 * «Зам» (v1.82, the owner: «полностью пересобрать экран to do list, не делать его банальным, объединить с ним и оповещения… не хочу
 * видеть огромный длинный список… виртуальный ассистент… объясняет мне коротко о самых важных вещах»): the things of the day and the
 * news as a few stories the assistant tells — who or which car, what is wanted, what to do, one main button. A phone: one story a
 * screen, turned by a swipe, the assistant above them; it has an end («Это всё главное»), what can wait stays behind one line.
 * A PC: the assistant at the left, the same stories side by side. «Рассказать» — it says them aloud, turning the pages itself.
 */
export function ZamPage() {
  const { t, i18n } = useTranslation();
  const lang: Lang = i18n.language === 'en' ? 'en' : 'ru';
  const phone = usePhone();
  const navigate = useNavigate();
  const z = useZam();
  const { day } = z;
  const act = useDayActions(day);
  const { run } = useAction();

  // While it is in front: its words are made, every change is on it at once. Left — all of it was looked at (no number in the corner).
  const [read, setRead] = useState(false);
  useEffect(() => {
    const off = lookAtZam(() => setRead(true));
    return () => {
      off();
      markTold(zamNow().stories);
    };
  }, []);

  // What is told from now until the screen is closed (domain/zam.ts): a story dealt with leaves, nothing comes in its place.
  const order = useRef<string[]>();
  const [cur, setCur] = useState(0);
  const curKey = useRef<string>();
  const told = useMemo(() => {
    if (!z.ready) return { order: [], deck: [] as ZamStory[], done: 0 };
    // (the day kept from before is shown at once; what is told is settled when it has been read anew — a moment later)
    const r = sessionDeck(read ? order.current : undefined, z.stories, curKey.current);
    order.current = read ? r.order : undefined;
    return r;
  }, [z.ready, z.stories, read]);
  const { deck, done } = told;
  const at = Math.min(cur, deck.length);
  const story: ZamStory | undefined = deck[at];
  curKey.current = story?.key;
  useEffect(() => {
    // (a PC shows them all at once)
    if (!phone) markTold(deck);
    else if (story) markTold([story]);
  }, [story, phone, deck]);

  const words = useMemo(() => (day ? deck.map((s) => wordsOf(s, day, lang)) : []), [deck, day, lang, z.asking]);
  const rest = restOf(z.tasks, deck);
  const old = useMemo(() => (day ? oldTodos(day.todos, nowIso()) : []), [day]);
  const next = useMemo(() => (day ? upNext(day, deck, t, lang) : undefined), [day, deck, t, lang]);

  // The voice: from the story in front; at the end — from the beginning.
  const show = useRef<(i: number) => void>(() => undefined);
  const texts = useCallback(() => {
    const now = zamNow();
    const list = (order.current ?? []).flatMap((k) => now.stories.filter((s) => s.key === k));
    const said = now.day ? list.map((s) => wordsOf(s, now.day!, lang)).map((w) => `${w.head}. ${w.say}`) : [];
    const hello = `${t(`zam.hello.${partOfDay()}`)}. ${said.length ? `${t('zam.main', { count: said.length })}. ` : ''}`;
    if (!said.length) return [`${hello}${t('zam.calmSay')}`];
    said[0] = hello + said[0];
    return [...said, `${t('zam.endTitle')}.`];
  }, [lang, t]);
  const voice = useZamVoice(texts, lang, (i) => show.current(i));
  const talking = voice.at !== null;
  const tell = () => {
    if (talking) return voice.stop();
    haptic('light');
    voice.start(at >= deck.length ? 0 : at);
  };

  // A story turned to: the assistant moves its mouth a moment, as one who says it.
  const [murmur, setMurmur] = useState(false);
  useEffect(() => {
    if (!z.ready || !story) return;
    setMurmur(true);
    const timer = window.setTimeout(() => setMurmur(false), 1100);
    return () => window.clearTimeout(timer);
  }, [z.ready, story?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  const mood: ZamMood = voice.preparing || !z.ready ? 'think' : !story ? (done || deck.length ? 'happy' : 'sleep') : story.late ? 'alert' : 'calm';
  const face = { mood, talking: (talking && !voice.preparing) || (murmur && !!story) };

  // A story leaves with a short move, then what it does is done.
  const [leaving, setLeaving] = useState<string>();
  const leave = (s: ZamStory, f: () => void) => {
    if (leaving) return;
    if (talking) voice.stop();
    if (still()) return f();
    setLeaving(s.key);
    window.setTimeout(() => {
      f();
      // (the day is read again a moment later: the card stays out until it is off the deck)
      window.setTimeout(() => setLeaving(undefined), 900);
    }, LEAVE_MS);
  };
  useEffect(() => setLeaving(undefined), [deck.length]);

  const clearOld = () =>
    void run(async () => {
      const n = old.length;
      const back = await dropOld(old);
      haptic('success');
      undoToast(t('zam.oldDone', { count: n }), t('common.undo'), back);
    });

  const pill = (canSpeak() || aiOn()) && z.ready && (
    <button type="button" className="zam-tell" onClick={tell} aria-pressed={talking} aria-busy={voice.preparing || undefined} data-repeat data-zam-tell>
      {talking ? <IconPlayerStopFilled size={15} aria-hidden /> : <IconVolume size={18} stroke={2} aria-hidden />}
      {t(talking ? 'zam.stop' : 'zam.tell')}
    </button>
  );
  const after = (
    <div className="zam-after">
      {rest > 0 && (
        <AfterRow icon={<IconChecklist size={20} stroke={1.9} />} onClick={() => navigate('/todo/all')} route="/todo/all" data="rest">
          {t('zam.rest', { count: rest })}
        </AfterRow>
      )}
      {old.length > 2 && (
        <AfterRow icon={<IconEraser size={20} stroke={1.9} />} onClick={clearOld} note={t('zam.oldHint')} data="old">
          {t('zam.old', { count: old.length })}
        </AfterRow>
      )}
      <AfterRow icon={<IconPlus size={20} stroke={2} />} onClick={act.addTodo} data="add">
        {t('todo.add')}
      </AfterRow>
    </div>
  );
  const endWords = !deck.length && !done ? { head: t('zam.calmTitle'), say: next ? t('zam.endNext', next) : t('zam.calmSay') } : { head: t('zam.endTitle'), say: next ? t('zam.endNext', next) : t('zam.endNone') };

  if (!phone)
    return (
      <DeskZam
        face={face}
        hello={t(`zam.hello.${partOfDay()}`)}
        count={!z.ready ? t('zam.looking') : deck.length ? t('zam.main', { count: deck.length }) : endWords.head}
        note={z.ready && !deck.length ? endWords.say : undefined}
        pill={pill}
        after={after}
        deck={deck}
        words={words}
        z={z}
        act={act}
        leaving={leaving}
        leave={leave}
        voice={voice}
        show={show}
      />
    );
  return (
    <PhoneZam
      face={face}
      hello={t(`zam.hello.${partOfDay()}`)}
      count={!z.ready ? t('zam.looking') : deck.length ? t('zam.main', { count: deck.length + done }) : endWords.head}
      pill={pill}
      after={after}
      end={endWords}
      deck={deck}
      done={done}
      words={words}
      z={z}
      act={act}
      at={at}
      setAt={setCur}
      leaving={leaving}
      leave={leave}
      show={show}
    />
  );
}

function AfterRow({ icon, children, note, onClick, route, data }: { icon: ReactNode; children: ReactNode; note?: string; onClick: () => void; route?: string; data: string }) {
  return (
    <button type="button" className="zam-after-row" onClick={onClick} {...(route ? { 'data-route': route } : {})} data-zam-after={data}>
      <span className="zam-after-icon" aria-hidden>
        {icon}
      </span>
      <span className="zam-after-body">
        <span>{children}</span>
        {note && <span className="zam-after-note">{note}</span>}
      </span>
      {route && <IconChevronRight size={18} className="zam-chev" aria-hidden />}
    </button>
  );
}

interface Shared {
  face: { mood: ZamMood; talking: boolean };
  hello: string;
  count: string;
  pill: ReactNode;
  after: ReactNode;
  deck: ZamStory[];
  words: { head: string; say: string }[];
  z: ReturnType<typeof useZam>;
  act: DayActions;
  leaving?: string;
  leave: (s: ZamStory, f: () => void) => void;
  show: React.MutableRefObject<(i: number) => void>;
}

/** The buttons of a story: put off · done · the main one. */
function StoryButtons({ s, act, leave, desk }: { s: ZamStory; act: DayActions; leave: Shared['leave']; desk?: boolean }) {
  const { t } = useTranslation();
  const main = act.main(s);
  const tick = canFinish(s) && !main.ends;
  return (
    <div className="zam-acts" data-zam-acts={s.key}>
      <Button variant="default" onClick={() => leave(s, () => act.later(s))} leftSection={<IconClockPause size={desk ? 17 : 20} stroke={1.9} />} data-zam-later>
        {t('zam.later')}
      </Button>
      {tick && (
        <ActionIcon variant="default" size={desk ? 34 : 52} radius="xl" aria-label={t('zam.done')} onClick={() => leave(s, () => act.finish(s))} data-zam-done>
          <IconCheck size={desk ? 18 : 24} stroke={2.2} />
        </ActionIcon>
      )}
      <Button className="zam-main" loading={act.busy && s.key === 'debts'} onClick={() => (main.ends ? leave(s, main.run) : main.run())} data-zam-main>
        {main.label}
      </Button>
    </div>
  );
}

/* ---------- A phone: one story a screen ---------- */

function PhoneZam({ face, hello, count, pill, after, end, deck, done, words, z, act, at, setAt, leaving, leave, show }: Shared & { end: { head: string; say: string }; done: number; at: number; setAt: (i: number) => void }) {
  const { t } = useTranslation();
  const back = useStackBack();
  const pager = useRef<HTMLDivElement>(null);
  const story: ZamStory | undefined = deck[at];
  const frame = useRef(0);
  const onScroll = () => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const el = pager.current;
      if (el) setAt(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
    });
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  show.current = (i) => {
    const el = pager.current;
    el?.scrollTo({ left: i * el.clientWidth, behavior: still() ? 'auto' : 'smooth' });
  };
  // The one after a story that left comes in from the side it stood at.
  const before = useRef<string>();
  const count0 = useRef(deck.length);
  useLayoutEffect(() => {
    const el = pager.current;
    const fell = deck.length < count0.current;
    count0.current = deck.length;
    const key = story?.key ?? 'end';
    const was = before.current;
    before.current = key;
    if (!el || !fell || was === key || still()) return;
    const page = el.children[Math.min(at, deck.length)] as HTMLElement | undefined;
    page?.animate([{ transform: 'translateX(44px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  }, [deck, story, at]);

  const total = deck.length + done;
  return (
    <>
      <PageHeader back backLabel={t('common.close')} title={t('zam.title')} right={pill} />
      <div className="zam" data-zam data-own-swipe>
        {total > 0 && (
          <div className="zam-segs" role="img" aria-label={t('zam.of', { n: Math.min(total, done + at + 1), count: total })}>
            {Array.from({ length: total }, (_, i) => (
              <span key={i} data-on={i < done + at + (story ? 1 : 0) || undefined} data-now={(!!story && i === done + at) || undefined} />
            ))}
          </div>
        )}
        <div className="zam-top">
          <ZamFace size={72} mood={face.mood} talking={face.talking} />
          <div className="zam-top-body">
            <div className="zam-hello">{hello}</div>
            <div className="zam-count" aria-live="polite">
              {count}
            </div>
          </div>
        </div>
        <div className="zam-pager" ref={pager} onScroll={onScroll} data-zam-pager>
          {z.day &&
            deck.map((s, i) => (
              <section key={s.key} className="zam-page" data-leaving={leaving === s.key || undefined} aria-hidden={i !== at || undefined}>
                <StoryCard s={s} words={words[i]} day={z.day!} act={act} />
              </section>
            ))}
          {z.ready && (
            <section key="end" className="zam-page" aria-hidden={!!story || undefined} data-zam-end>
              <div className="zam-say">
                <h2 className="zam-head">{end.head}</h2>
                <p className="zam-text">{end.say}</p>
              </div>
              {after}
            </section>
          )}
        </div>
      </div>
      {z.ready && (
        <StickyBar full>
          {story ? (
            <StoryButtons key={story.key} s={story} act={act} leave={leave} />
          ) : (
            <Button fullWidth onClick={() => back?.('/')} data-zam-close>
              {t('zam.close')}
            </Button>
          )}
        </StickyBar>
      )}
      {act.node}
    </>
  );
}

/* ---------- A PC: the assistant and all its stories ---------- */

function DeskZam({ face, hello, count, note, pill, after, deck, words, z, act, leaving, leave, voice, show }: Shared & { note?: string; voice: Telling }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const grid = useRef<HTMLDivElement>(null);
  show.current = (i) => grid.current?.querySelector(`[data-n="${i}"]`)?.scrollIntoView({ block: 'nearest', behavior: still() ? 'auto' : 'smooth' });
  // Two columns of cards, each as tall as its words (a row of a grid stretched the short one: half of it empty); one when narrow.
  const [cols, setCols] = useState(2);
  useLayoutEffect(() => {
    const el = grid.current;
    if (!el) return;
    const look = () => setCols(el.clientWidth >= 720 ? 2 : 1);
    look();
    const ro = new ResizeObserver(look);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const n = Math.min(cols, Math.max(1, deck.length));
  // Each card to the column that is shorter so far — and it stays there while the screen is open (a tick must not make cards jump).
  const place = useRef<{ n: number; at: Map<string, number> }>({ n: 0, at: new Map() });
  if (place.current.n !== n) place.current = { n, at: new Map() };
  const tall = Array.from({ length: n }, () => 0);
  for (const s of deck) {
    const c = place.current.at.get(s.key) ?? tall.indexOf(Math.min(...tall));
    place.current.at.set(s.key, c);
    tall[c] += 4 + (s.orderId || s.chat ? 2 : 0) + (s.tasks.length > 1 ? Math.min(4, s.tasks.length) : 0);
  }
  return (
    <>
      <PageHeader
        title={t('zam.title')}
        right={
          <Button variant="default" leftSection={<IconBell size={17} stroke={1.9} />} data-route="/notify" onClick={() => navigate('/notify')} data-zam-notify>
            {t('notify.title')}
          </Button>
        }
      />
      <div className="zam-desk" data-zam>
        <aside className="zam-desk-side">
          <ZamFace size={112} mood={face.mood} talking={face.talking} />
          <div className="zam-hello">{hello}</div>
          <div className="zam-count" aria-live="polite">
            {count}
          </div>
          {note && <p className="zam-text">{note}</p>}
          {pill}
          {after}
        </aside>
        <div className="zam-grid" ref={grid} data-one={deck.length === 1 || undefined}>
          {z.day &&
            Array.from({ length: n }, (_, c) => (
              <div key={c} className="zam-col">
                {deck.map((s, i) =>
                  place.current.at.get(s.key) === c ? (
                    <section key={s.key} className="zam-page" data-n={i} data-leaving={leaving === s.key || undefined} data-speaking={voice.at === i || undefined}>
                      <StoryCard s={s} words={words[i]} day={z.day!} act={act} />
                      <StoryButtons s={s} act={act} leave={leave} desk />
                    </section>
                  ) : null,
                )}
              </div>
            ))}
        </div>
      </div>
      {act.node}
    </>
  );
}

