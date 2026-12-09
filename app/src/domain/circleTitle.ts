import { isLabourCharge } from './linePrices';
import { byPosition, itemTitle } from './items';
import type { JobNote, Lang, OrderItem } from './types';

/*
 * A round video's title (v1.59, the owner: «видео кружочки очень удобные для записи в процессе ремонта… слева видео кружочки, а
 * справа заголовок работы, относящийся к этому кружочку… в заметках — чтобы быстро-быстро снимал, а заголовки потом добавлял»):
 * a circle is recorded with one button and nothing asked; its title comes later — a line of the job picked (the work it shows),
 * or words typed. The notes and the customer's page (domain/clientPage.ts) read it only here.
 */

/** The longest title kept. */
export const TITLE_MAX = 80;

/** The job's lines a circle may show: the work and the parts — not a discount, a fee, the labour charge, a line declined. */
export function titleLines(items: OrderItem[]): OrderItem[] {
  return [...items]
    .filter((i) => i.kind !== 'discount' && i.kind !== 'fee' && i.approvalState !== 'declined' && i.approvalState !== 'cancelled')
    .filter((i) => !isLabourCharge(i.titleEn || i.titleRu || ''))
    .sort(byPosition);
}

/** Words typed as a title: one line, trimmed, not longer than `TITLE_MAX`. */
export function cleanTitle(text: string | undefined): string {
  const s = (text ?? '').replace(/\s+/g, ' ').trim();
  return s.length > TITLE_MAX ? s.slice(0, TITLE_MAX).trimEnd() : s;
}

/** A circle's title as it reads now: its line's name (the line as it is named now), else the words kept. None — untitled. */
export function circleTitle(n: Pick<JobNote, 'title' | 'titleLine'>, items: readonly OrderItem[], lang: Lang): string | undefined {
  const line = n.titleLine ? items.find((i) => i.id === n.titleLine) : undefined;
  const name = line ? itemTitle(line, lang).trim() : '';
  return name || n.title?.trim() || undefined;
}

/** The job's round videos still without a title, in the order they were recorded. */
export function untitledCircles(notes: readonly JobNote[]): JobNote[] {
  return notes.filter((n) => n.round && n.mediaId && !n.title?.trim() && !n.titleLine).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * The circle to title after `id` (the one just titled or skipped): the next untitled one recorded after it, else the first one
 * before it; none — every circle has its title. `skip` — those passed over in this round (not offered again).
 */
export function nextUntitled(notes: readonly JobNote[], id: string, skip: ReadonlySet<string> = new Set()): JobNote | undefined {
  const at = notes.find((n) => n.id === id)?.createdAt ?? '';
  const left = untitledCircles(notes).filter((n) => n.id !== id && !skip.has(n.id));
  return left.find((n) => n.createdAt > at) ?? left[0];
}

/** Words fit for a page in `lang`: on a page not in Russian — none in Cyrillic letters (the page then says the AI's words). */
export function fitsPage(text: string, lang: Lang): boolean {
  return lang === 'ru' || !/[А-Яа-яЁё]/.test(text);
}
