import type { Expense, ExpenseCategory, Lang } from './types';
import { CAR_CATALOG } from './carCatalog';

/*
 * An expense's category by itself (v1.107, the owner 22/12: «дай ИИ автоматически создавать категории расходов исходя из статистики и
 * описания»). What the garage's own expenses say comes first, without the AI: the same words were always put there. What they do not
 * know the garage's AI sorts — into a category there is, by what the garage usually keeps in it, or into a new one it names
 * (services/expenseCats.ts). A category picked by hand is the manager's word: nothing here changes it.
 *
 * Never by itself: salaries, debts and incidents — each has its own way in the app (a payment to a person, a debt given back, a claim).
 */

export const HAND_ONLY = new Set(['salaries', 'debts', 'incidents']);
/** «Прочее»: where an expense not sorted yet stands. */
export const OTHER_CODE = 'other';

type Said = Pick<Expense, 'note' | 'vendor'>;
type Past = Said & Pick<Expense, 'categoryId' | 'voidedAt' | 'catAi'>;

// Words that say nothing of what was bought: small ones, and the cars (an oil and a recovery for one Hiace are not one thing).
const SMALL = 'for the and from with car cars aed dhs dhm pcs pc set new old paid pay payment cash card bank bill invoice receipt order job his her our для на из от по за под без или это машина машины машине авто оплата оплатил заплатил купил купили покупка наличные карта счет счёт чек инвойс заказ работа'.split(' ');
const stem = (w: string) => (/[a-z]/.test(w) ? (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w) : w.slice(0, 6));
const tokens = (s: string) => (s.toLowerCase().normalize('NFKC').match(/[\p{L}]{3,}/gu) ?? []) as string[];
const NOTHING = new Set([...SMALL, ...Object.entries(CAR_CATALOG).flatMap(([make, models]) => [make, ...models]).flatMap(tokens)].map(stem));

/** The words of an expense that tell what it was for. */
export function tellingWords(e: Said): string[] {
  return [...new Set(tokens(e.note ?? '').map(stem))].filter((w) => !NOTHING.has(w));
}
const sellerOf = (e: Said) => tokens(e.vendor ?? '').join(' ');

type Tally = Map<string, number>;
export interface CatStats {
  /** All the telling words of an expense, as one → where such went. */
  same: Map<string, Tally>;
  /** One word (or a seller) → where expenses with it went. */
  word: Map<string, Tally>;
}
const add = (m: Map<string, Tally>, key: string, cat: string) => {
  if (!key) return;
  const t = m.get(key) ?? m.set(key, new Map()).get(key)!;
  t.set(cat, (t.get(cat) ?? 0) + 1);
};
const top = (t: Tally | undefined): { cat: string; n: number; of: number } | undefined => {
  if (!t) return undefined;
  const all = [...t.entries()].sort((a, b) => b[1] - a[1]);
  return { cat: all[0][0], n: all[0][1], of: all.reduce((s, [, n]) => s + n, 0) };
};

/** What the garage's expenses say of its categories (those offered, not «Прочее», not the ones of their own way). */
export function catStats(expenses: Past[], cats: ExpenseCategory[]): CatStats {
  const ok = new Set(cats.filter((c) => c.active && !HAND_ONLY.has(c.code) && c.code !== OTHER_CODE).map((c) => c.id));
  const s: CatStats = { same: new Map(), word: new Map() };
  for (const e of expenses) {
    if (e.voidedAt || !ok.has(e.categoryId)) continue;
    const words = tellingWords(e);
    add(s.same, [...words].sort().join(' '), e.categoryId);
    for (const w of words) add(s.word, w, e.categoryId);
    const seller = sellerOf(e);
    if (seller) add(s.word, `@${seller}`, e.categoryId);
  }
  return s;
}

/**
 * The category expenses like this one always had — none when they do not agree or there were too few: the very same words (two
 * of three went there), else words seen twice and more, each nearly always in one category, more than half of what is said.
 */
export function catByStats(s: CatStats | undefined, e: Said): string | undefined {
  if (!s) return undefined;
  const words = tellingWords(e);
  const same = top(s.same.get([...words].sort().join(' ')));
  if (words.length && same && same.n / same.of >= 2 / 3) return same.cat;
  const votes = new Map<string, { weight: number; words: number }>();
  let total = 0;
  const seller = sellerOf(e);
  // (a seller speaks only when nothing is said of what was bought)
  const keys = words.length ? words : seller ? [`@${seller}`] : [];
  for (const w of keys) {
    const t = top(s.word.get(w));
    if (!t || t.of < 2 || t.n / t.of < 0.8) continue;
    const weight = Math.log2(t.of + 1) * (t.n / t.of);
    const v = votes.get(t.cat) ?? { weight: 0, words: 0 };
    votes.set(t.cat, { weight: v.weight + weight, words: v.words + 1 });
    total += weight;
  }
  const best = [...votes.entries()].sort((a, b) => b[1].weight - a[1].weight)[0];
  return best && best[1].weight / total >= 0.75 && best[1].words * 2 > keys.length ? best[0] : undefined;
}

