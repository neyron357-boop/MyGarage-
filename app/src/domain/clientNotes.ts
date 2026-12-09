import { kindOf, type WaMessage } from './whatsapp';

/*
 * A customer's chat into the job's notes (v1.14, the owner: «есть функция, которая запоминает из рабочего чата… такую функцию
 * надо проделать и с клиентами тоже: если я переписываюсь с клиентом — запоминал важные вещи и прописывал в заметках этого
 * заказа»). Here — only whether the new messages are worth the AI's look at all (no tokens for «ok», «thanks», 👍) and which of
 * the customer's jobs the talk may be about; the reading itself — services/clientNotes.ts.
 */

/** What says nothing by itself: thanks, «ok», a greeting, a yes or no without anything else (English, Russian, Arabic). */
const ACKS = new Set(
  [
    'ok', 'okay', 'okk', 'k', 'kk', 'oki', 'okey', 'okie', 'fine', 'good', 'great', 'nice', 'perfect', 'done', 'sure', 'yes', 'yeah', 'yep', 'no', 'noted',
    'thanks', 'thank you', 'thank u', 'thanks a lot', 'thx', 'tnx', 'ty', 'thank you so much', 'thanks bro', 'ok thanks', 'ok thank you', 'ok bro', 'ok sir',
    'hi', 'hello', 'hey', 'good morning', 'good evening', 'good night', 'salam', 'salaam', 'salam alaikum', 'assalamu alaikum', 'welcome', 'you are welcome', 'bye',
    'ок', 'окей', 'ага', 'да', 'нет', 'хорошо', 'ладно', 'понял', 'поняла', 'понятно', 'спасибо', 'спс', 'благодарю', 'отлично', 'супер', 'привет', 'здравствуйте',
    'добрый день', 'доброе утро', 'добрый вечер', 'пока', 'договорились', 'принято',
    'شكرا', 'شكراً', 'تمام', 'اوكي', 'مرحبا', 'السلام عليكم', 'وعليكم السلام', 'نعم', 'لا', 'حاضر', 'ان شاء الله', 'إن شاء الله', 'مشكور', 'يعطيك العافية',
  ].map((w) => w.normalize('NFC')),
);

/** A message's words as compared: lower case, no punctuation, emoji or repeated spaces. */
const plain = (text: string) =>
  text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[\p{P}\p{S}\p{Extended_Pictographic}️‍]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Words that are thank-yous and «ok»s one after another («ок, спасибо», «ok thanks bro»): each phrase of up to four words. */
function onlyAcks(p: string): boolean {
  const w = p.split(' ');
  for (let i = 0; i < w.length; ) {
    let l = Math.min(4, w.length - i);
    while (l > 0 && !ACKS.has(w.slice(i, i + l).join(' '))) l--;
    if (!l) return false;
    i += l;
  }
  return true;
}

/** Words that say nothing by themselves (v1.64): empty, a thank-you, «ok», a greeting — nothing else in them. */
export function justAcks(text: string): boolean {
  const p = plain(text ?? '');
  return !p || onlyAcks(p);
}

/** A customer's message that says something: a voice, a photo, a video, a file, a place — or words beyond a thank-you. */
export function saysSomething(m: Pick<WaMessage, 'type' | 'text'>): boolean {
  const kind = kindOf(m.type);
  if (kind === 'voice' || kind === 'audio' || kind === 'photo' || kind === 'video' || kind === 'file' || kind === 'place') return true;
  const p = plain(m.text ?? '');
  if (!p || onlyAcks(p)) return false;
  // a number (a price, a time, a plate), three words or more, or one long word («tomorrow», «пятница»)
  return /\d/.test(p) || p.split(' ').length >= 3 || p.replace(/\s/g, '').length >= 7;
}

/**
 * The new messages of a customer's chat worth the AI's look: something said by the customer, or a voice or a photo of either
 * side. The garage's own texts alone (an estimate, an invoice, a reminder the app sent — the job has them) are not.
 */
export function worthNoting(msgs: Pick<WaMessage, 'me' | 'type' | 'text'>[]): boolean {
  return msgs.some((m) => {
    if (!m.me) return saysSomething(m);
    const kind = kindOf(m.type);
    return kind === 'voice' || kind === 'photo' || kind === 'video';
  });
}

/** How long ago a closed job still takes the talk (a customer writes after collecting the car). */
export const CLOSED_TAKES_MS = 3 * 24 * 3600_000;

/** The customer's jobs a talk may be about: open ones, those closed lately — the newest first; at most `max`. */
export function jobsToNote<T extends { stage: string; closedAt?: string; updatedAt?: string; createdAt: string }>(orders: T[], now = Date.now(), max = 8): T[] {
  const since = new Date(now - CLOSED_TAKES_MS).toISOString();
  return orders
    .filter((o) => o.stage !== 'cancelled' && (o.stage !== 'closed' || (o.closedAt ?? o.updatedAt ?? '') > since))
    .sort((a, b) => (b.updatedAt ?? b.createdAt).localeCompare(a.updatedAt ?? a.createdAt))
    .slice(0, max);
}
