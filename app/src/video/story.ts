import type { DayWay } from '../domain/dayReport';
import type { Plate } from '../domain/types';

/*
 * The video for the garage's owner: one template, filled by the program — nothing is generated but the voice. The manager (30/12/2026):
 * «шаг за шагом объясняет… в начале дня была вот эта сумма, потом вот эта сумма пришла… каждый раз показывает остаток после каждой
 * транзакции… не слишком нагруженная информация… если есть прикреплённый документ — показывал документ». A story — what is told, in
 * order; the figures are the money book's own, the words may be the AI's (checked against the figures, `fitWords`). Pure.
 */

export type StoryIcon = 'car' | 'parts' | 'tools' | 'fuel' | 'person' | 'home' | 'bolt' | 'cash' | 'wash' | 'back' | 'receipt' | 'check' | 'handed';

interface Many {
  n: number;
  inFils: number;
  outFils: number;
  countFils: number;
  /** Taken on credit: no money moved (never with money in one sum). */
  creditFils: number;
  /** Each of them as it was: shown under their sum, a line each (the manager, 30/12/2026: a sum without its details «может вызывать вопросы»). */
  parts: StoryStep[];
}

/** The car a money is of: its name, its plate, its photo (by its id until the pictures are had). */
export interface StoryCar {
  name: string;
  plate?: Plate;
  photo?: string;
}

export interface StoryStep {
  key: string;
  /** `credit` — taken on credit: owed, no money moved; `owed` — how much of it is not paid. */
  kind: 'in' | 'out' | 'count' | 'credit';
  owed?: number;
  way: DayWay;
  icon: StoryIcon;
  fils: number;
  /** What is left after it (the cash in hand; a card's money — what is left of it); none — the money did not touch the cash box. */
  cashFils?: number;
  /** A card's money: so much of this was paid from money received earlier. */
  earlier?: number;
  /** What it was, in a few words. */
  title: string;
  /** Whose, for which car. */
  sub: string;
  car?: StoryCar;
  /** Whose money, at which shop — `sub` without the car. */
  who?: string;
  /** A word beside the sum: what kind of money it is. */
  tag?: string;
  /** Said aloud about it, without what is left (`leftWords` says that). */
  say: string;
  /** What the books have about it — what the AI takes the gist of. */
  facts: string;
  /** Its papers' pictures. */
  docs: string[];
  /** A count: what was found over or short. */
  diffFils?: number;
  /** When the story is of several days: its first and last (YYYY-MM-DD); as the screen has them; said aloud, where the day changes (`sayDays`). */
  days?: [string, string];
  day?: string;
  when?: string;
  /** What it was for, in a word or two («Parts») — several told as one name what they were. */
  what?: string;
  /** The books' own words for it, shorter («Radiator +2»); the AI's, checked. */
  brief?: string;
  /** `brief` is the manager's own note, not what was bought: the AI's «Parts» is better than it. */
  loose?: boolean;
  named?: string;
  /** Told on its own as long as there is room (this very car's, a count). */
  keep?: boolean;
  /** Several told as one (`fold`): how many, what came and what went; what the counts among them found over or short — no money paid; each of them. */
  many?: Many;
}

/** A line of the sum at the end. */
export interface StorySum {
  label: string;
  fils: number;
  tone: 'ink' | 'in' | 'out';
}

export interface Story {
  garage: string;
  /** «Daily report». */
  kicker: string;
  /** «Monday». */
  head: string;
  /** «28 December 2026». */
  date: string;
  /** Under the date: whose money, for which car. */
  sub?: string;
  car?: StoryCar;
  who?: string;
  /** Whose balance it is: the cash box, or a card's money counted from itself. */
  purse: 'cash' | 'bank';
  /** Over the running figure: «Cash in hand»; under its first and last columns. */
  panel: string;
  ends: [string, string];
  intro: string;
  startFils: number;
  endFils: number;
  steps: StoryStep[];
  /** What the end is made of, a line each — they add up to it. */
  sums: StorySum[];
  leftLabel: string;
  /** Under it: what was taken on credit, what is owed and to whom — no money of the sum above. */
  owes?: { label: string; fils: number; tone: 'we' | 'us' }[];
  /** Small lines under it: what came and went past the cash box, what is still not paid. */
  notes: string[];
  /** What the money that went out was for, the largest first. */
  went: { label: string; fils: number }[];
  outro: string;
}

