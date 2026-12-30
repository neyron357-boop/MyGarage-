import { ActionIcon, Box, Button, Group, Stack, Text } from '@mantine/core';
import { IconBrandWhatsapp, IconHistory, IconPhone, IconPlus, IconUserSearch } from '@tabler/icons-react';
import { Fragment, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { db, whereAnyOf } from '../../db/db';
import { formatDate } from '../../domain/dates';
import { formatPhone } from '../../domain/phone';
import { jobNumberOf, matchJobs, type JobMatch } from '../../domain/search';
import { Marked } from './Marked';
import type { Customer, Order, Stage } from '../../domain/types';
import { search, type SearchHit } from '../../services/customers';
import { whatsappUrl } from '../../services/messages';
import { loadJobIndex, type JobHitData } from '../../services/search';
import { searchBoughtParts } from '../../services/priceBook';
import { wholeTable } from '../../services/tableCache';
import { useCalmQuery } from '../../ui/calmQuery';
import { looksLikePn } from '../../domain/partNumbers';
import { BoughtSearch } from '../parts/Suppliers';
import { InvoiceHits, useInvoiceSearch } from '../money/InvoiceSearch';
import { EmptyState, List, ListRow, PageHeader, PlateLine, SearchField, Section, PersonAvatar } from '../../ui/components';
import { OrderStatus } from '../job/phase';
import { CustomerLineOf } from '../customers/CustomerLine';
import { CarThumb } from '../job/CarCover';
import { useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { useMoreRows } from '../../ui/moreRows';

export type Hit = SearchHit & { activeOrder?: { id: string; number: number; stage: Stage }; history?: Order[]; historyCount?: number };

/**
 * Cars and customers for the query, each car with its job in the workshop (if any) and its last visits
 * — so the history stays in sight also once a new job for the car is open.
 */
export function useSearch(q: string) {
  return useScreenLiveQuery(async () => {
    const hits = await search(q);
    const ids = hits.map((h) => h.vehicle?.id).filter((x): x is string => !!x);
    const orders = await whereAnyOf(db.orders, 'vehicleId', ids);
    return hits.map((h) => {
      const mine = h.vehicle ? orders.filter((o) => o.vehicleId === h.vehicle!.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : [];
      const activeOrder = mine.find((o) => o.stage !== 'closed' && o.stage !== 'cancelled');
      const past = mine.filter((o) => o.id !== activeOrder?.id);
      return { ...h, activeOrder, history: past.slice(0, 3), historyCount: past.length };
    }) as Hit[];
  }, [q]);
}

function useCustomerName() {
  const { t } = useTranslation();
  return (c: Customer | undefined) => (c ? (c.type === 'company' && c.companyName ? c.companyName : c.name) || t('customer.noName') : '');
}

/** A search result: the car and its owner, the plate in the line under it (the text keeps the width). */
export function HitRow({ hit, onClick, right }: { hit: Hit; onClick?: () => void; right?: React.ReactNode }) {
  const nameOf = useCustomerName();
  const name = nameOf(hit.customer);
  const phone = hit.customer.phone ? formatPhone(hit.customer.phone) : '';
  return (
    <ListRow
      onClick={onClick}
      chevron={!right}
      left={
        hit.vehicle ? (
          <CarThumb vehicleId={hit.vehicle.id} w={88} h={60} />
        ) : (
          <PersonAvatar name={hit.customer.companyName || hit.customer.name} company={hit.customer.type === 'company'} />
        )
      }
      // The board's row (Д5): the photo, the car 16/600, the plate and the customer under it, the step.
      title={
        <Text span fz={16} fw={600} lh={1.3}>
          {hit.vehicle ? `${hit.vehicle.make} ${hit.vehicle.model}${hit.vehicle.year ? ` ${hit.vehicle.year}` : ''}` : name}
        </Text>
      }
      subtitle={
        <Stack gap={4} align="flex-start">
          <PlateLine plate={hit.vehicle?.plate}>{[hit.vehicle ? name : '', phone].filter(Boolean).join(' · ')}</PlateLine>
          {hit.activeOrder && <OrderStatus orderId={hit.activeOrder.id} />}
          {/* v1.54 (С6): the customer's line — a car found says only the owner's debt (its own job's status is above). */}
          <CustomerLineOf customerId={hit.customer.id} debt={!!hit.vehicle} />
        </Stack>
      }
      right={right}
    />
  );
}

/** A job found by what was done in it: the matching lines first, then the job, car and customer. */
function JobRow({ m, onClick, 'data-route': route }: { m: JobMatch<JobHitData>; onClick: () => void; 'data-route'?: string }) {
  const { t } = useTranslation();
  const nameOf = useCustomerName();
  const { order: o, vehicle: v, customer: c } = m.doc.data;
  const car = v ? [v.make, v.model].filter(Boolean).join(' ') : '';
  const shown = m.fields.slice(0, 3);
  const more = m.fields.length - shown.length;
  // The car first (that is what the manager looks for), what matched under it in one line.
  return (
    <ListRow
      data-route={route}
      onClick={onClick}
      chevron
      left={v ? <CarThumb vehicleId={v.id} visit={o} w={88} h={60} /> : undefined}
      // The board's row (Д5): the car 16/600, the plate and the customer under it, what matched, the step.
      title={
        <Text span fz={16} fw={600} lh={1.3}>
          {car || nameOf(c) || `№${o.number}`}
        </Text>
      }
      subtitle={
        <Stack gap={4} align="flex-start">
          {v && <PlateLine plate={v.plate}>{car ? nameOf(c) : ''}</PlateLine>}
          {!m.byNumber && (
            // (cut by letters, not by words: a line ended «ФИЛЬТР ·…» with a third of it free — v1.123)
            <Text span inherit truncate style={{ display: 'block', maxWidth: '100%' }}>
              {shown.map((f, i) => (
                <Fragment key={i}>
                  {i > 0 && ' · '}
                  {f.kind !== 'item' && <Text span inherit c="dimmed">{`${t(`search.field.${f.kind}`)}: `}</Text>}
                  <Marked text={f.text} terms={m.highlight} />
                </Fragment>
              ))}
              {more > 0 && <Text span inherit c="dimmed">{` +${more}`}</Text>}
            </Text>
          )}
          <Group gap={6} className="search-job-meta" style={{ maxWidth: '100%' }}>
            <Text span inherit>
              {[`№${o.number}`, formatDate(o.createdAt)].join(' · ')}
            </Text>
            <OrderStatus orderId={o.id} />
          </Group>
        </Stack>
      }
    />
  );
}

/**
 * What the search finds for `q`: the cars and customers (each car with its job in the workshop and its last visits), the
 * jobs by what was done in them, the suppliers; nothing at all — «Новый заказ». v0.81: the board's own field (the user's
 * brief: «строка поиска вверху экрана «Все»… по госномеру или имени клиента можно искать сразу с главного экрана») shows
 * it under the board's cars that match — `exclude`: the jobs it shows already, `quiet`: it found some itself.
 */
export function SearchResults({ q, exclude, quiet }: { q: string; exclude?: Set<string>; quiet?: boolean }) {
  const { t } = useTranslation();
  const phone = usePhone();
  const navigate = useNavigate();
  const lang = useLang();
  // Typing stays instant; the lists follow a moment later.
  const dq = useDeferredValue(q);
  const found = useSearch(dq);
  const hits = exclude && found ? found.filter((h) => !(h.activeOrder && exclude.has(h.activeOrder.id))) : found;
  // Read once (and again when the data changes); each letter only filters it.
  const jobIndex = useScreenLiveQuery(() => loadJobIndex(lang), [lang], 600);
  // (Compared by its ids: the board makes a new set each time it draws.)
  const exKey = exclude ? [...exclude].sort().join() : '';
  const jobs = useMemo(() => {
    const all = jobIndex && dq.trim() ? matchJobs(jobIndex, dq) : undefined;
    if (!all || !exclude?.size) return all;
    const matches = all.matches.filter((m) => !exclude.has(m.doc.orderId));
    return { matches, total: all.total - (all.matches.length - matches.length) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jobIndex, dq, exKey]);
  // Suppliers too: "toyota headlights" — who to write to, one tap from the result.
  const allSuppliers = useCalmQuery(['suppliers'], async () => (await wholeTable(db.suppliers)).filter((s) => !s.archivedAt), [], 1000);
  const suppliers = useMemo(() => {
    const words = dq.toLowerCase().split(/\s+/).filter((w) => w.length >= 2);
    if (!words.length || !allSuppliers) return [];
    return allSuppliers
      .filter((s) => {
        const hay = `${s.name} ${s.makes?.join(' ') ?? ''} ${s.parts ?? ''} ${s.address ?? ''} ${s.notes ?? ''}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      })
      .slice(0, 6);
  }, [allSuppliers, dq]);
  // v1.07 (the owner: «в каталогах номер появляется — скопировал, вбил в поиск у себя в приложении и находил по номерам»): a part
  // number typed — who sold it to the garage, for how much, for which car (the invoices' and the suppliers' prices), first.
  const byNumber = useScreenLiveQuery(() => (looksLikePn(dq) ? searchBoughtParts(dq) : Promise.resolve(undefined)), [dq]);
  const numSec = q && !!byNumber?.hits.length && (
    <div className="search-by-number" data-search-by-number={byNumber.hits.length}>
      <BoughtSearch found={byNumber} onOpen={(s) => navigate(`/parts?tab=suppliers&q=${encodeURIComponent(s.name)}`)} />
    </div>
  );
  // v1.77 (the owner: «по позициям я нашел этот инвойс, сразу открыл фотографию этого инвойса с ценами»): the invoices whose lines
  // have the words — the supplier papers and the expenses' receipts; a tap — the paper's photo. Not for a part number: it has its own.
  const invoices = useInvoiceSearch(looksLikePn(dq) ? '' : dq);
  const invSec = q && !!invoices?.total && <InvoiceHits found={invoices} q={dq} mt={hits?.length || byNumber?.hits.length ? 'xl' : 0} />;
  // (v1.108: a word finds thirty cars and as many jobs — the first ones at once, the next as they are scrolled to)
  const hitRows = useMoreRows(hits?.length ?? 0, dq, 6);
  // v1.138 (№7): the job of the very number typed — above everything else found.
  const jobNo = jobNumberOf(dq);
  const isExact = (m: JobMatch) => !!jobNo && m.byNumber && m.doc.number === jobNo;
  const exact = jobs?.matches.filter(isExact) ?? [];
  const otherJobs = exact.length ? jobs!.matches.filter((m) => !isExact(m)) : (jobs?.matches ?? []);
  const jobRows = useMoreRows(otherJobs.length, dq, 6);
  const exactSec = q && exact.length > 0 && (
    <div data-search-exact={jobNo} style={{ marginBottom: 24 }}>
      <Section title={t('search.jobs')} mt={0}>
        <List key="exact">
          {exact.map((m) => (
            <JobRow key={m.doc.orderId} m={m} data-route={`/orders/${m.doc.orderId}`} onClick={() => navigate(`/orders/${m.doc.orderId}`)} />
          ))}
        </List>
      </Section>
    </div>
  );
  // What was found: the cars and customers, the jobs, the suppliers.
  const carsSec = q && !!hits?.length && (
    <Section title={t('search.cars')} mt={0}>
      <List key="hits">
        {hits.slice(0, hitRows.limit).map((h) => (
          <Fragment key={(h.vehicle?.id ?? '') + h.customer.id}>
            <HitRow
              hit={h}
              onClick={() => (h.activeOrder ? navigate(`/orders/${h.activeOrder.id}`) : h.vehicle ? navigate(`/vehicles/${h.vehicle.id}`) : navigate(`/customers/${h.customer.id}`))}
              right={
                h.vehicle && !h.activeOrder ? (
                  <Button
                    size="compact-sm"
                    variant="light"
                    style={{ flexShrink: 0 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/orders/new?vehicleId=${h.vehicle!.id}`);
                    }}
                  >
                    {t('search.newJob')}
                  </Button>
                ) : undefined
              }
            />
            {/* The car's last visits stay here, also once a new job for it is open. */}
            {h.history?.map((o) => (
              <ListRow
                key={o.id}
                data-route={`/orders/${o.id}`} onClick={() => navigate(`/orders/${o.id}`)}
                chevron
                left={<IconHistory size={18} stroke={1.8} className="history-icon" aria-hidden />}
                title={<Text span fz={15}>{[`№${o.number}`, formatDate(o.createdAt)].join(' · ')}</Text>}
                subtitle={
                  <Group gap={6} wrap="nowrap">
                    {o.complaint && (
                      <Text span inherit lineClamp={1} style={{ minWidth: 0 }}>
                        {o.complaint}
                      </Text>
                    )}
                    <OrderStatus orderId={o.id} />
                  </Group>
                }
              />
            ))}
            {h.vehicle && (h.historyCount ?? 0) > (h.history?.length ?? 0) && (
              <ListRow data-route={`/vehicles/${h.vehicle!.id}`} onClick={() => navigate(`/vehicles/${h.vehicle!.id}`)} chevron left={<span className="history-icon-space" />} title={<Text span fz={15} c="cobalt.6">{t('search.allVisits', { n: h.historyCount })}</Text>} />
            )}
          </Fragment>
        ))}
      </List>
      {hitRows.more()}
    </Section>
  );
  const jobsSec = q && !!jobs?.total && otherJobs.length > 0 && (
    <Section
      title={t('search.jobs')}
      description={jobs.total > jobs.matches.length ? t('search.jobsMore', { n: otherJobs.length, total: jobs.total - exact.length }) : undefined}
      mt={hits?.length || (phone && invoices?.total) ? 'xl' : 0}
    >
      <List key="jobs">
        {otherJobs.slice(0, jobRows.limit).map((m) => (
          <JobRow key={m.doc.orderId} m={m} data-route={`/orders/${m.doc.orderId}`} onClick={() => navigate(`/orders/${m.doc.orderId}`)} />
        ))}
      </List>
      {jobRows.more()}
    </Section>
  );
  const supSec = q && suppliers.length > 0 && (
    <Section title={t('nav.suppliers')} mt={hits?.length || jobs?.total || invoices?.total ? 'xl' : 0}>
      <List key="suppliers">
        {suppliers.map((s) => (
          <ListRow
            key={s.id}
            title={s.name}
            subtitle={[s.service ? t('suppliers.contractor') : '', s.makes?.join(', '), s.parts].filter(Boolean).join(' · ') || (s.phone ? formatPhone(s.phone) : undefined)}
            data-route={`/parts?tab=suppliers&q=${encodeURIComponent(s.name)}`} onClick={() => navigate(`/parts?tab=suppliers&q=${encodeURIComponent(s.name)}`)}
            right={
              s.phone ? (
                <Group gap={6} wrap="nowrap" style={{ flexShrink: 0 }}>
                  <ActionIcon component="a" href={whatsappUrl(s.phone, '')} target="_blank" rel="noopener" variant="light" color="gray" size={36} radius="xl" aria-label="WhatsApp" onClick={(e: React.MouseEvent) => e.stopPropagation()}>
                    <IconBrandWhatsapp size={19} />
                  </ActionIcon>
                  <ActionIcon component="a" href={`tel:${s.phone}`} variant="light" color="gray" size={36} radius="xl" aria-label={t('customer.call')} onClick={(e: React.MouseEvent) => e.stopPropagation()}>
                    <IconPhone size={18} />
                  </ActionIcon>
                </Group>
              ) : undefined
            }
          />
        ))}
      </List>
    </Section>
  );
  return (
    <>
      {q && !quiet && hits?.length === 0 && jobs?.total === 0 && !suppliers.length && !byNumber?.hits.length && !invoices?.total && (
        <EmptyState
          icon={IconUserSearch}
          title={t('search.noResults')}
          action={
            <Button leftSection={<IconPlus size={18} />} data-route={'/orders/new'} onClick={() => navigate('/orders/new')}>
              {t('nav.newOrder')}
            </Button>
          }
        >
          {t('search.noResultsHint')}
        </EmptyState>
      )}
      {exactSec}
      {phone ? (
        <>
          {numSec}
          {carsSec}
          {invSec}
          {jobsSec}
          {supSec}
        </>
      ) : (
        // On a PC (v0.41): the cars and customers (and the suppliers) on the left, the jobs found on the right.
        <div className="desk-search">
          <div>
            {numSec}
            {carsSec}
            {invSec}
            {supSec}
          </div>
          <div>{jobsSec}</div>
        </div>
      )}
    </>
  );
}

