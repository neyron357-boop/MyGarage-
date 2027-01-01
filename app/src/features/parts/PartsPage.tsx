import { ActionIcon, Button, Group, Stack, ThemeIcon } from '@mantine/core';
import { PriceBookTab } from './PriceBook';
import { IconArrowBackUp, IconChartBar } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../../db/db';
import { formatDate } from '../../domain/dates';
import { itemTitle } from '../../domain/items';
import { partsSince } from '../../services/partChecks';
import { closeReturn } from '../../services/parts';
import { EmptyState, List, ListRow, Money, PageHeader, PageSkeleton, ScrollTabs } from '../../ui/components';
import { useAction, useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { useTabSwipe } from '../../ui/tabSwipe';
import { useTabScroll } from '../../ui/tabScroll';
import { SuppliersTab } from './Suppliers';
import { StockTab } from './Stock';
import { stockLefts } from '../../services/stock';

/*
 * «Запчасти» (v1.52.1, the status audit 05/12, package С4 — the owner: «привозим в тот же день»; in the garage's base «Заказано» was
 * marked 12 times in three weeks and «Получено» set itself with «Сделано» 69 times of 86): no lists of parts to order, ordered, to
 * pick up — nobody keeps them, and they said what was not so. Left: the garage's shelf, the returns to sellers, the suppliers, the
 * prices. Who sold a part for this car before and at what price is under the part on its job (`boughtBeforeFor`).
 */
async function loadParts() {
  const suppliers = await db.suppliers.toArray();
  const checks = await partsSince();
  const returns = await db.supplierReturns.where('status').equals('open').toArray();
  const returnItems = await db.items.bulkGet(returns.map((r) => r.itemId));
  // v1.24: the garage's own stock — how many parts are on the shelf
  const shelf = (await db.stock.toArray()).filter((p) => !p.goneAt);
  const lefts = shelf.length ? await stockLefts(shelf) : new Map<string, number>();
  const stockN = shelf.filter((p) => (lefts.get(p.id) ?? 0) > 0).length;
  return { suppliers, returns, returnItems, stockN, checks };
}

const PARTS_TABS = ['stock', 'returns', 'suppliers', 'prices'];

export function PartsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const { run } = useAction();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // A tab of before v1.52.1 (`needed`, `ordered`, `pickup` — an old notification's address): the shelf.
  const asked = params.get('tab');
  const phone = usePhone();
  const data = useScreenLiveQuery(loadParts, []);
  const tab = asked && PARTS_TABS.includes(asked) ? asked : data?.returns.length && !asked ? 'returns' : 'stock';
  // The tabs move like pages: a sideways swipe opens the next one.
  const sw = useTabSwipe(PARTS_TABS, tab, (v) => setParams({ tab: v }, { replace: true }));
  useTabScroll(tab, phone);
  if (!data) return <PageSkeleton />;
  const { suppliers, returns, returnItems } = data;
  const sName = (id?: string) => suppliers.find((s) => s.id === id)?.name ?? t('parts.noSupplier');
  return (
    <>
      <PageHeader
        back={phone ? '/' : undefined}
        title={t('nav.parts')}
        right={
          // v1.133: the head's figures of the parts' confirmations (while the garage's server keeps them); v1.156 — from here, not from «Ещё»
          data.checks ? (
            <ActionIcon variant="default" size={40} radius="xl" aria-label={t('pc.statsTitle')} data-route="/parts/checks" onClick={() => navigate('/parts/checks')} data-parts-stats-btn>
              <IconChartBar size={21} stroke={2} aria-hidden />
            </ActionIcon>
          ) : undefined
        }
      />
      <ScrollTabs
        value={tab}
        onChange={(v) => setParams({ tab: v }, { replace: true })}
        items={[
          // v1.24: the garage's own shelf
          { value: 'stock', label: t('stock.tab'), count: data.stockN },
          { value: 'returns', label: t('parts.tabReturns'), count: returns.length },
          { value: 'suppliers', label: t('nav.suppliers'), count: suppliers.filter((s) => !s.archivedAt).length },
          // v0.91.7: every price the suppliers said, part by part.
          { value: 'prices', label: t('priceBook.tab') },
        ]}
      />
      <div key={tab} ref={sw.panel} className="tab-panel">
      {tab === 'returns' &&
        (returns.length === 0 ? (
          <EmptyState icon={IconArrowBackUp} title={t('parts.noReturns')} />
        ) : (
          <List>
            {returns.map((r, idx) => (
              <ListRow
                key={r.id}
                left={
                  <ThemeIcon variant="light" color="red" size={40} radius="md">
                    <IconArrowBackUp size={20} />
                  </ThemeIcon>
                }
                title={returnItems[idx] ? itemTitle(returnItems[idx]!, lang) : ''}
                subtitle={`${sName(r.supplierId)} · ${r.reason} · ${formatDate(r.createdAt)} · ${t(`refund.${r.refundType}`)}`}
                right={
                  <Stack gap={4} align="flex-end" style={{ flexShrink: 0 }}>
                    <Money fils={r.expectedRefundFils} size="sm" />
                    <Group gap={4} className="return-acts">
                      <Button size="compact-xs" onClick={() => run(() => closeReturn(r.id, r.refundType === 'money'), 'common.saved')}>
                        {t('parts.refundReceived')}
                      </Button>
                      {r.refundType === 'money' && (
                        <Button size="compact-xs" variant="default" onClick={() => run(() => closeReturn(r.id, false), 'common.saved')}>
                          {t('parts.refundNonCash')}
                        </Button>
                      )}
                    </Group>
                  </Stack>
                }
              />
            ))}
          </List>
        ))}
      {tab === 'stock' && <StockTab />}
      {tab === 'suppliers' && <SuppliersTab />}
      {tab === 'prices' && <PriceBookTab />}
      </div>
    </>
  );
}
