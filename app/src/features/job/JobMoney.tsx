import { Box, Button, Group, Text, ThemeIcon, UnstyledButton } from '@mantine/core';
import { IconArrowDownLeft, IconArrowUpRight, IconExternalLink, IconReceipt } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDate } from '../../domain/dates';
import { moneyTotals, type VisitMoney } from '../../domain/jobMoney';
import type { LedgerEntry } from '../../domain/ledger';
import { formatAed } from '../../domain/money';
import type { ExpenseMethod } from '../../domain/types';
import { loadJobMoney, type MoneyPhoto } from '../../services/jobMoney';
import { EmptyState, Kpi, List, ListRow, MediaImage, Money } from '../../ui/components';
import { useScreenLiveQuery } from '../../ui/hooks';
import { SheetFor } from '../../ui/lazy';
import { PaperViewer } from '../../ui/PaperImage';
import { SimpleGrid } from '../../ui/SimpleGrid';
import { afterViewer } from '../money/InvoiceSearch';
import { EntryDetails, useCategoryLabel } from '../money/LedgerTab';
import { useOpenedEntry, type OpenedEntry } from '../money/LinkedMoney';
import { EntrySheet, PURSE_ICON, wayLabel, type EntryPreset } from '../money/MoneyEntry';

/*
 * A job's «Расходы» tab (v1.100, the owner's note #96: «создать справа от истории ещё одну вкладку расходы на этого клиента, такой
 * список уже есть по кнопке авто, нужно оттуда перенести в эту вкладку, с инвойсами и т. д. И с удобным просмотром»): the car's
 * money outside its invoices — the list of the car's page — here beside the job: how much this job and the whole car took; every
 * receipt and invoice photo in one row, opened on the whole screen and swiped through (each says what it is; «Открыть» — its entry);
 * the entries by visit — this job first — each with its receipt's photo (a tap — the photo), its positions, a tap — its sheet
 * (`EntryDetails`: the photo, the scan, the positions, «Поделиться» with the job's invoice); «Расход» · «Приход» linked to the job.
 */

export function JobMoneyTab({ orderId, vehicleId, customerId, number }: { orderId: string; vehicleId?: string; customerId?: string; number: number }) {
  const { t } = useTranslation();
  const data = useScreenLiveQuery(() => loadJobMoney(orderId, vehicleId), [orderId, vehicleId]);
  const label = useCategoryLabel(data?.cats);
  const [sheet, setSheet] = useState<EntryPreset | null>(null);
  const [shown, setShown] = useState<OpenedEntry | null>(null);
  const entry = useOpenedEntry(shown);
  const [viewing, setViewing] = useState<number | null>(null);
  // Every photo of every entry, in the order of the list: the row of receipts and the whole-screen view swiped through.
  const all = useMemo(() => (data ? data.visits.flatMap((v) => v.entries.flatMap((e) => data.photos.get(e.id) ?? [])) : []), [data]);
  if (!data) return null;
  const link = { orderId, vehicleId, customerId };
  const here = data.visits[0];
  const car = moneyTotals(data.visits);
  const entries = new Map(data.visits.flatMap((v) => v.entries.map((e) => [e.id, e] as const)));
  const jobWords = (j?: { number: number; at: string }) => (j ? t('jobMoney.visit', { n: j.number, date: formatDate(j.at) }) : '');
  const visitOf = (e: LedgerEntry) => (e.orderId === orderId ? '' : e.orderId ? jobWords(data.jobs.get(e.orderId)) : t('jobMoney.carOnly'));
  const photoTitle = (p: MoneyPhoto) => {
    const e = entries.get(p.entryId);
    if (!e) return '';
    return [label(e), e.vendor, `${e.kind === 'in' ? '+' : '−'}${formatAed(e.amountFils)}`, formatDate(e.date), visitOf(e)].filter(Boolean).join(' · ');
  };
  const viewAt = (photoId: string) => setViewing(Math.max(0, all.findIndex((p) => p.id === photoId)));
  const open = (e: LedgerEntry) => setShown({ source: e.source as OpenedEntry['source'], id: e.id });
  const visits = data.visits.filter((v) => v.here || v.entries.length);
  return (
    <Box data-job-money>
      <SimpleGrid cols={2} spacing="sm" className="kpi-row">
        <Kpi label={t('jobMoney.here')} value={<Money fils={-here.outFils} />} hint={here.inFils > 0 ? `${t('ledger.ins')} ${formatAed(here.inFils)}` : undefined} />
        <Kpi label={t('jobMoney.car')} value={<Money fils={-car.outFils} />} hint={car.inFils > 0 ? `${t('ledger.ins')} ${formatAed(car.inFils)}` : undefined} />
      </SimpleGrid>
      <Group gap="xs" mt="md">
        <Button size="compact-md" variant="light" color="gray" leftSection={<IconArrowUpRight size={16} color="var(--mantine-color-red-7)" />} onClick={() => setSheet({ kind: 'out', link })} data-job-money-add="out">
          {t('ledger.out')}
        </Button>
        <Button size="compact-md" variant="light" color="gray" leftSection={<IconArrowDownLeft size={16} color="var(--mantine-color-green-7)" />} onClick={() => setSheet({ kind: 'in', link })} data-job-money-add="in">
          {t('ledger.in')}
        </Button>
      </Group>

      {all.length > 0 && (
        <Box mt="lg" data-job-money-papers={all.length}>
          <div className="group-title">
            {t('jobMoney.papers')} <span className="count">{all.length}</span>
          </div>
          <div className="strip-row fade-row">
            {all.map((p) => (
              <button key={p.id} type="button" className="action-tile strip-tile" aria-label={photoTitle(p)} data-paper={p.kind === 'sure' ? '' : undefined} onClick={() => viewAt(p.id)}>
                <MediaImage id={p.id} h="100%" w="100%" radius="0" />
              </button>
            ))}
          </div>
        </Box>
      )}

      {car.count === 0 ? (
        <Box mt="xl">
          <EmptyState icon={IconReceipt}>{t('jobMoney.empty')}</EmptyState>
        </Box>
      ) : (
        visits.map((v) => (
          <VisitBlock
            key={v.orderId ?? '-'}
            v={v}
            title={v.here ? t('jobMoney.here') : v.orderId ? jobWords(data.jobs.get(v.orderId)) || t('jobMoney.carOnly') : t('jobMoney.carOnly')}
            label={label}
            photos={data.photos}
            owedTo={data.owedTo}
            onOpen={open}
            onPhoto={viewAt}
          />
        ))
      )}

      <EntrySheet opened={!!sheet} onClose={() => setSheet(null)} preset={sheet ?? undefined} />
      <SheetFor value={entry}>{(e, o) => <EntryDetails opened={o} entry={e} label={label(e)} cats={data.cats} onClose={() => setShown(null)} />}</SheetFor>
      {viewing !== null && all.length > 0 && (
        <PaperViewer
          photos={all.map((p) => ({ id: p.id, kind: p.kind, title: photoTitle(p) }))}
          index={Math.min(viewing, all.length - 1)}
          onIndex={setViewing}
          onClose={() => setViewing(null)}
          title={`Scan ${number}`}
          actions={(it) => {
            const e = entries.get(all.find((p) => p.id === it.id)?.entryId ?? '');
            return e ? (
              <Button
                radius="xl"
                size="md"
                variant="default"
                className="viewer-pill"
                leftSection={<IconExternalLink size={18} />}
                data-job-money-entry
                onClick={() => {
                  setViewing(null);
                  afterViewer(() => open(e));
                }}
              >
                {e.kind === 'in' ? t('ledger.in') : t('ledger.out')}
              </Button>
            ) : null;
          }}
        />
      )}
    </Box>
  );
}

