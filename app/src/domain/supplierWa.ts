import { normalizePhone } from './phone';
import { remembered } from './remembered';
import { phonesInText } from './suppliers';
import { chatLinkNumber, supplierChatLink } from './supplierBook';
import type { Supplier } from './types';

/*
 * A supplier's working WhatsApp (v1.08, the owner: «из инвойсов брал рабочий WhatsApp номер поставщиков… пытаюсь отправить
 * запрос — не отправляется, потому что WhatsApp не рабочий или номер неправильный… алгоритм должен проверять WhatsApp, что он
 * рабочий, и при отправке из карточки заказа — всегда на актуальный и рабочий WhatsApp»). The garage's own data: 141 suppliers
 * kept with a landline (04…, 06…), the requests to four of them failed «the number is not on WhatsApp»; the supplier book has a
 * WhatsApp link of its own for most and «all numbers», the invoices print several. Pure: which numbers a supplier has, in the
 * order to try them, and which one a message goes to — the checks themselves (WhatsApp says whether a number is on it) are
 * services/supplierWa.ts.
 */

/** What WhatsApp said of a number, and when. */
export interface WaCheck {
  ok: boolean;
  at: string;
}

const DAY = 86_400_000;
/** A number found on WhatsApp is trusted two months; one not on it is asked again after two weeks. */
export const OK_DAYS = 60;
export const NO_DAYS = 14;

const e164 = (raw?: string): string | undefined => {
  const n = raw ? normalizePhone(raw) : null;
  return n && n.replace(/\D/g, '').length >= 9 ? n : undefined;
};
/** A UAE mobile («+9715…»): before a landline, which is seldom on WhatsApp. */
const mobile = (n: string) => /^\+9715\d{8}$/.test(n);

/**
 * Every number a supplier has, in the order a message would try them: the WhatsApp number set (by hand, or found working), the
 * supplier book's own WhatsApp link, the main phone, the numbers its invoices printed, the book's «all numbers» — mobiles before
 * landlines, each once.
 */
export function waCandidates(s: Pick<Supplier, 'phone' | 'whatsapp' | 'phones' | 'book'>): readonly string[] {
  return candidatesOf([s.whatsapp ?? '', supplierChatLink(s as Supplier) ?? '', s.phone ?? '', (s.phones ?? []).join('\n'), String(s.book?.contact?.['Все номера']?.v ?? '')].join(CUT));
}
/** (between what a supplier's numbers are read from — in none of it) */
const CUT = '\u0000';
// (v1.108: a supplier's numbers read once — the sheet asks for every supplier's, over and over, as it is scrolled and picked in)
const candidatesOf = remembered((key): readonly string[] => {
  const [whatsapp, link, phone, phones, all] = key.split(CUT);
  const first = [e164(whatsapp), e164(link ? chatLinkNumber(link) : undefined)].filter((x): x is string => !!x);
  const rest = [e164(phone), ...phones.split('\n').map(e164), ...phonesInText(all).map(e164)].filter((x): x is string => !!x);
  const ordered = [...first, ...rest.filter(mobile), ...rest.filter((n) => !mobile(n))];
  return [...new Set(ordered)];
});

const fresh = (c: WaCheck | undefined, now: number) => !!c && now - Date.parse(c.at) < (c.ok ? OK_DAYS : NO_DAYS) * DAY;

/** Where a supplier's WhatsApp stands: the number a message goes to (`to`), or none working, or not known yet. */
export interface WaTarget {
  state: 'ok' | 'none' | 'unknown';
  to?: string;
}

/**
 * The number a message goes to: the one set by hand; else the first of `waCandidates` WhatsApp said is on it (and not said
 * otherwise since); every number said not on it lately — none; anything not asked yet — not known (to check before sending).
 */
export function waTarget(s: Pick<Supplier, 'phone' | 'whatsapp' | 'waBy' | 'phones' | 'book' | 'waChecks'>, now = Date.now()): WaTarget {
  const hand = e164(s.whatsapp);
  if (hand && s.waBy === 'hand') return { state: 'ok', to: hand };
  const list = waCandidates(s);
  for (const n of list) {
    const c = s.waChecks?.[n];
    if (c?.ok && fresh(c, now)) return { state: 'ok', to: n };
  }
  if (!list.length) return { state: 'none' };
  const unknown = list.some((n) => !fresh(s.waChecks?.[n], now));
  return unknown ? { state: 'unknown' } : { state: 'none' };
}

/** The numbers to ask WhatsApp about, in order (none while one is known to work): those not asked lately. */
export function waToCheck(s: Pick<Supplier, 'phone' | 'whatsapp' | 'waBy' | 'phones' | 'book' | 'waChecks'>, now = Date.now()): string[] {
  if (waTarget(s, now).state === 'ok') return [];
  return waCandidates(s).filter((n) => !fresh(s.waChecks?.[n], now));
}

/** Numbers printed on a supplier's paper, as kept: E.164, each once (a fax is no WhatsApp). */
export function paperPhones(list: { number?: string; label?: string }[] | undefined, one?: string): string[] {
  // the one printed as WhatsApp first, then mobiles, then the rest
  const said = (list ?? []).filter((p) => !/fax/i.test(p.label ?? ''));
  const rank = (p: { number?: string; label?: string }) => (/whats/i.test(p.label ?? '') ? 0 : mobile(e164(p.number) ?? '') ? 1 : 2);
  const out = [...[...said].sort((a, b) => rank(a) - rank(b)).map((p) => e164(p.number)), e164(one)].filter((x): x is string => !!x);
  return [...new Set(out)];
}
