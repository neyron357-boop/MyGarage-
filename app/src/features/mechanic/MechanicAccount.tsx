import { Stack } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { AppearanceRows } from '../../ui/Appearance';
import { PageHeader } from '../../ui/components';
import { AccountNotice } from '../account/SyncState';
import { MyAccount } from '../account/TeamTab';
import { AppVersion } from '../settings/DeviceRows';

/** Who he is here, his password, this device's look, the way out. */
export function MechanicAccount() {
  const { t } = useTranslation();
  return (
    <>
      <PageHeader back="/" title={t('mechApp.account')} />
      <Stack gap="md">
        <AccountNotice />
        <MyAccount sync />
        <AppearanceRows bare />
        <AppVersion />
      </Stack>
    </>
  );
}
