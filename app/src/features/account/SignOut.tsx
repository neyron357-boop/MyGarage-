import { Loader, Text } from '@mantine/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { signOut, unsentHere } from '../../services/sync/account';
import { accountNow } from '../../services/sync/identity';
import { ConfirmModal, FormRow } from '../../ui/components';

/** «Выйти»: what waits is tried once more; what still has not gone is asked about by its number — then nothing of the garage is left here. */
export function SignOutRow() {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [unsent, setUnsent] = useState<number>();
  const ask = async () => {
    if (busy) return;
    setBusy(true);
    setUnsent(await unsentHere().finally(() => setBusy(false)));
  };
  return (
    <>
      <FormRow onClick={() => void ask()}>
        <Text c="red" size="md" style={{ width: '100%', textAlign: 'left' }} data-sign-out>
          {t('account.signOut')} {busy && <Loader size={14} ml={6} />}
        </Text>
      </FormRow>
      <ConfirmModal
        opened={unsent !== undefined}
        onClose={() => setUnsent(undefined)}
        title={t('account.signOutTitle')}
        confirmLabel={t('account.signOut')}
        color="red"
        onConfirm={async () => {
          await signOut();
          return true;
        }}
      >
        <Text size="sm" data-account-unsent={unsent}>
          {unsent ? t('account.otherText', { garage: accountNow()?.garageName ?? '', count: unsent }) : t('account.signOutText')}
        </Text>
      </ConfirmModal>
    </>
  );
}
