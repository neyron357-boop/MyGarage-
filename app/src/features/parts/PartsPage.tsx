import { Box, Button, Group, Stack, Text, ThemeIcon } from '@mantine/core';
import { PriceBookTab } from './PriceBook';
import {
  IconArrowBackUp,
  IconCheck,
  IconMapPin,
  IconPackage,
  IconPhone,
  IconReceipt2,
  IconShoppingCart,
  IconTruck,
  IconTruckDelivery,
  type Icon,
} from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../../db/db';
import { dubaiDate, formatDate } from '../../domain/dates';
import { itemCostPaid, itemTitle } from '../../domain/items';
import { formatPhone } from '../../domain/phone';
import type { OrderItem } from '../../domain/types';
import { syncStage } from '../../services/flow';
import { closeReturn, setProcurement } from '../../services/parts';
import { EmptyState, List, ListRow, Money, PageHeader, PageSkeleton, PlateText, ScrollTabs, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { DataTable, type Column } from '../../ui/DataTable';
import { useAction, useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { useTabSwipe } from '../../ui/tabSwipe';
import { useTabScroll } from '../../ui/tabScroll';
import { ProcurementModal } from './Procurement';
import { partsByJob, partsSummary, partWait } from '../../domain/partsBoard';
import { boughtBeforeFor } from '../../services/priceBook';
import { formatAed } from '../../domain/money';
import { shortSupplier } from '../../domain/suppliers';
import { SuppliersTab } from './Suppliers';
import { StockTab } from './Stock';
import { stockFits, type StockFit } from '../../domain/stock';
import { stockLefts, takeFromStock, undoTakeFromStock } from '../../services/stock';

const STATUS_META: Record<string, { icon: Icon; color: string }> = {
  needed: { icon: IconShoppingCart, color: 'orange' },
  ordered: { icon: IconReceipt2, color: 'cobalt' },
  in_transit: { icon: IconTruckDelivery, color: 'violet' },
  received: { icon: IconCheck, color: 'green' },
  installed: { icon: IconCheck, color: 'teal' },
  returned: { icon: IconArrowBackUp, color: 'red' },
  cancelled: { icon: IconArrowBackUp, color: 'gray' },
};

async function loadParts() {
  const orders = await db.orders.filter((o) => !['closed', 'cancelled'].includes(o.stage)).toArray();
  const byId = new Map(orders.map((o) => [o.id, o]));
  const items = (await db.items.where('orderId').anyOf(orders.map((o) => o.id)).toArray()).filter((i) => i.kind === 'part' && !i.customerSupplied && i.approvalState === 'approved');
  const vehicles = await db.vehicles.bulkGet(orders.map((o) => o.vehicleId));
  const vById = new Map(vehicles.filter(Boolean).map((v) => [v!.id, v!]));
  const suppliers = await db.suppliers.toArray();
  const returns = await db.supplierReturns.where('status').equals('open').toArray();
  const returnItems = await db.items.bulkGet(returns.map((r) => r.itemId));
  const customers = new Map((await db.customers.bulkGet([...new Set(orders.map((o) => o.customerId))])).filter((c): c is NonNullable<typeof c> => !!c).map((c) => [c.id, c]));
  // v1.19.8: a part still to find — who sold it for this car before, at what price (the garage's invoices), a few jobs at most
  const toFind = [...new Set(items.filter((i) => (i.procurementStatus ?? 'needed') === 'needed').map((i) => i.orderId))].slice(0, 20);
  const bought = new Map<string, { supplier: string; fils: number; at: string }>();
  for (const id of toFind) for (const [itemId, b] of await boughtBeforeFor(id).catch(() => new Map())) bought.set(itemId, b);
  // v1.24: the garage's own stock — how many parts are on the shelf, and which part to find is there already
  const shelf = (await db.stock.toArray()).filter((p) => !p.goneAt);
  const lefts = shelf.length ? await stockLefts(shelf) : new Map<string, number>();
  const stockN = shelf.filter((p) => (lefts.get(p.id) ?? 0) > 0).length;
  const inStock: Map<string, StockFit[]> = shelf.length
    ? stockFits(
        items.map((i) => {
          const v = vById.get(byId.get(i.orderId)?.vehicleId ?? '');
          return { ...i, car: { ...(v?.make ? { make: v.make } : {}), ...(v?.model ? { model: v.model } : {}) } };
        }),
        shelf,
        lefts,
      )
    : new Map();
  return { items, byId, vById, suppliers, returns, returnItems, customers, bought, stockN, inStock };
}

const PARTS_TABS = ['needed', 'ordered', 'pickup', 'stock', 'returns', 'suppliers', 'prices'];

export function PartsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const { run } = useAction();
  const [params, setParams] = useSearchParams();
  const explicitTab = params.get('tab');
  const [proc, setProc] = useState<OrderItem | null>(null);
  const phone = usePhone();
  const data = useScreenLiveQuery(loadParts, []);
  const today = dubaiDate();
  const needed = (data?.items ?? []).filter((i) => (i.procurementStatus ?? 'needed') === 'needed');
  const ordered = (data?.items ?? []).filter((i) => i.procurementStatus === 'ordered' || i.procurementStatus === 'in_transit');
  const pickup = ordered.filter((i) => !i.expectedAt || i.expectedAt <= today);
  // Without an explicit tab, open the first list that has something to do.
  const tab = explicitTab ?? (needed.length ? 'needed' : pickup.length ? 'pickup' : ordered.length ? 'ordered' : data?.returns.length ? 'returns' : 'needed');
  // The tabs move like pages: a swipe sideways opens the next one.
  const sw = useTabSwipe(PARTS_TABS, tab, (v) => setParams({ tab: v }, { replace: true }));
  useTabScroll(tab, phone);
  if (!data) return <PageSkeleton />;
  const { byId, vById, suppliers, returns, returnItems, customers, bought, inStock } = data;
  // v1.19.8 (the owner: «модуль «Запчасти» сделать умнее — где я смотрю, какие детали жду, какие заказаны»): the overview, the jobs
  const sum = partsSummary(data.items, today);
  const waitWords = (i: OrderItem) => {
    const w = partWait(i, today);
    if (w.pastDays !== undefined) return w.pastDays > 0 ? { text: t('parts.lateDays', { count: w.pastDays }), late: true } : w.pastDays === 0 ? { text: t('parts.dueToday'), late: false } : { text: `${t('parts.expected')} ${formatDate(i.expectedAt!)}`, late: false };
    if (w.orderedDays !== undefined) return { text: w.orderedDays === 0 ? t('parts.orderedToday') : t('parts.orderedAgo', { count: w.orderedDays }), late: w.late };
    return undefined;
  };
  const sName = (id?: string) => suppliers.find((s) => s.id === id)?.name ?? t('parts.noSupplier');
  const groups = new Map<string, OrderItem[]>();
  for (const i of pickup) groups.set(i.supplierId ?? '', [...(groups.get(i.supplierId ?? '') ?? []), i]);

  const step = async (i: OrderItem, status: 'ordered' | 'received') => {
    return run(async () => {
      const before = i.procurementStatus ?? 'needed';
      await setProcurement(i.id, { status });
      await syncStage(i.orderId);
      haptic(status === 'received' ? 'success' : 'light');
      // v0.99 (audit Ч1): a swipe in passing — «Отменить» puts the part (and its job) back.
      undoToast(t(status === 'received' ? 'parts.receivedOne' : 'parts.orderedOne', { name: itemTitle(i, lang) }), t('common.undo'), () =>
        void run(async () => {
          await setProcurement(i.id, { status: before });
          await syncStage(i.orderId);
        }),
      );
    });
  };
  // Ч7: at the seller — all of his parts taken in one tap, with «Отменить».
  const takeAll = (list: OrderItem[]) =>
    run(async () => {
      const before = list.map((i) => [i, i.procurementStatus ?? 'ordered'] as const);
      for (const i of list) await setProcurement(i.id, { status: 'received' });
      for (const id of new Set(list.map((i) => i.orderId))) await syncStage(id);
      haptic('success');
      undoToast(t('parts.takenAll', { n: list.length }), t('common.undo'), () =>
        void run(async () => {
          for (const [i, s] of before) await setProcurement(i.id, { status: s });
          for (const id of new Set(list.map((i) => i.orderId))) await syncStage(id);
        }),
      );
    });
  // v1.24: a part to find that the shelf has — taken onto its line in a tap, with «Отменить»
  const fromShelf = (i: OrderItem, f: StockFit) =>
    run(async () => {
      const { before, took } = await takeFromStock(i.id, f.part.id);
      haptic('success');
      undoToast(t('stock.took', { name: f.part.name, n: took }), t('common.undo'), () => void run(() => undoTakeFromStock(i.id, before)));
    });
  // (`inJob` — under its job's head: the plate and the job's number are said there, not again)
  const row = (i: OrderItem, inJob?: unknown) => {
    const grouped = inJob === true;
    const o = byId.get(i.orderId);
    const v = o ? vById.get(o.vehicleId) : undefined;
    const m = STATUS_META[i.procurementStatus ?? 'needed'];
    return (
      <ListRow
        key={i.id}
        onClick={() => setProc(i)}
        // A swipe to the right is the part's next step: to find → ordered → here.
        leading={
          (i.procurementStatus ?? 'needed') === 'needed'
            ? { label: t('job.part.ordered'), icon: IconReceipt2, color: 'cobalt', onCommit: () => void step(i, 'ordered') }
            : i.procurementStatus === 'ordered' || i.procurementStatus === 'in_transit'
              ? { label: t('job.part.received'), icon: IconCheck, color: 'green', onCommit: () => void step(i, 'received') }
              : undefined
        }
        left={
          <ThemeIcon variant="light" color={m.color} size={40} radius="md">
            <m.icon size={20} />
          </ThemeIcon>
        }
        // К2 (design audit 02/12): «× 1» said nothing — the count from two; the job's number once (its button on the right); «·»
        // between the facts (a double space was all there was); on «Забрать» no «приедет сегодня» (the tab says it).
        title={i.qty > 1 ? `${itemTitle(i, lang)} × ${i.qty}` : itemTitle(i, lang)}
        subtitle={
          <Group gap={6} wrap="wrap">
            {v && !grouped && <PlateText plate={v.plate} size="xs" />}
            <span>
              {i.supplierId ? shortSupplier(sName(i.supplierId)) : sName(i.supplierId)}
              {i.partNumber ? ` · ${i.partNumber}` : ''}
            </span>
            {/* v1.19.8: how long it waits — late in red */}
            {waitWords(i) && !(tab === 'pickup' && !waitWords(i)!.late) && (
              <span className={waitWords(i)!.late ? 'parts-wait parts-late' : 'parts-wait'} data-part-late={waitWords(i)!.late || undefined}>
                {waitWords(i)!.text}
              </span>
            )}
            {/* v1.24: the shelf has it — «На складе · Взять» */}
            {inStock.get(i.id) && (
              <button
                type="button"
                className="parts-in-stock"
                data-parts-in-stock={i.id}
                onClick={(e) => {
                  e.stopPropagation();
                  void fromShelf(i, inStock.get(i.id)![0]);
                }}
              >
                {t('stock.inStock')} · {t('stock.pcs', { n: inStock.get(i.id)![0].left })} · {t('stock.take')}
              </button>
            )}
            {/* v1.19.8: to find — who sold it for this car before */}
            {bought.get(i.id) && (
              <span className="parts-bought" data-part-bought>
                {t('parts.boughtAt', { who: shortSupplier(bought.get(i.id)!.supplier), sum: formatAed(bought.get(i.id)!.fils, lang) })}
              </span>
            )}
          </Group>
        }
        right={
          <Stack gap={4} align="flex-end" style={{ flexShrink: 0 }}>
            {i.costPriceFils !== undefined && <Money fils={itemCostPaid(i)} size="sm" />}
            {!grouped && (
              <Button
                size="compact-xs"
                variant="subtle"
                onClick={(e) => {
                  e.stopPropagation();
                  navigate(`/orders/${i.orderId}?tab=work`);
                }}
              >
                №{o?.number}
              </Button>
            )}
          </Stack>
        }
      />
    );
  };

  // On a PC (v0.41): what to find and what is on its way as a table — a part a line, its next step a click away (the
  // phone's swipe), sorted by a click on a head.
  const next = (i: OrderItem) =>
    (i.procurementStatus ?? 'needed') === 'needed'
      ? { label: t('job.part.ordered'), icon: IconReceipt2, color: 'cobalt', status: 'ordered' as const }
      : i.procurementStatus === 'ordered' || i.procurementStatus === 'in_transit'
        ? { label: t('job.part.received'), icon: IconCheck, color: 'green', status: 'received' as const }
        : undefined;
  const plateOf = (i: OrderItem) => {
    const o = byId.get(i.orderId);
    return o ? vById.get(o.vehicleId) : undefined;
  };
  const cols: Column<OrderItem>[] = [
    {
      key: 'part',
      label: t('desk.col.part'),
      sort: (i) => itemTitle(i, lang),
      cell: (i) => {
        const m = STATUS_META[i.procurementStatus ?? 'needed'];
        return (
          <span className="dt-who">
            <ThemeIcon variant="light" color={m.color} size={34} radius="md">
              <m.icon size={18} />
            </ThemeIcon>
            <span style={{ minWidth: 0 }}>
              {/* П5: the name in two lines, not cut at a dozen letters beside empty columns; «× 1» not said (К2). */}
              <span className="dt-main dt-clamp2">
                {i.qty > 1 ? `${itemTitle(i, lang)} × ${i.qty}` : itemTitle(i, lang)}
              </span>
              {i.partNumber && <span className="dt-sub dt-clip">{i.partNumber}</span>}
            </span>
          </span>
        );
      },
    },
    { key: 'plate', label: t('desk.col.car'), cell: (i) => (plateOf(i) ? <PlateText plate={plateOf(i)!.plate} size="xs" /> : null), sort: (i) => plateOf(i)?.plate.number ?? '', width: 136 },
    {
      key: 'job',
      label: t('desk.col.job'),
      sort: (i) => byId.get(i.orderId)?.number ?? '',
      width: 92,
      cell: (i) => (
        // At the column's left edge, under its heading, plain weight (П5: centred and bolder than its neighbours).
        <Button
          size="compact-sm"
          variant="subtle"
          className="dt-link"
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/orders/${i.orderId}`);
          }}
        >
          №{byId.get(i.orderId)?.number}
        </Button>
      ),
    },
    { key: 'supplier', label: t('desk.col.supplier'), cell: (i) => <span className="dt-clip">{i.supplierId ? sName(i.supplierId) : '—'}</span>, sort: (i) => (i.supplierId ? sName(i.supplierId) : ''), width: '18%' },
    { key: 'expected', label: t('desk.col.expected'), cell: (i) => { const w = waitWords(i); return w ? <span className={w.late ? 'parts-late' : undefined}>{w.text}</span> : inStock.get(i.id) ? <button type="button" className="parts-in-stock" data-parts-in-stock={i.id} onClick={(e) => { e.stopPropagation(); void fromShelf(i, inStock.get(i.id)![0]); }}>{t('stock.inStock')} · {t('stock.pcs', { n: inStock.get(i.id)![0].left })} · {t('stock.take')}</button> : bought.get(i.id) ? <span className="parts-bought">{t('parts.boughtAt', { who: shortSupplier(bought.get(i.id)!.supplier), sum: formatAed(bought.get(i.id)!.fils, lang) })}</span> : ''; }, sort: (i) => i.expectedAt ?? '', nowrap: true, width: 190 },
    { key: 'cost', label: t('desk.col.cost'), cell: (i) => (i.costPriceFils !== undefined ? <Money fils={itemCostPaid(i)} /> : null), sort: (i) => (i.costPriceFils !== undefined ? itemCostPaid(i) : -1), desc: true, align: 'right', nowrap: true, width: 128 },
    {
      key: 'next',
      label: '',
      align: 'right',
      width: 150,
      cell: (i) => {
        const n = next(i);
        return n ? (
          <Button
            size="compact-sm"
            variant="light"
            color={n.color}
            leftSection={<n.icon size={15} />}
            onClick={(e) => {
              e.stopPropagation();
              void step(i, n.status);
            }}
          >
            {n.label}
          </Button>
        ) : null;
      },
    },
  ];
  const table = (list: OrderItem[], id: string) => <DataTable rows={list} columns={cols} rowKey={(i) => i.id} onRow={setProc} sortId={`parts-${id}`} label={t('nav.parts')} />;

  // v1.19.8: the parts of a list by their job — the car, its plate, whose, how many — the job with something late first
  const grouped = (list: OrderItem[]) =>
    partsByJob(list, byId, today).map((g) => {
      const o = byId.get(g.orderId);
      const v = o ? vById.get(o.vehicleId) : undefined;
      const c = o ? customers.get(o.customerId) : undefined;
      const who = (c?.type === 'company' && c.companyName) || c?.name || '';
      return (
        <div key={g.orderId} className="parts-job" data-parts-job={g.orderId}>
          <button type="button" className="parts-job-head" data-route={`/orders/${g.orderId}`} onClick={() => navigate(`/orders/${g.orderId}`)}>
            <span className="parts-job-name">
              №{o?.number} · {[v?.make, v?.model].filter(Boolean).join(' ')}
            </span>
            {v && <PlateText plate={v.plate} size="xs" />}
            <span className="parts-job-who">{who}</span>
            {g.late > 0 && <span className="parts-late">{t('parts.lateN', { count: g.late })}</span>}
          </button>
          <List animate>{g.parts.map((p) => row(p, true))}</List>
        </div>
      );
    });
  const tiles = [
    { key: 'needed', n: sum.needed, label: t('parts.sumNeeded'), color: 'orange', go: 'needed' },
    { key: 'ordered', n: sum.ordered, label: t('parts.sumOrdered'), sub: sum.late ? t('parts.lateN', { count: sum.late }) : undefined, color: 'cobalt', go: 'ordered' },
    { key: 'today', n: sum.today, label: t('parts.sumToday'), color: 'violet', go: 'pickup' },
    { key: 'ready', n: sum.ready, label: t('parts.sumReady'), color: 'green', go: undefined },
  ];
  return (
    <>
      <PageHeader back={phone ? '/more' : undefined} title={t('nav.parts')} />
      {/* v1.19.8: what waits, at a glance — a tap is its list. v1.40 (design audit 02/12, К1): on every tab of the section (the
          tabs jumped 70 pt under it), in the tabs' own words; the tabs it counts carry no second count. */}
      {(
        <div className="parts-sum" data-parts-sum>
          {tiles.map((x) => (
            <button key={x.key} type="button" className="parts-sum-tile" data-active={tab === x.go || undefined} disabled={!x.go} style={{ '--c': `var(--mantine-color-${x.color}-6)` } as React.CSSProperties} onClick={() => x.go && setParams({ tab: x.go }, { replace: true })} data-sum={x.key}>
              <span className="parts-sum-n">{x.n}</span>
              <span className="parts-sum-label">{x.label}</span>
              {x.sub && <span className="parts-sum-sub">{x.sub}</span>}
            </button>
          ))}
        </div>
      )}
      <ScrollTabs
        value={tab}
        onChange={(v) => setParams({ tab: v }, { replace: true })}
        items={[
          { value: 'needed', label: t('parts.tabNeeded') },
          { value: 'ordered', label: t('parts.tabOrdered') },
          { value: 'pickup', label: t('parts.tabPickup') },
          // v1.24: the garage's own shelf
          { value: 'stock', label: t('stock.tab'), count: data.stockN },
          { value: 'returns', label: t('parts.tabReturns'), count: returns.length },
          { value: 'suppliers', label: t('nav.suppliers'), count: suppliers.filter((s) => !s.archivedAt).length },
          // v0.91.7: every price the suppliers said, part by part.
          { value: 'prices', label: t('priceBook.tab') },
        ]}
      />
      <div key={tab} ref={sw.panel} className="tab-panel">
      {tab === 'needed' && (needed.length ? phone ? <Stack gap="md">{grouped(needed)}</Stack> : table(needed, 'needed') : <EmptyState icon={IconPackage} title={t('parts.nothingNeeded')}>{t('parts.nothingNeededHint')}</EmptyState>)}
      {tab === 'ordered' && (ordered.length ? phone ? <Stack gap="md">{grouped(ordered)}</Stack> : table(ordered, 'ordered') : <EmptyState icon={IconReceipt2} title={t('parts.nothingOrdered')} />)}
      {tab === 'pickup' && (
        // On a PC the suppliers to drive to sit side by side (v0.41).
        <Stack gap="md" className={phone ? undefined : 'desk-cols desk-cols-gap'}>
          {pickup.length === 0 && <EmptyState icon={IconTruck} title={t('parts.nothingPickup')} />}
          {[...groups.entries()].map(([sid, list]) => {
            const s = suppliers.find((x) => x.id === sid);
            const money = list.reduce((sum, i) => sum + itemCostPaid(i), 0);
            return (
              <Box key={sid} className="surface" p="md">
                <Group justify="space-between" mb="sm" wrap="nowrap" align="flex-start">
                  <div>
                    <Text fw={700}>{s?.name ?? t('parts.noSupplier')}</Text>
                    <Text size="xs" c="dimmed">
                      {t('parts.itemsN', { n: list.length })}
                      {s?.phone ? ` · ${formatPhone(s.phone)}` : ''}
                    </Text>
                  </div>
                  <Box ta="right">
                    <div className="eyebrow">{t('parts.bringMoney')}</div>
                    <Text fz={20}>
                      <Money fils={money} display />
                    </Text>
                  </Box>
                </Group>
                <List>{list.map(row)}</List>
                {list.length > 1 && (
                  <Button mt="sm" fullWidth color="green" leftSection={<IconCheck size={18} />} onClick={() => void takeAll(list)} data-take-all>
                    {t('parts.takeAll', { n: list.length })}
                  </Button>
                )}
                {(s?.locationUrl || s?.phone) && (
                  <Group mt="sm" gap="xs">
                    {s?.locationUrl && (
                      <Button component="a" href={s.locationUrl} target="_blank" size="compact-md" variant="light" leftSection={<IconMapPin size={16} />}>
                        {t('parts.map')}
                      </Button>
                    )}
                    {s?.phone && (
                      <Button component="a" href={`tel:${s.phone}`} size="compact-md" variant="default" leftSection={<IconPhone size={16} />}>
                        {t('customer.call')}
                      </Button>
                    )}
                  </Group>
                )}
              </Box>
            );
          })}
        </Stack>
      )}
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
                    <Group gap={4}>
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
      <ProcurementModal item={proc} onClose={() => setProc(null)} />
    </>
  );
}
