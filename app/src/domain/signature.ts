/*
 * The garage's name under each request to a supplier (v1.19, the owner: «в каждом запросе поставщикам на детали —
 * подпись RUKN ZAM ZAM GARAGE LLC, мелко, если это возможно в WhatsApp»). WhatsApp has no small type: its formatting is
 * bold, italics, strike, monospace, quotes and lists. Letters can be small all the same — Unicode's small capitals
 * («ʀᴜᴋɴ ᴢᴀᴍᴢᴀᴍ ɢᴀʀᴀɢᴇ ʟʟᴄ»: a capital's shape at a small letter's height), in italics — the quietest line a message can
 * have. The name is the garage's own (Настройки → the name on its invoices). A supplier's answer that copies our request
 * copies the line too — it is ours, never their words (`isSignatureLine`).
 */

/** A capital's small form; a letter with none (Q, X) stays a small letter. */
const SMALL: Record<string, string> = {
  A: 'ᴀ', B: 'ʙ', C: 'ᴄ', D: 'ᴅ', E: 'ᴇ', F: 'ꜰ', G: 'ɢ', H: 'ʜ', I: 'ɪ', J: 'ᴊ', K: 'ᴋ', L: 'ʟ', M: 'ᴍ',
  N: 'ɴ', O: 'ᴏ', P: 'ᴘ', Q: 'q', R: 'ʀ', S: 'ꜱ', T: 'ᴛ', U: 'ᴜ', V: 'ᴠ', W: 'ᴡ', X: 'x', Y: 'ʏ', Z: 'ᴢ',
};
const SMALL_SET = new Set(Object.values(SMALL).filter((c) => !/[a-z]/.test(c)));

/** «RUKN ZAMZAM GARAGE LLC» → «ʀᴜᴋɴ ᴢᴀᴍᴢᴀᴍ ɢᴀʀᴀɢᴇ ʟʟᴄ»; digits, dots and other scripts as they are. */
export function smallCaps(text: string): string {
  return [...text.toUpperCase()].map((c) => SMALL[c] ?? c).join('');
}

/** The signature line of a message to a supplier: the name in small capitals, in WhatsApp's italics. None without a name. */
export function signatureLine(name: string | undefined): string {
  const n = (name ?? '').replace(/[*_~`\n]/g, ' ').replace(/\s+/g, ' ').trim();
  return n ? `_${smallCaps(n)}_` : '';
}

/** A message's text with the signature under it (a blank line between). */
export function signed(text: string, name: string | undefined): string {
  const sign = signatureLine(name);
  return sign ? `${text.replace(/\s+$/, '')}\n\n${sign}` : text;
}

/** Our signature, wherever it turns up (a supplier's answer pasting our request): most of its letters small capitals. */
export function isSignatureLine(line: string): boolean {
  const letters = [...line.replace(/[_*~\s.,·—-]/g, '')].filter((c) => /\p{L}/u.test(c));
  if (letters.length < 3) return false;
  return letters.filter((c) => SMALL_SET.has(c)).length / letters.length >= 0.6;
}
