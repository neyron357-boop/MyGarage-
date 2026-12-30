import { Box, Button, Group, Modal, Stack, Text } from '@mantine/core';
import { IconBrandWhatsapp, IconCalendarCheck, IconCalendarDollar, IconCalendarMonth, IconCash, IconChevronDown, IconClockDollar, IconFileInvoice, IconFileTypePdf, IconFileZip, IconLock, IconReceipt, IconTicket, IconTrash, IconUser, IconUserDollar } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import type { TFunction } from 'i18next';
import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { db } from '../../db/db';
import { daysBetween, dubaiDate, formatDate, monthLong } from '../../domain/dates';
import { accountDue, billingOf, byMonths, creditMonths, creditSince, debtorLateDays, monthMoved, overdue, payDayOf, shopBeside, spread, type Creditor, type DebtJob, type DebtMonth, type Debtor } from '../../domain/debts';
import { creditEntry } from '../../domain/ledger';
import { pickOf } from '../../domain/lenders';
import type { VoucherHolder } from '../../domain/voucher';
import { keepTogether, NBSP } from '../../domain/nbsp';
import { expenseNoteLine } from '../../domain/paperLines';
import { formatAed } from '../../domain/money';
import { formatPhone } from '../../domain/phone';
import { formatPlate } from '../../domain/plates';
import type { Customer, ExpenseCategory, PayMethod } from '../../domain/types';
import { companyDebtOf, loadCreditors, loadCustomerMonths, loadDebtors, payCredit, type CompanyDebt } from '../../services/debts';
import { loadVouchers, payOver, takeFromVoucher, undoPayments } from '../../services/vouchers';
import { openWhatsApp } from '../../services/messages';
import { debtInvoicesZip, debtorsPdf } from '../../services/debtDocs';
import { openPdf } from '../../services/documents';
import { removeEntry, restoreEntry } from '../../services/entries';
import { remindDebtors } from '../../services/debtRemind';
import { waReady } from '../../services/whatsapp';
import { useWaSel } from '../../ui/waSel';
import { EmptyState, List, ListRow, Money, MoneyInput, PageSkeleton, PersonAvatar, PlateLine, undoToast } from '../../ui/components';
import { DayPill } from '../../ui/DateFields';
import { FirstRows } from '../../ui/firstRows';
import { Fold } from '../../ui/Fold';
import { useKeepTyped } from '../../ui/keepTyped';
import { useMoreRows } from '../../ui/moreRows';
import { haptic } from '../../ui/haptics';
import { useAction, useLang, usePhone, useScreenLiveQuery } from '../../ui/hooks';
import { LazySheet, SheetFor } from '../../ui/lazy';
import { shareOrDownload } from '../../ui/share';
import { useTabSwipe } from '../../ui/tabSwipe';
import { SimpleGrid } from '../../ui/SimpleGrid';
import { EntryDetails } from './LedgerTab';
import { EntrySheet, PursePicker, wayLabel, type EntryPreset } from './MoneyEntry';
import { ExpenseSeller } from './ExpenseSeller';
import { OwePaperSheet } from './OwePaper';
import { Proofs } from './Proofs';
import { EntryWritten } from './WrittenAt';
import { VoucherList, VoucherOffer, VoucherTaken } from './Vouchers';
import { ExpenseOwedTo, LenderSheet } from './OwedTo';
import { SignField, type SignFieldHandle } from './PaidSign';
import { StatementSheet } from './Statement';
import { expenseCatName } from '../../domain/expenseCats';

/*
 * Who owes whom (v0.20): the customers' debts as one card per customer — the board's "Debts" and "Money → Debts"
 * show the same cards with the same sums (services/debts.ts) — and the garage's own debts, the expenses taken on
 * credit, paid off in full or in parts.
 */

const tint = (color: string) => ({ background: `var(--mantine-color-${color}-6)` });
export const customerName = (c: Pick<Customer, 'type' | 'companyName' | 'name'>) => (c.type === 'company' && c.companyName ? c.companyName : c.name);

/**
 * A job a customer still owes on, in its card: the car, its number and day, the signed date; a tap opens the job.
 */
function DebtJobRow({ j, indent, account }: { j: DebtJob; indent?: boolean; /** On account (v1.53): its month says the term, not the day signed on its paper. */ account?: boolean }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const late = overdue(j.dueDate, dubaiDate());
  // v1.56.5: the work's day, when another than its invoice's.
  const worked = !!j.workedAt && dubaiDate(j.workedAt) !== dubaiDate(j.since);
  return (
    <ListRow
      chevron
      data-route={`/orders/${j.order.id}`} onClick={() => navigate(`/orders/${j.order.id}`)}
      left={indent ? <span className="row-indent" aria-hidden /> : undefined}
      title={[j.vehicle.make, j.vehicle.model].filter(Boolean).join(' ') || formatPlate(j.vehicle.plate, lang)}
      subtitle={
        <Stack gap={2} align="flex-start">
          {/* v1.56.5 (the owner: «так же как и день работы, день инвойса должен быть виден»): with an invoice — its day in words;
              without — the day as before (under its month, v0.62, the day is enough). */}
          <PlateLine plate={j.vehicle.plate}>{j.invoicedAt ? `№${j.order.number}` : `№${j.order.number} · ${indent ? formatDate(j.since).slice(0, 5) : formatDate(j.since)}`}</PlateLine>
          {(j.invoicedAt || worked) && (
            <>
              {j.invoicedAt && (
                <Text span inherit data-debt-invoiced>
                  {t('debt.invoicedOn', { date: formatDate(j.invoicedAt) })}
                </Text>
              )}
              {/* v1.56.4 (the owner: «долги по инвойсу, но чтобы в заказе отображалась дата работы»): the work in another month than
                  its invoice — its day said; the debt stays in the invoice's month. */}
              {worked && j.workedAt && (
                <Text span inherit c={monthMoved(j) ? 'orange.7' : undefined} data-debt-worked>
                  {t('debt.workOn', { date: formatDate(j.workedAt) })}
                </Text>
              )}
            </>
          )}
          {j.dueDate && !account && (
            <Text span inherit c={late ? 'red' : undefined}>
              {t('debt.until', { date: formatDate(j.dueDate) })}
              {late ? ` · ${t('debt.overdue')}` : ''}
            </Text>
          )}
        </Stack>
      }
      right={<Money fils={j.dueFils} size="sm" roll />}
    />
  );
}

/**
 * Under a name: the facts, then the phone. A phone (v1.123): the number a line of its own on both tabs — it opened the second line with a
 * «·» on one of them and closed the first with one on the other. (<br />, not two blocks: the two-line cut is of one flow.)
 * «·» goes with the part after it (Ф6: the cut line ended «1 заказ ·…»).
 */
