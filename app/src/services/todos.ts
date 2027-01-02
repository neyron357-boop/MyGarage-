import { db, uid } from '../db/db';
import { dubaiDate, nowIso } from '../domain/dates';
import { asksPartsPrice, cleanTodoText, isOpen, mergedTwin, saidAgain, twinsOf, type TakenTodos, type TodoPrio } from '../domain/todos';
import type { Todo } from '../domain/types';
import { aiTrust } from './aiTrust';
import { AppError } from './errors';

/*
 * v1.64 — the day's things to do (domain/todos.ts): written only here. The AI's from WhatsApp come through `keepFound`
 * (services/todoWatch.ts); the manager's own by hand — `addTodo`. Done, taken off, changed — each with what it was, for
 * «Отменить». A thing taken off stays (`goneAt`) so the same message never brings it back.
 */

/** Every thing kept (a few hundred at most — the done and the taken off of the last weeks). */
export async function allTodos(): Promise<Todo[]> {
  return db.todos.toArray();
}

/** What was done today, the latest first («Все дела», folded at its end). */
export async function doneToday(now = nowIso()): Promise<Todo[]> {
  const today = dubaiDate(now);
  return (await db.todos.toArray()).filter((x) => x.doneAt && !x.goneAt && dubaiDate(x.doneAt) === today).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!));
}

/** Those still to do. */
export async function openTodos(): Promise<Todo[]> {
  return (await db.todos.toArray()).filter(isOpen);
}

/** A chat's own things (open, done, taken off) — the AI is given the open ones; none is written twice. */
export async function chatTodos(chat: string): Promise<Todo[]> {
  return db.todos.where('from.chat').equals(chat).toArray();
}

export interface TodoDue {
  day?: string;
  at?: string;
}

/** A thing typed by hand (its day and time — when picked; v1.74 — how much it matters, when said). */
export async function addTodo(text: string, due: TodoDue = {}, prio: TodoPrio = 'normal'): Promise<Todo> {
  const words = cleanTodoText(text);
  if (!words) throw new AppError('err.titleRequired');
  const now = nowIso();
  const t: Todo = { id: uid(), text: words, ...dueOnly(due), kind: 'hand', ...(prio !== 'normal' ? { prio, prioBy: 'hand' as const } : {}), seenAt: now, createdAt: now };
  await db.todos.add(t);
  return t;
}

const dueOnly = (d: TodoDue): TodoDue => (d.at ? { day: d.day ?? dubaiDate(d.at), at: new Date(d.at).toISOString() } : d.day ? { day: d.day } : {});

/** Its words and its day and time (none — today's). The AI's words changed by hand — counted (v1.48). Returns what it was. */
export async function updateTodo(id: string, patch: { text?: string } & { due?: TodoDue }): Promise<Todo> {
  const cur = await db.todos.get(id);
  if (!cur) throw new AppError('err.notFound');
  const text = patch.text === undefined ? cur.text : cleanTodoText(patch.text);
  if (!text) throw new AppError('err.titleRequired');
  const next: Todo = { ...cur, text, updatedAt: nowIso() };
  // v1.169 (№11): written anew by hand — as typed, in every language
  if (text !== cur.text) {
    next.typed = true;
    delete next.other;
  }
  if (patch.due) {
    delete next.day;
    delete next.at;
    Object.assign(next, dueOnly(patch.due));
  }
  await db.todos.put(next);
  if (cur.kind !== 'hand' && text !== cur.text) aiTrust('todo', 'edited');
  return cur;
}

/** Done (by hand). Returns what it was, for «Отменить». */
export async function doneTodo(id: string): Promise<Todo> {
  const cur = await db.todos.get(id);
  if (!cur) throw new AppError('err.notFound');
  const now = nowIso();
  await db.todos.put({ ...cur, doneAt: now, doneBy: 'hand', seenAt: cur.seenAt ?? now, updatedAt: now });
  // v1.86 (the AI audit К2): the AI's thing done by the manager — it was right (counted by what the person did, not when it was written)
  if (cur.kind !== 'hand' && !cur.doneAt) aiTrust('todo', 'taken');
  return cur;
}

/**
 * v1.138 (the audit of 30/12, №4: five things of six are ticked in a row, three to forty-six at once): these done together. Returns what
 * they were, for «Отменить». Not his word on each — the AI's trust is not counted.
 */
export async function doneTodos(ids: string[]): Promise<Todo[]> {
  const now = nowIso();
  return db.transaction('rw', db.todos, async () => {
    const was = (await db.todos.bulkGet(ids)).filter((x): x is Todo => !!x && isOpen(x));
    await db.todos.bulkPut(was.map((x) => ({ ...x, doneAt: now, doneBy: 'hand' as const, seenAt: x.seenAt ?? now, updatedAt: now })));
    return was;
  });
}

/** Not done after all (one the AI marked done too — a later message misread). */
export async function undoneTodo(id: string): Promise<Todo> {
  const cur = await db.todos.get(id);
  if (!cur) throw new AppError('err.notFound');
  const next: Todo = { ...cur, updatedAt: nowIso() };
  delete next.doneAt;
  delete next.doneBy;
  await db.todos.put(next);
  if (cur.doneBy === 'ai') aiTrust('todo', 'undone');
  return cur;
}

/**
 * Taken off — not needed. One the AI found — counted as turned down (v1.48). Returns what it was, for «Отменить». v1.86 (the AI audit
 * К2): `stale` — taken off as old with the rest («Убрать старые» of «Зам»): no word on the AI, not counted, marked so.
 */