export function SearchPage() {
  const { t } = useTranslation();
  const phone = usePhone();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [q, setQ] = useState(params.get('q') ?? '');
  useEffect(() => {
    const p = params.get('q');
    if (p !== null) setQ(p);
  }, [params]);
  const nameOf = useCustomerName();
  const recent = useScreenLiveQuery(async () => {
    const orders = await db.orders.orderBy('createdAt').reverse().limit(8).toArray();
    const [vs, cs] = await Promise.all([db.vehicles.bulkGet(orders.map((o) => o.vehicleId)), db.customers.bulkGet(orders.map((o) => o.customerId))]);
    return orders.map((o, i) => ({ o, v: vs[i], c: cs[i] }));
  }, []);
  return (
    <>
      <PageHeader back={phone} title={t('search.title')} />
      {/* As wide as what it finds (П6: the field 720 px over results of 1100). */}
      <Box mb="lg">
        {/* On a phone the keyboard waits for a tap on the field (opening the screen only shows the search). */}
        <SearchField autoFocus={!phone} placeholder={t('search.placeholder')} value={q} onChange={setQ} />
      </Box>
      <SearchResults q={q} />
      {!q && (
        <Stack gap={0}>
          {/* What can be searched for is said only while there is nothing to show yet (a new device). */}
          {recent && !recent.length && (
            <Text size="sm" c="dimmed">
              {t('search.hint')}
            </Text>
          )}
          {!!recent?.length && (
            <Section title={t('search.recent')} mt={0}>
              <List>
                {recent.map(({ o, v, c }) => (
                  <ListRow
                    key={o.id}
                    data-route={`/orders/${o.id}`} onClick={() => navigate(`/orders/${o.id}`)}
                    chevron
                    title={v ? `${v.make} ${v.model}` : `№${o.number}`}
                    subtitle={
                      <Stack gap={4} align="flex-start">
                        <PlateLine plate={v?.plate}>{[`№${o.number}`, nameOf(c), formatDate(o.createdAt)].join(' · ')}</PlateLine>
                        <OrderStatus orderId={o.id} />
                      </Stack>
                    }
                  />
                ))}
              </List>
            </Section>
          )}
        </Stack>
      )}
    </>
  );
}
