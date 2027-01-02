/*
 * One mark on a line of the job (v1.166, the owner's note №9: «слишком много на позиций марок, статусов и тд, максимум чтобы одна была»).
 * A line says its name, its description, how many at what price and its sum; of everything else that is true of it — one thing, the
 * first here. Where a figure came from (a shop's reply, the history, a photo, the price list, «к детали») is not said on the row at
 * all: «Проверьте цены» over the total counts what the app put by itself, its AI's cost has its mark in the card. Pure.
 */

/** What is wrong or waits for a tap of yours — said whatever the price says. */
const ACTS = ['askAgain', 'qty', 'twin', 'shopNow', 'stock', 'returned', 'warrantyAsk', 'shelfPick'] as const;
/** What is good to know of it. */
const NEWS = ['coming', 'doer', 'part', 'time', 'shelf', 'off', 'noVat', 'who', 'warranty'] as const;

export type LineMarkKind = (typeof ACTS)[number] | (typeof NEWS)[number];

/** `pill` — the line has no price and its pill says a word of its own («Ждём», «Спросить»): that is its mark already. */
export function lineMark(has: Partial<Record<LineMarkKind, unknown>>, pill = false): LineMarkKind | undefined {
  return ACTS.find((k) => !!has[k]) ?? (pill ? undefined : NEWS.find((k) => !!has[k]));
}