export async function dropTodo(id: string, { stale = false }: { stale?: boolean } = {}): Promise<Todo> {
  const cur = await db.todos.get(id);
  if (!cur) throw new AppError('err.notFound');
  const now = nowIso();
  await db.todos.put({ ...cur, goneAt: now, goneBy: 'hand', ...(stale ? { stale: true as const } : {}), updatedAt: now });
  if (cur.kind !== 'hand' && !stale) aiTrust('todo', 'undone');
  return cur;
}

/**
 * v1.74: how much it matters, by the manager (the AI's word is not taken any more): «Важно» · «Обычно» · «Не срочно». Returns what
 * it was, for «Отменить».
 */
export async function setTodoPrio(id: string, prio: TodoPrio): Promise<Todo> {
  const cur = await db.todos.get(id);
  if (!cur) throw new AppError('err.notFound');
  const next: Todo = { ...cur, prioBy: 'hand', updatedAt: nowIso() };
  if (prio === 'normal') delete next.prio;
  else next.prio = prio;
  await db.todos.put(next);
  return cur;
}

/** «Отменить»: the thing as it was. */
export async function restoreTodo(was: Todo): Promise<void> {
  await db.todos.put({ ...was, updatedAt: nowIso() });
}

/** Looked at on the list: the new ones are no longer marked. */
export async function seeTodos(ids: string[]): Promise<void> {
  if (!ids.length) return;
  const now = nowIso();
  await db.transaction('rw', db.todos, async () => {
    for (const t of await db.todos.bulkGet(ids)) if (t && !t.seenAt) await db.todos.put({ ...t, seenAt: now });
  });
}

/**
 * What the AI found in a chat's new messages (domain/todos.ts `takeTodos`), at once: the new things (one already here — the same
 * message read on another device — left as it is), v1.74 — the list's things said again (one thing, its messages, its newest day,
 * how much it matters), those a later message says are done, called off or moved.
 */
export async function keepFound(found: TakenTodos): Promise<number> {
  const now = nowIso();
  let n = 0;
  await db.transaction('rw', db.todos, async () => {
    for (const t of found.add) {
      if (await db.todos.get(t.id)) continue;
      await db.todos.add(t);
      n++;
    }
    for (const g of found.again ?? []) {
      const t = await db.todos.get(g.id);
      if (!t || !isOpen(t)) continue;
      const next = saidAgain(t, g, now);
      if (next !== t) await db.todos.put(next);
    }
    for (const id of found.done) {
      const t = await db.todos.get(id);
      if (t && isOpen(t)) await db.todos.put({ ...t, doneAt: now, doneBy: 'ai', updatedAt: now });
    }
    for (const id of found.gone) {
      const t = await db.todos.get(id);
      if (t && isOpen(t)) await db.todos.put({ ...t, goneAt: now, goneBy: 'ai', updatedAt: now });
    }
    for (const m of found.moved) {
      const t = await db.todos.get(m.id);
      if (!t || !isOpen(t)) continue;
      const next: Todo = { ...t, updatedAt: now };
      delete next.day;
      delete next.at;
      await db.todos.put({ ...next, ...(m.day ? { day: m.day } : {}), ...(m.at ? { at: m.at } : {}) });
    }
  });
  return n;
}

/**
 * v1.74: the same thing on the list twice — written before v1.74 (the owner: «в to do list сохраняется несколько раз»), or by two
 * chats, or by two devices at once — made one (domain/todos.ts `twinsOf`): the one that stays gets its twins' messages, the sooner
 * day, the higher word; a twin is taken off (`twinOf` — kept, so its message never brings it back). How many twins.
 */
export async function mergeTodoTwins(now = nowIso()): Promise<number> {
  let n = 0;
  await db.transaction('rw', db.todos, async () => {
    for (const { keep, twins } of twinsOf(await db.todos.toArray())) {
      await db.todos.put(mergedTwin(keep, twins, now));
      for (const t of twins) await db.todos.put({ ...t, goneAt: now, goneBy: 'ai', twinOf: keep.id, updatedAt: now });
      n += twins.length;
    }
  });
  return n;
}

/** v1.78 — before it the AI made a thing of the app's own parts requests: one request to eight suppliers, eight of them. */
const ASKED_BEFORE = '2026-12-15T00:00:00.000Z';

/**
 * v1.78 (the owner's note #56: «задачи дублируются часто»): the things made before v1.78 of the manager's own parts price asks to
 * suppliers ("find the price and availability of …") — taken off as the AI's (`goneBy: 'ai'`: the same message does not bring them
 * back; a swipe of the list would do the same). Typed ones, said by others, in groups, made since — left.
 */
export async function dropAskedPrices(now = nowIso()): Promise<number> {
  const off = (await db.todos.toArray()).filter((t) => isOpen(t) && !t.twinOf && t.kind !== 'hand' && t.from?.mine && !t.from.group && t.createdAt < ASKED_BEFORE && asksPartsPrice(t.text));
  for (const t of off) await db.todos.update(t.id, { goneAt: now, goneBy: 'ai', updatedAt: now });
  return off.length;
}

/** Done or taken off more than this long ago — gone from the base (the messages they came from are long read). */
const KEEP_DAYS = 45;

/** The old done and taken off things let go (now and then). */
export async function tidyTodos(now = nowIso()): Promise<number> {
  const before = new Date(Date.parse(now) - KEEP_DAYS * 86_400_000).toISOString();
  const old = (await db.todos.toArray()).filter((t) => (t.doneAt && t.doneAt < before) || (t.goneAt && t.goneAt < before)).map((t) => t.id);
  if (old.length) await db.todos.bulkDelete(old);
  return old.length;
}
