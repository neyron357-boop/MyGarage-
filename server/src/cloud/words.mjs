/*
 * The words people typed, as a mechanic reads them: sums with a currency, phone numbers and e-mail addresses blotted out. People write a
 * sum in any way they like — this is a help, not a wall (docs/production/server.md): a sum with no currency is not told from a size.
 */

export const HIDDEN = '•••';

/** Digits, dashes and marks of other scripts as the rules below read them; a letter for a letter, so every place stays where it was. */
const SAME = { '٫': '.', '٬': ',', '‐': '-', '‑': '-', '‒': '-', '–': '-', '—': '-', '−': '-' };
const plainOf = (s) =>
  s.replace(/[٠-٩۰-۹０-９٫٬‐-—−]/g, (c) => {
    if (SAME[c]) return SAME[c];
    const n = c.charCodeAt(0);
    return String(n - (n >= 0xff10 ? 0xff10 : n >= 0x06f0 ? 0x06f0 : 0x0660));
  });

const CURRENCY = [
  'aed|dhs?|dirhams?|us\\$|usd|dollars?|eur|euros?|gbp|sar|qar|omr|kwd|bhd|inr|pkr|rupees?|kzt|tenge|rub|rur|rou?bles?|uzs|kgs|tjs|somoni|try',
  'тг|тнг|тенге|руб(?:л\\p{L}{0,4})?|дирх\\p{L}{0,6}|дрх|дхс|долл\\p{L}{0,5}|бакс\\p{L}{0,3}|евро|сом(?:а|ов|они)?|сум(?:а|ов)?',
  'درهم|دراهم|ريال|دولار|د\\s?\\.\\s?إ|[$€£₸₽₹]',
].join('|');
// (every run is bounded: a long line of digits costs no more than a short one)
const ONE = '\\d[\\d\\s.,]{0,18}(?:\\s?(?:[kк](?![\\p{L}])|тыс(?:яч\\p{L}{0,3})?\\.?|thousand|млн\\.?))?';
const SUM = `${ONE}(?:\\s?[-/+]\\s?${ONE})?`;
const GLUE = '[\\s:=/-]{0,4}';
const MONEY = new RegExp(
  [
    `(?<![\\p{L}\\d])(?:${CURRENCY})\\.?${GLUE}${SUM}`,
    // «Rs 850» — not «RS 6», a car.
    `(?<![\\p{L}\\d])rs\\.?\\s?\\d[\\d,]{2,12}`,
    `(?<![\\p{L}\\d])${SUM}${GLUE}(?:${CURRENCY}|р\\.?)(?![\\p{L}\\d])`,
  ].join('|'),
  'giu',
);

const MAIL = /[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63}){1,5}/gu;
/** A day as it is written, a part's number in two groups of five — never a piece of a phone. */
const NOT_PHONE = [
  /(?<!\d[-.]?)(?:19|20)\d{2}([-.])(?:0[1-9]|1[0-2])\1(?:0[1-9]|[12]\d|3[01])(?!\d)/g,
  /(?<!\d[-./]?)(?:0[1-9]|[12]\d|3[01])([-./])(?:0[1-9]|1[0-2])\1(?:19|20)\d{2}(?!\d)/g,
  /(?<![\d-])\d{5}-\d{5}(?:-\d{2})?(?![\d-])/g,
];
// (letters before it: «tel050…», not «A204…» — a part's number)
const BEFORE = '(?:(?<![\\p{L}\\p{N}_+])|(?<=\\p{L}{3}))';
const AFTER = '(?![\\p{L}\\p{N}_])';
const PHONE = new RegExp(`${BEFORE}(?:\\+?\\d(?:[\\s()._-]{0,2}\\d){8,14}|(?:\\+\\d{1,4}|0\\d{2,3})(?:\\s?[-/]\\s?\\d{2,4}){2,4})${AFTER}`, 'gu');
/** In a line's title — only a phone said as one: ten digits alone are a part's number there. */
const PLUS_PHONE = /\+\d(?:[\s().-]{0,2}\d){8,14}(?!\d)/gu;

const spansOf = (re, s) => [...s.matchAll(re)].map((m) => [m.index, m.index + m[0].trimEnd().length]);

/** `s` with what is found taken out, and what it was, in its order. */
function blot(s, finders) {
  const plain = plainOf(s);
  const spans = finders.flatMap((f) => f(plain)).sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  let out = '';
  let at = 0;
  const parts = [];
  for (let i = 0; i < spans.length; ) {
    let [from, to] = spans[i++];
    while (i < spans.length && spans[i][0] < to) to = Math.max(to, spans[i++][1]);
    out += s.slice(at, from) + HIDDEN;
    parts.push(s.slice(from, to));
    at = to;
  }
  return { text: out + s.slice(at), parts };
}
const money = (s) => spansOf(MONEY, s);
const mails = (s) => spansOf(MAIL, s);
const phones = (s) => spansOf(PHONE, NOT_PHONE.reduce((x, re) => x.replace(re, (m) => '#'.repeat(m.length)), s));
const plusPhones = (s) => spansOf(PLUS_PHONE, s);

/** A title: no sum, no address, no phone written with a «+». */
const TITLE = [money, mails, plusPhones];
/** A free text: no phone at all. */
const TEXT = [money, mails, phones];

export const noMoney = (s) => blot(s, TITLE).text;
export const noContact = (s) => blot(s, TEXT).text;

/**
 * A text put right by one who read it blotted out: what was under each blot is put back in its place. Nothing — some blots are gone, and
 * which ones cannot be told; no blots at all — a text of his own.
 */
export function unblot(next, was, title = false) {
  const { parts } = blot(was, title ? TITLE : TEXT);
  const pieces = next.split(HIDDEN);
  if (!parts.length || pieces.length === 1) return next;
  if (pieces.length !== parts.length + 1) return undefined;
  return pieces.reduce((s, x, i) => s + parts[i - 1] + x);
}
