import { usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { DeskSplit } from '../../ui/desk';
import { ActionIcon, Alert, Badge, Box, Button, Group, Stack, Text } from '@mantine/core';
import { IconCar, IconNote, IconPencil, IconPlus, IconUsersGroup } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { db } from '../../db/db';
import { formatDate } from '../../domain/dates';
import { activeInvoice } from '../../domain/invoice';
import { formatPhone } from '../../domain/phone';
import { customerFace } from '../../domain/customerName';
import { formatPlate } from '../../domain/plates';
import { loadHistoryDebts } from '../../services/debts';
import { statusOf } from '../../services/flow';
import { bundleAmountDue, loadRowBundles } from '../../services/orders';
import { ContactTiles, EmptyState, Field, Kpi, List, ListRow, Money, NotFound, PageHeader, PageSkeleton, PersonAvatar, PlateText, Section } from '../../ui/components';
import { LinkedMoney } from '../money/LinkedMoney';
import { StatusTag } from '../job/phase';
import { CustomerDrivers } from '../job/Driver';
import { jobTotal } from '../board/jobFacts';
import { CustomerHistory, CustomerStatement } from './HistoryInvoices';
import { CustomerLineOf } from './CustomerLine';
import { CustomerModal, VehicleModal } from './forms';
import { ChatPicker } from '../whatsapp/ChatPicker';
import { setCustomerGroup } from '../../services/waAuto';
import { waReady } from '../../services/whatsapp';
import { useWaSel } from '../../ui/waSel';
import { CustomerServiceBlock } from '../service/ServiceBlocks';
import { DocsBlock } from '../docs/ClientDocs';
import { useAction } from '../../ui/hooks';
import { useMoreRows } from '../../ui/moreRows';
import { SimpleGrid } from '../../ui/SimpleGrid';

/** A company's jobs drawn before «Все»: its cars are right under them (v1.140). */
const FIRST_JOBS = 8;

export function CustomerPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [edit, setEdit] = useState(false);
  const [addCar, setAddCar] = useState(false);
  const phone = usePhone();
  // Its WhatsApp group (v0.79): picked among the garage's WhatsApp groups.
  const waLinked = useWaSel(waReady);
  const [groupPick, setGroupPick] = useState(false);
  const { run } = useAction();
  const data = useScreenLiveQuery(async () => {
    const c = await db.customers.get(id!);
    if (!c) return null;
    const [cars, orders] = await Promise.all([db.vehicles.where('customerId').equals(c.id).toArray(), db.orders.where('customerId').equals(c.id).reverse().sortBy('createdAt')]);
    // v1.13: what the sums need of each job (its lines, invoices, payments) — a table at a time, not every job whole
    const bundles = (await loadRowBundles(orders)).filter(Boolean);
    // (each visit's status by the same reading — v1.108: a row read its job whole for it)
    const statuses = new Map(bundles.flatMap((b) => (b ? [[b.order.id, statusOf(b)] as const] : [])));
    // v1.140 (the audit of 30/12, №38): what each came to, on its row
    const sums = new Map(bundles.flatMap((b) => (b ? [[b.order.id, jobTotal(b)] as const] : [])));
    let debt = 0;
    let invoiced = 0;
    for (const b of bundles) {
      if (!b) continue;
      if (['delivered', 'closed'].includes(b.order.stage)) debt += Math.max(0, bundleAmountDue(b));
      invoiced += activeInvoice(b.invoices)?.totalFils ?? 0;
    }
    // v0.47: and what its invoices from before the app still owe (the same sum as on its card in «Долги»).
    const [before, dues] = await Promise.all([db.historyInvoices.where('customerId').equals(c.id).toArray(), loadHistoryDebts(c.id)]);
    debt += (dues[0]?.dues ?? []).reduce((a, d) => a + d.dueFils, 0);
    // v1.136 (the audit 30/12, №15): …and what they came to — the sum said is of every invoice the customer was given.
    invoiced += before.reduce((a, h) => a + h.totalFils, 0);
    return { c, cars, orders, statuses, sums, debt, invoiced, vehicles: new Map(cars.map((v) => [v.id, v])) };
  }, [id]);
  // A company's page (v1.108: hundreds of visits, dozens of cars) is drawn as it is scrolled.
  const visitRows = useMoreRows(data?.orders.length ?? 0, id ?? '', 20);
  const [allJobs, setAllJobs] = useState('');
  const carRows = useMoreRows(data?.cars.length ?? 0, id ?? '', 12);
  if (data === undefined) return <PageSkeleton variant="detail" />;
  if (data === null) return <NotFound />;
  const { c, cars, orders, statuses, sums, debt, invoiced, vehicles } = data;
  const displayName = c.type === 'company' && c.companyName ? c.companyName : c.name;
  // v1.140 (№37): without a name — the car's number; its phone stands right under the title
  const face = customerFace(c, cars);
  const title = face && 'name' in face ? face.name : face && 'plate' in face ? formatPlate(face.plate) : t('customer.noName');
  // v1.140 (№38): a company of dozens of cars — its jobs first, its statement over them; a person — the cars first, as before.
  const company = c.type === 'company';
  const shown = company && allJobs !== c.id ? FIRST_JOBS : visitRows.limit;
  const carsPart = (
    <Section
      title={t('customer.vehicles')}
      action={
        <Button size="compact-sm" variant="subtle" leftSection={<IconPlus size={14} />} onClick={() => setAddCar(true)}>
          {t('vehicle.new')}
        </Button>
      }
    >
      {cars.length === 0 ? (
        <EmptyState icon={IconCar}>{t('customer.noCars')}</EmptyState>
      ) : (
        <List>
          {cars.slice(0, carRows.limit).map((v) => (
            <ListRow
              key={v.id}
              data-route={`/vehicles/${v.id}`} onClick={() => navigate(`/vehicles/${v.id}`)}
              chevron
              left={<PlateText plate={v.plate} size="sm" />}
              title={`${v.make} ${v.model}${v.year ? ` ${v.year}` : ''}`}
              subtitle={v.vin ? `VIN ${v.vin}` : undefined}
              right={
                <Button
                  visibleFrom="xs"
                  size="compact-sm"
                  variant="light"
                  style={{ flexShrink: 0 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    navigate(`/orders/new?vehicleId=${v.id}`);
                  }}
                >
                  {t('search.newJob')}
                </Button>
              }
            />
          ))}
        </List>
      )}
      {carRows.more()}
    </Section>
  );
  const jobsPart = (
    <Section title={t('customer.orders')}>
      {orders.length === 0 ? (
        <EmptyState>{t('customer.noOrders')}</EmptyState>
      ) : (
        <List>
          {orders.slice(0, shown).map((o) => {
            const v = vehicles.get(o.vehicleId);
            const status = statuses.get(o.id);
            return (
              <ListRow
                key={o.id}
                data-route={`/orders/${o.id}`} onClick={() => navigate(`/orders/${o.id}`)}
                chevron
                title={
                  <>
                    №{o.number} · {v ? `${v.make} ${v.model}` : ''}
                  </>
                }
                subtitle={
                  <Stack gap={4}>
                    <span>
                      {cars.length > 1 && v?.plate?.number && (
                        <>
                          <PlateText plate={v.plate} size="xs" />{' '}
                        </>
                      )}
                      {formatDate(o.createdAt)}
                      {o.complaint ? ` · ${o.complaint}` : ''}
                      {o.driver ? ` · ${o.driver.name || formatPhone(o.driver.phone)}` : ''}
                    </span>
                    <Group gap={6}>
                      {status && <StatusTag status={status} />}
                      {o.warrantyOfOrderId && <Badge color="grape" size="sm">{t('flags.warranty')}</Badge>}
                    </Group>
                  </Stack>
                }
                right={sums.get(o.id) ? <Money fils={sums.get(o.id)!} fw={600} /> : undefined}
              />
            );
          })}
        </List>
      )}
      {shown < orders.length && company && allJobs !== c.id ? (
        <Button fullWidth variant="default" mt="sm" onClick={() => setAllJobs(c.id)} data-all-jobs>
          {t('board.all')} · {orders.length}
        </Button>
      ) : (
        visitRows.more()
      )}
    </Section>
  );
  return (
    <>
      <PageHeader
        back
        eyebrow={t(c.type === 'company' ? 'customer.company' : 'customer.individual')}
        title={title}
        right={
          // v1.39 (design audit 02/12, С7/К3): a round pencil, as on the staff page — the «✎ Изменить» capsule cut the title
          // to «Desert Logistic…», «Lexus RX 350 2…».
          <ActionIcon size={44} radius="xl" variant="default" className="glass" aria-label={t('common.edit')} onClick={() => setEdit(true)} data-edit>
            <IconPencil size={20} />
          </ActionIcon>
        }
      />
      {/* On a wide PC (v0.41) the card beside what it has; on a phone one after the other, as before. */}
      <DeskSplit
        desk={!phone}
        side={
          <>
            <Box className="surface" p="md">
              {/* The name is the large title above: the card starts with how to reach the customer. */}
              <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
                <PersonAvatar name={displayName} company={c.type === 'company'} size={52} />
                <Box style={{ minWidth: 0 }}>
                  <Text fz={17} fw={600} className="tnum selectable" c={c.phone ? undefined : 'dimmed'}>
                    {c.phone ? formatPhone(c.phone) : t('customer.noPhone')}
                  </Text>
                  {c.type === 'company' && c.companyName && c.name && (
                    <Text fz={15} c="dimmed" lineClamp={1}>
                      {t('customer.contact')}: {c.name}
                    </Text>
                  )}
                </Box>
              </Group>
              {/* v1.54 (the status audit, С6): what they owe and for which month, their cars here and what we wait for. */}
              <CustomerLineOf customerId={c.id} max={c.type === 'company' ? 3 : 6} onCar={(orderId) => navigate(`/orders/${orderId}`)} />
              <ContactTiles phone={c.phone} whatsapp={c.whatsapp} telegram={c.telegram} />
              {/* Its own WhatsApp group (v0.79): each visit's report goes there with one tap — no prices. */}
              {(waLinked || c.waGroup) && (
                <button type="button" className="wa-group-row tap" onClick={() => waLinked && setGroupPick(true)} data-customer-wa-group>
                  <span className="row-icon" style={{ background: 'var(--mantine-color-green-6)' }} aria-hidden>
                    <IconUsersGroup size={17} stroke={2} />
                  </span>
                  <span className="wa-group-label">{t('wa.auto.clientGroup')}</span>
                  <span className="wa-group-name" data-set={c.waGroup ? true : undefined}>{c.waGroup?.name ?? t('wa.auto.pick')}</span>
                </button>
              )}
              <SimpleGrid cols={{ base: 2, sm: 4 }} mt="md" spacing="md">
                <Field label={t('customer.docLanguage')}>{t(`lang.${c.docLanguage}`)}</Field>
                <Field label={t('customer.channel')}>{c.preferredChannel === 'call' ? t('customer.call') : c.preferredChannel === 'telegram' ? 'Telegram' : 'WhatsApp'}</Field>
                <Field label={t('customer.source')}>{c.source ? t(`source.${c.source}`) : '—'}</Field>
                <Field label="TRN">{c.trn || '—'}</Field>
              </SimpleGrid>
              {/* Labelled as the fields beside it (К6: the address alone, no label). */}
              {c.address && (
                <Box mt="md">
                  <Field label={t('customer.address')}>{c.address}</Field>
                </Box>
              )}
            </Box>
            {c.notes && (
              <Alert mt="md" color="yellow" icon={<IconNote size={18} />}>
                {c.notes}
              </Alert>
            )}
            <SimpleGrid cols={3} spacing="sm" mt="md" className="kpi-three">
              <Kpi label={t('customer.visitsTitle')} value={orders.length} />
              <Kpi label={t('customer.invoiced')} value={<Money fils={invoiced} display bare />} />
              {/* No debt is no figure: a quiet dash, the red amount only when there is one. */}
              <Kpi label={t('flags.debt')} value={debt ? <Money fils={debt} display bare /> : <span style={{ color: 'var(--app-label-3)' }}>—</span>} color={debt ? 'red' : undefined} />
            </SimpleGrid>
          </>
        }
        main={
          <>
            {company && <CustomerStatement customer={c} />}
            {company && jobsPart}
            {carsPart}
            {/* v1.16: its cars due for a regular service — one tap to them and their message */}
            <CustomerServiceBlock customerId={c.id} />
            {/* v1.101 (note №99): the customer's documents — a passing, an insurance, an Emirates ID */}
            <DocsBlock customerId={c.id} />
            {/* Who brought its cars (v0.43): a company's drivers, each with the jobs he brought. */}
            <CustomerDrivers customerId={c.id} />
            {/* Its invoices from before the app (v0.45): read off their PDFs, for its reports. */}
            <CustomerHistory customer={c} />
            {!company && jobsPart}
            <Box mt="lg">
              <LinkedMoney link={{ customerId: c.id }} by="customerId" />
            </Box>
          </>
        }
      />
      <CustomerModal opened={edit} onClose={() => setEdit(false)} customer={c} />
      {groupPick && (
        <ChatPicker
          opened={groupPick}
          kind="group"
          title={t('wa.auto.clientGroup')}
          onClose={() => setGroupPick(false)}
          onPick={(to) => void run(() => setCustomerGroup(c.id, to))}
          onClear={c.waGroup ? () => void run(() => setCustomerGroup(c.id, undefined)) : undefined}
        />
      )}
      <VehicleModal opened={addCar} onClose={() => setAddCar(false)} customerId={c.id} />
    </>
  );
}
