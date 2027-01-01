import { SegmentedControl, Stack, Switch, useComputedColorScheme } from '@mantine/core';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { setLang } from '../i18n';
import { FormRow, RowGroup } from './components';
import { FeedbackSwitchRow } from '../devtools/feedback';
import { useSyncExternalStore } from 'react';
import { hapticsAvailable, iosVersion, isApple, useHaptics } from './haptics';
import { setSoundEnabled, setUiSoundEnabled, soundEnabled, subscribeSound, uiSoundEnabled } from './sound';
import { useLang, usePhone } from './hooks';
import { onQuickReplies, quickRepliesOff, setQuickRepliesOff } from '../services/quickReplies';
import { ACCENTS, ACCENT_COLOR, setAccent, useAccent } from './accent';
import { setSchemePref, useSchemePref } from './scheme';
import { SkinPicker } from './SkinPicker';
import { SKIN_LOOK, useSkin } from './skin';
import { setZamAlive, setZamSoundOn, setZamVoiceOn, subscribeZamAlive, zamAlive, zamSoundOn, zamVoiceOn } from './zamAlive';

function useAppearance() {
  const { t } = useTranslation();
  const lang = useLang();
  const scheme = useSchemePref();
  const skin = useSkin();
  return {
    lang,
    // A skin has one ground of its own (v1.165): light, dark and auto are the app's own look's.
    plain: skin === 'base',
    langData: [
      { value: 'ru', label: 'Русский' },
      { value: 'en', label: 'English' },
    ],
    setLang: (v: string) => setLang(v === 'en' ? 'en' : 'ru'),
    scheme,
    schemeData: [
      { value: 'light', label: t('app.themeLight') },
      { value: 'dark', label: t('app.themeDark') },
      { value: 'auto', label: t('app.themeAuto') },
    ],
    // Auto: light by day, dark by night (sunrise and sunset in Dubai).
    setScheme: (v: string) => setSchemePref(v === 'dark' ? 'dark' : v === 'auto' ? 'auto' : 'light'),
  };
}

/** The accent colour: a row of round swatches, the chosen one ringed (like the iPhone's own colour pickers). */
export function AccentPicker() {
  const { t } = useTranslation();
  const accent = useAccent();
  return (
    <div className="accent-swatches" role="radiogroup" aria-label={t('app.accent')}>
      {ACCENTS.map((a) => (
        <button
          key={a}
          type="button"
          role="radio"
          className="accent-swatch"
          aria-checked={a === accent}
          aria-label={t(`app.accents.${a}`)}
          data-active={a === accent || undefined}
          style={{ '--c': `var(--mantine-color-${ACCENT_COLOR[a]}-6)` } as React.CSSProperties}
          onClick={() => setAccent(a)}
        />
      ))}
    </div>
  );
}

/** Language and appearance switches, stacked (the PC sidebar). */
export function AppearanceControls() {
  const { t } = useTranslation();
  const a = useAppearance();
  return (
    <Stack gap={8}>
      <SegmentedControl fullWidth value={a.lang} onChange={a.setLang} aria-label={t('app.language')} data={a.langData} />
      <SkinPicker />
      {a.plain && <SegmentedControl fullWidth value={a.scheme} onChange={a.setScheme} aria-label={t('app.scheme')} data={a.schemeData} />}
      {/* v1.39 (design audit 02/12, Р3): no accent picker — the app is graphite (DESIGN.md); blue, violet, pink stood on offer. */}
    </Stack>
  );
}

