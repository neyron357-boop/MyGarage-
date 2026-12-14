import { ActionIcon, Group, TextInput } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconArrowBackUp, IconCheck, IconChecklist, IconChevronDown, IconCircle, IconCircleCheckFilled, IconFlagFilled, IconPlayerStopFilled, IconPlus, IconRefresh, IconSettings, IconTrash, IconVolume } from '@tabler/icons-react';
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
import { EmptyState, List, ListRow, PageHeader, undoToast } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { useAction, useLang, useScreenLiveQuery } from '../../ui/hooks';
import { canSpeak, speakParts, type SpeakPart } from '../../ui/speak';
import { useScreen } from '../../ui/stack';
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

/** v1.78: a thing's day and time as said aloud — «в 15:00», «завтра», «понедельник, 15 декабря»; today without a time — nothing. */
function dueSaid(x: Todo, lang: Lang, now: string, t: (k: string, o?: Record<string, unknown>) => string): string {
  const today = dubaiDate(now);
  const day = x.at ? dubaiDate(x.at) : x.day;
  if (!day) return '';
  const time = x.at ? t('todo.speakAt', { time: dubaiTime(x.at) }) : '';
  const when = day === today ? '' : day === shiftDay(today, 1) ? t('todo.tomorrow').toLowerCase() : dayLong(`${day}T12:00:00+04:00`, lang);
  return [when, time].filter(Boolean).join(' ');
}

/**
 * One thing: a round tick (done in a tap, with «Отменить»), its words, where it came from (v1.74 — how many times it was said), its
 * time; an important one outside «Важно» — a flag; a swipe — done or off.
 */
