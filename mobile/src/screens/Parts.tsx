import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import type { Phase } from '../../../app/src/domain/flow';
import type { Emirate } from '../../../app/src/domain/types';
import { useGo } from '../go';
import { Group, MainButton, Money, MoneyField, PhasePill, Row } from '../ui/parts';
import { Plate } from '../ui/Plate';
import { PAD, useColors } from '../ui/theme';

const PLATES: [Emirate, string, string][] = [['DXB', 'A', '12345'], ['SHJ', '3', '45678'], ['AUH', '12', '9876'], ['AJM', 'B', '55120'], ['RAK', 'C', '4410'], ['DXB', '', '']];
const PHASES: Phase[] = ['look', 'price', 'wait', 'work', 'pay', 'out', 'debt', 'booked'];

/** Every shared part on one screen — for the eyes, not for the garage: it is in the builds that check themselves only. */
export function Parts() {
  const { t } = useTranslation();
  const c = useColors();
  const go = useGo();
  const [fils, setFils] = useState<number | undefined>(124000);
  return (
    <ScrollView style={{ backgroundColor: c.canvas2 }} contentInsetAdjustmentBehavior="automatic" keyboardDismissMode="interactive" keyboardShouldPersistTaps="handled">
      <Group>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, padding: PAD, alignItems: 'center' }}>
          {PLATES.map(([emirate, code, number]) => (
            <Plate key={emirate + number} plate={{ emirate, code, number }} size="md" />
          ))}
          <Plate plate={{ emirate: 'DXB', code: 'K', number: '30451' }} size="xl" />
        </View>
      </Group>
      <Group>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: PAD }}>
          {PHASES.map((p) => (
            <PhasePill key={p} phase={p} />
          ))}
        </View>
      </Group>
      <Group title={t('money.cash')}>
        <Row icon="banknote" title={t('job.total')} right={<Money fils={fils ?? 0} big />} />
        <Row icon="person" title={t('nav.customers')} value="Rahul Mehta" onPress={() => go('Amount')} />
        <Row icon="trash" title={t('common.delete')} danger last onPress={() => undefined} />
      </Group>
      <View style={{ padding: PAD, gap: 12 }}>
        <MoneyField label={t('job.total')} value={fils} onChange={setFils} />
        <MainButton title={t('common.done')} onPress={() => go('Amount')} />
        <MainButton title={t('common.save')} onPress={() => undefined} disabled />
      </View>
    </ScrollView>
  );
}
