import { IconClock, IconRefresh, IconX } from '@tabler/icons-react';
import type { TFunction } from 'i18next';
import { useMemo, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { dubaiDate, dubaiTime } from '../../domain/dates';
import { laterMsgs, onLaterMsgs, type LaterMsg } from '../../services/waLater';
import { useOutboxKeys } from '../../services/waOutbox';
import { useWaSel } from '../../ui/waSel';

/** When a message put off goes, as the toast says it: «в 22:30», «завтра в 08:00». */
export function laterWhen(t: TFunction, at: number): string {
  const time = dubaiTime(new Date(at).toISOString());
  return dubaiDate(new Date(at)) === dubaiDate(new Date()) ? t('wa.confirm.at', { time }) : t('wa.confirm.atTomorrow', { time });
}

/**
 * Over the field (v1.104.1, замечание №103): this chat's messages put off by «Отправить позже» on this device — when each goes, its
 * words, «×» takes it back (the words return to the field); one that did not go — red, «Повторить». Gone — off by itself.
 */
export function LaterMsgs({ chatId, onBack, onRetry }: { chatId: string; onBack: (m: LaterMsg) => void; onRetry: (m: LaterMsg) => void }) {
  const { t } = useTranslation();
  const all = useSyncExternalStore(onLaterMsgs, laterMsgs);
  const mine = useMemo(() => all.filter((m) => m.chat === chatId).sort((a, b) => a.at - b.at), [all, chatId]);
  useOutboxKeys(mine.map((m) => m.key));
  // Only these items' states (the outbox changes with every message the server sends).
  const states = useWaSel((s) => mine.map((m) => s.outbox[m.key]?.state ?? '').join(',')).split(',');
  if (!mine.length) return null;
  return (
    <div className="wa-later" role="group" aria-label={t('wa.laterMsg.list')} data-wa-later>
      {mine.map((m, i) => {
        const failed = states[i] === 'failed';
        const going = states[i] === 'sending';
        return (
          <div key={m.key} className="wa-later-row" data-failed={failed || undefined} data-wa-later-row>
            <IconClock size={16} stroke={2} aria-hidden />
            <span className="wa-later-when tnum">{failed ? t('wa.laterMsg.failed') : going ? t('wa.laterMsg.going') : laterWhen(t, m.at)}</span>
            <span className="wa-later-text" dir="auto">
              {m.text}
            </span>
            {failed && (
              <button type="button" className="wa-icon-btn tap" aria-label={t('wa.retry')} onClick={() => onRetry(m)} data-wa-later-retry>
                <IconRefresh size={18} stroke={2} />
              </button>
            )}
            {!going && (
              <button type="button" className="wa-icon-btn tap" aria-label={t('wa.laterMsg.takeBack')} onClick={() => onBack(m)} data-wa-later-back>
                <IconX size={18} stroke={2} />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
