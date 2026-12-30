import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Image, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Phase } from '../../../app/src/domain/flow';
import { formatAed, parseAed } from '../../../app/src/domain/money';
import { cachedMediaUrl, mediaUrl } from '../../../app/src/services/media';
import { PAD, type, useColors } from './theme';

/* The shared parts of every screen (docs/design/DESIGN.md §3): one row, one head, one pill, one main button. */

type Glyph = Extract<SymbolViewProps['name'], string>;
export const Symbol = ({ name, size = 20, color }: { name: Glyph; size?: number; color?: string }) => {
  const c = useColors();
  return <SymbolView name={name} size={size} tintColor={color ?? c.label} />;
};

/** A sum the UAE's way: «1,240.00», the fils grey. */
export function Money({ fils, big, color }: { fils: number; big?: boolean; color?: string }) {
  const c = useColors();
  const [whole, rest] = formatAed(fils, undefined, false).split('.');
  return (
    <Text style={[big ? type.total : type.sum, { color: color ?? c.label }]} numberOfLines={1}>
      {whole}
      <Text style={{ color: color ?? c.label2 }}>.{rest}</Text>
    </Text>
  );
}

/** The head of a tab: its name, round buttons on the right. */
export function Head({ title, children }: { title: string; children?: ReactNode }) {
  const c = useColors();
  const { top } = useSafeAreaInsets();
  return (
    <View style={[s.head, { paddingTop: top + 4, backgroundColor: c.canvas }]}>
      <Text style={[type.title, { color: c.label, flex: 1 }]} accessibilityRole="header" numberOfLines={1}>
        {title}
      </Text>
      {children}
    </View>
  );
}

export function RoundButton({ icon, label, onPress }: { icon: Glyph; label: string; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4} style={({ pressed }) => [s.round, { backgroundColor: c.fill, opacity: pressed ? 0.5 : 1 }]}>
      <Symbol name={icon} size={18} />
    </Pressable>
  );
}

/** The one main button of a screen: a graphite capsule. */
export function MainButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [s.main, { backgroundColor: disabled ? c.fill : pressed ? c.inkPress : c.ink, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
    >
      <Text style={[type.total, { color: disabled ? c.label2 : c.onInk }]} numberOfLines={1}>
        {title}
      </Text>
    </Pressable>
  );
}

export function PhasePill({ phase }: { phase: Phase }) {
  const { t } = useTranslation();
  const p = useColors().phase[phase];
  return (
    <View style={[s.pill, { backgroundColor: p.bg }]}>
      <Text style={[type.pill, { color: p.word }]}>{t(`job.phase.${phase}`)}</Text>
    </View>
  );
}

/** A stored photo; none yet — a quiet car. */
export function Photo({ id, w = 88, h = 60 }: { id?: string; w?: number; h?: number }) {
  const c = useColors();
  const [uri, setUri] = useState(() => (id ? cachedMediaUrl(id, true) : undefined));
  useEffect(() => {
    let here = true;
    if (!id) setUri(undefined);
    else void mediaUrl(id, true).then((u) => here && setUri(u), () => undefined);
    return () => void (here = false);
  }, [id]);
  return (
    <View style={{ width: w, height: h, borderRadius: 10, overflow: 'hidden', backgroundColor: c.fill, alignItems: 'center', justifyContent: 'center' }}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : <Symbol name="car.side" size={34} color={c.label3} />}
    </View>
  );
}

/** The row of the lists of cars: photo · name and sum · the grey line · the pill. */
export function CarRow({ photo, name, line, fils, phase, onPress }: { photo?: string; name: string; line: string; fils?: number; phase?: Phase; onPress?: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ pressed }) => [s.car, pressed && { backgroundColor: c.press }]}>
      <Photo id={photo} />
      <View style={s.carText}>
        <View style={s.line}>
          <Text style={[type.name, { color: c.label, flex: 1 }]} numberOfLines={1}>
            {name}
          </Text>
          {fils ? <Money fils={fils} /> : null}
        </View>
        <Text style={[type.second, { color: c.label2 }]} numberOfLines={1}>
          {line}
        </Text>
        {phase ? <PhasePill phase={phase} /> : null}
      </View>
    </Pressable>
  );
}
/** Between the rows of cars: from where their words begin. */
export const CarLine = () => <View style={{ height: StyleSheet.hairlineWidth, marginLeft: PAD + 88 + 12, backgroundColor: useColors().separator }} />;

