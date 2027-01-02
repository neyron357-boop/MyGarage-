import { Button, Group, Modal, Stack, Text, Textarea } from '@mantine/core';
import { IconArrowBackUp, IconBrandWhatsapp, IconCheck, IconFlagFilled, IconTrash } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { dayShort, dubaiDate, dubaiTime, formatDate, nowIso, shiftDay } from '../../domain/dates';
import { cleanTodoText, prioOf, saidOf, timesSaid, todoSays, type TodoPrio } from '../../domain/todos';
import type { Todo } from '../../domain/types';
import { chatPath } from '../../domain/whatsapp';
import { addTodo, doneTodo, dropTodo, restoreTodo, setTodoPrio, undoneTodo, updateTodo, type TodoDue } from '../../services/todos';
import { waCan } from '../../services/whatsapp';
import { undoToast } from '../../ui/components';
import { DateTimeField } from '../../ui/DateFields';
import { haptic } from '../../ui/haptics';
import { useAction, useLang } from '../../ui/hooks';
import { jumpWhenOpen } from '../../ui/waJump';

type When = 'none' | 'today' | 'tomorrow' | 'pick';

/** What a thing's day and time are as the chips say them. */
function whenOf(d: TodoDue, now: string): When {
  if (d.at) return 'pick';
  if (!d.day) return 'none';
  const today = dubaiDate(now);
  return d.day === today ? 'today' : d.day === shiftDay(today, 1) ? 'tomorrow' : 'pick';
}

/** Where a thing came from, as one line: «WhatsApp · Ahmed · 14:20» (another day — its date). */
export function fromLine(x: Todo, lang: 'ru' | 'en', now = nowIso()): string {
  if (!x.from) return '';
  const iso = new Date(x.from.t).toISOString();
  const d = dayShort(iso, now);
  const when = d.word === 'today' ? dubaiTime(iso) : `${d.word === 'yesterday' ? (lang === 'en' ? 'yesterday' : 'вчера') : d.text} ${dubaiTime(iso)}`;
  const who = x.from.who && x.from.name && x.from.who !== x.from.name && x.from.group ? `${x.from.who} · ${x.from.name}` : x.from.who || x.from.name;
  return [who, when].filter(Boolean).join(' · ');
}

/**
 * (A new one's words take the keyboard as it opens: its opener's `SheetFor keyboard` — ui/keyboard.ts, v1.40.5; an opened one's —
 * only by a tap.)
 *
 * v1.64 — one thing to do, new or opened: its words, its day and time (none · today · tomorrow · any day and time), where it
 * came from (a tap — WhatsApp at that message); done or taken off, each with «Отменить».
 *
 * v1.74: how much it matters — «Важно · Обычно · Не срочно» (the manager's word; the AI's is not taken then; to «Не срочно» — with
 * «Отменить», it folds out of sight); said several times — «3 раза», and the tap opens the chat at its latest word.
 */
