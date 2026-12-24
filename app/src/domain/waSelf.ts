import { dubaiAt, dubaiDate, shiftDay } from './dates';
import type { WaAuto } from './waAuto';

/*
 * What goes to WhatsApp by itself, and what waits for a look (v1.122, the owner, 24/12: «в некоторых операциях чтобы мог добавить
 * автоматическую отправку. Например… после каждого расхода владельцу… хорошая детальная настройка, которую я сам могу отрегулировать и
 * поставить на те операции, на которых я хочу»). Nothing had gone without a tap since v0.84.4 — and nothing does until he picks it:
 * each operation has a mode of its own — not sent · «Проверяю» (as before, «Проверить и отправить») · «Сама». «Сама» goes after a wait of
 * its own (a sum put right, an expense taken off meanwhile — the message follows), not at night, and one switch stops all of it.
 * Here — the rules only: which mode, when it goes. Who sends — services/waSelf.ts, services/waAuto.ts.
 */

export type SelfMode = 'off' | 'ask' | 'self';

export interface SelfRule {
  /** Goes by itself (none, or false — waits for a look). */
  on: boolean;
  /** How long it waits before it goes, minutes (0 — at once). */
  wait?: number;
  /** At night too. */
  night?: boolean;
  /** A larger sum waits for a look, fils (0 — none does). */
  over?: number;
  /** An expense off the camera, with no job yet: goes too, a while later (`SCAN_WAIT`); false — only once its job is picked. */
  noJob?: boolean;
}

export interface WaSelf {
  /** All of it waits for a look again; what was picked is kept. */
  paused: boolean;
  ops: Partial<Record<SelfOp, SelfRule>>;
  /** The quiet hours, minutes of Dubai's day (the same — none). */
  from: number;
  to: number;
}

/** The operations, by whom they go to: each — a switch of that section of the settings («boss.expense» — `waAuto.boss.expense`). */
export const SELF_GROUPS = {
  boss: ['boss.expense', 'boss.payment', 'boss.income', 'boss.invoice', 'boss.estimate', 'boss.daily'],
  work: ['work.checkin', 'work.agreed', 'work.done'],
  client: ['client.done'],
  wash: ['wash.on'],
} as const;
export type SelfGroup = keyof typeof SELF_GROUPS;
export type SelfOp = (typeof SELF_GROUPS)[SelfGroup][number];
export const SELF_OPS = Object.values(SELF_GROUPS).flat() as SelfOp[];

/** With a sum of money in them: never at once — «Отменить» of what was just written down stands for eight seconds. */
const MONEY_OPS: SelfOp[] = ['boss.expense', 'boss.payment', 'boss.income', 'boss.invoice', 'boss.estimate'];
/** The waits offered, minutes. */
export const selfWaits = (op: SelfOp): number[] => (MONEY_OPS.includes(op) ? [2, 5, 15, 60] : [0, 2, 5, 15, 60]);
/** Long enough to put a wrong sum right or add the receipt, short enough to be news. */
export const SELF_WAIT = 2;
/** The sums over which it waits for a look, fils. */
export const SELF_OVERS = [0, 50_000, 100_000, 500_000];
/** The operations with a sum of money that `over` looks at. */
export const SELF_SUMS: SelfOp[] = ['boss.expense', 'boss.payment', 'boss.income'];
/** A receipt off the camera with no job yet waits this long for one to be picked, minutes. */
export const SCAN_WAIT = 15;
/** Older than this many days (yesterday's goes) is not news: typed in after the fact — for a look. */
export const SELF_OLD_DAYS = 1;

export const WA_SELF: WaSelf = { paused: false, ops: {}, from: 22 * 60, to: 8 * 60 };

/** As kept (a part, or none) with the defaults under it; what is not a rule of ours — left out. */
export function waSelfOf(kept?: Partial<WaSelf> | null): WaSelf {
  const minute = (v: unknown, d: number) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(1440, Math.max(0, Math.round(Number(v)))) % 1440 : d);
  const ops: WaSelf['ops'] = {};
  for (const op of SELF_OPS) {
    const r = kept?.ops?.[op];
    if (r && typeof r === 'object') ops[op] = { on: r.on === true, wait: waitOf(r, op), ...(r.night !== undefined ? { night: !!r.night } : {}), ...(Number(r.over) > 0 ? { over: Math.round(Number(r.over)) } : {}), ...(r.noJob === false ? { noJob: false } : {}) };
  }
  return { paused: kept?.paused === true, ops, from: minute(kept?.from, WA_SELF.from), to: minute(kept?.to, WA_SELF.to) };
}

// (the day's report is made when the cash is counted: nothing in it to wait for)
// («Готово» to a company is the invoice made: the car itself is often finished a little after — v1.56.1)
const waitOf = (r: SelfRule | undefined, op: SelfOp): number =>
  r?.wait !== undefined && Number.isFinite(r.wait) ? Math.min(24 * 60, Math.max(MONEY_OPS.includes(op) ? SELF_WAIT : 0, Math.round(r.wait))) : op === 'boss.daily' ? 0 : op === 'client.done' ? 15 : SELF_WAIT;
const split = (op: SelfOp) => op.split('.') as [SelfGroup, string];
const flags = (s: WaAuto, g: SelfGroup) => s[g] as unknown as Record<string, boolean>;

