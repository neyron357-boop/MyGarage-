import { IconBell, IconBolt, IconCheck, IconChecklist, IconChevronDown, IconChevronRight, IconCircle, IconClockPause, IconTrash } from '@tabler/icons-react';
import { useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { dubaiDate, dubaiTime, dueShort, formatDate, hoursBetween, shiftDay, shortDuration } from '../../domain/dates';
import { itemTitle } from '../../domain/items';
import { CUSTOMER_KINDS, type Task } from '../../domain/today';
import type { Lang } from '../../domain/types';
import type { ZamStory } from '../../domain/zam';
import { carName, customerOf, itemOf, vehicleOf, whoName, type Day } from '../../services/day';
import { leftToApp } from '../../services/remindSelf';
import { taskText } from '../../services/taskText';
import { waStore } from '../../services/whatsapp';
import { wordsOf } from '../../services/zam';
import { ListRow, Money, PersonAvatar } from '../../ui/components';
import { useDesk } from '../../ui/desk';
import { keepDots } from '../../domain/nbsp';
import { Fold } from '../../ui/Fold';
import { useLongPress } from '../../ui/longPress';
import { backAt } from '../../ui/todaySnooze';
import { CarThumb } from '../job/CarCover';
import { WaAvatar } from '../whatsapp/WaParts';
import { canFinish, type DayActions } from '../zam/actions';
import { rowsOf } from '../zam/StoryCard';
import { TASK_META } from '../zam/taskMeta';

/*
 * One row of «Все дела» (v1.108, the owner's note №112: «каша и хаос… полностью пересобрать»): one person or one car, whatever there is
 * about them — the picture, the name, what is wanted in a line or two, when, and a round tick for what is ticked off here. Several
 * things — their number, a tap unfolds them; one — a tap goes to it (the chat at its message, the job). Every row is built the same.
 */

/** What a fact is, without its time — that stands at the end of the row. */
function factWords(x: Task, day: Day, t: TFunction, lang: Lang): string {
  if (x.kind === 'reply') return x.text ? `«${x.text}»` : t('today.replyVoice');
  if (x.kind === 'answer' || x.kind === 'collect' || x.kind === 'promised') return t(`todo.fact.${x.kind}`);
  if (x.kind === 'booked') return t(x.late ? 'todo.fact.bookedLate' : 'todo.fact.booked');
  if (x.kind === 'returnBy') {
    const i = itemOf(day, x);
    return t('todo.fact.returnBy', { part: i ? itemTitle(i, lang) : '' });
  }
  return taskText(x, day, t, lang);
}

interface When {
  text: string;
  late?: boolean;
  /** Put off («Потом»): when it comes back. */
  off?: boolean;
  /** v1.124: a customer's message the app is about to send itself («Авто»). */
  self?: boolean;
}
/** When a thing is: how long it waits, its time or day, when it comes back; nothing — it is simply of today. */
function whenOf(x: Task, day: Day, now: string, lang: Lang, t: TFunction): When | undefined {
  const today = dubaiDate(now);
  const dayWord = (d: string) => (d === today ? '' : d === shiftDay(today, 1) ? t('todo.tomorrowShort') : formatDate(d).slice(0, 5));
  const moment = (iso: string) => (dubaiDate(iso) === today ? dubaiTime(iso) : dueShort(iso, lang, now));
  const back = backAt(x.key, Date.parse(now));
  if (back) {
    const iso = new Date(back).toISOString();
    return { text: dubaiDate(iso) === today ? dubaiTime(iso) : t('todo.tomorrowShort'), off: true };
  }
  if (leftToApp(day, [x], now).size) return { text: t('wa.auto.mode.self'), self: true };
  switch (x.kind) {
    case 'todo': {
      const own = day.todos.find((y) => y.id === x.todoId);
      const text = own?.at ? moment(own.at) : own?.day ? dayWord(own.day) : '';
      return text ? { text, late: x.late } : undefined;
    }
    case 'reply':
    case 'answer':
    case 'collect':
      return { text: shortDuration(hoursBetween(x.at, now), lang), late: x.late };
    case 'promised':
    case 'booked':
    case 'reminder':
      return { text: moment(x.at), late: x.late };
    case 'returnBy':
    case 'outsource': {
      const text = dayWord(x.at.slice(0, 10));
      return text ? { text, late: x.late } : undefined;
    }
    default:
      return undefined;
  }
}

/** Ticked off here: a thing to do, a reminder — done; an answer, a message to a customer — not needed. A fact (a car standing) — no. */
const tickOf = (x: Task, act: DayActions): (() => void) | undefined =>
  x.kind === 'todo' || x.kind === 'reminder' ? () => act.done(x) : (x.kind === 'reply' && x.chat) || CUSTOMER_KINDS.includes(x.kind) ? () => act.notNeeded(x) : undefined;

function Tick({ label, onTick }: { label: string; onTick: () => void }) {
  return (
    <button type="button" className="day-tick" aria-label={label} onClick={(e) => (e.stopPropagation(), onTick())} data-todo-tick>
      <IconCircle size={26} stroke={1.5} aria-hidden />
      <IconCheck className="day-tick-in" size={15} stroke={3} aria-hidden />
    </button>
  );
}

const WhenWord = ({ when }: { when: When }) => (
  <span className="day-when tnum" data-late={when.late || undefined} data-off={when.off || when.self || undefined}>
    {when.off && <IconClockPause size={13} stroke={2} aria-hidden />}
    {when.self && <IconBolt size={13} stroke={2} aria-hidden />}
    {when.text}
  </span>
);

/** The day's own piles — the debts, the cars to ask about, the messages to customers, the statements: a row each, their customers in it. */
const PILES = ['debts', 'after', 'calls', 'statements'];
interface OneThing {
  key: string;
  x: Task;
  /** Everything it stands for: a customer's debts are one. */
  all: Task[];
  text: string;
  fils?: number;
}
const thingsOf = (s: ZamStory, day: Day, t: TFunction, lang: Lang): OneThing[] =>
  PILES.includes(s.key) ? rowsOf(s, day, t, lang).map((r) => ({ key: r.key, x: r.task, all: r.all, text: r.text, fils: r.fils })) : s.tasks.map((x) => ({ key: x.key, x, all: [x], text: factWords(x, day, t, lang) }));

/** One of a row's several things: its words, when, its tick; a tap goes to it, held (a PC — a right click) — its own menu. */
function Thing({ one: { key, x, text: words, fils }, day, now, lang, act, hide, held }: { one: OneThing; day: Day; now: string; lang: Lang; act: DayActions; hide: (key: string) => void; held: () => boolean }) {
  const { t } = useTranslation();
  const when = whenOf(x, day, now, lang, t);
  const tick = tickOf(x, act);
  return (
    // (its tap is its own: let through, it folded the row under the screen it opened)
    <div className="day-thing" role="button" tabIndex={0} onClick={(e) => (e.stopPropagation(), held() || act.go(x))} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && (e.preventDefault(), act.go(x))} data-day-thing={x.kind} data-thing-key={key}>
      <span className="day-thing-text">{words}</span>
      {/* (a debt put off says so beside its sum) */}
      {(fils === undefined || when?.off) && when && <WhenWord when={when} />}
      {fils !== undefined && <Money fils={fils} fw={600} bare />}
      {tick ? <Tick label={`${t(x.kind === 'todo' || x.kind === 'reminder' ? 'todo.done' : 'today.notNeeded')}: ${words}`} onTick={() => (hide(x.key), tick())} /> : <span className="day-tick" aria-hidden />}
    </div>
  );
}