/** One visit's money: its title and sums, a row an entry. */
function VisitBlock({
  v,
  title,
  label,
  photos,
  owedTo,
  onOpen,
  onPhoto,
}: {
  v: VisitMoney;
  title: string;
  label: (e: LedgerEntry) => string;
  photos: Map<string, MoneyPhoto[]>;
  owedTo: Map<string, string>;
  onOpen: (e: LedgerEntry) => void;
  onPhoto: (photoId: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <Box mt="lg" data-job-money-visit={v.here ? 'here' : v.orderId ?? 'car'}>
      <Group justify="space-between" align="baseline" mb={8} wrap="nowrap" gap="sm" className="section-head">
        <div className="group-title" style={{ margin: 0 }}>
          {title}
        </div>
        <Text size="xs" c="dimmed" className="tnum" style={{ whiteSpace: 'nowrap' }}>
          {/* its sums, short (a phone's line holds them beside the title): − out · + in */}
          {v.outFils > 0 && `−${formatAed(v.outFils)}`}
          {v.outFils > 0 && v.inFils > 0 && ' · '}
          {v.inFils > 0 && `+${formatAed(v.inFils)}`}
        </Text>
      </Group>
      {v.entries.length === 0 ? (
        <Text size="sm" c="dimmed" px={4} data-job-money-none>
          {t('jobMoney.none')}
        </Text>
      ) : (
        <List>
          {v.entries.map((e) => {
            const pics = photos.get(e.id) ?? [];
            const I = PURSE_ICON[(e.method ?? 'cash') as ExpenseMethod];
            const to = owedTo.get(e.id);
            const what = e.lines?.length ? e.lines.map((l) => (l.qty !== 1 ? `${l.name} ×${l.qty}` : l.name)).join(' · ') : e.expenseNote ?? (e.source === 'income' ? e.note : undefined);
            return (
              <ListRow
                key={e.id}
                onClick={() => onOpen(e)}
                left={
                  pics.length ? (
                    // The receipt itself, one tap (a tap anywhere else — the entry's sheet).
                    <UnstyledButton
                      className="job-money-pic"
                      aria-label={t('jobMoney.photo')}
                      data-job-money-pic={pics.length}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        onPhoto(pics[0].id);
                      }}
                    >
                      <MediaImage id={pics[0].id} h={52} w={52} />
                      {pics.length > 1 && <span className="job-money-pic-n tnum">{pics.length}</span>}
                    </UnstyledButton>
                  ) : (
                    <ThemeIcon variant="light" color={e.kind === 'in' ? 'green' : e.method === 'credit' ? 'orange' : 'gray'} size={52} radius="md">
                      <I size={22} />
                    </ThemeIcon>
                  )
                }
                title={e.vendor ? `${label(e)} · ${e.vendor}` : label(e)}
                titleClamp={2}
                subtitle={[formatDate(e.date), wayLabel(t, (e.method ?? 'cash') as ExpenseMethod, e.kind, e.ownerWay), to].filter(Boolean).join(' · ')}
                below={
                  what ? (
                    <Text size="xs" c="dimmed" lineClamp={2} data-job-money-what>
                      {what}
                    </Text>
                  ) : undefined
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
    </Box>
  );
}
