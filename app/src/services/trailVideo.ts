import { dubaiDate } from '../domain/dates';
import { paperOf } from '../domain/paperLines';
import type { LedgerEntry } from '../domain/ledger';
import { formatPlate } from '../domain/plates';
import type { Media } from '../domain/types';
import { fold, saidLeft, saidSum, sayDays, spoken, STEPS, sum2, type Story, type StoryStep, type StorySum } from '../video/story';
import { DAY_LANG } from './dayReport';
import { personOf, showPapers, stepOf, tidy, workDone } from './dayVideo';
import { trailKey, words, type TrailData } from './moneyTrail';

/*
 * Where one money that came in went, as a story for the owner's video (the manager: «по каждому поступлению как видео… шаг за шагом… каждый
 * раз показывает остаток»): the figures and the photos of its PDF (services/moneyTrail.ts) — the money itself, then each movement after it
 * with what was left. A long one is told in twenty steps, the small ones together: what is left after each is still the book's.
 */

const at = (day: string) => new Date(`${day}T12:00:00+04:00`);
const say = (day: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { ...o, timeZone: 'Asia/Dubai' }).format(at(day));
const dayMonth = (day: string) => say(day, { day: 'numeric', month: 'long' });
const whole = (day: string) => say(day, { day: 'numeric', month: 'long', year: 'numeric' });

/** «27 – 30 December 2026». */
export function daysWord(from: string, till: string): string {
  if (from === till) return whole(till);
  if (from.slice(0, 7) === till.slice(0, 7)) return `${say(from, { day: 'numeric' })} – ${whole(till)}`;
  return from.slice(0, 4) === till.slice(0, 4) ? `${dayMonth(from)} – ${whole(till)}` : `${whole(from)} – ${whole(till)}`;
}

/** Said aloud: «Monday 8 March», «Monday 8 to Thursday 11 March». */
function daysSaid(from: string, till: string): string {
  const full = (day: string) => say(day, { weekday: 'long', day: 'numeric', month: 'long' });
  if (from === till) return full(till);
  return `${from.slice(0, 7) === till.slice(0, 7) ? say(from, { weekday: 'long', day: 'numeric' }) : full(from)} to ${full(till)}`;
}

/** Its papers: the receipt first, a signature only when there is nothing else; no more than can be looked at. */
function papers(list: Media[] | undefined, max: number): Media[] {
  const own = (list ?? []).filter((m) => m.slot !== 'signature');
  return (own.length ? own : (list ?? [])).slice(0, max);
}

