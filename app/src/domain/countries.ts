/*
 * Where the garage is. Only kept so far: the app's rules — the dirham, VAT 5 %, phone numbers and plates as in the UAE, English and
 * Arabic papers — are the UAE's in every country until the regional stage. The dialling code only starts the phone field, so that a
 * number of another country is not read as a UAE one.
 */
export const COUNTRIES = ['KZ', 'RU', 'AE', 'UZ', 'TJ', 'KG'] as const;
export type Country = (typeof COUNTRIES)[number];

export const DIAL: Record<Country, string> = { KZ: '+7', RU: '+7', AE: '+971', UZ: '+998', TJ: '+992', KG: '+996' };

/** The phone field once a country is picked: its code, unless a number is being typed there already. */
export const phoneStart = (typed: string, country: Country): string => {
  const at = typed.replace(/[^\d+]/g, '');
  return !at || at === '+' || Object.values(DIAL).includes(at) ? `${DIAL[country]} ` : typed;
};

/** What is kept of the field: a code alone is no number. */
export const phoneTyped = (typed: string): string => {
  const at = typed.replace(/[^\d+]/g, '');
  return at === '+' || Object.values(DIAL).includes(at) ? '' : typed.replace(/\s+/g, ' ').trim();
};
