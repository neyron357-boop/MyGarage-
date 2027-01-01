import { ActionIcon, Button, Group, Modal, SegmentedControl, Stack, Text, TextInput } from '@mantine/core';
import { IconBox, IconCheck, IconMinus, IconPlus, IconSearch, IconSend, type Icon } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { jobCrew } from '../../services/payroll';
import { canonicalMake } from '../../domain/carCatalog';
import { fitForMake } from '../../domain/carOrigin';
import { notForMake } from '../../domain/supplierMakes';
import { formatPhone, normalizePhone } from '../../domain/phone';
import { looksLikePhone, shortSupplier, supplierMatches } from '../../domain/suppliers';
import { starsOf } from '../../domain/supplierRank';
import { TOP_TABLES, topSuppliers } from '../../services/supplierRank';
import { wholeTable } from '../../services/tableCache';
import { useCalmQuery } from '../../ui/calmQuery';
import type { Employee, OrderItem, Supplier, Vehicle } from '../../domain/types';
import { mediaBlob } from '../../services/media';
import { partRequestText, whatsappUrl } from '../../services/messages';
import { copyText } from '../../ui/clipboard';
import { List, ListRow } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { holdKeyboard } from '../../ui/keyboard';
import { SheetFor } from '../../ui/lazy';
import { useLongPress } from '../../ui/longPress';
import { SupplierSheet } from '../parts/Suppliers';

const NONE: Supplier[] = [];
const NOT_MAIN = 1e9;
/** Suppliers for a car: those working with its make first, then the rest; contractors first when asked for. */
export function useSuppliers(make?: string, service?: boolean): Supplier[] {
  // v1.108: the thousand suppliers from memory, not read anew for each sheet with their chips — and all that orders them at once: the
  // chips come in their places, not into others under the finger as each part of it arrives.
  const read = useCalmQuery(
    TOP_TABLES,
    async () => {
      const [list, items, top] = await Promise.all([wholeTable(db.suppliers), wholeTable(db.items), topSuppliers()]);
      // How many parts were bought from each (v0.38).
      const bought = new Map<string, number>();
      for (const i of items) if (i.supplierId) bought.set(i.supplierId, (bought.get(i.supplierId) ?? 0) + 1);
      // The garage's main suppliers (v0.91.6): first of the chips, in their order.
      return { all: list.filter((s) => !s.archivedAt), bought, top };
    },
    [],
    1000,
  );
  return useMemo(() => {
    if (!read) return NONE;
    const { all, bought, top } = read;
    const m = make ? canonicalMake(make).toLowerCase() : '';
    // v1.16.1: the car's country — a shop of other countries only (by its own words) after the rest, main or not; one of its
    // country next to those of its make
    const fit = new Map(all.map((s) => [s.id, fitForMake(s, make)]));
    // v1.98 (note #86): one whose card says it is not for this make — last of all (and not a chip, `SupplierChips`)
    const away = (s: Supplier) => (notForMake(s, make) ? 2 : fit.get(s.id) === 'other' ? 1 : 0);
    const score = (s: Supplier) => (service !== undefined && !!s.service === service ? 0 : 2) + (m && s.makes?.some((x) => x.toLowerCase() === m) ? 0 : fit.get(s.id) === 'yes' ? 0.5 : 1);
    const used = (s: Supplier) => (starsOf(s) ?? 3) * 1000 + Math.min(999, bought.get(s.id) ?? 0);
    const rank = (s: Supplier) => top.get(s.id) ?? NOT_MAIN;
    // (each weighed once, v1.108 — not at every meeting of two in the sort)
    return all
      .map((s) => ({ s, away: away(s), rank: rank(s), score: score(s), used: used(s) }))
      .sort((a, b) => a.away - b.away || a.rank - b.rank || a.score - b.score || b.used - a.used || a.s.name.localeCompare(b.s.name))
      .map((x) => x.s);
  }, [read, make, service]);
}

const CHIPS = 6;

