import { ActionIcon, Group, TextInput } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconArrowBackUp, IconBell, IconCheck, IconChecklist, IconClockPause, IconChevronDown, IconCircle, IconCircleCheckFilled, IconFlagFilled, IconPlus, IconRefresh, IconSend, IconSettings, IconTrash, IconX } from '@tabler/icons-react';
import { memo, useEffect, useMemo, useRef, useState, type HTMLAttributes } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { dayLong, dubaiDate, dubaiTime, dueShort, formatDate, nowIso, shiftDay } from '../../domain/dates';
import { isLate, prioOf, timesSaid, todoSections, type TodoSection } from '../../domain/todos';
import type { Lang, Todo } from '../../domain/types';
import { aiOn } from '../../services/ai';
import { addTodo, allTodos, doneTodo, dropTodo, restoreTodo, seeTodos, undoneTodo } from '../../services/todos';
import { sweepTodos } from '../../services/todoWatch';
import { waCan } from '../../services/whatsapp';
import { carName, customerOf, vehicleOf, whoName } from '../../services/day';
import { taskText } from '../../services/taskText';
import { lookAtZam } from '../../services/zam';
import { useDayActions } from '../zam/actions';
import { TASK_META } from '../zam/taskMeta';
import { useZam } from '../zam/useZam';
import { keepTogether, NBSP } from '../../domain/nbsp';
import { CUSTOMER_KINDS } from '../../domain/today';
import { EmptyState, List, ListRow, Money, PageHeader, PlateText, undoToast } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { useAction, useLang, useScreenLiveQuery } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';
import { fromLine, TodoSheet } from './TodoSheet';

const NONE: Todo[] = [];

/** A thing's day and time as its row says it: its time today, «Завтра», a date; late — red. */
function dueWord(x: Todo, lang: Lang, now: string, t: (k: string) => string): string {
  const today = dubaiDate(now);
  if (x.at) return dubaiDate(x.at) === today ? dubaiTime(x.at) : dueShort(x.at, lang, now);
  if (!x.day) return '';
  if (x.day === today) return '';
  if (x.day === shiftDay(today, 1)) return t('todo.tomorrow');
  return formatDate(x.day).slice(0, 5);
}

/**
 * One thing: a round tick (done in a tap, with «Отменить»), its words, where it came from (v1.74 — how many times it was said), its
 * time; an important one outside «Важно» — a flag; a swipe — done or off.
 */