export async function trailStory(d: TrailData): Promise<{ story: Story; missing: number }> {
  const t = d.trail;
  const w = words(d);
  const cash = t.purse === 'cash';
  const head = t.entry;
  const done = await workDone([head, ...t.rows.map((r) => r.e)].flatMap((e) => (e.kind === 'in' && e.orderId ? [e.orderId] : [])));
  const media = new Map([...d.photos.values()].flat().map((m) => [m.id, m]));
  const step = (e: LedgerEntry, leftFils: number, to?: string, earlier?: number): StoryStep => {
    const buy = e.source === 'credit' ? d.purchases.get(e.id) : undefined;
    const of = d.wholes.get(trailKey(e));
    // (their photos' ids for now: read only for the steps that are told one by one)
    const s = stepOf({ e, leftFils, docs: papers(d.photos.get(trailKey(e)), 3).map((m) => m.id), bought: buy && paperOf(buy).lines }, d, w, done);
    const tag = [s.tag, to === 'car' ? w.to('car') : '', of ? `Part of ${sum2(of)}` : ''].filter(Boolean).join(' · ');
    return { ...s, days: [e.date, e.date], ...(tag ? { tag } : {}), ...(to === 'car' ? { keep: true } : {}), ...(earlier ? { earlier } : {}) };
  };
  const raw = [step(head, t.startFils), ...t.rows.map((r) => step(r.e, r.leftFils, r.to, r.earlierFils))];
  const steps: StoryStep[] = sayDays(fold(raw, STEPS, 1), daysSaid).map((s) => ({ ...s, ...(s.days ? { day: daysWord(...s.days) } : {}) }));
  const missing = await showPapers(steps, media);

  const e = head;
  const job = d.orders.get(e.orderId ?? '') ?? (d.jobs.length === 1 ? d.jobs[0] : undefined);
  const v = d.vehicles.get(e.vehicleId ?? job?.vehicleId ?? '');
  const person = personOf(d.customers.get(e.customerId ?? job?.customerId ?? d.jobs[0]?.customerId ?? ''));
  const sub = [v ? tidy(w.car(v)) : '', v ? formatPlate(v.plate, DAY_LANG) : '', person].filter(Boolean).join(' · ');
  const sums: StorySum[] = [
    ...(t.beforeFils ? [{ label: w.w('before'), fils: t.beforeFils, tone: 'ink' as const }] : []),
    { label: w.w('received'), fils: e.amountFils, tone: 'in' },
    ...(t.otherInFils ? [{ label: w.w('other'), fils: t.otherInFils, tone: 'in' as const }] : []),
    ...(t.earlierFils ? [{ label: w.w('earlierIn'), fils: t.earlierFils, tone: 'in' as const }] : []),
    { label: w.w('out'), fils: t.outFils, tone: 'out' },
    ...(t.countFils ? [{ label: w.w('count'), fils: Math.abs(t.countFils), tone: t.countFils < 0 ? ('out' as const) : ('in' as const) }] : []),
  ];
  const day = daysSaid(e.date, e.date);
  const left = saidLeft(t.leftFils);
  const outro = [
    `So, ${saidSum(e.amountFils)} came in.`,
    t.otherInFils ? `${t.otherInFils < 100 ? saidSum(t.otherInFils) : spoken(t.otherInFils)} more came in after that.` : '',
    t.outFils ? `${spoken(t.outFils)} went out.` : 'Nothing was spent since.',
    t.earlierFils ? `${t.earlierFils < 100 ? saidSum(t.earlierFils) : spoken(t.earlierFils)} of that came from earlier money.` : '',
    t.leftFils ? `${left} ${cash ? `dirhams are left in cash` : 'dirhams are left of this money'}.` : `Nothing is left${cash ? ' in cash' : ' of it'}.`,
    t.unpaidFils ? `For ${d.jobs.length > 1 ? 'these cars' : 'this car'}, ${saidSum(t.unpaidFils)} ${saidSum(t.unpaidFils) === '1 dirham' ? 'is' : 'are'} still to be paid to the shops.` : '',
  ];
  return {
    missing,
    story: {
      garage: d.settings.name,
      kicker: w.w('title'),
      head: `${sum2(e.amountFils)} AED`,
      date: daysWord(e.date, t.till),
      sub,
      purse: t.purse,
      panel: cash ? 'Cash in hand' : 'Left of this money',
      ends: ['Before', t.till >= dubaiDate() ? 'Now' : 'End'],
      intro: `Where did the ${saidSum(e.amountFils)} go? The money came on ${day}.${t.beforeFils > 0 ? ` There were ${spoken(t.beforeFils)} dirhams in cash before it.` : ''}`,
      startFils: t.beforeFils,
      endFils: t.leftFils,
      steps,
      sums,
      leftLabel: cash ? 'Left in cash' : 'Left of this money',
      notes: [...(t.unpaidFils ? [`${w.w(d.jobs.length > 1 ? 'unpaidMany' : 'unpaid')}: ${sum2(t.unpaidFils)}`] : []), ...(cash ? [] : ['Counted from this payment — not the bank balance'])],
      // (this car first: that is what is asked of the customer's money)
      went: t.groups.slice().sort((a, b) => Number(b.to === 'car') - Number(a.to === 'car') || b.fils - a.fils).map((g) => ({ label: w.to(g.to), fils: g.fils })),
      outro: outro.filter(Boolean).join(' '),
    },
  };
}
