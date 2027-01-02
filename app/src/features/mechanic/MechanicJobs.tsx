import { ActionIcon } from '@mantine/core';
import { IconCar, IconUserCircle } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { db } from '../../db/db';
import { boardMatches } from '../../domain/boardSearch';
import { onWorkList } from '../../domain/mechanicWork';
import { visitCovers } from '../../services/cover';
import { useSync } from '../../services/sync/config';
import { accountNow } from '../../services/sync/identity';
import { EmptyState, List, ListRow, MediaImage, PageHeader, PageSkeleton, PlateText, SearchField, StageBadge } from '../../ui/components';
import { StockCar } from '../../ui/StockCar';
import { AccountNotice } from '../account/SyncState';

/** The cars here now, the one last worked on first. */
async function load() {
  const orders = (await db.orders.toArray()).filter(onWorkList).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const cars = new Map((await db.vehicles.bulkGet([...new Set(orders.map((o) => o.vehicleId))])).flatMap((v) => (v ? [[v.id, v] as const] : [])));
  const covers = await visitCovers(orders);
  return orders.map((order) => ({ order, car: cars.get(order.vehicleId), cover: covers.get(order.id) }));
}

export function MechanicJobs() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { state } = useSync();
  const [q, setQ] = useState('');
  const jobs = useLiveQuery(load, []);
  const shown = jobs?.filter(({ order, car }) => boardMatches({ number: order.number, plate: car?.plate ?? { emirate: 'DXB', code: '', number: '' }, make: car?.make, model: car?.model }, q));
  return (
    <>
      <PageHeader
        title={accountNow()?.garageName ?? ''}
        right={
          <ActionIcon variant="subtle" color="gray" size={44} radius="xl" aria-label={t('mechApp.account')} onClick={() => navigate('/account')} data-mech-account>
            <IconUserCircle size={26} stroke={1.8} />
          </ActionIcon>
        }
      />
      <AccountNotice />
      <div className="mech-find">
        <SearchField value={q} onChange={setQ} placeholder={t('mechApp.find')} />
      </div>
      {!shown || (!jobs?.length && state.refill) ? (
        <PageSkeleton />
      ) : shown.length ? (
        <List>
          {shown.map(({ order, car, cover }) => (
            <ListRow
              key={order.id}
              left={<span className="mech-photo">{cover ? <MediaImage id={cover} w={88} h={60} radius="0" /> : car && <StockCar make={car.make} model={car.model} />}</span>}
              title={<span data-mech-job={order.id}>{car ? `${car.make} ${car.model}` : t('order.title')}</span>}
              subtitle={
                <span className="mech-row-sub">
                  <span>№{order.number}</span>
                  {car && <PlateText plate={car.plate} size="xs" />}
                  <StageBadge stage={order.stage} size="sm" />
                </span>
              }
              onClick={() => navigate(`/orders/${order.id}`)}
              chevron
            />
          ))}
        </List>
      ) : (
        <EmptyState icon={IconCar} title={t('mechApp.none')} />
      )}
    </>
  );
}
