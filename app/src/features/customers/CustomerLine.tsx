import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { lineIsEmpty, type CustomerLine } from '../../domain/customerLine';
import { dubaiDate, monthLong, monthSince } from '../../domain/dates';
import { formatAed } from '../../domain/money';
import type { Lang } from '../../domain/types';
import { lineKey, loadCustomerLines } from '../../services/customerLine';
import { batched, useBatched } from '../../ui/batched';
import { useLang } from '../../ui/hooks';
import { statusTime, statusWords, StatusTag } from '../job/phase';
import { PlateText } from '../../ui/components';

/*
 * The customer in one line (v1.54, the status audit, С6): «Должен 12 450 · ноябрь · Camry у нас — Ждём ответ · 2 ч» — on the customer's
 * card, a found customer, the head of their chat and its «＋». What it says — only domain/customerLine.ts.
 */

/** A month of a debt, said short: «ноябрь» (this year), «ноябрь 2025»; several — «с октября». */
function monthsWord(months: string[], lang: Lang, t: TFunction): string {
  if (!months.length) return '';
  const year = dubaiDate().slice(0, 4);
  const trim = (s: string, m: string) => (m.startsWith(year) ? s.replace(` ${m.slice(0, 4)}`, '') : s);
  const low = (s: string) => (lang === 'ru' ? s.charAt(0).toLowerCase() + s.slice(1) : s);
  if (months.length === 1) return low(trim(monthLong(months[0], lang), months[0]));
  return t('cline.since', { month: low(trim(monthSince(months[0], lang), months[0])) });
}

/** What they owe, in words: «Должен 12 450 · ноябрь», and how long past the term. */
function debtWords(l: CustomerLine, lang: Lang, t: TFunction): string {
  return [t('cline.owes', { sum: formatAed(l.owesFils, lang) }), monthsWord(l.months, lang, t), l.lateDays > 0 ? t('debt.lateDays', { n: l.lateDays }) : ''].filter(Boolean).join(' · ');
}

/** The whole line as text (the head of a chat, one line). */
/** (`short` — a phone's chat head, v1.83: «Kia Sportage · В работе»: «у нас» and the hours cut the status off there.) */
export function customerLineText(l: CustomerLine, lang: Lang, t: TFunction, short = false): string {
  const cars = l.cars.map((c) => {
    if (short) return `${c.name} · ${statusWords(t, c.status)}`;
    const time = statusTime(c.status, lang, t, c.bookedFor);
    return `${c.name}${c.status.where === 'here' ? ` ${t('cline.here')}` : ''} — ${statusWords(t, c.status)}${time ? ` · ${time}` : ''}`;
  });
  return [l.owesFils ? debtWords(l, lang, t) : '', ...cars].filter(Boolean).join(' · ');
}

/** What the line is read from: a write elsewhere (a chat studied, a photo) does not read it again. */
const LINE_TABLES = ['orders', 'items', 'invoices', 'payments', 'debts', 'historyInvoices', 'incomes', 'versions', 'decisions', 'customers', 'vehicles'];

/** The lines on the screen, read together (v1.108, ui/batched.ts) and calmly (v0.92): when their tables change, at most every 3 s. */
const lines = batched<CustomerLine>(
  LINE_TABLES,
  (keys) =>
    loadCustomerLines(
      keys.map((k) => {
        const [customerId, debt] = k.split('|');
        return { customerId, debtOnly: !!debt };
      }),
    ),
  3000,
);

/**
 * A customer's line (undefined while it is read) — only on the screen in front; the head of a chat and a list of found customers stay
 * light while WhatsApp writes all the time. `debtOnly` — a car found in the search: the owner's debt only, their jobs are not read.
 */
export function useCustomerLine(customerId: string | undefined, debtOnly = false): CustomerLine | undefined {
  return useBatched(lines, customerId && lineKey(customerId, debtOnly));
}

/**
 * The line drawn: the debt (red past its term), then each car in the garage with its status. `debt` — the debt only (a car's row).
 * `onCar` (v1.140, the audit of 30/12, №38) — the customer's page: each car with its number, a tap opens its job.
 */
export function CustomerLineView({ line, debt, max = 3, onCar }: { line: CustomerLine; debt?: boolean; max?: number; onCar?: (orderId: string) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const cars = debt ? [] : line.cars;
  if (!line.owesFils && !cars.length) return null;
  return (
    <span className="customer-line" data-customer-line>
      {line.owesFils > 0 && (
        <span className="cl-debt tnum" data-late={line.lateDays > 0 || undefined} data-cl-debt>
          {debtWords(line, lang, t)}
        </span>
      )}
      {cars.slice(0, max).map((c) => {
        const time = statusTime(c.status, lang, t, c.bookedFor);
        const inside = (
          <>
            {onCar && c.plate && <PlateText plate={c.plate} size="xs" />}
            <span className="cl-car-name">
              {c.name}
              {c.status.where === 'here' ? ` ${t('cline.here')}` : ''}
            </span>
            <StatusTag status={c.status}>{time ? <span data-late={c.status.late || undefined}> · {time}</span> : null}</StatusTag>
          </>
        );
        return onCar ? (
          <button key={c.orderId} type="button" className="cl-car tap" onClick={() => onCar(c.orderId)} data-cl-car={c.status.kind}>
            {inside}
          </button>
        ) : (
          <span key={c.orderId} className="cl-car" data-cl-car={c.status.kind}>
            {inside}
          </span>
        );
      })}
      {cars.length > max && <span className="cl-more">{t('cline.more', { n: cars.length - max })}</span>}
    </span>
  );
}

/** A customer's line read and drawn (nothing while it is read or when there is nothing to say). */
export function CustomerLineOf({ customerId, debt, max, onCar }: { customerId: string; debt?: boolean; max?: number; onCar?: (orderId: string) => void }) {
  const line = useCustomerLine(customerId, !!debt);
  if (!line || lineIsEmpty(line)) return null;
  return <CustomerLineView line={line} debt={debt} max={max} onCar={onCar} />;
}
