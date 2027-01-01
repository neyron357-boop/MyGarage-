import type { KeyboardEvent } from 'react';
import { Loader } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconCheck } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { haptic } from './haptics';
import { SKINS, skinOutOfDate, useComingSkin, useSkin, wearSkin, type SkinPref } from './skin';

/** The board in each look, as it is on the phone (e2e/skinpics.cjs takes them again; the garage on them is made up). */
const PICS = import.meta.glob<string>('../skins/pics/*.webp', { eager: true, query: '?url', import: 'default' });
const picOf = (s: SkinPref) => PICS[`../skins/pics/${s}.webp`];
const ALL: SkinPref[] = ['base', ...SKINS];

/** «Тема» (v1.165): the whole app in another look — pictures, not words; a tap puts it on at once. */
export function SkinPicker() {
  const { t } = useTranslation();
  const skin = useSkin();
  const coming = useComingSkin();
  // The one that is on is asked for too: a tap on it takes back a skin still on its way.
  const wear = async (s: SkinPref) => {
    if (s !== skin || coming) haptic('selection');
    if (await wearSkin(s)) return;
    // A newer version is out and this page's files are gone: the «Обновить» bar says it (ui/pwa.tsx).
    if (await skinOutOfDate(s)) window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    else notifications.show({ color: 'red', message: t('app.skinFailed') });
  };
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const cards = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('.skin-card')];
    const i = cards.indexOf(document.activeElement as HTMLButtonElement);
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? cards.length - 1 : null;
    if (i < 0 || to === null) return;
    e.preventDefault();
    cards[(to + cards.length) % cards.length].focus();
  };
  return (
    <div className="skin-picker" role="radiogroup" aria-label={t('app.theme')} onKeyDown={keys}>
      {ALL.map((s) => (
        <button key={s} type="button" role="radio" className="skin-card" aria-checked={s === skin} aria-busy={s === coming || undefined} tabIndex={s === skin ? 0 : -1} data-active={s === skin || undefined} data-skin-id={s} onClick={() => void wear(s)}>
          <span className="skin-pic">
            <img src={picOf(s)} alt="" width={156} height={208} loading="lazy" decoding="async" draggable={false} />
            {s === coming && (
              <span className="skin-on" data-coming>
                <Loader size={12} color="currentColor" />
              </span>
            )}
            {s === skin && (
              <span className="skin-on">
                <IconCheck size={14} stroke={3} aria-hidden />
              </span>
            )}
          </span>
          <span className="skin-name">{t(`app.skins.${s}`)}</span>
        </button>
      ))}
    </div>
  );
}
