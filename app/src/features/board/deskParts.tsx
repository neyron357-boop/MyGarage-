import { IconBuildingFactory2, IconCash, IconClock, IconRepeat, type Icon } from '@tabler/icons-react';
import type { TFunction } from 'i18next';
import type { CSSProperties } from 'react';
import type { Phase } from '../../domain/flow';
import type { JobStatus } from '../../domain/jobStatus';
import { formatPhone } from '../../domain/phone';
import type { OrderBundle } from '../../services/orders';
import type { JobFacts } from './jobFacts';

/*
 * What the ways to see the PC's board have in common (DeskBoard.tsx — the cards, the table; BoardSplit.tsx — the list with the job
 * beside it): a car of the board, whose it is, the small signs of what waits on it.
 */

export type DeskJob = { b: OrderBundle; phase: Phase; st: JobStatus };
export type At = { x: number; y: number };
export type OnMenu = (j: DeskJob, at: At) => void;

/** A step's colour for a dot, a pill and their words. */
export const toneVars = (tone: string) => ({ '--c': `var(--mantine-color-${tone}-6)`, '--c-ink': `var(--mantine-color-${tone}-light-color)` }) as CSSProperties;

/** Whose car it is: the company, the person, else the number to call. */
export const whoOf = (b: OrderBundle) => {
  const c = b.customer;
  return (c.type === 'company' && c.companyName ? c.companyName : c.name) || (c.phone ? formatPhone(c.phone) : '');
};

/** What else to know at a glance, each a small symbol of its colour (its name under the mouse — `DeskTips`). */
type Mark = { key: string; icon: Icon; color: string; label: string };
function marksOf(f: JobFacts, phase: Phase, t: TFunction): Mark[] {
  return (
    [
      f.outside && { key: 'outside', icon: IconBuildingFactory2, color: 'teal', label: t('flags.outside') },
      f.flags.debt && phase !== 'debt' && { key: 'debt', icon: IconCash, color: 'red', label: t('flags.debt') },
      f.flags.warranty && { key: 'warranty', icon: IconRepeat, color: 'grape', label: t('flags.warranty') },
    ] as (Mark | false)[]
  ).filter((x): x is Mark => !!x);
}

/** Its small signs: work outside, a debt, a car under warranty. */
export function MarkSigns({ f, phase, t }: { f: JobFacts; phase: Phase; t: TFunction }) {
  return (
    <>
      {marksOf(f, phase, t).map((x) => (
        <span key={x.key} className="dmark" data-tip={x.label} style={{ color: `var(--mantine-color-${x.color}-6)` }}>
          <x.icon size={14} stroke={2.2} aria-label={x.label} />
        </span>
      ))}
    </>
  );
}

/** The time promised (orange, red once it has passed). */
export function DueSign({ f, t }: { f: JobFacts; t: TFunction }) {
  if (!f.due) return null;
  return (
    <span className="ddue tnum" data-late={f.dueLate || undefined} data-tip={`${t('job.due')}: ${f.dueText}`}>
      <IconClock size={12} stroke={2.4} aria-hidden />
      {f.dueText}
    </span>
  );
}

/** Both, at the end of a card's or a line's status. */
export function Marks({ f, phase, t }: { f: JobFacts; phase: Phase; t: TFunction }) {
  if (!marksOf(f, phase, t).length && !f.due) return null;
  return (
    <span className="dmarks">
      <MarkSigns f={f} phase={phase} t={t} />
      <DueSign f={f} t={t} />
    </span>
  );
}
