import { ActionIcon, UnstyledButton } from '@mantine/core';
import {
  IconBrandWhatsapp,
  IconCalendar,
  IconCalendarTime,
  IconClock,
  IconFolder,
  IconChevronDown,
  IconChevronRight,
  IconMessage2,
  IconSpeakerphone,
  IconPhone,
  IconSteeringWheel,
  IconStethoscope,
  IconUser,
  IconUserPlus,
  type Icon,
} from '@tabler/icons-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { warrantyState } from '../../domain/batteryWarranty';
import { bodyShapeOf } from '../../domain/carBody';
import { paintOf } from '../../domain/carColor';
import { dubaiDate, dueShort, formatDate, nowIso, shiftDay } from '../../domain/dates';
import { visitsBefore } from '../../domain/jobCopy';
import { expiryState } from '../../domain/mulkiya';
import type { Employee, Lang } from '../../domain/types';
import { marketerAt } from '../../domain/marketers';
import { LazySheet } from '../../ui/lazy';
import { MarketerSheet, useMarketers } from '../marketers/Marketer';
import { formatPhone } from '../../domain/phone';
import { db } from '../../db/db';
import { jobBeganAt } from '../../services/marketers';
import { carPaint } from '../../services/carPhoto';
import { whatsappUrl } from '../../services/messages';
import type { OrderBundle } from '../../services/orders';
import { carWarranties } from '../../services/warranties';
import { PersonAvatar } from '../../ui/components';
import { useScreenLiveQuery } from '../../ui/hooks';
import { useLongPress } from '../../ui/longPress';
import { CustomerLineOf } from '../customers/CustomerLine';
import { CarWarrantyRow } from '../warranty/WarrantyMarks';
import { MulkiyaTile, PaperFace, VinTile } from './CarCover';
import { CarStage } from './CarStage';
import { useDueLabel } from './Due';
import { JobCardChip } from './JobCard';
import { customerName } from './JobHead';
import { ObdLine } from './ObdScan';
import { OdometerChip } from './Odometer';
import { PrevVisit } from './PrevVisit';
import { useVinState } from './VinRead';

/*
 * The job's «Машина» tab (v1.108, the owner's note №119: «перенести этот блок на отдельную вкладку справа… пересобрать дизайн идеально
 * и качественно, там будут все детали авто и клиента; во вкладке заказа оставить только позиции»): three white groups of rows, as the
 * iPhone's Settings — the car and its papers, whose it is, this visit. Every row is one thing and one tap. (Its photo is right above,
 * in the job's head — not a second time here.) A phone's: a PC keeps the car beside the lines.
 * v1.148 (his №15, option 10 «Машина вместо списка»): the first group is the car itself (CarStage.tsx) — its VIN, mileage, body and
 * Mulkiya are marks on it; under it its history (how many visits), what the scanner and the battery's warranty say, and «Ещё».
 */

/**
 * Something of the car asks for a look — a dot on its tab: it stood on the job's first page before it moved here. The battery under
 * warranty from an earlier visit (or with its seller), the Mulkiya that runs out within a month or did in the last one, a VIN or a
 * mileage read off a photo but not sure.
 */
export function useCarLook(b: OrderBundle | null | undefined, on: boolean): boolean {
  const vehicleId = on ? (b?.vehicle.id ?? '') : '';
  const orderId = b?.order.id ?? '';
  const vin = useVinState(vehicleId);
  const today = dubaiDate();
  const battery = useScreenLiveQuery(
    async () => (vehicleId ? (await carWarranties(vehicleId, orderId)).some((w) => ['active', 'soon', 'seller'].includes(warrantyState(w, today))) : false),
    [vehicleId, orderId, today],
    0,
    400,
  );
  if (!b || !on) return false;
  const reg = b.vehicle.regExpires;
  const runsOut = !!reg && (expiryState(reg, today) === 'soon' || (reg < today && reg >= shiftDay(today, -30)));
  return vin.check || !!b.order.mileageOffered || runsOut || !!battery;
}

/**
 * A mechanic's chip: a tap puts them on the job or takes them off; a hold (a right click on a PC) opens the task for the job's
 * mechanics — in English, with the lines' photos, to share or copy (v0.21: it was "…" → "Mechanic", which read like a picker of the
 * mechanics the chips already are).
 */
