import { CAR_MAKES, canonicalMake } from './carCatalog';
import { formatPhone, normalizePhone } from './phone';
import { phonesInText, sellerKey } from './suppliers';
import { englishName, hasArabic } from './supplierTidy';
import type { Supplier } from './types';

/*
 * A supplier off its business card (v1.74, the owner: «камеру с искусственным интеллектом, которая по фото визитки добавляет
 * поставщика… часто новые поставщики появляются и дают визитки, а мне это проблематично вручную всё это добавлять… снял
 * переднюю часть визитки и заднюю часть, и ИИ автоматически создал карточку поставщика»): what the garage's AI read off both
 * sides (server/src/ai.mjs `card`) — and what of it the app takes. Pure.
 *
 * Taken only what can be checked: a number that is a number (a UAE one as the app keeps numbers, E.164; one abroad only with its
 * country code; a fax never as the phone); an e-mail and a site that look like them; a TRN of 15 digits; a make the catalogue
 * knows. And only into what is empty — what the manager typed, and what the supplier already has, stay.
 */

/** A number as the server's answer gives it. */
export interface AiCardPhone {
  number?: string;
  label?: string;
}

/** The server's answer. */
export interface AiSupplierCard {
  isCard?: boolean;
  name?: string;
  nameAr?: string;
  person?: string;
  role?: string;
  phones?: AiCardPhone[];
  email?: string;
  website?: string;
  address?: string;
  emirate?: string;
  makes?: string[];
  parts?: string;
  condition?: string;
  service?: boolean;
  trn?: string;
  confidence?: number;
}

/** What the card says of the supplier. */
export interface CardRead {
  name?: string;
  nameAr?: string;
  /** E.164, each once: the number the card marks WhatsApp first, then mobiles, then landlines; never the fax. */
  phones: string[];
  /** The one the card marks WhatsApp. */
  whatsapp?: string;
  fax?: string;
  /** «Mohammed Saleem — Sales Manager». */
  person?: string;
  email?: string;
  website?: string;
  address?: string;
  makes?: string[];
  parts?: string;
  condition?: 'new' | 'used' | 'both';
  service?: boolean;
  trn?: string;
}

/** Below this the AI is not sure enough of the name and the numbers it read: nothing is taken. */
export const CARD_SURE = 0.5;
/** At most this many numbers kept (a card with a dozen branches — the first ones). */
const MAX_PHONES = 6;
const MAX_MAKES = 12;
const EMIRATES = ['Dubai', 'Sharjah', 'Abu Dhabi', 'Ajman', 'Umm Al Quwain', 'Ras Al Khaimah', 'Fujairah'];
const EMAIL = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

