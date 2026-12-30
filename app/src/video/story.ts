import type { DayWay } from '../domain/dayReport';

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
  whats: Map<string, number>;
}

export interface StoryStep {
  key: string;
  kind: 'in' | 'out' | 'count';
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
  /** Told on its own as long as there is room (this very car's, a count). */
  keep?: boolean;
  /** Several told as one (`fold`): how many, what came and what went; what the counts among them found over or short — no money paid. */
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

/** What is left, said after a step — the same thing in a few turns of speech. */
export function leftWords(s: StoryStep, at: number, purse: Story['purse'] = 'cash'): string {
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
  return { ...s, title: titleOk ? title : s.title, say: sayOk ? (/[.!?]$/.test(say) ? say : `${say}.`) : s.say };
}

/** Everything said, in the order it is said: the start, each step, the end. */
export function spokenLines(s: Story): string[] {
  return [s.intro, ...s.steps.map((x, i) => [x.when && `${x.when}.`, x.say, leftWords(x, i, s.purse)].filter(Boolean).join(' ')), s.outro];
}

/* ---------- A long story made short ---------- */

/** So many steps are told one by one: about three minutes. */
export const STEPS = 20;

const partOf = (s: StoryStep): Many =>
  s.many ?? {
    n: s.kind === 'count' ? 0 : 1,
    inFils: s.kind === 'in' ? s.fils : 0,
    outFils: s.kind === 'out' ? s.fils : 0,
    countFils: s.kind === 'count' ? (s.diffFils ?? 0) : 0,
    whats: s.kind === 'count' ? new Map() : new Map([[s.what ?? s.title, s.fils]]),
  };
const outOf = (s: StoryStep) => partOf(s).outFils;
const lower = (w: string) => (/^[A-Z][a-z]/.test(w) ? w[0].toLowerCase() + w.slice(1) : w);
const signed2 = (fils: number) => `${fils < 0 ? '−' : '+'}${sum2(fils)}`;

function joined(a: StoryStep, b: StoryStep): StoryStep {
  const [p, q] = [partOf(a), partOf(b)];
  const inFils = p.inFils + q.inFils;
  const outFils = p.outFils + q.outFils;
  const countFils = p.countFils + q.countFils;
  const n = p.n + q.n;
  const net = inFils - outFils + countFils;
  const whats = new Map(p.whats);
  for (const [w, f] of q.whats) whats.set(w, (whats.get(w) ?? 0) + f);
  const names = [...whats].sort((x, y) => y[1] - x[1]).map(([w]) => w);
  const few = names.slice(0, 3);
  const mixed = inFils > 0 && outFils > 0;
  const came = inFils > 0;
  const heard = few.map(lower);
  const list = names.length > 3 ? `${heard.join(', ')} and more` : heard.length > 1 ? `${heard.slice(0, -1).join(', ')} and ${heard[heard.length - 1]}` : heard[0];
  // A count's difference is said as what it is: found short or over, not one more payment.
  const count = countFils ? `${n ? 'The count was' : 'The cash was counted:'} ${saidDiff(countFils)}.` : n ? '' : 'The cash was counted.';
  const title = !n ? 'Cash counted' : countFils && came !== net > 0 ? `${n} ${n > 1 ? 'payments' : 'payment'} and a count` : mixed ? `${n} movements` : came ? `${n} ${n > 1 ? 'payments' : 'payment'} received` : `${n} ${n > 1 ? 'payments' : 'payment'}`;
  const sub = [mixed ? `In ${sum2(inFils)} · Out ${sum2(outFils)}` : came && countFils ? `In ${sum2(inFils)}` : few.join(', ') + (names.length > 3 ? '…' : ''), countFils ? `Count ${signed2(countFils)}` : ''].filter(Boolean).join(' · ');
  const say = !n
    ? ''
    : mixed
      ? `${n} movements: ${saidSum(inFils)} came in, ${spoken(outFils)} went out.`
      : `${n} ${n > 1 ? 'payments' : 'payment'}${came ? ' came in' : ''}, ${saidSum(came ? inFils : outFils)}${n > 1 ? ' in all' : ''}: ${list}.`;
  const earlier = (a.earlier ?? 0) + (b.earlier ?? 0);
  return {
    key: a.key,
    kind: net > 0 ? 'in' : 'out',
    way: a.way === b.way ? a.way : 'cash',
    icon: 'receipt',
    fils: Math.abs(net),
    cashFils: b.cashFils ?? a.cashFils,
    ...(earlier ? { earlier } : {}),
    title,
    sub,
    say: [say, count].filter(Boolean).join(' '),
    facts: '',
    docs: [],
    ...(a.days && b.days ? { days: [a.days[0], b.days[1]] as [string, string] } : {}),
    many: { n, inFils, outFils, countFils, whats },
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
      // (a count that found nothing is no movement)
      if ([a, b].some((s) => s.kind === 'count' && !s.diffFils)) continue;
      const [p, q] = [partOf(a), partOf(b)];
      const ins = p.inFils + q.inFils;
      const outs = p.outFils + q.outFils;
      const cost = (ins + outs + Math.abs(p.countFils) + Math.abs(q.countFils) + 1) * (ins && outs ? 3 : 1) * (a.days?.[0] === b.days?.[1] ? 1 : 2) * (a.keep || b.keep ? 6 : 1);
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
  s.steps.forEach((x, i) => add('step', clips[i + 1], x.docs.length ? Math.max(5, x.docs.length * 2.8) : 3.6, x.docs.length ? 0.9 : 0.6, i));
  add('outro', clips[clips.length - 1], 7, 2.2);
  return { scenes, total: at };
}
