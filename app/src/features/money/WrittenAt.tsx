import { IconLock } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useTranslation } from 'react-i18next';
import { dubaiDate, dubaiTime, formatMoment } from '../../domain/dates';
import type { LedgerEntry } from '../../domain/ledger';
import { writtenAtOfEntry } from '../../services/entries';

/*
 * When an operation was written down in the app (v1.115, the owner's note №136: «я могу добавить расход задним числом, но время записи
 * должно оставаться неизменённым, фиксированным»): the day, the clock to the second, a lock — nobody can change it; said «задним числом»
 * when the operation is of an earlier day.
 */
export function WrittenAt({ at, date }: { at: string; date: string }) {
  const { t } = useTranslation();
  return (
    <span className="written-at" data-written-at={at}>
      <IconLock size={14} stroke={1.8} aria-label={t('ledger.writtenFixed')} />
      <span className="tnum">{formatMoment(at)}</span>
      {dubaiDate(at) > date ? <span className="written-late">{t('ledger.backdated')}</span> : null}
    </span>
  );
}

/** The same for a line of «Учёт», read by its record — its place is held while it is read. */
export function EntryWritten({ entry }: { entry: Pick<LedgerEntry, 'source' | 'id' | 'date'> }) {
  const { t } = useTranslation();
  const at = useLiveQuery(() => writtenAtOfEntry(entry), [entry.source, entry.id, entry.date]);
  return (
    <div className="written-line" data-entry-written>
      {at ? (
        <>
          <span>{t('ledger.written')}</span> <WrittenAt at={at} date={entry.date} />
        </>
      ) : null}
    </div>
  );
}

/**
 * Under the day of an operation's row (v1.163, №37: «время встанет рядом с днём и останется неизменным, как вы просили (v1.115)»): written
 * down the same day — «записано в 11:18»; another day — the whole of it, with its lock.
 */
export function WrittenUnder({ entry }: { entry: Pick<LedgerEntry, 'source' | 'id' | 'date'> }) {
  const { t } = useTranslation();
  const at = useLiveQuery(() => writtenAtOfEntry(entry), [entry.source, entry.id, entry.date]);
  if (!at) return <span data-entry-written>{'\u00a0'}</span>;
  return (
    <span data-entry-written>
      {dubaiDate(at) === entry.date ? (
        <span data-written-at={at} title={`${formatMoment(at)} · ${t('ledger.writtenFixed')}`}>
          {t('ledger.writtenToday', { time: dubaiTime(at) })}
        </span>
      ) : (
        <>
          {t('ledger.written')} <WrittenAt at={at} date={entry.date} />
        </>
      )}
    </span>
  );
}
