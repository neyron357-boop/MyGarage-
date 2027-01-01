import { ActionIcon, Button, TextInput } from '@mantine/core';
import { IconArrowBackUp, IconArrowsUpDown, IconCheck, IconReportMoney } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { boxDay } from '../../domain/cash';
import { dubaiDate, formatDate } from '../../domain/dates';
import { formatAed } from '../../domain/money';
import { removeEntry, restoreEntry } from '../../services/entries';
import { closeCashDay, type cashState } from '../../services/money';
import { Money, MoneyInput, undoHere, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { DayReportSheet } from './DayReport';

const DIFF_REASONS = ['change', 'unwritten', 'owner'] as const;
const dayShown = (day: string) => formatDate(day).slice(0, 5);

/**
 * The cash box asks (v1.153, the owner 31/12: «Номер 25 вариант 3» — «Сошлось?»): «В ящике столько?» with the sum it should hold and what
 * it is made of — «Да, сошлось» closes the day. «Другая сумма» — a field in the card itself, at once how much is short or over, the
 * reason by a chip or typed, and the day is closed with it. Closed — «День закрыт», «Отменить» and the day's report where the buttons
 * were; it asks again only once cash moved. Which day it closes — `boxDay` (domain/cash.ts): yesterday's, when it was forgotten and
 * nothing moved since. «Внести / изъять» and «Отчёт дня» — signs in the corner. No window of its own.
 * `over` — the same card over «Отчёт дня», from its remark «Касса — ещё не пересчитана» (`CloseDaySheet`): no corner, counted — it closes.
 */
export function CashCount({ st, onMove, over }: { st: Awaited<ReturnType<typeof cashState>>; onMove?: () => void; over?: { onClosed: () => void; onChanged: () => void; onTyped: (is: boolean) => void } }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  // «Другая сумма»: the field; then why it is not the sum.
  const [step, setStep] = useState<'ask' | 'sum' | 'why'>('ask');
  const [actual, setActual] = useState<number>();
  const [why, setWhy] = useState('');
  const [report, setReport] = useState(false);
  const today = dubaiDate();
  const box = boxDay(st.lines.map((l) => l.date), st.lastClosing, today);
  const last = st.lastClosing;
  const diff = actual === undefined ? 0 : actual - st.expected;
  const back = () => {
    setStep('ask');
    setActual(undefined);
    setWhy('');
  };
  useEffect(() => over?.onTyped(actual !== undefined), [actual !== undefined]);
  // Closed on another device while the field was open here: nothing to ask any more.
  useEffect(() => {
    if (box.state === 'closed') back();
  }, [box.state]);

  const close = (fils: number, comment?: string) =>
    run(async () => {
      const c = await closeCashDay(fils, comment);
      haptic('success');
      back();
      if (over) {
        over.onClosed();
        return undoToast(t('cash.closed'), t('common.undo'), () => void removeEntry({ source: 'closing', id: c.id }).then(over.onChanged));
      }
      // «Отменить» stands in the card (`reopen`), as long as the day is closed.
      undoHere(() => void removeEntry({ source: 'closing', id: c.id }));
    });
  const reopen = () =>
    run(async () => {
      const gone = await removeEntry({ source: 'closing', id: last!.id });
      haptic('light');
      undoToast(t('cash.reopened'), t('common.undo'), () => void restoreEntry(gone));
    });
  const diffWords = (fils: number) => t(fils < 0 ? 'cash.short' : 'cash.over', { sum: formatAed(Math.abs(fils), undefined, false) });

  const corner = !over && (
    <div className="cash-corner">
      <ActionIcon size={44} radius="xl" variant="light" color="gray" aria-label={t('cash.addMovement')} title={t('cash.addMovement')} onClick={onMove} data-cash-move>
        <IconArrowsUpDown size={20} />
      </ActionIcon>
      {box.state === 'ask' && (
        <ActionIcon size={44} radius="xl" variant="light" color="gray" aria-label={t('dayReport.open')} title={t('dayReport.open')} onClick={() => setReport(true)} data-day-report-open>
          <IconReportMoney size={20} />
        </ActionIcon>
      )}
    </div>
  );

  return (
    <div className="surface cash-ask" data-cash-ask={box.state === 'closed' ? 'closed' : step} data-cash-day={box.day}>
      {box.state === 'closed' && last ? (
        <>
          {corner}
          <div className="cash-ask-head">
            <span className="cash-ask-ok" aria-hidden>
              <IconCheck size={18} stroke={2.6} />
            </span>
            {last.date === today ? t('cash.closed') : t('cash.closedDay', { date: dayShown(last.date) })}
          </div>
          <div className="cash-ask-sum">
            <Money fils={st.expected} display bare />
          </div>
          <div className="cash-ask-of">
            {last.diffFils !== 0 && (
              <b data-cash-diff={last.diffFils < 0 ? 'short' : 'over'}>
                {diffWords(last.diffFils)}
                {last.comment ? ` · ${last.comment}` : ''}
              </b>
            )}
            <span>{t(last.date === today ? 'cash.nextStart' : 'cash.dayStart')}</span>
          </div>
          <div className="cash-ask-go">
            <Button variant="light" color="gray" loading={busy} leftSection={<IconArrowBackUp size={19} />} onClick={reopen} data-cash-reopen>
              {t('common.undo')}
            </Button>
            {!over && (
              <Button leftSection={<IconReportMoney size={19} />} onClick={() => setReport(true)} data-day-report-open>
                {t('dayReport.open')}
              </Button>
            )}
          </div>
        </>
      ) : step === 'ask' ? (
        <>
          {corner}
          <div className="cash-ask-head">{t('cash.ask')}</div>
          <div className="cash-ask-sum">
            <Money fils={st.expected} display bare />
          </div>
          <div className="cash-ask-of">
            {/* What it is made of: what the last count left, what came, what went. */}
            {(st.inFils > 0 || st.outFils > 0) && (
              <span className="cash-ask-made" role="img" aria-label={t('cash.madeOf', { was: formatAed(st.opening), in: formatAed(st.inFils), out: formatAed(st.outFils) })}>
                <Money fils={st.opening} fw={400} bare />
                {st.inFils > 0 && <Money fils={st.inFils} c="green.7" signed bare />}
                {st.outFils > 0 && <Money fils={-st.outFils} c="var(--mantine-color-text)" bare />}
              </span>
            )}
            {st.expected < 0 && <span data-cash-minus>{t('ledger.cashMinus')}</span>}
            {box.day !== today && <span data-cash-closes>{t('cash.closes', { date: dayShown(box.day) })}</span>}
            {box.since && <span data-cash-since>{t('cash.since', { date: dayShown(box.since) })}</span>}
          </div>
          <div className="cash-ask-go">
            <Button variant="light" color="gray" onClick={() => setStep('sum')} data-cash-other>
              {t('cash.other')}
            </Button>
            {/* (less than nothing cannot be in it: something is not written — another amount) */}
            <Button loading={busy} disabled={st.expected < 0} leftSection={<IconCheck size={19} stroke={2.4} />} onClick={() => void close(st.expected)} data-cash-yes>
              {t('cash.yes')}
            </Button>
          </div>
        </>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (actual === undefined) return haptic('error');
            if (diff === 0) return void close(actual);
            if (step === 'sum') return setStep('why');
            if (!why.trim()) return haptic('error');
            void close(actual, why);
          }}
        >
          <div className="cash-ask-head">{t('cash.inBox')}</div>
          <div className="cash-ask-sum">
            <MoneyInput label={t('cash.inBox')} value={actual} onChange={setActual} big bare autoFocus />
          </div>
          <div className="cash-ask-of">
            <span className="cash-ask-made">
              {diff !== 0 && <b data-cash-diff={diff < 0 ? 'short' : 'over'}>{diffWords(diff)}</b>}
              <span className="tnum">{t('cash.ofSum', { sum: formatAed(st.expected, undefined, false) })}</span>
            </span>
          </div>
          {step === 'why' && diff !== 0 && (
            <div className="cash-ask-why">
              <div className="chip-row wrap" data-diff-reasons>
                {DIFF_REASONS.map((r) => (
                  <button key={r} type="button" className="chip" data-active={why === t(`cash.why.${r}`)} onClick={() => setWhy(t(`cash.why.${r}`))}>
                    {t(`cash.why.${r}`)}
                  </button>
                ))}
              </div>
              <TextInput aria-label={t('common.comment')} placeholder={t('common.comment')} value={why} onChange={(e) => setWhy(e.currentTarget.value)} enterKeyHint="done" />
            </div>
          )}
          <div className="cash-ask-go">
            <Button type="button" variant="light" color="gray" onClick={back} data-cash-back>
              {t('common.back')}
            </Button>
            <Button
              type="submit"
              loading={busy}
              disabled={actual === undefined || (step === 'why' && diff !== 0 && !why.trim())}
              leftSection={diff === 0 ? <IconCheck size={19} stroke={2.4} /> : undefined}
              data-cash-close
            >
              {diff === 0 ? t('cash.yes') : t(step === 'sum' ? 'cash.sayWhy' : 'cash.close')}
            </Button>
          </div>
        </form>
      )}
      {!over && <LazySheet opened={report}>{(o) => <DayReportSheet opened={o} onClose={() => setReport(false)} />}</LazySheet>}
    </div>
  );
}