/**
 * Who sells it (or does it): chips of the suppliers that fit the car first, the picked one always in sight; a hold on
 * one (on a PC — a right click) opens its card — its number, WhatsApp, a name put right. "All" opens the whole list:
 * a search (a number too, as said here: 050…) and «＋ Новый» on top of it — the supplier's card, with the car's make
 * already on (v0.24).
 */
export function SupplierChips({ value, onChange, make, service, label, first, lead }: { value?: string; onChange: (id: string | undefined) => void; make?: string; service?: boolean; label?: string; first?: string[]; /** v1.98 (note #91): a chip of its own after the search («Со склада»). */ lead?: ReactNode }) {
  const { t } = useTranslation();
  const list = useSuppliers(make, service);
  const [picker, setPicker] = useState(false);
  const [card, setCard] = useState<Supplier | null>(null);
  // The one picked is in sight in the row (a new one comes first, the row may be scrolled to its end) — again when the
  // list has it (a new one is picked a moment before the list shows it). v1.44: as little as brings it in — the search chip
  // before it stays in sight as much as it can.
  const row = useRef<HTMLDivElement>(null);
  const inList = !!value && list.some((s) => s.id === value);
  useEffect(() => {
    const on = row.current?.querySelector<HTMLElement>('[data-active="true"]');
    const r = row.current;
    if (!on || !r) return;
    const dx = on.getBoundingClientRect().left - r.getBoundingClientRect().left;
    const over = dx + on.offsetWidth - r.clientWidth;
    if (dx < 0) r.scrollTo({ left: Math.max(0, r.scrollLeft + dx - 16), behavior: 'smooth' });
    else if (over > 0) r.scrollTo({ left: r.scrollLeft + Math.min(dx, over + 16), behavior: 'smooth' });
  }, [value, inList]);
  // Work done outside, a service: the chips are those who do such work (a wash, a paint shop), not the parts
  // sellers — anyone is still in "All"; none yet — "+" adds one.
  // Those who already offered (the line-items rework, 18/12) first, then the usual ones as ranked.
  const fits = service ? list.filter((s) => !!s.service) : list;
  const offered = (first ?? []).map((id) => fits.find((s) => s.id === id)).filter((s, k, a): s is Supplier => !!s && a.indexOf(s) === k);
  // v1.98 (note #86): one whose card says it is not for this car's make is no chip (unless it offered this part or is picked) —
  // it is in the search, last
  const shown = [...offered, ...fits.filter((s) => !offered.includes(s) && !notForMake(s, make))].slice(0, CHIPS);
  const picked = value ? list.find((s) => s.id === value) : undefined;
  if (picked && !shown.includes(picked)) shown.unshift(picked);
  return (
    <>
      {/* v0.32: the search first — a tap, a name (or a number) typed, picked; a new one at the top of its list. Then the
          picked one and the usual ones, each name cut to a chip's width. */}
      <div className="chip-row supplier-chip-row" ref={row} aria-label={label ?? t('job.supplier')}>
        <button type="button" className="chip chip-find" onClick={() => {
            // v1.56.6 (запись 07/12): поле поиска брало фокус без клавиатуры — касание держит её до поля (ui/keyboard.ts).
            holdKeyboard();
            setPicker(true);
          }} aria-label={t('suppliers.all')}>
          <IconSearch size={16} stroke={2.2} aria-hidden />
          {t('suppliers.find')}
        </button>
        {lead}
        {shown.map((s) => (
          <SupplierChip key={s.id} s={s} on={value === s.id} onTap={() => onChange(value === s.id ? undefined : s.id)} onHold={() => setCard(s)} />
        ))}
      </div>
      <SupplierPicker opened={picker} onClose={() => setPicker(false)} list={list} service={service} make={make} onPick={(id) => (onChange(id), setPicker(false))} />
      <SheetFor value={card}>{(s, o) => <SupplierSheet opened={o} supplier={s} onClose={() => setCard(null)} />}</SheetFor>
    </>
  );
}

