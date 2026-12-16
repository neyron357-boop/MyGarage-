/*
 * The garage's name under each request to a supplier (v1.19, the owner: «в каждом запросе поставщикам на детали —
 * подпись RUKN ZAM ZAM GARAGE LLC, мелко, если это возможно в WhatsApp»). WhatsApp has no small type: its formatting is
 * bold, italics, strike, monospace, quotes and lists. Letters can be small all the same — Unicode's small capitals
 * («ʀᴜᴋɴ ᴢᴀᴍᴢᴀᴍ ɢᴀʀᴀɢᴇ ʟʟᴄ»: a capital's shape at a small letter's height), in italics — the quietest line a message can
 * have. The name is the garage's own (Настройки → the name on its invoices). A supplier's answer that copies our request
 * copies the line too — it is ours, never their words (`isSignatureLine`).
 *
 * v1.88 (the owner's note #67: «в каждых таких запросах нужно добавить TRN номер компании, тот TRN, который в наших инвойсах
 * вставляется, и коротко описать адрес — Al Qusais 4, Dubai — грамотно»): under the name — the garage's TRN as on its
 * invoices and its address, short and written properly (`shortAddress`: «AL QUSAIS INDUSTRIAL 4, Dubai Uae» → «Al Qusais
 * Industrial Area 4, Dubai»), one italic line. Both from Настройки, nothing typed here.
 */

/** Who signs: the garage's name, its TRN, its address (Настройки). A bare string — the name alone. */
export interface Signer {
  name?: string;
  trn?: string;
  address?: string;
}
export type SignFrom = string | Signer | undefined;

/** The signer from the garage's settings. */
export function garageSigner(s: { name?: string; trn?: string; address?: string } | undefined): Signer {
  return { name: s?.name, trn: s?.trn, address: s?.address };
}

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

/** WhatsApp's marks out of a typed value, one line, single spaces. */
function plain(text: string | undefined): string {
  return (text ?? '').replace(/[*_~`\n]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Words kept as typed: abbreviations a company or a place is written with. */
const KEEP = new Set(['LLC', 'FZE', 'FZCO', 'FZ', 'P.O.', 'PO', 'DIP', 'JLT', 'JAFZA', 'DIC', 'DMC', 'JVC', 'JBR', 'DIFC']);
const COUNTRY = /\b(u\.?\s?a\.?\s?e\.?|united\s+arab\s+emirates)\s*$/i;

/** «QUSAIS» → «Qusais», «al-quoz» → «Al-Quoz»: each word's first letter big, the rest small; numbers and abbreviations as they are. */
function wordCase(word: string): string {
  if (KEEP.has(word.toUpperCase())) return word.toUpperCase();
  if (/\d/.test(word)) return word.toUpperCase();
  return word.toLowerCase().replace(/(^|[-'’])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
}

/**
 * The garage's address short and written properly, for a message (v1.88): words in their case, «Industrial N» — «Industrial
 * Area N», the country left out (a supplier here knows it), a part said twice — once. «AL QUSAIS INDUSTRIAL 4, Dubai Uae» →
 * «Al Qusais Industrial Area 4, Dubai».
 */
export function shortAddress(address: string | undefined): string {
  const parts: string[] = [];
  for (const raw of plain(address).split(',')) {
    let p = raw.replace(COUNTRY, '').trim();
    if (!p) continue;
    p = p.split(' ').map(wordCase).join(' ');
    p = p.replace(/\bIndustrial(?!\s+Area)\s+(\d+)\b/i, 'Industrial Area $1');
    if (!parts.some((q) => q.toLowerCase() === p.toLowerCase())) parts.push(p);
  }
  return parts.join(', ');
}

/** The TRN as on the invoices: its digits (and letters, if any), no spaces. */
function trnOf(trn: string | undefined): string {
  return plain(trn).replace(/\s+/g, '');
}

function signerFrom(from: SignFrom): Signer {
  return typeof from === 'string' ? { name: from } : from ?? {};
}

/** The signature line of a message to a supplier: the name in small capitals, in WhatsApp's italics. None without a name. */
export function signatureLine(from: SignFrom): string {
  const n = plain(signerFrom(from).name);
  return n ? `_${smallCaps(n)}_` : '';
}

/** The line under the name (v1.88): «TRN 100… · Al Qusais Industrial Area 4, Dubai», in italics. None without either. */
export function garageLine(from: SignFrom): string {
  const s = signerFrom(from);
  const trn = trnOf(s.trn);
  const words = [trn ? `TRN ${trn}` : '', shortAddress(s.address)].filter(Boolean).join(' · ');
  return words ? `_${words}_` : '';
}

/** A message's text with the signature under it (a blank line between): the name, then the TRN and the address. */
export function signed(text: string, from: SignFrom): string {
  const sign = [signatureLine(from), garageLine(from)].filter(Boolean);
  return sign.length ? `${text.replace(/\s+$/, '')}\n\n${sign.join('\n')}` : text;
}

/** Our signature, wherever it turns up (a supplier's answer pasting our request): most of its letters small capitals — or our TRN line. */
export function isSignatureLine(line: string): boolean {
  // v1.88: «_TRN 100… · address_» — its number is no price
  if (/^[_*\s]*TRN\s*:?\s*\d{6,}/i.test(line)) return true;
  const letters = [...line.replace(/[_*~\s.,·—-]/g, '')].filter((c) => /\p{L}/u.test(c));
  if (letters.length < 3) return false;
  return letters.filter((c) => SMALL_SET.has(c)).length / letters.length >= 0.6;
}
