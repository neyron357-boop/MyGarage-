import { ActionIcon, Modal, Stack, Text } from '@mantine/core';
import { IconSearch, IconX } from '@tabler/icons-react';
import type { TFunction } from 'i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties, type HTMLAttributes, type KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { carsBefore, carsHere, findCars, linksOfCar, plateShort, shownName, type CarHit, type FindCar, type FindJob, type FoundBy, type PersonHit, type Seen } from '../../domain/carFind';
import { dayShort } from '../../domain/dates';
import type { Debtor } from '../../domain/debts';
import { keepNumbers } from '../../domain/nbsp';
import { formatPhone } from '../../domain/phone';
import type { Term } from '../../domain/search';
import type { Customer, Vehicle } from '../../domain/types';
import { CAR_FIND_TABLES, loadCarIndex, loadPicked, type PickedLink } from '../../services/carFind';
import type { Links } from '../../services/ledger';
import type { OrderBundle } from '../../services/orders';
import { useCalmQuery } from '../../ui/calmQuery';
import { EmptyState, List, ListRow, PersonAvatar, PlateLine, SearchField } from '../../ui/components';
import { usePhone } from '../../ui/hooks';
import { holdKeyboard } from '../../ui/keyboard';
import { dropKeyboard } from '../../ui/keyboardHarmony';
import { SheetFor } from '../../ui/lazy';
import { useMoreRows } from '../../ui/moreRows';
import { jobOpenedAt } from '../../ui/recentJobs';
import { changedAt } from '../board/boardFresh';
import { CustomerLineOf } from '../customers/CustomerLine';
import { CarThumb } from '../job/CarCover';
import { metaOf, OrderStatus, statusWords } from '../job/phase';
import { Marked } from '../search/Marked';

/*
 * What an entry is for — a car, a customer (v1.110, the owner's note №126 on «Новая запись»: «переделай этот модуль поиска нормально и
 * расширенно с фото автомобилями, чтобы сразу узнал»). It was a line of text over six plates in no order, under the keyboard.
 *
 * Now the cars in the garage stand right in the sheet as photos — one tap; the field opens a finder of its own: the photo, the car, whose it
 * is, its job; what is picked is a card with the same photo and the car's jobs. What is found and in what order — domain/carFind.ts.
 */

/** As the board has its cars: the last changed first, one opened on this device a moment ago too. */
const seen: Seen = (j) => {
  const opened = jobOpenedAt(j.id) ?? '';
  const changed = changedAt({ order: { id: j.id, createdAt: j.createdAt } } as OrderBundle);
  return opened > changed ? opened : changed;
};

const nameOf = (c: Customer | undefined, t: TFunction): string => (c ? shownName(c) || formatPhone(c.phone) || t('customer.noName') : '');
const carOf = (v: Vehicle, t: TFunction): string => [[v.make, v.model].filter(Boolean).join(' ') || t('newOrder.noMake'), v.year].filter(Boolean).join(' ');
const dayOf = (iso: string, t: TFunction): string => {
  const d = dayShort(iso);
  return d.word ? t(`common.${d.word}`).toLowerCase() : d.text;
};
/** A hook for the tests on a row (ListRow takes the row's own attributes so). */
const hook = (name: string, value: string) => ({ [name]: value }) as HTMLAttributes<HTMLDivElement>;

/** What is picked in the finder: a car (with the job found by its number), or a customer without one. */
export type FoundLink = { car: FindCar; job?: FindJob } | { customerId: string };

/** The field that opens the finder: looks as a search, takes no typing itself — the results would come under the keyboard. */
export function FindField({ label, onOpen }: { label: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      className="search-field find-field"
      data-link-find
      onClick={() => {
        // The finder's field takes the keyboard as it opens: this tap holds it (ui/keyboard.ts).
        holdKeyboard();
        onOpen();
      }}
    >
      <IconSearch size={18} stroke={2.2} aria-hidden />
      <span>{label}</span>
    </button>
  );
}

