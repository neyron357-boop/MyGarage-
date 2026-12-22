import type { Icon } from '@tabler/icons-react';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useScreen } from './stack';

/*
 * «＋» on a job's screen is that job's own quick actions (v0.85, the owner: «когда я открываю карточку заказа, этот плюс с
 * быстрыми действиями должен замениться быстрыми действиями конкретно этого заказа — отправить смету или инвойс, в
 * рабочую группу, боссу или клиенту… чтобы пару секунд занимали действия»). The job's screen says what it offers now
 * (`useJobQuick`); «＋» (features/quick/QuickActions.tsx) asks the screen in front at the moment it is touched — the
 * others in the stack, under it, say nothing. A phone's screens only; elsewhere «＋» is as it was.
 *
 * v1.108 (the owner's note №117: «по одному нажатию можно было добавить позиции к заказу»): a tap on «＋» there adds a line — the
 * job's own `add`; held (or swiped up) it brings the actions, as everywhere. Nothing to add (a closed job) — the tap shows them;
 * nothing at all to do there — no «＋». A job still being read says so (`wait`): a tap then waits for it.
 */

export interface JobQuick {
  key: string;
  icon: Icon;
  /** A theme colour of the plate (as the «…» tiles). */
  color: string;
  run: () => void;
}

export interface JobPlus {
  /** Held: the job's quick actions. */
  list: JobQuick[];
  /** Tapped: a line added (the sheet opened in the very tap) — none while nothing can be. */
  add?: () => void;
  /** The job is still being read. */
  wait?: boolean;
}

/** What a tap on «＋» does on the job in front: adds a line, shows the actions, nothing; the job is not read yet. */
export type JobPlusKind = 'add' | 'list' | 'none' | 'wait';
const kindOf = (p: JobPlus): JobPlusKind => (p.wait ? 'wait' : p.add ? 'add' : p.list.length ? 'list' : 'none');

type Entry = { front: () => boolean; now: () => JobPlus };
const entries = new Set<Entry>();
const listeners = new Set<() => void>();
const say = () => listeners.forEach((f) => f());

/** What «＋» does on the job, read when it is touched (`now` is the screen's latest). */
export function useJobQuick(now: React.MutableRefObject<() => JobPlus>) {
  const screen = useScreen();
  const ref = useRef(now);
  ref.current = now;
  useEffect(() => {
    if (!screen) return;
    const e: Entry = { front: screen.front, now: () => ref.current.current() };
    entries.add(e);
    say();
    const unwatch = screen.watch(say);
    return () => {
      unwatch();
      entries.delete(e);
      say();
    };
  }, [screen]);
  // What the job offers changes with it (it is read, the invoice is out, it is locked): the button follows.
  const kind = useRef<JobPlusKind>();
  useEffect(() => {
    if (!screen) return;
    const k = kindOf(ref.current.current());
    if (k === kind.current) return;
    kind.current = k;
    say();
  });
}

/** What «＋» does on the job in front now — none when no job is. */
export function jobQuickNow(): JobPlus | undefined {
  for (const e of entries) if (e.front()) return e.now();
  return undefined;
}

/** …in one word, kept up to date for the button itself. */
export function useJobPlusKind(): JobPlusKind | undefined {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => void listeners.delete(cb);
    },
    () => {
      const p = jobQuickNow();
      return p && kindOf(p);
    },
  );
}
