import type { JobNote } from './types';
import { appReport } from './workTalk';

/*
 * v1.140 (the audit of 30/12, №34): the AI's notes that say nothing — the app's own report copied word for word, «прислали 3 фото
 * машины», a bare «garage» — are neither written nor shown in «История». One written before stays in the base, only out of sight.
 */

/** The marks of the messages the AI was shown («[m3]», «(m1, m2)») are not for the reader. */
export const cleanNote = (text: string): string =>
  text
    .replace(/\s*[[(]\s*m\d+(?:\s*(?:,|–|-|и|and)\s*m\d+)*\s*[\])]/g, '')
    .replace(/\s+([.,;:])/g, '$1')
    .trim();

const NOTHING = /^(?:none|null|garage|n\/a|no (?:new )?(?:info(?:rmation)?|details)|нет(?: информации)?|ничего(?: нового)?|мастерская|—|-)?$/i;
/** Who sent how many pictures — and nothing of what is on them («прислали фото суппорта» is kept). */
const ONLY_FILES =
  /^(?:(?:(?:the )?(?:клиент|механик|мастер|мастерская|гараж|водитель|customer|client|mechanic|garage|driver|m\d+)|в группу|в чат)\s+){0,2}(?:прислал[аи]?|отправил[аи]?|скинул[аи]?|sent|shared)\s+(?:(?:\d+|несколько|several|some|a few|a|the)\s+)?(?:фото(?:граф\S+)?|снимк\S+|видео|photos?|pictures?|videos?)(?:\s+(?:и|and)\s+(?:видео|фото|videos?|photos?))?(?:\s+(?:машины|авто|автомобиля|of (?:the|a|their) car))?(?:\s+(?:в (?:рабочую )?(?:группу|чат)|(?:to|in) the (?:work )?(?:group|chat|garage)))?(?:\s+(?:в|at) \d{1,2}:\d\d)?$/iu;

export function emptyNote(text: string): boolean {
  const t = cleanNote(text).replace(/[.!\s]+$/, '');
  return NOTHING.test(t) || ONLY_FILES.test(t);
}

/** Not worth a line of its own. */
export const idleNote = (text: string | undefined): boolean => appReport(text) || emptyNote(text ?? '');

/**
 * The notes as «История» shows them: without the AI's empty ones — unless they carry a proposal, a person answered them, or they are a
 * picture. The photos put under one stand by themselves; a picture under the app's own report — without its words.
 */
export function shownNotes(notes: JobNote[]): JobNote[] {
  const answered = new Set(notes.filter((n) => n.replyTo && !n.ai).map((n) => n.replyTo));
  const idle = new Set(
    notes.filter((n) => n.ai && n.kind === 'text' && !n.mediaId && !n.ai.found?.length && !n.ai.done?.length && !answered.has(n.id) && idleNote(n.text)).map((n) => n.id),
  );
  const told = (n: JobNote) => !!n.ai && n.kind !== 'text' && !!n.text && appReport(n.text);
  if (!idle.size && !notes.some(told)) return notes;
  return notes
    .filter((n) => !idle.has(n.id))
    .map((n) => (told(n) || (n.replyTo && idle.has(n.replyTo)) ? { ...n, ...(told(n) ? { text: undefined } : {}), ...(n.replyTo && idle.has(n.replyTo) ? { replyTo: undefined } : {}) } : n));
}