/** Whose row it is: the car's photo and name, the chat's picture and name, or a symbol and what it is. */
function headOf(s: ZamStory, day: Day, t: TFunction, lang: Lang): { pic: ReactNode; title: string; who?: string } {
  const b = s.orderId ? day.byOrder.get(s.orderId) : undefined;
  const v = b ? b.vehicle : s.orderId ? vehicleOf(day, s) : undefined;
  if (v) return { pic: <CarThumb vehicleId={v.id} {...(b ? { visit: b.order } : {})} w={52} h={40} />, title: carName(v) || t('zam.own.car'), who: whoName(customerOf(day, s)) };
  if (s.chat) {
    const name = waStore().chats.find((c) => c.id === s.chat)?.name || s.who || whoName(customerOf(day, s)) || 'WhatsApp';
    return { pic: <WaAvatar id={s.chat} name={name} group={s.chat.endsWith('@g.us')} size={44} />, title: name };
  }
  const M = s.tasks[0] ? TASK_META[s.tasks[0].kind] : { icon: IconBell };
  const Sign = s.tasks[0]?.kind === 'todo' ? IconChecklist : M.icon;
  const pic = (
    <span className="day-sign" aria-hidden>
      <Sign size={21} stroke={1.8} />
    </span>
  );
  if (PILES.includes(s.key)) {
    // (one customer in it — simply them)
    const c = s.tasks.every((x) => x.customerId === s.tasks[0].customerId) ? whoName(customerOf(day, s.tasks[0])) : '';
    return c ? { pic: <PersonAvatar name={c} company={customerOf(day, s.tasks[0])?.type === 'company'} size={44} />, title: c } : { pic, title: t(`todo.pile.${s.key}`) };
  }
  return { pic, title: s.news[0]?.title || (s.tasks[0] ? factWords(s.tasks[0], day, t, lang) : '') };
}

