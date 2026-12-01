/**
 * Normalize a phone number to E.164. Local UAE formats are assumed by default:
 * "050 123 4567" -> "+971501234567", "501234567" -> "+971501234567", "00971..." -> "+971...".
 */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  let s = trimmed.replace(/[^\d+]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (!s.startsWith('+')) {
    if (s.startsWith('971')) s = '+' + s;
    else if (s.startsWith('0')) {
      // Local: a mobile "05X XXX XXXX" or a landline "04 555 1111" (Dubai), "06…" (Sharjah). Anything else with a 0
      // ("04 222 3333/4", one with an extension) is not a number to guess at: kept as typed by whoever asked.
      if (/^05\d{8}$/.test(s) || /^0[2-46-9]\d{7}$/.test(s)) s = '+971' + s.slice(1);
      else return null;
    } else if (s.length === 9 && s.startsWith('5')) s = '+971' + s;
    // UAE shared-cost and toll-free numbers (600…, 800…) are dialled as they are, not abroad.
    else if (/^(600|800)/.test(s)) return null;
    else s = '+' + s;
  }
  // "+971 (0)50 123 4567", as cards print it: the trunk 0 is not dialled after the country code.
  if (s.startsWith('+9710')) s = '+971' + s.slice(5);
  const digits = s.slice(1);
  if (!/^\d{8,15}$/.test(digits)) return null;
  return '+' + digits;
}

/** Digits only, for wa.me links. */
export function phoneDigits(e164: string): string {
  return e164.replace(/\D/g, '');
}

/** "+971 50 123 4567" for UAE numbers, otherwise unchanged. */
export function formatPhone(e164: string): string {
  const m = /^\+971(\d{2})(\d{3})(\d{4})$/.exec(e164);
  if (m) return `+971 ${m[1]} ${m[2]} ${m[3]}`;
  // A landline: "+971 4 333 4455".
  const l = /^\+971(\d)(\d{3})(\d{4})$/.exec(e164);
  if (l) return `+971 ${l[1]} ${l[2]} ${l[3]}`;
  return e164;
}

/**
 * Two numbers one or two digits apart (v1.18.6, stress audit 30/11, А5): a digit typed right over a wrong one — the same person,
 * not another one who brought the car.
 */
export function phoneNear(a: string, b: string): boolean {
  const x = a.replace(/\D/g, '').slice(-9);
  const y = b.replace(/\D/g, '').slice(-9);
  if (!x || !y || x === y) return false;
  const d: number[][] = Array.from({ length: x.length + 1 }, (_, i) => [i, ...Array(y.length).fill(0)]);
  for (let j = 1; j <= y.length; j++) d[0][j] = j;
  for (let i = 1; i <= x.length; i++)
    for (let j = 1; j <= y.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
  return d[x.length][y.length] <= 2;
}