export function MechanicChip({ name, on, onToggle, onTask }: { name: string; on: boolean; onToggle: () => void; onTask: () => void }) {
  const press = useLongPress(onTask);
  return (
    <button type="button" className="chip mechanic-chip" data-active={on} aria-pressed={on} {...press.handlers} onClick={() => !press.consumeClick() && onToggle()}>
      {/* A person, not a paper (v0.57): the initials as the contacts show them — grey while off the job. */}
      <PersonAvatar name={name} size={24} muted={!on} />
      {name}
    </button>
  );
}

/** One row: a square of colour with its symbol, the name, what it says in grey, a chevron. */
function CarRow({ icon: I, color, label, value, due, onClick, route, data }: { icon: Icon; color: string; label: ReactNode; value?: ReactNode; due?: string; /** None — only said: no chevron, nothing to tap. */ onClick?: () => void; route?: string; data?: string }) {
  const face = <PaperFace color={color} icon={<I size={18} stroke={2} aria-hidden />} label={label} value={value} due={due} />;
  if (!onClick)
    return (
      <div className="chip paper-row car-row" data-still data-car-row={data}>
        {face}
      </div>
    );
  return (
    <button type="button" className="chip paper-row car-row" onClick={onClick} data-route={route} data-car-row={data}>
      {face}
    </button>
  );
}

/** A person of the job — the customer, the driver: who, their number, WhatsApp (while the garage's own is not linked) and a call. */
function PersonRow({ face, name, sub, phone, whatsapp, label, onOpen, data }: { face: ReactNode; name: ReactNode; sub?: ReactNode; phone?: string; whatsapp?: string; label: string; onOpen: () => void; data: string }) {
  const { t } = useTranslation();
  return (
    <div className="car-person" data-car-row={data}>
      <UnstyledButton className="car-person-open" onClick={onOpen} aria-label={label}>
        {face}
        <span className="car-person-who">
          <span className="car-person-name">{name}</span>
          {sub && <span className="car-person-sub tnum">{sub}</span>}
        </span>
      </UnstyledButton>
      {whatsapp && (
        <ActionIcon component="a" href={whatsappUrl(whatsapp, '')} target="_blank" rel="noopener" variant="light" color="gray" size={40} radius="xl" aria-label="WhatsApp" className="job-car-call">
          <IconBrandWhatsapp size={20} />
        </ActionIcon>
      )}
      {phone && (
        <ActionIcon component="a" href={`tel:${phone}`} variant="light" color="gray" size={40} radius="xl" aria-label={t('customer.call')} className="job-car-call">
          <IconPhone size={19} />
        </ActionIcon>
      )}
    </div>
  );
}

/** A plain line under the car: the words, what they say in grey, a chevron (no square of colour — the car above is the picture). */
function CarLine({ label, value, icon: I = IconChevronRight, open, onClick, route, data }: { label: ReactNode; value?: ReactNode; icon?: Icon; /** A line that unfolds others. */ open?: boolean; onClick: () => void; route?: string; data: string }) {
  return (
    <UnstyledButton className="car-line" onClick={onClick} aria-expanded={open} data-route={route} data-car-row={data}>
      <span className="car-line-word">{label}</span>
      {value != null && <span className="car-line-value tnum">{value}</span>}
      <I size={18} stroke={2.2} className="paper-chev" aria-hidden />
    </UnstyledButton>
  );
}

/**
 * The car and what is asked of it (v1.148): the marks on it, then its lines. «Ещё» — what is rarely wanted: the car's card (its make,
 * year, colour, plate — one place to change them, not two rows of one sheet) and the scanner's report. A report that is here is said
 * above, not hidden.
 */
