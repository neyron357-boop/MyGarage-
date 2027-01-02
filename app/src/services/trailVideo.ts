import { dubaiDate } from '../domain/dates';
import { paperOf } from '../domain/paperLines';
import type { LedgerEntry } from '../domain/ledger';
import { formatPlate, hasPlate } from '../domain/plates';
import type { Media } from '../domain/types';
import { fold, saidLeft, saidSum, sayDays, spoken, STEPS, sum2, type StoryCar, type StoryStep, type StorySum } from '../video/story';
import { coverOf } from './cover';
import { DAY_LANG } from './dayReport';
import { carsOf, personOf, onCredit, showCars, showPapers, stepOf, tidy, workDone, type Told } from './dayVideo';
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

/** The money itself — a debt paid for one job: that job's — and the photos of the cars, by their ids. */
export async function trailCars(d: TrailData) {
  const e = d.trail.entry;
  const one = d.jobs.length === 1 ? d.jobs[0] : undefined;
  const head: LedgerEntry = !e.orderId && one && !d.spread ? { ...e, orderId: one.id } : e;
  const job = d.orders.get(e.orderId ?? '') ?? one;
  const list = [head, ...d.trail.rows.map((r) => r.e), ...d.trail.credits.map((x) => x.e)];
  const [photoOf, photo] = await Promise.all([carsOf(list, d.orders), job && coverOf(job.vehicleId, job)]);
  return { head, job, photo, photoOf, ids: [photo, ...list.map(photoOf)].map((id) => id ?? '').join() };
}

