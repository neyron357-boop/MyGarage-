import { ActionIcon, Group, Menu } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconAlarm, IconBell, IconCheck, IconChecklist, IconChecks, IconChevronDown, IconCircleCheckFilled, IconClockPause, IconDots, IconEraser, IconMessages, IconPencil, IconPlus, IconRefresh, IconSettings, IconTrash } from '@tabler/icons-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { dubaiDate, dubaiTime, nowIso } from '../../domain/dates';
import { todoSays } from '../../domain/todos';
import type { Todo } from '../../domain/types';
import { oldTodos, sessionDeck, wholeList, type ZamStory } from '../../domain/zam';
import { aiOn } from '../../services/ai';
import { doneToday, seeTodos, undoneTodo } from '../../services/todos';
import { sweepTodos } from '../../services/todoWatch';
import { waCan } from '../../services/whatsapp';
import { lookAtZam } from '../../services/zam';
import { EmptyState, List, ListRow, PageHeader, undoToast } from '../../ui/components';
import { DeskMenu, useDesk, type DeskMenuItem } from '../../ui/desk';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { useAction, useLang, useScreenLiveQuery } from '../../ui/hooks';
import { backAt } from '../../ui/todaySnooze';
import { FocusMenu } from '../whatsapp/FocusMenu';
import { canFinish, dropOld, useDayActions } from '../zam/actions';
import { useZam } from '../zam/useZam';
import { DayRow } from './DayRow';

/** «Подождёт» shows this many; the rest — behind one line. */
const WAIT_ROWS = 6;
const NONE: Todo[] = [];

/** One done today: a filled tick (a tap — back to do), its words, when. */
const DoneRow = memo(function DoneRow({ x, onBack }: { x: Todo; onBack: (x: Todo) => void }) {
  const { t } = useTranslation();
  const text = todoSays(x, useLang());
  return (
    <ListRow
      left={
        <span className="day-pic" data-tick>
          <button type="button" className="day-tick" data-done aria-label={`${t('todo.undone')}: ${text}`} onClick={() => onBack(x)} data-todo-tick>
            <IconCircleCheckFilled size={26} aria-hidden />
          </button>
        </span>
      }
      title={text}
      titleClamp={2}
      subtitle={[x.from?.who || x.from?.name, x.doneBy === 'ai' ? t('todo.doneByAi') : ''].filter(Boolean).join(' · ') || undefined}
      right={
        <span className="day-end">
          <span className="day-when tnum">{dubaiTime(x.doneAt!)}</span>
        </span>
      }
      dim
    />
  );
});

/**
 * «Все дела» (v1.64; v1.108 — made anew, the owner's note №112: «в этом модуле каша и хаос. тошнит от таких информаций. полностью
 * пересобрать»). Until then: a field, then up to nine sections — «Сейчас», «Просрочено», «Важно», «Сегодня», «Позже сегодня», «Клиентам»,
 * «Не срочно», «Позже», «Сделано» — of two kinds of rows, five things of one person in five places. Now: one row a person or a car,
 * one kind of row (DayRow.tsx), two short groups — «Сейчас» (what «Зам» tells) and «Подождёт» — and what is done today folded at the end.
 * A new thing — «＋», the rest of what the page can do — «⋯».
 *
 * What stands on the list is decided in domain/zam.ts (`wholeList`), read once for «Зам» and here (services/zam.ts).
 */
