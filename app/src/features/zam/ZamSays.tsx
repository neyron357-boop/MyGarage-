import { IconX } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Lang } from '../../domain/types';
import { onNewsHere } from '../../services/news';
import { BRIEF_GAP_MS, markTold, subscribeZam, untold, wordsOf, zamNow } from '../../services/zam';
import { sheetOpen } from '../../ui/desk';
import { usePhone } from '../../ui/hooks';
import { openRoute } from '../../ui/openRoute';
import { useZamBadge } from './ZamCorner';
import { ZamFace } from './ZamFace';
import { wakeZam, zamSound } from './zamSound';

/**
 * «Зам» speaks up by itself (v1.82) — a bubble at its corner, no one has to open anything:
 *  — news, the moment it happens (a customer agreed, a supplier gave prices, a payment came): what the toast said before; a tap — its job;
 *  — the app opened again after a while (25 minutes), and there is something it has not said today: the most important of it, how many
 *    more; a tap — its stories.
 * A few seconds, then it goes by itself; a swipe up or «×» — at once. Never over a sheet, the keyboard, the camera, «Показать клиенту»;
 * news that could not be shown stay with it (the number in the corner).
 * Heard (v1.92, замечание №80): news — three bright beeps, its own word — a chirp; a tap that opens its screen wakes its speech there.
 * A PC — silent (v1.92.1: «в версии ПК звуки… в фоне, если я не открыл Зам, отключи»).
 */
interface Saying {
  id: string;
  title: string;
  body?: string;
  url: string;
  /** The corner with its face is on this screen: the bubble's tail points at it; else it brings a small face of its own. */
  tail: boolean;
  /** v1.139: a phone — under the search and the tabs of the screen it speaks on (px from the top); else at the corner. */
  top?: number;
}

const NEWS_MS = 8000;
const BRIEF_MS = 9000;
const OUT_MS = 220;
const hidden = () => !!document.querySelector('html[data-client-lock], .cam, .viewer, .vp, .pdfv');
const corner = () => [...document.querySelectorAll<HTMLElement>('[data-zam-corner]')].some((el) => el.offsetParent !== null && (!el.closest('.screen') || el.closest('.screen')!.getAttribute('data-role') === 'top'));
/** v1.139 (the audit of 30/12, №39: it stood over the search and the tabs): the bottom of what must stay in reach — 0, nothing in sight. */
const under = () => {
  const low = [...document.querySelectorAll<HTMLElement>('[data-zam-under]')]
    .filter((el) => el.offsetParent !== null && (!el.closest('.screen') || el.closest('.screen')!.getAttribute('data-role') === 'top'))
    .reduce((m, el) => Math.max(m, el.getBoundingClientRect().bottom), 0);
  // (scrolled away under the header: at its usual place, below the header)
  const head = document.querySelector<HTMLElement>('.screen[data-role="top"] .nav-bar')?.getBoundingClientRect().bottom ?? 0;
  return low > head && low < window.innerHeight * 0.45 ? low : 0;
};
const here = () => window.location.hash.slice(1).split('?')[0] || '/';

