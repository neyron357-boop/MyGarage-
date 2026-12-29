import type { Part, Question } from './types';

/* Small rules of the page, with nothing of the browser in them (util.test.ts). */

/** The words after `#`: the garage's six letters and the link's sixteen; none — the link was cut on the way. */
export function parseLink(hash: string): { g: string; k: string } | undefined {
  const m = /^#?([A-Za-z0-9]{6})([A-Za-z0-9]{16})$/.exec(hash.trim());
  return m ? { g: m[1], k: m[2] } : undefined;
}

/** A name of its own for a command or a part: letters, digits and «-», never given twice. */
export function uid(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  const x = [...b].map((n) => n.toString(16).padStart(2, '0')).join('');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

/** The garage's clock, whatever the phone's is: DD/MM/YYYY, HH:MM (Dubai moves no clocks). */
export function when(iso: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const s = new Date(t + 4 * 3_600_000).toISOString();
  return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}, ${s.slice(11, 16)}`;
}

export const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

/** A PIN the server would not take: told of at once, before it is typed twice. */
export const weakPin = (p: string) => /^(\d)\1+$/.test(p) || '01234567890'.includes(p) || '09876543210'.includes(p);

/* ---------- The place in a part's name ---------- */

export const SPOTS = ['FRONT', 'REAR', 'LEFT', 'RIGHT', 'UPPER', 'LOWER', 'INNER', 'OUTER'] as const;
const isSpot = (w: string) => (SPOTS as readonly string[]).includes(w.toUpperCase());
export const spotsIn = (name: string): string[] => SPOTS.filter((s) => name.toUpperCase().split(/[^A-Z]+/).includes(s));
/** The name with these places and no other, as the garage writes them: «FRONT LOWER CONTROL ARM LEFT». */
export function withSpots(name: string, spots: string[]): string {
  const had = spotsIn(name).length > 0;
  const bare = name.split(/\s+/).filter((w) => w && !isSpot(w) && !(had && /^(AND|BOTH)$/i.test(w)));
  const sides = spots.filter((s) => s === 'LEFT' || s === 'RIGHT').sort();
  const before = SPOTS.filter((s) => s !== 'LEFT' && s !== 'RIGHT' && spots.includes(s));
  return [...before, ...bare, sides.join(' AND ')].filter(Boolean).join(' ');
}

/** A quantity typed by hand; none — not a number of pieces. */
export function qtyOf(text: string): number | undefined {
  const n = Number(text.trim().replace(',', '.'));
  return text.trim() && Number.isFinite(n) && n > 0 && n <= 999 ? Math.round(n * 100) / 100 : undefined;
}

/** An iPhone records mp4, the others webm; the garage's AI hears both. */
export function voiceType(can: (t: string) => boolean, apple: boolean): string {
  const list = apple ? ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'] : ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
  return list.find(can) ?? '';
}

/* ---------- Questions ---------- */

/** An answer that answers: one of the choices, a number in its limits, some words. */
export function answers(q: Question, v: string | undefined): boolean {
  if (v === undefined) return false;
  if (q.kind === 'pick') return !!q.options?.some((o) => o.v === v);
  const text = v.trim().replace(',', '.');
  if (q.kind === 'number') {
    const n = Number(text);
    return !!text && Number.isFinite(n) && n >= (q.min ?? 0) && n <= (q.max ?? 100_000);
  }
  return !!text;
}
/** Everything needed is said: only then there is something to confirm. */
export const allSaid = (p: Part, said: Record<string, string>) => p.questions.every((q) => (q.need ? answers(q, said[q.k]) : !said[q.k]?.trim() || answers(q, said[q.k])));
/** What goes with the «yes»: the answers that answer. */
export const saidOf = (p: Part, said: Record<string, string>) => Object.fromEntries(p.questions.filter((q) => answers(q, said[q.k])).map((q) => [q.k, said[q.k].trim()]));

/* ---------- Where a part stands ---------- */

export type Tone = 'orange' | 'yellow' | 'green' | 'blue' | 'red' | 'grey';
const TONE: Record<Part['status'], Tone> = {
  legacy: 'grey',
  draft: 'grey',
  clarify: 'orange',
  awaiting: 'yellow',
  confirmed: 'green',
  oem: 'green',
  ready: 'green',
  verified: 'green',
  installed: 'green',
  ordered: 'blue',
  received: 'blue',
  correction: 'red',
  rejected: 'red',
  wrong: 'red',
  returned: 'grey',
  cancelled: 'grey',
};
export const toneOf = (p: Part): Tone => TONE[p.status] ?? 'grey';

/** What the part wants of him now. */
export type Want = 'confirm' | 'check' | 'install' | 'none';
export function wantOf(p: Part): Want {
  if (p.status === 'clarify' || p.status === 'awaiting' || p.status === 'draft') return 'confirm';
  if (p.status === 'received') return 'check';
  if (p.status === 'verified') return 'install';
  return 'none';
}
/** Those waiting first; the rest as the garage gave them. */
export function inOrder(parts: Part[]): Part[] {
  const rank: Record<Want, number> = { confirm: 0, check: 1, install: 2, none: 3 };
  return parts.map((p, i) => ({ p, i })).sort((a, b) => rank[wantOf(a.p)] - rank[wantOf(b.p)] || a.i - b.i).map((x) => x.p);
}
/** «Confirm all» is for these: asked, nothing left to answer, not answered yet. */
export const simple = (p: Part) => (p.status === 'awaiting' || p.status === 'draft') && !p.questions.length && !p.conf;

/** The answers already in the name are not said again beside it. */
export const attrsShown = (p: Part) => p.attrs.filter((a) => !a.toUpperCase().split(/\s+/).every((w) => p.name.toUpperCase().split(/[^A-Z0-9]+/).includes(w)));

const bare = (pn: string) => pn.toUpperCase().replace(/[^A-Z0-9]/g, '');
export const numbersDiffer = (a: string, b: string) => !!bare(a) && !!bare(b) && bare(a) !== bare(b);
