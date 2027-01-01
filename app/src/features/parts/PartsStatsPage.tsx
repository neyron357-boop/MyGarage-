import { Button, PasswordInput, Stack, Text } from '@mantine/core';
import { IconChevronDown } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { formatDateTime } from '../../domain/dates';
import type { PartStats, StatRow } from '../../domain/parts/history';
import { partStats } from '../../services/partChecks';
import { List, ListRow, Money, PageHeader } from '../../ui/components';
import { useAction, usePhone } from '../../ui/hooks';

/*
 * The head's figures of the parts (v1.133): behind a PIN of his own, counted by the garage's server out of its journal; each figure opens the
 * very parts it counts, a part — its job. Mistakes, the car's and the catalogue's own reasons, and what is not on record stand apart.
 */
const DAYS = [30, 90, 365] as const;

export function PartsStatsPage() {
  const { t } = useTranslation();
  const phone = usePhone();
  const { run, busy } = useAction({ exclusive: true });
  const [pin, setPin] = useState('');
  const [days, setDays] = useState<number>(30);
  const [need, setNeed] = useState<'pin' | 'newpin'>();
  const [data, setData] = useState<{ stats: PartStats; numbers: Record<string, number> }>();
  const load = (n: number) =>
    run(async () => {
      const now = Date.now();
      const r = await partStats(new Date(now - n * 86_400_000).toISOString(), new Date(now).toISOString(), pin || undefined, need === 'newpin');
      setNeed(r.need);
      if (r.stats) setData({ stats: r.stats, numbers: r.numbers ?? {} });
    });
  // Asked at once whether there is a PIN yet: the first digits typed must not become one by chance.
  useEffect(() => void load(days), []); // eslint-disable-line react-hooks/exhaustive-deps
  const s = data?.stats;
  return (
    <>
      <PageHeader title={t('pc.statsTitle')} back={phone ? '/parts' : undefined} />
      {!s ? (
        <Stack maw={360} gap="md" data-parts-stats-gate>
          <PasswordInput label={t(need === 'newpin' ? 'pc.statsNew' : 'pc.statsPin')} inputMode="numeric" autoComplete="off" value={pin} onChange={(e) => setPin(e.currentTarget.value.replace(/\D/g, '').slice(0, 8))} data-stats-pin />
          <Button loading={busy} onClick={() => void load(days)} data-stats-open>
            {t('pc.statsOpen')}
          </Button>
        </Stack>
      ) : (
        <Stack gap="lg" data-parts-stats>
          <div className="chip-row">
            {DAYS.map((n) => (
              <button key={n} type="button" className="chip" data-active={n === days || undefined} onClick={() => (setDays(n), void load(n))}>
                {t('pc.days', { n })}
              </button>
            ))}
          </div>
          <Figures rows={s.rows} numbers={data.numbers} />
          <List>
            <ListRow title={t('pc.loss')} right={<Money fils={s.lossFils} />} />
            <ListRow title={t('pc.lostTime')} right={<Text className="tnum">{t('pc.min', { n: s.lostMinutes })}</Text>} />
            {s.confirmMinutes !== undefined && <ListRow title={t('pc.waitTime')} right={<Text className="tnum">{t('pc.min', { n: s.confirmMinutes })}</Text>} />}
          </List>
          <div>
            <div className="group-title">{t('pc.causes')}</div>
            <Figures rows={(['objective', 'mistakes', 'unknown'] as const).map((k) => ({ k, n: s.groups[k].length, parts: s.groups[k] }))} words="pc.groups" numbers={data.numbers} />
            <Text size="sm" c="dimmed" mt={6}>
              {t('pc.neutral')}
            </Text>
          </div>
          {s.people.length > 0 && <div className="group-title">{t('pc.people')}</div>}
          {s.people.map((p) => (
            <div key={p.id}>
              <Text fw={600} mb={6}>
                {p.name}
                {p.confirmMinutes !== undefined && <Text span c="dimmed" size="sm">{` · ${t('pc.waitTime')}: ${t('pc.min', { n: p.confirmMinutes })}`}</Text>}
              </Text>
              <Figures rows={p.rows.filter((r) => r.n)} numbers={data.numbers} />
            </div>
          ))}
        </Stack>
      )}
    </>
  );
}

/** Figures; a tap on one — the parts it counts, a tap on a part — its job. */
function Figures({ rows, numbers, words = 'pc.stat' }: { rows: (Omit<StatRow, 'k'> & { k: string })[]; numbers: Record<string, number>; words?: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [open, setOpen] = useState<string>();
  return (
    <List>
      {rows.flatMap((r) => [
        <ListRow
          key={r.k}
          title={<span data-stat={r.k}>{t(`${words}.${r.k}`)}</span>}
          right={
            <span className="tnum" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {r.n}
              {r.n > 0 && <IconChevronDown size={16} aria-hidden style={{ transform: open === r.k ? 'rotate(180deg)' : undefined }} />}
            </span>
          }
          onClick={r.n ? () => setOpen(open === r.k ? undefined : r.k) : undefined}
        />,
        ...(open === r.k
          ? r.parts.map((p, i) => (
              <ListRow key={`${r.k}-${p.id}-${i}`} title={<span style={{ paddingLeft: 14 }} data-stat-part={p.id}>{p.name}</span>} subtitle={<span style={{ paddingLeft: 14 }}>{`№${numbers[p.orderId] ?? '—'} · ${formatDateTime(p.at)}`}</span>} chevron onClick={() => navigate(`/orders/${p.orderId}`)} />
            ))
          : []),
      ])}
    </List>
  );
}