const TodoRow = memo(function TodoRow({ x, now, flag, speaking, onOpen, onTick, onDrop }: { x: Todo; now: string; flag: boolean; speaking?: boolean; onOpen: (x: Todo) => void; onTick: (x: Todo) => void; onDrop: (x: Todo) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const late = !x.doneAt && isLate(x, now);
  const due = dueWord(x, lang, now, t);
  const kind = x.kind === 'promise' || x.kind === 'self' ? t(`todo.kind.${x.kind}`) : '';
  const times = timesSaid(x);
  const sub = [kind, fromLine(x, lang, now), times > 1 ? t('todo.times', { count: times }) : ''].filter(Boolean).join(' · ');
  const fresh = !x.seenAt && x.kind !== 'hand' && !x.doneAt;
  // v1.78: the row being read aloud — marked, and found by the screen to bring it into sight
  const mark = useMemo(() => ({ 'data-todo-row': x.id, 'data-speaking': speaking || undefined }) as HTMLAttributes<HTMLDivElement>, [x.id, speaking]);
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
 * v1.64 — «Дела»: the day's things to do (the owner: «умный to do list дня из сообщений ватсапа… очень качественным»). What the
 * garage's AI found in WhatsApp's messages — asked of the manager, promised by them, written to themselves — and their own typed
 * ones: overdue, today (by its time, then the newest), later, done today. A tick — done; a swipe — done or taken off (each with
 * «Отменить»); a tap — its sheet (words, day and time, the message it came from).
 *
 * v1.74 (the owner: «выделять самые важные от неважных… убирать дубликаты»): of what is to do now — «Важно» first, then «Сегодня»,
 * then «Не срочно» folded; an important thing among others — a flag; a thing said several times — one row, «3 раза».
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
  const sections = useMemo(() => todoSections(todos, now), [todos, now]);
  const [open, setOpen] = useState<{ x?: Todo } | null>(null);
  const [showLater, setShowLater] = useState(true);
  const [showDone, setShowDone] = useState(false);
  // v1.74: «Не срочно» — folded: what can wait is out of the way
  const [showLow, setShowLow] = useState(false);
  const [text, setText] = useState('');
  const field = useRef<HTMLInputElement>(null);
  // v1.78 (the owner's note #56: «озвучки всех задач по порядку, чтобы не тратить время читая их»): what is to do read aloud in
  // the screen's order, the device's own voices (`ui/speak.ts`); the thing being said — marked and brought into sight; `null` — silent.
  const [saying, setSaying] = useState<string | null>(null);
  const hush = useRef<(() => void) | null>(null);
  const screen = useScreen();
  const quiet = () => {
    hush.current?.();
    hush.current = null;
    setSaying(null);
  };
  useEffect(() => () => hush.current?.(), []);
  // the screen stepped under another one (phone) — silent
  const talking = saying !== null;
  useEffect(() => {
    if (!talking || !screen) return;
    const timer = window.setInterval(() => {
      if (!screen.front()) {
        hush.current?.();
        hush.current = null;
        setSaying(null);
      }
    }, 800);
    return () => window.clearInterval(timer);
  }, [talking, screen]);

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

  const toSay = sections.filter((s) => s.key !== 'done');
  /** Everything to do, said: each section's name and count, then its things with their day and time. In the tap — iPhone speaks only so. */
  const sayAll = () => {
    if (talking) return quiet();
    const parts: SpeakPart[] = [];
    const where = new Map<string, TodoSection>();
    for (const { key, list } of toSay) {
      parts.push({ text: t('todo.speakSection', { name: t(`todo.section.${key}`), count: list.length }) });
      for (const x of list) {
        where.set(x.id, key);
        const due = dueSaid(x, lang, now, t);
        parts.push({ id: x.id, text: x.text });
        // its day and time — a part of its own, in the app's language (an English thing's «в 15:00» not by the English voice)
        if (due) parts.push({ id: x.id, text: due });
      }
    }
    if (!parts.length) return;
    haptic('light');
    setSaying('');
    hush.current = speakParts(parts, {
      fallback: lang,
      onPart: (id) => {
        setSaying(id ?? '');
        if (!id) return;
        const k = where.get(id);
        const folded = (k === 'low' && !showLow) || (k === 'later' && !showLater);
        if (k === 'low') setShowLow(true);
        if (k === 'later') setShowLater(true);
        window.setTimeout(() => document.querySelector(`[data-todo-row="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), folded ? 320 : 0);
      },
      onEnd: () => {
        hush.current = null;
        setSaying(null);
      },
    });
  };

  const title = (k: TodoSection, n: number) => (
    <span className="group-title todo-section" data-todo-section={k}>
      {t(`todo.section.${k}`)} <span className="count">{n}</span>
    </span>
  );
  // (an important thing has its flag where it stands among others — not under «Важно», where every one is)
  const rows = (list: Todo[], key: TodoSection) => (
    <List animate>
      {list.map((x) => (
        <TodoRow key={x.id} x={x} now={now} flag={key !== 'top' && key !== 'done' && prioOf(x) === 'high'} speaking={saying === x.id} onOpen={(y) => setOpen({ x: y })} onTick={tick} onDrop={drop} />
      ))}
    </List>
  );
  const folds: Partial<Record<TodoSection, [boolean, (f: (v: boolean) => boolean) => void]>> = { low: [showLow, setShowLow], later: [showLater, setShowLater], done: [showDone, setShowDone] };
  const can = waCan() && aiOn();
  return (
    <>
      <PageHeader
        title={t('todo.title')}
        eyebrow={dayLong(now, lang)}
        right={
          <Group gap="xs" wrap="nowrap">
            {canSpeak() && (toSay.length > 0 || talking) && (
              <ActionIcon variant="default" size={40} radius="xl" aria-label={talking ? t('todo.speakStop') : t('todo.speak')} aria-pressed={talking} onClick={sayAll} data-todo-speak>
                {talking ? <IconPlayerStopFilled size={17} /> : <IconVolume size={21} stroke={1.9} />}
              </ActionIcon>
            )}
            {can && (
              <ActionIcon variant="default" size={40} radius="xl" aria-label={t('todo.check')} loading={busy} onClick={() => void check()} data-todo-check>
                <IconRefresh size={21} stroke={1.9} />
              </ActionIcon>
            )}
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
        {sections.length ? (
          sections.map(({ key, list }) => {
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
          })
        ) : (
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
