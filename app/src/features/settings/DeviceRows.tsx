import { Image, Stack, Text } from '@mantine/core';
import { IconBell, IconBrandWhatsapp, IconCamera, IconChevronDown, IconChevronRight, IconDevices, IconLayoutList, IconPalette, IconTool, type Icon } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { formatDate } from '../../domain/dates';
import type { Settings } from '../../domain/types';
import { camButtonCan } from '../../services/camButton';
import { accountNow } from '../../services/sync/identity';
import { AppearanceRows } from '../../ui/Appearance';
import { List, ListRow } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { haptic, isApple } from '../../ui/haptics';
import { LazySheet } from '../../ui/lazy';
import { waTab } from '../../ui/tabBar';
import { waNever } from '../../services/whatsapp';
import { BoardViewSheet } from '../board/BoardViewSheet';
import { CamButtonSheet, useCamButton } from '../more/CamButtonSheet';
import { TransferSheet } from '../more/Transfer';
import { PRODUCT } from '../../product';
import { ProductSign } from '../../ui/ProductSign';

/*
 * What is set up once (v1.156, the owner's choice №31, option 5): it stood on the screen «Ещё» among the things of every day — the garage
 * itself, the notifications, this device's own rows. Now it is here, on top of a phone's «Настройки»; on a PC — the section «Это
 * устройство» (before — only by the address of «Ещё»).
 */

// Symbols on squircles take the bright iOS shade (the deep "filled" one is for white words on buttons).
const sign = (I: Icon, color: string) => (
  <span className="row-icon" style={{ background: `var(--mantine-color-${color}-6)` }}>
    <I size={19} stroke={2} />
  </span>
);

/** The garage itself on top, like the account card of the iPhone's Settings: its logo and name, a tap to its details («‹» — back to this list). */
export function GarageCard({ s }: { s: Settings }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <button type="button" className="garage-card tap" data-route="/settings?tab=business" onClick={() => navigate('/settings?tab=business', { state: { inner: true } })}>
      <span className="garage-logo">{s.logoDataUrl ? <Image src={s.logoDataUrl} alt="" fit="contain" w={52} h={52} /> : <IconTool size={28} stroke={1.8} aria-hidden />}</span>
      <span className="garage-name">
        <span>{s.name || PRODUCT.name}</span>
        <span className="garage-sub">{t('settings.garageSub')}</span>
      </span>
      <IconChevronRight size={20} className="garage-chevron" aria-hidden />
    </button>
  );
}

/** The notifications and the garage's WhatsApp — screens of their own. */
export function OwnScreenRows() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  return (
    <List>
      <ListRow left={sign(IconBell, 'red')} title={t('notify.title')} data-route="/notify" onClick={() => navigate('/notify')} chevron />
      {/* (the chats are in the bar — here how WhatsApp is set up; no server yet — their screen says what is missing) */}
      {waNever() ? null : waTab() ? (
        <ListRow left={sign(IconBrandWhatsapp, 'green')} title={<span data-wa-setup-btn>{t('more.waSetup')}</span>} data-route="/whatsapp/setup" onClick={() => navigate('/whatsapp/setup')} chevron />
      ) : (
        <ListRow left={sign(IconBrandWhatsapp, 'green')} title={t('nav.whatsapp')} data-route="/whatsapp" onClick={() => navigate('/whatsapp')} chevron />
      )}
    </List>
  );
}

/** Another device: everything here to a file, or from one. */
function TransferRow() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <ListRow left={sign(IconDevices, 'cyan')} title={<span data-device-transfer>{t('transfer.row')}</span>} onClick={() => setOpen(true)} chevron />
      <TransferSheet opened={open} onClose={() => setOpen(false)} />
    </>
  );
}

/** This phone's own rows: the board's look, the camera of the Lock Screen, another device, the look of the app (unfolded in its place). */
export function PhoneDeviceRows() {
  const { t, i18n } = useTranslation();
  // v1.121: the camera from the iPhone's Lock Screen — an iPhone's own row.
  const [cam, setCam] = useState(false);
  const camOn = useCamButton();
  const [view, setView] = useState(false);
  // v1.108 (note №115: «спрятать под раскрывающийся список»): one row, unfolded by a tap.
  const [look, setLook] = useState(false);
  return (
    <div className="more-look" data-open={look || undefined}>
      <div className="group-title settings-group">{t('settings.device')}</div>
      <List>
        <ListRow left={sign(IconLayoutList, 'gray')} title={<span data-more-board>{t('more.boardView')}</span>} onClick={() => setView(true)} chevron />
        {isApple() && camButtonCan() && (
          <ListRow
            left={sign(IconCamera, 'gray')}
            title={<span data-more-cam>{t('camButton.title')}</span>}
            right={camOn ? <Text c="dimmed">{t('camButton.on')}</Text> : undefined}
            onClick={() => setCam(true)}
            chevron
          />
        )}
        {!accountNow() && <TransferRow />}
        <ListRow
          left={sign(IconPalette, 'indigo')}
          title={
            <span data-more-look aria-expanded={look}>
              {t('app.appearance')}
            </span>
          }
          right={
            <Text span c="dimmed" className="more-look-now">
              {i18n.language === 'ru' ? 'Русский' : 'English'}
              <IconChevronDown size={18} stroke={2.2} className="more-look-chev" aria-hidden />
            </Text>
          }
          onClick={() => (haptic('selection'), setLook((x) => !x))}
        />
      </List>
      <Fold open={look}>
        <AppearanceRows bare />
      </Fold>
      <LazySheet opened={view}>{(o) => <BoardViewSheet opened={o} onClose={() => setView(false)} />}</LazySheet>
      <CamButtonSheet opened={cam} onClose={() => setCam(false)} />
    </div>
  );
}

export const AppVersion = () => (
  <Text size="xs" c="dimmed" ta="center" mt="xl" component="div" className="tnum selectable" data-app-version>
    <ProductSign size={34} className="product-about" />
    <div>
      {PRODUCT.name} {__APP_VERSION__} · {formatDate(__BUILD_DATE__)}
    </div>
    <div>{PRODUCT.developer}</div>
  </Text>
);

/** A PC's section «Это устройство». */
export function DeskDeviceTab() {
  return (
    <Stack gap="lg">
      {!accountNow() && (
        <List>
          <TransferRow />
        </List>
      )}
      <AppearanceRows bare />
      <AppVersion />
    </Stack>
  );
}
