import { Badge, Button, UnstyledButton } from '@mantine/core';
import { IconArrowRight, IconCarGarage, IconCash, IconChecks, IconKey, IconPlus, IconSend, IconTag, type Icon } from '@tabler/icons-react';
import type { TFunction } from 'i18next';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { formatDate } from '../../domain/dates';
import { jobSummary } from '../../domain/jobSummary';
import { formatAed } from '../../domain/money';
import type { NextStep } from '../../domain/nextStep';
import { formatPhone } from '../../domain/phone';
import type { Lang, Vehicle } from '../../domain/types';
import { arrivedFromCard, visitAt, type CardJob, type CardNow, type CustomerCard } from '../../services/customerCard';
import { handOver, undoLeave, type LeaveUndo } from '../../services/flow';
import { bundleAmountDue, type OrderBundle } from '../../services/orders';
import { ContactTiles, List, ListRow, MediaImage, Money, PlateText, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useLang } from '../../ui/hooks';
import { stepWhenOpen } from '../../ui/jobStep';
import { SheetFor } from '../../ui/lazy';
import { celebrate } from '../../ui/motion';
import { SendDialog, type SendRequest } from '../../ui/SendDialog';
import { StockCar, stockCarSrc } from '../../ui/StockCar';
import { jobAmount, jobTotal } from '../board/jobFacts';
import { CarThumb } from '../job/CarCover';
import { pickUpOf, quoteReminderOf } from '../job/jobDocs';
import { statusTime, statusWords, StatusTag } from '../job/phase';
import { EntrySheet, type EntryPreset } from '../money/MoneyEntry';
import { PaymentModal } from '../money/PaymentSheets';
import { monthsWord } from './CustomerLine';

/*
 * The top of a customer's card (v1.149, the owner, 31/12: «Номер 16 вариант 1» — «Сначала то, что сейчас»): their car in the garage — its
 * photo, sum, status and one black button, the job's own next step (domain/nextStep.ts); how to reach them and a new job; what they owe
 * with «Принять». Several cars — the one whose move is the manager's large, the others a row each. None here — the last visit.
 */

const ICON: Record<NextStep, Icon> = { arrived: IconCarGarage, add: IconPlus, price: IconTag, toClient: IconSend, remind: IconSend, finish: IconChecks, pay: IconCash, collect: IconSend, handOver: IconKey, open: IconArrowRight };
/** How many of the others are drawn before «Ещё N» (v1.140: a company's three). */
const OTHERS = 3;

export const carName = (v: Pick<Vehicle, 'make' | 'model'>, number?: number): string => [v.make, v.model].filter(Boolean).join(' ') || (number ? `№${number}` : '');

function stepWords(t: TFunction, lang: Lang, x: CardNow): string {
  const sum = formatAed(jobAmount(x.b), lang, false);
  switch (x.step) {
    case 'arrived':
      return t('job.arrived');
    case 'price':
      return t('job.priceMissing', { n: x.unpriced });
    case 'toClient':
      return `${t('job.toClient')} · ${sum}`;
    case 'finish':
      return `${t('job.done')} · ${sum}`;
    case 'pay':
      return `${t('job.pay')} · ${formatAed(Math.max(0, bundleAmountDue(x.b)), lang, false)}`;
    case 'handOver':
      return t('job.handOver');
    default:
      return t(`customer.step.${x.step}`);
  }
}

/** The photo across the card: the visit's, else the model's; neither — no band. */
function Band({ x }: { x: CardJob }) {
  const { make, model } = x.b.vehicle;
  if (!x.cover && !stockCarSrc(make, model)) return null;
  return <span className="cust-band">{x.cover ? <MediaImage id={x.cover} card h="100%" w="100%" radius="0" /> : <StockCar make={make} model={model} />}</span>;
}

