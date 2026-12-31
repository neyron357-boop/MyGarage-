import { Box, Image, Text } from '@mantine/core';
import { IconArchive, IconListNumbers, IconBattery2, IconFolder,
  IconStethoscope, IconBell, IconCamera, IconBrandWhatsapp, IconCalendarCheck, IconChecklist, IconCash, IconChartBar, IconChevronDown, IconChevronRight, IconCloudDownload, IconDevices, IconLayoutList, IconPackage, IconPalette, IconSettings, IconShieldCheck, IconTool, IconTruck, IconUsers, type Icon } from '@tabler/icons-react';
import { useState } from 'react';
import { BoardViewSheet } from '../board/BoardViewSheet';
import { Fold } from '../../ui/Fold';
import { haptic, isApple } from '../../ui/haptics';
import { LazySheet } from '../../ui/lazy';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { formatDate, formatDateTime, nowIso } from '../../domain/dates';
import { AppearanceRows } from '../../ui/Appearance';
import { List, ListRow, PageHeader } from '../../ui/components';
import { partsSince } from '../../services/partChecks';
import { usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { getSettings } from '../../services/settings';
import { openTodos } from '../../services/todos';
import { todoCounts } from '../../domain/todos';

import { hintNavigation, useStack } from '../../ui/stack';
import { queueCount } from '../board/boardFresh';
import { WaCount } from '../../ui/WaCount';
import { waTab } from '../../ui/tabBar';
import { useBackupAge } from '../../ui/device';
import { SetupChecklist } from '../board/BoardNotices';
import { CamButtonSheet, useCamButton } from './CamButtonSheet';
import { TransferSheet } from './Transfer';

/** Row icons on squircles of the iOS palette (iOS Settings). */
const LINKS: { to: string; icon: Icon; label: string; color: string }[] = [
  // v1.64: the day's things to do — what WhatsApp's messages ask, and one's own
  { to: '/todo/all', icon: IconChecklist, label: 'todo.all', color: 'teal' },
  // v1.145 (№10): the queue of cars to finish and the archive — they were chips of the board
  { to: '/?list=queue', icon: IconListNumbers, label: 'more.queue', color: 'indigo' },
  { to: '/?list=archive', icon: IconArchive, label: 'more.archive', color: 'gray' },
  // (v1.108: «Заметки» and «Снимки» are gone from here — the owner's notes №113–№114, «удалить! не пользуюсь». What was written in the
  // garage's notes is kept: on a PC, Ctrl K.)
  // The garage's WhatsApp (v0.78) — green, as the app itself.
  { to: '/whatsapp', icon: IconBrandWhatsapp, label: 'nav.whatsapp', color: 'green' },
  { to: '/customers', icon: IconUsers, label: 'nav.customers', color: 'blue' },
  // v1.16: the cars' regular services due — the companies told before it is time
  { to: '/service', icon: IconCalendarCheck, label: 'service.title', color: 'teal' },
  // v1.75: the batteries' warranty cards — found by the plate, the code, the customer
  { to: '/warranties', icon: IconBattery2, label: 'warranty.title', color: 'lime' },
  // v1.101: the customers' documents — a passing, an insurance, a registration… found by plate, name, phone
  { to: '/docs', icon: IconFolder, label: 'docs.title', color: 'yellow' },
  // v1.102: the LAUNCH scanner's diagnostics — found by VIN, plate, code
  { to: '/diagnostics', icon: IconStethoscope, label: 'scan.title', color: 'red' },
  { to: '/parts', icon: IconPackage, label: 'nav.parts', color: 'orange' },
  { to: '/parts?tab=suppliers', icon: IconTruck, label: 'nav.suppliers', color: 'cyan' },
  // v1.133: the head's figures of the parts' confirmations (while the garage's server keeps them)
  { to: '/parts/checks', icon: IconChartBar, label: 'pc.statsTitle', color: 'orange' },
  { to: '/money', icon: IconCash, label: 'nav.money', color: 'green' },
  // What the phone is notified of, and the manager's own reminders (v0.74) — red, as the iPhone's Notifications.
  { to: '/notify', icon: IconBell, label: 'notify.title', color: 'red' },
  { to: '/settings', icon: IconSettings, label: 'nav.settings', color: 'gray' },
];

// Symbols on squircles take the bright iOS shade (the deep "filled" one is for white words on buttons).
const tint = (color: string) => ({ background: `var(--mantine-color-${color}-6)` });

/** The garage itself on top, like the account card of the iPhone's Settings: its logo and name, a tap to its details. */
function GarageCard() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const settings = useScreenLiveQuery(() => getSettings(), []);
  if (!settings) return null;
  return (
    <button type="button" className="garage-card tap" data-route={'/settings'} onClick={() => navigate('/settings')}>
      <span className="garage-logo">
        {settings.logoDataUrl ? <Image src={settings.logoDataUrl} alt="" fit="contain" w={52} h={52} /> : <IconTool size={28} stroke={1.8} aria-hidden />}
      </span>
      <span className="garage-name">
        <span>{settings.name || 'MyGarage'}</span>
        <span className="garage-sub">{t('nav.settings')}</span>
      </span>
      <IconChevronRight size={20} className="garage-chevron" aria-hidden />
    </button>
  );
}