export async function trailStory(d: TrailData): Promise<Told> {
  const t = d.trail;
  const w = words(d);
  const cash = t.purse === 'cash';
  const { head, job, photo, photoOf } = await trailCars(d);
  const done = await workDone([head, ...t.rows.map((r) => r.e)].flatMap((e) => (e.kind === 'in' && e.orderId ? [e.orderId] : [])));
  const media = new Map([...d.photos.values(), ...d.onCredit.photos.values()].flat().map((m) => [m.id, m]));
  const sinceIds = new Set(t.credits.flatMap((x) => (x.e.date >= head.date ? [x.e.id] : [])));
  const step = (e: LedgerEntry, leftFils: number, to?: string, earlier?: number): StoryStep => {
    const buy = e.source === 'credit' ? d.purchases.get(e.id) : undefined;
    const of = d.wholes.get(trailKey(e));
    // (their photos' ids for now: read only for the steps that are told one by one)
    const s = stepOf({ e, leftFils, fresh: !!e.credit && sinceIds.has(e.credit.expenseId), photo: photoOf(e), docs: papers(d.photos.get(trailKey(e)), 3).map((m) => m.id), bought: buy && paperOf(buy).lines }, d, w, done);
    const tag = [s.tag, to === 'car' ? w.to('car') : '', of ? `Part of ${sum2(of)}` : ''].filter(Boolean).join(' · ');
    return { ...s, days: [e.date, e.date], ...(tag ? { tag } : {}), ...(to === 'car' ? { keep: true } : {}), ...(earlier ? { earlier } : {}) };
  };
  const raw = [step(head, t.startFils), ...t.rows.map((r) => step(r.e, r.leftFils, r.to, r.earlierFils))];
  // What was taken on credit meanwhile (no money of this trail): after it.
  const credits = onCredit(
    t.credits.map(({ e, leftFils, own }) => {
      const of = d.onCredit.wholes.get(trailKey(e));
      const s = stepOf({ e, owed: leftFils, photo: photoOf(e), docs: papers(d.onCredit.photos.get(trailKey(e)), 3).map((m) => m.id) }, d, w, done);
      const tag = [own ? w.to('car') : '', of ? `Part of ${sum2(of)}` : ''].filter(Boolean).join(' · ');
      return { ...s, days: [e.date, e.date] as [string, string], ...(tag ? { tag } : {}), ...(own ? { keep: true } : {}) };
    }),
  );
  const takenFils = t.credits.reduce((n, x) => n + x.e.amountFils, 0);
  const owedFils = t.credits.reduce((n, x) => n + x.leftFils, 0);
  const steps: StoryStep[] = [...sayDays(fold(raw, STEPS - credits.length, 1), daysSaid), ...credits].map((s) => ({ ...s, ...(s.days ? { day: daysWord(...s.days) } : {}) }));

  const e = head;
  const v = d.vehicles.get(e.vehicleId ?? job?.vehicleId ?? '');
  const person = personOf(d.customers.get(e.customerId ?? job?.customerId ?? d.jobs[0]?.customerId ?? ''));
  const sub = [v ? tidy(w.car(v)) : '', v ? formatPlate(v.plate, DAY_LANG) : '', person].filter(Boolean).join(' · ');
  const own: StoryCar | undefined = v && { ...(steps[0].car ?? { name: tidy(w.car(v)), ...(hasPlate(v.plate) ? { plate: v.plate } : {}) }), ...(photo && !steps[0].car ? { photo } : {}) };
  const [missing, late] = await Promise.all([showPapers(steps, media), showCars(steps, own)]);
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
    takenFils ? `On credit, ${saidSum(takenFils)} ${saidSum(takenFils).startsWith('1 ') ? 'was' : 'were'} taken${!owedFils ? ', and all of it is paid' : owedFils < takenFils ? `, and ${saidSum(owedFils)} of it is not paid yet` : ', and nothing of it is paid yet'}.` : '',
    t.unpaidFils && t.unpaidFils === owedFils ? `${owedFils === takenFils ? 'It is all' : 'What is not paid of it is'} for ${d.jobs.length > 1 ? 'these cars' : 'this car'}.` : '',
    t.unpaidFils && t.unpaidFils < owedFils ? `Of that, ${saidSum(t.unpaidFils)} ${saidSum(t.unpaidFils) === '1 dirham' ? 'is' : 'are'} for ${d.jobs.length > 1 ? 'these cars' : 'this car'}.` : '',
  ];
  return {
    missing,
    late,
    story: {
      garage: d.settings.name,
      kicker: w.w('title'),
      head: `${sum2(e.amountFils)} AED`,
      date: daysWord(e.date, t.till),
      sub,
      ...(own ? { car: own } : {}),
      ...(person ? { who: person } : {}),
      purse: t.purse,
      panel: cash ? 'Cash in hand' : 'Left of this money',
      ends: ['Before', t.till >= dubaiDate() ? 'Now' : 'End'],
      intro: `Where did the ${saidSum(e.amountFils)} go? The money came on ${day}.${t.beforeFils > 0 ? ` There were ${spoken(t.beforeFils)} dirhams in cash before it.` : ''}`,
      startFils: t.beforeFils,
      endFils: t.leftFils,
      steps,
      sums,
      ...(takenFils ? { owes: [{ label: 'Taken on credit', fils: takenFils, tone: 'we' as const }, { label: t.unpaidFils && t.unpaidFils === owedFils && d.jobs.length < 2 ? 'Not paid, this car' : 'Not paid of it', fils: owedFils, tone: owedFils ? ('we' as const) : ('us' as const) }] } : {}),
      leftLabel: cash ? 'Left in cash' : 'Left of this money',
      notes: [...(t.unpaidFils && t.unpaidFils < owedFils ? [`${w.w(d.jobs.length > 1 ? 'unpaidMany' : 'unpaid')}: ${sum2(t.unpaidFils)}`] : []), ...(cash ? [] : ['Counted from this payment — not the bank balance'])],
      // (this car first: that is what is asked of the customer's money)
      went: t.groups.slice().sort((a, b) => Number(b.to === 'car') - Number(a.to === 'car') || b.fils - a.fils).map((g) => ({ label: w.to(g.to), fils: g.fils })),
      outro: outro.filter(Boolean).join(' '),
    },
  };
}