/** Rows together on the grey of a form. */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  const c = useColors();
  return (
    <View style={{ marginHorizontal: PAD, marginTop: 20 }}>
      {title ? <Text style={[type.second, { color: c.label2, marginLeft: PAD, marginBottom: 6 }]}>{title}</Text> : null}
      <View style={{ borderRadius: 24, overflow: 'hidden', backgroundColor: c.group }}>{children}</View>
    </View>
  );
}

/** A row of a group: a grey square with a symbol, the name, the value in grey, what is behind it. */
export function Row({ icon, title, value, last, danger, right, onPress }: { icon?: Glyph; title: string; value?: string; last?: boolean; danger?: boolean; right?: ReactNode; onPress?: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} style={({ pressed }) => [s.row, pressed && { backgroundColor: c.press }]}>
      {icon ? (
        <View style={[s.square, { backgroundColor: c.fill }]}>
          <Symbol name={icon} size={17} />
        </View>
      ) : null}
      <View style={[s.rowText, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.separator }]}>
        <Text style={[type.body, { color: danger ? c.danger : c.label, flexShrink: 0 }]}>{title}</Text>
        <View style={{ flex: 1, alignItems: 'flex-end' }}>{right ?? (value ? <Text style={[type.body, { color: c.label2 }]} numberOfLines={1}>{value}</Text> : null)}</View>
        {onPress && !right && !danger ? <Symbol name="chevron.right" size={13} color={c.label3} /> : null}
      </View>
    </Pressable>
  );
}

/** A line typed in: its name small over it. */
export function Field({ label, ...input }: { label: string } & TextInputProps) {
  const c = useColors();
  return (
    <View style={{ gap: 6 }}>
      <Text style={[type.second, { color: c.label2, marginLeft: PAD }]}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor={c.label3} selectionColor={c.ink} {...input} style={[type.body, s.field, { backgroundColor: c.fill, color: c.label }]} />
    </View>
  );
}

/** An amount typed in: whole fils out, `undefined` while it is no amount (the web app's `MoneyInput`, the same rules of `parseAed`). */
export function MoneyField({ label, value, onChange, big, autoFocus }: { label: string; value: number | undefined; onChange: (fils: number | undefined) => void; big?: boolean; autoFocus?: boolean }) {
  const c = useColors();
  const shown = (f: number | undefined) => (f ? formatAed(f, undefined, false) : '');
  const [text, setText] = useState(() => shown(value));
  useEffect(() => {
    if ((parseAed(text) ?? undefined) !== value) setText(shown(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const bad = !!text.trim() && parseAed(text) === null;
  return (
    <View style={[s.money, { backgroundColor: big ? 'transparent' : c.fill }, big && { justifyContent: 'center' }]}>
      {big ? null : <Text style={[type.body, { color: c.label2 }]}>{label}</Text>}
      <TextInput
        accessibilityLabel={label}
        value={text}
        onChangeText={(x) => {
          setText(x);
          onChange(parseAed(x) ?? undefined);
        }}
        onBlur={() => setText((x) => (x.trim() ? shown(parseAed(x) ?? undefined) || x : x))}
        keyboardType="decimal-pad"
        selectTextOnFocus
        autoFocus={autoFocus}
        placeholder="0"
        placeholderTextColor={c.label3}
        selectionColor={c.ink}
        style={[big ? s.moneyBig : [type.total, { flex: 1, textAlign: 'right' }], { color: bad ? c.danger : c.label, fontVariant: ['tabular-nums'] }]}
      />
      <Text style={[type.second, { color: c.label2, fontWeight: '600' }]}>AED</Text>
    </View>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: PAD, paddingBottom: 8, minHeight: 52 },
  round: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  main: { height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  pill: { height: 22, borderRadius: 11, paddingHorizontal: 8, justifyContent: 'center', alignSelf: 'flex-start', marginTop: 4 },
  car: { flexDirection: 'row', gap: 12, paddingHorizontal: PAD, paddingVertical: 10 },
  carText: { flex: 1, gap: 1 },
  line: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: PAD, gap: 12 },
  square: { width: 30, height: 30, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 8, paddingRight: PAD },
  field: { height: 52, borderRadius: 14, paddingHorizontal: PAD },
  money: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, borderRadius: 14, paddingHorizontal: PAD },
  moneyBig: { fontSize: 44, fontWeight: '700', minWidth: 60, textAlign: 'center' },
});
