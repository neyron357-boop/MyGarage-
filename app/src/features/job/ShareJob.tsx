import { ActionIcon } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconShare2 } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { liveLines } from '../../domain/flow';
import { formatPlate } from '../../domain/plates';
import { coverOf } from '../../services/cover';
import { cardBlob } from '../../services/media';
import { jobShareText } from '../../services/messages';
import type { OrderBundle } from '../../services/orders';
import { copyText } from '../../ui/clipboard';
import { haptic } from '../../ui/haptics';
import { useLang, useScreenLiveQuery } from '../../ui/hooks';

/**
 * The job to the garage's group in one tap: the share sheet with the car's photo and the text — the car, the customer's name, the
 * lines with their amounts, the total. iOS shares only right in the tap, so the photo is read beforehand — once `ready` (a PC: a
 * moment after the job opens; a phone, v1.108: as the sheet of actions opens — not for every job looked at). Where nothing can be
 * shared (a PC browser without it), the text is copied.
 */
export function useShareJob(b: OrderBundle | undefined | null, ready: boolean, wait = 0): () => void {
  const { t } = useTranslation();
  const lang = useLang();
  const [photo, setPhoto] = useState<File>();
  const vehicleId = b?.vehicle.id;
  // The car's main photo, as the job's head shows it (a new one taken here comes in too).
  const cover = useScreenLiveQuery(async () => (b && ready ? { id: await coverOf(b.vehicle.id, b.order) } : undefined), [vehicleId, b?.order.id, ready])?.id;
  const name = b ? [b.vehicle.make, b.vehicle.model, formatPlate(b.vehicle.plate)].filter(Boolean).join(' ') : '';
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    const timer = window.setTimeout(async () => {
      // The card's size (v0.41.3): what a chat shows anyway, a third of the original's bytes from the server.
      const blob = cover ? await cardBlob(cover) : undefined;
      if (alive) setPhoto(blob ? new File([blob], `${name}.jpg`, { type: blob.type || 'image/jpeg' }) : undefined);
    }, wait);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [cover, name, ready, wait]);
  return () => {
    if (!b) return;
    const text = jobShareText(b.vehicle, b.customer, liveLines(b.items), lang, b.order.complaint);
    haptic('light');
    if (typeof navigator.share === 'function') {
      const files = photo ? [photo] : [];
      const data: ShareData = files.length && navigator.canShare?.({ files }) ? { files, text } : { text };
      navigator.share(data).catch(() => undefined);
      return;
    }
    void copyText(text).then((ok) => ok && notifications.show({ color: 'green', message: t('common.copied') }));
  };
}

/** The round button of a PC's head. */
export function ShareJobButton({ b }: { b: OrderBundle }) {
  const { t } = useTranslation();
  const share = useShareJob(b, true, 900);
  return (
    <ActionIcon variant="default" size={40} radius="md" aria-label={t('common.share')} onClick={share}>
      <IconShare2 size={20} />
    </ActionIcon>
  );
}
