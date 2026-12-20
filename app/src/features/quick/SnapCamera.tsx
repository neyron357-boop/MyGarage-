import { notifications } from '@mantine/notifications';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addSnap } from '../../services/snaps';
import { evenIfDbLost } from '../../ui/dbLost';
import { LiveCamera } from '../../ui/LiveCamera';

/**
 * The camera of «Снимки» (v1.22, the owner: «быстрые снимки сейчас снимает по одному фото… нужно, чтобы мультиснимок был, а
 * также видео»): the app's camera, one shot after another — «Фото · Видео», a tap on the shutter is a photo or starts and stops a
 * video; each kept in «Снимки» the moment it is taken (services/snaps.ts — nothing is lost if the app is put away); «Готово ·
 * N» closes it (`onClose` at once). The phone's photos and videos, several at once, from its corner. `onKept` — how many were
 * kept, once all are.
 *
 * v1.100.2 (20/12, the owner: «мульти фото в истории… сейчас снимается на системную камеру и по одному»; «если связи нет,
 * фотография не сохраняется, пропадает»): the same camera for a job's «История» and the garage's notes — `save` keeps each shot
 * there (a note). The phone's own camera sent the app to the background: back after 20 s, the iPhone had dropped the app's
 * database, the page opened anew (ui/dbLost.ts) and the photo was gone. Here the app never leaves; a save that meets the database
 * lost anyway opens it again in place and saves once more (`evenIfDbLost`).
 */
export function SnapCamera({ onClose, onKept, save = addSnap, label }: { onClose: () => void; onKept?: (kept: number) => void; save?: (file: File) => Promise<unknown>; label?: string }) {
  const { t } = useTranslation();
  const [taken, setTaken] = useState(0);
  const kept = useRef(0);
  const saving = useRef<Promise<void>[]>([]);
  const keep = (file: File) => {
    setTaken((n) => n + 1);
    saving.current.push(
      evenIfDbLost(() => save(file)).then(
        () => void kept.current++,
        (e: unknown) => {
          setTaken((n) => Math.max(0, n - 1));
          notifications.show({ color: 'red', message: e instanceof Error && e.message === 'video_too_large' ? t('err.videoTooLarge') : t('snaps.failed') });
        },
      ),
    );
  };
  return <LiveCamera label={label ?? t('quick.snap')} burst={{ count: taken }} video accept="image/*,video/*" onShot={keep} onClose={() => (onClose(), void Promise.all(saving.current).then(() => onKept?.(kept.current)))} />;
}
