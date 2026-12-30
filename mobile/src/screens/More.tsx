import { useTranslation } from 'react-i18next';
import { ScrollView } from 'react-native';
import { setLang } from '../../../app/src/i18n';
import { useSync } from '../../../app/src/services/sync/config';
import { CHECKING } from '../check/dbCheck';
import { useGo } from '../go';
import { Group, Row } from '../ui/parts';
import { useColors } from '../ui/theme';

export function More() {
  const { t, i18n } = useTranslation();
  const c = useColors();
  const go = useGo();
  const { config, state } = useSync();
  return (
    <ScrollView style={{ backgroundColor: c.canvas2 }} contentInsetAdjustmentBehavior="automatic">
      <Group>
        <Row icon="cloud" title={t('sync.server')} value={!config ? t('sync.notConnected') : state.live ? t('sync.live') : undefined} onPress={() => go(config ? 'Server' : 'Connect')} />
        <Row icon="globe" title={t('app.language')} value={t(`lang.${i18n.language}`)} onPress={() => setLang(i18n.language === 'ru' ? 'en' : 'ru')} last={!(CHECKING || __DEV__)} />
        {CHECKING || __DEV__ ? <Row icon="square.on.square" title="UI" onPress={() => go('Parts')} last /> : null}
      </Group>
    </ScrollView>
  );
}
