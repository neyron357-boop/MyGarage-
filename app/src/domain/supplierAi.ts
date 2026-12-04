import { canonicalMake } from './carCatalog';
import { originOfMake, originsOf, type Origin } from './carOrigin';
import { buys, byRank, shownStars, type Ranked, type Why } from './supplierRank';
import { kindsOf, PART_KINDS, partsType, unknownParts } from './supplierTidy';

/*
 * The garage's AI picks the suppliers a job's request goes to first (v1.47, the owner: «при подборе поставщика для заявок… нужно
 * сделать сверхумный подбор используя ИИ мастерской. Самыми первыми чтобы максимально подходящие»).
 *
 * The rules put the suppliers in order first, as before (domain/supplierRank.ts `rankForJob`: the part sold for this car, the
 * main ones, the car's country, how they answer on WhatsApp…). The AI then weighs a short list at once — the rules' best and
 * those whose own words speak of this car or these parts (a «RADIATORS» shop for a radiator, a «LEXUS» shop for a Lexus), each
 * with every fact the app knows of it — and names the best ones. Those come first, in its order, its few words under their name
 * with its mark; the rest stay as the rules put them.
 *
 * What it never changes: one taken off the list (`off`) is not in it; «Не отвечает» (`silent`), one that said «нет в наличии»
 * lately about these parts (`saidNo`) and a shop of other countries only (`fit: 'other'`) — not given to it and not raised by it.
 * It only puts in order: nothing is picked or sent but by the manager's tap («Отправить»). Pure — the question is asked by
 * services/supplierAi.ts.
 */

/** The rules' best given to the AI, and at most so many more whose own words speak of this car or these parts. */
export const AI_RULES_TOP = 30;
export const AI_HINTED = 20;
/** A pick the AI is not sure of (below this fit) — not taken. */
export const AI_MIN = 0.4;
/** At most so many come first by the AI. */
export const AI_TAKE = 10;

/** One the AI may weigh: not taken off the list, not «Не отвечает», not of other countries only, no «нет в наличии» lately. */
export const aiCanWeigh = (r: Ranked): boolean => r.supplier.mark !== 'off' && r.supplier.mark !== 'silent' && r.fit !== 'other' && !r.why.some((w) => w.kind === 'saidNo');

/** The job as the AI is told it. */
export interface AiJob {
  make?: string;
  model?: string;
  year?: number;
  /** The parts to ask for (their English names). */
  parts: string[];
}

/** What the AI said of a supplier: how well it fits (0..1), why (a few words), its place in its list. */
export interface AiPick {
  fit: number;
  why: string;
  n: number;
}
export type AiPicks = Map<string, AiPick>;

const ORIGIN_WORD: Record<Origin, string> = { jp: 'Japanese', kr: 'Korean', us: 'American', de: 'German', eu: 'European', cn: 'Chinese', in: 'Indian' };

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A make or a model as a word of its own («MG» not inside «SMG»). */
const wordRe = (w: string) => new RegExp(`(?:^|[^\\p{L}\\p{N}])${escape(w)}(?:$|[^\\p{L}\\p{N}])`, 'iu');

/** The kinds of the job's parts (a radiator — «AC & cooling»), as the suppliers' names and cards are read (`kindsOf`). */
export function partKinds(parts: string[]): string[] {
  return PART_KINDS.filter((k) => k.key !== 'genuine' && k.key !== 'used' && parts.some((p) => k.re.test(p))).map((k) => k.key);
}

/** The makes a supplier is known for: on its card, then its chat's (by hand, answered for, said by the AI). */
const makesOf = (r: Ranked): string[] => [...new Set([...(r.supplier.makes ?? []), ...(r.know?.makes.map((m) => m.make) ?? [])].map((m) => canonicalMake(m)).filter(Boolean))];