const words = (s?: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
const latinLetters = (s: string) => (s.match(/[A-Za-z]/g) ?? []).length;

/**
 * A number printed on the card as the app keeps it: a UAE one (with or without +971, a trunk 0, spaces) — E.164; another country's
 * only with its code (+…, 00…); a toll-free 800 or a shared 600, a short or a long run of digits — none.
 */
export function cardNumber(raw?: string): string | undefined {
  const t = words(raw);
  if (!t) return undefined;
  const uae = phonesInText(t);
  if (uae.length) return uae[0];
  if (!/^(\+|00)/.test(t)) return undefined;
  const n = normalizePhone(t);
  return n && !n.startsWith('+971') && /^\+\d{8,15}$/.test(n) ? n : undefined;
}

/** A site as written on the card: no «https://», no slash at its end, lower case; not a site — none. */
export function cardSite(raw?: string): string | undefined {
  const t = words(raw).toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/.test(t) && t.length <= 80 ? t : undefined;
}

/** What the app takes of the AI's answer (nothing: not a card, not sure, nothing to keep). */
export function cardRead(a?: AiSupplierCard | null): CardRead | undefined {
  if (!a || a.isCard === false || !(Number(a.confidence) >= CARD_SURE)) return undefined;
  const out: CardRead = { phones: [] };

  // The business's name in English; printed only in Arabic — its English form; neither — the person's (a dealer's own card).
  const ar = words(a.nameAr).slice(0, 80);
  if (hasArabic(ar)) out.nameAr = ar;
  let name = words(a.name).slice(0, 80);
  if (hasArabic(name)) {
    if (!out.nameAr) out.nameAr = name;
    name = englishName(name);
  }
  if (latinLetters(name) < 3 && out.nameAr) name = englishName(out.nameAr);
  const person = words(a.person).slice(0, 60);
  if (latinLetters(name) < 3 && latinLetters(person) >= 3) name = person;
  if (latinLetters(name) >= 3) out.name = name;

  // The numbers: the one marked WhatsApp first, the mobiles, the rest; the fax apart.
  const all: { n: string; label: string }[] = [];
  for (const p of Array.isArray(a.phones) ? a.phones : []) {
    const n = cardNumber(p?.number);
    const label = words(p?.label).toLowerCase();
    if (!n) continue;
    if (label === 'fax') {
      out.fax ??= n;
      continue;
    }
    if (!all.some((x) => x.n === n)) all.push({ n, label });
  }
  const mobile = (n: string) => /^\+9715\d{8}$/.test(n);
  const wa = all.find((x) => x.label === 'whatsapp')?.n;
  if (wa) out.whatsapp = wa;
  const ordered = [...(wa ? [wa] : []), ...all.filter((x) => mobile(x.n)).map((x) => x.n), ...all.map((x) => x.n)];
  out.phones = [...new Set(ordered)].slice(0, MAX_PHONES);
  if (out.fax && out.phones.includes(out.fax)) delete out.fax;

  const role = words(a.role).slice(0, 40);
  if (latinLetters(person) >= 2 && person !== out.name) out.person = role ? `${person} — ${role}` : person;
  const email = words(a.email).toLowerCase();
  if (EMAIL.test(email) && email.length <= 80) out.email = email;
  const site = cardSite(a.website);
  if (site) out.website = site;

  // Where: as printed, its emirate after it when the address does not say it.
  const emirate = EMIRATES.find((e) => e.toLowerCase() === words(a.emirate).toLowerCase());
  let address = words(a.address).slice(0, 120);
  if (emirate && !address.toLowerCase().includes(emirate.toLowerCase())) address = address ? `${address}, ${emirate}` : emirate;
  if (address) out.address = address;

  const makes: string[] = [];
  for (const m of Array.isArray(a.makes) ? a.makes : []) {
    const c = canonicalMake(words(m));
    if (c && CAR_MAKES.includes(c) && !makes.includes(c)) makes.push(c);
    if (makes.length >= MAX_MAKES) break;
  }
  if (makes.length) out.makes = makes;
  const parts = words(a.parts).slice(0, 80);
  if (latinLetters(parts) >= 3) out.parts = parts;
  if (a.condition === 'new' || a.condition === 'used' || a.condition === 'both') out.condition = a.condition;
  if (a.service === true) out.service = true;
  const trn = String(a.trn ?? '').replace(/\D/g, '');
  if (/^1\d{14}$/.test(trn)) out.trn = trn;

  return out.name || out.phones.length ? out : undefined;
}

/**
 * The notes a card writes: who to ask for; the TRN and the e-mail as a paper writes them («TRN 1003… · sales@…» — the next
 * paper of this seller knows the supplier by them, services/receipts.ts `knownOf`); the site; the fax.
 */
export function cardNotes(read: CardRead): string[] {
  return [
    read.person ?? '',
    [read.trn ? `TRN ${read.trn}` : '', read.email ?? ''].filter(Boolean).join(' · '),
    read.website ?? '',
    read.fax ? `Fax ${formatPhone(read.fax)}` : '',
  ].filter(Boolean);
}

/** The fields of a supplier a card fills. */
export type CardField = 'name' | 'nameAr' | 'phone' | 'phones' | 'address' | 'makes' | 'parts' | 'condition' | 'service' | 'notes';

type Fillable = Pick<Supplier, 'name' | 'nameAr' | 'phone' | 'phones' | 'address' | 'makes' | 'parts' | 'condition' | 'service' | 'notes'>;

const digitsTail = (p: string) => (normalizePhone(p) ?? p).replace(/\D/g, '').slice(-9);

/**
 * The card put into the supplier's empty fields only — what was typed, and what it already has, stay. The main number is the
 * card's first (its WhatsApp, else a mobile) when there is none; the other numbers join its numbers (`phones`); its notes get the
 * card's lines they do not have yet. What was filled — for the AI's mark and «Отменить».
 */
export function cardFill<T extends Partial<Fillable>>(current: T, read: CardRead): { next: T; filled: CardField[] } {
  const next: T = { ...current };
  const filled: CardField[] = [];
  const empty = (v?: string) => !words(v);
  const set = <K extends CardField>(k: K, v: Fillable[K] | undefined) => {
    if (v === undefined || (Array.isArray(v) && !v.length)) return;
    (next as Record<string, unknown>)[k] = v;
    filled.push(k);
  };
  if (empty(current.name)) set('name', read.name);
  if (empty(current.nameAr)) set('nameAr', read.nameAr);
  if (empty(current.phone)) set('phone', read.phones[0]);
  const main = words(next.phone) ? digitsTail(next.phone!) : '';
  const have = new Set([main, ...(current.phones ?? []).map(digitsTail)].filter(Boolean));
  const more = read.phones.filter((p) => !have.has(digitsTail(p)));
  if (more.length) set('phones', [...(current.phones ?? []), ...more]);
  if (empty(current.address)) set('address', read.address);
  if (!current.makes?.length) set('makes', read.makes);
  if (empty(current.parts)) set('parts', read.parts);
  if (!current.condition) set('condition', read.condition);
  if (current.service === undefined && read.service) set('service', true);
  const had = (current.notes ?? '').toLowerCase();
  const lines = cardNotes(read).filter((l) => !had.includes(l.toLowerCase()));
  if (lines.length) set('notes', [words(current.notes) ? current.notes!.trim() : '', ...lines].filter(Boolean).join('\n'));
  return { next, filled };
}

/**
 * The supplier already in the base the card is of: one of its numbers is one of theirs (their phone, WhatsApp, other numbers),
 * else the same name without its company words («… TR. LLC»). Taken off the lists — not looked at.
 */
export function cardTwin<T extends Pick<Supplier, 'id' | 'name' | 'phone' | 'phones' | 'whatsapp' | 'archivedAt'>>(list: T[], read: CardRead, selfId?: string): T | undefined {
  const others = list.filter((s) => s.id !== selfId && !s.archivedAt);
  const mine = new Set(read.phones.map(digitsTail));
  if (mine.size) {
    const byPhone = others.find((s) => [s.phone, s.whatsapp, ...(s.phones ?? [])].some((p) => !!p && mine.has(digitsTail(p))));
    if (byPhone) return byPhone;
  }
  const name = read.name ? sellerKey(read.name) : '';
  return name.length >= 3 ? others.find((s) => sellerKey(s.name) === name) : undefined;
}
