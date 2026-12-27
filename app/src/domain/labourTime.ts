import { liveLines } from './flow';
import { byPosition, lineName } from './items';
import { bareName, plainLabour, workSaid } from './labourName';
import { linesByGroup } from './lineGroups';
import { isLabourCharge } from './linePrices';
import type { Lang, Order, OrderItem, Vehicle } from './types';

/*
 * How long the labour takes (v1.130, the owner's note №152: «мне нужно чтобы тут показывало время работы. ИИ мастерской должен
 * анализировать объём работы и выдать примерное время работы в диапазонах. Умное время, исходя из автомобиля и тд»): what the garage's
 * AI is asked — the car and all the garage itself does on it — and what of its answer is shown, a range on the labour charge. One a
 * group of the job. It is about these very parts and this car (`key`): anything of them changed — not shown until it is said anew.
 * Pure; asked and kept by services/labourTime.ts.
 */

/** The question's version: another one — every time is asked anew. */
const TIME_V = 1;
/** How sure the AI must be of the work to have its time shown. */
const TIME_SURE = 0.5;
/** Longer than this (minutes) is no estimate of one visit's work. */
const TIME_MOST = 200 * 60;

export interface TimeAsk {
  /** The labour charge that shows it (the group's last). */
  itemId: string;
  key: string;
  car: string;
  parts: string[];
  work: string[];
}

export type LabourTime = NonNullable<OrderItem['labourTime']>;

const isCharge = (i: OrderItem): boolean => i.kind === 'labor' && !i.outsource && isLabourCharge(i.titleEn || i.titleRu || '');
const nameOf = (i: OrderItem): string => lineName((i.titleEn || i.titleRu || '').trim());

/**
 * The parts with how many of each, in one order whatever the lines' is (a line moved is the same work). A part and its copy side by side
 * («PADS (ORIGINAL)», «PADS (COPY)») are one part, as to the labour charge.
 */
function partsOf(lines: OrderItem[]): string[] {
  const seen = new Map<string, Map<string, number>>();
  for (const i of lines) {
    if (i.kind !== 'part') continue;
    const full = nameOf(i);
    const bare = bareName(full);
    if (!bare) continue;
    const kinds = seen.get(bare) ?? new Map<string, number>();
    kinds.set(full, (kinds.get(full) ?? 0) + (i.qty || 1));
    seen.set(bare, kinds);
  }
  return [...seen].map(([name, kinds]) => ((n) => (n > 1 ? `${n} x ${name}` : name))(Math.max(...kinds.values()))).sort();
}

/** What a labour charge says of the work by itself — words typed by hand; none — it is named by the parts. */
const ownWords = (i: OrderItem): string => (i.ownName || !plainLabour(i.titleEn || i.titleRu || '') ? workSaid(i.titleEn || i.titleRu || '') : '');

/** The job's questions: a group with a labour charge and work to time — one. */
export function timeAsks(order: Pick<Order, 'lineGroups' | 'groupOn'>, items: OrderItem[], car: Pick<Vehicle, 'make' | 'model' | 'year' | 'engine'> | undefined): TimeAsk[] {
  const name = [car?.year, car?.make, car?.model, car?.engine].filter(Boolean).join(' ').trim();
  return linesByGroup(order, items).flatMap((group) => {
    const lines = liveLines(group).sort(byPosition);
    const charge = lines.filter(isCharge).at(-1);
    if (!charge) return [];
    const parts = partsOf(lines);
    // Its other work done here (a repair, a service) — not what another shop does, nor a service the parts brought (an alignment).
    const work = [...new Set(lines.filter((i) => i.kind === 'labor' && !i.outsource && !i.follow).map((i) => (isCharge(i) ? ownWords(i) : nameOf(i))).filter(Boolean))].sort();
    if (!parts.length && !work.length) return [];
    return [{ itemId: charge.id, key: [TIME_V, name.toUpperCase(), parts.join('|'), work.join('|')].join('#'), car: name, parts, work }];
  });
}

/** The time a charge shows: said of the very work and car it is for now. */
export const timeShown = (i: Pick<OrderItem, 'labourTime'> | undefined, ask: Pick<TimeAsk, 'key'>): LabourTime | undefined =>
  i?.labourTime?.key === ask.key && i.labourTime.hi > 0 ? i.labourTime : undefined;

/**
 * The AI's answer as it is kept (minutes): in quarters of an hour up to an hour and a half, then in halves, from ten hours on — whole hours; always
 * a range. Not sure of the work, or no sense in it — nothing to show (kept as 0–0: not asked again).
 */
export function timeSaid(r: { min?: unknown; max?: unknown; sure?: unknown } | undefined): Pick<LabourTime, 'lo' | 'hi'> {
  const [a, b, sure] = [Number(r?.min), Number(r?.max), Number(r?.sure)];
  if (!(a > 0) || !(b >= a) || !(b <= TIME_MOST) || !(sure >= TIME_SURE)) return { lo: 0, hi: 0 };
  const step = b <= 90 ? 15 : b < 600 ? 30 : 60;
  const lo = Math.max(step, Math.round(a / step) * step);
  return { lo, hi: Math.max(lo + step, Math.round(b / step) * step) };
}

/** «30–45 мин», «60–75 мин», «1.5–2 ч», «12–16 h». */
export function timeText({ lo, hi }: Pick<LabourTime, 'lo' | 'hi'>, lang: Lang): string {
  if (hi <= 90 || lo % 30 || hi % 30) return `${lo}–${hi}\u00a0${lang === 'ru' ? 'мин' : 'min'}`;
  return `${lo / 60}–${hi / 60}\u00a0${lang === 'ru' ? 'ч' : 'h'}`;
}