/**
 * The list the AI weighs: the rules' best (`AI_RULES_TOP`), then — further down the rules' order — those whose own words speak
 * of this car (its make, its model, its country) or of these parts' kinds (`AI_HINTED` at most): the shops the rules know nothing
 * of but their name. Only those it may weigh (`aiCanWeigh`).
 */
export function aiShortlist(ranked: Ranked[], job: AiJob): Ranked[] {
  const can = ranked.filter(aiCanWeigh);
  const head = can.slice(0, AI_RULES_TOP);
  const kinds = new Set(partKinds(job.parts));
  const make = job.make?.trim() ? wordRe(canonicalMake(job.make)) : undefined;
  const model = job.model && job.model.trim().length >= 2 ? wordRe(job.model.trim()) : undefined;
  const speaks = (r: Ranked) => {
    if (r.fit === 'yes') return true;
    const s = r.supplier;
    if (kinds.size && kindsOf(s).some((k) => kinds.has(k))) return true;
    const text = [s.name, s.nameAr, s.parts, ...makesOf(r)].filter(Boolean).join(' · ');
    return (!!make && make.test(text)) || (!!model && model.test(text));
  };
  return [...head, ...can.slice(AI_RULES_TOP).filter(speaks).slice(0, AI_HINTED)];
}

/** The car as the AI is told it: «2019 Toyota Corolla (a Japanese car)». */
export function aiCarLine(job: Pick<AiJob, 'make' | 'model' | 'year'>): string {
  const car = [job.year || '', job.make ? canonicalMake(job.make) : '', job.model ?? ''].filter(Boolean).join(' ').trim();
  const o = originOfMake(job.make);
  return car ? `${car}${o ? ` (a ${ORIGIN_WORD[o]} car)` : ''}` : '';
}

/**
 * A regular of the garage (v1.47.2): bought from this many times, or this many requests answered with a price — said first and
 * plainly. Measured on the garage's own past requests: told in the middle of the line, a light model put a shop of the make's
 * used parts (never bought from) above the shop the garage buys most from, and that one was the one that priced it.
 */
export const REGULAR_BUYS = 10;
export const REGULAR_PRICED = 8;

/**
 * What the app knows of a supplier, in one line for the AI (English, the facts only), the strongest first: its name; a regular of
 * the garage; the manager's mark, main, on this job; what it sold before — this part for this car or this make, this part for another
 * car, a different part of the same kind; how much the garage bought from it; how it answered the garage's requests on WhatsApp
 * (often «not available», often silent — said); then its makes, countries, what it sells, new or used; its stars; parts given back.
 * v1.47.2: this order and these words were chosen on the garage's real past requests and paper invoices (docs/progress.md).
 */
