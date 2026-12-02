import { hasPrice } from './chatStudy';
import { billTalk } from './supplierReply';

/**
 * A supplier's answer copied into the job's notes as it was written (v1.28, the owner 02/12: «когда поставщик отправляет цены…
 * скопировать весь текст из чата поставщика и вставить в заметках заказа с отметкой названия поставщика»). Which of the
 * messages read for a job's request go there: one that put something on its lines (a price, «not available», the kind), or
 * one that says a price the rules could not place on a line — the manager reads it there. Not a bare «ok», «checking», a
 * bill's money (bank details, «send the receipt for 358»).
 */
export function copiesToNotes(text: string, placed: boolean): boolean {
  if (!text.trim()) return false;
  if (placed) return true;
  return hasPrice(text) && !billTalk(text);
}

/** The words kept: as written, only the ends trimmed; a very long one cut (a whole price list pasted). */
export const NOTE_MAX = 4000;
export const keptWords = (text: string): string => {
  const s = text.replace(/\r\n?/g, '\n').trim();
  return s.length > NOTE_MAX ? `${s.slice(0, NOTE_MAX - 1).trimEnd()}…` : s;
};