function factsAndPhone(facts: string[], phone: string | undefined, small: boolean): ReactNode {
  const said = facts.filter(Boolean).map(keepTogether).join(` ·${NBSP}`);
  const tel = phone ? keepTogether(formatPhone(phone)) : '';
  if (!small) return [said, tel].filter(Boolean).join(` ·${NBSP}`);
  return (
    <>
      {said}
      {said && tel && <br />}
      {tel}
    </>
  );
}

/**
 * One customer and what they owe (v0.30: folded — the name and the total; a tap unfolds it): each car with what each of
 * its jobs still owes, and the papers — take a payment, one sheet for all of it (a statement), every invoice in a .zip,
 * the customer's card.
 *
 * v0.62 (the user: «оплаты долгов компаний и клиентов по месяцам, выбор месяца и оплата — за некоторые месяцы инвойсы
 * оплачены»): what it owes by month, the oldest first — a month's row (what is left of it, «из» what its invoices came
 * to) opens the payment with that month picked and its sum; its jobs under it. The months paid (every invoice of them)
 * are folded under the ones owed. One month of this app's jobs only — the jobs as they were, by car (`byMonths`).
 */
const DebtorCard = memo(function DebtorCard({ d, onPay }: { d: Debtor; onPay: (customerId: string, month?: DebtMonth) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const { run, busy } = useAction();
  const [open, setOpen] = useState(false);
  const [past, setPast] = useState(false);
  const small = usePhone();
  const today = dubaiDate();
  const name = customerName(d.customer) || t('customer.noName');
  const jobs = d.cars.reduce((n, c) => n + c.jobs.length, 0);
  const before = d.history.reduce((n, m) => n + m.dues.length, 0);
  // How long past its term (v0.99, audit Ф37): said, not only a red dot. v1.53: a customer on account — its months' terms.
  const lateDays = lateBy(d, today);
  const late = lateDays > 0;
  const account = billingOf(d.customer) === 'month';
  // On account (v1.53) — always by month, each with its term («до 15/12», red once past).
  const monthly = account || byMonths(d.months);
  const termOf = (month: string) => (account ? accountDue(month, payDayOf(d.customer)) : undefined);
  // Every month of its papers, read only once the card is opened (a card folded reads nothing more).
  const papers = useScreenLiveQuery(() => (open ? loadCustomerMonths(d.customer.id) : undefined), [open, d.customer.id]);
  const came = new Map((papers ?? []).map((m) => [m.month, m.totalFils]));
  const owing = new Set(d.months.map((m) => m.month));
  const paid = (papers ?? []).filter((m) => m.dueFils <= 0 && !owing.has(m.month)).reverse();
  // The statement (v1.36): its sheet — the invoices picked, the charges beside them, the invoices after it in one file.
  const [stating, setStating] = useState(false);
  const archive = () => run(async () => shareOrDownload(await debtInvoicesZip(d.customer.id)));
  // v0.99 (audit Ф35): the reminder in the customer's language with the statement — to «Проверить и отправить», where
  // it is seen and sent by a tap (nothing goes by itself, v0.84.4).
  const waOn = useWaSel(waReady);
  const to = d.customer.whatsapp || d.customer.phone;
  const remind = () =>
    run(async () => {
      await remindDebtors([d.customer.id]);
      haptic('light');
    });
  return (
    <List className={open ? "debt-card is-open" : "debt-card"}>
      <ListRow
        onClick={() => setOpen((o) => !o)}
        left={<PersonAvatar name={name} company={d.customer.type === 'company'} />}
        title={
          <Text span inherit fw={600} lineClamp={2}>
            {name}
          </Text>
        }
        // v1.39 (design audit 02/12, С6/С7): how late first — at the end the cut took it («… · просрочен 1 д»); the parts joined
        // by no-break spaces inside («1 машина», «90 000 км» do not break across lines).
        subtitle={factsAndPhone(
          [
            lateDays > 0 ? t('debt.lateDays', { n: lateDays }) : '',
            d.cars.length ? t('debt.cars', { count: d.cars.length }) : '',
            jobs ? t('debt.jobs', { count: jobs }) : '',
            before ? t('history.count', { count: before }) : '',
          ],
          d.customer.phone,
          small,
        )}
        right={
          <Group gap={6} wrap="nowrap" aria-expanded={open}>
            <Money fils={d.totalFils} c="red" fw={700} roll />
            {late && <span className="debt-late-dot" title={t('debt.overdue')} />}
            <IconChevronDown size={18} className="debt-fold" color="var(--app-label-3)" aria-hidden />
          </Group>
        }
      />
      {/* (made when it is first opened, its long lists in two steps — v1.108) */}
      <Fold open={open} lazy>
      <FirstRows
        rows={monthly
        ? d.months.flatMap((m) => {
            const of = came.get(m.month) ?? 0;
            const term = termOf(m.month);
            const behind = overdue(term, today);
            return [
                // A month: what is left of it; a tap — its works by day (v0.69, «нажал — открылись все работы по
                // датам»), where it is paid, closed, and a job forgotten added. Its invoices from before the app are in it.
                <ListRow
                  key={m.month}
                  chevron
                  data-route={`/money/months?who=${d.customer.id}&month=${m.month}`} onClick={() => navigate(`/money/months?who=${d.customer.id}&month=${m.month}`)}
                  left={
                    <span className="row-icon" style={tint(d.customer.lockedMonths?.includes(m.month) ? 'gray' : 'green')} aria-hidden>
                      {d.customer.lockedMonths?.includes(m.month) ? <IconLock size={19} stroke={2} /> : <IconCalendarDollar size={19} stroke={2} />}
                    </span>
                  }
                  title={
                    <Text span inherit fw={600} data-debt-month={m.month}>
                      {monthLong(m.month, lang)}
                    </Text>
                  }
                  subtitle={
                    <>
                      {term && (
                        <Text span inherit c={behind ? 'red' : undefined} data-debt-term={behind ? 'late' : 'due'}>
                          {behind ? t('debt.lateDays', { n: daysBetween(term, today) }) : t('debt.until', { date: formatDate(term).slice(0, 5) })}
                          {' · '}
                        </Text>
                      )}
                      {[m.jobs.length ? t('debt.jobs', { count: m.jobs.length }) : '', m.history.length ? t('history.count', { count: m.history.length }) : '', of > m.dueFils ? t('debt.ofTotal', { sum: formatAed(of) }) : ''].filter(Boolean).join(' · ')}
                    </>
                  }
                  right={<Money fils={m.dueFils} size="sm" c="red" fw={600} roll />}
                />,
                ...m.jobs.map((j) => <DebtJobRow key={j.order.id} j={j} indent account={account} />),
            ];
          })
        : d.cars.flatMap((car) => car.jobs.map((j) => <DebtJobRow key={j.order.id} j={j} />))}
      />
      {/* The months paid (v0.62, «за некоторые месяцы инвойсы оплачены»): folded under the debts, the latest first. */}
      {paid.length > 0 && (
        <ListRow
          onClick={() => setPast((p) => !p)}
          title={
            <Text span inherit c="dimmed" fw={500} data-months-paid={paid.length}>
              {t('debt.monthsPaid', { count: paid.length })}
            </Text>
          }
          right={<IconChevronDown size={18} color="var(--app-label-3)" style={{ transform: past ? 'rotate(180deg)' : undefined, transition: 'transform var(--dur-2) var(--ease-out)' }} aria-hidden />}
        />
      )}
      {/* (The card's fold pins no height — ui/Fold.tsx: the months unfolded here push its tiles down, nothing is cut.) */}
      {past && (
        <div className="rise-enter">
          {paid.map((m) => (
            <ListRow
              key={m.month}
              chevron
              data-route={`/money/months?who=${d.customer.id}&month=${m.month}`} onClick={() => navigate(`/money/months?who=${d.customer.id}&month=${m.month}`)}
              left={
                <span className="row-icon" style={tint('teal')} aria-hidden>
                  <IconCalendarCheck size={19} stroke={2} />
                </span>
              }
              title={
                <Text span inherit c="dimmed" data-month-paid={m.month}>
                  {monthLong(m.month, lang)}
                </Text>
              }
              subtitle={t('history.count', { count: m.count })}
              right={<Money fils={m.totalFils} size="sm" c="dimmed" />}
            />
          ))}
        </div>
      )}
      <div className="debt-actions" data-n={jobs > 0 ? 6 : 5}>
        <button type="button" className="action-tile" onClick={() => onPay(d.customer.id)}>
          <span className="tile-icon" style={{ '--c': 'var(--mantine-color-green-6)' } as React.CSSProperties}>
            <IconCash size={21} stroke={1.9} aria-hidden />
          </span>
          <span>{t('debt.takeShort')}</span>
        </button>
        {waOn && to && (
          <button type="button" className="action-tile" disabled={busy} onClick={() => void remind()} data-debt-remind>
            <span className="tile-icon" style={{ '--c': 'var(--mantine-color-green-6)' } as React.CSSProperties}>
              <IconBrandWhatsapp size={21} stroke={1.9} aria-hidden />
            </span>
            <span>{t('debt.remind')}</span>
          </button>
        )}
        {/* Every month of its works (v0.69): open each, close a month, add a job forgotten. */}
        <button type="button" className="action-tile" data-debtor-months data-route={`/money/months?who=${d.customer.id}`} onClick={() => navigate(`/money/months?who=${d.customer.id}`)}>
          <span className="tile-icon" style={{ '--c': 'var(--mantine-color-indigo-6)' } as React.CSSProperties}>
            <IconCalendarMonth size={21} stroke={1.9} aria-hidden />
          </span>
          <span>{t('months.tile')}</span>
        </button>
        {/* Its payments (v0.62.2): what it paid, when, for which months, what was left after each. */}
        <button type="button" className="action-tile" data-debtor-payments data-route={`/money/payments?side=owed&who=${d.customer.id}`} onClick={() => navigate(`/money/payments?side=owed&who=${d.customer.id}`)}>
          <span className="tile-icon" style={{ '--c': 'var(--mantine-color-teal-6)' } as React.CSSProperties}>
            <IconReceipt size={21} stroke={1.9} aria-hidden />
          </span>
          <span>{t('debtPays.tile')}</span>
        </button>
        <button type="button" className="action-tile" onClick={() => setStating(true)} data-debtor-statement>
          <span className="tile-icon" style={{ '--c': 'var(--mantine-color-grape-6)' } as React.CSSProperties}>
            <IconFileInvoice size={21} stroke={1.9} aria-hidden />
          </span>
          <span>{t('debt.statement')}</span>
        </button>
        {/* The invoices of this app's jobs (those from before it are in the customer's monthly reports). */}
        {jobs > 0 && (
          <button type="button" className="action-tile" disabled={busy} onClick={() => void archive()}>
            <span className="tile-icon" style={{ '--c': 'var(--mantine-color-cobalt-6)' } as React.CSSProperties}>
              <IconFileZip size={21} stroke={1.9} aria-hidden />
            </span>
            <span>{t('debt.zip')}</span>
          </button>
        )}
        <button type="button" className="action-tile" data-route={`/customers/${d.customer.id}`} onClick={() => navigate(`/customers/${d.customer.id}`)}>
          <span className="tile-icon" style={{ '--c': 'var(--mantine-color-indigo-6)' } as React.CSSProperties}>
            <IconUser size={21} stroke={1.9} aria-hidden />
          </span>
          <span>{t('debt.customerCard')}</span>
        </button>
      </div>
      </Fold>
      <LazySheet opened={stating}>{(o) => <StatementSheet customerId={d.customer.id} opened={o} onClose={() => setStating(false)} />}</LazySheet>
    </List>
  );
});

/**
 * The customers who owe, one card each — whoever owes most first. A car or a job opens the job; "Take payment"
 * opens money in as a debt payment of that customer (spread over their jobs, the oldest first); a month (v0.62) — the
 * same with that month picked and what it owes offered.
 */
/** Days past the furthest term among the customer's debts — one rule with the customer's line (`debtorLateDays`). */
const lateBy = debtorLateDays;

export function DebtorList({ debtors }: { debtors: Debtor[] }) {
  const [pay, setPay] = useState<EntryPreset | null>(null);
  // Overdue first, the longest overdue on top (v0.99, audit Ф37); the rest as they come — whoever owes most.
  const today = dubaiDate();
  const ordered = [...debtors].sort((a, b) => lateBy(b, today) - lateBy(a, today));
  // (v1.108: thirty cards of debts — the first ones with the screen, the next as it is scrolled)
  const drawn = useMoreRows(ordered.length, '', 8);
  return (
    <>
      <Stack gap="md" className="debt-cards">
        {ordered.slice(0, drawn.limit).map((d) => (
          <DebtorCard key={d.customer.id} d={d} onPay={(customerId, m) => setPay(m ? { debt: { customerId, months: [m.month] }, amountFils: m.dueFils } : { debt: { customerId } })} />
        ))}
      </Stack>
      {drawn.more()}
      <SheetFor value={pay} keyboard>{(p, o) => <EntrySheet opened={o} onClose={() => setPay(null)} preset={p} />}</SheetFor>
    </>
  );
}

function useCategoryName(cats?: ExpenseCategory[]) {
  const { t } = useTranslation();
  const lang = useLang();
  return (id: string) => {
    const c = cats?.find((x) => x.id === id);
    return c ? expenseCatName(c, lang) : t('ledger.out');
  };
}

/** What the garage owes: each expense on credit with what is left of it; a tap opens it to pay. */
export function CompanyDebtList({ list, cats, onOpen }: { list: CompanyDebt[]; cats?: ExpenseCategory[]; onOpen: (expenseId: string) => void }) {
  const { t } = useTranslation();
  const catName = useCategoryName(cats);
  return (
    <List animate>
      {list.map(({ expense: e, paid, leftFils }) => (
        <ListRow
          key={e.id}
          chevron
          onClick={() => onOpen(e.id)}
          left={
            <span className="row-icon" style={tint('orange')} aria-hidden>
              <IconClockDollar size={19} stroke={2} />
            </span>
          }
          title={[catName(e.categoryId), e.vendor].filter(Boolean).join(' · ')}
          subtitle={[formatDate(e.date), paid.length ? t('debt.ofTotal', { sum: formatAed(e.amountFils) }) : '', expenseNoteLine(e) ?? ''].filter(Boolean).join(' · ')}
          right={<Money fils={leftFils} size="sm" c="orange.7" roll />}
        />
      ))}
    </List>
  );
}

/**
 * Whom the garage owes (v0.50.2, the user: «один поставщик — раскрывающийся список, а там его кредиты»; v0.61: a person
 * who paid for the garage too — «если один человек несколько раз платил в долг в разное время на разные расходы»):
 * folded — the name and what is owed to him all; a tap unfolds his credits (each opens to pay it, or to see it), the
 * oldest first — for a person, where each was bought — and the ones paid off already under them; «Оплата» — one sum to
 * him, spread over his credits the oldest first; WhatsApp; a person's name and phone («Контакт»).
 */
const CreditorCard = memo(function CreditorCard({ c, voucher, catName, onOpen, onPay, onContact, onPaper }: { c: Creditor<CompanyDebt>; /** Our money he keeps (v1.127). */ voucher?: VoucherHolder; catName: (id: string) => string; onOpen: (expenseId: string) => void; onPay: (c: Creditor<CompanyDebt>, month?: string) => void; onContact: (c: Creditor<CompanyDebt>) => void; onPaper: (key: string) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [past, setPast] = useState(false);
  const { run, busy } = useAction();
  const small = usePhone();
  const phone = c.phone;
  const setOff = Math.min(voucher?.leftFils ?? 0, c.leftFils);
  // A credit says where it was bought when the seller is not who is owed (a person; v1.111 — another supplier who paid).
  const where = (e: CompanyDebt['expense']) => shopBeside(e, c) ?? '';
  // v0.62: credits of two months or more — by month (a supplier's monthly statement); a month's row pays that month.
  const months = creditMonths(c.credits);
  // A month's row shows its credits (v1.18.3, audit Д4: it opened the payment at once); paying — «Оплатить» below.
  const [shownMonths, setShownMonths] = useState<string[]>([]);
  const credit = ({ expense: e, paid, leftFils }: CompanyDebt, indent?: boolean) => (
    <ListRow
      key={e.id}
      chevron
      onClick={() => onOpen(e.id)}
      left={indent ? <span className="row-indent" aria-hidden /> : undefined}
      title={[formatDate(e.date), catName(e.categoryId)].join(' · ')}
      subtitle={[where(e), paid.length ? t('debt.ofTotal', { sum: formatAed(e.amountFils) }) : '', expenseNoteLine(e) ?? ''].filter(Boolean).join(' · ') || undefined}
      right={<Money fils={leftFils} size="sm" c="orange.7" roll />}
    />
  );
  return (
    <List className={open ? 'debt-card is-open' : 'debt-card'} data-creditor={c.name}>
      <ListRow
        onClick={() => setOpen((o) => !o)}
        left={<PersonAvatar name={c.name} company={!c.lender} />}
        title={
          <Text span inherit fw={600} lineClamp={2}>
            {c.name}
          </Text>
        }
        subtitle={
          small
            ? factsAndPhone([t('debt.credits', { count: c.credits.length }), formatDate(c.credits[0].expense.date)], phone, small)
            : [phone ? formatPhone(phone) : '', t('debt.credits', { count: c.credits.length }), formatDate(c.credits[0].expense.date)].filter(Boolean).join(' · ')
        }
        right={
          <Group gap={6} wrap="nowrap" aria-expanded={open}>
            <Money fils={c.leftFils} c="orange.7" fw={700} roll />
            <IconChevronDown size={18} className="debt-fold" color="var(--app-label-3)" aria-hidden />
          </Group>
        }
      />
      {/* He keeps our money and we owe him: set one off against the other (v1.127) — in sight, folded or not. */}
      {setOff > 0 && (
        <Box px="md" pb="sm">
          <Button
            variant="light"
            color="teal"
            fullWidth
            loading={busy}
            leftSection={<IconTicket size={19} />}
            data-voucher-use={setOff}
            onClick={() =>
              void run(async () => {
                const took = await takeFromVoucher(c.credits.map((d) => d.expense.id));
                haptic('success');
                undoToast(`${t('voucher.done', { sum: formatAed(setOff) })} · ${c.name}`, t('common.undo'), () => void undoPayments(took));
              })
            }
          >
            {`${t('voucher.title')} · ${t('voucher.use', { sum: formatAed(setOff) })}`}
          </Button>
        </Box>
      )}
      <Fold open={open} lazy>
        <FirstRows rows={months.length > 1
          ? months.flatMap((m) => [
                <ListRow
                  key={m.month}
                  onClick={() => setShownMonths((x) => (x.includes(m.month) ? x.filter((y) => y !== m.month) : [...x, m.month]))}
                  left={
                    <span className="row-icon" style={tint('red')} aria-hidden>
                      <IconCalendarDollar size={19} stroke={2} />
                    </span>
                  }
                  title={
                    <Text span inherit fw={600} data-credit-month={m.month}>
                      {monthLong(m.month, lang)}
                    </Text>
                  }
                  subtitle={t('debt.credits', { count: m.credits.length })}
                  right={
                    <Group gap={6} wrap="nowrap" aria-expanded={shownMonths.includes(m.month)}>
                      <Money fils={m.leftFils} size="sm" c="orange.7" fw={600} roll />
                      <IconChevronDown size={16} color="var(--app-label-3)" style={{ transform: shownMonths.includes(m.month) ? 'rotate(180deg)' : undefined }} aria-hidden />
                    </Group>
                  }
                />,
                ...(shownMonths.includes(m.month) ? m.credits.map((d) => credit(d, true)) : []),
            ])
          : c.credits.map((d) => credit(d))}
        />
        {/* What was owed to him and is paid off already (v0.61): the whole story with him, folded under the debts. */}
        {c.settled.length > 0 && (
          <ListRow
            onClick={() => setPast((p) => !p)}
            title={
              <Text span inherit c="dimmed" fw={500} data-settled={c.settled.length}>
                {t('owed.settled', { count: c.settled.length })}
              </Text>
            }
            right={<IconChevronDown size={18} color="var(--app-label-3)" style={{ transform: past ? 'rotate(180deg)' : undefined, transition: 'transform var(--dur-2) var(--ease-out)' }} aria-hidden />}
          />
        )}
        {past && (
          <div className="rise-enter">
            {c.settled.map(({ expense: e }) => (
              <ListRow
                key={e.id}
                chevron
                onClick={() => onOpen(e.id)}
                title={
                  <Text span inherit c="dimmed">
                    {[formatDate(e.date), catName(e.categoryId)].join(' · ')}
                  </Text>
                }
                subtitle={[where(e), expenseNoteLine(e) ?? ''].filter(Boolean).join(' · ') || undefined}
                right={<Money fils={e.amountFils} size="sm" c="dimmed" />}
              />
            ))}
          </div>
        )}
        <div className="debt-actions" data-n={phone && c.lender ? '3+2' : phone || c.lender ? 4 : 3}>
          <button type="button" className="action-tile" data-pay-supplier onClick={() => onPay(c)}>
            <span className="tile-icon" style={{ '--c': 'var(--mantine-color-red-6)' } as React.CSSProperties}>
              <IconCash size={21} stroke={1.9} aria-hidden />
            </span>
            <span>{t('debt.takeShort')}</span>
          </button>
          {/* What was paid to him (v0.62.2), when, and what was left after each. */}
          <button type="button" className="action-tile" data-creditor-payments data-route={`/money/payments?side=owe&who=${encodeURIComponent(c.key)}`} onClick={() => navigate(`/money/payments?side=owe&who=${encodeURIComponent(c.key)}`)}>
            <span className="tile-icon" style={{ '--c': 'var(--mantine-color-teal-6)' } as React.CSSProperties}>
              <IconReceipt size={21} stroke={1.9} aria-hidden />
            </span>
            <span>{t('debtPays.tile')}</span>
          </button>
          {/* What for and how much, for the owner who pays it (v1.119, №141–№142): one PDF, the invoices in it. */}
          <button type="button" className="action-tile" data-owe-paper onClick={() => onPaper(c.key)}>
            <span className="tile-icon" style={{ '--c': 'var(--mantine-color-grape-6)' } as React.CSSProperties}>
              <IconFileTypePdf size={21} stroke={1.9} aria-hidden />
            </span>
            <span>{t('owePaper.tile')}</span>
          </button>
          {phone && (
            <button type="button" className="action-tile" onClick={() => openWhatsApp(phone)}>
              <span className="tile-icon" style={{ '--c': 'var(--mantine-color-green-6)' } as React.CSSProperties}>
                <IconBrandWhatsapp size={21} stroke={1.9} aria-hidden />
              </span>
              <span>WhatsApp</span>
            </button>
          )}
          {c.lender && (
            <button type="button" className="action-tile" data-lender-contact onClick={() => onContact(c)}>
              <span className="tile-icon" style={{ '--c': 'var(--mantine-color-cobalt-6)' } as React.CSSProperties}>
                <IconUser size={21} stroke={1.9} aria-hidden />
              </span>
              <span>{t('owed.contact')}</span>
            </button>
          )}
        </div>
      </Fold>
    </List>
  );
});

/**
 * One sum to a seller (v0.50.2): all it is owed is offered (a part is typed over it); it goes to its credits the oldest
 * first — the rows under the sum say how much to which — on the day it was paid, by the way it was paid.
 * v0.62: credits of two months or more — the months as chips: those picked go first, and what they owe is offered
 * (a month's row in the card opens the sheet with it picked).
 */
function SupplierPaySheet({ c, months: start, opened, onClose }: { c: Creditor<CompanyDebt>; months: string[]; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { run, busy } = useAction();
  const months = creditMonths(c.credits);
  const owes = (picked: string[]) => months.reduce((a, m) => a + (picked.includes(m.month) ? m.leftFils : 0), 0);
  const [picked, setPicked] = useState(start);
  // Nothing typed in by itself but the months picked (v1.18.3, audit Д4: the whole debt was there, a tap paid it all).
  const [amount, setAmount] = useState<number | undefined>(start.length ? owes(start) : undefined);
  const [method, setMethod] = useState<PayMethod>('cash');
  const [date, setDate] = useState(dubaiDate());
  const first = months.filter((m) => picked.includes(m.month)).flatMap((m) => m.credits.map((d) => d.expense.id));
  const parts = spread(amount ?? 0, c.credits.map((d) => ({ key: d.expense.id, dueFils: d.leftFils, since: creditSince(d.expense) })), first).parts;
  // A month picked or let go: the sum follows while it is what the months picked owe (a sum typed over it stays).
  const toggle = (month: string) => {
    const next = picked.includes(month) ? picked.filter((x) => x !== month) : [...picked, month];
    if (!amount || amount === (picked.length ? owes(picked) : undefined)) setAmount(next.length ? owes(next) : undefined);
    setPicked(next);
  };
  // The receiver's signature (v1.61): not asked — taken when wanted.
  const sign = useRef<SignFieldHandle>(null);
  const [signed, setSigned] = useState(false);
  const keep = useKeepTyped(opened && ((amount ?? 0) !== (start.length ? owes(start) : 0) || signed), onClose);
  return (
    <Modal opened={opened} onClose={keep.close} closeOnClickOutside={keep.outside} title={c.name}>
      {keep.ask}
      <Stack gap="md">
        <MoneyInput label={t('common.amount')} value={amount} onChange={setAmount} big autoFocus={!start.length} />
        {!amount && c.leftFils > 0 && (
          <Group justify="center" mt={-8}>
            <Button size="compact-md" variant="light" radius="xl" onClick={() => setAmount(c.leftFils)} data-pay-all>
              <span>{t('payment.fullDue')}</span>
              <span style={{ margin: '0 6px', opacity: 0.6 }}>·</span>
              <Money fils={c.leftFils} />
            </Button>
          </Group>
        )}
        {months.length > 1 && (
          <div className="chip-row wrap">
            {months.map((m) => (
              <button key={m.month} type="button" className="chip" data-active={picked.includes(m.month)} data-pay-month={m.month} onClick={() => toggle(m.month)}>
                {monthLong(m.month, lang)}
                <span className="chip-note">{formatAed(m.leftFils)}</span>
              </button>
            ))}
          </div>
        )}
        {parts.length > 0 && (
          <List>
            {parts.map((p) => {
              const d = c.credits.find((x) => x.expense.id === p.key)!;
              return (
                <ListRow
                  key={p.key}
                  title={formatDate(d.expense.date)}
                  subtitle={[shopBeside(d.expense, c) ?? '', expenseNoteLine(d.expense) ?? ''].filter(Boolean).join(' · ') || undefined}
                  right={
                    <Text size="sm" className="tnum">
                      <Money fils={p.amountFils} size="sm" />
                      {p.amountFils < d.leftFils && <> <span className="chip-note">{t('debt.ofTotal', { sum: formatAed(d.leftFils) })}</span></>}
                    </Text>
                  }
                />
              );
            })}
          </List>
        )}
        <OverToVoucher fils={(amount ?? 0) - c.leftFils} />
        <Group gap="xs">
          <DayPill value={date} onChange={setDate} />
        </Group>
        <PursePicker value={method} onChange={(m) => setMethod(m === 'credit' ? 'cash' : m)} kind="out" />
        <SignField ref={sign} name={c.name} onChange={setSigned} />
        <Button
          size="lg"
          color="red"
          leftSection={<IconCash size={20} />}
          loading={busy}
          disabled={!amount}
          onClick={() =>
            run(async () => {
              // (over what is owed — our money stays with him: a voucher, v1.127)
              const paid = await payOver(pickOf(c), { amountFils: amount ?? 0, method, date, first, signature: sign.current?.blob() });
              haptic('success');
              onClose();
              undoCredit(t, paid.map((p) => p.id), amount ?? 0, method);
            })
          }
          data-pay-credit
        >
          {payBy(t, method)}
          {amount ? ` · ${formatAed(amount)}` : ''}
        </Button>
      </Stack>
    </Modal>
  );
}

/** More given than is owed (v1.127): what stays with him as our voucher — said before the tap. */
function OverToVoucher({ fils }: { fils: number }) {
  const { t } = useTranslation();
  if (!(fils > 0)) return null;
  return (
    <Group gap={8} wrap="nowrap" data-over-voucher={fils}>
      <IconTicket size={19} color="var(--mantine-color-teal-6)" aria-hidden />
      <Text size="sm" fw={600} c="green.7">
        {t('voucher.over', { sum: formatAed(fils) })}
      </Text>
    </Group>
  );
}

/** The way on a payment's button (v1.18.3, audit Д4: «Оплатить» said nothing of the cash box). */
function payBy(t: TFunction, method: PayMethod): string {
  return method === 'cash' || method === 'card' || method === 'transfer' || method === 'cheque' ? t(`payment.by.${method}`) : wayLabel(t, method, 'out');
}

/** «Оплачено … · Отменить» after paying what the garage owes: the payments go as an operation of the book does. */
function undoCredit(t: TFunction, ids: string[], fils: number, method: PayMethod) {
  undoToast(`${t('debt.paid')} · ${formatAed(fils)} · ${wayLabel(t, method, 'out')}`, t('common.undo'), () =>
    void (async () => {
      for (const id of ids) await removeEntry({ source: 'credit', id });
    })(),
  );
}

/** What the garage owes, by whom: a card per seller or person; a credit owed to nobody yet as its own row. */
export function CreditorList({ creditors, loose, vouchers, cats, onOpen }: { creditors: Creditor<CompanyDebt>[]; vouchers?: VoucherHolder[]; loose: CompanyDebt[]; cats?: ExpenseCategory[]; onOpen: (expenseId: string) => void }) {
  const catName = useCategoryName(cats);
  const [pay, setPay] = useState<{ c: Creditor<CompanyDebt>; months: string[] } | null>(null);
  const [contact, setContact] = useState<Creditor<CompanyDebt> | null>(null);
  const [paper, setPaper] = useState<string | null>(null);
  return (
    <>
      <Stack gap="md" className="debt-cards">
        {creditors.map((c) => (
          <CreditorCard key={c.key} c={c} voucher={vouchers?.find((v) => v.key === c.key)} catName={catName} onOpen={onOpen} onPay={(c, month) => setPay({ c, months: month ? [month] : [] })} onContact={setContact} onPaper={setPaper} />
        ))}
        {loose.length > 0 && <CompanyDebtList list={loose} cats={cats} onOpen={onOpen} />}
      </Stack>
      <SheetFor value={pay} keyboard={(p) => !p.months.length}>{(p, o) => <SupplierPaySheet c={p.c} months={p.months} opened={o} onClose={() => setPay(null)} />}</SheetFor>
      <SheetFor value={contact?.lender}>{(l, o) => <LenderSheet lender={l} opened={o} onClose={() => setContact(null)} />}</SheetFor>
      <SheetFor value={paper}>{(key, o) => <OwePaperSheet pick={{ key }} opened={o} onClose={() => setPaper((p) => (p === key ? null : p))} />}</SheetFor>
    </>
  );
}

/**
 * An expense on credit, opened: what is left to pay and what was paid; pay all of it or a part, on the day it was paid
 * (v0.23: an earlier day too) — the money goes by the way it is paid (cash: out of the cash box). A payment opens as an
 * operation of the book (its day, sum and way change; it can be deleted); «Удалить» deletes the debt itself, with what
 * was paid towards it — «Отменить» right after.
 */
export function CreditSheet({ expenseId, opened, onClose }: { expenseId: string; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const data = useLiveQuery(async () => {
    const [d, owe, cats] = await Promise.all([companyDebtOf(expenseId), loadCreditors(), db.expenseCategories.toArray()]);
    return { d: d ?? null, cats, to: owe.creditors.find((c) => c.credits.some((x) => x.expense.id === expenseId)) };
  }, [expenseId]);
  const catName = useCategoryName(data?.cats);
  const [amount, setAmount] = useState<number>();
  const [method, setMethod] = useState<PayMethod>('cash');
  const [date, setDate] = useState(dubaiDate());
  const [shown, setShown] = useState<string | null>(null);
  const [paper, setPaper] = useState(false);
  const left = data?.d?.leftFils;
  // The whole remainder is offered once, when the sheet opens (a part is typed over it). After a payment the sheet closes
  // (v1.18.3, audit Д4: it stayed with the rest typed in — a second tap paid again).
  // Not touched — it follows what is left (v1.127: a voucher taken off here, and closing asked «Закрыть без сохранения?»).
  const offered = useRef<number | null>(null);
  useEffect(() => {
    if (left === undefined) return;
    const was = offered.current;
    offered.current = left;
    setAmount((a) => (was === null || (a ?? 0) === Math.max(0, was) ? (left > 0 ? left : undefined) : a));
  }, [left]);
  const d = data?.d;
  const title = d ? [catName(d.expense.categoryId), d.expense.vendor].filter(Boolean).join(' · ') : t('debt.company');
  const payment = d && shown ? d.paid.find((p) => p.id === shown) : undefined;
  const entry = d && payment ? { ...creditEntry(payment, d.expense), cashAfter: 0, cardAfter: 0 } : undefined;
  const remove = () =>
    run(async () => {
      const removed = await removeEntry({ source: 'expense', id: expenseId });
      onClose();
      haptic('light');
      undoToast(t('debt.removed'), t('common.undo'), () => void restoreEntry(removed));
    });
  const sign = useRef<SignFieldHandle>(null);
  const [signed, setSigned] = useState(false);
  const keep = useKeepTyped(opened && left !== undefined && ((amount ?? 0) !== Math.max(0, left) || signed), onClose);
  return (
    <Modal opened={opened} onClose={keep.close} closeOnClickOutside={keep.outside} title={title}>
      {keep.ask}
      {!data ? (
        <PageSkeleton variant="detail" />
      ) : !d ? (
        <EmptyState icon={IconClockDollar} title={t('debt.companyNone')} />
      ) : (
        <Stack gap="md">
          <Box className="kv-rows" mt={0}>
            <Group justify="space-between" align="baseline" wrap="nowrap">
              <Text fz={28} c={d.leftFils > 0 ? 'orange.7' : 'green.7'} data-credit-left={d.leftFils}>
                <Money fils={d.leftFils} display roll />
              </Text>
              <Text size="sm" c="dimmed" className="tnum">
                {t('debt.ofTotal', { sum: formatAed(d.expense.amountFils) })}
              </Text>
            </Group>
            <Text size="sm" c="dimmed">
              {[formatDate(d.expense.date), expenseNoteLine(d.expense) ?? ''].filter(Boolean).join(' · ')}
            </Text>
          </Box>
          <EntryWritten entry={{ source: 'expense', id: expenseId, date: d.expense.date }} />
          {/* The invoice it was bought by (v1.115, the owner's note №132: «добавить прикреплённый инвойс, чтобы можно было открыть и
              посмотреть») — the photos of the expense itself, whole screen by a tap; one can be added here too. */}
          <Proofs entry={{ source: 'expense', id: expenseId, date: d.expense.date, vendor: d.expense.vendor }} />
          {/* The shop (v1.111, №127) and whom it is owed to (v0.61): said here, changed with a tap. */}
          <ExpenseSeller expenseId={expenseId} credit />
          <ExpenseOwedTo expenseId={expenseId} />
          {d.paid.length > 0 && (
            <Box>
              <div className="group-title">{t('debt.payments')}</div>
              <List animate>
                {d.paid.map((p) => p.voucherId ? <VoucherTaken key={p.id} p={p} /> : (
                  <ListRow
                    key={p.id}
                    chevron
                    onClick={() => setShown(p.id)}
                    title={formatDate(p.date)}
                    subtitle={[wayLabel(t, p.method, 'out'), p.note ?? ''].filter(Boolean).join(' · ')}
                    right={<Money fils={-p.amountFils} size="sm" />}
                  />
                ))}
              </List>
            </Box>
          )}
          {/* This one alone, for the owner (v1.119, №142: «частичная оплата кредита — тоже понятный PDF»). */}
          {d.leftFils > 0 && (
            <Button variant="light" fullWidth leftSection={<IconFileTypePdf size={19} />} onClick={() => setPaper(true)} data-owe-paper>
              {t('owePaper.button')}
            </Button>
          )}
          {d.leftFils > 0 ? (
            <>
              <VoucherOffer expenseId={expenseId} onDone={onClose} />
              <MoneyInput label={t('common.amount')} value={amount} onChange={setAmount} big />
              {/* Over this purchase: the others owed to the same one first, the rest — our voucher with him (v1.127). */}
              {data.to && <OverToVoucher fils={(amount ?? 0) - data.to.leftFils} />}
              <Group gap="xs">
                <DayPill value={date} onChange={setDate} />
              </Group>
              <PursePicker value={method} onChange={(m) => setMethod(m === 'credit' ? 'cash' : m)} kind="out" />
              <SignField ref={sign} onChange={setSigned} />
              {/* In reach whatever stands above it (v1.115: the invoice's photos do). */}
              <div className="sheet-footer" style={{ '--sheet-bg': 'var(--mantine-color-body)' } as React.CSSProperties}>
                <Button
                  size="lg"
                  fullWidth
                  color="red"
                  leftSection={<IconCash size={20} />}
                  loading={busy}
                  disabled={!amount || (amount > d.leftFils && !data.to)}
                  onClick={() =>
                    run(async () => {
                      const input = { amountFils: amount ?? 0, method, date, signature: sign.current?.blob() };
                      const paid = data.to && input.amountFils > d.leftFils ? await payOver(pickOf(data.to), { ...input, first: [expenseId] }) : [await payCredit(expenseId, input)];
                      haptic('success');
                      onClose();
                      undoCredit(t, paid.map((p) => p.id), amount ?? 0, method);
                    })
                  }
                  data-pay-credit
                >
                  {payBy(t, method)}
                  {amount ? ` · ${formatAed(amount)}` : ''}
                </Button>
              </div>
            </>
          ) : (
            <Text fw={600} c="green.7">
              {t('debt.paidOff')}
            </Text>
          )}
          <Group justify="flex-end">
            <Button variant="subtle" color="red" loading={busy} leftSection={<IconTrash size={18} />} onClick={() => void remove()}>
              {t('debt.delete')}
            </Button>
          </Group>
        </Stack>
      )}
      <SheetFor value={entry}>{(e, o) => <EntryDetails opened={o} entry={e} label={t('cashReason.credit_payment')} cats={data?.cats} onClose={() => setShown(null)} onReport={() => (setShown(null), onClose())} />}</SheetFor>
      <LazySheet opened={paper}>{(o) => <OwePaperSheet pick={{ expenseId }} opened={o} onClose={() => setPaper(false)} />}</LazySheet>
    </Modal>
  );
}

const DEBT_TABS = ['owed', 'owe'] as const;
type DebtTab = (typeof DEBT_TABS)[number];

/**
 * "Money → Debts": who owes the garage (one card per customer) and what the garage owes (expenses on credit) — two
 * tabs (v0.30): the two sums are the tabs, the list under them is turned by a swipe; past the first or the last, the
 * swipe goes on to Money's own tabs (`onEdge`).
 */
export function DebtsOverview({ onEdge }: { onEdge?: (dir: 1 | -1) => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const side: DebtTab = params.get('side') === 'owe' ? 'owe' : 'owed';
  const setSide = (v: string) =>
    setParams(
      (p) => {
        const n = new URLSearchParams(p);
        n.set('side', v);
        return n;
      },
      { replace: true },
    );
  const sw = useTabSwipe(DEBT_TABS, side, setSide, onEdge);
  const data = useScreenLiveQuery(async () => {
    const [debtors, owe, cats, vouchers] = await Promise.all([loadDebtors(), loadCreditors(), db.expenseCategories.toArray(), loadVouchers()]);
    return { debtors, owe, cats, vouchers };
  }, []);
  const [credit, setCredit] = useState<string | null>(null);
  const desk = !usePhone();
  const activeHead = useRef<HTMLDivElement>(null);
  // v1.88 (the owner's note #76): the private debtors on one short PDF — who, which car, how much; the companies left out.
  const { run: runPdf, busy: pdfBusy } = useAction();
  const listPdf = () => runPdf(async () => openPdf(await debtorsPdf()));
  const anyPrivate = !!data?.debtors.some((d) => d.customer.type !== 'company' && d.totalFils > 0);
  const pickedSide = params.get('side');
  useEffect(() => {
    if (desk && pickedSide && data) activeHead.current?.focus({ preventScroll: true });
  }, [desk, pickedSide, !!data]);
  if (!data) return <PageSkeleton />;
  const owed = data.debtors.reduce((s, d) => s + d.totalFils, 0);
  const owe = data.owe.creditors.reduce((s, c) => s + c.leftFils, 0) + data.owe.loose.reduce((s, d) => s + d.leftFils, 0);
  // Whom the garage owes: one seller is one (v0.50.2), however many credits it has.
  const owing = data.owe.creditors.length + data.owe.loose.length;
  // v1.19.6 (the owner: «экраны финансов и долгов компании… их структура, размещение и оформление — очень не нравится»): on a PC
  // both ways side by side — whom the garage waits for, whom it owes — each under its own head with its sum; no switching.
  if (desk)
    return (
      <Stack gap="lg">
        <List>
          <ListRow
            chevron
            data-route={'/money/payments'}
            onClick={() => navigate('/money/payments')}
            left={
              <span className="row-icon" style={tint('teal')} aria-hidden>
                <IconReceipt size={19} stroke={2} />
              </span>
            }
            title={
              <Text span inherit fw={600} data-debt-payments>
                {t('debtPays.title')}
              </Text>
            }
          />
        </List>
        <div className="debts-two" data-debts-two>
          <section className="debts-col" data-side="owed">
            <div className="debts-col-head" tabIndex={-1} data-current={side === 'owed' || undefined} ref={side === 'owed' ? activeHead : undefined}>
              <span className="group-title">
                {t('debt.owed')} {data.debtors.length > 0 && <span className="count">{data.debtors.length}</span>}
              </span>
              {anyPrivate && (
                <Button size="compact-sm" variant="light" color="gray" ml="auto" leftSection={<IconFileTypePdf size={15} stroke={2} />} loading={pdfBusy} onClick={listPdf} data-debtors-pdf>
                  {t('debt.listPdf')}
                </Button>
              )}
              <Money fils={owed} c={owed ? 'red' : undefined} fw={700} roll />
            </div>
            {data.debtors.length ? <DebtorList debtors={data.debtors} /> : <EmptyState icon={IconUserDollar} title={t('debt.none')} />}
          </section>
          <section className="debts-col" data-side="owe">
            <div className="debts-col-head" tabIndex={-1} data-current={side === 'owe' || undefined} ref={side === 'owe' ? activeHead : undefined}>
              <span className="group-title">
                {t('debt.weOwe')} {owing > 0 && <span className="count">{owing}</span>}
              </span>
              <Money fils={owe} c={owe ? 'orange.7' : undefined} fw={700} roll />
            </div>
            <Stack gap="md">
              <VoucherList holders={data.vouchers} />
              {owing ? <CreditorList creditors={data.owe.creditors} loose={data.owe.loose} vouchers={data.vouchers} cats={data.cats} onOpen={setCredit} /> : !data.vouchers.length && <EmptyState icon={IconClockDollar} title={t('debt.companyNone')} />}
            </Stack>
          </section>
        </div>
        <SheetFor value={credit}>{(id, o) => <CreditSheet expenseId={id} opened={o} onClose={() => setCredit(null)} />}</SheetFor>
      </Stack>
    );
  return (
    <Stack gap="lg">
      {/* One size for both sums (Ф6: each tile fitted its own — «262.50» large, «1,150.00» small, on different lines). */}
      <SimpleGrid cols={2} spacing="sm" role="tablist" className="kpi-row" style={{ '--row-chars': Math.max(formatAed(owed, undefined, false).length, formatAed(owe, undefined, false).length) } as React.CSSProperties}>
        {(
          [
            ['owed', t('debt.owed'), owed, 'red', data.debtors.length],
            ['owe', t('debt.weOwe'), owe, 'orange', owing],
          ] as const
        ).map(([key, label, fils, color, n]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={side === key}
            className="kpi kpi-tab"
            data-active={side === key || undefined}
            data-side={key}
            style={{ '--kpi-c': `var(--mantine-color-${color}-6)` } as React.CSSProperties}
            onClick={() => setSide(key)}
          >
            <span className="eyebrow">
              {label}
            </span>
            <span className="value" style={fils > 0 ? { color: `var(--mantine-color-${color}-text, var(--mantine-color-${color}-6))` } : undefined}>
              <Money fils={fils} roll />
            </span>
            {/* Who, in words under the sum (v0.99, audit Ф38): a bare «1» beside the label read as a count of something else. */}
            {n > 0 && <span className="kpi-tab-who">{t(key === 'owed' ? 'debt.clientsN' : 'debt.toWhomN', { count: n })}</span>}
          </button>
        ))}
      </SimpleGrid>
      {/* The payments of debts of a period (v0.62.2): paid, owed, after each. */}
      <List>
        <ListRow
          chevron
          data-route={`/money/payments?side=${side}`} onClick={() => navigate(`/money/payments?side=${side}`)}
          left={
            <span className="row-icon" style={tint('teal')} aria-hidden>
              <IconReceipt size={19} stroke={2} />
            </span>
          }
          title={
            <Text span inherit fw={600} data-debt-payments>
              {t('debtPays.title')}
            </Text>
          }
        />
        {side === 'owed' && anyPrivate && (
          <ListRow
            chevron
            onClick={pdfBusy ? undefined : listPdf}
            left={
              <span className="row-icon" style={tint('red')} aria-hidden>
                <IconFileTypePdf size={19} stroke={2} />
              </span>
            }
            title={
              <Text span inherit fw={600} data-debtors-pdf>
                {t('debt.listPdf')}
              </Text>
            }
          />
        )}
      </List>
      {/* The list under the sums turns like a page (its own swipe, inside Money's). */}
      <div key={side} ref={sw.panel} data-own-swipe className="debt-panel">
        {side === 'owed' ? (
          data.debtors.length ? (
            <DebtorList debtors={data.debtors} />
          ) : (
            <EmptyState icon={IconUserDollar} title={t('debt.none')}>
              {t('debt.noneHint')}
            </EmptyState>
          )
        ) : (
          <Stack gap="md">
            <VoucherList holders={data.vouchers} />
            {owing ? <CreditorList creditors={data.owe.creditors} loose={data.owe.loose} vouchers={data.vouchers} cats={data.cats} onOpen={setCredit} /> : !data.vouchers.length && <EmptyState icon={IconClockDollar} title={t('debt.companyNone')} />}
          </Stack>
        )}
      </div>
      <SheetFor value={credit}>{(id, o) => <CreditSheet expenseId={id} opened={o} onClose={() => setCredit(null)} />}</SheetFor>
    </Stack>
  );
}