export function aiLine(r: Ranked, job: Pick<AiJob, 'make'>): string {
  const s = r.supplier;
  const out: string[] = [`"${s.name.replace(/\s+/g, ' ').replace(/"/g, "'").trim().slice(0, 70)}"`];
  const has = (k: Why['kind']) => r.why.some((w) => w.kind === k);
  const bought = buys(r.use);
  const seen = r.know?.seen;
  if (bought >= REGULAR_BUYS || (seen?.priced ?? 0) >= REGULAR_PRICED) out.push('REGULAR supplier of the garage');
  if (s.mark === 'good' || has('good')) out.push('marked good by the manager');
  if (has('top')) out.push("one of the garage's main suppliers");
  if (has('onJob')) out.push('already on this job (picked or priced a part of it)');
  const sold = r.why.find((w): w is Extract<Why, { kind: 'sold' }> => w.kind === 'sold');
  const times = sold && sold.times > 1 ? `, ${sold.times} times` : '';
  if (sold?.model) out.push(`sold this part (${sold.part}) for this very car model${sold.pn ? ' (by its part number)' : ''}${times}`);
  else if (sold?.make) out.push(`sold this part (${sold.part}) for a ${sold.make}${times}`);
  else if (sold?.same) out.push(`sold this part (${sold.part}) for another car`);
  else if (sold) out.push(`sold a different part of the same kind (${sold.part}) for another car`);
  const make = job.make?.trim() ? canonicalMake(job.make).toLowerCase() : '';
  const forMake = make ? r.use.makeJobs[make] ?? 0 : 0;
  if (bought) out.push(`the garage bought from it ${bought} time${bought > 1 ? 's' : ''}${forMake ? ` (${forMake} for this make)` : ''}`);
  if (seen && seen.turns > 0) {
    const w = [`answered ${seen.answered} of ${seen.turns} requests, ${seen.priced} with a price`];
    if (seen.replyMin !== undefined && seen.answered) w.push(`in ~${Math.max(1, Math.round(seen.replyMin))} min`);
    if (seen.answered && seen.na / seen.answered > 0.3) w.push('often says "not available"');
    if (seen.turns >= 3 && seen.answered / seen.turns < 0.5) w.push('often silent');
    out.push(`WhatsApp: ${w.join(', ')}`);
  }
  const makes = makesOf(r);
  if (makes.length) out.push(`makes: ${makes.slice(0, 6).join(', ')}`);
  const countries = originsOf(s, [...(r.know?.makes.map((m) => m.make) ?? []), ...Object.keys(r.use.makeJobs)]).list;
  if (countries.length) out.push(`parts of ${countries.map((o) => ORIGIN_WORD[o]).join(', ')} cars`);
  const said = s.parts && !unknownParts(s.parts) ? s.parts.replace(/\s+/g, ' ').trim().slice(0, 70) : '';
  const kinds = kindsOf(s)
    .filter((k) => k !== 'genuine' && k !== 'used')
    .map((k) => PART_KINDS.find((x) => x.key === k)!.en.toLowerCase());
  if (said) out.push(`sells: ${said}`);
  else if (kinds.length) out.push(`sells: ${kinds.join(', ')}`);
  const cond = partsType(s);
  const genuine = kindsOf(s).includes('genuine');
  if (cond === 'used') out.push('used parts');
  else if (cond === 'both') out.push('new and used parts');
  else if (genuine) out.push('genuine parts');
  if (s.service) out.push('a contractor (work done outside)');
  const stars = shownStars(s, r.know);
  if (stars) out.push(`${stars.n}/5 stars${stars.auto ? ' (by its answers)' : ''}`);
  if (r.use.returns) out.push(`${r.use.returns} part${r.use.returns > 1 ? 's' : ''} given back`);
  return out.join(' · ');
}

/** The picks first — in the AI's order (its fit, then its place in its list; the rules only between equals). */
const AI_FLOOR = 6000;
const AI_SCALE = 3000;

/**
 * The list with the AI's picks first (v1.47): a pick it is sure of (`AI_MIN`, `AI_TAKE` at most), and that it may weigh — above
 * every other, in its order, its words its first reason (`Why` `ai`); the rest as the rules put them.
 */
export function withAiPicks(ranked: Ranked[], picks: AiPicks | null | undefined): Ranked[] {
  if (!picks?.size) return ranked;
  const taken = [...picks.entries()]
    .filter(([, p]) => p.fit >= AI_MIN)
    .sort((a, b) => b[1].fit - a[1].fit || a[1].n - b[1].n)
    .slice(0, AI_TAKE);
  if (!taken.length) return ranked;
  const take = new Map(taken);
  return ranked
    .map((r) => {
      const p = take.get(r.supplier.id);
      if (!p || !aiCanWeigh(r)) return r;
      // the rules' own score only between picks the AI put alike (a few points at most)
      const rules = Math.max(-5, Math.min(5, r.score / 1000));
      return { ...r, score: AI_FLOOR + AI_SCALE * p.fit - 20 * p.n + rules, why: [{ kind: 'ai' as const, words: p.why, fit: p.fit }, ...r.why] };
    })
    .sort(byRank);
}
