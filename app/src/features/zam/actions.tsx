import { Modal } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { dubaiDate } from '../../domain/dates';
import { isAwaitingClient } from '../../domain/items';
import { CUSTOMER_KINDS, type Task } from '../../domain/today';
import { saidOf } from '../../domain/todos';
import type { Customer, Reminder, Todo } from '../../domain/types';
import { chatPath } from '../../domain/whatsapp';
import type { ZamStory } from '../../domain/zam';
import { replyNeededAgain, replyNotNeeded } from '../../services/customerWaiting';
import { customerOf, type Day } from '../../services/day';
import { writtenByHand } from '../../services/remindSelf';
import { remindDebtors } from '../../services/debtRemind';
import { versionPdf } from '../../services/documents';
import { quoteAgain } from '../../services/estimate';
import { quoteReminder } from '../../services/messages';
import { seeNews, unseeNews } from '../../services/news';
import { askServiceNotice, noticeTo } from '../../services/regularService';
import { doneReminder, restoreReminder } from '../../services/reminders';
import { customerWords, markCustomerDone, todayMessageOf, writeAllToday, type TodayMessage } from '../../services/todayBatch';
import { doneTodo, doneTodos, dropTodo, restoreTodo } from '../../services/todos';
import { waCan } from '../../services/whatsapp';
import { UNDO_MS, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';
import { SendDialog, type SendRequest } from '../../ui/SendDialog';
import { laterOf, snooze, unsnooze, type SnoozeFor } from '../../ui/todaySnooze';
import { jumpWhenOpen } from '../../ui/waJump';
import { StatementSheet } from '../money/Statement';
import { ReminderSheet } from '../notify/ReminderSheet';
import { TodoSheet } from '../todo/TodoSheet';

/*
 * What can be done with the day's things (v1.82) — the same for «Зам»'s stories and for the whole list («Все дела»): opened, done,
 * put off, the customer's message ready, the debts reminded of. Everything that takes something out of sight — with «Отменить»;
 * nothing goes to WhatsApp without a tap on «Отправить».
 */

export interface DayActions {
  /** Opens the thing: its job, its chat at its message, its sheet. */
  open: (task: Task) => void;
  /** Where a thing leads (v1.108): one from a chat — the chat at its message, the others — as `open`. */
  go: (task: Task) => void;
  /** A thing to do taken off the list (not done). */
  drop: (task: Task) => void;
  openJob: (orderId: string) => void;
  openChat: (chat: string) => void;
  /** A reminder or a thing to do — done. */
  done: (task: Task) => void;
  /** A customer waiting, a message to a customer — not needed. */
  notNeeded: (task: Task) => void;
  /** Put off — till when is asked (an hour, the evening, tomorrow); `later` — by the hour of the day, without asking. */
  askWhen: (story: ZamStory) => void;
  addTodo: () => void;
  addReminder: () => void;
  /** The customers' messages of these things, all in one go. */
  writeAll: (tasks: Task[]) => void;
  /** The debtors of these things who have a number. */
  debtorsOf: (tasks: Task[]) => string[];
  main: (story: ZamStory) => MainAction;
  /** «Готово» for the whole story — when something in it can be done here. */
  finish: (story: ZamStory) => void;
  /** v1.138: all the things to do of these rows done at once, with one «Отменить». */
  finishAll: (tasks: Task[]) => void;
  later: (story: ZamStory) => void;
  busy: boolean;
  /** Let go and still with their «Отменить» (a customer's message not needed): out of a list's sight. */
  leaving: ReadonlySet<string>;
  /** The sheets these open. */
  node: ReactNode;
}

export interface MainAction {
  label: string;
  run: () => void;
  /** It takes the story off by itself (its leaving is shown). */
  ends?: boolean;
}

const isCustomer = (x: Task) => CUSTOMER_KINDS.includes(x.kind);
const fleetLine = (x: Task) => x.kind === 'service' && !x.vehicleId;
const msgOf = (x: Task) => x.key.split(':').at(-1) ?? '';
const doable = (x: Task) => x.kind === 'todo' || x.kind === 'reminder' || (x.kind === 'reply' && !!x.chat);
const newsKey = (id: string) => `news:${id}`;

/** A story with something to tick off in it: a thing to do, a reminder, an answer not needed, news read. */
export const canFinish = (s: ZamStory) => !['debts', 'calls', 'statements'].includes(s.key) && (s.news.length > 0 || s.tasks.some(doable));

export function useDayActions(day: Day | undefined): DayActions {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { run, busy } = useAction({ exclusive: true });
  // Ticks (done, off the list, not needed) go one beside another: while the debtors' statements were being made they were let fall —
  // though their rows had left already.
  const { run: tick } = useAction();
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(() => new Set());
  const [reminder, setReminder] = useState<{ r?: Reminder } | null>(null);
  const [todo, setTodo] = useState<{ x?: Todo } | null>(null);
  const [send, setSend] = useState<{ request: SendRequest; customer: Customer; onSent: () => void } | null>(null);
  const [stating, setStating] = useState<{ task: Task; chat?: string } | null>(null);
  const [when, setWhen] = useState<ZamStory | null>(null);

  /** Out of the app's hands too (v1.124): put off, not needed — it does not write the customer meanwhile, from whichever device. */
  const mine = (tasks: Task[]) => (day ? writtenByHand(day, tasks, true) : () => undefined);
  const put = (s: ZamStory, how: SnoozeFor) => {
    const keys = keysOf(s);
    const back = mine(s.tasks);
    snooze(keys, how);
    haptic('light');
    undoToast(t(`zam.laterDone.${how}`), t('common.undo'), () => (back(), unsnooze(keys)));
  };

  /** A customer's message, ready (how is the car, a service due, what was declined, tomorrow's booking). */
  const prepare = (task: Task): { customer: Customer; request: SendRequest } | undefined => {
    const w = day && customerWords(day, task);
    return w && { customer: w.customer, request: { text: w.text, template: w.template, lang: w.lang, orderId: task.orderId } };
  };
  const write = (task: Task) => {
    const ready = prepare(task);
    if (ready) setSend({ ...ready, onSent: () => void markCustomerDone(task) });
  };
  const fleetsOf = (tasks: Task[]) => (waCan() && day ? tasks.filter((x) => fleetLine(x) && x.customerId && !!customerOf(day, x) && !!noticeTo(customerOf(day, x)!)) : []);
  const messagesOf = (tasks: Task[]): TodayMessage[] =>
    waCan() && day
      ? tasks
          .filter((x) => isCustomer(x) && !fleetLine(x) && x.kind !== 'statement')
          .flatMap((task) => todayMessageOf(day, task) ?? [])
      : [];
  const writeAll = (tasks: Task[]) =>
    void run(async () => {
      const batch = messagesOf(tasks);
      if (day) writtenByHand(day, batch.map((m) => m.task));
      if (batch.length) await writeAllToday(batch, dubaiDate());
      for (const x of fleetsOf(tasks)) await askServiceNotice(x.customerId, x.vehicleIds);
    });
  const debtorsOf = (tasks: Task[]) =>
    waCan() && day
      ? [...new Set(tasks.filter((x) => x.kind === 'debt').map((x) => x.customerId))].filter((id) => {
          const c = customerOf(day, { customerId: id, orderId: tasks.find((x) => x.customerId === id)?.orderId });
          return !!(c?.whatsapp || c?.phone);
        })
      : [];

  const open = (task: Task) => {
    if (task.kind === 'reminder') return setReminder({ r: day?.reminders.find((r) => r.id === task.reminderId) });
    if (task.kind === 'todo') return setTodo({ x: day?.todos.find((x) => x.id === task.todoId) });
    if (task.kind === 'reply' && task.chat) return navigate(chatPath(task.chat));
    if (task.kind === 'statement') return setStating({ task, chat: day ? customerOf(day, task)?.waGroup?.chat : undefined });
    if (task.kind === 'service' && ((task.count ?? 1) > 1 || !task.vehicleId)) return navigate(`/service?customer=${task.customerId}`);
    if (isCustomer(task)) return write(task);
    // v1.53: a month on account — its works and payment
    if (task.kind === 'debt' && task.month) return navigate(`/money/months?who=${task.customerId}&month=${task.month}`);
    if (task.orderId) navigate(`/orders/${task.orderId}`);
  };
  /** The chat a thing to do came from, at its message. */
  const toMessage = (task: Task) => {
    const x = day?.todos.find((y) => y.id === task.todoId);
    const at = x && saidOf(x).at(-1);
    if (!at) return open(task);
    jumpWhenOpen({ chat: at.chat, id: at.msg, t: at.t });
    navigate(chatPath(at.chat));
  };

  const done = (task: Task) =>
    void tick(async () => {
      if (task.todoId) {
        const was = await doneTodo(task.todoId);
        haptic('success');
        undoToast(t('todo.doneToast'), t('common.undo'), () => void restoreTodo(was));
        return;
      }
      if (!task.reminderId) return;
      const before = await doneReminder(task.reminderId);
      haptic('success');
      undoToast(t('reminder.doneToast'), t('common.undo'), () => void restoreReminder(before));
    });
  const drop = (task: Task) =>
    void tick(async () => {
      if (!task.todoId) return;
      const was = await dropTodo(task.todoId);
      haptic('light');
      undoToast(t('todo.removed'), t('common.undo'), () => void restoreTodo(was));
    });
  const notNeeded = (task: Task) => {
    haptic('light');
    if (task.kind === 'reply') {
      if (!task.chat || !msgOf(task)) return;
      void tick(async () => {
        await replyNotNeeded(task.chat!, msgOf(task));
        undoToast(t('today.dismissed'), t('common.undo'), () => void replyNeededAgain(task.chat!, msgOf(task)));
      });
      return;
    }
    // out of sight at once, written after the toast is gone (v0.99, audit Д24: the mark on a closed job is not taken back)
    const back = mine([task]);
    snooze(task.key, 'hour');
    const still = (on: boolean) =>
      setLeaving((was) => {
        const next = new Set(was);
        if (on) next.add(task.key);
        else next.delete(task.key);
        return next;
      });
    still(true);
    const timer = window.setTimeout(() => void tick(() => markCustomerDone(task)), UNDO_MS);
    undoToast(t('today.dismissed'), t('common.undo'), () => {
      window.clearTimeout(timer);
      back();
      unsnooze(task.key);
      still(false);
    });
  };

  /** Everything of the story that can be done here — done; its facts (a car standing, a quote silent) — till the morning. */
  const finish = (s: ZamStory) =>
    void tick(async () => {
      const back: (() => void)[] = [];
      for (const x of s.tasks.filter(doable)) {
        if (x.kind === 'todo' && x.todoId) {
          const was = await doneTodo(x.todoId);
          back.push(() => void restoreTodo(was));
        } else if (x.kind === 'reminder' && x.reminderId) {
          const was = await doneReminder(x.reminderId);
          back.push(() => void restoreReminder(was));
        } else if (x.kind === 'reply' && x.chat) {
          await replyNotNeeded(x.chat, msgOf(x));
          back.push(() => void replyNeededAgain(x.chat!, msgOf(x)));
        }
      }
      const read = await seeNews(s.news.map((n) => n.key));
      if (read.length) back.push(() => void unseeNews(read));
      const facts = s.tasks.filter((x) => !doable(x)).map((x) => x.key);
      if (facts.length) {
        back.push(mine(s.tasks.filter((x) => !doable(x))));
        snooze(facts, 'tomorrow');
        back.push(() => unsnooze(facts));
      }
      haptic('success');
      undoToast(t('zam.doneToast'), t('common.undo'), () => back.forEach((f) => f()));
    });
  const finishAll = (tasks: Task[]) =>
    void tick(async () => {
      const was = await doneTodos(tasks.flatMap((x) => (x.kind === 'todo' && x.todoId ? [x.todoId] : [])));
      if (!was.length) return;
      haptic('success');
      undoToast(t('todo.allDone', { count: was.length }), t('common.undo'), () => was.forEach((x) => void restoreTodo(x)));
    });
  const keysOf = (s: ZamStory) => [...s.tasks.map((x) => x.key), ...s.news.map((n) => newsKey(n.key))];
  const later = (s: ZamStory) => put(s, laterOf());

  /** The quote's short reminder with its PDF (v0.99, audit С7) — looked at and sent from its sheet; sent — quiet till the morning. */
  const remindQuote = (s: ZamStory): (() => void) | undefined => {
    const b = day?.byOrder.get(s.orderId ?? '');
    const c = b?.customer;
    if (!b || !c || !(c.whatsapp || c.phone)) return undefined;
    const waiting = new Set(b.items.filter(isAwaitingClient).map((i) => i.lastVersionId));
    const v = b.versions.filter((x) => waiting.has(x.id)).at(-1);
    if (!v) return undefined;
    return () =>
      setSend({
        customer: c,
        request: {
          text: quoteReminder({ customer: c, vehicle: b.vehicle, order: b.order, garageName: b.settings.name }, quoteAgain(v, b.items)),
          template: 'estimate',
          lang: v.language,
          orderId: b.order.id,
          pdf: () => versionPdf(v.id),
        },
        onSent: () => snooze(s.tasks.filter((x) => x.kind === 'answer').map((x) => x.key), 'tomorrow'),
      });
  };

  const main = (s: ZamStory): MainAction => {
    const top = s.tasks.find((x) => x.kind === s.lead);
    const toJob = (): MainAction | undefined => (s.orderId ? { label: t('zam.act.job'), run: () => navigate(`/orders/${s.orderId}`) } : undefined);
    const end: MainAction = { label: t('zam.done'), run: () => finish(s), ends: true };
    if (s.key === 'debts') {
      const ids = debtorsOf(s.tasks);
      if (!ids.length) return { label: t('zam.act.debtsOpen'), run: () => navigate('/money?tab=debts') };
      return {
        label: t('zam.act.debts', { count: ids.length }),
        run: () =>
          void run(async () => {
            const n = await remindDebtors(ids, (id) => s.tasks.filter((x) => x.customerId === id).map((x) => x.key));
            if (!n) notifications.show({ color: 'orange', message: t('common.error') });
          }),
      };
    }
    if (s.key === 'calls') {
      const n = messagesOf(s.tasks).length + fleetsOf(s.tasks).length;
      if (n > 1) return { label: t('zam.act.calls', { n }), run: () => writeAll(s.tasks) };
      return { label: t('zam.act.list'), run: () => open(s.tasks[0]) };
    }
    if (s.key === 'statements') return { label: t('zam.act.statement'), run: () => open(s.tasks[0]) };
    if (!top) return toJob() ?? end;
    if (top.kind === 'reply') return { label: t('zam.act.reply'), run: () => open(top) };
    if (top.kind === 'todo') {
      const from = day?.todos.find((x) => x.id === top.todoId)?.from;
      return from && waCan() ? { label: t('zam.act.chat'), run: () => toMessage(top) } : end;
    }
    if (top.kind === 'reminder') return toJob() ?? end;
    if (top.kind === 'answer') {
      const ask = remindQuote(s);
      if (ask) return { label: t('zam.act.remind'), run: ask };
    }
    return toJob() ?? { label: t('zam.act.list'), run: () => open(top) };
  };

  const node = (
    <>
      <SheetFor value={reminder} keyboard={(v) => !v.r}>
        {(v, o) => <ReminderSheet opened={o} onClose={() => setReminder(null)} reminder={v.r} />}
      </SheetFor>
      <SheetFor value={todo} keyboard={(v) => !v.x}>
        {(v, o) => <TodoSheet opened={o} onClose={() => setTodo(null)} todo={v.x ? (day?.todos.find((y) => y.id === v.x!.id) ?? v.x) : undefined} />}
      </SheetFor>
      <SheetFor value={when}>
        {(s, o) => (
          <Modal opened={o} onClose={() => setWhen(null)} title={t('today.snooze')}>
            <div className="chip-row wrap" data-today-snooze-sheet>
              {(['hour', 'evening', 'tomorrow'] as const).map((how) => (
                <button key={how} type="button" className="chip" onClick={() => (setWhen(null), put(s, how))} data-snooze={how}>
                  {t(`today.snoozeFor.${how}`)}
                </button>
              ))}
            </div>
          </Modal>
        )}
      </SheetFor>
      <SheetFor value={stating}>
        {(v, o) => (
          <StatementSheet
            customerId={v.task.customerId}
            opened={o}
            onClose={() => setStating(null)}
            period={{ from: `${v.task.from ?? v.task.month ?? dubaiDate().slice(0, 7)}-01`, to: dubaiDate(), ...(v.task.from ? { whole: `${dubaiDate().slice(0, 7)}-01` } : {}) }}
            {...(v.chat ? { chat: v.chat } : {})}
            onSent={() => void markCustomerDone(v.task)}
          />
        )}
      </SheetFor>
      {send && <SendDialog customer={send.customer} request={send.request} onClose={() => setSend(null)} onSent={send.onSent} />}
    </>
  );

  return {
    open,
    go: (task) => (task.kind === 'todo' && waCan() ? toMessage(task) : open(task)),
    drop,
    openJob: (id) => navigate(`/orders/${id}`),
    openChat: (chat) => navigate(chatPath(chat)),
    done,
    notNeeded,
    askWhen: setWhen,
    addTodo: () => setTodo({}),
    addReminder: () => setReminder({}),
    writeAll,
    debtorsOf,
    main,
    finish,
    finishAll,
    later,
    busy,
    leaving,
    node,
  };
}

/** The old things taken off together, with one «Отменить» for them all. */
export async function dropOld(list: Todo[]): Promise<() => void> {
  const was: Todo[] = [];
  // (v1.86, the AI audit К2: old ones let go together — not the manager's word on each, not counted against the AI)
  for (const x of list) was.push(await dropTodo(x.id, { stale: true }));
  return () => was.forEach((x) => void restoreTodo(x));
}

