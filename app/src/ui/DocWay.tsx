import { useTranslation } from 'react-i18next';
import { DOC_WAYS, type DocWay } from '../domain/docMessage';
import { haptic } from './haptics';

/** «Файл и текст · Только файл · Только текст» (v1.107): what of a document with its words goes — over the words, wherever one is sent. */
export function DocWayChips({ way, onWay }: { way: DocWay; onWay: (w: DocWay) => void }) {
  const { t } = useTranslation();
  return (
    <div className="chip-row wrap" role="radiogroup" aria-label={t('send.way.label')} data-doc-way={way}>
      {DOC_WAYS.map((w) => (
        <button
          key={w}
          type="button"
          role="radio"
          aria-checked={w === way}
          className="chip"
          data-active={w === way}
          data-doc-way-pick={w}
          onClick={() => {
            if (w !== way) haptic('selection');
            onWay(w);
          }}
        >
          {t(`send.way.${w}`)}
        </button>
      ))}
    </div>
  );
}