export interface DayRowProps {
  s: ZamStory;
  day: Day;
  now: string;
  open: boolean;
  onOpen: (key: string | undefined) => void;
  act: DayActions;
  /** The row's own menu: a phone's long press (over the row itself, `el`), a PC's right click. */
  onMenu: (s: ZamStory, at: { x: number; y: number }, el?: HTMLElement) => void;
  /** Out of sight at once — the day read anew says the same a moment later. */
  hide: (key: string) => void;
}

export function DayRow({ s, day, now, open, onOpen, act, onMenu, hide }: DayRowProps) {
  const { t, i18n } = useTranslation();
  const lang: Lang = i18n.language === 'en' ? 'en' : 'ru';
  const desk = useDesk();
  const mark = useRef<HTMLSpanElement>(null);
  // Held on one of its unfolded things — the menu of that thing, not of the whole row.
  const under = useRef<HTMLElement | null>(null);
  const note = (e: { target: EventTarget }) => void (under.current = (e.target as Element).closest<HTMLElement>('[data-thing-key]'));
  const askMenu = (at: { x: number; y: number }) => {
    const one = under.current && things.find((x) => x.key === under.current?.dataset.thingKey);
    onMenu(one ? { ...s, key: one.key, tasks: one.all, ahead: undefined, news: [] } : s, at, (one ? under.current : mark.current?.closest<HTMLElement>('.list-row')) ?? undefined);
  };
  const press = useLongPress(() => askMenu({ x: 0, y: 0 }));
  // Everything about them is shown; what is done with the row is about `s` — what is of today.
  const whole = s.ahead?.length ? { ...s, tasks: [...s.tasks, ...s.ahead] } : s;
  const { pic, title, who } = headOf(whole, day, t, lang);
  const top = s.tasks[0];
  const pile = PILES.includes(s.key);
  const things = thingsOf(whole, day, t, lang);
  const several = things.length > 1;
  // What is wanted: the AI's few words for several things, else the heaviest one's own; a thing with nobody behind it is its own title.
  const own = !s.orderId && !s.chat && !pile;
  const said = several || pile ? wordsOf(s, day, lang, now) : undefined;
  // (a pile's title says what it is: under it — who; the debts — how much)
  const whom = pile && s.key !== 'debts' ? [...new Set(whole.tasks.map((x) => whoName(customerOf(day, x))).filter(Boolean))] : [];
  const wanted = pile ? (!several ? factWords(top, day, t, lang) : whom.length ? whom.slice(0, 3).join(', ') + (whom.length > 3 ? ` +${whom.length - 3}` : '') : said!.head) : s.news[0] ? [s.news[0].title, s.news[0].body].filter(Boolean).join(' · ') : said?.ai ? said.head : (things[0]?.text ?? '');
  // (unfolded, its things say it all: the line keeps its place with how many they are)
  const sub = own ? s.news[0]?.body : several && open ? t('todo.things', { count: things.length }) : [wanted, who && top?.kind !== 'reply' ? who : ''].filter(Boolean).join(' · ');
  const whens = s.tasks.map((x) => whenOf(x, day, now, lang, t));
  // (what goes by itself — said of several only when it is all of them)
  const when = several ? whens.find((w) => w?.late) ?? (whens[0]?.self && !whens.every((w) => w?.self) ? undefined : whens[0]) : whens[0];
  const tick = several ? undefined : s.news.length ? () => act.finish(s) : top && tickOf(top, act);
  const drop = !several && top?.kind === 'todo' && !s.news.length;
  const off = s.tasks.length > 0 && s.tasks.every((x) => !!backAt(x.key, Date.parse(now)));
  // (all of it put off — the debtors reminded this morning, say: nothing more to do with it now)
  const main = several && !off ? act.main(s) : undefined;
  const click = () => {
    if (press.consumeClick()) return;
    if (several) return onOpen(open ? undefined : s.key);
    if (s.news.length && s.orderId) return act.openJob(s.orderId);
    if (top) act.go(top);
  };
  return (
    <ListRow
      handlers={{
        ...press.handlers,
        onTouchStartCapture: note,
        onContextMenuCapture: note,
        ...(desk ? { onContextMenu: (e: React.MouseEvent) => (e.preventDefault(), askMenu({ x: e.clientX, y: e.clientY })) } : {}),
        ...({ 'data-day-row': s.key, 'data-day-kind': s.lead, 'data-open': open || undefined } as object),
      }}
      left={<span className="day-pic">{pic}</span>}
      title={
        <span className="day-title" ref={mark}>
          {title}
        </span>
      }
      titleClamp={own ? 2 : 1}
      subtitle={sub ? <span className="day-sub" data-one={several || undefined}>{keepDots(sub)}</span> : undefined}
      right={
        <span className="day-end">
          {when && <WhenWord when={when} />}
          {several ? (
            <span className="day-count tnum" data-day-count={things.length}>
              {things.length}
              <IconChevronDown size={15} stroke={2.4} aria-hidden />
            </span>
          ) : tick ? (
            <Tick label={`${t(top?.kind === 'reply' || (top && CUSTOMER_KINDS.includes(top.kind)) ? 'today.notNeeded' : 'todo.done')}: ${title}`} onTick={() => (hide(top?.key ?? s.key), tick())} />
          ) : (
            <span className="day-go-sign" aria-hidden>
              <IconChevronRight size={18} stroke={2.2} />
            </span>
          )}
        </span>
      }
      onClick={click}
      {...(canFinish(s) ? { leading: { label: t('todo.done'), icon: IconCheck, color: 'green', onCommit: () => (s.tasks.forEach((x) => hide(x.key)), act.finish(s)) } } : {})}
      {...(drop
        ? { trailing: { label: t('todo.remove'), icon: IconTrash, color: 'red', onCommit: () => (hide(top.key), act.drop(top)) } }
        : off
          ? {}
          : { trailing: { label: t('zam.later'), icon: IconClockPause, color: 'gray', onCommit: () => act.later(s) } })}
      below={
        several ? (
          <Fold open={open}>
            <div className="day-things" data-day-things>
              {things.map((one) => (
                <Thing key={one.key} one={one} day={day} now={now} lang={lang} act={act} hide={hide} held={press.consumeClick} />
              ))}
              {main && !main.ends && (
                <button type="button" className="day-main" onClick={(e) => (e.stopPropagation(), main.run())} data-day-main>
                  {main.label}
                  <IconChevronRight size={17} stroke={2.2} aria-hidden />
                </button>
              )}
            </div>
          </Fold>
        ) : undefined
      }
    />
  );
}