/** `note` (v1.150) — a word after the name: what he took for this work before. */
export function SupplierChip({ s, on, onTap, onHold, note }: { s: Supplier; on: boolean; onTap: () => void; onHold: () => void; note?: string }) {
  const press = useLongPress(onHold);
  return (
    <button type="button" className="chip chip-supplier" data-active={on} data-supplier={s.id} title={s.name} {...press.handlers} onClick={() => !press.consumeClick() && onTap()}>
      {on && <IconCheck size={15} stroke={2.6} aria-hidden />}
      <span className="chip-name">{shortSupplier(s.name)}</span>
      {note && <span className="chip-note tnum">{note}</span>}
    </button>
  );
}

/** «Отдать» on a line's left swipe (v1.152, the owner's №22): to whom — the contractors, the usual first; a tap gives it. */
export function GiveSheet({ make, opened, onClose, onPick }: { make?: string; opened: boolean; onClose: () => void; onPick: (id: string) => void }) {
  const list = useSuppliers(make, true);
  // (who does such work — a wash, a paint shop — before the sellers of parts; each half as ranked)
  const sorted = useMemo(() => [...list.filter((s) => s.service), ...list.filter((s) => !s.service)], [list]);
  return <SupplierPicker opened={opened} onClose={onClose} list={sorted} service make={make} onPick={onPick} quiet />;
}

/** «Со склада» — the first behind the part card's lupa (v1.160; `useOwnStock`). */
export function StockRow({ onPick }: { onPick: () => void }) {
  const { t } = useTranslation();
  return (
    <ListRow
      onClick={onPick}
      left={
        <span className="row-icon" style={{ background: 'var(--mantine-color-green-7)' }} aria-hidden>
          <IconBox size={18} stroke={2} />
        </span>
      }
      title={<span data-own-stock="off">{t('stock.fromStock')}</span>}
    />
  );
}

/** `onNoName` (v1.150) — a service's card: done outside, by whom is not written yet. */
export function SupplierPicker({ opened, onClose, list, onPick, service, make, onNoName, quiet, top }: { top?: ReactNode; opened: boolean; onClose: () => void; list: Supplier[]; onPick: (id: string) => void; service?: boolean; make?: string; onNoName?: () => void; /** The usual ones are picked, not searched for: the keyboard stays down (v1.152). */ quiet?: boolean }) {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState<Partial<Supplier> | null>(null);
  useEffect(() => {
    if (opened) setQ('');
  }, [opened]);
  const typed = q.trim();
  const found = typed ? list.filter((s) => supplierMatches(s, typed, s.service ? t('suppliers.contractor') : '')) : list;
  // Not in the base by that name: added as it is typed (a number — as its phone); the car's make is on already.
  const named = found.some((s) => s.name.trim().toLowerCase() === typed.toLowerCase());
  const add = () =>
    setAdding({
      ...(looksLikePhone(typed) ? { phone: typed } : typed ? { name: typed } : {}),
      makes: make && !service ? [canonicalMake(make)] : undefined,
      service: service || undefined,
    });
  return (
    <Modal opened={opened} onClose={onClose} title={service ? t('suppliers.pickContractor') : t('suppliers.pick')}>
      <Stack gap="md">
        <TextInput aria-label={t('suppliers.search')} placeholder={t('suppliers.search')} leftSection={<IconSearch size={18} />} value={q} onChange={(e) => setQ(e.currentTarget.value)} data-autofocus={quiet ? undefined : true} />
        <List>
          {!named && (
            <ListRow
              onClick={add}
              left={
                <span className="row-icon" style={{ background: 'var(--mantine-color-cobalt-6)' }} aria-hidden>
                  <IconPlus size={18} stroke={2.2} />
                </span>
              }
              title={
                <Text span inherit fw={600} c="cobalt.6">
                  {typed ? t('suppliers.addNamed', { name: typed }) : t('suppliers.addNew')}
                </Text>
              }
            />
          )}
          {!typed && top}
          {onNoName && !typed && <ListRow title={t('svcCard.noName')} onClick={onNoName} />}
          {found.slice(0, 40).map((s) => {
            // v1.98 (note #86): its card says it is not for this car's make — said first, in orange
            const not = make ? notForMake(s, make) : undefined;
            const rest = [s.makes?.join(', '), s.parts, s.phone && formatPhone(normalizePhone(s.phone) ?? s.phone)].filter(Boolean).join(' · ');
            return (
              <ListRow
                key={s.id}
                title={s.name}
                subtitle={
                  not ? (
                    <>
                      <span className="ask-row-no" data-not-for={not}>
                        {not === 'only' ? t('ask.onlyMakes', { makes: (s.makes ?? []).join(', ') }) : t('ask.notForMake', { make: canonicalMake(make!) })}
                      </span>
                      {rest ? ` · ${rest}` : ''}
                    </>
                  ) : (
                    rest || undefined
                  )
                }
                onClick={() => onPick(s.id)}
              />
            );
          })}
        </List>
      </Stack>
      <SheetFor value={adding}>
        {(s, o) => (
          <SupplierSheet
            opened={o}
            supplier={s}
            onClose={() => setAdding(null)}
            onSaved={(x) => onPick(x.id)}
            onExisting={(x) => {
              setAdding(null);
              onPick(x.id);
            }}
          />
        )}
      </SheetFor>
    </Modal>
  );
}