/** Is there anything to sort it by. */
export const saysSomething = (e: Said): boolean => tokens(e.note ?? '').length > 0 || tokens(e.vendor ?? '').length > 0;

/* ---------- By the sum alone (v1.147) ---------- */

/** A sum seen on this many different days, and nearly always for one thing: fewer say nothing. */
const SUM_DAYS_SEEN = 3;
const SUM_SURE = 0.9;
/** How far back a sum tells (prices change). */
export const SUM_BACK_DAYS = 180;

type PastSum = Past & Pick<Expense, 'amountFils' | 'date' | 'splitId'>;
export interface SumStats {
  /** The categories that may be offered. */
  ok: Set<string>;
  /** A sum → the category it went to → on how many different days. */
  sums: Map<number, Tally>;
}

/**
 * Where the very same sums went, since `from` (a day): every category counts against, but only one that may be offered is offered — a
 * sum paid as an advance as often as for fuel tells nothing. A part of a purchase is not a sum anybody named; one the AI has not sorted
 * yet is in no category.
 */
export function sumStats(expenses: PastSum[], cats: ExpenseCategory[], from: string): SumStats {
  const ok = new Set(cats.filter((c) => c.active && !HAND_ONLY.has(c.code) && c.code !== OTHER_CODE).map((c) => c.id));
  const sums: SumStats['sums'] = new Map();
  const seen = new Set<string>();
  for (const e of expenses) {
    if (e.voidedAt || e.splitId || e.catAi === 'wait' || e.date < from || !(e.amountFils > 0)) continue;
    const once = `${e.date} ${e.amountFils} ${e.categoryId}`;
    if (seen.has(once)) continue;
    seen.add(once);
    const t = sums.get(e.amountFils) ?? sums.set(e.amountFils, new Map()).get(e.amountFils)!;
    t.set(e.categoryId, (t.get(e.categoryId) ?? 0) + 1);
  }
  return { ok, sums };
}

/** «60.00 обычно топливо»: the category this very sum always went to — none when it was seen rarely or went two ways. */
export function catBySum(s: SumStats | undefined, amountFils: number | undefined): string | undefined {
  const t = amountFils ? top(s?.sums.get(amountFils)) : undefined;
  return t && t.n >= SUM_DAYS_SEEN && t.n / t.of >= SUM_SURE && s!.ok.has(t.cat) ? t.cat : undefined;
}

export interface CatGuess {
  id: string;
  /** Why: what is said of it, who sold it, or its sum. */
  by: 'note' | 'vendor' | 'sum';
}
/** The category offered and why: what is said is stronger than the sum — words nobody knows yet are not answered with the sum's. */
export function guessCat(words: CatStats | undefined, sums: SumStats | undefined, said: Said, amountFils: number | undefined): CatGuess | undefined {
  if (saysSomething(said)) {
    const id = catByStats(words, said);
    return id ? { id, by: tellingWords(said).length ? 'note' : 'vendor' } : undefined;
  }
  const id = catBySum(sums, amountFils);
  return id ? { id, by: 'sum' } : undefined;
}

/* ---------- The garage's AI ---------- */

/** Surer than this: into a category there is; a new one asks for more. */
export const CAT_SURE = 0.7;
export const NEW_CAT_SURE = 0.75;
/** Categories the AI made and the garage keeps offered: past this many it only picks among those there are. */
export const MAX_AI_CATS = 12;

