import { useNavigation } from '@react-navigation/native';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { MainButton, MoneyField } from '../ui/parts';
import { PAD, useColors } from '../ui/theme';

/** The sheet, as iOS has it (`sheet` in Root.tsx): a sum and the main button over the keyboard. */
export function Amount() {
  const { t } = useTranslation();
  const c = useColors();
  const nav = useNavigation();
  const [fils, setFils] = useState<number | undefined>();
  return (
    <View style={{ backgroundColor: c.group, padding: PAD, paddingTop: 28, gap: 20 }}>
      <MoneyField label={t('job.total')} value={fils} onChange={setFils} big autoFocus />
      <MainButton title={t('common.done')} disabled={!fils} onPress={() => nav.goBack()} />
    </View>
  );
}
