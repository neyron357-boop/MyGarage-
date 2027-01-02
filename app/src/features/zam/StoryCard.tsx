import { IconCheck, IconChevronRight, IconCircle, IconClock, IconX } from '@tabler/icons-react';
import { memo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dubaiDate, dubaiTime, hoursBetween, nowIso, shortDuration, whenParts } from '../../domain/dates';
import { keepDots, keepNumbers, keepTogether, NBSP } from '../../domain/nbsp';
import type { Task } from '../../domain/today';
import type { Lang } from '../../domain/types';
import type { ZamStory, ZamWords } from '../../domain/zam';
import { carName, customerOf, vehicleOf, whoName, type Day } from '../../services/day';
import { taskText } from '../../services/taskText';
import { waStore } from '../../services/whatsapp';
import { Money, PersonAvatar, PlateText } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { CarThumb } from '../job/CarCover';
import { WaAvatar } from '../whatsapp/WaParts';
import type { DayActions } from './actions';
import { TASK_META } from './taskMeta';

/** This many things stand under the words; the rest — behind one line. */
const ROWS = 3;

export interface StoryThing {
  key: string;
  task: Task;
  /** Everything the row stands for (a customer's debts are one row). */
  all: Task[];
  text: string;
  /** Debts: one row a customer, their sum. */
  fils?: number;
  late?: boolean;
}

/** The things of a story as rows: none when its words said the only one; debts and letters — a row a customer. */
export function rowsOf(s: ZamStory, day: Day, t: ReturnType<typeof useTranslation>['t'], lang: Lang): StoryThing[] {
  if (s.key === 'debts') {
    const by = new Map<string, StoryThing>();
    for (const x of s.tasks) {
      const was = by.get(x.customerId);
      if (was) (was.all.push(x), (was.fils = (was.fils ?? 0) + (x.amountFils ?? 0)));
      else by.set(x.customerId, { key: x.customerId, task: x, all: [x], text: whoName(customerOf(day, x)) || t('today.someone'), fils: x.amountFils ?? 0, late: x.late });
    }
    return [...by.values()].sort((a, b) => (b.fils ?? 0) - (a.fils ?? 0));
  }
  // v1.169 (№15): the cars that left — which car, whose
  if (s.key === 'after') return s.tasks.map((x) => ({ key: x.key, task: x, all: [x], text: [carName(vehicleOf(day, x)), whoName(customerOf(day, x))].filter(Boolean).map(keepTogether).join(` ·${NBSP}`) || t('zam.own.car') }));
  if (s.key === 'calls' || s.key === 'statements') return s.tasks.map((x) => ({ key: x.key, task: x, all: [x], text: [whoName(customerOf(day, x)), x.kind === 'statement' ? '' : taskText(x, day, t, lang)].filter(Boolean).map(keepTogether).join(` ·${NBSP}`) }));
  if (s.tasks.length + s.news.length < 2) return [];
  return s.tasks.map((x) => ({ key: x.key, task: x, all: [x], text: taskText(x, day, t, lang), late: x.late }));
}

/** When a thing is, at the end of its row: its time today, else nothing (the words say the rest). */
const timeOf = (x: Task) => ((x.kind === 'todo' && x.timed) || x.kind === 'promised' || x.kind === 'booked' || x.kind === 'reminder' ? (dubaiDate(x.at) === dubaiDate() ? dubaiTime(x.at) : whenParts(x.at, 'ru').day.slice(0, 5)) : '');

/** One line of a story: a round tick for what is done here, its symbol for a fact; a tap opens it. */
const StoryRow = memo(function StoryRow({ row, act }: { row: StoryThing; act: DayActions }) {
  const { t } = useTranslation();
  const x = row.task;
  const tick = x.kind === 'todo' || x.kind === 'reminder';
  const M = TASK_META[x.kind];
  return (
    <div className="zam-row" role="button" tabIndex={0} onClick={() => act.open(x)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && (e.preventDefault(), act.open(x))} data-zam-row={x.kind}>
      {tick ? (
        <button type="button" className="zam-tick" aria-label={`${t('todo.done')}: ${row.text}`} onClick={(e) => (e.stopPropagation(), act.done(x))} data-zam-tick>
          <IconCircle size={24} stroke={1.6} aria-hidden />
          <IconCheck className="zam-tick-in" size={14} stroke={3} aria-hidden />
        </button>
      ) : row.fils === undefined ? (
        <span className="zam-row-icon" style={{ color: `var(--mantine-color-${row.late ? 'red' : M.color}-6)` }} aria-hidden>
          <M.icon size={20} stroke={2} />
        </span>
      ) : (
        <PersonAvatar name={row.text} size={28} />
      )}
      <span className="zam-row-text">{keepDots(keepNumbers(row.text))}</span>
      {row.fils !== undefined ? (
        <Money fils={row.fils} fw={600} bare />
      ) : x.kind === 'reply' || x.kind === 'followUp' ? (
        <button type="button" className="zam-row-x" aria-label={t('today.notNeeded')} onClick={(e) => (e.stopPropagation(), act.notNeeded(x))} {...(x.kind === 'reply' ? { 'data-reply-not-needed': true } : { 'data-ask-not-needed': true })}>
          <IconX size={16} aria-hidden />
        </button>
      ) : timeOf(x) ? (
        <span className="zam-row-time tnum" data-late={row.late || undefined}>
          {timeOf(x)}
        </span>
      ) : null}
    </div>
  );
});

