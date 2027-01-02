import { Button, Modal, PasswordInput, SegmentedControl, Stack, Text, TextInput } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCopy, IconDevices, IconPlus, IconShare2 } from '@tabler/icons-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '../../domain/dates';
import { PRODUCT } from '../../product';
import { team, type CodeMade, type Member, type Role, type TeamDevice } from '../../services/sync/account';
import { useSync } from '../../services/sync/config';
import { accountNow } from '../../services/sync/identity';
import { copyText } from '../../ui/clipboard';
import { ConfirmModal, FormRow, List, ListRow, PersonAvatar, RowGroup } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { SheetFor } from '../../ui/lazy';
import { AccountNotice, SyncRow } from './SyncState';
import { SignOutRow } from './SignOut';
import { useAccountError } from './words';

/*
 * «Команда» (docs/production/server.md, «Роли»): an owner asks anybody in, gives a role, lets go; an admin — mechanics alone; a mechanic
 * sees himself. What is shown is only what the server would do: the rules are its own.
 */
const may = {
  invite: (by: Role): Role[] => (by === 'owner' ? ['mechanic', 'admin', 'owner'] : by === 'admin' ? ['mechanic'] : []),
  remove: (by: Role, m: Member) => !m.you && (by === 'owner' || (by === 'admin' && m.role === 'mechanic')),
};