function CarGroup({ b, open, made, scan, acts }: { b: OrderBundle; open: boolean; made?: string; scan?: string; acts: CarTabActs }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { order, vehicle: v } = b;
  const [more, setMore] = useState(false);
  const visits = useScreenLiveQuery(async () => visitsBefore(await db.orders.where('vehicleId').equals(v.id).toArray(), order), [v.id, order.id, order.arrivedAt]);
  const paint = paintOf(v.color);
  const colour = paint ? t(`carColor.${paint}`) : v.color;
  const card = <CarLine label={t('job.carTab.carPlate')} value={[v.year, colour].filter(Boolean).join(' · ') || undefined} onClick={acts.car} data="car" />;
  return (
    <section className="car-group">
      <div className="surface car-group-card car-first">
        <CarStage shape={bodyShapeOf(v)} paint={carPaint(v)} plate={v.plate}>
          {(at) => (
            <>
              <VinTile vehicleId={v.id} vin={v.vin} year={v.year} hideEmpty={!open} spot={at.vin} />
              <OdometerChip order={order} open={open} spot={at.odo} />
              <JobCardChip orderId={order.id} open={open} spot={at.body} />
              <MulkiyaTile vehicleId={v.id} hideEmpty={!open} spot={at.papers} />
            </>
          )}
        </CarStage>
        <div className="car-lines car-rows">
          <CarLine
            label={
              <>
                {t('job.carTab.history')}
                {/* Where it was built, as its VIN says (v1.11). */}
                {made && (
                  <span className="car-line-sub" data-vin-made={made}>
                    {t('made.line', { country: t(`country.${made}`) })}
                  </span>
                )}
              </>
            }
            // How many times it was here before this visit.
            value={visits ? t('job.carTab.visits', { count: visits }) : undefined}
            onClick={() => navigate(`/vehicles/${v.id}`)} route={`/vehicles/${v.id}`}
            data="history"
          />
          {scan && <CarRow icon={IconStethoscope} color="red" label={t('job.more.diag')} onClick={() => navigate(`/diagnostics/${scan}`)} route={`/diagnostics/${scan}`} data="diag" />}
          <ObdLine orderId={order.id} scans={order.obdScans ?? []} open={open} />
          <CarWarrantyRow vehicleId={v.id} orderId={order.id} onOpen={acts.warranty} />
          {/* (A closed job has nothing else there: its one line, not behind «Ещё».) */}
          {!acts.scanner ? (
            card
          ) : (
            <>
              <CarLine label={t('common.more')} icon={IconChevronDown} open={more} onClick={() => setMore((x) => !x)} data="more" />
              {more && (
                <div className="car-more fade-enter">
                  {card}
                  <CarLine label={t('job.carTab.scanner')} value={t('job.paperAdd')} onClick={acts.scanner} data="scanner" />
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function Group({ title, children }: { title?: ReactNode; children: ReactNode }) {
  return (
    <section className="car-group">
      {title && <div className="group-title">{title}</div>}
      <div className="surface car-group-card">
        <div className="job-papers car-rows">{children}</div>
      </div>
    </section>
  );
}

export interface CarTabActs {
  car: () => void;
  customer: () => void;
  driver: () => void;
  complaint: () => void;
  docs: () => void;
  warranty: (id: string) => void;
  scanner?: () => void;
  day?: () => void;
  due?: () => void;
  task: () => void;
  mechanic: (id: string) => void;
}

export function CarTab({
  b,
  open,
  booked,
  lang,
  made,
  waLinked,
  scan,
  mechanics,
  crew,
  acts,
}: {
  b: OrderBundle;
  open: boolean;
  booked: boolean;
  lang: Lang;
  /** Where the car was built, by its VIN (said only when the VIN is sure of it). */
  made?: string;
  waLinked: boolean;
  /** The scanner's newest diagnostic of this visit. */
  scan?: string;
  mechanics: Employee[];
  crew: string[];
  acts: CarTabActs;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const dueLabel = useDueLabel();
  const { order, customer: c } = b;
  const docLang = order.docLanguage;
  const who = customerName(c);
  const due = order.promisedReadyAt;
  const named = !!(c.name || (c.type === 'company' && c.companyName));
  const marketers = useMarketers();
  // (a copy counts with its original's visit, as in the money — not known yet: nothing is said)
  const copyBegan = useScreenLiveQuery(() => (order.copyOf ? jobBeganAt(order) : undefined), [order.id, order.copyOf?.id, order.createdAt]);
  const began = order.copyOf ? copyBegan : order.createdAt;
  const by = began && marketerAt(c.marketer, began);
  const [bringing, setBringing] = useState(false);
  return (
    <div className="car-tab" data-car-tab>
      <LazySheet opened={bringing}>{(o) => <MarketerSheet opened={o} onClose={() => setBringing(false)} customer={c} />}</LazySheet>
      <CarGroup b={b} open={open} made={made} scan={scan} acts={acts} />

      <Group title={t('job.carTab.customer')}>
        {who ? (
          <PersonRow
            face={<PersonAvatar name={named ? who : ''} size={40} />}
            name={named ? who : formatPhone(c.phone)}
            sub={[c.type === 'company' && c.companyName ? c.name : '', named && c.phone ? formatPhone(c.phone) : ''].filter(Boolean).join(' · ') || undefined}
            phone={c.phone || undefined}
            whatsapp={waLinked ? undefined : c.whatsapp || c.phone || undefined}
            label={t('job.carTab.customer')}
            onOpen={acts.customer}
            data="customer"
          />
        ) : open ? (
          <CarRow icon={IconUserPlus} color="blue" label={t('job.addClient')} onClick={acts.customer} data="customer" />
        ) : null}
        {who && (
          <div className="car-cline">
            <CustomerLineOf customerId={c.id} max={2} />
          </div>
        )}
        {/* v1.172: whose customer this job counts to — while the garage has marketers */}
        {!!marketers?.length && <CarRow icon={IconSpeakerphone} color="blue" label={t('marketer.who')} value={began && (marketers.find((m) => m.id === by)?.name ?? t('marketer.garage'))} onClick={() => setBringing(true)} data="marketer" />}
        {order.driver ? (
          <PersonRow
            face={
              <span className="paper-square" style={{ '--c': 'var(--mantine-color-violet-6)' } as React.CSSProperties}>
                <IconSteeringWheel size={18} stroke={2} aria-hidden />
              </span>
            }
            name={order.driver.name || formatPhone(order.driver.phone) || t('driver.noName')}
            sub={[t('driver.title'), order.driver.name && order.driver.phone ? formatPhone(order.driver.phone) : ''].filter(Boolean).join(' · ')}
            phone={order.driver.phone || undefined}
            whatsapp={order.driver.phone || undefined}
            label={t('driver.title')}
            onOpen={acts.driver}
            data="driver"
          />
        ) : (
          open && <CarRow icon={IconSteeringWheel} color="violet" label={t('driver.title')} value={t('job.paperAdd')} onClick={acts.driver} data="driver" />
        )}
        <CarRow icon={IconFolder} color="yellow" label={t('job.more.docs')} onClick={acts.docs} data="docs" />
        {who && <CarRow icon={IconUser} color="gray" label={t('job.carTab.page')} onClick={() => navigate(`/customers/${c.id}`)} route={`/customers/${c.id}`} data="page" />}
      </Group>

      <Group title={t('job.carTab.visit')}>
        {(open || !!order.complaint) && (
          <UnstyledButton className="job-line job-complaint" onClick={open ? acts.complaint : undefined} aria-label={t('job.complaint')} data-car-row="complaint">
            <IconMessage2 size={18} stroke={1.8} aria-hidden />
            <span className={order.complaint ? undefined : 'car-dim'}>{order.complaint || t('job.complaint')}</span>
          </UnstyledButton>
        )}
        {booked && order.bookedFor ? (
          <CarRow icon={IconCalendarTime} color="orange" label={t('job.state.booked')} value={dueShort(order.bookedFor, lang)} data="booked" />
        ) : (
          <CarRow icon={IconCalendar} color="indigo" label={t('job.carTab.came')} value={<span data-job-day={(order.arrivedAt ?? order.createdAt).slice(0, 10)}>{formatDate(order.arrivedAt ?? order.createdAt)}</span>} onClick={acts.day} data="day" />
        )}
        {acts.due && <CarRow icon={IconClock} color="yellow" label={t('job.due')} value={due ? dueLabel(due, lang) : t('job.carTab.set')} due={due && due < nowIso() ? 'past' : undefined} onClick={acts.due} data="due" />}
        <PrevVisit order={order} settings={b.settings} lang={docLang} />
        {open && mechanics.length > 0 && (
          <div className="car-crew" aria-label={t('order.mechanic')}>
            {mechanics.map((m) => (
              <MechanicChip key={m.id} name={m.name} on={crew.includes(m.id)} onToggle={() => acts.mechanic(m.id)} onTask={acts.task} />
            ))}
          </div>
        )}
      </Group>
    </div>
  );
}
