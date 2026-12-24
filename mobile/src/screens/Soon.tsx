import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useGo } from '../go';
import { Head, RoundButton, Symbol } from '../ui/parts';
import { useColors } from '../ui/theme';

/** A section whose portion is still to come: its place in the app, no invented words. */
export function Soon({ title, icon }: { title: string; icon: Parameters<typeof Symbol>[0]['name'] }) {
  const { t } = useTranslation();
  const c = useColors();
  const go = useGo();
  return (
    <View style={{ flex: 1, backgroundColor: c.canvas }}>
      <Head title={title}>
        <RoundButton icon="ellipsis" label={t('nav.more')} onPress={() => go('More')} />
      </Head>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Symbol name={icon} size={44} color={c.label3} />
      </View>
    </View>
  );
}