export function ZamSays() {
  const { t, i18n } = useTranslation();
  const lang: Lang = i18n.language === 'en' ? 'en' : 'ru';
  useZamBadge();
  const [say, setSay] = useState<Saying | null>(null);
  const [out, setOut] = useState(false);
  const queue = useRef<{ s: Omit<Saying, 'tail'>; ms: number }[]>([]);
  const timer = useRef(0);
  const live = useRef(say);
  live.current = say;
  const phone = usePhone();
  const heard = useRef(phone);
  heard.current = phone;

  const next = useRef<() => void>(() => undefined);
  const hide = useRef<() => void>(() => undefined);
  next.current = () => {
    const x = queue.current.shift();
    if (!x) return;
    setOut(false);
    const low = heard.current ? under() : 0;
    setSay({ ...x.s, tail: !low && corner(), ...(low ? { top: Math.round(low) + 6 } : {}) });
    if (heard.current) zamSound(x.s.id.startsWith('brief:') ? 'chirp' : 'news');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => hide.current(), x.ms);
  };
  hide.current = () => {
    window.clearTimeout(timer.current);
    setOut(true);
    timer.current = window.setTimeout(() => {
      setSay(null);
      setOut(false);
      next.current();
    }, OUT_MS);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // News: at once.
  useEffect(
    () =>
      onNewsHere((n) => {
        if (hidden()) return;
        queue.current.push({ s: { id: n.key, title: n.title, body: n.body, url: n.url?.startsWith('#/') ? n.url.slice(1) : '/todo' }, ms: NEWS_MS });
        if (!live.current) next.current();
      }),
    [],
  );

  // The brief: the app opened, or back after a while — once its day is read.
  const language = useRef(lang);
  language.current = lang;
  useEffect(() => {
    let due = true;
    let left = 0;
    const tell = () => {
      const z = zamNow();
      if (!due || !z.ready || !z.day || document.visibilityState !== 'visible') return;
      if (live.current || hidden() || sheetOpen() || document.documentElement.classList.contains('kb')) return;
      const path = here();
      if (path.startsWith('/todo') || path === '/orders/new' || path.startsWith('/whatsapp/chat')) return void (due = false);
      due = false;
      const list = untold();
      if (!list.length) return;
      const w = wordsOf(list[0], z.day, language.current);
      markTold(list.slice(0, 1));
      queue.current.push({ s: { id: `brief:${list[0].key}`, title: w.head, body: list.length > 1 ? t('zam.then', { count: list.length - 1 }) : undefined, url: '/todo' }, ms: BRIEF_MS });
      next.current();
    };
    const off = subscribeZam(() => window.setTimeout(tell, 900));
    const seen = () => {
      if (document.visibilityState !== 'visible') return void (left = Date.now());
      if (left && Date.now() - left >= BRIEF_GAP_MS) due = true;
    };
    document.addEventListener('visibilitychange', seen);
    return () => {
      off();
      document.removeEventListener('visibilitychange', seen);
    };
  }, [t]);

  // It gives way to whatever one came to do: a tap or a scroll elsewhere — gone (v1.139: on a phone news too — they are kept in «Зам»). Not by the tap
  // that was under way as it came up.
  const brief = !!say?.id.startsWith('brief:');
  const sayId = say?.id;
  useEffect(() => {
    if (!sayId || (!phone && !brief)) return;
    const away = (e: Event) => !(e.target as Element | null)?.closest?.('.zam-says') && hide.current();
    const on = window.setTimeout(() => document.addEventListener('pointerdown', away, true), 400);
    return () => {
      window.clearTimeout(on);
      document.removeEventListener('pointerdown', away, true);
    };
  }, [sayId, brief, phone]);

  // A swipe up takes it away, as a notification of the phone.
  const from = useRef<number | null>(null);
  if (!say) return null;
  const go = () => {
    if (say.url.startsWith('/todo')) wakeZam();
    hide.current();
    openRoute(say.url);
  };
  return (
    <div
      className="zam-says"
      role="status"
      data-out={out || undefined}
      data-tail={say.tail || undefined}
      data-low={say.top ? true : undefined}
      style={say.top ? { top: say.top } : undefined}
      data-zam-says={brief ? 'brief' : 'news'}
      onTouchStart={(e) => (from.current = e.touches[0].clientY)}
      onTouchMove={(e) => {
        if (from.current !== null && from.current - e.touches[0].clientY > 14) {
          from.current = null;
          hide.current();
        }
      }}
    >
      <button type="button" className="zam-says-body" onClick={go}>
        {!say.tail && <ZamFace size={34} talking />}
        <span className="zam-says-words">
          <span className="zam-says-title">{say.title}</span>
          {say.body && <span className="zam-says-text">{say.body}</span>}
        </span>
      </button>
      <button type="button" className="zam-says-x" aria-label={t('common.close')} onClick={() => hide.current()}>
        <IconX size={16} stroke={2.2} aria-hidden />
      </button>
    </div>
  );
}