/** A category for the AI: its names and what the garage usually puts there (the most said first). */
export interface CatFace {
  id: string;
  en: string;
  ru: string;
  examples: string[];
}
export function catFaces(cats: ExpenseCategory[], expenses: Past[], max = 8): CatFace[] {
  const said = new Map<string, Map<string, number>>();
  for (const e of expenses) {
    const words = (e.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (e.voidedAt || !words) continue;
    const m = said.get(e.categoryId) ?? said.set(e.categoryId, new Map()).get(e.categoryId)!;
    m.set(words, (m.get(words) ?? 0) + 1);
  }
  return cats
    .filter((c) => c.active && !HAND_ONLY.has(c.code) && c.code !== OTHER_CODE)
    .map((c) => ({ id: c.id, en: c.nameEn || c.nameRu, ru: c.nameRu || c.nameEn, examples: [...(said.get(c.id) ?? [])].sort((a, b) => b[1] - a[1]).slice(0, max).map(([w]) => w) }));
}

/** The AI's word on one expense (`i` — its place in the question, from 1; `cat` — a category's, 0 — none of them). */
export interface CatWord {
  i?: number;
  cat?: number;
  newEn?: string;
  newRu?: string;
  sure?: number;
}
export type CatPick = { id: string } | { make: { id: string; code: string; nameEn: string; nameRu: string } };

const cleanName = (s: string | undefined) => {
  const n = (s ?? '').replace(/[^\p{L}\s&/-]/gu, ' ').replace(/\s+/g, ' ').trim();
  return n.length >= 3 && n.length <= 30 && n.split(' ').length <= 4 ? n[0].toUpperCase() + n.slice(1) : '';
};
const nameKey = (s: string) => [...new Set(tokens(s).map(stem))].filter((w) => !['and', 'the', 'for'].includes(w)).sort();
/** The same category in other words: «Staff food» and «Food for staff», «Fuel» inside «Fuel and petrol». */
const sameName = (a: string, b: string) => {
  const [x, y] = [nameKey(a), nameKey(b)];
  if (!x.length || !y.length) return false;
  const [few, many] = x.length <= y.length ? [x, y] : [y, x];
  return few.every((w) => many.includes(w));
};

/**
 * Where each expense goes by the AI's word — checked: a category that is offered; a new one only surely, with a name of its own
 * (one there is in other words — that one; one the manager took off the list is not made again). Said nothing usable — left out.
 */
export function takeCats(words: CatWord[], n: number, faces: CatFace[], cats: ExpenseCategory[]): Map<number, CatPick> {
  const out = new Map<number, CatPick>();
  const made = new Map<string, CatPick>();
  let room = MAX_AI_CATS - cats.filter((c) => c.ai && c.active).length;
  for (const w of words) {
    const i = Math.round(Number(w?.i));
    if (!(i >= 1 && i <= n) || out.has(i)) continue;
    const sure = Number(w.sure) || 0;
    const at = Math.round(Number(w.cat)) || 0;
    if (at >= 1 && at <= faces.length) {
      if (sure >= CAT_SURE) out.set(i, { id: faces[at - 1].id });
      continue;
    }
    const nameEn = /[a-z]/i.test(w.newEn ?? '') ? cleanName(w.newEn) : '';
    if (!nameEn || sure < NEW_CAT_SURE) continue;
    const nameRu = /[а-яё]/i.test(w.newRu ?? '') ? cleanName(w.newRu) || nameEn : nameEn;
    const there = cats.find((c) => sameName(c.nameEn, nameEn) || (nameRu !== nameEn && sameName(c.nameRu, nameRu)));
    if (there) {
      if (there.active && !HAND_ONLY.has(there.code) && there.code !== OTHER_CODE) out.set(i, { id: there.id });
      continue;
    }
    const slug = nameKey(nameEn).join('-').slice(0, 40);
    if (!slug) continue;
    let pick = made.get(slug);
    if (!pick) {
      if (room <= 0) continue;
      room--;
      // (its id is its name's: two devices that make it make one)
      pick = { make: { id: `cat:ai:${slug}`, code: `ai_${slug}`, nameEn, nameRu } };
      made.set(slug, pick);
    }
    out.set(i, pick);
  }
  return out;
}

/** A category's name in the language asked, or the one it has (v1.140, the audit of 30/12, №44: made by the AI in English only — empty in Russian). */
export function expenseCatName(c: Pick<ExpenseCategory, 'nameRu' | 'nameEn'>, lang: Lang): string {
  return (lang === 'ru' ? c.nameRu || c.nameEn : c.nameEn || c.nameRu).trim();
}

/** The same name inside a sentence: «60.00 обычно топливо» — an abbreviation stays as it is («VIN docs»). */
export const catInline = (name: string): string => (/^\p{Lu}\p{Lu}/u.test(name) ? name : name.slice(0, 1).toLowerCase() + name.slice(1));

/** What a category is drawn as (features/money/CatIcon.tsx): the app's own — by the code, the garage's and the AI's — by the name. */
export const CAT_PICTURES = ['parts', 'consumables', 'rent', 'utilities', 'salaries', 'tools', 'marketing', 'incidents', 'subcontract', 'debts', 'other', 'fuel', 'road', 'wash', 'food', 'drink', 'clothes', 'paper', 'phone', 'parking', 'none'] as const;
export type CatPicture = (typeof CAT_PICTURES)[number];
const DRAWN: [CatPicture, RegExp][] = [
  ['fuel', /топлив|бензин|солярк|заправк|\b(fuel|petrol|diesel|gasoline)/],
  ['parking', /парков|parking|salik|салик/],
  ['road', /доставк|эвакуат|курьер|\b(deliver|recovery|courier|towing|transport)/],
  ['wash', /мойк|\b(car ?wash|wash)/],
  ['drink', /кофе|(^|\s)(вод[аыу]|чай)(\s|$)|\b(coffee|water|tea)\b/],
  ['food', /(^|\s)(еда|еду|обед)|питани|продукт|\b(food|lunch|dinner|meal|grocer)/],
  ['clothes', /одежд|(^|\s)форма(\s|$)|\b(clothes|work ?wear|uniform)/],
  ['paper', /документ|печат|(^|\s)виз[аы](\s|$)|\b(paper|print|document|visa|permit|licen[cs]e)/],
  ['phone', /телефон|интернет|связь|\b(phone|internet|mobile)/],
];
export function catPicture(c: Pick<ExpenseCategory, 'code' | 'nameRu' | 'nameEn'>): CatPicture {
  if ((CAT_PICTURES as readonly string[]).includes(c.code)) return c.code as CatPicture;
  const name = `${c.nameRu} ${c.nameEn}`.toLowerCase();
  return DRAWN.find(([, re]) => re.test(name))?.[0] ?? 'none';
}