export function TodoSheet({ opened, onClose, todo }: { opened: boolean; onClose: () => void; todo?: Todo }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const { run, busy } = useAction();
  const [text, setText] = useState('');
  const [due, setDue] = useState<TodoDue>({});
  const [picking, setPicking] = useState(false);
  const [prio, setPrio] = useState<TodoPrio>('normal');
  // v1.169 (№11): its words as this device shows them; left as they are — the record's own stay
  const shown = todo ? todoSays(todo, lang) : '';
  // Each opening starts afresh (a sheet is kept between openings)
  const [was, setWas] = useState(false);
  const [opening, setOpening] = useState('');
  if (opened !== was) {
    setWas(opened);
    if (opened) {
      setOpening(shown);
      setText(shown);
      setDue(todo ? { ...(todo.day ? { day: todo.day } : {}), ...(todo.at ? { at: todo.at } : {}) } : {});
      setPicking(false);
      setPrio(todo ? prioOf(todo) : 'normal');
    }
  }
  const now = nowIso();
  const today = dubaiDate(now);
  const when = whenOf(due, now);
  const retold = !!todo && cleanTodoText(text) !== cleanTodoText(opening);
  const wordsChanged = !todo || retold || (due.day ?? '') !== (todo.day ?? '') || (due.at ?? '') !== (todo.at ?? '');
  const prioChanged = !!todo && prio !== prioOf(todo);
  const changed = wordsChanged || prioChanged;
  const ok = !!cleanTodoText(text);
  // (an opened one set to «Не срочно» folds out of sight on the list — with «Отменить»)
  const toLow = prioChanged && prio === 'low';
  const save = () =>
    ok &&
    run(
      async () => {
        if (todo) {
          if (wordsChanged) await updateTodo(todo.id, { ...(retold ? { text } : {}), due });
          if (prioChanged) await setTodoPrio(todo.id, prio);
        } else await addTodo(text, due, prio);
        haptic('success');
        onClose();
        if (todo && toLow) undoToast(t('todo.prio.low'), t('common.undo'), () => void restoreTodo(todo));
      },
      toLow ? undefined : todo ? 'common.saved' : 'todo.added',
    );
  const done = () =>
    todo &&
    run(async () => {
      const before = todo.doneAt ? await undoneTodo(todo.id) : await doneTodo(todo.id);
      haptic(todo.doneAt ? 'light' : 'success');
      onClose();
      if (!todo.doneAt) undoToast(t('todo.doneToast'), t('common.undo'), () => void restoreTodo(before));
    });
  const remove = () =>
    todo &&
    run(async () => {
      const before = await dropTodo(todo.id);
      haptic('light');
      onClose();
      undoToast(t('todo.removed'), t('common.undo'), () => void restoreTodo(before));
    });
  // (said several times — the chat at its latest word)
  const openChat = () => {
    const last = todo && saidOf(todo).at(-1);
    if (!last) return;
    jumpWhenOpen({ chat: last.chat, id: last.msg, t: last.t });
    onClose();
    navigate(chatPath(last.chat));
  };
  const pickWhen = (w: When) => {
    setPicking(w === 'pick');
    if (w === 'none') setDue({});
    else if (w === 'today') setDue({ day: today });
    else if (w === 'tomorrow') setDue({ day: shiftDay(today, 1) });
  };
  const kindWord = todo && todo.kind !== 'hand' && todo.kind !== 'ask' ? t(`todo.kind.${todo.kind}`) : '';
  const times = todo ? timesSaid(todo) : 1;
  return (
    <Modal opened={opened} onClose={onClose} title={todo ? t('todo.sheet') : t('todo.add')}>
      <Stack gap="md" data-todo-sheet>
        {todo?.from && (
          <button type="button" className="todo-from tap" onClick={openChat} disabled={!waCan()} data-todo-open-chat>
            <span className="row-icon" style={{ background: 'var(--mantine-color-green-6)' }} aria-hidden>
              <IconBrandWhatsapp size={18} stroke={2} />
            </span>
            <span className="todo-from-body">
              <span className="todo-from-who">{fromLine(todo, lang, now)}</span>
              <span className="todo-from-sub">{[kindWord, times > 1 ? t('todo.times', { count: times }) : '', todo.doneBy === 'ai' ? t('todo.doneByAi') : '', waCan() ? t('todo.openChat') : ''].filter(Boolean).join(' · ')}</span>
            </span>
          </button>
        )}
        <Textarea
          aria-label={t('todo.add')}
          placeholder={t('todo.add')}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void save();
            }
          }}
          autosize
          minRows={1}
          maxRows={4}
          maxLength={200}
          enterKeyHint="done"
          {...(todo ? {} : { 'data-autofocus': true })}
          data-todo-text
        />
        <div>
          <div className="chip-row fade-row" role="group" aria-label={t('todo.when')}>
            {(['none', 'today', 'tomorrow', 'pick'] as const).map((w) => (
              <button key={w} type="button" className="chip" data-active={when === w} onClick={() => pickWhen(w)} data-todo-when={w}>
                {w === 'pick' && when === 'pick' && due.day ? (due.at ? `${formatDate(due.day).slice(0, 5)} ${dubaiTime(due.at)}` : formatDate(due.day).slice(0, 5)) : t(`todo.when${w[0].toUpperCase()}${w.slice(1)}`)}
              </button>
            ))}
          </div>
          {(picking || when === 'pick') && (
            <DateTimeField label={undefined} value={due.at ?? (due.day ? `${due.day}T05:00:00.000Z` : undefined)} onChange={(v) => setDue(v ? { day: dubaiDate(v), at: v } : {})} />
          )}
        </div>
        {/* v1.74: how much it matters */}
        <div className="chip-row" role="radiogroup" aria-label={t('todo.prioLabel')}>
          {(['high', 'normal', 'low'] as const).map((p) => (
            <button key={p} type="button" role="radio" aria-checked={prio === p} className="chip" data-active={prio === p} data-prio={p} onClick={() => setPrio(p)} data-todo-prio={p}>
              {p === 'high' && <IconFlagFilled className="todo-flag" size={14} aria-hidden />}
              {t(`todo.prio.${p}`)}
            </button>
          ))}
        </div>
        <Button fullWidth size="md" disabled={!ok || !changed} loading={busy} onClick={() => void save()} data-todo-save>
          {todo ? t('common.save') : t('todo.addLabel')}
        </Button>
        {todo && (
          <Group grow gap="sm">
            <Button variant="light" color={todo.doneAt ? 'gray' : 'green'} leftSection={todo.doneAt ? <IconArrowBackUp size={18} /> : <IconCheck size={18} />} onClick={() => void done()} data-todo-done>
              {todo.doneAt ? t('todo.undone') : t('todo.done')}
            </Button>
            <Button variant="light" color="red" leftSection={<IconTrash size={18} />} onClick={() => void remove()} data-todo-remove>
              {t('todo.remove')}
            </Button>
          </Group>
        )}
        {todo && !todo.from && todo.createdAt.slice(0, 10) < today && (
          <Text size="sm" c="dimmed" ta="center">
            {t('todo.since', { date: formatDate(dubaiDate(todo.createdAt)) })}
          </Text>
        )}
      </Stack>
    </Modal>
  );
}
