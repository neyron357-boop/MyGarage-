import { usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { DeskSplit } from '../../ui/desk';
import { ActionIcon, Alert, Box, Button, Group, Text } from '@mantine/core';
import { IconCar, IconNote, IconPencil, IconPlus, IconSpeakerphone, IconUsersGroup } from '@tabler/icons-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { formatPhone } from '../../domain/phone';
import { customerFace } from '../../domain/customerName';
import { marketerNow } from '../../domain/marketers';
import { formatPlate } from '../../domain/plates';
import type { Customer } from '../../domain/types';
import { loadCustomerCard, type CustomerCard } from '../../services/customerCard';
import { EmptyState, Field, Kpi, List, ListRow, Money, NotFound, PageHeader, PageSkeleton, PersonAvatar, PlateText, Section } from '../../ui/components';
import { LinkedMoney } from '../money/LinkedMoney';
import { CustomerDrivers } from '../job/Driver';
import { CustomerHistory, CustomerStatement } from './HistoryInvoices';
import { CustomerTop, platesTell, VisitRow } from './CustomerNow';
import { CustomerModal, VehicleModal } from './forms';
import { MarketerSheet, useMarketers } from '../marketers/Marketer';
import { ChatPicker } from '../whatsapp/ChatPicker';
import { setCustomerGroup } from '../../services/waAuto';
import { waReady } from '../../services/whatsapp';
import { useWaSel } from '../../ui/waSel';
import { CustomerServiceBlock } from '../service/ServiceBlocks';
import { DocsBlock } from '../docs/ClientDocs';
import { useAction } from '../../ui/hooks';
import { useMoreRows } from '../../ui/moreRows';
import { SimpleGrid } from '../../ui/SimpleGrid';

/*
 * A customer's card (v1.149, the owner, 31/12: «Номер 16 вариант 1» — «Сначала то, что сейчас»). A phone: the car in the garage with its next
 * step, how to reach them, what they owe, the visits before (CustomerNow.tsx); everything about the customer — the language, the
 * channel, the source, TRN, the WhatsApp group, the cars, the documents, the invoices from before, the money — is a page of its own
 * under the pencil (`CustomerAboutPage`). A PC has the room: the same top, and all of it on one screen as before.
 */

/** A company's jobs drawn before «Все»: its cars are right under them (v1.140). */
const FIRST_JOBS = 8;

/** (v1.140, №37: without a name — the car's number; its phone stands on the card) */
function useCustomerTitle() {
  const { t } = useTranslation();
  return ({ c, cars }: Pick<CustomerCard, 'c' | 'cars'>): string => {
    const face = customerFace(c, cars);
    return face && 'name' in face ? face.name : face && 'plate' in face ? formatPlate(face.plate) : t('customer.noName');
  };
}
const useCard = (id: string | undefined) => useScreenLiveQuery(() => loadCustomerCard(id!), [id]);

/** A round pencil, as on the staff page (v1.39: the «✎ Изменить» capsule cut the title). */
function Pencil({ label, onClick, ...data }: { label: string; onClick: () => void; [data: `data-${string}`]: unknown }) {
  return (
    <ActionIcon size={44} radius="xl" variant="default" className="glass" aria-label={label} onClick={onClick} {...data}>
      <IconPencil size={20} />
    </ActionIcon>
  );
}

/** The customer's cars: each — its own card, and a new one. */
function CarsPart({ card }: { card: CustomerCard }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [addCar, setAddCar] = useState(false);
  const { c, cars } = card;
  const carRows = useMoreRows(cars.length, c.id, 12);
  return (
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
      <VehicleModal opened={addCar} onClose={() => setAddCar(false)} customerId={c.id} />
    </Section>
  );
}

/** The visits before: what was done, when, which car, the sum and what is left of it. */
function VisitsPart({ card, phone }: { card: CustomerCard; phone: boolean }) {
  const { t } = useTranslation();
  const { c, now, last } = card;
  const company = c.type === 'company';
  // (nobody here — the last visit is the card on top)
  const visits = now.length ? card.visits : card.visits.filter((x) => x.b.order.id !== last?.b.order.id);
  const visitRows = useMoreRows(visits.length, c.id, 20);
  const [all, setAll] = useState('');
  const first = company && all !== c.id;
  const shown = first ? FIRST_JOBS : visitRows.limit;
  const plates = platesTell(card);
  if (!visits.length) return now.length || card.visits.length ? null : <EmptyState>{t('customer.noOrders')}</EmptyState>;
  return (
    <Section title={t('customer.past')}>
      <List className="cust-visits">
        {visits.slice(0, shown).map((x) => (
          <VisitRow key={x.b.order.id} x={x} plates={plates} number={!phone} />
        ))}
      </List>
      {first && shown < visits.length ? (
        <Button fullWidth variant="default" mt="sm" onClick={() => setAll(c.id)} data-all-jobs>
          {t('board.all')} · {visits.length}
        </Button>
      ) : (
        !first && visitRows.more()
      )}
    </Section>
  );
}

/** Who the customer is: the phone, their WhatsApp group, the language, the channel, the source, TRN, the address. */
function FactsPart({ c, onEdit }: { c: Customer; onEdit: () => void }) {
  const { t } = useTranslation();
  // Its WhatsApp group (v0.79): picked among the garage's WhatsApp groups.
  const waLinked = useWaSel(waReady);
  const [groupPick, setGroupPick] = useState(false);
  const [bringing, setBringing] = useState(false);
  const byId = marketerNow(c);
  const by = useMarketers()?.find((m) => m.id === byId);
  const { run } = useAction();
  return (
    <Box className="surface" p="md">
      <Group gap="sm" wrap="nowrap" style={{ minWidth: 0 }}>
        <PersonAvatar name={c.type === 'company' && c.companyName ? c.companyName : c.name} company={c.type === 'company'} size={52} />
        <Box style={{ minWidth: 0 }}>
          {c.phone ? (
            <Text fz={17} fw={600} className="tnum selectable">
              {formatPhone(c.phone)}
            </Text>
          ) : (
            <Button variant="subtle" size="compact-md" px={0} onClick={onEdit}>
              {t('customer.noPhone')}
            </Button>
          )}
          {c.type === 'company' && c.companyName && c.name && (
            <Text fz={15} c="dimmed" lineClamp={1}>
              {t('customer.contact')}: {c.name}
            </Text>
          )}
        </Box>
      </Group>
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
      {/* v1.172: who brought them — every job of theirs counts to that one (domain/marketers.ts) */}
      <button type="button" className="wa-group-row tap" onClick={() => setBringing(true)} data-customer-marketer>
        <span className="row-icon" style={{ background: 'var(--mantine-color-blue-6)' }} aria-hidden>
          <IconSpeakerphone size={17} stroke={2} />
        </span>
        <span className="wa-group-label">{t('marketer.who')}</span>
        <span className="wa-group-name" data-set={by ? true : undefined}>
          {by?.name ?? t('marketer.garage')}
        </span>
      </button>
      <MarketerSheet opened={bringing} onClose={() => setBringing(false)} customer={c} />
      {/* Labelled as the fields beside it (К6: the address alone, no label). */}
      {c.address && (
        <Box mt="md">
          <Field label={t('customer.address')}>{c.address}</Field>
        </Box>
      )}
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
    </Box>
  );
}

/** How many times they came and what they were invoiced. (What they owe is said once — the card's row with «Принять».) */
function KpiPart({ card }: { card: CustomerCard }) {
  const { t } = useTranslation();
  return (
    <SimpleGrid cols={2} spacing="sm" mt="md" className="kpi-three">
      <Kpi label={t('customer.visitsTitle')} value={card.now.length + card.visits.length} />
      <Kpi label={t('customer.invoiced')} value={<Money fils={card.invoicedFils} display bare />} />
    </SimpleGrid>
  );
}

const NotesPart = ({ c }: { c: Customer }): ReactNode =>
  c.notes ? (
    <Alert mt="md" color="yellow" icon={<IconNote size={18} />} data-customer-notes>
      {c.notes}
    </Alert>
  ) : null;

const MoneyPart = ({ c }: { c: Customer }) => (
  <Box mt="lg">
    <LinkedMoney link={{ customerId: c.id }} by="customerId" />
  </Box>
);

export function CustomerPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const phone = usePhone();
  const [edit, setEdit] = useState(false);
  const titleOf = useCustomerTitle();
  const card = useCard(id);
  if (card === undefined) return <PageSkeleton variant="detail" />;
  if (card === null) return <NotFound />;
  const { c } = card;
  const company = c.type === 'company';
  // Never been here: his cars are all there is to show.
  const fresh = !card.now.length && !card.visits.length;
  return (
    <>
      <PageHeader
        back
        eyebrow={t(company ? 'customer.company' : 'customer.individual')}
        title={titleOf(card)}
        right={
          phone ? (
            <Pencil label={t('customer.about')} onClick={() => navigate(`/customers/${c.id}/about`)} data-customer-about />
          ) : (
            <Pencil label={t('common.edit')} onClick={() => setEdit(true)} data-edit />
          )
        }
      />
      {phone ? (
        <>
          <CustomerTop card={card} />
          <NotesPart c={c} />
          {company && <CustomerStatement customer={c} />}
          <VisitsPart card={card} phone />
          {(company || (fresh && card.cars.length > 0)) && <CarsPart card={card} />}
          {/* v1.16: its cars due for a regular service — one tap to them and their message */}
          <CustomerServiceBlock customerId={c.id} />
          {/* v1.101 (note №99): the documents he has — a passing, an insurance, an Emirates ID; «Добавить» with none — under the pencil */}
          <DocsBlock customerId={c.id} ifAny />
          {/* Who brought its cars (v0.43): a company's drivers, each with the jobs he brought. */}
          <CustomerDrivers customerId={c.id} />
        </>
      ) : (
        // On a wide PC (v0.41) the card beside what it has.
        <DeskSplit
          desk
          side={
            <>
              <CustomerTop card={card} />
              <Box mt="md">
                <FactsPart c={c} onEdit={() => setEdit(true)} />
              </Box>
              <NotesPart c={c} />
              <KpiPart card={card} />
            </>
          }
          main={
            <>
              {company && <CustomerStatement customer={c} />}
              <VisitsPart card={card} phone={false} />
              <CarsPart card={card} />
              <CustomerServiceBlock customerId={c.id} />
              <DocsBlock customerId={c.id} />
              <CustomerDrivers customerId={c.id} />
              {/* Its invoices from before the app (v0.45): read off their PDFs, for its reports. */}
              <CustomerHistory customer={c} />
              <MoneyPart c={c} />
            </>
          }
        />
      )}
      <CustomerModal opened={edit} onClose={() => setEdit(false)} customer={c} />
    </>
  );
}

/** A phone: everything about the customer that is not the work of now — opened by the card's pencil. */
export function CustomerAboutPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const phone = usePhone();
  const [edit, setEdit] = useState(false);
  const titleOf = useCustomerTitle();
  const card = useCard(id);
  // (a PC has it all on the card itself)
  if (!phone) return <Navigate to={`/customers/${id}`} replace />;
  if (card === undefined) return <PageSkeleton variant="detail" />;
  if (card === null) return <NotFound />;
  const { c } = card;
  return (
    <>
      <PageHeader back={`/customers/${c.id}`} eyebrow={t('customer.about')} title={titleOf(card)} right={<Pencil label={t('common.edit')} onClick={() => setEdit(true)} data-edit />} />
      <div data-about>
        <FactsPart c={c} onEdit={() => setEdit(true)} />
        <KpiPart card={card} />
        {c.type !== 'company' && <CarsPart card={card} />}
        <DocsBlock customerId={c.id} />
        <CustomerHistory customer={c} />
        <MoneyPart c={c} />
      </div>
      <CustomerModal opened={edit} onClose={() => setEdit(false)} customer={c} />
    </>
  );
}