/** «1,240.00». */
export const sum2 = (fils: number) => (Math.abs(fils) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** As it is said: whole dirhams (the exact sum is on the screen). */
export const spoken = (fils: number) => Math.round(Math.abs(fils) / 100).toLocaleString('en-US');
/** A balance as it is said: below zero — «minus 700». */
export const saidLeft = (fils: number) => `${fils < 0 && spoken(fils) !== '0' ? 'minus ' : ''}${spoken(fils)}`;
/** A sum with its word: «435 dirhams», «1 dirham», «25 fils». */
export const saidSum = (fils: number) => (fils && Math.abs(fils) < 100 ? `${Math.abs(fils)} fils` : `${spoken(fils)} ${spoken(fils) === '1' ? 'dirham' : 'dirhams'}`);
/** What a count found: «10 short», «25 fils over». */
export const saidDiff = (fils: number) => `${Math.abs(fils) < 100 ? `${Math.abs(fils)} fils` : spoken(fils)} ${fils < 0 ? 'short' : 'over'}`;

/** How a purchase on credit stands: on the screen. */
export const owedWord = (s: StoryStep): string => (!(s.owed ?? s.fils) ? 'Paid since' : (s.owed ?? s.fils) < s.fils ? `${sum2(s.owed!)} not paid` : 'Not paid yet');

/** What is left, said after a step — the same thing in a few turns of speech. */
export function leftWords(s: StoryStep, at: number, purse: Story['purse'] = 'cash'): string {
  if (s.kind === 'credit') {
    const owed = s.owed ?? s.fils;
    return !owed ? 'It is paid already.' : owed < s.fils ? `${saidSum(owed)} of it ${saidSum(owed) === '1 dirham' ? 'is' : 'are'} still to be paid.` : 'It is not paid yet.';
  }
  if (s.cashFils === undefined) return 'The cash stays the same.';
  if (s.kind === 'count') return '';
  if (s.earlier) {
    // (told together with money that came in: what is left is said)
    if (s.earlier >= outOf(s) && !partOf(s).inFils) return 'It was paid from earlier money.';
    return `${s.earlier < 100 ? saidSum(s.earlier) : spoken(s.earlier)} of it came from earlier money. ${s.cashFils ? `Now ${saidLeft(s.cashFils)} is left.` : 'Nothing is left of this one.'}`;
  }
  if (!s.cashFils) return purse === 'bank' ? 'Nothing is left of it.' : 'Nothing is left in cash.';
  const n = saidLeft(s.cashFils);
  if (purse === 'bank') {
    const said = s.kind === 'in' ? [`That makes ${n}.`] : [`${n} is left.`, `That leaves ${n}.`, `Now ${n} is left.`];
    return said[at % said.length];
  }
  const list = s.kind === 'in' ? [`Now there is ${n} in cash.`, `That makes ${n} in cash.`] : [`${n} left in cash.`, `That leaves ${n}.`, `Now ${n} is left.`];
  return list[at % list.length];
}

const numbersIn = (text: string) => (text.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((x) => x.replace(/,/g, '').replace(/\.0+$/, ''));

/**
 * The AI's words for a step, taken only when they can be trusted: the sum said is the step's own and is said, no other number is there
 * but one the books have about it («5 litres»); short enough to be said in a breath. Otherwise the program's own words stay.
 */
export function fitWords(s: StoryStep, w: { title?: string; say?: string } | undefined): StoryStep {
  if (!w) return s;
  const clean = (x?: string) => String(x ?? '').replace(/\s+/g, ' ').trim();
  const title = clean(w.title).replace(/[.!]$/, '').replace(/^Ac\b/, 'AC');
  const say = clean(w.say);
  const known = new Set([...numbersIn(s.facts), ...numbersIn(s.sub), ...numbersIn(s.title)]);
  const own = new Set([spoken(s.fils).replace(/,/g, ''), String(Math.abs(s.fils) / 100), ...(Math.abs(s.fils) < 100 ? [String(Math.abs(s.fils))] : [])]);
  const said = numbersIn(say);
  const sayOk = say.length > 0 && say.length <= 170 && said.filter((n) => own.has(n)).length === 1 && said.every((n) => own.has(n) || known.has(n));
  const titleOk = title.length > 0 && title.length <= 44 && numbersIn(title).every((n) => known.has(n));
  return { ...s, title: titleOk ? title : s.title, say: s.kind === 'credit' ? s.say : sayOk ? (/[.!?]$/.test(say) ? say : `${say}.`) : s.say };
}

/** Everything said, in the order it is said: the start, each step, the end. */
export function spokenLines(s: Story): string[] {
  return [s.intro, ...s.steps.map((x, i) => [x.when && `${x.when}.`, x.say, leftWords(x, i, s.purse)].filter(Boolean).join(' ')), s.outro];
}

/* ---------- A long story made short ---------- */

/** So many steps are told one by one: about three minutes. */
export const STEPS = 20;
/** What was taken on credit — in no more steps than these, of the same twenty. */
export const CREDITS = 5;
/** So many lines under the sum of several; the rest of them — in the last one. */
export const LINES = 13;

const partOf = (s: StoryStep): Many =>
  s.many ?? {
    n: s.kind === 'count' ? 0 : 1,
    inFils: s.kind === 'in' ? s.fils : 0,
    outFils: s.kind === 'out' ? s.fils : 0,
    countFils: s.kind === 'count' ? (s.diffFils ?? 0) : 0,
    creditFils: s.kind === 'credit' ? s.fils : 0,
    parts: [{ ...s, docs: [] }],
  };
const outOf = (s: StoryStep) => partOf(s).outFils;
const lower = (w: string) => (/^[A-Z][a-z]/.test(w) ? w[0].toLowerCase() + w.slice(1) : w);
const signed2 = (fils: number) => `${fils < 0 ? '−' : '+'}${sum2(fils)}`;

/** Paid for something taken long ago, not bought now: said by its name too («Oil pump» alone would be one more purchase). */
const oldDebt = (s: StoryStep, name: string) => /^(Old debt|Debt)\b/.test(s.tag ?? '') && !/debt/i.test(name);
/** What one of several is called on the screen. */
export function partTitle(s: StoryStep): string {
  if (s.kind === 'count') return 'Cash counted';
  const name = s.named ?? s.brief ?? s.what ?? s.title;
  return oldDebt(s, name) ? `Debt: ${lower(name)}` : name;
}
function partSaid(s: StoryStep): string {
  const name = s.named ?? s.what ?? s.title;
  return oldDebt(s, name) ? `debt for ${lower(name)}` : name;
}

/** The words of several told as one: how many, how much, on what — the largest first. */
function manyWords({ n, inFils, outFils, countFils, creditFils, parts }: Many): Pick<StoryStep, 'title' | 'sub' | 'say'> {
  const net = inFils - outFils + countFils;
  const group = (name: (p: StoryStep) => string) => {
    const by = new Map<string, number>();
    for (const p of parts) if (p.kind !== 'count') by.set(name(p), (by.get(name(p)) ?? 0) + p.fils);
    return [...by].sort((x, y) => y[1] - x[1]).map(([w]) => w);
  };
  const names = group((p) => p.what ?? p.title);
  const few = names.slice(0, 3);
  const mixed = inFils > 0 && outFils > 0;
  const came = inFils > 0;
  // (said: as many as fit in a breath — all of them are on the screen)
  const said = group(partSaid).map(lower);
  const fit = said.length > 3 || said.join().length > 64 ? Math.min(said.length, said.slice(0, 3).join().length > 64 ? 2 : 3) : said.length;
  const heard = said.slice(0, fit);
  const list = said.length > fit ? `${heard.join(', ')} and more` : heard.length > 1 ? `${heard.slice(0, -1).join(', ')} and ${heard[heard.length - 1]}` : heard[0];
  if (creditFils) return { title: `${n} on credit`, sub: few.join(', '), say: `${n} purchases on credit, ${saidSum(creditFils)} in all: ${list}.` };
  // A count's difference is said as what it is: found short or over, not one more payment.
  const count = countFils ? `${n ? 'The count was' : 'The cash was counted:'} ${saidDiff(countFils)}.` : n ? '' : 'The cash was counted.';
  const title = !n ? 'Cash counted' : countFils && came !== net > 0 ? `${n} ${n > 1 ? 'payments' : 'payment'} and a count` : mixed ? `${n} movements` : came ? `${n} ${n > 1 ? 'payments' : 'payment'} received` : `${n} ${n > 1 ? 'payments' : 'payment'}`;
  const sub = [mixed ? `In ${sum2(inFils)} · Out ${sum2(outFils)}` : came && countFils ? `In ${sum2(inFils)}` : few.join(', ') + (names.length > 3 ? '…' : ''), countFils ? `Count ${signed2(countFils)}` : ''].filter(Boolean).join(' · ');
  const say = !n
    ? ''
    : mixed
      ? `${n} movements: ${saidSum(inFils)} came in, ${spoken(outFils)} went out.`
      : `${n} ${n > 1 ? 'payments' : 'payment'}${came ? ' came in' : ''}, ${saidSum(came ? inFils : outFils)}${n > 1 ? ' in all' : ''}: ${list}.`;
  return { title, sub, say: [say, count].filter(Boolean).join(' ') };
}

/** Several told as one, each of them named by the AI (its words checked like any step's). */
export function nameParts(s: StoryStep, wordsOf: (p: StoryStep) => { title?: string } | undefined): StoryStep {
  if (!s.many) return s;
  const many = {
    ...s.many,
    parts: s.many.parts.map((p) => {
      const own = wordsOf(p)?.title;
      const title = fitWords(p, { title: own }).title;
      return title === p.title && !(p.loose && own?.trim() === title) ? p : { ...p, named: title };
    }),
  };
  return { ...s, ...manyWords(many), many };
}

function joined(a: StoryStep, b: StoryStep): StoryStep {
  const [p, q] = [partOf(a), partOf(b)];
  const many: Many = { n: p.n + q.n, inFils: p.inFils + q.inFils, outFils: p.outFils + q.outFils, countFils: p.countFils + q.countFils, creditFils: p.creditFils + q.creditFils, parts: [...p.parts, ...q.parts] };
  const net = many.inFils - many.outFils + many.countFils;
  const earlier = (a.earlier ?? 0) + (b.earlier ?? 0);
  return {
    key: a.key,
    kind: many.creditFils ? 'credit' : net > 0 ? 'in' : 'out',
    ...(many.creditFils ? { owed: (a.owed ?? a.fils) + (b.owed ?? b.fils) } : {}),
    way: a.way === b.way ? a.way : 'cash',
    icon: 'receipt',
    fils: many.creditFils || Math.abs(net),
    cashFils: b.cashFils ?? a.cashFils,
    ...(earlier ? { earlier } : {}),
    ...manyWords(many),
    facts: '',
    docs: [],
    ...(a.days && b.days ? { days: [a.days[0], b.days[1]] as [string, string] } : {}),
    many,
  };
}

/**
 * No more steps than can be listened to: the smallest neighbours are told as one («5 payments: parts, fuel»), what is left after them is
 * still the book's — nothing is skipped. The first `fixed` stay as they are.
 */
export function fold(steps: StoryStep[], max = STEPS, fixed = 0): StoryStep[] {
  const out = [...steps];
  while (out.length > max) {
    let best = -1;
    let least = Infinity;
    for (let i = fixed; i + 1 < out.length; i++) {
      const [a, b] = [out[i], out[i + 1]];
      // (past the cash box and through it — not one sum: what is left would not follow from it)
      if ((a.cashFils === undefined) !== (b.cashFils === undefined)) continue;
      if ((a.kind === 'credit') !== (b.kind === 'credit')) continue;
      // (a count that found nothing is no movement)
      if ([a, b].some((s) => s.kind === 'count' && !s.diffFils)) continue;
      const [p, q] = [partOf(a), partOf(b)];
      const ins = p.inFils + q.inFils;
      const outs = p.outFils + q.outFils;
      // (more of them than can be read at a glance — rather others; more than have a line each — only when there is no other way)
      const n = p.parts.length + q.parts.length;
      const cost = (n > LINES ? 1e6 * n : n > 6 ? n - 5 : 1) * (ins + outs + p.creditFils + q.creditFils + Math.abs(p.countFils) + Math.abs(q.countFils) + 1) * (ins && outs ? 3 : 1) * (a.days?.[0] === b.days?.[1] ? 1 : 2) * (a.keep || b.keep ? 6 : 1);
      if (cost < least) {
        least = cost;
        best = i;
      }
    }
    if (best < 0) break;
    out.splice(best, 2, joined(out[best], out[best + 1]));
  }
  return out;
}

/**
 * Where the day is said aloud: at every step whose day is not the one last said — those told together may take a day in, or several
 * («Monday 8 to Thursday 11 March»). The first step's day is said by the story itself.
 */
export function sayDays(steps: StoryStep[], word: (from: string, till: string) => string): StoryStep[] {
  let now = steps[0]?.days?.[1];
  return steps.map((s, i) => {
    const { when: _, ...rest } = s;
    if (!i || !s.days) return rest;
    const [from, till] = s.days;
    const before = now;
    now = till;
    if (from === till) return from === before ? rest : { ...rest, when: word(from, till) };
    return { ...rest, when: from === before ? `Up to ${word(till, till)}` : word(from, till) };
  });
}

/** Of the groups the money went to, as many as fit; the smallest together. */
export function few<T extends { label: string; fils: number }>(list: T[], max: number): { label: string; fils: number }[] {
  if (list.length <= max) return list;
  const rest = list.slice(max - 1);
  return [...list.slice(0, max - 1), { label: 'The rest', fils: rest.reduce((s, g) => s + g.fils, 0) }];
}

/** A line of several told as one. */
export interface PartLine {
  step?: StoryStep;
  title: string;
  kind: 'in' | 'out' | 'credit';
  fils: number;
}
export function partLines(s: StoryStep): PartLine[] {
  const all = (s.many?.parts ?? []).map((p): PartLine => (p.kind === 'count' ? { step: p, title: partTitle(p), kind: (p.diffFils ?? 0) > 0 ? 'in' : 'out', fils: Math.abs(p.diffFils ?? 0) } : { step: p, title: partTitle(p), kind: p.kind, fils: p.fils }));
  if (all.length <= LINES) return all;
  const rest = all.slice(LINES - 1);
  const credit = s.kind === 'credit';
  const net = rest.reduce((n, l) => n + (l.kind === 'in' ? l.fils : -l.fils), 0);
  const names = [...new Set(rest.map((l) => l.step?.what ?? l.title))].join(', ');
  return [...all.slice(0, LINES - 1), { title: `${rest.length} more: ${names}`, kind: credit ? 'credit' : net > 0 ? 'in' : 'out', fils: Math.abs(net) }];
}

/** The cars that are drawn: the steps' own, those of the lines under a sum. */
export const carsIn = (steps: StoryStep[]): (StoryCar | undefined)[] => [...new Set(steps.flatMap((s) => (s.many ? partLines(s).map((l) => l.step?.car) : [s.car])))];

export interface Scene {
  kind: 'intro' | 'step' | 'outro';
  step?: number;
  at: number;
  dur: number;
  /** When its voice begins; when the money moves (both from the start of the video). */
  sayAt: number;
  landAt: number;
}

/** When each scene begins and ends: as long as its words, a paper — long enough to look at. */
export function timeline(s: Story, clips: { dur: number; turn?: number }[]): { scenes: Scene[]; total: number } {
  const scenes: Scene[] = [];
  let at = 0;
  const add = (kind: Scene['kind'], clip: { dur: number; turn?: number }, least: number, tail: number, step?: number) => {
    const lead = kind === 'intro' ? 0.6 : 0.4;
    const dur = Math.max(least, lead + clip.dur + tail);
    scenes.push({ kind, step, at, dur, sayAt: at + lead, landAt: at + lead + (clip.turn ?? clip.dur * 0.6) });
    at += dur;
  };
  add('intro', clips[0], 3.2, 0.5);
  s.steps.forEach((x, i) => add('step', clips[i + 1], x.docs.length ? Math.max(5, x.docs.length * 2.8) : x.many ? Math.min(7.5, 3 + 0.6 * x.many.parts.length) : 3.6, x.docs.length ? 0.9 : 0.6, i));
  add('outro', clips[clips.length - 1], 7, 2.2);
  return { scenes, total: at };
}
