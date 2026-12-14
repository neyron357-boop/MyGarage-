import { ActionIcon, Stack, ThemeIcon } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconBattery2, IconCameraPlus, IconChevronDown } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { batteryWords, byUrgency, stillCovers, warrantyMatches, warrantyState } from '../../domain/batteryWarranty';
import { dayShort, dubaiDate } from '../../domain/dates';
import { NBSP } from '../../domain/nbsp';
import { itemTitle } from '../../domain/items';
import { hasPlate } from '../../domain/plates';
import { aiOn } from '../../services/ai';
import { cardFromPhoto, loadWarranties, removeWarranty, type MissingRow, type WarrantyRow } from '../../services/warranties';
import { useCalmQuery } from '../../ui/calmQuery';
import { EmptyState, List, ListRow, MediaImage, PageHeader, PageSkeleton, PlateText, SearchField, undoToast } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { useAction, useLang, usePhone } from '../../ui/hooks';
import { usePhotoPick } from '../../ui/photoPick';
import { WarrantySheet, useWarrantyWords, type CardTarget } from './WarrantySheet';

/*
 * «Гарантии» (v1.74, the owner: «гарантийный талон на аккумуляторы… чтобы не терять эти карточки и быстро находить, когда придет
 * время»): every battery's warranty card — found by the plate (as typed, or as written on the card), the code, the customer, a
 * phone, the battery, the seller. «Без карточки» — the batteries sold with no card kept (a tap — shoot it); «Действуют» — with the
 * seller first, then ending soonest; «Кончились» — folded. «Карточки с полки» (the camera at the top) — the cards lying on the shelf
 * shot one after another: each kept with its photo, its car and job found by the plate written on it.
 */