/** Something asked of the server by a tap: busy, and what it refused — said where it was asked. */
function useAsk() {
  const errorText = useAccountError();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (fn: () => Promise<unknown>): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    setError('');
    try {
      await fn();
      haptic('success');
      return true;
    } catch (e) {
      haptic('error');
      setError(errorText(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { run, busy, error, setError };
}
const Said = ({ error }: { error: string }) =>
  error ? (
    <Text c="red" size="sm" role="alert">
      {error}
    </Text>
  ) : null;

/** A one-time code to hand over: read out, copied, or sent by the phone's own sheet. */
function CodeShown({ code, minutes, what }: CodeMade & { what: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const shown = code.replace(/(\d{4})(?=\d)/g, '$1 ');
  const text = t('account.codeText', { product: PRODUCT.name, what, code: shown, count: minutes, link: location.href.split('#')[0] });
  return (
    <Stack gap="md">
      <Text ta="center" fw={700} fz={28} className="tnum selectable" data-team-code={code}>
        {shown}
      </Text>
      <Text ta="center" size="sm" c="dimmed">
        {t('account.codeFor', { count: minutes })}
      </Text>
      {typeof navigator.share === 'function' && (
        <Button size="lg" leftSection={<IconShare2 size={19} />} onClick={() => void navigator.share({ text }).catch(() => undefined)}>
          {t('account.share')}
        </Button>
      )}
      <Button size="lg" variant="light" leftSection={<IconCopy size={19} />} onClick={async () => setCopied(await copyText(text))} data-team-copy>
        {t(copied ? 'account.copied' : 'account.copy')}
      </Button>
    </Stack>
  );
}

function InviteSheet({ opened, onClose, by }: { opened: boolean; onClose: () => void; by: Role }) {
  const { t } = useTranslation();
  const roles = may.invite(by);
  const [role, setRole] = useState<Role>(roles[0]);
  const [made, setMade] = useState<CodeMade>();
  const { run, busy, error } = useAsk();
  return (
    <Modal opened={opened} onClose={onClose} title={t('account.invite')}>
      {made ? (
        <CodeShown {...made} what={`${accountNow()?.garageName ?? ''} · ${t(`account.role.${role}`)}`} />
      ) : (
        <Stack gap="md">
          {roles.length > 1 ? (
            <SegmentedControl fullWidth value={role} onChange={(v) => setRole(v as Role)} data={roles.map((r) => ({ value: r, label: t(`account.role.${r}`) }))} data-invite-role />
          ) : (
            <Text fw={600}>{t(`account.role.${role}`)}</Text>
          )}
          <Text size="sm" c="dimmed">
            {t(`account.sees.${role}`)}
          </Text>
          <Said error={error} />
          <Button size="lg" loading={busy} onClick={() => void run(async () => setMade(await team.invite(role)))} data-invite-go>
            {t('account.getCode')}
          </Button>
        </Stack>
      )}
    </Modal>
  );
}

function DeviceCodeSheet({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const [made, setMade] = useState<CodeMade>();
  const { run, busy, error } = useAsk();
  return (
    <Modal opened={opened} onClose={onClose} title={t('account.addDevice')}>
      {made ? (
        <CodeShown {...made} what={accountNow()?.garageName ?? ''} />
      ) : (
        <Stack gap="md">
          <Said error={error} />
          <Button size="lg" loading={busy} onClick={() => void run(async () => setMade(await team.deviceCode()))}>
            {t('account.getCode')}
          </Button>
        </Stack>
      )}
    </Modal>
  );
}

/** One of the team: another role (an owner's word alone), or let go — both after a question: his devices are signed out. */
function MemberSheet({ m, by, opened, onClose, onChanged }: { m: Member; by: Role; opened: boolean; onClose: () => void; onChanged: () => void }) {
  const { t } = useTranslation();
  const [role, setRole] = useState<Role>(m.role);
  const [cutting, setCutting] = useState(false);
  const { run, busy, error } = useAsk();
  const done = () => (onClose(), onChanged());
  return (
    <>
      <Modal opened={opened && !cutting} onClose={onClose} title={m.name}>
        <Stack gap="md">
          {by === 'owner' && (
            <>
              <SegmentedControl fullWidth value={role} onChange={(v) => setRole(v as Role)} data={(['mechanic', 'admin', 'owner'] as Role[]).map((r) => ({ value: r, label: t(`account.role.${r}`) }))} data-member-role />
              {role !== m.role && (
                <>
                  <Text size="sm" c="dimmed">
                    {t('account.roleNote')}
                  </Text>
                  <Button size="lg" loading={busy} onClick={async () => (await run(() => team.setRole(m.id, role))) && done()} data-member-save>
                    {t('common.save')}
                  </Button>
                </>
              )}
            </>
          )}
          <Said error={error} />
          {may.remove(by, m) && (
            <Button size="lg" variant="light" color="red" onClick={() => setCutting(true)} data-member-cut>
              {t('account.cut')}
            </Button>
          )}
        </Stack>
      </Modal>
      <ConfirmModal
        opened={cutting}
        onClose={() => setCutting(false)}
        title={t('account.cutTitle', { name: m.name })}
        confirmLabel={t('account.cut')}
        color="red"
        onConfirm={async () => {
          const ok = await run(() => team.revoke(m.id));
          if (ok) done();
          return ok;
        }}
      >
        <Text size="sm">{t('account.cutText')}</Text>
        <Said error={error} />
      </ConfirmModal>
    </>
  );
}

export function PasswordSheet({ opened, onClose, onChanged, login }: { opened: boolean; onClose: () => void; onChanged?: () => void; login?: string }) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [old, setOld] = useState('');
  const [password, setPassword] = useState('');
  const { run, busy, error } = useAsk();
  const ready = password.length >= 8 && (login ? !!old : name.trim().length >= 3);
  return (
    <Modal opened={opened} onClose={onClose} title={t(login ? 'account.newPassword' : 'account.ownLogin')}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!ready || !(await run(() => team.password(login ? { old, password } : { login: name.trim(), password })))) return;
          setOld('');
          setPassword('');
          await team.me().catch(() => undefined);
          onClose();
          onChanged?.();
          notifications.show({ message: t('account.othersOut') });
        }}
      >
        <Stack gap="md">
          {login ? (
            <>
              {/* (for the phone's keeper of passwords: whose it is) */}
              <input type="text" autoComplete="username" value={login} readOnly hidden />
              <PasswordInput label={t('account.oldPassword')} value={old} onChange={(e) => setOld(e.currentTarget.value)} autoComplete="current-password" data-password-old />
            </>
          ) : (
            <TextInput label={t('account.login')} value={name} onChange={(e) => setName(e.currentTarget.value)} autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} inputMode="email" data-own-login />
          )}
          <PasswordInput label={t('account.newPassword')} description={t('account.passwordRule')} value={password} onChange={(e) => setPassword(e.currentTarget.value)} autoComplete="new-password" data-password-new />
          <Said error={error} />
          <Button type="submit" size="lg" loading={busy} disabled={!ready} data-password-go>
            {t('common.save')}
          </Button>
        </Stack>
      </form>
    </Modal>
  );
}

/** Who this is here, his password, syncing, the way out (a mechanic's whole account is this). `children` — rows before the way out. */
export function MyAccount({ children, sync, onChanged }: { children?: ReactNode; sync?: boolean; /** His password is another: his other devices are out. */ onChanged?: () => void }) {
  const { t } = useTranslation();
  // (drawn again when the server told him anew)
  const [, heard] = useState(0);
  const { state } = useSync();
  const [pass, setPass] = useState(false);
  useEffect(() => void team.me().then(() => heard((n) => n + 1), () => undefined), []);
  const a = accountNow();
  if (!a) return null;
  return (
    <>
      <RowGroup title={a.garageName} mt={0} note={sync && state.pending ? t('sync.pending', { count: state.pending }) : undefined}>
        <FormRow label={a.userName}>
          <Text size="sm" c="dimmed" data-my-role={a.role}>
            {t(`account.role.${a.role}`)}
          </Text>
        </FormRow>
        {sync && <SyncRow />}
        <FormRow label={t(a.login ? 'account.password' : 'account.ownLogin')} onClick={() => setPass(true)} chevron>
          <Text size="sm" c="dimmed" truncate>
            {a.login ?? '—'}
          </Text>
        </FormRow>
        {children}
        <SignOutRow />
      </RowGroup>
      <SheetFor value={pass}>{(_, o) => <PasswordSheet opened={o} login={a.login} onChanged={onChanged} onClose={() => (setPass(false), heard((n) => n + 1))} />}</SheetFor>
    </>
  );
}