/** The cars in the garage now, to know one by its look: the photo, its number, its model — a tap picks it. */
function GarageStrip({ onPick }: { onPick: (c: FindCar) => void }) {
  const { t } = useTranslation();
  const ix = useCalmQuery(CAR_FIND_TABLES, loadCarIndex, []);
  const cars = useMemo(() => (ix ? carsHere(ix, seen).slice(0, 12) : undefined), [ix]);
  if (cars && !cars.length) return null;
  return (
    // (its room is kept while it is read: what is under it does not jump)
    <div className="chip-row fade-row car-strip" role="group" aria-label={t('carFind.here')} data-link-strip>
      {(cars ?? []).map((c) => (
        <button key={c.id} type="button" className="car-tile" data-link-car={c.id} onClick={() => onPick(c)}>
          <CarThumb vehicleId={c.id} visit={c.here} w={88} h={60} />
          <span className="car-tile-num">{plateShort(c.car) || t('vehicle.noPlate')}</span>
          <span className="car-tile-name">{c.car.model || c.car.make || t('newOrder.noMake')}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * What an entry is for: the cars here in a strip, any other car or customer in the finder; a car's only open job is picked with it, of two
 * open the manager taps which. One pick — one `onChange` (an entry already written is changed at once by it).
 */
export function LinkPicker({ value, onChange }: { value: Links; onChange: (v: Links) => void }) {
  const { t } = useTranslation();
  const [finding, setFinding] = useState(false);
  const set = (v: Links) => {
    if (v.orderId === value.orderId && v.vehicleId === value.vehicleId && v.customerId === value.customerId) return;
    onChange(v);
  };
  const pick = (f: FoundLink) => {
    setFinding(false);
    set('car' in f ? linksOfCar(f.car, f.job) : { customerId: f.customerId });
  };
  const picked = !!(value.vehicleId || value.customerId || value.orderId);
  return (
    <div className="link-picker">
      {picked ? (
        <PickedCard value={value} onChange={set} onFind={() => setFinding(true)} />
      ) : (
        <>
          <FindField label={t('ledger.linkSearch')} onOpen={() => setFinding(true)} />
          <GarageStrip onPick={(car) => pick({ car })} />
        </>
      )}
      <SheetFor value={finding}>{(_, o) => <CarFinder opened={o} onClose={() => setFinding(false)} onPick={pick} />}</SheetFor>
    </div>
  );
}

/** What is picked: the car by its photo (a tap — another one), × — none; the car's jobs under it. */
function PickedCard({ value, onChange, onFind }: { value: Links; onChange: (v: Links) => void; onFind: () => void }) {
  const { t } = useTranslation();
  const read = useLiveQuery(async () => ({ of: value.vehicleId ?? value.customerId, ...(await loadPicked(value)) }), [value.vehicleId, value.customerId, value.orderId]);
  // (another job of the same car tapped: the card stays while it is read again)
  const last = useRef<(PickedLink & { of?: string }) | undefined>(undefined);
  if (read) last.current = read;
  const p = read ?? (last.current?.of === (value.vehicleId ?? value.customerId) ? last.current : undefined);
  const v = p?.vehicle;
  const c = p?.customer;
  const who = nameOf(c, t);
  const job = p?.jobs.find((j) => j.order.id === value.orderId)?.order ?? p?.jobs[0]?.order;
  const choose = !value.orderId && (p?.jobs.filter((j) => j.open).length ?? 0) > 1;
  return (
    <div data-link-picked={value.vehicleId ?? value.customerId ?? ''}>
      <div className="surface-soft link-card">
        <button
          type="button"
          className="tap link-card-open"
          aria-label={[v && carOf(v, t), who, t('ledger.linkChange')].filter(Boolean).join(' · ')}
          onClick={() => {
            holdKeyboard();
            onFind();
          }}
        >
          {v ? <CarThumb vehicleId={v.id} visit={job} w={88} h={60} /> : c && <PersonAvatar name={c.companyName || c.name} company={c.type === 'company'} size={44} />}
          {p && (
            <span className="link-card-body">
              <span className="link-card-title">{v ? carOf(v, t) : who}</span>
              <span className="link-card-sub">
                {v ? <PlateLine plate={v.plate}>{who}</PlateLine> : [c?.phone && formatPhone(c.phone), p.cars ? t('carFind.cars', { count: p.cars }) : ''].filter(Boolean).join(' · ')}
              </span>
            </span>
          )}
        </button>
        <ActionIcon variant="subtle" color="gray" size={44} radius="xl" onClick={() => onChange({})} aria-label={t('ledger.unlink')} data-link-off>
          <IconX size={20} />
        </ActionIcon>
      </div>
      {choose && (
        <Text size="sm" fw={600} c="orange.7" mt={10} data-link-choose>
          {t('carFind.whichJob')}
        </Text>
      )}
      {!!p?.jobs.length && (
        <div className="chip-row fade-row link-jobs" role="group" aria-label={t('ledger.forJob')}>
          {p.jobs.map(({ order: o, status }) => {
            const on = value.orderId === o.id;
            return (
              <button
                key={o.id}
                type="button"
                className="chip"
                data-active={on}
                aria-pressed={on}
                data-link-job={o.id}
                // Tapped again — without a job; a job brings the customer it was made for.
                onClick={() => onChange(on ? { ...value, orderId: undefined } : { ...value, orderId: o.id, customerId: o.customerId || value.customerId })}
              >
                №{o.number}
                <span className="chip-note">{dayOf(o.arrivedAt ?? o.createdAt, t)}</span>
                {status && (
                  <span className="link-job-state" style={{ '--c': `var(--mantine-color-${metaOf(status).color}-6)` } as CSSProperties}>
                    {status.hold ? statusWords(t, status) : t(`status.kind.${status.kind}`)}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

type Row = { kind: 'car'; hit: CarHit } | { kind: 'person'; hit: PersonHit };
interface Group {
  key: string;
  title?: string;
  rows: Row[];
}
const NO_MARKS: Term[] = [];
const carRow = (car: FindCar): Row => ({ kind: 'car', hit: { car, marks: NO_MARKS } });
/** From so many cars of a customer found by name on, he stands above them — under them he was a screen or five away. */
const MANY_CARS = 5;

/**
 * The finder: the field on top, under it the cars with their photos — nothing typed: those here now, then the last ones; typed: what has every
 * word of it. On a PC ↑ ↓ and Enter. `debtors` — whose debt is paid: nothing typed — those who owe, each with what he owes.
 */
export function CarFinder({ opened, title, onClose, onPick, debtors }: { opened: boolean; title?: string; onClose: () => void; onPick: (f: FoundLink) => void; debtors?: Debtor[] }) {
  const { t } = useTranslation();
  const phone = usePhone();
  const [q, setQ] = useState('');
  const typed = useDeferredValue(q.trim());
  const ix = useCalmQuery(CAR_FIND_TABLES, loadCarIndex, []);
  const groups = useMemo((): Group[] => {
    if (!ix) return [];
    if (!typed) {
      const owe = (debtors ?? []).map((d): Row => ({ kind: 'person', hit: { person: ix.people.find((p) => p.id === d.customer.id) ?? { id: d.customer.id, who: d.customer, cars: d.cars.length }, marks: NO_MARKS } }));
      if (owe.length) return [{ key: 'owe', title: t('carFind.owe'), rows: owe }];
      return [
        { key: 'here', title: t('carFind.here'), rows: carsHere(ix, seen).map(carRow) },
        { key: 'before', title: t('carFind.before'), rows: carsBefore(ix).map(carRow) },
      ].filter((g) => g.rows.length);
    }
    const found = findCars(ix, typed, seen);
    const cars: Group = { key: 'cars', title: t('carFind.carsTitle'), rows: found.cars.map((hit): Row => ({ kind: 'car', hit })) };
    const people: Group = { key: 'people', title: t('carFind.people'), rows: found.people.map((hit): Row => ({ kind: 'person', hit })) };
    // A debt is a customer's: he first. For a car's money the cars are, he himself under them — above when they are many.
    const first = !!debtors || (cars.rows.length > MANY_CARS && people.rows.length <= 3);
    const both = (first ? [people, cars] : [cars, people]).filter((g) => g.rows.length);
    return both.length > 1 ? both : both.map((g) => ({ ...g, title: undefined }));
  }, [ix, typed, debtors, t]);
  const rows = useMemo(() => groups.flatMap((g) => g.rows), [groups]);
  const { limit, more } = useMoreRows(rows.length, typed, 12, 0, 6);
  // A PC's keys: the row Enter would take.
  const [at, setAt] = useState(0);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setAt(0);
    // Asked anew half-way down the list: what is found is read from its top.
    body.current?.closest('.mantine-Modal-content')?.scrollTo({ top: 0 });
  }, [typed]);
  useEffect(() => {
    if (!phone) body.current?.querySelector<HTMLElement>('.list-row[data-selected]')?.scrollIntoView({ block: 'nearest' });
  }, [at, phone]);
  // One pick — once: the sheet is leaving, a second tap on it picks nothing.
  const done = useRef(false);
  const take = useRef(onPick);
  take.current = onPick;
  const pick = useCallback((r: Row) => {
    if (done.current) return;
    done.current = true;
    dropKeyboard();
    take.current(r.kind === 'car' ? { car: r.hit.car, job: r.hit.job } : { customerId: r.hit.person.id });
  }, []);
  const onKey = (e: KeyboardEvent) => {
    // (the entry's own Ctrl+Enter under this sheet is not for a word typed here)
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) e.stopPropagation();
    if (phone || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
    e.preventDefault();
    const most = Math.min(rows.length, limit);
    if (most) setAt((n) => (n + (e.key === 'ArrowDown' ? 1 : -1) + most) % most);
  };
  let n = 0;
  return (
    <Modal opened={opened} onClose={onClose} title={title ?? t('carFind.title')} classNames={{ content: 'car-find' }}>
      <div ref={body} onKeyDown={onKey} data-car-finder>
        <div className="car-find-field">
          {/* (typed faster than the rows are drawn: Enter takes what the words found, not what the ones before had) */}
          <SearchField value={q} onChange={setQ} placeholder={t('carFind.search')} autoFocus onSubmit={() => !phone && rows[at] && typed === q.trim() && pick(rows[at])} />
        </div>
        {groups.map((g) => {
          const from = n;
          n += g.rows.length;
          const shown = g.rows.slice(0, Math.max(0, limit - from));
          if (!shown.length) return null;
          return (
            <div key={g.key} className="car-find-group" data-find-group={g.key}>
              {g.title && <div className="group-title">{g.title}</div>}
              <List>
                {shown.map((r, i) => (
                  <FoundRow key={r.kind === 'car' ? r.hit.car.id : r.hit.person.id} row={r} onPick={pick} selected={!phone && from + i === at} debt={!!debtors} />
                ))}
              </List>
            </div>
          );
        })}
        {more()}
        {ix && !!typed && !rows.length && (
          <div data-find-none>
            <EmptyState icon={IconSearch} title={t('carFind.none')} />
          </div>
        )}
      </div>
    </Modal>
  );
}

/** What the car was found by, when its row does not show it. */
function whyWords(w: FoundBy, t: TFunction): string {
  if (w.kind === 'phone') return formatPhone(w.text);
  if (w.kind === 'vin') return `VIN ${w.text}`;
  if (w.kind === 'trn') return `TRN ${w.text}`;
  if (w.kind === 'driver') return `${t('driver.title')}: ${w.text}`;
  if (w.kind === 'color') return t(`carColor.${w.text}`);
  return w.text;
}

/** A row of the finder — the lists' one form (docs/design/DESIGN.md): the photo, the car, its plate and whose it is, its job. */
const FoundRow = memo(function FoundRow({ row, onPick, selected, debt }: { row: Row; onPick: (r: Row) => void; selected: boolean; debt: boolean }) {
  const { t } = useTranslation();
  const { marks, why } = row.hit;
  const words = (text: string) => (marks.length ? <Marked text={text} terms={marks} /> : text);
  if (row.kind === 'person') {
    const { who: c, cars, id } = row.hit.person;
    const name = nameOf(c, t);
    const phone = c.phone && name !== formatPhone(c.phone) ? formatPhone(c.phone) : '';
    return (
      <ListRow
        handlers={hook('data-link-person', id)}
        onClick={() => onPick(row)}
        selected={selected || undefined}
        left={
          <span className="car-find-person">
            <PersonAvatar name={c.companyName || c.name} company={c.type === 'company'} size={44} />
          </span>
        }
        title={
          <Text span fz={16} fw={600} lh={1.3}>
            {words(name)}
          </Text>
        }
        subtitle={
          <Stack gap={4} align="flex-start">
            <span>{keepNumbers([phone, t('carFind.cars', { count: cars })].filter(Boolean).join(' · '))}</span>
            {why && why.kind !== 'phone' && <span className="car-find-why">{words(whyWords(why, t))}</span>}
            {debt && <CustomerLineOf customerId={id} debt />}
          </Stack>
        }
      />
    );
  }
  const { car: c, job } = row.hit;
  const v = c.car;
  // The job typed by its number; else the one it is here with, an open one, its last visit.
  const j = job ?? c.here ?? c.open[0] ?? c.jobs[0];
  const live = j && (j.open || j.stage === 'delivered' || !!job);
  const more = !job && c.open.length > 1 ? c.open.filter((o) => o !== j).map((o) => `№${o.number}`) : [];
  return (
    <ListRow
      handlers={hook('data-link-car', c.id)}
      onClick={() => onPick(row)}
      selected={selected || undefined}
      left={<CarThumb vehicleId={c.id} visit={j} w={88} h={60} />}
      title={
        <Text span fz={16} fw={600} lh={1.3}>
          {words(carOf(v, t))}
        </Text>
      }
      subtitle={
        <Stack gap={4} align="flex-start">
          <PlateLine plate={v.plate}>{words(nameOf(c.who, t))}</PlateLine>
          {why && <span className="car-find-why">{words(whyWords(why, t))}</span>}
          {j && (
            <span className="car-find-job">
              {live && <OrderStatus orderId={j.id} />}
              <span className="tnum">{words([[`№${j.number}`, ...more].join(', '), dayOf(j.day, t)].join(' · '))}</span>
            </span>
          )}
          {debt && <CustomerLineOf customerId={job?.customerId || v.customerId} debt />}
        </Stack>
      }
    />
  );
});