/** Kept settings put back from a copy (v1.122): they may be of another time — nothing goes by itself until it is switched on again. */
export function pausedCopy<T extends { ops?: unknown } | undefined>(kept: T): T {
  const any = Object.values((kept?.ops ?? {}) as Record<string, SelfRule | undefined>).some((r) => r?.on);
  return any ? { ...kept, paused: true } : kept;
}

/** An operation's rule, whole. The evening's report of the day goes at night too: it is made when the cash is counted. */
export function ruleOf(s: WaAuto, op: SelfOp): Required<SelfRule> {
  const r = s.self.ops[op];
  return { on: r?.on === true, wait: waitOf(r, op), night: r?.night ?? op === 'boss.daily', over: r?.over ?? 0, noJob: r?.noJob !== false };
}

/** What was picked for it. */
export function modeOf(s: WaAuto, op: SelfOp): SelfMode {
  const [g, key] = split(op);
  if (!flags(s, g).on || !flags(s, g)[key]) return 'off';
  return ruleOf(s, op).on ? 'self' : 'ask';
}

/** The chat it goes to (a company's own group is on its card — `undefined` here). */
export const chatOf = (s: WaAuto, op: SelfOp): string | undefined => {
  const g = split(op)[0];
  return g === 'client' ? undefined : s[g].to?.chat;
};

/** Does it go by itself now: picked so, not stopped, and there is somebody to send it to. */
export const goesSelf = (s: WaAuto, op: SelfOp): boolean => !s.self.paused && modeOf(s, op) === 'self' && (op.startsWith('client.') || !!chatOf(s, op));

/** Words with money in them: never into a group (the owner's rule), whatever was typed into a complaint or a line. */
const MONEY_WORDS = /\b(aed|dhs?|dirhams?)\b|дирхам|дхс/i;
/**
 * May it go without a look: the garage's money — only into a person's chat, never the one of the work group, the wash or a company;
 * to a group — no money in the words and no document. What may not waits in «Проверить и отправить».
 */
export function mayGoSelf(s: WaAuto, op: SelfOp, x: { chat?: string; words: string; paper: boolean; groups: string[] }): boolean {
  if (op.startsWith('boss.')) return !!x.chat && !x.chat.endsWith('@g.us') && ![s.work.to?.chat, s.wash.to?.chat, ...x.groups].includes(x.chat);
  return !x.paper && !MONEY_WORDS.test(x.words);
}
/** Can «Авто» be picked for it at all: the owner's chat is a group (the garage's, a company's) — everything with money waits for a look. */
export const canBeSelf = (s: WaAuto, op: SelfOp, groups: string[] = []): boolean => {
  const chat = chatOf(s, op);
  return !chat || mayGoSelf(s, op, { chat, words: '', paper: false, groups });
};

/**
 * A mode picked: what to write in the settings. A section off as a whole (the boss picked in passing from the send sheet — his reports
 * never turned on) comes on with this operation alone, not with all that stood behind it. The first one put on «Авто» lifts a pause left
 * from before: it stopped nothing, and nobody remembers it.
 */
export function withMode(s: WaAuto, op: SelfOp, mode: SelfMode): { section: Record<string, boolean>; self: Partial<WaSelf> } {
  const [g, key] = split(op);
  const was = flags(s, g);
  const others = !was.on && g !== 'wash' ? Object.fromEntries(SELF_GROUPS[g].map((o) => [split(o)[1], false])) : {};
  return {
    section: mode === 'off' ? { [key]: false } : { ...others, on: true, [key]: true },
    // (its wait is kept for the next time)
    self: {
      ops: { ...s.self.ops, [op]: { ...s.self.ops[op], on: mode === 'self' } },
      ...(mode === 'self' && s.self.paused && !SELF_OPS.some((o) => o !== op && modeOf(s, o) === 'self') ? { paused: false } : {}),
    },
  };
}

const minuteOf = (ms: number) => {
  const d = new Date(ms + 4 * 60 * 60_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
/** Is this minute of Dubai's day inside the quiet hours. */
export const isNight = (s: Pick<WaSelf, 'from' | 'to'>, ms: number): boolean => {
  const m = minuteOf(ms);
  return s.from === s.to ? false : s.from < s.to ? m >= s.from && m < s.to : m >= s.from || m < s.to;
};

/** When a message made now goes: after its wait; at night — in the morning, unless it goes at night too. */
export function selfAt(rule: Pick<Required<SelfRule>, 'wait' | 'night'>, s: Pick<WaSelf, 'from' | 'to'>, now: number): number {
  const at = now + rule.wait * 60_000;
  if (rule.night || !isNight(s, at)) return at;
  const day = dubaiDate(new Date(at));
  // (past midnight the morning is this day's)
  const morning = (d: string) => Date.parse(dubaiAt(d, Math.floor(s.to / 60), s.to % 60));
  return morning(day) > at ? morning(day) : morning(shiftDay(day, 1));
}

/** The operation a message prepared by itself is of, by its key (services/waAuto.ts makes them); one sent by a tap — none. */
export function opOfKey(key: string): SelfOp | undefined {
  const [a, b] = key.split(':');
  if (a === 'wash') return 'wash.on';
  const op = `${a}.${a === 'work' && b === 'added' ? 'agreed' : b}` as SelfOp;
  return SELF_OPS.includes(op) ? op : undefined;
}