export function WarrantiesPage() {
  const { t } = useTranslation();
  const phone = usePhone();
  const lang = useLang();
  const { run } = useAction();
  const data = useCalmQuery(['warranties', 'items', 'orders', 'vehicles', 'customers', 'media'], () => loadWarranties(), [], 600);
  const [q, setQ] = useState('');
  const [card, setCard] = useState<CardTarget | null>(null);
  const [endedOpen, setEndedOpen] = useState(false);
  const words = useWarrantyWords();

  /** The cards from the shelf: each kept at once with its photo, read by the AI one after another. */
  const fromShelf = (files: File[]) =>
    void run(async () => {
      const pics = files.filter((f) => f.type.startsWith('image/'));
      if (!pics.length) return;
      const note = aiOn() ? notifications.show({ message: t('warranty.reading', { count: pics.length }), autoClose: false, loading: true }) : undefined;
      const made: string[] = [];
      try {
        for (const f of pics) made.push((await cardFromPhoto(f)).w.id);
      } finally {
        if (note) notifications.hide(note);
      }
      haptic('success');
      undoToast(t('warranty.added', { count: made.length }), t('common.undo'), () => void run(async () => void (await Promise.all(made.map((id) => removeWarranty(id))))));
      // one card — open it, to look at what was read
      if (made.length === 1) setCard({ id: made[0] });
    });
  const shelfPick = usePhotoPick(fromShelf, { multiple: true });

  if (!data) return <PageSkeleton />;
  const today = dubaiDate();
  const query = q.trim();
  const found = data.cards.filter((r) => !r.w.none && warrantyMatches(r.w, r.who, query));
  const place = new Map(byUrgency(found.map((r) => r.w), today).map((w, n) => [w.id, n]));
  const cards = found.sort((a, b) => place.get(a.w.id)! - place.get(b.w.id)!);
  const missing = data.missing.filter((m) => warrantyMatches({}, m.who, query) || (!!query && itemTitle(m.item, lang).toLowerCase().includes(query.toLowerCase())));
  const covering = cards.filter((r) => stillCovers(warrantyState(r.w, today)));
  const ended = cards.filter((r) => !stillCovers(warrantyState(r.w, today)));

  const carLine = (vehicle: WarrantyRow['vehicle'], customer: WarrantyRow['customer'], plate?: string, code?: string) => (
    <span className="warranty-row-sub">
      {code && <span className="warranty-row-code">{code}</span>}
      {vehicle && hasPlate(vehicle.plate) ? <PlateText plate={vehicle.plate} size="xs" /> : plate ? <span className="warranty-plate-text">{plate}</span> : null}
      {/* the «·» stays with the word before it: a line never starts with it */}
      <span>{[vehicle ? [vehicle.make, vehicle.model].filter(Boolean).join(' ') : !plate ? t('warranty.noCar') : '', customer?.companyName || customer?.name || ''].filter(Boolean).join(`${NBSP}· `)}</span>
    </span>
  );

  const cardRow = (r: WarrantyRow) => {
    const said = words(r.w, today, 'list');
    return (
      <ListRow
        key={r.w.id}
        onClick={() => setCard({ id: r.w.id })}
        left={
          r.photo ? (
            <span className="warranty-pic" data-warranty-pic={r.w.id}>
              <MediaImage id={r.photo} h={44} w={44} radius="md" />
            </span>
          ) : (
            <ThemeIcon variant="light" color="gray" size={44} radius="md">
              <IconBattery2 size={22} />
            </ThemeIcon>
          )
        }
        title={batteryWords(r.w) || t('warranty.battery')}
        titleClamp={2}
        subtitle={carLine(r.vehicle, r.customer, r.w.plate, r.w.code)}
        right={
          <span className="warranty-state" data-state={said.state} data-warranty-row={said.state}>
            {said.text}
          </span>
        }
      />
    );
  };
  const missingRow = (m: MissingRow) => (
    <ListRow
      key={m.item.id}
      onClick={() => setCard({ itemId: m.item.id })}
      left={
        <ThemeIcon variant="light" color="orange" size={44} radius="md">
          <IconBattery2 size={22} />
        </ThemeIcon>
      }
      title={itemTitle(m.item, lang)}
      titleClamp={2}
      subtitle={carLine(m.vehicle, m.customer)}
      right={
        <span className="warranty-day dim" data-warranty-missing={m.item.id}>
          {dayShort(m.day).word ? t(`common.${dayShort(m.day).word}`) : dayShort(m.day).text}
        </span>
      }
    />
  );

  const nothing = !data.cards.some((r) => !r.w.none) && !data.missing.length;
  return (
    <>
      <PageHeader
        back={phone}
        title={t('warranty.title')}
        right={
          <ActionIcon
            variant="light"
            size="lg"
            radius="xl"
            aria-label={t('warranty.fromShelf')}
            {...shelfPick.handlers}
            onClick={() => {
              if (shelfPick.consumeClick()) return;
              shelfPick.camera();
            }}
            data-warranty-shelf
          >
            <IconCameraPlus size={20} />
          </ActionIcon>
        }
      />
      <Stack gap="md" data-warranties>
        {!nothing && <SearchField value={q} onChange={setQ} placeholder={t('warranty.search')} />}
        {nothing && (
          <EmptyState icon={IconBattery2} title={t('warranty.none')}>
            {t('warranty.noneHint')}
          </EmptyState>
        )}
        {!nothing && !missing.length && !cards.length && query && <EmptyState title={t('warranty.nothingFound')} />}
        {!!missing.length && (
          <div data-warranty-missing-group>
            <div className="group-title warranty-missing-title">
              {t('warranty.missing')} <span className="count">{missing.length}</span>
            </div>
            <List>{missing.slice(0, 50).map(missingRow)}</List>
          </div>
        )}
        {!!covering.length && (
          <div data-warranty-active-group>
            <div className="group-title">
              {t('warranty.active')} <span className="count">{covering.length}</span>
            </div>
            <List>{covering.map(cardRow)}</List>
          </div>
        )}
        {!!ended.length && (
          <div data-warranty-ended-group>
            <button type="button" className="todo-fold-head" onClick={() => setEndedOpen(!endedOpen)} aria-expanded={endedOpen || !!query} data-warranty-ended-toggle>
              <span className="group-title todo-section">
                {t('warranty.ended')} <span className="count">{ended.length}</span>
              </span>
              <IconChevronDown className="todo-chev" size={18} stroke={2.2} aria-hidden />
            </button>
            <Fold open={endedOpen || !!query}>
              <List>{ended.map(cardRow)}</List>
            </Fold>
          </div>
        )}
      </Stack>
      {shelfPick.inputs}
      <WarrantySheet target={card} onClose={() => setCard(null)} />
    </>
  );
}
