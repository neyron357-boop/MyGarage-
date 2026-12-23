import { Box, Group, Loader, TextInput } from '@mantine/core';
import { IconAlertTriangle, IconCameraOff, IconCheck, IconLicenseOff, IconX } from '@tabler/icons-react';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NUMERIC_CODES } from '../../domain/plateHabits';
import { EMIRATES, splitTypedCode } from '../../domain/plates';
import type { Emirate, Plate } from '../../domain/types';
import type { PlateFound } from '../../services/plateReader';
import { PlateText } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useLang } from '../../ui/hooks';
import type { usePhotoPick } from '../../ui/photoPick';
import { useTypedValue } from '../../ui/typedValue';
import { AiMark } from '../ai/Ai';

/*
 * The plate typed or read off a photo: the field of «Новый заказ» and (v1.115) of a car already on its job — its photo taken after the
 * job was made (features/job/PlateRead.tsx).
 */

// v0.99 (audit П10): the emirate most of the garage's cars come from — kept here to be there at once; the last one typed
// was the default before, and one Sharjah car made the next Dubai car Sharjah, unseen.
export const LAST_EMIRATE = 'mygarage.usualEmirate';

export function lastEmirate(): Emirate {
  try {
    const e = localStorage.getItem(LAST_EMIRATE);
    if (e && EMIRATES.some((x) => x.code === e)) return e as Emirate;
  } catch {
    // storage unavailable
  }
  return 'DXB';
}

/**
 * Big UAE plate: emirate chips, code and number, live preview. The number is the one thing check-in needs. Read off a
 * photo (v0.28), what the reading was not sure of is ringed orange until it is typed over; the camera (a hold — the
 * phone's photos) reads it off a photo. Typed, it is drawn here at once and the page hears of it without hurry
 * (v0.89, `useTypedValue`): a key never waits for the whole page to be drawn again.
 */
export function PlateBlock({
  plate: page,
  onChange,
  unsure,
  focus,
  camera,
  codes,
  usual,
  onEnter,
  noPlate,
  onNoPlate,
  children,
}: {
  plate: Plate;
  onChange: (p: Plate) => void;
  unsure?: { code: boolean; number: boolean };
  focus: boolean;
  camera?: ReactNode;
  /** The garage's frequent codes of this emirate (v0.99, audit П8): one tap, the keyboard stays. */
  codes?: string[];
  /** The garage's usual emirate: another one chosen is orange — seen, not slipped in. */
  usual?: Emirate;
  /** Enter in the number (a PC): «Принять». */
  onEnter?: () => void;
  /** «Без номера» (v1.22, the owner: «часто машины приходят без номеров»): chosen — the car is checked in with no plate. */
  noPlate?: boolean;
  onNoPlate?: (on: boolean) => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const lang = useLang();
  const [plate, setPlate] = useTypedValue(page, onChange);
  const numberRef = useRef<HTMLInputElement>(null);
  // The emirate is the garage's usual one until a finger picks it (v1.18.6, stress audit А3): orange till then — unless a photo
  // read it. A code of figures under an emirate of letter codes — orange too.
  const [emirateTouched, setEmirateTouched] = useState(false);
  const emirateSure = emirateTouched || !!unsure;
  const oddCode = /^\d+$/.test(plate.code) && !NUMERIC_CODES.includes(plate.emirate);
  // v1.13: focused in the commit that opens the page — still in the tap, so an iPhone gives its keyboard — without the
  // scroll into view `autoFocus` asks for: the page slides up from below, and that scroll measured the whole page in the
  // middle of the tap (the heaviest part of opening «Новый заказ»).
  useLayoutEffect(() => {
    if (focus) numberRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <Box className="surface" p="md" pos="relative">
      {camera}
      <Box ta="center" mb="md" mt={4}>
        {plate.number || noPlate ? (
          <PlateText plate={plate} size="xl" />
        ) : (
          // Paler (v1.18.6, А6: the grey «Dubai A 12345» read as a plate typed).
          <span className="plate xl" style={{ opacity: 0.12 }} aria-hidden>
            <span className="em">{EMIRATES.find((e) => e.code === plate.emirate)?.en}</span>
            <span className="code">A</span>
            <span className="num">12345</span>
          </span>
        )}
      </Box>
      <div className="chip-row fade-row" role="radiogroup" aria-label={t('vehicle.emirate')}>
        {EMIRATES.map((e) => (
          <button
            key={e.code}
            type="button"
            className="chip"
            role="radio"
            aria-checked={plate.emirate === e.code}
            data-active={plate.emirate === e.code}
            data-odd={(plate.emirate === e.code && !!usual && e.code !== usual) || undefined}
            data-unsure={(plate.emirate === e.code && !emirateSure) || undefined}
            onMouseDown={(ev) => ev.preventDefault()}
            onClick={() => (setEmirateTouched(true), setPlate({ ...plate, emirate: e.code }))}
          >
            {e[lang]}
          </button>
        ))}
      </div>
      <Group gap="sm" mt="sm" wrap="nowrap" align="flex-start">
        <TextInput
          aria-label={t('vehicle.plateCode')}
          placeholder={t('vehicle.plateCode')}
          value={plate.code}
          onChange={(e) => {
            // Figures past a code are the number (v1.18.6, stress audit А2: «45678» in «Код» became the code «456», the number
            // empty): moved there, the cursor with them.
            const split = splitTypedCode(e.currentTarget.value);
            if (split.number) {
              setPlate({ ...plate, code: split.code, number: plate.number || split.number });
              numberRef.current?.focus();
            } else setPlate({ ...plate, code: split.code });
          }}
          maxLength={8}
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          // Abu Dhabi's and Sharjah's codes are numbers: the number pad (v0.99, audit П9). «Далее» — the number.
          inputMode={NUMERIC_CODES.includes(plate.emirate) ? 'numeric' : undefined}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            numberRef.current?.focus();
          }}
          autoComplete="off"
          size="lg"
          classNames={{ input: unsure?.code || oddCode ? 'plate-unsure' : undefined }}
          data-odd-code={oddCode || undefined}
          style={{ flex: '0 0 96px' }}
          styles={{ input: { fontFamily: 'var(--font-plate)', fontSize: 24, textAlign: 'center', fontWeight: 600 } }}
        />
        <TextInput
          aria-label={t('vehicle.plateNumber')}
          placeholder={t('vehicle.plateNumber')}
          value={plate.number}
          onChange={(e) => setPlate({ ...plate, number: e.currentTarget.value.replace(/\D/g, '') })}
          ref={numberRef}
          inputMode="numeric"
          enterKeyHint="done"
          autoComplete="off"
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || !onEnter) return;
            e.preventDefault();
            onEnter();
          }}
          maxLength={6}
          size="lg"
          data-autofocus={focus || undefined}
          classNames={{ input: unsure?.number ? 'plate-unsure' : undefined }}
          style={{ flex: 1 }}
          styles={{ input: { fontFamily: 'var(--font-plate)', fontSize: 24, letterSpacing: '0.08em', fontWeight: 600 } }}
        />
      </Group>
      {/* A car without a plate (v1.22): one tap, «Принять» lit; a number typed takes its place. */}
      {onNoPlate && !plate.number && (
        <div className="chip-row plate-none-row">
          <button
            type="button"
            className="chip"
            role="switch"
            aria-checked={!!noPlate}
            data-active={!!noPlate}
            data-no-plate-chip
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => (haptic('selection'), onNoPlate(!noPlate))}
          >
            <IconLicenseOff size={16} stroke={2} style={{ marginRight: 4, verticalAlign: -3 }} />
            {t('vehicle.noPlate')}
          </button>
        </div>
      )}
      {!plate.code && codes && codes.length > 0 && (
        <div className="chip-row plate-codes" data-plate-codes aria-label={t('vehicle.plateCode')}>
          {codes.map((c) => (
            <button key={c} type="button" className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => setPlate({ ...plate, code: c })}>
              {c}
            </button>
          ))}
        </div>
      )}
      {children}
    </Box>
  );
}

