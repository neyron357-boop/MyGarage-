import { useNavigation } from '@react-navigation/native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Text, View } from 'react-native';
import { parseAddress } from '../../../app/src/services/sync/api';
import { syncConfig } from '../../../app/src/services/sync/config';
import { cancelPairing, changeServerAddress, finishPairing } from '../../../app/src/services/sync/engine';
import { connect, connectError } from '../server';
import { Field, MainButton } from '../ui/parts';
import { PAD, type, useColors } from '../ui/theme';

/** The sheet of the garage's server: its address and the code its page shows; paired already — its new address alone. */
export function Connect() {
  const { t } = useTranslation();
  const c = useColors();
  const nav = useNavigation();
  const [paired] = useState(syncConfig);
  const [address, setAddress] = useState(paired?.url ?? '');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      if (paired) await changeServerAddress(address);
      else {
        const p = await connect(address, code);
        if (p)
          return Alert.alert(t('sync.takeTitle'), t('sync.takeText'), [
            // Not connected after all: nothing was sent, the server forgets this device.
            { text: t('common.cancel'), style: 'cancel', onPress: () => (cancelPairing(p), setBusy(false)) },
            { text: t('sync.take'), style: 'destructive', onPress: () => (void finishPairing(p, 'take'), nav.goBack()) },
          ]);
      }
      nav.goBack();
    } catch (e) {
      setError(connectError(t, e));
      setBusy(false);
    }
  };
  return (
    <View style={{ backgroundColor: c.group, padding: PAD, paddingTop: 28, gap: 16 }}>
      <Field
        label={t('sync.address')}
        placeholder="https://…"
        value={address}
        onChangeText={(v) => {
          setAddress(v);
          // The server page's link carries its code: both at once.
          setCode((was) => parseAddress(v).code ?? was);
        }}
        keyboardType="url"
        textContentType="URL"
        autoCapitalize="none"
        autoCorrect={false}
      />
      {paired ? null : <Field label={t('sync.code')} placeholder="000000" value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" textContentType="oneTimeCode" />}
      {error ? <Text style={[type.second, { color: c.danger, marginLeft: PAD }]}>{error}</Text> : null}
      <MainButton title={paired ? t('common.save') : t('sync.connect')} disabled={busy || !address.trim() || (!paired && code.length !== 6)} onPress={() => void go()} />
    </View>
  );
}