/** What a phone's bar has already is not said again here (v1.108): the money, the chats. */
const inBar = (to: string) => to === '/money' || (to === '/whatsapp' && waTab());
/** The board's own lists (v1.145) — a phone's: a PC's board has them in its bar. */
const ofBoard = (to: string) => to.startsWith('/?');

export function MorePage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const phone = usePhone();
  const backup = useBackupAge();
  const [transfer, setTransfer] = useState(false);
  // v1.121: the camera from the iPhone's Lock Screen — an iPhone's own row.
  const [cam, setCam] = useState(false);
  const camOn = useCamButton();
  // v1.108 (note №115: «спрятать под раскрывающийся список»): the look of the app — one row, unfolded by a tap.
  const [look, setLook] = useState(false);
  // …and the board's: which lists it has, their order, the cards' size (it was at the foot of «Фильтры»).
  const [view, setView] = useState(false);
  const checks = useScreenLiveQuery(() => partsSince(), []);
  const queued = useScreenLiveQuery(() => (phone ? queueCount() : 0), [phone]);
  const stack = useStack();
  const go = (to: string) => {
    // «Ещё» opened from another tab: the board comes as its tab, not over it.
    if (ofBoard(to) && stack?.previous?.pathname !== '/') hintNavigation('tab');
    navigate(to);
  };
  const todo = useScreenLiveQuery(async () => todoCounts(await openTodos(), nowIso()).due, []);
  return (
    <>
      {/* v1.108 (note №109): opened from the bar of the tabs' own screens — «‹» back to it. */}
      <PageHeader title={t('nav.more')} back={phone ? '/' : undefined} />
      <GarageCard />
      <SetupChecklist compact />
      <List>
        {LINKS.filter((l) => !(phone ? inBar(l.to) : ofBoard(l.to)) && (l.to !== '/parts/checks' || checks)).map((l) => (
          <ListRow
            key={l.to}
            left={
              <span className="row-icon" style={tint(l.color)}>
                <l.icon size={19} stroke={2} />
              </span>
            }
            title={t(l.label)}
            right={
              (l.to === '/todo/all' && todo) || (l.to === '/?list=queue' && queued) ? (
                <Text c="dimmed" className="tnum" aria-hidden>
                  {l.to === '/todo/all' ? todo : queued}
                </Text>
              ) : l.to === '/whatsapp' ? (
                // WhatsApp messages waiting to be read (v0.78) — drawn by itself (v0.80.2).
                <WaCount className="wa-badge" />
              ) : undefined
            }
            data-route={l.to} onClick={() => go(l.to)}
            chevron
          />
        ))}
      </List>
      <Box mt="lg">
        <List>
          <ListRow
            left={
              <span className="row-icon" style={tint(backup.due ? 'orange' : 'green')}>
                {backup.due ? <IconCloudDownload size={19} stroke={2} /> : <IconShieldCheck size={19} stroke={2} />}
              </span>
            }
            title={t('more.localTitle')}
            subtitle={backup.at ? t('settings.lastBackup', { date: formatDateTime(backup.at) }) : t('backupReminder.never')}
            data-route={'/settings?tab=data'} onClick={() => navigate('/settings?tab=data')}
            chevron
          />
          {/* (v1.108: the chats are in the bar — their setup is here, it was in their own «⋯») */}
          {phone && inBar('/whatsapp') && (
            <ListRow
              left={
                <span className="row-icon" style={tint('green')}>
                  <IconBrandWhatsapp size={19} stroke={2} />
                </span>
              }
              title={<span data-wa-setup-btn>{t('more.waSetup')}</span>}
              data-route="/whatsapp/setup"
              onClick={() => navigate('/whatsapp/setup')}
              chevron
            />
          )}
          <ListRow
            left={
              <span className="row-icon" style={tint('cyan')}>
                <IconDevices size={19} stroke={2} />
              </span>
            }
            title={t('transfer.row')}
            onClick={() => setTransfer(true)}
            chevron
          />
          {phone && isApple() && (
            <ListRow
              left={
                <span className="row-icon" style={tint('gray')}>
                  <IconCamera size={19} stroke={2} />
                </span>
              }
              title={<span data-more-cam>{t('camButton.title')}</span>}
              right={camOn ? <Text c="dimmed">{t('camButton.on')}</Text> : undefined}
              onClick={() => setCam(true)}
              chevron
            />
          )}
        </List>
      </Box>
      <TransferSheet opened={transfer} onClose={() => setTransfer(false)} />
      <CamButtonSheet opened={cam} onClose={() => setCam(false)} />
      <Box mt="lg" className="more-look" data-open={look || undefined}>
        <List>
          {phone && (
            <ListRow
              left={
                <span className="row-icon" style={tint('gray')}>
                  <IconLayoutList size={19} stroke={2} />
                </span>
              }
              title={<span data-more-board>{t('more.boardView')}</span>}
              onClick={() => setView(true)}
              chevron
            />
          )}
          <ListRow
            left={
              <span className="row-icon" style={tint('indigo')}>
                <IconPalette size={19} stroke={2} />
              </span>
            }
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
      </Box>
      <LazySheet opened={view}>{(o) => <BoardViewSheet opened={o} onClose={() => setView(false)} />}</LazySheet>
      <Text size="xs" c="dimmed" ta="center" mt="xl" className="tnum selectable">
        MyGarage {__APP_VERSION__} · {formatDate(__BUILD_DATE__)}
      </Text>
    </>
  );
}