/** The car in the garage, large, with the next step of its job. */
function NowCard({ x, busy, onStep }: { x: CardNow; busy: boolean; onStep: (x: CardNow) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const { order, vehicle } = x.b;
  const to = `/orders/${order.id}`;
  const time = statusTime(x.status, lang, t, order.bookedFor);
  const sum = jobAmount(x.b);
  const I = x.step && ICON[x.step];
  return (
    <div className="surface cust-now" data-customer-now={order.id}>
      <UnstyledButton className="cust-now-open" data-route={to} onClick={() => navigate(to)}>
        <Band x={x} />
        <span className="cust-now-line cust-now-head">
          <span className="cust-now-name">{carName(vehicle, order.number)}</span>
          {sum > 0 && <Money fils={sum} fw={600} bare />}
        </span>
        <span className="cust-now-line">
          {vehicle.plate?.number ? <PlateText plate={vehicle.plate} size="sm" /> : <span />}
          <StatusTag status={x.status}>{time ? <span data-late={x.status.late || undefined}> · {time}</span> : null}</StatusTag>
        </span>
      </UnstyledButton>
      {x.step && I && (
        <Button fullWidth size="lg" loading={busy} leftSection={<I size={20} stroke={2} />} onClick={() => onStep(x)} data-next-step={x.step}>
          {stepWords(t, lang, x)}
        </Button>
      )}
    </div>
  );
}

/** The visit is over: nothing to say of its status. */
const isGone = (x: CardJob): boolean => x.status.kind === 'closed' || x.status.kind === 'owes';

/** Nobody of theirs is here: the last visit in its place. */
function LastCard({ x }: { x: CardJob }) {
  const navigate = useNavigate();
  const { order, vehicle } = x.b;
  const to = `/orders/${order.id}`;
  return (
    <div className="surface cust-now" data-customer-last={order.id}>
      <UnstyledButton className="cust-now-open" data-route={to} onClick={() => navigate(to)}>
        <Band x={x} />
        <span className="cust-now-line cust-now-head">
          <span className="cust-now-name">{carName(vehicle, order.number)}</span>
          <VisitSum x={x} />
        </span>
        <span className="cust-now-line">
          <What b={x.b} number={`№${order.number}`} />
          <span className="cust-now-day tnum">{formatDate(visitAt(order))}</span>
        </span>
        {/* (one taken off the board before it closed says where it stands, as its row does) */}
        {!isGone(x) && (
          <span className="cust-now-line">
            <StatusTag status={x.status} />
          </span>
        )}
      </UnstyledButton>
    </div>
  );
}

function VisitSum({ x }: { x: CardJob }) {
  const { t } = useTranslation();
  const sum = jobTotal(x.b) || jobAmount(x.b);
  if (x.b.order.stage === 'cancelled' || !sum) return null;
  return (
    <span className="cust-visit-sum">
      <Money fils={sum} fw={500} bare />
      {x.dueFils > 0 && (
        <span className="cust-visit-debt" data-visit-debt>
          {t('customer.visitDebt')} <Money fils={x.dueFils} fw={400} bare />
        </span>
      )}
    </span>
  );
}

/** What was done, in a line: the first work and how many more; nothing on it — what they complained of. */
const visitWhat = (b: OrderBundle): string => jobSummary(b.items, b.order.complaint, b.order.docLanguage, 1);

/** The same drawn: a long work is cut before its «+2», not over it. */
function What({ b, number }: { b: OrderBundle; number: string }) {
  const what = visitWhat(b) || number;
  const more = / \+\d+$/.exec(what)?.[0] ?? '';
  return (
    <span className="cust-what">
      <span>{what.slice(0, what.length - more.length)}</span>
      {more && <span>{more.trim()}</span>}
    </span>
  );
}

/** One visit as a row: what was done, when and which car, what it came to and what is left of it. */
export function VisitRow({ x, plates, number }: { x: CardJob; /** The cars are told apart by their plates (a company's, two of one model). */ plates: boolean; /** Its job's number said (a PC has the room). */ number: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { order, vehicle: v } = x.b;
  const to = `/orders/${order.id}`;
  const driver = order.driver ? order.driver.name || formatPhone(order.driver.phone) : '';
  return (
    <ListRow
      data-route={to}
      onClick={() => navigate(to)}
      titleClamp={1}
      left={<CarThumb vehicleId={order.vehicleId} visit={order} w={56} h={42} />}
      title={<What b={x.b} number={`№${order.number}`} />}
      subtitle={
        <span className="cust-visit-sub" data-visit={order.id}>
          {[number ? `№${order.number}` : '', formatDate(visitAt(order)), plates && v.plate?.number ? '' : v.model || v.make, driver].filter(Boolean).join(' · ')}
          {plates && v.plate?.number && <PlateText plate={v.plate} size="xs" />}
          {!isGone(x) && <span className="cust-visit-state">{statusWords(t, x.status)}</span>}
          {order.warrantyOfOrderId && (
            <Badge color="grape" size="sm">
              {t('flags.warranty')}
            </Badge>
          )}
        </span>
      }
      right={<VisitSum x={x} />}
    />
  );
}

/** The top of the card: now (or the last visit), how to reach them, the debt. */
export function CustomerTop({ card }: { card: CustomerCard }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const { c, cars, now, last, line } = card;
  const { run, busy } = useAction({ exclusive: true });
  const [send, setSend] = useState<SendRequest | null>(null);
  const [payFor, setPayFor] = useState<string | null>(null);
  const [debt, setDebt] = useState<EntryPreset | null>(null);
  const [all, setAll] = useState(false);
  const paying = payFor ? now.find((x) => x.b.order.id === payFor)?.b : undefined;
  const back = (u: LeaveUndo) => () => void run(() => undoLeave(u));

  const step = (x: CardNow) => {
    const id = x.b.order.id;
    const car = carName(x.b.vehicle, x.b.order.number);
    switch (x.step) {
      case 'remind': {
        const r = quoteReminderOf(x.b);
        return r ? setSend(r) : navigate(`/orders/${id}`);
      }
      case 'collect':
        return setSend(pickUpOf(x.b));
      case 'pay':
        return setPayFor(id);
      case 'arrived':
        return void run(async () => {
          const u = await arrivedFromCard(id);
          haptic('success');
          undoToast(`${car} · ${t('job.arrived')}`, t('common.undo'), back(u));
        });
      case 'handOver':
        return void run(async () => {
          const u = await handOver(id);
          haptic('success');
          celebrate(t('job.handedOver'));
          undoToast(t('job.handedOverN', { car }), t('common.undo'), back(u));
        });
      case 'add':
      case 'price':
      case 'toClient':
      case 'finish':
        stepWhenOpen(id, x.step);
    }
    navigate(`/orders/${id}`);
  };

  // A new job with him: his only car is in it already, of several — picked on the job's own form.
  const live = cars.filter((v) => !v.archivedAt);
  const newJob = live.length === 1 ? `/orders/new?vehicleId=${live[0].id}` : `/orders/new?customerId=${c.id}`;
  const [first, ...rest] = now;
  const others = all || rest.length <= OTHERS + 1 ? rest : rest.slice(0, OTHERS);
  // One month owed — its sum is in the sheet already and the month picked, as one taken in «Нам должны»: a job taken off it, and the sum
  // goes with it (v1.154.1: the sum alone stayed the whole debt's when one job was picked). Several — how much is asked.
  const oneMonth = line.months.length === 1;
  const owes = line.owesFils > 0 && (
    <div className="surface cust-owes" data-customer-owes>
      <span className="cust-owes-words">
        <span>
          {t('customer.owes')} <Money fils={line.owesFils} fw={600} bare />
        </span>
        <span className="cust-owes-when">
          {[monthsWord(line.months, lang, t), line.lateDays > 0 ? t('debt.lateDays', { n: line.lateDays }) : ''].filter(Boolean).join(' · ')}
        </span>
      </span>
      <Button variant="default" className="cust-take" onClick={() => setDebt({ debt: { customerId: c.id, ...(oneMonth ? { months: line.months } : {}) }, amountFils: oneMonth ? line.owesFils : undefined })} data-take-debt>
        {t('customer.take')}
      </Button>
    </div>
  );
  return (
    <div className="cust-top">
      {first ? <NowCard x={first} busy={busy} onStep={step} /> : null}
      {others.length > 0 && (
        <List className="cust-now-more">
          {others.map((x) => {
            const time = statusTime(x.status, lang, t, x.b.order.bookedFor);
            const sum = jobAmount(x.b);
            return (
              <ListRow
                key={x.b.order.id}
                data-route={`/orders/${x.b.order.id}`}
                onClick={() => navigate(`/orders/${x.b.order.id}`)}
                titleClamp={1}
                left={<CarThumb vehicleId={x.b.order.vehicleId} visit={x.b.order} w={56} h={42} />}
                // (the sum on the name's line: under it the number and the status have the whole width)
                title={
                  <span className="cust-row-head">
                    <span>{carName(x.b.vehicle, x.b.order.number)}</span>
                    {sum > 0 && <Money fils={sum} fw={500} bare />}
                  </span>
                }
                subtitle={
                  <span className="cust-visit-sub" data-now-row={x.b.order.id}>
                    {x.b.vehicle.plate?.number && <PlateText plate={x.b.vehicle.plate} size="xs" />}
                    <StatusTag status={x.status}>{time ? <span data-late={x.status.late || undefined}> · {time}</span> : null}</StatusTag>
                  </span>
                }
              />
            );
          })}
          {others.length < rest.length && (
            <button type="button" className="cust-more tap" onClick={() => setAll(true)} data-more-now>
              {t('customer.moreNow', { n: rest.length - others.length })}
            </button>
          )}
        </List>
      )}
      {/* Nobody here: what he owes and his last visit come first. */}
      {!first && owes}
      {!first && last && <LastCard x={last} />}
      <ContactTiles phone={c.phone} whatsapp={c.whatsapp} telegram={c.telegram}>
        <button type="button" className="contact-tile" data-route={newJob} onClick={() => navigate(newJob)} data-new-job>
          <IconPlus size={24} stroke={1.8} aria-hidden />
          <span>{t('customer.newJob')}</span>
        </button>
      </ContactTiles>
      {first && owes}
      <SendDialog customer={c} request={send} onClose={() => setSend(null)} />
      <SheetFor value={paying}>{(b, o) => <PaymentModal b={b} opened={o} onClose={() => setPayFor(null)} onGone={() => setPayFor(null)} kind="payment" />}</SheetFor>
      <SheetFor value={debt} keyboard>
        {(p, o) => <EntrySheet opened={o} onClose={() => setDebt(null)} preset={p} />}
      </SheetFor>
    </div>
  );
}

/** The visits of the card: told apart by plates where their models do not tell. */
export function platesTell(card: Pick<CustomerCard, 'c' | 'cars'>): boolean {
  const names = card.cars.map((v) => carName(v).toLowerCase());
  return card.c.type === 'company' || new Set(names).size < names.length;
}
