import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { emirateName, normalizePlate, PLATE_NAME } from '../../../app/src/domain/plates';
import type { Plate as PlateOf } from '../../../app/src/domain/types';
import { useColors } from './theme';

const SIZE = { sm: 14, md: 18, lg: 24, xl: 34 };
const BLACK = '#101318';

/** The plate as its emirate prints it (the web app's `PlateText`, the sizes of its `.plate`): everything is a part of the font's size. */
export function Plate({ plate, size = 'sm' }: { plate: PlateOf; size?: keyof typeof SIZE }) {
  const { t } = useTranslation();
  const c = useColors();
  const em = SIZE[size];
  const p = normalizePlate(plate);
  const box = { borderWidth: size === 'xl' ? 2.5 : size === 'lg' ? 2 : 1.5, borderRadius: size === 'xl' ? 9 : size === 'lg' ? 7 : 5, paddingHorizontal: em * 0.45, height: em * 1.5 };
  if (!p.number)
    return (
      <View style={[s.box, box, { borderStyle: 'dashed', borderColor: c.label3 }]}>
        <Text style={{ fontSize: Math.max(12, em * 0.78), fontWeight: '600', color: c.label2 }}>{t('vehicle.noPlate')}</Text>
      </View>
    );
  const e = PLATE_NAME[p.emirate] ? p.emirate : 'DXB';
  const word = (k: number, weight: '600' | '700' | '800' | '900', text: string, more: object = {}) => (
    <Text allowFontScaling={false} style={[{ fontSize: em * k, lineHeight: em * k * 1.12, fontWeight: weight, color: BLACK }, more]}>
      {text}
    </Text>
  );
  const name = (
    <View style={s.name}>
      {word(0.42, '700', PLATE_NAME[e].ar)}
      {word(0.28, '800', PLATE_NAME[e].lat, { letterSpacing: em * 0.02 })}
    </View>
  );
  const code = !p.code ? null : e === 'AUH' ? (
    <View style={[s.red, { marginLeft: -em * 0.45, paddingHorizontal: em * 0.2 }]}>{word(0.86, '600', p.code, { color: '#fff' })}</View>
  ) : (
    word(e === 'DXB' ? 0.6 : 1, '600', p.code)
  );
  return (
    <View
      accessible
      accessibilityLabel={`${emirateName(e, 'en')} ${p.code} ${p.number}`}
      style={[s.box, box, { gap: em * (e === 'DXB' ? 0.5 : 0.32), backgroundColor: '#fff', borderColor: BLACK }, e === 'SHJ' && { borderWidth: Math.max(2, em * 0.13) }]}
    >
      {e === 'DXB' ? (
        <View>
          {word(0.34, '900', 'DUBAI', { letterSpacing: em * 0.015 })}
          {code}
        </View>
      ) : e === 'RAK' ? (
        <>
          {name}
          {code}
        </>
      ) : (
        <>
          {code}
          {name}
        </>
      )}
      {word(1, '600', p.number, { letterSpacing: em * 0.03 })}
    </View>
  );
}

const s = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', overflow: 'hidden' },
  name: { alignItems: 'center' },
  red: { alignSelf: 'stretch', justifyContent: 'center', backgroundColor: '#c8102e' },
});
