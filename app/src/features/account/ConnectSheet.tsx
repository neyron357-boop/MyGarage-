import { Button, Modal, Stack, Text, TextInput } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Country } from '../../domain/countries';
import { SERVER } from '../../server';
import { createGarage } from '../../services/firstStart';
import { enter, originalsAway, serverInfo, wayOf } from '../../services/sync/account';
import { parseAddress, SyncError } from '../../services/sync/api';
import { cancelPairing, finishPairing, pairDevice, type Pairing } from '../../services/sync/engine';
import { syncConfig } from '../../services/sync/config';
import { accountNow } from '../../services/sync/identity';
import { ConfirmModal } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useSettings } from '../../ui/hooks';
import { AccountForm, type AccountMode, type GarageSaid } from './AccountForm';
import { deviceName, isMobileDevice } from './words';

/** What answers at the address: looked at a moment after it is typed; the address the build says — at once, again until it answers. */
function useServer(address: string): { cloud: boolean; signup: boolean } | undefined {
  const { url } = parseAddress(address);
  const [said, setSaid] = useState<{ url: string; cloud: boolean; signup: boolean }>();
  useEffect(() => {
    if (!url) return undefined;
    let alive = true;
    let timer = 0;
    const look = () =>
      void serverInfo(url).then(
        (r) => alive && setSaid({ url, ...r }),
        () => alive && url === SERVER && (timer = window.setTimeout(look, 4000)),
      );
    timer = window.setTimeout(look, url === SERVER ? 0 : 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [url]);
  // (the build's own address is the commercial server's, heard from it yet or not)
  return said && said.url === url ? said : url && url === SERVER ? { cloud: true, signup: false } : undefined;
}

type Ask = { kind: 'take'; main: boolean } | { kind: 'other'; unsent: number } | { kind: 'files'; how: 'send' | 'main'; count: number };

/**
 * This device and a server: the commercial one (signing in, a code, a new garage — AccountForm) or a garage's own (its address and the
 * six digits its page shows). Nothing is synced before the choice; two garages' data are never together on a device
 * (services/sync/account.ts `wayOf`): what has not gone yet is asked about, with how much it is.
 */
export function PairSheet({ opened, onClose, start, garage }: { opened: boolean; onClose: () => void; start?: AccountMode; /** The first step's words: the garage is made with them. */ garage?: GarageSaid & { phone: string } }) {
  const { t } = useTranslation();
  const settings = useSettings();
  const was = accountNow();
  const [address, setAddress] = useState(() => SERVER || (syncConfig()?.cloud ? syncConfig()!.url : ''));
  const server = useServer(address);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [ask, setAsk] = useState<Ask | null>(null);
  // In, the choice not made: kept here, not in state — a sheet closing after the choice must not see it as cancelled.
  const pending = useRef<Pairing | null>(null);
  const name = deviceName();

  const finish = (how: 'same' | 'send' | 'main' | 'take') => {
    const p = pending.current;
    pending.current = null;
    setAsk(null);
    onClose();
    if (!p) return;
    // A garage's own server, and a base that is nobody else's: as ever.
    void (!p.account && !accountNow() && how !== 'same' ? finishPairing(p, how) : enter(p, how));
  };
  /** This device's own work goes to a garage's new server: what of it is on its old one alone cannot — said before it is left behind. */
  const give = async (how: 'send' | 'main') => {
    const count = pending.current?.account ? await originalsAway() : 0;
    if (count) setAsk({ kind: 'files', how, count });
    else finish(how);
  };
  /** In: what it means for what is here. */
  const settle = async (p: Pairing, made?: GarageSaid) => {
    pending.current = p;
    if (!p.account && !accountNow()) {
      // An empty server: this device's data goes there (a phone's becomes the garage's — the main one).
      if (!p.server) return finish(isMobileDevice(name) && p.local ? 'main' : 'send');
      if (!p.local) return finish('take');
      // The same app connected again: it stays what it was; its data and the garage's are put together.
      if (p.rejoined) return finish('send');
      return setAsk({ kind: 'take', main: isMobileDevice(name) && !p.main });
    }
    const way = await wayOf(p, isMobileDevice(name));
    if (way.how === 'ask') return setAsk({ kind: 'take', main: way.main });
    if (way.how === 'send') {
      if (made && garage?.country) await createGarage({ name: garage.name, country: garage.country, phone: garage.phone });
      return give('send');
    }
    if (way.how !== 'other') return finish(way.how);
    return way.unsent ? setAsk({ kind: 'other', unsent: way.unsent }) : finish('take');
  };
  const cancel = () => {
    // Closed without a choice: not connected (nothing was sent), the server forgets this device.
    if (pending.current) cancelPairing(pending.current);
    pending.current = null;
    setAsk(null);
    onClose();
  };
  const errorText = (e: unknown) => {
    const s = e instanceof SyncError ? e : null;
    if (s?.message === 'address') return t('sync.err.address');
    if (s?.message === 'code') return t('sync.err.code');
    if (s?.status === 403) return t('sync.err.wrongCode');
    if (s?.status === 429) return t('sync.err.tooMany');
    if (s?.status === 426) return t('sync.err.update');
    if (s?.status === 0) return t('sync.err.offline');
    return t('sync.err.other', { message: (e as Error)?.message ?? String(e) });
  };
  const pair = async () => {
    setBusy(true);
    setError('');
    try {
      const p = await pairDevice(address, code, name);
      haptic('success');
      await settle(p);
    } catch (e) {
      haptic('error');
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const main = ask?.kind === 'take' && ask.main;
  return (
    <>
      <Modal opened={opened && !ask} onClose={onClose} title={t(server?.cloud ? 'account.title' : 'sync.connect')}>
        <Stack gap="md">
          {!SERVER && (
            <TextInput
              label={t('sync.address')}
              placeholder="https://….ts.net"
              value={address}
              onChange={(e) => {
                const v = e.currentTarget.value;
                setAddress(v);
                // The server page's link carries its code: both fields at once.
                const c = parseAddress(v).code;
                if (c) setCode(c);
              }}
              autoCapitalize="none"
              autoCorrect="off"
              inputMode="url"
            />
          )}
          {server?.cloud ? (
            <AccountForm
              address={address}
              signup={server.signup}
              start={start}
              login={was?.login}
              garage={garage ?? (settings?.name ? { name: settings.name, country: settings.country as Country | undefined } : undefined)}
              onIn={settle}
            />
          ) : (
            <>
              <TextInput label={t('sync.code')} placeholder="000000" value={code} onChange={(e) => setCode(e.currentTarget.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" />
              {error && (
                <Text c="red" size="sm">
                  {error}
                </Text>
              )}
              <Button size="lg" loading={busy} disabled={!address.trim() || code.length !== 6} onClick={() => void pair()}>
                {t('sync.connect')}
              </Button>
            </>
          )}
        </Stack>
      </Modal>
      <ConfirmModal
        opened={ask?.kind === 'take'}
        onClose={cancel}
        title={t('sync.takeTitle')}
        confirmLabel={main ? t('sync.mainAsk') : t('sync.take')}
        color={main ? undefined : 'red'}
        secondary={
          main
            ? {
                label: t('sync.take'),
                color: 'red',
                onClick: async () => {
                  finish('take');
                  return true;
                },
              }
            : undefined
        }
        onConfirm={async () => {
          if (main) await give('main');
          else finish('take');
          return true;
        }}
      >
        <Text size="sm">{main ? t('sync.mainText') : t('sync.takeText')}</Text>
      </ConfirmModal>
      <ConfirmModal
        opened={ask?.kind === 'other'}
        onClose={cancel}
        title={t('account.otherTitle')}
        confirmLabel={t('account.otherGo')}
        color="red"
        onConfirm={async () => {
          finish('take');
          return true;
        }}
      >
        <Text size="sm" data-account-unsent>
          {t('account.otherText', { garage: was?.garageName ?? '', count: ask?.kind === 'other' ? ask.unsent : 0 })}
        </Text>
      </ConfirmModal>
      <ConfirmModal
        opened={ask?.kind === 'files'}
        onClose={cancel}
        title={t('account.filesTitle')}
        confirmLabel={t('account.filesGo')}
        color="red"
        onConfirm={async () => {
          if (ask?.kind === 'files') finish(ask.how);
          return true;
        }}
      >
        <Text size="sm" data-account-files>
          {t('account.filesText', { count: ask?.kind === 'files' ? ask.count : 0 })}
        </Text>
      </ConfirmModal>
    </>
  );
}
