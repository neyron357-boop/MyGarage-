import { notifications } from '@mantine/notifications';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addSnap } from '../../services/snaps';
import { LiveCamera } from '../../ui/LiveCamera';

/**
 * The camera of «Снимки» (v1.22, the owner: «быстрые снимки сейчас снимает по одному фото… нужно, чтобы мультиснимок был, а
 * также видео»): the app's camera, one shot after another — «Фото · Видео», a tap on the shutter is a photo or starts and stops a
 * video; each kept in «Снимки» the moment it is taken (services/snaps.ts — nothing is lost if the app is put away); «Готово ·
 * N» closes it (`onClose` at once). The phone's photos and videos, several at once, from its corner. `onKept` — how many were
 * kept, once all are.
 */
export function SnapCamera({ onClose, onKept }: { onClose: () => void; onKept?: (kept: number) => void }) {
  const { t } = useTranslation();
  const [taken, setTaken] = useState(0);
  const kept = useRef(0);
  const saving = useRef<Promise<void>[]>([]);
  const keep = (file: File) => {
    setTaken((n) => n + 1);
    saving.current.push(
      addSnap(file).then(
        () => void kept.current++,
        (e: unknown) => {
          setTaken((n) => Math.max(0, n - 1));
          notifications.show({ color: 'red', message: e instanceof Error && e.message === 'video_too_large' ? t('err.videoTooLarge') : t('snaps.failed') });
        },
      ),
    );
  };
  return <LiveCamera label={t('quick.snap')} burst={{ count: taken }} video accept="image/*,video/*" onShot={keep} onClose={() => (onClose(), void Promise.all(saving.current).then(() => onKept?.(kept.current)))} />;
}
