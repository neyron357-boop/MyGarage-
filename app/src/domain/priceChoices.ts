/**
 * The prices a line's price sheet offers beside the fields (design/calm, the owner's series 5–6, 02/12/2026): the cost's
 * markups as chips — «+20 · +30 · +40 %», the garage's own markup for that cost among them — and, beside the customer's price, round prices
 * to pick — «392 · 395 · 400». (A part's markup gives a price already to five dirhams — v1.137, domain/markup.ts.) Pure: amounts in fils, markups in basis points.
 */

/** The markups offered for a cost: 20, 30 and 40 %, and the garage's own («Наценка» in the settings) if it is another. */
export function markupChoices(defaultBp: number): number[] {
  return [...new Set([2000, 3000, 4000, defaultBp])].filter((b) => b > 0).sort((a, b) => a - b);
}

/**
 * Round prices above a customer's price: up to the whole dirham, to 5 and to 10 AED — each once, none equal to the price
 * itself (391.76 → 392 · 395 · 400; 395.00 → 400). Never lower: rounding is not a discount.
 */
export function roundUps(fils: number): number[] {
  if (!(fils > 0)) return [];
  const out: number[] = [];
  for (const step of [100, 500, 1000]) {
    const r = Math.ceil(fils / step) * step;
    if (r !== fils && !out.includes(r)) out.push(r);
  }
  return out;
}
