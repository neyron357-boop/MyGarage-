import { db } from '../db/db';
import { gistIn, gistOf, gistSaidIn } from '../domain/heardGist';
import type { JobNote, Lang } from '../domain/types';
import { uid } from '../db/db';
import { aiOn, aiTranslate } from './ai';
import { AppError } from './errors';
import { queueWa } from './waOutbox';

/* v1.169 (№12): the point of a recorded talk put into a language — once, kept on the note — and sent to a WhatsApp chat as words. */

/** Not answered — not asked of again by itself for a while (a tap asks at once). */
const RETRY_MS = 15 * 60_000;
const tried = new Map<string, number>();
let queue: Promise<unknown> = Promise.resolve();
const going = new Map<string, Promise<string | undefined>>();

/** The note's point in this language: as it is, or translated by the garage's AI (`quiet` — by itself, as the note is shown). */
export function gistFor(n: Pick<JobNote, 'id' | 'heardText'>, lang: Lang, quiet = false): Promise<string | undefined> {
  const h = n.heardText;
  const ready = h && gistIn(h, lang);
  if (!h || ready) return Promise.resolve(ready);
  const own = gistOf(h);
  const key = `${lang}:${n.id}:${own}`;
  const now = going.get(key);
  if (now) return now;
  if (!own || !aiOn() || (quiet && Date.now() - (tried.get(key) ?? 0) < RETRY_MS)) return Promise.resolve(undefined);
  tried.set(key, Date.now());
  const ask = async () => {
    const text = (await aiTranslate(own, lang))?.text?.trim();
    if (!text || !gistSaidIn(text, lang)) return undefined;
    await db.transaction('rw', db.notes, async () => {
      const cur = (await db.notes.get(n.id))?.heardText;
      if (cur && gistOf(cur) === own) await db.notes.update(n.id, { heardText: { ...cur, other: { lang, text, of: own } } });
    });
    return text;
  };
  // (a job's many recordings — one after another; one a person waits for — at once)
  const p = (quiet ? queue.then(ask, ask) : ask()).catch(() => undefined).finally(() => going.delete(key));
  if (quiet) queue = p;
  going.set(key, p);
  return p;
}

/** Words sent to a chat picked there and then — as a note passed on (services/noteForward.ts): no second review. */
export async function sendWords(text: string, to: { chat: string; name?: string }): Promise<void> {
  const words = text.trim();
  if (!words) throw new AppError('err.emptyNote');
  const [r] = await queueWa([{ key: `gist:${to.chat.replace(/[^A-Za-z0-9]/g, '').slice(0, 30)}:${uid().slice(0, 8)}`, chat: to.chat, parts: [{ text: words }], title: to.name || to.chat }], { confirmed: true });
  if (!r || r.state === 'none') throw new AppError('wa.err.notReady');
}
