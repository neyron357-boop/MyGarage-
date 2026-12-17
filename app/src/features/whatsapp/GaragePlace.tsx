import { Button, Checkbox, Modal, Textarea } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconMapPin, IconSettings } from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { placeLinks, placeMessage, pointIn } from '../../domain/garagePlace';
import type { Lang } from '../../domain/types';
import { tFor } from '../../i18n';
import { sendWaFile, sendWaPlace, sendWaText } from '../../services/whatsapp';
import { EmptyState } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useErrorText, useSettings } from '../../ui/hooks';

/** A data URL as a file to send. */
async function photoFile(dataUrl: string): Promise<File> {
  const blob = await (await fetch(dataUrl)).blob();
  return new File([blob], 'garage.jpg', { type: blob.type || 'image/jpeg' });
}

/**
 * The garage's place, sent from a chat (v1.93: «/» in the field): its photo with the words under it — the name, the address, the
 * landmarks, the four maps' links, the phone — and WhatsApp's own pin. Seen and changed before it goes; nothing goes without «Отправить».
 * The place is the one in the settings, never where the phone is.
 */
export function GaragePlaceSheet({ chatId, to, opened, onClose }: { chatId: string; to: string; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const navigate = useNavigate();
  const settings = useSettings();
  // A customer's messages go in English (the documents' language), unless the manager picks Russian.
  const [lang, setLang] = useState<Lang>('en');
  const place = settings?.place;
  const point = place?.point ?? pointIn(settings?.googleMapsUrl);
  const links = useMemo(() => placeLinks(point, { name: settings?.name, maps: settings?.googleMapsUrl }), [point, settings?.name, settings?.googleMapsUrl]);
  const made = useMemo(() => {
    if (!settings) return '';
    const w = tFor(lang);
    return placeMessage({ name: settings.name, address: settings.address, landmarks: place?.landmarks, phone: settings.phone }, links, { title: w('wa.place.title'), landmarks: w('wa.place.landmarks'), phone: w('wa.place.phone') });
  }, [settings, lang, links, place?.landmarks]);
  const [text, setText] = useState(made);
  useEffect(() => setText(made), [made]);
  const [withPhoto, setWithPhoto] = useState(true);
  const [withPin, setWithPin] = useState(true);
  const known = !!settings && (!!point || !!settings.googleMapsUrl?.trim() || !!settings.address?.trim());
  const send = async () => {
    const words = text.trim();
    if (!words) return;
    haptic('light');
    onClose();
    try {
      const first = place?.photo && withPhoto ? sendWaFile(chatId, await photoFile(place.photo), { name: 'garage.jpg', caption: words, queue: true }) : sendWaText(chatId, words, undefined, { queue: true });
      if (point && withPin) {
        await first;
        await sendWaPlace(chatId, { lat: point.lat, lng: point.lng, name: settings?.name, address: settings?.address, url: links.google });
      } else await first;
    } catch (e) {
      notifications.show({ color: 'red', message: errorText(e) });
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} title={t('wa.place.sheet', { name: to })} data-wa-place>
      {!settings ? null : !known ? (
        <EmptyState
          icon={IconMapPin}
          title={t('wa.place.none')}
          action={
            <Button
              variant="light"
              leftSection={<IconSettings size={18} />}
              onClick={() => {
                onClose();
                navigate('/settings');
              }}
            >
              {t('wa.place.toSettings')}
            </Button>
          }
        />
      ) : (
        <div className="wa-place-send">
          {place?.photo && withPhoto && <img className="wa-place-photo" src={place.photo} alt="" />}
          <div className="chip-row" role="radiogroup" aria-label={t('wa.place.lang')}>
            {(['en', 'ru'] as Lang[]).map((l) => (
              <button key={l} type="button" role="radio" aria-checked={lang === l} className="chip tap" data-active={lang === l} onClick={() => setLang(l)} data-wa-place-lang={l}>
                {l === 'en' ? 'English' : 'Русский'}
              </button>
            ))}
          </div>
          <Textarea value={text} onChange={(e) => setText(e.currentTarget.value)} autosize minRows={6} maxRows={14} aria-label={t('wa.place.words')} data-wa-place-text />
          {place?.photo && <Checkbox label={t('wa.place.withPhoto')} checked={withPhoto} onChange={(e) => setWithPhoto(e.currentTarget.checked)} />}
          {point && <Checkbox label={t('wa.place.withPin')} checked={withPin} onChange={(e) => setWithPin(e.currentTarget.checked)} data-wa-place-pin />}
          <Button fullWidth size="md" onClick={() => void send()} disabled={!text.trim()} leftSection={<IconMapPin size={18} />} data-wa-place-send>
            {t('wa.place.send')}
          </Button>
        </div>
      )}
    </Modal>
  );
}
