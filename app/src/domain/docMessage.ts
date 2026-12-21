/*
 * A document in WhatsApp with its words (v1.107, the owner 22/12: «возможность при отправке сметы или инвойса — отправку только файла
 * или текста, сейчас обе отправляется без выбора одного; текст был подписью PDF сметы или инвойса, сейчас по отдельности они
 * отправляются»): the words are the PDF's caption — one message; the file alone or the words alone, as the person picks.
 */

/** WhatsApp Web's own limit of a file's words (its `WAWebMediaCaptionConstants`, read 22/12/2026): longer — a message of their own. */
export const CAPTION_MAX = 1024;
export const fitsCaption = (text: string): boolean => [...text.trim()].length <= CAPTION_MAX;

/** What goes: the file with its words, the file, the words. */
export type DocWay = 'both' | 'file' | 'text';
export const DOC_WAYS: DocWay[] = ['both', 'file', 'text'];

/** A part of a message as the garage's server takes it (services/waOutbox.ts `OutPart`), as much of it as is needed here. */
interface Part {
  text?: string;
  media?: string;
  caption?: string;
  name?: string;
  mime?: string;
}
/** A PDF of the message (its bytes here, or made again when it goes). */
export const isPdfPart = (p: Part): boolean => !p.media && p.text === undefined && (/pdf/i.test(p.mime ?? '') || /\.pdf$/i.test(p.name ?? ''));

/** The words with the files: on the first PDF as its caption; too long for one — the PDF first, the words after it; no PDF — the words first. */
export function withWords<T extends Part>(text: string, files: T[]): (T | { text: string })[] {
  const at = files.findIndex(isPdfPart);
  if (at < 0) return [{ text }, ...files];
  if (fitsCaption(text)) return files.map((p, i) => (i === at ? { ...p, caption: text } : p));
  return [...files.slice(0, at + 1), { text }, ...files.slice(at + 1)];
}

/** Can one of the two be picked: a PDF and words. */
export const hasDocWays = (parts: Part[]): boolean => parts.some(isPdfPart) && parts.some((p) => !!(p.text ?? p.caption)?.trim());

/** The parts that go: «Только файл» — the PDFs without a word; «Только текст» — the words (and photos) without the PDFs. */
export function partsOfWay<T extends Part>(parts: T[], way: DocWay = 'both'): T[] {
  if (way === 'both' || !hasDocWays(parts)) return parts;
  if (way === 'file') return parts.filter(isPdfPart).map((p) => ({ ...p, caption: undefined }));
  return parts.flatMap((p) => (!isPdfPart(p) ? [p] : p.caption?.trim() ? [{ text: p.caption } as T] : []));
}
