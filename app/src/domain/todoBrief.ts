import { dubaiDate, dubaiTime, formatDate, shiftDay } from './dates';
import { isLate, prioOf, sameTodo, timesSaid, todoSections } from './todos';
import type { Todo } from './types';

/*
 * v1.78.1 (the owner: «где озвучка — должно работать на основе ИИ, ИИ должен озвучить не полностью, а короткую версию, только
 * важные, без дублей»): what the briefing read aloud is made of. The things that may matter now — late, important, today's; «Не
 * срочно» and a later day out (an important one of a later day in); one thing said in two lines (two chats, a typed one and a found
 * one) — one pick with both ids. The garage's AI makes the briefing of them (`services/todoBrief.ts`); without it — the short one here.
 */

/** One thing for the briefing: its line, and every to-do it stands for (the same thing written twice — both lit while it is said). */
export interface BriefPick {
  todo: Todo;
  ids: string[];
}

/** At most this many go to the AI (a briefing says seven at most — the list beyond is never said). */
export const BRIEF_MAX = 30;

/** The things that may matter now, in the screen's order, the same thing once. */
export function briefPicks(todos: Todo[], now: string): BriefPick[] {
  const out: BriefPick[] = [];
  for (const { key, list } of todoSections(todos, now)) {
    if (key === 'done' || key === 'low') continue;
    for (const x of list) {
      if (key === 'later' && prioOf(x) !== 'high') continue;
      const twin = out.find((p) => sameTodo(p.todo.text, x.text, p.todo.from?.chat !== x.from?.chat));
      if (twin) twin.ids.push(x.id);
      else out.push({ todo: x, ids: [x.id] });
    }
  }
  return out.slice(0, BRIEF_MAX);
}

/** When it is due, as the AI reads it: «was due 13/12 15:00», «today 15:00», «tomorrow», «19/12»; nothing — today's, no time. */
export function briefWhen(x: Pick<Todo, 'day' | 'at'>, now: string): string {
  const today = dubaiDate(now);
  const day = x.at ? dubaiDate(x.at) : x.day;
  if (!day) return '';
  const time = x.at ? ` ${dubaiTime(x.at)}` : '';
  const date = day === today ? 'today' : day === shiftDay(today, 1) ? 'tomorrow' : day === shiftDay(today, -1) ? 'yesterday' : formatDate(day).slice(0, 5);
  return `${isLate(x, now) ? 'was due ' : ''}${date}${time}`;
}

/** The lines sent to the garage's AI — no ids, no chats: the words, the flags, the time, who asked. */
export function briefItems(picks: BriefPick[], now: string) {
  return picks.map(({ todo: x, ids }) => {
    const p = prioOf(x);
    return {
      text: x.text,
      late: isLate(x, now),
      prio: p === 'normal' ? undefined : p,
      when: briefWhen(x, now),
      from: x.from?.who || x.from?.name || '',
      // the same thing written twice counts as said again
      times: Math.max(timesSaid(x), ids.length),
    };
  });
}

/** Without the AI: the short one — the late and the important first, then those with a time; five at most. */
export function localBrief(picks: BriefPick[], now: string): { said: BriefPick[]; left: number } {
  const weight = (p: BriefPick) => (isLate(p.todo, now) ? 0 : prioOf(p.todo) === 'high' ? 1 : p.todo.at ? 2 : 3);
  const said = [...picks].sort((a, b) => weight(a) - weight(b)).slice(0, 5);
  return { said, left: picks.length - said.length };
}
