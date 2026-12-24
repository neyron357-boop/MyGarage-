import { ActionIcon, Alert, Box, Button, Group, Select, Stack, Text, Timeline } from '@mantine/core';
import { IconAlertTriangle, IconGauge, IconPencil, IconPlus, IconUser } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { db } from '../../db/db';
import { paintOf } from '../../domain/carColor';
import { formatDate } from '../../domain/dates';
import { itemAmounts, itemTitle } from '../../domain/items';
import { formatKm } from '../../domain/odometer';
import { formatPhone } from '../../domain/phone';
import { changeVehicleOwner } from '../../services/customers';
import { statusOf } from '../../services/flow';
import { mileageHistory } from '../../services/mileage';
import { loadRowBundles } from '../../services/orders';
import { EmptyState, Field, Kpi, List, ListRow, Money, NotFound, PageHeader, PageSkeleton, PlateText, Section } from '../../ui/components';
import { useAction, useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { DeskSplit } from '../../ui/desk';
import { SimpleGrid } from '../../ui/SimpleGrid';
import { VehicleModal } from './forms';
import { StatusTag } from '../job/phase';
import { CarServiceBlock } from '../service/ServiceBlocks';
import { DocsBlock } from '../docs/ClientDocs';
import { LinkedMoney } from '../money/LinkedMoney';

export function VehiclePage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const { run } = useAction();
  const [edit, setEdit] = useState(false);
  const [ownerPick, setOwnerPick] = useState<string | null>(null);
  const phone = usePhone();
  const data = useScreenLiveQuery(async () => {
    const v = await db.vehicles.get(id!);
    if (!v) return null;
    const [owner, orders, owners, customers] = await Promise.all([
      db.customers.get(v.customerId),
      db.orders.where('vehicleId').equals(v.id).reverse().sortBy('createdAt'),
      db.ownerships.where('vehicleId').equals(v.id).toArray(),
      db.customers.toArray(),
    ]);
    // Its mileage by visit (v0.44): each job's own, else its act's or scanner report's — the earliest first. Its visits with their
    // lines and answers — one reading (v1.108: a row read its job whole for its status).
    const [mileage, rows] = await Promise.all([mileageHistory(v.id), loadRowBundles(orders)]);
    const visits = rows.flatMap((b) => (b ? [b] : []));
    const declined = visits.flatMap((b) => b.items.filter((i) => i.approvalState === 'declined'));
    const decisions = visits.flatMap((b) => b.decisions);
    const statuses = new Map(visits.map((b) => [b.order.id, statusOf(b)]));
    return { v, owner, orders, statuses, owners, customers, declined, decisions, mileage };
  }, [id]);
  if (data === undefined) return <PageSkeleton variant="detail" />;
  if (data === null) return <NotFound />;
  const { v, owner, orders, statuses, owners, customers, declined, decisions, mileage } = data;
  const lastKm = mileage[mileage.length - 1]?.km;
  const declinedAt = (itemId: string) => decisions.filter((d) => d.itemId === itemId && d.decision === 'decline').pop()?.decidedAt;
  return (
    <>
      <PageHeader
        back
        eyebrow={t('vehicle.card')}
        title={`${v.make} ${v.model}${v.year ? ` ${v.year}` : ''}`}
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
              <Group justify="space-between" align="flex-start">
                <PlateText plate={v.plate} size="lg" />
                <Button leftSection={<IconPlus size={18} />} data-route={`/orders/new?vehicleId=${v.id}`} onClick={() => navigate(`/orders/new?vehicleId=${v.id}`)}>
                  {t('search.newJob')}
                </Button>
              </Group>
              <SimpleGrid cols={{ base: 2, sm: 4 }} mt="md" spacing="md">
                <Field label="VIN" className="field-vin">
                  <Text span ff="monospace" size="sm">
                    {v.vin || '—'}
                  </Text>
                </Field>
                <Field label={t('vehicle.engine')}>{v.engine || '—'}</Field>
                {/* In the interface's words (v1.69, PC audit К3: «White» in the Russian card) — the word typed when no paint is known. */}
                <Field label={t('vehicle.color')}>{paintOf(v.color) ? t(`carColor.${paintOf(v.color)}`) : v.color || '—'}</Field>
                <Field label={t('vehicle.owner')}>
                  {owner ? (
                    <Text span size="sm" fw={600} c="cobalt.6" style={{ cursor: 'pointer' }} data-route={`/customers/${owner.id}`} onClick={() => navigate(`/customers/${owner.id}`)}>
                      {owner.name}
                    </Text>
                  ) : (
                    '—'
                  )}
                </Field>
              </SimpleGrid>
            </Box>
            <SimpleGrid cols={2} spacing="sm" mt="md">
              <Kpi label={t('customer.visitsTitle')} value={orders.length} />
              <Kpi label={t('vehicle.lastMileage')} value={
                  lastKm !== undefined ? (
                    <span className="last-km" style={{ whiteSpace: 'nowrap' }}>
                      {formatKm(lastKm)}
                      <Text span inherit fz="0.5em" c="dimmed">
                        {' '}
                        {t('unit.km')}
                      </Text>
                    </span>
                  ) : (
                    '—'
                  )
                } />
            </SimpleGrid>
          </>
        }
        main={
          <>
            {declined.length > 0 && (
              <Section title={t('vehicle.declinedRecs')} description={t('vehicle.declinedHint')}>
                <Alert color="orange" icon={<IconAlertTriangle size={18} />} p="sm">
                  <Stack gap={6}>
                    {declined.map((i) => (
                      <Group key={i.id} justify="space-between" wrap="nowrap">
                        <Text size="sm">{itemTitle(i, lang)}</Text>
                        <Text size="xs" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
                          <Money fils={itemAmounts(i).gross} /> · {formatDate(declinedAt(i.id) ?? i.createdAt)}
                        </Text>
                      </Group>
                    ))}
                  </Stack>
                </Alert>
              </Section>
            )}
            {/* v1.16: its regular services — when last, how often, when next */}
            <CarServiceBlock vehicleId={v.id} />
            {/* v1.101 (note №99): its documents — a passing, an insurance, a registration */}
            <DocsBlock customerId={v.customerId} vehicleId={v.id} />
            <Section title={t('customer.orders')}>
              {orders.length === 0 ? (
                <EmptyState>{t('customer.noOrders')}</EmptyState>
              ) : (
                <List>
                  {orders.map((o) => (
                    <ListRow key={o.id} data-route={`/orders/${o.id}`} onClick={() => navigate(`/orders/${o.id}`)} chevron title={`№${o.number} · ${formatDate(o.arrivedAt ?? o.createdAt)}`} subtitle={
                        // The step under the words, as on the customer's page (К4: on the right it squeezed the complaint to two lines).
                        <Stack gap={4} align="flex-start">
                          {(o.complaint || o.driver) && <span>{[o.complaint, o.driver ? o.driver.name || formatPhone(o.driver.phone) : ''].filter(Boolean).join(' · ')}</span>}
                          {statuses.has(o.id) && <StatusTag status={statuses.get(o.id)!} />}
                        </Stack>
                      } />
                  ))}
                </List>
              )}
            </Section>
            <Box mt="lg">
              <LinkedMoney link={{ vehicleId: v.id, customerId: v.customerId }} by="vehicleId" />
            </Box>
            {mileage.length > 0 && (
              <Section title={t('vehicle.mileageHistory')}>
                <Box className="surface" p="md">
                  <Timeline bulletSize={22} lineWidth={2} active={mileage.length}>
                    {mileage.map((m) => (
                      <Timeline.Item key={m.orderId} bullet={<IconGauge size={12} />} title={`${formatKm(m.km)} ${t('unit.km')}`}>
                        <Text size="xs" c="dimmed">
                          {formatDate(m.at)} · №{m.number}
                        </Text>
                      </Timeline.Item>
                    ))}
                  </Timeline>
                </Box>
              </Section>
            )}
            <Section title={t('vehicle.owners')}>
              <Box className="surface" p="md">
                <Stack gap={6}>
                  {owners.map((o) => (
                    <Group key={o.id} gap="xs" wrap="nowrap">
                      <IconUser size={16} color="var(--mantine-color-dimmed)" />
                      <Text size="sm">
                        {customers.find((c) => c.id === o.customerId)?.name} · {formatDate(o.from)} – {o.to ? formatDate(o.to) : t('vehicle.now')}
                      </Text>
                    </Group>
                  ))}
                </Stack>
                {/* The choice across the card, its button under it (К5: both squeezed in one row, the hint cut). */}
                <Stack mt="md" gap="sm">
                  <Select
                    label={t('vehicle.changeOwner')}
                    placeholder={t('vehicle.pickOwner')}
                    data={customers.filter((c) => c.id !== v.customerId).map((c) => ({ value: c.id, label: c.name }))}
                    value={ownerPick}
                    onChange={setOwnerPick}
                    searchable
                  />
                  <Button variant="default" fullWidth disabled={!ownerPick} onClick={() => ownerPick && run(() => changeVehicleOwner(v.id, ownerPick), 'common.saved')}>
                    {t('common.save')}
                  </Button>
                </Stack>
              </Box>
            </Section>
          </>
        }
      />
      <VehicleModal opened={edit} onClose={() => setEdit(false)} vehicle={v} />
    </>
  );
}
