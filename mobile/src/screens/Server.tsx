import { useNavigation } from '@react-navigation/native';
import { useTranslation } from 'react-i18next';
import { Alert, ScrollView, Text, View } from 'react-native';
import { dayShort, formatDateTime } from '../../../app/src/domain/dates';
import { useSync } from '../../../app/src/services/sync/config';
import { forgetSync, syncNow } from '../../../app/src/services/sync/engine';
import { useGo } from '../go';
import { Group, RoundButton, Row } from '../ui/parts';
import { type, useColors } from '../ui/theme';

/** The garage's server, connected (the web app's ServerCard): its address, how syncing stands, whose data is the main, «Отключить». */
export function Server() {
  const { t } = useTranslation();
  const c = useColors();
  const go = useGo();
  const nav = useNavigation();
  const { config, state } = useSync();
  if (!config) return <View style={{ flex: 1, backgroundColor: c.canvas2 }} />;
  const day = state.lastAt ? dayShort(state.lastAt) : undefined;
  const last = !state.lastAt ? t('sync.never') : day?.word ? `${t(`common.${day.word}`)} ${formatDateTime(state.lastAt).slice(11)}` : formatDateTime(state.lastAt);
  // Only what the person must put right is said (v0.42.1): no network, the server starting again — tried again quietly.
  const problem = state.lastError ? t(`sync.err.${state.lastError}`) : undefined;
  const leave = () =>
    Alert.alert(t('sync.disconnectTitle'), t('sync.disconnectText'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('sync.disconnect'), style: 'destructive', onPress: () => (forgetSync(), nav.goBack()) },
    ]);
  return (
    <ScrollView style={{ backgroundColor: c.canvas2 }} contentInsetAdjustmentBehavior="automatic">
      <Group>
        <Row title={t('sync.server')} value={config.url.replace(/^https?:\/\//, '')} onPress={() => go('Connect')} />
        <Row
          title={t('sync.status')}
          right={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <Text style={[type.body, { color: problem ? c.danger : c.label2, flexShrink: 1 }]} numberOfLines={2}>
                {problem ?? (state.live ? t('sync.live') : state.busy ? t('sync.syncing') : last)}
              </Text>
              <RoundButton icon="arrow.clockwise" label={t('sync.now')} onPress={() => void syncNow()} />
            </View>
          }
        />
        <Row title={t('sync.main')} value={state.main?.id === config.deviceId ? t('sync.thisDevice') : (state.main?.name ?? '—')} last />
      </Group>
      {state.pending ? <Text style={[type.second, { color: c.label2, marginLeft: 32, marginTop: 6 }]}>{t('sync.pending', { count: state.pending })}</Text> : null}
      <Group>
        <Row title={t('sync.disconnect')} danger last onPress={leave} />
      </Group>
    </ScrollView>
  );
}
