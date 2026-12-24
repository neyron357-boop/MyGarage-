import { useTranslation } from 'react-i18next';
import { ScrollView } from 'react-native';
import { setLang } from '../../../app/src/i18n';
import { CHECKING } from '../check/dbCheck';
import { useGo } from '../go';
import { Group, Row } from '../ui/parts';
import { useColors } from '../ui/theme';

export function More() {
  const { t, i18n } = useTranslation();
  const c = useColors();
  const go = useGo();
  return (
    <ScrollView style={{ backgroundColor: c.canvas2 }} contentInsetAdjustmentBehavior="automatic">
      <Group>
        <Row icon="globe" title={t('settings.language')} value={t(`lang.${i18n.language}`)} onPress={() => setLang(i18n.language === 'ru' ? 'en' : 'ru')} last={!(CHECKING || __DEV__)} />
        {CHECKING || __DEV__ ? <Row icon="square.on.square" title="UI" onPress={() => go('Parts')} last /> : null}
      </Group>
    </ScrollView>
  );
}
