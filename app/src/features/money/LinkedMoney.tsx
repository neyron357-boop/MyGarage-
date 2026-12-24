import { Box, Button, Group, Text, ThemeIcon } from '@mantine/core';
import { IconArrowDownLeft, IconArrowUpRight } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { formatDate } from '../../domain/dates';
import { expenseEntry, incomeEntry, type LedgerEntry } from '../../domain/ledger';
import { formatAed } from '../../domain/money';
import type { ExpenseMethod } from '../../domain/types';
import { moneyOf, type Links } from '../../services/ledger';
import { owedNames } from '../../services/lenders';
import { proofIndex } from '../../services/proofs';
import { List, ListRow, MediaImage } from '../../ui/components';
import { usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';
import { EntryDetails, useCategoryLabel } from './LedgerTab';
import { EntrySheet, PURSE_ICON, wayLabel, type EntryPreset } from './MoneyEntry';

/*
 * Money of one job, car or customer outside its invoice: expenses (parts bought, sublet work…) and other income, with a
 * button to add one already linked to it. A row opens its own sheet (замечание №64, 16/12: «отсюда сразу открыть карточку
 * расхода, посмотреть инвойс и тд») — the same `EntryDetails` as the book and «Расходы»: the receipt's photo and its scan,
 * the positions, proofs, the job, «Поделиться» with the job's invoice; the receipt's photo — the row's square.
 */

export type OpenedEntry = { source: 'income' | 'expense'; id: string };
type Opened = OpenedEntry;

const ENTRY_AFTER = { cashAfter: 0, cardAfter: 0 };

/**
 * The entry open in its sheet, read by itself, as in «Расходы»: moved to another car or day, it stays open and follows; deleted — it
 * closes (undefined). Also a job's «Расходы» tab (v1.100).
 */
export function useOpenedEntry(shown: OpenedEntry | null): LedgerEntry | undefined {
  const opened = useScreenLiveQuery(async () => {
    if (!shown) return null;
    if (shown.source === 'income') {
      const i = await db.incomes.get(shown.id);
      return i && !i.voidedAt ? { ...incomeEntry(i), ...ENTRY_AFTER } : null;
    }
    const e = await db.expenses.get(shown.id);
    if (!e || e.voidedAt) return null;
    // Whom it is owed or paid to, when not the seller (v0.61, v1.61, v1.111): named in its sheet, as the book names him.
    const to = (await owedNames([e])).get(e.id);
    return { ...expenseEntry(e), ...(to ? { owedTo: to } : {}), ...ENTRY_AFTER };
  }, [shown?.source, shown?.id]);
  return opened && shown && opened.id === shown.id ? opened : undefined;
}

export function LinkedMoney({ link, by }: { link: Links; by: 'orderId' | 'vehicleId' | 'customerId' }) {
  const { t } = useTranslation();
  const phone = usePhone();
  const [sheet, setSheet] = useState<EntryPreset | null>(null);
  const [shown, setShown] = useState<Opened | null>(null);
  const value = link[by];
  const data = useScreenLiveQuery(async () => {
    if (!value) return undefined;
    const [m, cats] = await Promise.all([moneyOf({ [by]: value }), db.expenseCategories.toArray()]);
    const ids = [...new Set([...m.incomes, ...m.expenses].map((x) => x.orderId).filter((x): x is string => !!x))];
    const [orders, photos] = await Promise.all([db.orders.bulkGet(ids), proofIndex([...m.incomes, ...m.expenses].map((x) => x.id))]);
    const entries: LedgerEntry[] = [...m.incomes.map(incomeEntry), ...m.expenses.map(expenseEntry)].map((e) => ({ ...e, ...ENTRY_AFTER }));
    entries.sort((a, b) => b.at.localeCompare(a.at));
    const numbers = new Map(orders.flatMap((o) => (o ? [[o.id, o.number] as const] : [])));
    return { entries, cats, photos, numbers, spent: m.expenses.reduce((s, e) => s + e.amountFils, 0), got: m.incomes.reduce((s, i) => s + i.amountFils, 0) };
  }, [value, by]);
  // The open one is read by itself, as in «Расходы»: moved to another car or day, it stays open and follows; deleted — it closes.
  const entry = useOpenedEntry(shown);
  const label = useCategoryLabel(data?.cats);
  if (!data) return null;
  const { spent, got } = data;
  return (
    <Box data-linked-money>
      <Group justify="space-between" align="baseline" mb={8} wrap="nowrap" className="section-head">
        <div className="group-title" style={{ margin: 0 }}>
          {t('ledger.linkedTitle')}
        </div>
        <Text size="xs" c="dimmed" className="tnum">
          {spent > 0 && `${t('ledger.outs')} ${formatAed(spent)}`}
          {spent > 0 && got > 0 && ' · '}
          {got > 0 && `${t('ledger.ins')} ${formatAed(got)}`}
        </Text>
      </Group>
      {/* (the list right after its title — no box round it: the title stands on its words, v1.123) */}
      {data.entries.length > 0 && (
          <List>
            {data.entries.map((e) => {
              const name = label(e);
              const photo = data.photos.get(e.id);
              const I = PURSE_ICON[(e.method ?? 'cash') as ExpenseMethod];
              const job = by !== 'orderId' && e.orderId ? data.numbers.get(e.orderId) : undefined;
              return (
                <ListRow
                  key={e.id}
                  onClick={() => setShown({ source: e.source as Opened['source'], id: e.id })}
                  left={
                    photo ? (
                      <MediaImage id={photo} h={40} />
                    ) : (
                      <ThemeIcon variant="light" color={e.kind === 'in' ? 'green' : e.method === 'credit' ? 'orange' : 'gray'} size={40} radius="md">
                        <I size={19} />
                      </ThemeIcon>
                    )
                  }
                  // A phone (v1.123): what and whose job · what it was · when and how — each its own line, no «·» left alone at an edge.
                  title={phone ? [name, job !== undefined ? `№${job}` : ''].filter(Boolean).join(' · ') : e.note ? `${name} · ${e.note}` : name}
                  titleClamp={2}
                  subtitle={
                    phone ? (
                      <>
                        {e.note && (
                          <Text span inherit truncate style={{ display: 'block' }}>
                            {e.note}
                          </Text>
                        )}
                        {`${formatDate(e.date)} · ${wayLabel(t, (e.method ?? 'cash') as ExpenseMethod, e.kind)}`}
                      </>
                    ) : (
                      `${formatDate(e.date)} · ${wayLabel(t, (e.method ?? 'cash') as ExpenseMethod, e.kind)}${job !== undefined ? ` · №${job}` : ''}`
                    )
                  }
                  right={
                    <Text size="sm" fw={600} c={e.kind === 'in' ? 'green.7' : 'red.7'} className="tnum" style={{ whiteSpace: 'nowrap' }}>
                      {e.kind === 'in' ? '+' : '−'}
                      {formatAed(e.amountFils)}
                    </Text>
                  }
                />
              );
            })}
          </List>
      )}
      <Group gap="xs" mt={data.entries.length ? 'xs' : 0}>
        <Button size="compact-md" variant="light" color="gray" leftSection={<IconArrowUpRight size={16} color="var(--mantine-color-red-7)" />} onClick={() => setSheet({ kind: 'out', link })}>
          {t('ledger.out')}
        </Button>
        <Button size="compact-md" variant="light" color="gray" leftSection={<IconArrowDownLeft size={16} color="var(--mantine-color-green-7)" />} onClick={() => setSheet({ kind: 'in', link })}>
          {t('ledger.in')}
        </Button>
      </Group>
      <EntrySheet opened={!!sheet} onClose={() => setSheet(null)} preset={sheet ?? undefined} />
      <SheetFor value={entry}>{(e, o) => <EntryDetails opened={o} entry={e} label={label(e)} cats={data.cats} onClose={() => setShown(null)} />}</SheetFor>
    </Box>
  );
}
