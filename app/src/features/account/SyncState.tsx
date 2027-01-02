import { Button, Text } from '@mantine/core';
import { IconCloudOff, IconCloudPause, IconRefresh } from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dayShort, formatDateTime } from '../../domain/dates';
import { setSyncState, useSync } from '../../services/sync/config';
import { syncNow } from '../../services/sync/engine';
import { FormRow, Tip } from '../../ui/components';
import { LazySheet } from '../../ui/lazy';
import { PairSheet } from './ConnectSheet';
import { SERVER } from '../../server';

/**
 * What only a person can put right of the commercial server's connection: signed out, the garage suspended; `alone` — the build has its
 * server and this garage is on this device only. Nothing — undefined.
 */
function useTrouble(): 'again' | 'suspended' | 'alone' | undefined {
  const { config, state } = useSync();
  if (!config && SERVER) return 'alone';
  if (!config?.cloud) return undefined;
  return state.lastError === 'revoked' ? 'again' : state.suspended ? 'suspended' : undefined;
}

/** «Войдите снова» / «Мастерская приостановлена» — on the first screen and in Settings, with how much waits. Said once: a line, no toasts. */
export function AccountNotice() {
  const { t } = useTranslation();
  const { state } = useSync();
  const trouble = useTrouble();
  const [open, setOpen] = useState(false);
  return (
    <>
      {trouble && (
        <div data-account-notice={trouble}>
          <Tip
            icon={trouble === 'suspended' ? IconCloudPause : IconCloudOff}
            color={trouble === 'suspended' ? 'gray' : 'orange'}
            title={t(`account.${trouble}`)}
            actions={
              trouble !== 'suspended' ? (
                <Button size="sm" onClick={() => setOpen(true)} data-account-again>
                  {t(trouble === 'alone' ? 'account.toServer' : 'account.signIn')}
                </Button>
              ) : undefined
            }
          >
            {state.pending && trouble !== 'alone' ? t('sync.pending', { count: state.pending }) : undefined}
          </Tip>
        </div>
      )}
      <LazySheet opened={open}>{(o) => <PairSheet opened={o} start={trouble === 'alone' ? 'new' : undefined} onClose={() => setOpen(false)} />}</LazySheet>
    </>
  );
}

/** How syncing stands, a row of a group; `now` — asked at once. */
export function SyncRow() {
  const { t } = useTranslation();
  const { state } = useSync();
  const trouble = useTrouble();
  const last = state.lastAt ? dayShort(state.lastAt) : undefined;
  const when = !state.lastAt ? t('sync.never') : last?.word ? `${t(`common.${last.word}`)} ${formatDateTime(state.lastAt).slice(11)}` : formatDateTime(state.lastAt);
  const status = trouble ? t(`account.${trouble}`) : state.live ? t('sync.live') : state.busy ? t('sync.syncing') : when;
  return (
    <FormRow label={t('sync.status')}>
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
        <Text size="sm" ta="right" c={trouble ? 'orange' : state.live ? 'green' : 'dimmed'} data-sync-status>
          {status}
        </Text>
        {trouble !== 'again' && (
          <Button size="compact-sm" variant="light" leftSection={<IconRefresh size={15} />} disabled={state.busy} onClick={() => void syncNow()}>
            {t('sync.now')}
          </Button>
        )}
      </span>
    </FormRow>
  );
}

/** A mechanic's change the server did not take: put back as it was there, said once (sync/engine.ts `putBack`). */
export function RefusedSaid() {
  const { t } = useTranslation();
  const { state } = useSync();
  useEffect(() => {
    if (!state.refused) return;
    setSyncState({ refused: undefined });
    notifications.show({ color: 'orange', message: t('account.refused') });
  }, [state.refused, t]);
  return null;
}
