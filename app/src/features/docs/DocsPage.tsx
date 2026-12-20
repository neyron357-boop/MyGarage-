import { Stack } from '@mantine/core';
import { IconFolder } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DOC_KINDS, DOC_SOON_DAYS, docMatches, docState } from '../../domain/clientDocs';
import { daysBetween, dubaiDate } from '../../domain/dates';
import type { ClientDocKind } from '../../domain/types';
import { loadDocs } from '../../services/clientDocs';
import { useCalmQuery } from '../../ui/calmQuery';
import { EmptyState, List, PageHeader, PageSkeleton, SearchField } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { usePhone } from '../../ui/hooks';
import { useMoreRows } from '../../ui/moreRows';
import { ClientDocSheet, DocRowView, useDocWords, type DocTarget } from './ClientDocs';

/*
 * «Документы клиентов» (v1.101, the owner's note №99: «…чтобы потом можно было легко найти»): every document the garage keeps for its
 * customers — found by the plate, the customer, a phone, the job's number, its own words or its kind; the kinds as chips. Those ending
 * within a month (or ended in the last one) first — an insurance or a passing to renew; then the newest. A new one is kept where it
 * belongs: on its job, its customer's or its car's page, a chat's file.
 */
export function DocsPage() {
  const { t } = useTranslation();
  const phone = usePhone();
  const words = useDocWords();
  const data = useCalmQuery(['clientDocs', 'media', 'vehicles', 'customers', 'orders'], () => loadDocs(), [], 600);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<ClientDocKind | null>(null);
  const [open, setOpen] = useState<DocTarget | null>(null);
  const today = dubaiDate();
  const query = q.trim();
  const found = (data ?? []).filter((r) => (!kind || r.d.kind === kind) && docMatches(r.d, r.who, query, `${t(`docs.kind.${r.d.kind}`)} ${r.d.kind}`));
  // to renew: ending within a month, or ended in the last one
  const renew = (r: (typeof found)[number]) => {
    const s = docState(r.d, today);
    return s === 'soon' || (s === 'over' && !!r.d.until && daysBetween(r.d.until, today) <= DOC_SOON_DAYS);
  };
  const soon = found.filter(renew).sort((a, b) => (a.d.until ?? '').localeCompare(b.d.until ?? ''));
  const rest = found.filter((r) => !renew(r));
  const more = useMoreRows(rest.length, `${query}|${kind}`);
  if (!data) return <PageSkeleton />;
  const kinds = DOC_KINDS.filter((k) => data.some((r) => r.d.kind === k));
  const nothing = !data.length;
  return (
    <>
      <PageHeader back={phone} title={t('docs.title')} />
      <Stack gap="md" data-docs-page={data.length}>
        {!nothing && <SearchField value={q} onChange={setQ} placeholder={t('docs.search')} />}
        {kinds.length > 1 && (
          <div className="chip-row fade-row" data-docs-kinds>
            <button type="button" className="chip" data-active={!kind} onClick={() => (haptic('selection'), setKind(null))}>
              {t('docs.all')}
            </button>
            {kinds.map((k) => (
              <button key={k} type="button" className="chip" data-active={kind === k} onClick={() => (haptic('selection'), setKind(kind === k ? null : k))} data-docs-kind={k}>
                {words.kind(k)}
              </button>
            ))}
          </div>
        )}
        {nothing && (
          <EmptyState icon={IconFolder} title={t('docs.none')}>
            {t('docs.noneHint')}
          </EmptyState>
        )}
        {!nothing && !found.length && <EmptyState title={t('docs.nothingFound')} />}
        {!!soon.length && (
          <div data-docs-soon>
            <div className="group-title">
              {t('docs.renew')} <span className="count">{soon.length}</span>
            </div>
            <List>
              {soon.map((r) => (
                <DocRowView key={r.d.id} r={r} onOpen={() => setOpen({ id: r.d.id })} />
              ))}
            </List>
          </div>
        )}
        {!!rest.length && (
          <div data-docs-all>
            {!!soon.length && (
              <div className="group-title">
                {t('docs.allDocs')} <span className="count">{rest.length}</span>
              </div>
            )}
            <List>
              {rest.slice(0, more.limit).map((r) => (
                <DocRowView key={r.d.id} r={r} onOpen={() => setOpen({ id: r.d.id })} />
              ))}
            </List>
            {more.more()}
          </div>
        )}
      </Stack>
      <ClientDocSheet target={open} onClose={() => setOpen(null)} />
    </>
  );
}