const TodoRow = memo(function TodoRow({ x, now, flag, onOpen, onTick, onDrop }: { x: Todo; now: string; flag: boolean; onOpen: (x: Todo) => void; onTick: (x: Todo) => void; onDrop: (x: Todo) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const late = !x.doneAt && isLate(x, now);
  const due = dueWord(x, lang, now, t);
  const kind = x.kind === 'promise' || x.kind === 'self' ? t(`todo.kind.${x.kind}`) : '';
  const times = timesSaid(x);
  const sub = [kind, fromLine(x, lang, now), times > 1 ? t('todo.times', { count: times }) : ''].filter(Boolean).join(' · ');
  const fresh = !x.seenAt && x.kind !== 'hand' && !x.doneAt;
  const mark = useMemo(() => ({ 'data-todo-row': x.id }) as HTMLAttributes<HTMLDivElement>, [x.id]);
  return (
    <ListRow
      handlers={mark}
      left={
        <ActionIcon variant="subtle" color={x.doneAt ? 'green' : 'gray'} size={34} radius="xl" className="todo-tick" aria-label={x.doneAt ? t('todo.undone') : t('todo.done')} aria-pressed={!!x.doneAt} onClick={(e) => (e.stopPropagation(), onTick(x))} data-todo-tick>
          {x.doneAt ? <IconCircleCheckFilled size={26} /> : <IconCircle size={26} stroke={1.6} />}
        </ActionIcon>
      }
      title={x.text}
      subtitle={sub || undefined}
      right={
        due || fresh || flag ? (
          <span className="todo-end">
            {fresh && <span className="todo-new" aria-label={t('todo.fresh')} />}
            {flag && <IconFlagFilled className="todo-flag" size={16} aria-label={t('todo.important')} data-todo-flag />}
            {due && (
              <span className="todo-due tnum" data-late={late || undefined}>
                {due}
              </span>
            )}
          </span>
        ) : undefined
      }
      dim={!!x.doneAt}
      onClick={() => onOpen(x)}
      leading={x.doneAt ? { label: t('todo.undone'), icon: IconArrowBackUp, color: 'gray', onCommit: () => onTick(x) } : { label: t('todo.done'), icon: IconCheck, color: 'green', onCommit: () => onTick(x) }}
      trailing={{ label: t('todo.remove'), icon: IconTrash, color: 'red', onCommit: () => onDrop(x) }}
    />
  );
});

/**
 * v1.82: the day's other things beside them — the jobs' facts, the customers waiting, the reminders, the messages to customers (the
 * bell's sheet before): «Зам» says the few that matter, here is all of it. A tap opens it; a reminder is ticked off, a thing put off,
 * a message not needed taken away — each with «Отменить». Two parts: what is late or due now stands above the things to do; what comes
 * later today and the messages to customers — under those of today.
 */
function DayRows({ part }: { part: 'now' | 'rest' }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { tasks, day } = useZam();
  const act = useDayActions(day);
  if (!day) return null;
  const list = tasks.filter((x) => x.kind !== 'todo');
  const sections = (part === 'now' ? (['now'] as const) : (['today', 'customers'] as const))
    .map((k) => [k, list.filter((x) => (x.late ? 'now' : CUSTOMER_KINDS.includes(x.kind) ? 'customers' : 'today') === k)] as const)
    .filter(([, l]) => l.length);
  return (
    <>
      {sections.map(([k, l]) => {
        const batch = k === 'customers' ? act.batchOf(l) : 0;
        return (
          <div key={k} data-today-section={k}>
            <span className="group-title todo-section">
              {t(`today.section.${k}`)} <span className="count">{l.length}</span>
            </span>
            {batch > 1 && (
              <button type="button" className="today-add today-batch" onClick={() => act.writeAll(l)} data-today-batch>
                <IconSend size={18} stroke={2.2} aria-hidden />
                {t('today.writeAll', { n: batch })}
              </button>
            )}
            <List animate>
              {l.map((x) => {
                const M = TASK_META[x.kind];
                const v = vehicleOf(day, x);
                const customer = CUSTOMER_KINDS.includes(x.kind);
                const title = taskText(x, day, t, lang);
                // (a company's cars due: its name is in the line already)
                const who = whoName(customerOf(day, x));
                const sub = x.kind === 'reply' ? (x.text ? `«${x.text}»` : t('today.replyVoice')) : [carName(v), title.includes(who) ? '' : who].filter(Boolean).map(keepTogether).join(` ·${NBSP}`);
                return (
                  <ListRow
                    key={x.key}
                    left={
                      <span className="row-icon" style={{ background: `var(--mantine-color-${x.late ? 'red' : M.color}-6)` }} aria-hidden>
                        <M.icon size={18} stroke={2.2} />
                      </span>
                    }
                    title={title}
                    subtitle={
                      v && x.kind !== 'reply' ? (
                        <span className="day-sub">
                          <PlateText plate={v.plate} size="xs" /> {sub}
                        </span>
                      ) : (
                        sub || undefined
                      )
                    }
                    right={
                      <span className="todo-end" data-day-kind={x.kind}>
                        {x.amountFils && x.kind === 'debt' ? <Money fils={x.amountFils} fw={600} /> : null}
                        {x.kind === 'reminder' ? (
                          <ActionIcon variant="light" color="green" size={34} radius="xl" aria-label={t('reminder.done')} onClick={(e) => (e.stopPropagation(), act.done(x))} data-reminder-tick>
                            <IconCheck size={18} stroke={2.6} />
                          </ActionIcon>
                        ) : x.kind === 'reply' || customer ? (
                          <ActionIcon variant="subtle" color="gray" size={34} radius="xl" aria-label={t('today.notNeeded')} onClick={(e) => (e.stopPropagation(), act.notNeeded(x))} {...(x.kind === 'reply' ? { 'data-reply-not-needed': '' } : { 'data-not-needed': '' })}>
                            <IconX size={17} />
                          </ActionIcon>
                        ) : (
                          <ActionIcon variant="subtle" color="gray" size={34} radius="xl" aria-label={t('today.snooze')} onClick={(e) => (e.stopPropagation(), act.askWhen(x))} data-today-snooze>
                            <IconClockPause size={18} />
                          </ActionIcon>
                        )}
                      </span>
                    }
                    onClick={() => act.open(x)}
                  />
                );
              })}
            </List>
          </div>
        );
      })}
      {part === 'rest' && (
        <button type="button" className="today-add" onClick={act.addReminder} data-today-remind>
          <IconPlus size={18} stroke={2.4} aria-hidden />
          {t('reminder.add')}
        </button>
      )}
      {act.node}
    </>
  );
}

/**
 * v1.64 — «Дела»: the day's things to do (the owner: «умный to do list дня из сообщений ватсапа… очень качественным»). What the
 * garage's AI found in WhatsApp's messages — asked of the manager, promised by them, written to themselves — and their own typed
 * ones: overdue, today (by its time, then the newest), later, done today. A tick — done; a swipe — done or taken off (each with
 * «Отменить»); a tap — its sheet (words, day and time, the message it came from).
 *
 * v1.74 (the owner: «выделять самые важные от неважных… убирать дубликаты»): of what is to do now — «Важно» first, then «Сегодня»,
 * then «Не срочно» folded; an important thing among others — a flag; a thing said several times — one row, «3 раза».
 *
 * v1.82: behind «Зам» — «Все дела»: the whole of the day, for when one wants to see all of it (the voice moved to «Зам»).
 */
export function TodoPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const { run, busy } = useAction();
  const todos = useScreenLiveQuery(() => allTodos(), []) ?? NONE;
  // the time goes on: a thing's time passing makes it late without a write
  const [now, setNow] = useState(nowIso);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(nowIso()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => lookAtZam(), []);
  const sections = useMemo(() => todoSections(todos, now), [todos, now]);
  const soon = sections.filter((s) => ['late', 'top', 'today'].includes(s.key));
  const rest = sections.filter((s) => !soon.includes(s));
  const [open, setOpen] = useState<{ x?: Todo } | null>(null);
  const [showLater, setShowLater] = useState(true);
  const [showDone, setShowDone] = useState(false);
  // v1.74: «Не срочно» — folded: what can wait is out of the way
  const [showLow, setShowLow] = useState(false);
  const [text, setText] = useState('');
  const field = useRef<HTMLInputElement>(null);
  // the new ones are marked a moment, then they are «seen» (on every device)
  const fresh = todos.filter((x) => !x.seenAt && x.kind !== 'hand' && !x.doneAt && !x.goneAt).map((x) => x.id);
  const freshKey = fresh.join('|');
  useEffect(() => {
    if (!freshKey) return;
    const timer = window.setTimeout(() => void seeTodos(freshKey.split('|')), 2500);
    return () => window.clearTimeout(timer);
  }, [freshKey]);

  const add = () =>
    text.trim() &&
    run(async () => {
      await addTodo(text);
      setText('');
      haptic('success');
      field.current?.focus();
    });
  const tick = (x: Todo) =>
    void run(async () => {
      if (x.doneAt) {
        await undoneTodo(x.id);
        haptic('light');
        return;
      }
      const before = await doneTodo(x.id);
      haptic('success');
      undoToast(t('todo.doneToast'), t('common.undo'), () => void restoreTodo(before));
    });
  const drop = (x: Todo) =>
    void run(async () => {
      const before = await dropTodo(x.id);
      haptic('light');
      undoToast(t('todo.removed'), t('common.undo'), () => void restoreTodo(before));
    });
  const check = () =>
    run(async () => {
      const n = await sweepTodos({ now: true });
      notifications.show({ message: n ? t('todo.checked', { count: n }) : t('todo.checkedNone') });
    });

  const title = (k: TodoSection, n: number) => (
    <span className="group-title todo-section" data-todo-section={k}>
      {t(`todo.section.${k}`)} <span className="count">{n}</span>
    </span>
  );
  // (an important thing has its flag where it stands among others — not under «Важно», where every one is)
  const rows = (list: Todo[], key: TodoSection) => (
    <List animate>
      {list.map((x) => (
        <TodoRow key={x.id} x={x} now={now} flag={key !== 'top' && key !== 'done' && prioOf(x) === 'high'} onOpen={(y) => setOpen({ x: y })} onTick={tick} onDrop={drop} />
      ))}
    </List>
  );
  const folds: Partial<Record<TodoSection, [boolean, (f: (v: boolean) => boolean) => void]>> = { low: [showLow, setShowLow], later: [showLater, setShowLater], done: [showDone, setShowDone] };
  const block = ({ key, list }: { key: TodoSection; list: Todo[] }) => {
    const fold = folds[key];
    return fold ? (
      <div key={key}>
        <button type="button" className="todo-fold-head" onClick={() => fold[1]((v) => !v)} aria-expanded={fold[0]} data-todo-fold={key}>
          {title(key, list.length)}
          <IconChevronDown className="todo-chev" size={18} stroke={2.2} aria-hidden />
        </button>
        <Fold open={fold[0]}>{rows(list, key)}</Fold>
      </div>
    ) : (
      <div key={key}>
        {title(key, list.length)}
        {rows(list, key)}
      </div>
    );
  };
  const can = waCan() && aiOn();
  const others = useZam().tasks.filter((x) => x.kind !== 'todo').length;
  return (
    <>
      <PageHeader
        title={t('todo.all')}
        back="/todo"
        eyebrow={dayLong(now, lang)}
        right={
          <Group gap="xs" wrap="nowrap">
            {can && (
              <ActionIcon variant="default" size={40} radius="xl" aria-label={t('todo.check')} loading={busy} onClick={() => void check()} data-todo-check>
                <IconRefresh size={21} stroke={1.9} />
              </ActionIcon>
            )}
            <ActionIcon variant="default" size={40} radius="xl" aria-label={t('notify.title')} data-route="/notify" onClick={() => navigate('/notify')} data-todo-notify>
              <IconBell size={21} stroke={1.9} />
            </ActionIcon>
            <ActionIcon variant="default" size={40} radius="xl" aria-label={t('todo.settings')} data-route="/whatsapp/auto" onClick={() => navigate('/whatsapp/auto')} data-todo-settings>
              <IconSettings size={21} stroke={1.9} />
            </ActionIcon>
          </Group>
        }
      />
      <div className="todo-page" data-todo-page>
        <TextInput
          ref={field}
          className="todo-add"
          aria-label={t('todo.addLabel')}
          placeholder={t('todo.add')}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void add();
            }
          }}
          leftSection={<IconPlus size={20} stroke={2.2} />}
          rightSection={
            text.trim() ? (
              <ActionIcon variant="filled" size={30} radius="xl" aria-label={t('todo.addLabel')} onClick={() => void add()} data-todo-add>
                <IconCheck size={18} stroke={2.6} />
              </ActionIcon>
            ) : undefined
          }
          enterKeyHint="done"
          autoComplete="off"
          maxLength={200}
          data-todo-field
        />
        <DayRows part="now" />
        {soon.map(block)}
        <DayRows part="rest" />
        {rest.map(block)}
        {!sections.length && !others && (
          <EmptyState icon={IconChecklist} title={t('todo.none')}>
            {can ? t('todo.noneNote') : waCan() ? t('todo.noAi') : undefined}
          </EmptyState>
        )}
      </div>
      <SheetFor value={open} keyboard={(v) => !v.x}>
        {(v, o) => <TodoSheet opened={o} onClose={() => setOpen(null)} todo={v.x ? (todos.find((y) => y.id === v.x!.id) ?? v.x) : undefined} />}
      </SheetFor>
    </>
  );
}
