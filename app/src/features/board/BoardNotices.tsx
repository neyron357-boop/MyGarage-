import { ActionIcon, Box, Button, Group, Progress, Text, ThemeIcon, UnstyledButton } from '@mantine/core';
import { IconBellOff, IconBuildingStore, IconCheck, IconChevronDown, IconDeviceMobile, IconListCheck, IconLockOpen, IconUsers, IconX, type Icon } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { db } from '../../db/db';
import { notifyOf } from '../../domain/notify';
import type { Settings } from '../../domain/types';
import { enablePush, usePush } from '../../services/push';
import { PLACEHOLDER_STAFF } from '../../services/seed';
import { Tip } from '../../ui/components';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { useAction, useSettings } from '../../ui/hooks';
import { insecureContext } from '../../ui/device';
import { useInstall } from '../../ui/pwa';
import { SimpleGrid } from '../../ui/SimpleGrid';
import { garageNamed } from '../../product';

const DISMISS_KEY = 'mygarage.setupDismissed';

function readDismissed() {
  try {
    return localStorage.getItem(DISMISS_KEY) === '1';
  } catch {
    return false;
  }
}

/** As it was when a section was opened from the list it stands on: the list comes back with it, unfolded or not, and at the same place. */
const last: { staffDefault?: boolean; open?: boolean } = {};

/**
 * First-run checklist: what to fill in before the first real customer. Open on an empty garage,
 * folded into one line once there is work on the board. It stands on the list of «Настройки»: a section opened from it is a step
 * inside them (ui/stack.tsx, `inner`) — «‹» comes back to the list.
 */
export function SetupChecklist({ s, compact }: { s: Settings; compact?: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const install = useInstall();
  const staffDefault = useLiveQuery(async () => (last.staffDefault = (await db.employees.toArray()).some((e) => PLACEHOLDER_STAFF.test(e.name))), [], last.staffDefault);
  const [dismissed, setDismissed] = useState(readDismissed);
  const [open, setOpen] = useState(last.open ?? !compact);
  if (staffDefault === undefined || dismissed) return null;
  const items: { key: string; icon: Icon; done: boolean; to?: string; action?: () => void }[] = [
    { key: 'garage', icon: IconBuildingStore, done: garageNamed(s.name) && !!s.phone.trim() && !!s.address.trim(), to: '/settings?tab=business' },
    { key: 'staff', icon: IconUsers, done: !staffDefault, to: '/settings?tab=staff' },
    { key: 'install', icon: IconDeviceMobile, done: install.standalone, to: '/settings?tab=data' },
  ];
  const done = items.filter((i) => i.done).length;
  if (done === items.length) return null;
  const go = (to: string) => navigate(to, { state: { inner: true } });
  return (
    // Laid out like a tip (iOS TipKit): symbol, title, message with the progress; the header folds it.
    <Box className="tip surface rise-enter" pb="md">
      <div className="tip-main" style={{ paddingBottom: open ? 10 : 0 }}>
        <span className="tip-icon" style={{ color: 'var(--mantine-color-cobalt-6)' }} aria-hidden>
          <IconListCheck size={30} stroke={1.6} />
        </span>
        <UnstyledButton className="tip-text" style={{ textAlign: 'left' }} onClick={() => setOpen((last.open = !open))} aria-expanded={open}>
          <div className="tip-title">{t('setup.title')}</div>
          <Group gap={4} wrap="nowrap" className="tip-body" align="center">
            <span style={{ minWidth: 0 }}>{t('setup.hint', { done, total: items.length })}</span>
            <IconChevronDown size={16} stroke={2.4} style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform 240ms var(--ease-ios)', flexShrink: 0 }} />
          </Group>
          <Progress value={(done / items.length) * 100} size={5} mt={10} color={done === items.length ? 'green' : 'cobalt'} />
        </UnstyledButton>
        <ActionIcon
          variant="subtle"
          color="gray"
          size={30}
          className="tip-close"
          aria-label={t('common.close')}
          onClick={() => {
            setDismissed(true);
            try {
              localStorage.setItem(DISMISS_KEY, '1');
            } catch {
              // ignore
            }
          }}
        >
          <IconX size={16} stroke={2.4} />
        </ActionIcon>
      </div>
      <Fold open={open}>
      <SimpleGrid cols={{ base: 1, md: 2 }} spacing={0} verticalSpacing={0} className="stagger" ml={42}>
        {items.map((i) => (
          <Group
            key={i.key}
            gap="sm"
            wrap="nowrap"
            py={8}
            className="setup-row"
            data-done={i.done}
            role="button"
            tabIndex={0}
            onClick={() => (i.action ? i.action() : i.to && go(i.to))}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && i.to && go(i.to)}
          >
            <ThemeIcon size={32} radius="xl" variant={i.done ? 'filled' : 'light'} color={i.done ? 'green' : 'cobalt'}>
              {i.done ? <IconCheck size={17} stroke={3} /> : <i.icon size={17} />}
            </ThemeIcon>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Text size="sm" fw={600} td={i.done ? 'line-through' : undefined} c={i.done ? 'dimmed' : undefined}>
                {t(`setup.${i.key}`)}
              </Text>
              {!i.done && (
                <Text size="xs" c="dimmed" lh={1.35}>
                  {t(`setup.${i.key}Hint`)}
                </Text>
              )}
            </div>
          </Group>
        ))}
      </SimpleGrid>
      </Fold>
    </Box>
  );
}

const PUSH_LATER_KEY = 'mygarage.pushLater';
const PUSH_LATER_DAYS = 30;
const pushLater = () => {
  try {
    return Date.now() - Number(localStorage.getItem(PUSH_LATER_KEY) ?? 0) < PUSH_LATER_DAYS * 86_400_000;
  } catch {
    return false;
  }
};

/**
 * v1.136 (the audit №29: the manager's iPhone and new PC took no notifications for days, and nothing said so): one line on the board
 * while nothing comes to this device — «Включить» asks the phone at once (`enablePush` straight from the tap). Refused in the phone's
 * settings — the way to them. × — not for a month.
 */
export function PushOffLine() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { run } = useAction();
  const p = usePush();
  const s = useSettings();
  const [later, setLater] = useState(pushLater);
  if (!p.offHere || later || !s || !notifyOf(s.notify).on) return null;
  const denied = p.permission === 'denied';
  const enable = () =>
    void run(async () => {
      const now = await enablePush();
      if (now.subscribed) haptic('success');
    });
  return (
    <div className="board-push rise-enter" data-board-push>
      <IconBellOff size={20} stroke={2} aria-hidden />
      <span className="board-push-text">{t('notify.boardOff')}</span>
      {denied ? (
        <Button size="compact-md" variant="light" data-route="/notify" onClick={() => navigate('/notify')}>
          {t('notify.boardHow')}
        </Button>
      ) : (
        <Button size="compact-md" loading={p.busy} onClick={enable} data-board-push-on>
          {t('notify.boardOn')}
        </Button>
      )}
      <ActionIcon
        variant="subtle"
        color="gray"
        size={44}
        aria-label={t('common.close')}
        onClick={() => {
          setLater(true);
          try {
            localStorage.setItem(PUSH_LATER_KEY, String(Date.now()));
          } catch {
            // this run only
          }
        }}
      >
        <IconX size={18} stroke={2.2} />
      </ActionIcon>
    </div>
  );
}

export function InsecureWarning() {
  const { t } = useTranslation();
  if (!insecureContext()) return null;
  return (
    <Tip icon={IconLockOpen} color="yellow" title={t('insecure.title')}>
      {t('insecure.text')}
    </Tip>
  );
}

