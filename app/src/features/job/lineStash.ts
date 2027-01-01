import type { ShopWas } from '../../domain/partShop';

/*
 * v1.160 (№40, the finding «уход в чат терял набранную цену»): a part's card left for a supplier's message in WhatsApp — what was typed
 * in it waits here, in memory, and the card opens with it again as the job is back in front (features/job/JobPage.tsx) or its line is
 * tapped. Nothing is written to the base: unsaved stays unsaved. One card, an hour; nothing typed survives the app's closing — as in
 * any open card.
 */
export interface LineStash {
  order: string;
  item: string;
  /** What the card held, field by field, and what it had opened with: only what was changed is put over the line as it is then. */
  typed: Record<string, unknown>;
  start: Record<string, unknown>;
  /** The card's own state beside the line's fields. */
  more: { byHand: boolean; put: { cost?: number; price?: number }; was: ShopWas; took?: unknown; picked: string[]; shopTook?: string; /** A shop over «Со склада», not saved. */ unstock?: boolean; qtyTop: boolean; outDays?: number; files: { id: string; file: File }[] };
  /** Only looked at (not being changed) — it opens so again. */
  read: boolean;
}

const KEEP_MS = 60 * 60_000;
let held: (LineStash & { at: number }) | undefined;

export function stashLine(s: LineStash): void {
  held = { ...s, at: Date.now() };
}
/** What waits for this line (looked at only — `dropStash` takes it). */
export function stashOf(item: string | undefined): LineStash | undefined {
  return held && held.item === item && Date.now() - held.at < KEEP_MS ? held : undefined;
}
/** The line of this job a card waits for. */
export function stashedLine(order: string | undefined): { item: string; read: boolean } | undefined {
  return held && held.order === order && Date.now() - held.at < KEEP_MS ? { item: held.item, read: held.read } : undefined;
}
export function dropStash(): void {
  held = undefined;
}
