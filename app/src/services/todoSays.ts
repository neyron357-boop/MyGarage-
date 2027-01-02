import { db } from '../db/db';
import { todoToSay, todoTranslated } from '../domain/todos';
import type { Lang, Todo } from '../domain/types';
import { aiOn, aiTranslate } from './ai';

/*
 * v1.169 (№11, the owner, 02/01: «у меня в настройках приложения выбран английский язык, тут отображает некоторые задачи на русском»).
 * The garage's AI writes a thing to do once, in one language for the whole garage (v1.140) — a device set to the other one showed it as
 * written. Now its line is put into the device's language and kept beside it (`Todo.other`): once a thing, seen so by every device of
 * that language. Typed by hand — stays as typed. No AI, no answer, a number lost on the way — the line as it is.
 */

/** A line not answered is not asked of again for a while. */
const RETRY_MS = 15 * 60_000;
/** So many at a look: an old list does not ask for all of it at once. */
const AT_ONCE = 12;
const tried = new Map<string, number>();
let going: Promise<number> | undefined;

/** The open things not in this language — put into it. Gives how many were. */
export function sayTodos(todos: Todo[], lang: Lang): Promise<number> {
  if (going) return going;
  const key = (x: Todo) => `${lang}:${x.id}:${x.text}`;
  const list = aiOn() ? todos.filter((x) => todoToSay(x, lang) && Date.now() - (tried.get(key(x)) ?? 0) > RETRY_MS).slice(0, AT_ONCE) : [];
  if (!list.length) return Promise.resolve(0);
  for (const x of list) tried.set(key(x), Date.now());
  going = (async () => {
    const said: { x: Todo; text: string }[] = [];
    for (const x of list) {
      const text = todoTranslated(x, (await aiTranslate(x.text, lang))?.text, lang);
      if (text) said.push({ x, text });
    }
    // (all at once: the list is read again once; changed meanwhile — not its words any more)
    await db.transaction('rw', db.todos, async () => {
      for (const { x, text } of said) {
        const now = await db.todos.get(x.id);
        if (now && now.text === x.text) await db.todos.update(x.id, { other: { ...now.other, [lang]: { text, of: x.text } } });
      }
    });
    return said.length;
  })()
    .catch(() => 0)
    .finally(() => (going = undefined));
  return going;
}
/** Tests: asked afresh. */
export const resetSayTodos = () => tried.clear();
