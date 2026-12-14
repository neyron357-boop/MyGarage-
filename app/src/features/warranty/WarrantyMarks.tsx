import { Text, UnstyledButton } from '@mantine/core';
import { IconBattery2 } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { batteryWords, warrantyState, warrantyUntil } from '../../domain/batteryWarranty';
import { dubaiDate, formatDate, shiftDay } from '../../domain/dates';
import type { BatteryWarranty } from '../../domain/types';
import { carWarranties } from '../../services/warranties';
import { useScreenLiveQuery } from '../../ui/hooks';
import { useWarrantyWords } from './WarrantySheet';

/*
 * The warranty cards where the work is (v1.74): on a job's battery line — «Гарантия?» in orange while no card is kept, then until
 * when (a tap — the card); on the job of a car that is back — its battery under warranty from an earlier visit, found at once.
 */

/** A battery line's warranty, among its facts under its name. */
export function LineWarranty({ card, onOpen }: { card: BatteryWarranty | null; onOpen: () => void }) {
  const { t } = useTranslation();
  const words = useWarrantyWords();
  if (card?.none) return null;
  const said = card ? words(card, undefined, 'line') : undefined;
  return (
    <button
      type="button"
      className="line-warranty"
      data-state={said?.state ?? 'ask'}
      data-line-warranty={said?.state ?? 'ask'}
      aria-label={card ? t('warranty.sheet') : t('warranty.askLong')}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
    >
      <IconBattery2 size={14} stroke={2} aria-hidden />
      {said ? said.text : t('warranty.ask')}
    </button>
  );
}

/** A warranty that ended this long ago is still said on the car's job (not to take the battery to the seller for nothing). */
const OVER_SAID_DAYS = 365;

/** The car's battery under warranty from an earlier visit: on its job, under the car — a tap, the card. */
export function CarWarrantyRow({ vehicleId, orderId, onOpen }: { vehicleId: string; orderId: string; onOpen: (id: string) => void }) {
  const { t } = useTranslation();
  const cards = useScreenLiveQuery(() => carWarranties(vehicleId, orderId), [vehicleId, orderId]);
  if (!cards?.length) return null;
  const today = dubaiDate();
  const shown = cards.filter((w) => warrantyState(w, today) !== 'over' || (warrantyUntil(w) ?? '') >= shiftDay(today, -OVER_SAID_DAYS)).slice(0, 2);
  return (
    <>
      {shown.map((w) => {
        const state = warrantyState(w, today);
        const until = formatDate(warrantyUntil(w));
        const text =
          state === 'seller'
            ? t('warranty.onCarSeller')
            : state === 'over'
              ? t('warranty.onCarOver', { date: until })
              : state === 'noTerm'
                ? t('warranty.onCarNoTerm')
                : t('warranty.onCar', { date: until });
        const what = [batteryWords(w), w.code].filter(Boolean).join(' · ');
        return (
          <UnstyledButton key={w.id} className="job-line job-complaint car-warranty" mt="sm" data-state={state} data-car-warranty={state} onClick={() => onOpen(w.id)} aria-label={t('warranty.sheet')}>
            <IconBattery2 size={18} stroke={1.8} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden />
            <Text size="sm" lineClamp={2} style={{ flex: 1 }}>
              <span className="car-warranty-text">{text}</span>
              {what && <Text span inherit c="dimmed">{` · ${what}`}</Text>}
              <Text span inherit c="dimmed">{` · ${t('warranty.sold', { date: formatDate(w.from) })}`}</Text>
            </Text>
          </UnstyledButton>
        );
      })}
    </>
  );
}
