import { Button } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCamera, IconPhoto } from '@tabler/icons-react';
import { useRef, useState, type ChangeEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { addSnap, SNAPS, snapNotes } from '../../services/snaps';
import { PageHeader, PageSkeleton } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { NotesChat } from '../job/Notes';

/**
 * «Снимки» (v1.19.3, the owner: «снимаю — оно сначала сохраняется в одном месте в приложении, как заметки, потом их можно
 * переслать в заметки заказов, в чат WhatsApp»): the shots of «＋» → «Камера», as a chat of notes — a tap opens a photo or plays a
 * video; held — picked: «Переслать» (a WhatsApp chat, a job's notes — moved there, «Поделиться»), «Удалить». At the foot: the
 * phone's camera (photo or video) and its gallery (several at once).
 */
export function SnapsPage() {
  const { t } = useTranslation();
  const notes = useScreenLiveQuery(snapNotes, []);
  const phone = usePhone();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const keep = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.currentTarget.files ?? [])];
    e.currentTarget.value = '';
    if (!files.length) return;
    setBusy(true);
    try {
      for (const f of files) {
        try {
          await addSnap(f);
        } catch (err) {
          notifications.show({ color: 'red', message: err instanceof Error && err.message === 'video_too_large' ? t('err.videoTooLarge') : t('snaps.failed') });
        }
      }
      haptic('success');
    } finally {
      setBusy(false);
    }
  };
  if (!notes) return <PageSkeleton />;
  return (
    <>
      <PageHeader back={phone ? '/more' : undefined} title={t('snaps.title')} />
      <div className="notes-page" data-snaps>
        <NotesChat
          orderId={SNAPS}
          notes={notes}
          editable
          composer={
            <div className="snaps-bar">
              <input ref={camera} type="file" accept="image/*,video/*" capture="environment" hidden onChange={(e) => void keep(e)} data-snaps-camera />
              <input ref={gallery} type="file" accept="image/*,video/*" multiple hidden onChange={(e) => void keep(e)} data-snaps-gallery />
              <Button size="md" radius="xl" variant="default" className="glass" leftSection={<IconPhoto size={20} />} onClick={() => gallery.current?.click()} disabled={busy}>
                {t('snaps.gallery')}
              </Button>
              <Button size="md" radius="xl" leftSection={<IconCamera size={20} />} onClick={() => camera.current?.click()} loading={busy}>
                {t('snaps.shoot')}
              </Button>
            </div>
          }
        />
      </div>
    </>
  );
}