export type ShotState = 'reading' | 'read' | 'check' | 'none';

/** What the photo's badge says of a reading: read (green) only when sure of the code and the number. */
export const plateState = (found: PlateFound): ShotState => (found.sure && found.codeSure ? 'read' : 'check');

/**
 * The car's photo (v0.28 — «＋» → «Фото номера», or the camera on the plate): the plate is read off it on the phone; while
 * it reads, a light runs over it; then the plate is ringed where it was read — green when the readings agreed, orange
 * when it is to be checked. A tap takes it again, a hold picks one from the phone's photos; × lets it go. It becomes the
 * car's main photo with the job.
 */
export function CarShot({
  file,
  state,
  box,
  pick,
  onRemove,
  ai,
}: {
  file: Blob;
  state: ShotState;
  box?: PlateFound['box'];
  /** Take it again or choose another; none — the photo is only looked at (v1.115, the car's own on its job). */
  pick?: ReturnType<typeof usePhotoPick>;
  onRemove?: () => void;
  /** v1.99.1: «Проверить ИИ» — the garage's AI reads the plate only when asked. */
  ai?: { busy: boolean; onAsk: () => void };
}) {
  const { t } = useTranslation();
  // Made and let go by the same effect (an address made once and let go by a cleanup that runs twice would be dead).
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  const label = t(state === 'reading' ? 'newOrder.plateReading' : state === 'read' ? 'newOrder.plateRead' : state === 'check' ? 'newOrder.plateCheck' : 'newOrder.plateNone');
  const picture = (
    <span className="car-shot-frame">
      <img src={url} alt="" draggable={false} />
      {box && state !== 'reading' && <span className="car-shot-box" style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }} />}
      {state === 'reading' && <span className="car-shot-scan" aria-hidden />}
    </span>
  );
  return (
    <div className="car-shot rise-enter" data-state={state}>
      {pick ? (
        <button type="button" className="car-shot-img" aria-label={t('newOrder.retake')} {...pick.handlers} onClick={() => !pick.consumeClick() && pick.camera()}>
          {picture}
        </button>
      ) : (
        <div className="car-shot-img" data-still>
          {picture}
        </div>
      )}
      <span className="car-shot-badge" data-state={state} role="status" aria-label={label} title={label}>
        {state === 'reading' ? <Loader size={14} color="white" /> : state === 'read' ? <IconCheck size={17} stroke={3} /> : state === 'check' ? <IconAlertTriangle size={16} stroke={2.4} /> : <IconCameraOff size={16} stroke={2.2} />}
      </span>
      {ai && (
        <button type="button" className="car-shot-ai glass" data-plate-ai={ai.busy ? 'busy' : 'idle'} disabled={ai.busy} onClick={ai.onAsk}>
          <AiMark size={20} busy={ai.busy} />
          <span>{t(ai.busy ? 'newOrder.plateAiBusy' : 'newOrder.plateAi')}</span>
        </button>
      )}
      {onRemove && (
        <button type="button" className="car-shot-x glass" aria-label={t('newOrder.removePhoto')} onClick={onRemove}>
          <IconX size={18} stroke={2.2} />
        </button>
      )}
    </div>
  );
}