/**
 * "Request" for a part: the car with its VIN and the part (in English) with its photos — through the
 * phone's share sheet to any chat (several sellers, one after another); to the picked supplier's WhatsApp
 * when the photos cannot go; or copied.
 */
export function RequestButton({ tile, ...of }: PartRequest & { /** v1.44: a tile of the part card's tools row */ tile?: boolean }) {
  const { t } = useTranslation();
  const { words, photos, ready, send } = usePartRequest(of);
  if (tile) return <ToolTile icon={IconSend} label={t('parts.request')} aria={words} badge={photos || undefined} disabled={!ready} onClick={send} />;
  return (
    <Button variant="light" leftSection={<IconSend size={18} />} disabled={!ready} onClick={send}>
      {words}
    </Button>
  );
}

interface PartRequest {
  vehicle: Vehicle;
  item: Pick<OrderItem, 'titleEn' | 'titleRu' | 'partNumber' | 'qty'>;
  supplierId?: string;
  photoIds: string[];
}
/** The request itself (v1.160: the part's card has it in its «⋯»): its photos read beforehand — the phone shares only within the tap. */
export function usePartRequest({ vehicle, item, supplierId, photoIds }: PartRequest) {
  const { t } = useTranslation();
  const supplier = useLiveQuery(() => (supplierId ? db.suppliers.get(supplierId) : undefined), [supplierId]);
  const [files, setFiles] = useState<File[]>([]);
  const key = photoIds.join(',');
  useEffect(() => {
    let alive = true;
    void Promise.all(photoIds.map(async (id, n) => {
      const b = await mediaBlob(id);
      return b ? new File([b], `part-${n + 1}.jpg`, { type: b.type || 'image/jpeg' }) : undefined;
    })).then((l) => alive && setFiles(l.filter((f): f is File => !!f)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const text = partRequestText(vehicle, item);
  const send = async () => {
    haptic('light');
    if (typeof navigator.share === 'function') {
      const data: ShareData = files.length && navigator.canShare?.({ files }) ? { files, text } : { text };
      try {
        await navigator.share(data);
        return;
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return;
      }
    }
    if (supplier?.phone) {
      window.open(whatsappUrl(supplier.phone, text), '_blank', 'noopener');
      return;
    }
    if (await copyText(text)) haptic('selection');
  };
  return { words: files.length ? t('parts.requestPhotos', { n: files.length }) : t('parts.request'), photos: files.length, ready: !!(item.titleEn || item.titleRu), send: () => void send() };
}

/**
 * One of the part card's tools (v1.44): its sign over a short word, as the iPhone's contact card gives «message · call · mail» —
 * four abreast in a row a thumb reaches. A switch (`on` given) says so to the screen reader; on — tinted, a warning (`tone`) — in
 * its colour.
 */
export function ToolTile({
  icon: I,
  label,
  aria,
  badge,
  on,
  tone,
  disabled,
  onClick,
  ...data
}: {
  icon: Icon;
  label: string;
  aria?: string;
  badge?: number;
  on?: boolean;
  tone?: 'warn';
  disabled?: boolean;
  onClick: () => void;
} & Record<`data-${string}`, string | boolean | undefined>) {
  return (
    <button type="button" className="line-tool" data-on={on === undefined ? undefined : String(on)} data-tone={tone} aria-label={aria ?? label} aria-pressed={on === undefined ? undefined : on} disabled={disabled} onClick={onClick} {...data}>
      <span className="line-tool-icon">
        <I size={21} stroke={1.8} />
        {!!badge && <span className="line-tool-badge tnum">{badge}</span>}
      </span>
      <span className="line-tool-label">{label}</span>
    </button>
  );
}

/** How many came of several ordered: − 1 of 2 +. */
export function ReceivedStepper({ value, of, onChange }: { value: number; of: number; onChange: (n: number) => void }) {
  const { t } = useTranslation();
  return (
    <Group gap={6} wrap="nowrap" className="qty-stepper">
      <ActionIcon variant="light" color="gray" size={36} radius="xl" aria-label="−" disabled={value <= 0} onClick={() => onChange(value - 1)}>
        <IconMinus size={18} />
      </ActionIcon>
      <Text fw={600} className="tnum" miw={64} ta="center">
        {t('parts.nOf', { n: value, of })}
      </Text>
      <ActionIcon variant="light" color="gray" size={36} radius="xl" aria-label="+" disabled={value >= of} onClick={() => onChange(value + 1)}>
        <IconPlus size={18} />
      </ActionIcon>
    </Group>
  );
}

/** Who does a line: the mechanics as chips (only when there is more than one to choose from). */
export function WhoChips({ value, onChange }: { value?: string; onChange: (id: string | undefined) => void }) {
  const { t } = useTranslation();
  // v1.25: the staff who work on the cars (and the one on this line).
  const staff = useLiveQuery(() => jobCrew(value ? [value] : []), [value]) ?? [];
  if (staff.length < 2) return null;
  return (
    <div>
      <div className="group-title">{t('job.who')}</div>
      <div className="chip-row wrap" aria-label={t('job.who')}>
        {staff.map((e: Employee) => (
          <button key={e.id} type="button" className="chip" data-active={value === e.id} onClick={() => onChange(value === e.id ? undefined : e.id)}>
            {e.name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** When work outside is due back, or a part arrives: today, tomorrow, in two days, in a week. */
export const DAY_CHOICES = [0, 1, 2, 7] as const;

export function DaysChips({ value, onChange, label }: { value?: number; onChange: (d: number | undefined) => void; label: string }) {
  const { t } = useTranslation();
  return (
    <div className="chip-row wrap" aria-label={label}>
      {DAY_CHOICES.map((d) => (
        <button key={d} type="button" className="chip" data-active={value === d} onClick={() => onChange(value === d ? undefined : d)}>
          {t(`offer.days${d}`)}
        </button>
      ))}
    </div>
  );
}

export function KindSegment({ value, onChange }: { value: 'oem' | 'aftermarket' | 'used'; onChange: (k: 'oem' | 'aftermarket' | 'used') => void }) {
  const { t } = useTranslation();
  return <SegmentedControl fullWidth value={value} onChange={(v) => onChange(v as never)} data={(['oem', 'aftermarket', 'used'] as const).map((k) => ({ value: k, label: t(`offer.${k}`) }))} />;
}
