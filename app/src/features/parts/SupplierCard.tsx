import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { haptic } from '../../ui/haptics';
import { LiveCamera } from '../../ui/LiveCamera';

/*
 * The business card's camera (v1.74, the owner: «камеру с искусственным интеллектом… снял переднюю часть визитки и заднюю часть,
 * и ИИ автоматически создал карточку поставщика»): the app's own camera at once — a card-shaped frame, «1 / 2 · Лицевая сторона»,
 * the shutter; then «2 / 2 · Обратная сторона» (or «Без оборота»); the second shot closes it by itself. The phone's photos beside
 * the shutter — the two sides picked at once. What was taken goes to `onDone` (front first); nothing taken — only closed.
 */
export function CardCamera({ onDone, onClose }: { onDone: (sides: File[]) => void; onClose: () => void }) {
  const { t } = useTranslation();
  const got = useRef<File[]>([]);
  const [count, setCount] = useState(0);
  return (
    <LiveCamera
      label={t('suppliers.cardCam.title')}
      accept="image/*"
      burst={{ count, max: 2, doneLabel: count === 1 ? t('suppliers.cardCam.noBack') : undefined }}
      onShot={(file) => {
        if (got.current.length >= 2 || !file.type.startsWith('image/')) return;
        got.current = [...got.current, file];
        setCount(got.current.length);
        if (got.current.length === 1) haptic('success');
      }}
      onClose={() => (got.current.length ? onDone(got.current) : onClose())}
      overlay={() => <CardFrame step={count} />}
    />
  );
}

/** The card's frame over the picture, and which side is asked for now. */
function CardFrame({ step }: { step: number }) {
  const { t } = useTranslation();
  const side = step === 0 ? 'front' : 'back';
  return (
    <div className="card-cam" data-card-cam={side} aria-hidden>
      <div className="card-cam-step" key={side}>
        <span className="tnum card-cam-n">{Math.min(step + 1, 2)} / 2</span>
        {t(`suppliers.cardCam.${side}`)}
      </div>
      <div className="card-cam-frame" />
    </div>
  );
}