export function TodoPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const desk = useDesk();
  const { run, busy } = useAction();
  const z = useZam();
  const { day } = z;
  const act = useDayActions(day);
  const done = useScreenLiveQuery(() => doneToday(), []) ?? NONE;

  // What is told is settled when the day has been read anew (a moment after the screen is opened) — then a row dealt with leaves and
  // none comes from «Подождёт» in its place.
  const [read, setRead] = useState(false);
  useEffect(() => lookAtZam(() => setRead(true)), []);
  const order = useRef<string[]>();
  const list = useMemo(() => {
    if (!z.ready) return { now: [] as ZamStory[], wait: [] as ZamStory[] };
    const r = sessionDeck(read ? order.current : undefined, z.stories);
    order.current = read ? r.order : undefined;
    return wholeList(z.stories, z.later, r.order);
  }, [z.ready, z.stories, z.later, read]);

  // Ticked off — out of sight at once; the day read after that says the same (or, taken back, says it again).
  const [hidden, setHidden] = useState<Map<string, number>>(() => new Map());
  const hide = useCallback((key: string) => setHidden((m) => new Map(m).set(key, Date.now())), []);
  useEffect(() => {
    const at = Date.parse(z.now);
    setHidden((m) => {
      const left = [...m].filter(([, t0]) => t0 > at - 60);
      return left.length === m.size ? m : new Map(left);
    });
  }, [z.now, z.tasks, z.later]);
  // (a message to a customer let go is written so once its «Отменить» is gone — until then it is out of sight too: `act.leaving`)
  const gone = (key: string) => hidden.has(key) || act.leaving.has(key);
  const visible = (stories: ZamStory[]) =>
    hidden.size + act.leaving.size
      ? stories.flatMap((s) => {
          if (gone(s.key)) return [];
          const tasks = s.tasks.filter((x) => !gone(x.key));
          const ahead = s.ahead?.filter((x) => !gone(x.key));
          if (tasks.length === s.tasks.length && ahead?.length === s.ahead?.length) return [s];
          if (tasks.length || s.news.length) return [{ ...s, tasks, ahead }];
          // today's dealt with — what is of another day stays in its row
          return ahead?.length ? [{ ...s, tasks: ahead, ahead: undefined }] : [];
        })
      : stories;
  const now = visible(list.now);
  const wait = visible(list.wait);

  const [open, setOpen] = useState<string>();
  const [allWait, setAllWait] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const [menu, setMenu] = useState<{ s: ZamStory; at: { x: number; y: number }; el?: HTMLElement } | null>(null);
  const onMenu = useCallback((s: ZamStory, at: { x: number; y: number }, el?: HTMLElement) => setMenu({ s, at, el }), []);

  // The new ones are looked at now (on every device): the menu counts them no longer.
  const freshKey = (day?.todos ?? NONE).filter((x) => !x.seenAt && x.kind !== 'hand').map((x) => x.id).join('|');
  useEffect(() => {
    if (!freshKey) return;
    const timer = window.setTimeout(() => void seeTodos(freshKey.split('|')), 2500);
    return () => window.clearTimeout(timer);
  }, [freshKey]);

  const old = useMemo(() => (day ? oldTodos(day.todos, nowIso()) : []), [day]);
  const clearOld = () =>
    void run(async () => {
      const n = old.length;
      const back = await dropOld(old);
      haptic('success');
      undoToast(t('zam.oldDone', { count: n }), t('common.undo'), back);
    });
  const check = () =>
    void run(async () => {
      const n = await sweepTodos({ now: true });
      notifications.show({ message: n ? t('todo.checked', { count: n }) : t('todo.checkedNone') });
    });
  const back = (x: Todo) =>
    void run(async () => {
      await undoneTodo(x.id);
      haptic('light');
    });

  /** What can be done with a row, held or right-clicked. */
  const menuOf = (s: ZamStory): DeskMenuItem[] => {
    const one = s.tasks.length === 1 && !s.news.length ? s.tasks[0] : undefined;
    const putOff = s.tasks.length > 0 && s.tasks.every((x) => !!backAt(x.key));
    return [
      ...(s.orderId ? [{ key: 'job', label: t('zam.act.job'), icon: IconChecklist, leaves: true, onClick: () => act.openJob(s.orderId!) }] : []),
      ...(s.chat && waCan() ? [{ key: 'chat', label: t('zam.act.chat'), icon: IconMessages, leaves: true, onClick: () => (one ? act.go(one) : act.openChat(s.chat!)) }] : []),
      ...(canFinish(s) ? [{ key: 'done', label: t('todo.done'), icon: IconCheck, onClick: () => (s.tasks.forEach((x) => hide(x.key)), act.finish(s)) }] : []),
      ...(putOff ? [] : [{ key: 'later', label: t('zam.later'), icon: IconClockPause, onClick: () => act.askWhen(s) }]),
      ...(one?.kind === 'todo' || one?.kind === 'reminder' ? [{ key: 'edit', label: t('common.edit'), icon: IconPencil, onClick: () => act.open(one) }] : []),
      ...(one?.kind === 'todo' ? [{ key: 'remove', label: t('todo.remove'), icon: IconTrash, color: 'red', onClick: () => (hide(one.key), act.drop(one)) }] : []),
    ];
  };

  const can = waCan() && aiOn();
  const rows = (stories: ZamStory[]) => (
    <List animate className="day-list">
      {day && stories.map((s) => <DayRow key={s.key} s={s} day={day} now={z.now} open={open === s.key} onOpen={setOpen} act={act} onMenu={onMenu} hide={hide} />)}
    </List>
  );
  // v1.138: ticked in a row anyway — the chats' things of these rows, today's (not the job's facts, not answers owed) in one tap.
  // (put off, or of another day — they come back at their time, not ticked with the rest)
  const today = dubaiDate(z.now);
  const ahead = new Set((day?.todos ?? NONE).filter((x) => x.day && x.day > today).map((x) => x.id));
  const todosOf = (stories: ZamStory[]) => stories.flatMap((s) => s.tasks.filter((x) => x.kind === 'todo' && !backAt(x.key) && !(x.todoId && ahead.has(x.todoId))));
  const group = (key: 'now' | 'wait', n: number, all: ZamStory[], body: ReactNode) => {
    const things = todosOf(all);
    return (
      <section data-day-group={key}>
        <div className="day-group-head">
          <div className="group-title">
            {t(`todo.group.${key}`)} <span className="count">{n}</span>
          </div>
          {things.length > 2 && (
            <button type="button" className="day-all-done tap" onClick={() => (things.forEach((x) => hide(x.key)), act.finishAll(things))} data-day-done-all={things.length}>
              <IconChecks size={18} stroke={2} aria-hidden />
              {t('todo.doneAll', { n: things.length })}
            </button>
          )}
        </div>
        {body}
      </section>
    );
  };
  const few = allWait || wait.length <= WAIT_ROWS + 1 ? wait : wait.slice(0, WAIT_ROWS);
  return (
    <>
      <PageHeader
        title={t('todo.all')}
        back="/todo"
        right={
          <Group gap="xs" wrap="nowrap">
            <ActionIcon variant="default" size={40} radius="xl" aria-label={t('todo.addLabel')} onClick={act.addTodo} data-todo-add>
              <IconPlus size={22} stroke={2} />
            </ActionIcon>
            <Menu position="bottom-end" width={248} shadow="md" radius="lg">
              <Menu.Target>
                <ActionIcon variant="default" size={40} radius="xl" aria-label={t('nav.more')} loading={busy} data-day-more>
                  <IconDots size={22} stroke={2} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown>
                {can && (
                  <Menu.Item leftSection={<IconRefresh size={20} stroke={1.9} />} onClick={check} data-todo-check>
                    {t('todo.check')}
                  </Menu.Item>
                )}
                {old.length > 2 && (
                  <Menu.Item leftSection={<IconEraser size={20} stroke={1.9} />} onClick={clearOld} data-todo-old>
                    {t('zam.old', { count: old.length })}
                  </Menu.Item>
                )}
                <Menu.Item leftSection={<IconAlarm size={20} stroke={1.9} />} onClick={act.addReminder} data-today-remind>
                  {t('reminder.add')}
                </Menu.Item>
                <Menu.Item leftSection={<IconBell size={20} stroke={1.9} />} onClick={() => navigate('/notify')} data-todo-notify>
                  {t('notify.title')}
                </Menu.Item>
                <Menu.Item leftSection={<IconSettings size={20} stroke={1.9} />} onClick={() => navigate('/whatsapp/auto?tab=read')} data-todo-settings>
                  {t('todo.settings')}
                </Menu.Item>
              </Menu.Dropdown>
            </Menu>
          </Group>
        }
      />
      <div className="day-page" data-todo-page data-two={(now.length > 0 && wait.length > 0) || undefined}>
        {now.length > 0 && group('now', now.length, now, rows(now))}
        {(wait.length > 0 || done.length > 0) && (
          <div className="day-rest">
            {wait.length > 0 &&
              group(
                'wait',
                wait.length,
                few,
                <>
                  {rows(few)}
                  {few.length < wait.length && (
                    <button type="button" className="day-all" onClick={() => setAllWait(true)} data-day-all>
                      {t('zam.more', { count: wait.length - few.length })}
                    </button>
                  )}
                </>,
              )}
            {done.length > 0 && (
              <section data-day-group="done">
                <button type="button" className="day-fold" onClick={() => setShowDone((v) => !v)} aria-expanded={showDone} data-todo-fold="done">
                  {t('todo.group.done')} <span className="count">{done.length}</span>
                  <IconChevronDown size={18} stroke={2.2} aria-hidden />
                </button>
                <Fold open={showDone}>
                  <List animate className="day-list">
                    {showDone && done.map((x) => <DoneRow key={x.id} x={x} onBack={back} />)}
                  </List>
                </Fold>
              </section>
            )}
          </div>
        )}
        {z.ready && !now.length && !wait.length && (
          <EmptyState icon={IconChecklist} title={t('todo.none')}>
            {can ? t('todo.noneNote') : waCan() ? t('todo.noAi') : undefined}
          </EmptyState>
        )}
      </div>
      {menu?.el && !desk && <FocusMenu key={menu.s.key} el={menu.el} row={menu.el.matches('.day-thing') ? 'day-list day-lift' : 'day-list'} items={menuOf(menu.s)} onClose={() => setMenu(null)} />}
      {desk && <DeskMenu at={menu ? menu.at : null} items={menu ? menuOf(menu.s) : []} onClose={() => setMenu(null)} />}
      {act.node}
    </>
  );
}
