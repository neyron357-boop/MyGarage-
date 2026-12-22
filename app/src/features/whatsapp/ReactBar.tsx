import { useTranslation } from 'react-i18next';
import { QUICK_REACTS } from '../../services/whatsapp';

/** The six reactions in a row (a PC's smiley beside a bubble, the phone's lifted message). */
export function ReactBar({ mine, onPick }: { mine?: string; onPick: (e: string) => void }) {
  const { t } = useTranslation();
  return (
    <span className="wa-react-bar" role="group" aria-label={t('wa.react')} data-wa-react-bar>
      {QUICK_REACTS.map((e) => (
        <button key={e} type="button" className="wa-react-pick" data-on={mine === e || undefined} onClick={() => onPick(e)} data-wa-react={e}>
          {e}
        </button>
      ))}
    </span>
  );
}