/** Whose story it is: the car in its photo, its plate and customer — or the chat's person; a tap opens them. */
function StoryAbout({ s, day, act }: { s: ZamStory; day: Day; act: DayActions }) {
  const { t } = useTranslation();
  const lang = (useTranslation().i18n.language === 'en' ? 'en' : 'ru') as Lang;
  const b = s.orderId ? day.byOrder.get(s.orderId) : undefined;
  const v = b ? b.vehicle : vehicleOf(day, s);
  const top = s.tasks[0];
  const wait = top && ['reply', 'answer', 'collect'].includes(top.kind) ? shortDuration(hoursBetween(top.at), lang) : '';
  if (v && s.orderId) {
    const car = [v.make, v.model].filter(Boolean).join(' ') || t('zam.own.car');
    return (
      <button type="button" className="zam-about" onClick={() => act.openJob(s.orderId!)} data-route={`/orders/${s.orderId}`} data-zam-about>
        <CarThumb vehicleId={v.id} w={66} h={46} />
        <span className="zam-about-body">
          <span className="zam-about-name">{car}</span>
          <span className="zam-about-sub">
            <PlateText plate={v.plate} size="xs" />
            <span>{whoName(customerOf(day, s))}</span>
          </span>
        </span>
        {wait && <Wait late={top.late}>{wait}</Wait>}
        <IconChevronRight size={18} className="zam-chev" aria-hidden />
      </button>
    );
  }
  if (s.chat) {
    const name = waStore().chats.find((c) => c.id === s.chat)?.name || s.who || whoName(customerOf(day, s)) || 'WhatsApp';
    return (
      <button type="button" className="zam-about" onClick={() => act.openChat(s.chat!)} data-route={`/whatsapp/chat/${encodeURIComponent(s.chat)}`} data-zam-about>
        <WaAvatar id={s.chat} name={name} group={s.chat.endsWith('@g.us')} size={44} />
        <span className="zam-about-body">
          <span className="zam-about-name">{name}</span>
          <span className="zam-about-sub">WhatsApp</span>
        </span>
        {wait && <Wait late={top.late}>{wait}</Wait>}
        <IconChevronRight size={18} className="zam-chev" aria-hidden />
      </button>
    );
  }
  return null;
}

const Wait = ({ late, children }: { late: boolean; children: string }) => (
  <span className="zam-wait tnum" data-late={late || undefined}>
    <IconClock size={14} stroke={2.2} aria-hidden />
    {children}
  </span>
);

/** What the assistant says of one person, one car, all the debts (v1.82): the point — large, a sentence or two, and what is behind it. */
export const StoryCard = memo(function StoryCard({ s, words, day, act }: { s: ZamStory; words: ZamWords; day: Day; act: DayActions }) {
  const { t, i18n } = useTranslation();
  const lang: Lang = i18n.language === 'en' ? 'en' : 'ru';
  const [all, setAll] = useState(false);
  const rows = rowsOf(s, day, t, lang);
  const first = rows.slice(0, rows.length === ROWS + 1 ? ROWS + 1 : ROWS);
  const rest = rows.slice(first.length);
  return (
    <div className="zam-say" data-zam-story={s.key} data-lead={s.lead} data-late={s.late || undefined}>
      <h2 className="zam-head">{words.head}</h2>
      <p className="zam-text">{words.say}</p>
      <StoryAbout s={s} day={day} act={act} />
      {rows.length > 0 && (
        <div className="zam-rows">
          {first.map((r) => (
            <StoryRow key={r.key} row={r} act={act} />
          ))}
          {rest.length > 0 && (
            <>
              <Fold open={all}>
                {rest.map((r) => (
                  <StoryRow key={r.key} row={r} act={act} />
                ))}
              </Fold>
              {!all && (
                <button type="button" className="zam-more" onClick={() => setAll(true)} data-zam-more>
                  {t('zam.more', { count: rest.length })}
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
});

/** The part of the day, for the greeting. */
export function partOfDay(now = nowIso()): 'morning' | 'day' | 'evening' {
  const h = Number(dubaiTime(now).slice(0, 2));
  return h < 12 ? 'morning' : h < 17 ? 'day' : 'evening';
}