export function TeamTab() {
  const { t } = useTranslation();
  const errorText = useAccountError();
  const { state } = useSync();
  const role = accountNow()?.role ?? 'mechanic';
  const [members, setMembers] = useState<Member[]>();
  const [devices, setDevices] = useState<TeamDevice[]>();
  const [error, setError] = useState('');
  const [inviting, setInviting] = useState(false);
  const [adding, setAdding] = useState(false);
  const [member, setMember] = useState<Member | null>(null);
  const [device, setDevice] = useState<TeamDevice | null>(null);
  const cut = useAsk();
  const load = useCallback(async () => {
    try {
      const [m, d] = await Promise.all([team.members(), team.devices()]);
      setMembers(m);
      setDevices(d);
      setError('');
    } catch (e) {
      setError(errorText(e));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => void load(), [load, state.lastError]);
  const nameOf = (id: string) => members?.find((m) => m.id === id)?.name ?? '';
  return (
    <Stack gap="md">
      <AccountNotice />
      <MyAccount onChanged={() => void load()} />
      {error && !members && (
        <Text size="sm" c="dimmed" ta="center" data-team-error>
          {error}
        </Text>
      )}
      {members && (
        <div>
          <div className="group-title">{t('settings.tab.team')}</div>
          <List>
            {members.map((m) => (
              <ListRow
                key={m.id}
                left={<PersonAvatar name={m.name} />}
                title={<span data-member={m.id}>{m.name}</span>}
                subtitle={[t(`account.role.${m.role}`), m.login, t('account.devicesN', { count: m.devices })].filter(Boolean).join(' · ')}
                right={m.you ? <Text c="dimmed">{t('account.you')}</Text> : undefined}
                {...(!m.you && (role === 'owner' || may.remove(role, m)) ? { onClick: () => setMember(m), chevron: true } : {})}
              />
            ))}
          </List>
          <Button mt="sm" variant="light" leftSection={<IconPlus size={18} />} onClick={() => setInviting(true)} data-team-invite>
            {t('account.invite')}
          </Button>
        </div>
      )}
      {devices && (
        <div>
          <div className="group-title">{t('account.devices')}</div>
          <List>
            {devices.map((d) => (
              <ListRow
                key={d.id}
                left={
                  <span className="row-icon" style={{ background: 'var(--mantine-color-gray-6)' }}>
                    <IconDevices size={19} stroke={2} />
                  </span>
                }
                title={<span data-team-device={d.id}>{d.name}</span>}
                subtitle={[nameOf(d.user), d.lastSeen ? formatDateTime(d.lastSeen) : ''].filter(Boolean).join(' · ')}
                right={d.this ? <Text c="dimmed">{t('sync.thisDevice')}</Text> : undefined}
                {...(d.this ? {} : { onClick: () => setDevice(d), chevron: true })}
              />
            ))}
          </List>
          <Button mt="sm" variant="light" leftSection={<IconPlus size={18} />} onClick={() => setAdding(true)}>
            {t('account.addDevice')}
          </Button>
        </div>
      )}
      <SheetFor value={inviting}>{(_, o) => <InviteSheet opened={o} by={role} onClose={() => setInviting(false)} />}</SheetFor>
      <SheetFor value={adding}>{(_, o) => <DeviceCodeSheet opened={o} onClose={() => setAdding(false)} />}</SheetFor>
      <SheetFor value={member}>{(m, o) => <MemberSheet opened={o} m={m} by={role} onClose={() => setMember(null)} onChanged={() => void load()} />}</SheetFor>
      <ConfirmModal
        opened={!!device}
        onClose={() => setDevice(null)}
        title={t('account.cutTitle', { name: device?.name ?? '' })}
        confirmLabel={t('account.cut')}
        color="red"
        onConfirm={async () => {
          const ok = await cut.run(() => team.cutDevice(device!.id));
          if (ok) void load();
          return ok;
        }}
      >
        <Text size="sm">{t('account.cutText')}</Text>
        <Said error={cut.error} />
      </ConfirmModal>
    </Stack>
  );
}
