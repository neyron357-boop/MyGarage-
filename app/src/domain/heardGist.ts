import { inLanguage } from './foreignText';
import type { JobNote, Lang } from './types';

/*
 * v1.169 (№12, the owner: «я хотел переслать текст этой записи, но тут, во-первых, на русском, а во-вторых, мне нужно конкретизировать
 * только суть — что нужно — и переслать или скопировать текст»): the point of a talk recorded while lines were added — what is copied
 * and passed on, in the language asked for. The whole talk stays under «Весь текст».
 */

type Heard = NonNullable<JobNote['heardText']>;

/** In this language: an English one without a Russian word, a Russian one with Russian in it (cars and parts stay Latin). */
export const gistSaidIn = (text: string, lang: Lang): boolean => inLanguage(text, lang) && (lang === 'ru' || !/[а-яё]/i.test(text));

/** The point as the AI wrote it down; none (a short talk) — its words. */
export const gistOf = (h: Heard): string => (h.brief || h.translated || h.text || '').trim();

/** The point in this language, when it is at hand: written in it, said in it, or put into it before. */
export function gistIn(h: Heard, lang: Lang): string | undefined {
  const own = gistOf(h);
  if (!own) return undefined;
  if (gistSaidIn(own, lang)) return own;
  if (!h.brief && h.text && gistSaidIn(h.text, lang)) return h.text.trim();
  return h.other?.lang === lang && h.other.of === own ? h.other.text : undefined;
}
