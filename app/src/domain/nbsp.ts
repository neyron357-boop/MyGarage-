/**
 * v1.39 (design audit 02/12/2026, С6): a number stays on one line with what it counts — «90 000 км», «1 машина»,
 * «5.71 AED», «просрочен 1 д» broke as «90 / 000 км», «1 / машина», «5.71 / AED». Only the spaces inside a number and
 * the one right after it become no-break; the rest of the words still wrap where they must.
 */
export const NBSP = ' ';

/** «90 000 км» → «90 000 км» with no-break spaces in the number and before its unit or noun. */
export function keepNumbers(text: string): string {
  return (
    text
      // thousands: «90 000», «1 250 000»
      .replace(/(\d) (?=\d{3}(?!\d))/g, `$1${NBSP}`)
      // the number and the word after it: «1 машина», «5.71 AED», «3 ч»
      .replace(/(\d) (?=[^\s\d·—–-])/g, `$1${NBSP}`)
      // a short word before a number belongs to it: «VAT 5.71», «№ 354», «к 30/11»
      .replace(/(^|\s)([^\s\d·—–-]{1,3}) (?=\d)/g, `$1$2${NBSP}`)
  );
}

/** A short phrase that should never break inside — a part of a «·» line: «просрочен 1 д», «+971 52 555 1212». */
export const keepTogether = (text: string): string => text.replace(/ /g, NBSP);

/** A «·» line that may wrap: «·» goes with what follows it, and a figure stays with the word before it («ждёт ответа · 1 ч»). */
export const keepDots = (text: string): string => text.replace(/ · (?=\d)/g, `${NBSP}·${NBSP}`).replace(/ · /g, ` ·${NBSP}`);

/** An oil's grade never breaks at its hyphen («5W-30» stood as «5W- / 30»): word joiners round it, nothing seen. */
export const keepGrade = (text: string): string => text.replace(/(\dW)-(?=\d)/gi, '$1\u2060-\u2060');

/** A one- or two-letter word («в», «и», «на») never ends a line: it goes with the next word (Л12: «…останутся в / истории»). */
export const keepShort = (text: string): string => text.replace(/(?<=^|[\s(«])([А-Яа-яЁёA-Za-z]{1,2}) /g, `$1${NBSP}`);
