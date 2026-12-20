import { daysBetween } from './dates';
import type { ClientDoc, ClientDocKind, OrderItem } from './types';

/*
 * A customer's documents the garage keeps (v1.101, the owner's note №99: «модуль документы клиента для хранения, чтобы потом можно
 * было легко найти, разные документы, например делаем за клиента пассинг или страховку и т.д.»). What a document is, what a job's
 * lines say it will be, how long it holds, how it is found. No database, no screen — services/clientDocs.ts writes, the screens show.
 */

/** The kinds, in the order the sheet offers them. */
export const DOC_KINDS: readonly ClientDocKind[] = ['passing', 'insurance', 'registration', 'emiratesId', 'licence', 'other'];

/** A document soon to end: a month before its day. */
export const DOC_SOON_DAYS = 30;

/**
 * The words of a job's line that say the garage does such a document for the customer: an insurance, an RTA passing (the test), a
 * registration renewed. First that fits wins (an «INSURANCE RENEWAL» is an insurance). Latin by whole words, the others as written.
 */
const LINE_WORDS: { kind: ClientDocKind; latin: RegExp; other?: RegExp }[] = [
  { kind: 'insurance', latin: /\b(INSURANCE|INCSURANCE|INSURNCE|INSURENCE|INSURANS|INSURE|TAKAFUL|POLICY)\b/, other: /СТРАХОВ|تأمين/ },
  { kind: 'passing', latin: /\b(PASSING|PASING|TASJEEL|SHAMIL|RTA TEST|VEHICLE TEST(ING)?)\b/, other: /ПАССИНГ|ТЕХОСМОТР|فحص/ },
  { kind: 'registration', latin: /\b(REGISTRATION|REGISTRATON|MULKIYA|MULKIA|RE-?REGISTRATION)\b/, other: /РЕГИСТРАЦ|МУЛКИ|ملكية|تسجيل/ },
];

/** What document a line's words say it is about (none — an ordinary line). */
export function docKindOfLine(title: string): ClientDocKind | undefined {
  const up = title.toLocaleUpperCase('en');
  return LINE_WORDS.find((w) => w.latin.test(up) || !!w.other?.test(up))?.kind;
}

/** The documents a job's lines say the garage does (in the lines' order, each once). */
export function docKindsOfJob(items: Pick<OrderItem, 'titleEn' | 'titleRu' | 'kind' | 'approvalState'>[]): ClientDocKind[] {
  const out: ClientDocKind[] = [];
  for (const i of items) {
    if (i.kind === 'discount' || i.approvalState === 'declined' || i.approvalState === 'cancelled') continue;
    const k = docKindOfLine([i.titleEn, i.titleRu].filter(Boolean).join(' '));
    if (k && !out.includes(k)) out.push(k);
  }
  return out;
}

/** A new document on a job: the first its lines say that it has none of yet, else «другое». */
export function nextDocKind(items: Parameters<typeof docKindsOfJob>[0], jobDocs: Pick<ClientDoc, 'kind' | 'goneAt'>[]): ClientDocKind {
  const have = new Set(jobDocs.filter((d) => !d.goneAt).map((d) => d.kind));
  return docKindsOfJob(items).find((k) => !have.has(k)) ?? 'other';
}

export type DocState = 'ok' | 'soon' | 'over' | 'none';

/** How it holds today: in force, ending within a month, ended, no day said. */
export function docState(d: Pick<ClientDoc, 'until'>, today: string): DocState {
  if (!d.until) return 'none';
  const left = daysBetween(today, d.until);
  return left < 0 ? 'over' : left <= DOC_SOON_DAYS ? 'soon' : 'ok';
}

/** A document's own words in capitals, one space between them (empty — none). */
export function docTitle(title: string | undefined): string | undefined {
  const t = (title ?? '').trim().replace(/\s+/g, ' ').toLocaleUpperCase('en');
  return t || undefined;
}

/** What else a document is found by: its car (the plate's key, make and model), its customer (names, phones), its job's number. */
export interface DocWho {
  plateKey?: string;
  car?: string;
  name?: string;
  company?: string;
  phones?: string[];
  job?: number;
}

const squash = (s: string) => s.toLocaleUpperCase('en').replace(/[^0-9A-ZА-ЯЁ\u0600-\u06FF]+/g, '');

/**
 * Is it what is searched for: every word typed is in its words (its kind's in both languages — `kindWords`), its car, its customer,
 * its job's number; a plate or a phone typed any way («Q 12345», «q12345», «050 123»).
 */
export function docMatches(d: Pick<ClientDoc, 'title' | 'kind'>, who: DocWho, query: string, kindWords: string): boolean {
  const q = query.trim();
  if (!q) return true;
  const hay = [d.title, kindWords, who.car, who.name, who.company, who.job ? `№${who.job} ${who.job}` : ''].filter(Boolean).join(' ').toLocaleUpperCase('en');
  const flat = squash(hay);
  const digits = (who.phones ?? []).map((p) => p.replace(/\D/g, ''));
  return q.split(/\s+/).every((w) => {
    const up = w.toLocaleUpperCase('en');
    const sq = squash(w);
    if (!sq) return true;
    if (hay.includes(up) || flat.includes(sq)) return true;
    if (who.plateKey && squash(who.plateKey).includes(sq)) return true;
    const dw = w.replace(/\D/g, '');
    return dw.length >= 3 && digits.some((p) => p.includes(dw.replace(/^0/, '')));
  });
}

/**
 * The order a list shows them in: the car asked about first (`vehicleId`), then the newest kept. Taken off — not shown.
 */
export function docsOrder<T extends { d: Pick<ClientDoc, 'vehicleId' | 'createdAt' | 'goneAt'> }>(rows: T[], vehicleId?: string): T[] {
  return rows
    .filter((r) => !r.d.goneAt)
    .sort((a, b) => Number(b.d.vehicleId === vehicleId && !!vehicleId) - Number(a.d.vehicleId === vehicleId && !!vehicleId) || b.d.createdAt.localeCompare(a.d.createdAt));
}
