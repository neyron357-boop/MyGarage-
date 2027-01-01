import { IconArrowDownLeft, IconArrowUpRight, IconCash, IconClockDollar, IconUserDollar, type Icon } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { dubaiDate, monthRange, monthWord } from '../../domain/dates';
import { cashToday, periodTotals } from '../../domain/ledger';
import { formatAed } from '../../domain/money';
import { keepTogether } from '../../domain/nbsp';
import { loadOwing, type Owing } from '../../services/debts';
import { loadLedger } from '../../services/ledger';
import { cashState } from '../../services/money';
import { Money } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useDubaiDay, useLang, useScreenLiveQuery } from '../../ui/hooks';

/*
 * «Деньги» at a glance (v1.19.6, the owner: «финансы — самый важный модуль… максимально качественно и понятно, особенно на ПК…
 * чтобы все блоки и информация были гармонично расположены и упакованы»): on a PC's wide screen, above the tabs, five tiles —
 * the cash in the box now, money in and out this month (with its ways under it), what customers owe, what the garage owes; a
 * click on one is its tab. On a phone the cash is the screen's title (MoneyTill.tsx) — this band is the PC's.
 */

export interface Glance extends Owing {
  box: number;
  /** By how much the cash changed since the morning (v1.164, №38 — on a phone in the screen's head). */
  since: number;
  inFils: number;
  outFils: number;
  inWays: { cash: number; card: number; outside: number };
  outWays: { cash: number; card: number; outside: number };
  credit: number;
}

export async function loadGlance(today = dubaiDate()): Promise<Glance> {
  const [cash, book, owing] = await Promise.all([cashState(), loadLedger(), loadOwing()]);
  const [from, to] = monthRange(today.slice(0, 7));
  const t = periodTotals(book.entries, from, to);
  return {
    box: cash.expected,
    since: cashToday(book, today).sinceFils,
    inFils: t.cash.inFils + t.card.inFils + t.outside.inFils,
    outFils: t.cash.outFils + t.card.outFils + t.outside.outFils,
    inWays: { cash: t.cash.inFils, card: t.card.inFils, outside: t.outside.inFils },
    outWays: { cash: t.cash.outFils, card: t.card.outFils, outside: t.outside.outFils },
    credit: t.credit.outFils,
    ...owing,
  };
}

type Go = (tab: string, side?: 'owed' | 'owe') => void;

export function MoneyOverview({ tab, side, onGo }: { tab: string; side?: string; onGo: Go }) {
  const { t } = useTranslation();
  const lang = useLang();
  const today = useDubaiDay();
  const g = useScreenLiveQuery(() => loadGlance(today), [today]);
  const ways = (w: Glance['inWays']) =>
    (['cash', 'card', 'outside'] as const)
      .filter((k) => w[k] > 0)
      // v1.39 (design audit 02/12, П3): each way whole on its line — «Карта 205.0…» cut the number itself.
      .map((k) => keepTogether(`${k === 'outside' ? t('ledger.outside') : t(`payment.method.${k}`)} ${formatAed(w[k], lang, false)}`));
  const tiles: { key: string; icon: Icon; color: string; label: string; fils?: number; /** The ways — a part each (v1.123). */ sub?: string | string[]; on: boolean; go: () => void; tone?: string }[] = [
    { key: 'box', icon: IconCash, color: 'green', label: t('glance.box'), fils: g?.box, sub: g?.since ? keepTogether(`${t('money.sinceMorning')} ${g.since > 0 ? '+' : '−'}${formatAed(Math.abs(g.since), lang, false)}`) : t('glance.boxSub'), on: tab === 'cash', go: () => onGo('cash') },
    { key: 'in', icon: IconArrowDownLeft, color: 'green', label: t('glance.in'), fils: g?.inFils, sub: g ? ways(g.inWays) : [], on: false, go: () => onGo('book') },
    { key: 'out', icon: IconArrowUpRight, color: 'red', label: t('glance.out'), fils: g?.outFils, sub: g ? [...ways(g.outWays), ...(g.credit ? [keepTogether(`${t('glance.credit')} ${formatAed(g.credit, lang, false)}`)] : [])] : [], on: tab === 'expenses', go: () => onGo('book') },
    { key: 'owed', icon: IconUserDollar, color: 'red', label: t('debt.owed'), fils: g?.owed, sub: g?.owedWho ? t('debt.clientsN', { count: g.owedWho }) : t('glance.nobody'), on: tab === 'debts' && side !== 'owe', go: () => onGo('debts', 'owed'), tone: g?.owed ? 'red' : undefined },
    { key: 'owe', icon: IconClockDollar, color: 'orange', label: t('debt.weOwe'), fils: g?.owe, sub: g?.oweWho ? t('debt.toWhomN', { count: g.oweWho }) : t('glance.nobodyTo'), on: tab === 'debts' && side === 'owe', go: () => onGo('debts', 'owe'), tone: g?.owe ? 'orange' : undefined },
  ];
  return (
    <div className="money-glance" role="navigation" aria-label={t('glance.title')} data-money-glance>
      {tiles.map((x) => (
        <button
          key={x.key}
          type="button"
          className="money-glance-tile"
          data-active={x.on || undefined}
          data-glance={x.key}
          style={{ '--c': `var(--mantine-color-${x.color}-6)` } as React.CSSProperties}
          onClick={() => (haptic('selection'), x.go())}
        >
          <span className="money-glance-head">
            <span className="money-glance-icon" aria-hidden>
              <x.icon size={15} stroke={2.3} />
            </span>
            {x.label}
            {/* «Пришло за декабрь» (v1.69, PC audit Ф2: «Пришло · месяц» did not say which) */}
            {(x.key === 'in' || x.key === 'out') && <span className="money-glance-month">{t('glance.forMonth', { month: monthWord(today.slice(0, 7), lang) })}</span>}
          </span>
          <span className="money-glance-value" style={x.tone ? { color: `var(--mantine-color-${x.tone}-text, var(--mantine-color-${x.tone}-6))` } : undefined}>
            {/* «Ушло» says it went: no minus before the sum (Ф2). */}
            {x.fils === undefined ? '…' : <Money fils={x.fils} roll />}
          </span>
          {Array.isArray(x.sub) && x.sub.length ? (
            <span className="money-glance-sub" data-ways>
              {x.sub.map((w) => (
                <span key={w}>{w}</span>
              ))}
            </span>
          ) : (
            <span className="money-glance-sub">{(!Array.isArray(x.sub) && x.sub) || ' '}</span>
          )}
        </button>
      ))}
    </div>
  );
}
