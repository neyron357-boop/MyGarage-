import { useNavigation } from '@react-navigation/native';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, ScrollView, Switch, Text, View } from 'react-native';
import { dayShort, formatDateTime } from '../../../app/src/domain/dates';
import { aiStatus } from '../../../app/src/services/ai';
import { setOffload, useSync } from '../../../app/src/services/sync/config';
import { forgetSync, syncNow } from '../../../app/src/services/sync/engine';
import { formatBytes } from '../../../app/src/ui/device';
import { useGo } from '../go';
import { Group, RoundButton, Row } from '../ui/parts';
import { type, useColors } from '../ui/theme';

/** The garage's server, connected (the web app's ServerCard): its address, how syncing stands, whose data is the main, its AI, the photos there, «Освобождать память», «Отключить». */
export function Server() {
  const { t, i18n } = useTranslation();
  const c = useColors();
  const go = useGo();
  const nav = useNavigation();
  const { config, state, offload } = useSync();
  const [ai, setAi] = useState<Awaited<ReturnType<typeof aiStatus>>>();
  useEffect(() => {
    if (config?.url) void aiStatus().then(setAi);
  }, [config?.url]);
  if (!config) return <View style={{ flex: 1, backgroundColor: c.canvas2 }} />;
  const lang = i18n.language === 'en' ? 'en' : 'ru';
  const when = (iso: string) => {
    const { word } = dayShort(iso);
    return word ? `${t(`common.${word}`)} ${formatDateTime(iso).slice(11)}` : formatDateTime(iso);
  };
  const last = state.lastAt ? when(state.lastAt) : t('sync.never');
  // The AI silent: since when and why (v1.48).
  const aiSays = !ai ? '…' : !ai.on ? t('ai.off') : ai.why ? `${t('ai.silentSince', { time: ai.whyAt ? when(ai.whyAt) : '' })} · ${t(`ai.down.${ai.why}`)}` : 'Gemini';
  const note = [type.second, { color: c.label2, marginLeft: 32, marginTop: 6 }];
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
      {state.pending ? <Text style={note}>{t('sync.pending', { count: state.pending })}</Text> : null}
      <Group>
        <Row title={t('ai.status')} value={aiSays} />
        <Row title={t('sync.photos')} value={(state.uploaded ?? 0).toLocaleString(lang)} />
        <Row title={t('sync.offload')} right={<Switch value={offload} onValueChange={setOffload} accessibilityLabel={t('sync.offload')} style={{ alignSelf: 'flex-end' }} />} last />
      </Group>
      {state.freedBytes ? <Text style={note}>{t('sync.freed', { size: formatBytes(state.freedBytes, lang) })}</Text> : null}
      <Group>
        <Row title={t('sync.disconnect')} danger last onPress={leave} />
      </Group>
    </ScrollView>
  );
}
