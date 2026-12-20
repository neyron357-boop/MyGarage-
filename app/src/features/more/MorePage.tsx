import { Box, Image, Text } from '@mantine/core';
import { IconBattery2, IconFolder,
  IconStethoscope, IconBell, IconBrandWhatsapp, IconCalendarCheck, IconChecklist, IconCash, IconChartBar, IconChevronRight, IconCloudDownload, IconDevices, IconNotes, IconPackage, IconPhotoVideo, IconSettings, IconShieldCheck, IconTool, IconTruck, IconUsers, type Icon } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ZamCorner } from '../zam/ZamCorner';
import { useNavigate } from 'react-router-dom';
import { formatDate, formatDateTime, nowIso } from '../../domain/dates';
import { AppearanceRows } from '../../ui/Appearance';
import { List, ListRow, PageHeader } from '../../ui/components';
import { useScreenLiveQuery } from '../../ui/hooks';
import { getSettings } from '../../services/settings';
import { garageNoteCount } from '../../services/notes';
import { snapCount } from '../../services/snaps';
import { openTodos } from '../../services/todos';
import { todoCounts } from '../../domain/todos';

import { WaCount } from '../../ui/WaCount';
import { useBackupAge } from '../../ui/device';
import { SetupChecklist } from '../board/BoardNotices';
import { TransferSheet } from './Transfer';

/** Row icons on squircles of the iOS palette (iOS Settings). */
const LINKS: { to: string; icon: Icon; label: string; hint: string; color: string }[] = [
  // v1.64: the day's things to do — what WhatsApp's messages ask, and one's own
  { to: '/todo/all', icon: IconChecklist, label: 'todo.all', hint: 'more.notesHint', color: 'teal' },
  // The workshop's own notes (v0.22), yellow as the iPhone's Notes; a job's notes stay on the job.
  { to: '/notes', icon: IconNotes, label: 'notes.title', hint: 'more.notesHint', color: 'yellow' },
  // v1.19.3: the shots of «＋» → «Камера», to pass on
  { to: '/snaps', icon: IconPhotoVideo, label: 'snaps.title', hint: 'more.notesHint', color: 'grape' },
  // The garage's WhatsApp (v0.78) — green, as the app itself.
  { to: '/whatsapp', icon: IconBrandWhatsapp, label: 'nav.whatsapp', hint: 'more.whatsappHint', color: 'green' },
  { to: '/customers', icon: IconUsers, label: 'nav.customers', hint: 'more.customersHint', color: 'blue' },
  // v1.16: the cars' regular services due — the companies told before it is time
  { to: '/service', icon: IconCalendarCheck, label: 'service.title', hint: 'more.serviceHint', color: 'teal' },
  // v1.75: the batteries' warranty cards — found by the plate, the code, the customer
  { to: '/warranties', icon: IconBattery2, label: 'warranty.title', hint: 'more.warrantyHint', color: 'lime' },
  // v1.101: the customers' documents — a passing, an insurance, a registration… found by plate, name, phone
  { to: '/docs', icon: IconFolder, label: 'docs.title', hint: 'more.docsHint', color: 'yellow' },
  // v1.102: the LAUNCH scanner's diagnostics — found by VIN, plate, code
  { to: '/diagnostics', icon: IconStethoscope, label: 'scan.title', hint: 'more.scanHint', color: 'red' },
  { to: '/parts', icon: IconPackage, label: 'nav.parts', hint: 'more.partsHint', color: 'orange' },
  { to: '/parts?tab=suppliers', icon: IconTruck, label: 'nav.suppliers', hint: 'more.suppliersHint', color: 'cyan' },
  { to: '/money', icon: IconCash, label: 'nav.money', hint: 'more.moneyHint', color: 'green' },
  { to: '/reports', icon: IconChartBar, label: 'nav.reports', hint: 'more.reportsHint', color: 'indigo' },
  // What the phone is notified of, and the manager's own reminders (v0.74) — red, as the iPhone's Notifications.
  { to: '/notify', icon: IconBell, label: 'notify.title', hint: 'more.notifyHint', color: 'red' },
  { to: '/settings', icon: IconSettings, label: 'nav.settings', hint: 'more.settingsHint', color: 'gray' },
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

export function MorePage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const backup = useBackupAge();
  const [transfer, setTransfer] = useState(false);
  const noteCount = useScreenLiveQuery(garageNoteCount, []);
  const shots = useScreenLiveQuery(snapCount, []);
  const todo = useScreenLiveQuery(async () => todoCounts(await openTodos(), nowIso()).due, []);
  return (
    <>
      <PageHeader title={t('nav.more')} corner={<ZamCorner />} />
      <GarageCard />
      <SetupChecklist compact />
      <List>
        {LINKS.map((l) => (
          <ListRow
            key={l.to}
            left={
              <span className="row-icon" style={tint(l.color)}>
                <l.icon size={19} stroke={2} />
              </span>
            }
            title={t(l.label)}
            right={
              (l.to === '/notes' && noteCount) || (l.to === '/snaps' && shots) || (l.to === '/todo/all' && todo) ? (
                <Text c="dimmed" className="tnum" aria-hidden>
                  {l.to === '/snaps' ? shots : l.to === '/todo/all' ? todo : noteCount}
                </Text>
              ) : l.to === '/whatsapp' ? (
                // WhatsApp messages waiting to be read (v0.78) — drawn by itself (v0.80.2).
                <WaCount className="wa-badge" />
              ) : undefined
            }
            data-route={l.to} onClick={() => navigate(l.to)}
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
        </List>
      </Box>
      <TransferSheet opened={transfer} onClose={() => setTransfer(false)} />
      <AppearanceRows />
      <Text size="xs" c="dimmed" ta="center" mt="xl" className="tnum selectable">
        MyGarage {__APP_VERSION__} · {formatDate(__BUILD_DATE__)}
      </Text>
    </>
  );
}