/** The same as rows of an iOS settings group («Настройки» on a phone), with the haptics switch where the phone has them. */
/** `bare` (v1.108) — under a row that names them already («Настройки» → «Оформление», unfolded). */
export function AppearanceRows({ bare }: { bare?: boolean } = {}) {
  const { t } = useTranslation();
  const a = useAppearance();
  const [haptics, setHaptics] = useHaptics();
  // v1.70 (PC audit О5): a PC has no haptics (Chrome there says it can vibrate and does nothing) — no switch.
  const phone = usePhone();
  const sound = useSyncExternalStore(subscribeSound, soundEnabled);
  const uiSound = useSyncExternalStore(subscribeSound, uiSoundEnabled);
  const alive = useSyncExternalStore(subscribeZamAlive, zamAlive);
  const zamSound = useSyncExternalStore(subscribeZamAlive, zamSoundOn);
  const zamVoice = useSyncExternalStore(subscribeZamAlive, zamVoiceOn);
  const quickOn = !useSyncExternalStore(onQuickReplies, quickRepliesOff);
  const ios = iosVersion();
  // An iPhone older than iOS 18 has no haptics for web apps at all: say so instead of a dead switch.
  // No explaining what a switch does; only why it is missing on an old iPhone.
  const note = !hapticsAvailable() && isApple() && ios !== undefined && ios < 18 ? t('app.hapticsNeedsIos', { version: Math.floor(ios) }) : undefined;
  return (
    <RowGroup title={bare ? undefined : t('app.appearance')} mt={bare ? 'xs' : undefined} note={note}>
      {/* v1.165: the whole app in another look, chosen by its picture. */}
      <SkinPicker />
      <FormRow label={t('app.language')}>
        <SegmentedControl value={a.lang} onChange={a.setLang} aria-label={t('app.language')} data={a.langData} />
      </FormRow>
      {a.plain && (
        <FormRow label={t('app.scheme')}>
          <SegmentedControl value={a.scheme} onChange={a.setScheme} aria-label={t('app.scheme')} data={a.schemeData} />
        </FormRow>
      )}
      {phone && hapticsAvailable() && (
        <FormRow label={t('app.haptics')}>
          <Switch checked={haptics} onChange={(e) => setHaptics(e.currentTarget.checked)} aria-label={t('app.haptics')} />
        </FormRow>
      )}
      {/* The interface's sounds (v1.19.7) — this device. */}
      <FormRow label={t('app.uiSound')}>
        <Switch checked={uiSound} onChange={(e) => setUiSoundEnabled(e.currentTarget.checked)} aria-label={t('app.uiSound')} data-ui-sound />
      </FormRow>
      {/* The AI's sound when it has finished with a result (v0.52) — this device. */}
      <FormRow label={t('app.aiSound')}>
        <Switch checked={sound} onChange={(e) => setSoundEnabled(e.currentTarget.checked)} aria-label={t('app.aiSound')} data-ai-sound />
      </FormRow>
      {/* v1.84: «Зам»'s face alive (the owner's note №63) — it does not ask the system's «less motion»; this stops it. This device. */}
      <FormRow label={t('app.zamAlive')}>
        <Switch checked={alive} onChange={(e) => setZamAlive(e.currentTarget.checked)} aria-label={t('app.zamAlive')} data-zam-alive />
      </FormRow>
      {/* v1.92 (notes №80–81): its droid sounds, and it speaks by itself when its screen opens — this device. */}
      <FormRow label={t('app.zamSound')}>
        <Switch checked={zamSound} onChange={(e) => setZamSoundOn(e.currentTarget.checked)} aria-label={t('app.zamSound')} data-zam-sound />
      </FormRow>
      <FormRow label={t('app.zamVoice')}>
        <Switch checked={zamVoice} onChange={(e) => setZamVoiceOn(e.currentTarget.checked)} aria-label={t('app.zamVoice')} data-zam-voice />
      </FormRow>
      {/* v1.93: his frequent phrases over a chat's field — a PC only, this computer. */}
      {!phone && (
        <FormRow label={t('app.quickReplies')}>
          <Switch checked={quickOn} onChange={(e) => setQuickRepliesOff(!e.currentTarget.checked)} aria-label={t('app.quickReplies')} data-quick-replies-on />
        </FormRow>
      )}
      <FeedbackSwitchRow />
    </RowGroup>
  );
}

/** Keeps the phone's status bar colour in step with the app's light/dark canvas, or with the skin's header (v1.165). */
export function useStatusBarColor() {
  const scheme = useComputedColorScheme('light');
  const skin = useSkin();
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = skin !== 'base' ? SKIN_LOOK[skin].bar : scheme === 'dark' ? '#000000' : '#ffffff';
  }, [scheme, skin]);
}
