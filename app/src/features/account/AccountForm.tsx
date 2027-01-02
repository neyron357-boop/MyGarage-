import { Button, PasswordInput, SegmentedControl, Stack, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { COUNTRIES, type Country } from '../../domain/countries';
import { garageNamed } from '../../product';
import { codeFor, joinDevice, joinGarage, registerGarage, signIn, type Choice, type CodeFor } from '../../services/sync/account';
import type { Pairing } from '../../services/sync/engine';
import { List, ListRow } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { deviceName, useAccountError } from './words';

export type AccountMode = 'login' | 'code' | 'new';
export interface GarageSaid {
  name: string;
  country?: Country;
}

/**
 * In to the commercial server (services/sync/account.ts): by a login, by a code — an invitation or one's own next device —, or with a
 * garage of one's own where the server takes new ones. What it means for what is on this device is the caller's (`onIn`). A password is
 * sent and forgotten: it is kept nowhere.
 */
export function AccountForm({ address, signup, start, login: known, garage, onIn }: { address: string; signup: boolean; start?: AccountMode; /** Signing in again: whose it was. */ login?: string; /** Said at the first step already. */ garage?: GarageSaid; onIn: (p: Pairing, made?: GarageSaid) => void | Promise<void> }) {
  const { t } = useTranslation();
  const errorText = useAccountError();
  const [asked, setMode] = useState<AccountMode>(start ?? 'login');
  // (whether new garages are taken may be heard a moment later)
  const mode: AccountMode = asked === 'new' && !signup ? 'login' : asked;
  const [login, setLogin] = useState(known ?? '');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [whose, setWhose] = useState<CodeFor>();
  const [choose, setChoose] = useState<Choice[]>();
  // The garage named here already says its name itself.
  const named = !!garage && garageNamed(garage.name) && !!garage.country;
  const [typedName, setGarageName] = useState('');
  const [picked, setCountry] = useState<Country>();
  const garageName = named ? garage.name : typedName;
  const country = named ? garage.country : picked;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async (fn: () => Promise<Pairing | undefined>, made?: GarageSaid) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const p = await fn();
      if (p) {
        haptic('success');
        setPassword('');
        await onIn(p, made);
      }
    } catch (e) {
      haptic('error');
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const device = deviceName();
  const enter = (id?: string) =>
    go(async () => {
      const r = await signIn(address, { login: login.trim(), password, device, ...(id ? { garage: id } : {}) });
      if ('pairing' in r) return r.pairing;
      setChoose(r.choose);
      return undefined;
    });
  const byCode = () =>
    go(async () => {
      if (whose?.kind === 'member') return joinGarage(address, { code, name: name.trim(), login: login.trim(), password, device });
      const c = await codeFor(address, code);
      if (c.kind === 'device') return joinDevice(address, code, device);
      setWhose(c);
      return undefined;
    });
  const make = () => {
    const said = { name: garageName.trim(), country };
    return go(() => registerGarage(address, { garageName: said.name, country: country!, name: name.trim(), login: login.trim(), password, device }), said);
  };

  if (choose)
    return (
      <Stack gap="md">
        <List>
          {choose.map((g) => (
            <ListRow key={g.id} title={<span data-garage-pick={g.id}>{g.name}</span>} subtitle={t(`account.role.${g.role}`)} chevron onClick={() => void enter(g.id)} />
          ))}
        </List>
        {error && <Said error={error} />}
      </Stack>
    );

  const full = login.trim().length >= 3 && !!password;
  const person = full && password.length >= 8 && !!name.trim();
  const digits = code.replace(/\D/g, '').length;
  const ready = mode === 'login' ? full : mode === 'code' ? digits >= 10 && (whose ? person : true) : person && garageNamed(garageName) && !!country;
  const fresh = mode === 'new' || (mode === 'code' && !!whose);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) void (mode === 'login' ? enter() : mode === 'code' ? byCode() : make());
      }}
    >
      <Stack gap="md">
        {!whose && (
          <SegmentedControl
            fullWidth
            value={mode}
            onChange={(v) => (setMode(v as AccountMode), setError(''))}
            data={(['login', 'code', ...(signup ? ['new'] : [])] as AccountMode[]).map((m) => ({ value: m, label: t(`account.by.${m}`) }))}
            data-account-mode
          />
        )}
        {mode === 'code' &&
          (whose ? (
            <div data-code-for>
              <Text fw={600}>{whose.garage}</Text>
              {whose.role && (
                <Text size="sm" c="dimmed">
                  {t(`account.role.${whose.role}`)}
                </Text>
              )}
            </div>
          ) : (
            <TextInput label={t('account.code')} placeholder="0000 0000 0000" value={code} onChange={(e) => setCode(e.currentTarget.value.replace(/[^\d\s-]/g, '').slice(0, 24))} inputMode="numeric" autoComplete="one-time-code" data-account-code />
          ))}
        {mode === 'new' && !named && (
          <>
            <TextInput label={t('start.askName')} value={garageName} onChange={(e) => setGarageName(e.currentTarget.value)} autoComplete="organization" data-account-garage />
            <div className="garage-step-countries" role="radiogroup" aria-label={t('start.country')}>
              {COUNTRIES.map((c) => (
                <button key={c} type="button" role="radio" aria-checked={country === c} className="chip" data-active={country === c} data-account-country={c} onClick={() => (haptic('selection'), setCountry(c))}>
                  {t(`start.countries.${c}`)}
                </button>
              ))}
            </div>
          </>
        )}
        {fresh && <TextInput label={t('account.name')} value={name} onChange={(e) => setName(e.currentTarget.value)} autoComplete="name" data-account-name />}
        {(mode === 'login' || fresh) && (
          <>
            <TextInput label={t('account.login')} value={login} onChange={(e) => setLogin(e.currentTarget.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="email" data-account-login />
            <PasswordInput
              label={t('account.password')}
              value={password}
              onChange={(e) => setPassword(e.currentTarget.value)}
              autoComplete={fresh ? 'new-password' : 'current-password'}
              description={fresh ? t('account.passwordRule') : undefined}
              data-account-password
            />
          </>
        )}
        {error && <Said error={error} />}
        <Button type="submit" size="lg" loading={busy} disabled={!ready} data-account-go>
          {t(mode === 'new' ? 'account.make' : mode === 'code' && !whose ? 'account.next' : 'account.signIn')}
        </Button>
      </Stack>
    </form>
  );
}

const Said = ({ error }: { error: string }) => (
  <Text c="red" size="sm" role="alert" data-account-error>
    {error}
  </Text>
);
