import { useScreenLiveQuery, usePhone } from '../../ui/hooks';
import { ActionIcon, Box, Text } from '@mantine/core';
import { IconPlus, IconUsers } from '@tabler/icons-react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { db } from '../../db/db';
import { dayShort } from '../../domain/dates';
import { formatPhone } from '../../domain/phone';
import type { Customer, Vehicle } from '../../domain/types';
import { customerFace, manyCars } from '../../domain/customerName';
import { EmptyState, List, ListRow, PageHeader, PersonAvatar, PlateText, SearchField } from '../../ui/components';
import { DataTable, type Column } from '../../ui/DataTable';
import { useMoreRows } from '../../ui/moreRows';
import { CustomerModal } from './forms';

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('');
}

/**
 * `seen` (v1.88, the owner's note #70: «самый верх — только релевантных клиентов и новых по умолчанию»): the customer's latest —
 * its newest job, else when it was added. The list starts with it, newest first: who came lately and who is new on top, the
 * unnamed ones added once and never seen again at the foot.
 */
type Row = { c: Customer; cars: Vehicle[]; visits: number; last: string; seen: string };

export function CustomersPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const phone = usePhone();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  // Read once and again when it changes; each letter of the search only filters it (v1.108: every letter read the customers, the cars
  // and all the jobs of the garage anew).
  const all = useScreenLiveQuery(async () => {
    const [cs, vs, orders] = await Promise.all([db.customers.orderBy('name').toArray(), db.vehicles.toArray(), db.orders.toArray()]);
    const carsBy = new Map<string, Vehicle[]>();
    for (const v of vs) if (v.customerId) carsBy.set(v.customerId, [...(carsBy.get(v.customerId) ?? []), v]);
    // The last visit (v0.41, a PC's column): the newest job of the customer.
    const visitsBy = new Map<string, { n: number; last: string }>();
    for (const o of orders) {
      const was = visitsBy.get(o.customerId) ?? { n: 0, last: '' };
      visitsBy.set(o.customerId, { n: was.n + 1, last: o.createdAt > was.last ? o.createdAt : was.last });
    }
    return cs
      .filter((c) => !c.archivedAt)
      .map((c): Row => {
        const { n: visits, last } = visitsBy.get(c.id) ?? { n: 0, last: '' };
        return { c, cars: carsBy.get(c.id) ?? [], visits, last, seen: last > (c.createdAt ?? '') ? last : c.createdAt ?? '' };
      })
      .sort((a, b) => (a.seen === b.seen ? 0 : a.seen < b.seen ? 1 : -1));
  }, []);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!all || !s) return all;
    const digits = s.replace(/\D/g, '').replace(/^0+/, '');
    // v0.99 (audit Ч23): the car's number, make or model finds its customer.
    const plateDigits = s.replace(/\D/g, '');
    const carHit = (r: Row) => r.cars.some((v) => (plateDigits.length >= 2 && (v.plate?.number ?? '').includes(plateDigits)) || (s.length >= 2 && [v.make, v.model].some((x) => !!x && x.toLowerCase().includes(s))));
    return all.filter((r) => r.c.name.toLowerCase().includes(s) || (r.c.companyName ?? '').toLowerCase().includes(s) || (digits.length >= 3 && r.c.phone.includes(digits)) || carHit(r));
  }, [all, q]);
  const drawn = useMoreRows(phone ? (list?.length ?? 0) : 0, q, 14);
  const nameOf = (c: Customer) => (c.type === 'company' && c.companyName ? c.companyName : c.name);
  // v1.140 (the audit of 30/12, №37): without a name — the car's number, then the phone; many cars — their number, not every name.
  const face = (r: Pick<Row, 'c' | 'cars'>) => {
    const f = customerFace(r.c, r.cars);
    return !f ? t('customer.noName') : 'name' in f ? f.name : 'plate' in f ? <PlateText plate={f.plate} size="sm" /> : formatPhone(f.phone);
  };
  const carsWords = (cars: Vehicle[]) => (manyCars(cars.length) ? t('carFind.cars', { count: cars.length }) : cars.map((v) => [v.make, v.model].filter(Boolean).join(' ')).filter(Boolean).join(', '));
  const open1 = (c: Customer) => navigate(`/customers/${c.id}`);
  // On a PC (v0.41): one table — a customer a line, sorted by a click on a head.
  const cols: Column<Row>[] = [
    {
      key: 'customer',
      label: t('desk.col.customer'),
      sort: (r) => nameOf(r.c).toLowerCase(),
      cell: (r) => (
        <span className="dt-who">
          <PersonAvatar name={r.c.companyName || r.c.name} company={r.c.type === 'company'} size={34} />
          <span className="dt-main dt-clip">{face(r)}</span>
        </span>
      ),
    },
    { key: 'phone', label: t('desk.col.phone'), cell: (r) => (r.c.phone ? formatPhone(r.c.phone) : ''), sort: (r) => r.c.phone, muted: true, nowrap: true, width: 190 },
    { key: 'cars', label: t('desk.col.cars'), cell: (r) => <span className="dt-clip">{carsWords(r.cars)}</span>, sort: (r) => r.cars.length, desc: true },
    { key: 'visits', label: t('desk.col.visits'), cell: (r) => r.visits, sort: (r) => r.visits, desc: true, align: 'right', width: 110 },
    {
      key: 'last',
      label: t('desk.col.last'),
      cell: (r) => {
        if (!r.last) return '';
        const d = dayShort(r.last);
        return d.word ? t(`common.${d.word}`) : d.text;
      },
      // (v1.88: by the customer's latest — a new one without a visit yet sits with the latest visits.)
      sort: (r) => r.seen,
      desc: true,
      align: 'right',
      muted: true,
      nowrap: true,
      width: 140,
    },
  ];
  return (
    <>
      <PageHeader
        back={phone ? '/more' : undefined}
        title={t('nav.customers')}
        subtitle={list ? t('customer.count', { n: list.length }) : undefined}
        right={
          <ActionIcon variant="default" size={40} radius="xl" aria-label={t('customer.newShort')} onClick={() => setOpen(true)}>
            <IconPlus size={22} stroke={2.2} />
          </ActionIcon>
        }
      />
      <Box mb="md" maw={phone ? undefined : 560}>
        <SearchField placeholder={t('customer.searchPlaceholder')} value={q} onChange={setQ} />
      </Box>
      {list && list.length === 0 ? (
        <EmptyState icon={IconUsers} title={q ? t('search.noResults') : t('customer.empty')} />
      ) : !phone ? (
        list && <DataTable rows={list} columns={cols} rowKey={(r) => r.c.id} onRow={(r) => open1(r.c)} rowRoute={(r) => `/customers/${r.c.id}`} initialSort={{ key: 'last', dir: -1 }} sortId="customers.v2" label={t('nav.customers')} page />
      ) : (
        <List>
          {list?.slice(0, drawn.limit).map(({ c, cars, visits }) => (
            <ListRow
              key={c.id}
              onClick={() => open1(c)}
              chevron
              left={
                <PersonAvatar name={c.companyName || c.name} company={c.type === 'company'} size={44} />
              }
              title={face({ c, cars })}
              subtitle={[c.phone && (nameOf(c) || cars.some((v) => v.plate?.number)) ? formatPhone(c.phone) : '', carsWords(cars)].filter(Boolean).join(' · ')}
              right={
                <Box ta="right" visibleFrom="xs" style={{ flexShrink: 0 }}>
                  <Text size="sm" fw={700} className="tnum">
                    {visits}
                  </Text>
                  <Text size="10px" c="dimmed">
                    {t('customer.visits')}
                  </Text>
                </Box>
              }
            />
          ))}
        </List>
      )}
      {phone && drawn.more()}
      <CustomerModal opened={open} onClose={() => setOpen(false)} onSaved={(c) => navigate(`/customers/${c.id}`)} onPick={(c) => navigate(`/customers/${c.id}`)} />
    </>
  );
}
