import { UnstyledButton } from '@mantine/core';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { setBadge } from '../../services/push';
import { haptic } from '../../ui/haptics';
import { moodOf, useZam } from './useZam';
import { ZamFace } from './ZamFace';
import { wakeZam } from './zamSound';

/** What the corner says to a screen reader, and under a PC's mouse. */
function useCornerName() {
  const { t } = useTranslation();
  const z = useZam();
  return { z, name: z.fresh ? t('zam.corner', { count: z.fresh }) : z.ready && !z.deck.length ? t('zam.cornerNone') : t('zam.open') };
}

/**
 * «Зам» in the corner (v1.82: «виртуального ассистента, который в углу, у него аватарка») — the phone: left of the title on the tab
 * bar's screens, where the bell's list was one of two; a tap — its stories. The number — what it has not said yet today (looked at —
 * gone: the number that never left was not seen any more, v0.97); amber eyes — something is late. The tap wakes its sound and speech
 * (v1.92: a phone lets them out later only so) — its screen speaks by itself.
 */
export function ZamCorner() {
  const navigate = useNavigate();
  const { z, name } = useCornerName();
  return (
    <button type="button" className="zam-corner" aria-label={name} onClick={() => (haptic('light'), wakeZam(), navigate('/todo'))} data-route="/todo" data-zam-corner>
      <ZamFace size={38} mood={moodOf(z)} />
      {z.fresh > 0 && (
        <span className="zam-n tnum" aria-hidden>
          {z.fresh}
        </span>
      )}
    </button>
  );
}

/** A PC: at the foot of the menu (a rail of signs — its face alone). */
export function ZamSide({ active }: { active?: boolean }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { z, name } = useCornerName();
  return (
    <UnstyledButton className="desk-side-btn zam-side" aria-label={name} onClick={() => (wakeZam(), navigate('/todo'))} data-active={active || undefined} data-route="/todo" data-zam-corner>
      <ZamFace size={30} mood={moodOf(z)} />
      <span>{t('zam.title')}</span>
      {z.fresh > 0 && (
        <span className="zam-n tnum" aria-hidden>
          {z.fresh}
        </span>
      )}
    </UnstyledButton>
  );
}

/** The number on the app's own icon: the same as in the corner. Once, at the app's root. */
export function useZamBadge() {
  const z = useZam();
  useEffect(() => {
    if (z.ready) setBadge(z.fresh);
  }, [z.ready, z.fresh]);
}
