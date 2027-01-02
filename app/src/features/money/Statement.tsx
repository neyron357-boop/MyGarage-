import { ActionIcon, Box, Button, Group, Modal, Stack, Switch, Text, TextInput } from '@mantine/core';
import { IconCircle, IconCircleCheckFilled, IconFileSpreadsheet, IconFileTypePdf, IconPlus, IconSend, IconX } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cleanExtras, periodRange, type PeriodKind, type StatementLine } from '../../domain/account';
import { dubaiDate, formatDate, monthKey } from '../../domain/dates';
import { historyKeyOf } from '../../domain/debts';
import { isToSend, jobLines } from '../../domain/flow';
import { itemAmounts } from '../../domain/items';
import { amendingInvoice } from '../../domain/invoice';
import { invoiceDayOf } from '../../domain/jobDay';
import { formatAed } from '../../domain/money';
import { statementChoice } from '../../services/account';
import { statementExcel, statementPdf, type StatementOpts } from '../../services/debtDocs';
import { openPdf } from '../../services/documents';
import { quickInvoice } from '../../services/money';
import { tidy } from '../../services/messages';
import { tFor } from '../../i18n';
import { DateField, MonthField } from '../../ui/DateFields';
import { ConfirmModal, FormRow, Money, MoneyInput } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useLang, useOrderBundle, useScreenLiveQuery } from '../../ui/hooks';
import { SendDialog, type SendRequest } from '../../ui/SendDialog';
import { shareOrDownload } from '../../ui/share';
import { SimpleGrid } from '../../ui/SimpleGrid';
import { InvoiceConfirmBody, invoiceToBe, useRoundTotal } from '../job/InvoiceConfirm';

/*
 * «Выписка» (v1.36, the owner: «у одного клиента было 2 отдельных заказа и инвойса, мне нужно было ему отправить один файл —
 * на первой странице стейтмент, а на остальных инвойсы… сейчас только для компании возможно… стейтмент генерируется сам без
 * инвойсов… независимо компания это или нет… не обязательно, чтобы было в долг — сразу после выпуска инвойсов»). One sheet
 * for every customer, from the customer's card, the job (its «…» and «＋»), «Долги», the customer's chat and the months:
 *   — the period: what is owed (when anything is), a month, the year, all of it, any days;
 *   — the invoices of it, each picked (the owed ones, or every one), with what is left of each;
 *   — the invoices' own pages after the statement (so, unless switched off) and the charges beside them («Recovery»);
 *   — «PDF» — one file (pdf/statement.tsx); «Excel» (feedback #42, 05/12) — the same statement as a workbook
 *     (domain/statementExcel.ts: the statement, its invoices, payments and — attached — the invoices' lines); «Отправить» — the
 *     PDF with the words in the customer's language (ui/SendDialog).
 * The charges are of this statement only: no invoice, no book, no debt is written.
 * v1.40.2 (feedback #35: «в пдф появляется один стейтмент и один инвойс, а у этого клиента 2 инвойса»): a job owed with no
 * invoice in force (a car gone on credit, its invoice cancelled by a credit note and the new one never issued) has no page
 * in the file — its row says so («инвойс не выписан»), and «Выписать инвойс №…» under the list issues it as its «Готово»
 * does (the same window, `InvoiceConfirmBody`), here — then the file has its page.
 */

type Kind = 'due' | PeriodKind;

interface Extra {
  id: number;
  label: string;
  fils?: number;
}

export interface StatementSheetProps {
  customerId: string;
  opened: boolean;
  onClose: () => void;
  /** The job it is opened from: its invoice's month when nothing is owed; the message goes into its journal. */
  orderId?: string;
  day?: string;
  /** These days at first (a month of «По месяцам», a period of «Платежи»). */
  /** `whole` (v1.136, Monday's statement): the invoices from this day are all picked; of those before it — the ones still owed. */
  period?: { from: string; to: string; whole?: string };
  /** Opened from a chat's «＋»: it goes into that chat. */
  chat?: string;
  /** v1.58: sent (Monday's statement in «Сегодня» — it leaves the list). */
  onSent?: () => void;
}

const KINDS: Kind[] = ['due', 'month', 'year', 'all', 'custom'];

export function StatementSheet({ customerId, opened, onClose, orderId, day, period: preset, chat, onSent }: StatementSheetProps) {
  const { t } = useTranslation();
  const { run, busy } = useAction();
  const book = useAction();
  const today = dubaiDate();
  const data = useScreenLiveQuery(() => (opened ? statementChoice(customerId, day) : undefined), [opened, customerId, day]);
  const [kind, setKind] = useState<Kind>('month');
  const [month, setMonth] = useState(monthKey());
  const [custom, setCustom] = useState<{ from?: string; to?: string }>({});
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [pages, setPages] = useState(true);
  const [extras, setExtras] = useState<Extra[]>([]);
  const [send, setSend] = useState<SendRequest | null>(null);
  const [issueFor, setIssueFor] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  // Each opening starts afresh: the period it opens on, every invoice of it picked, no charge.
  useEffect(() => {
    if (!opened) return;
    setReady(false);
    setPicked(null);
    setPages(true);
    setExtras([]);
    setMade(null);
  }, [opened]);
  useEffect(() => {
    if (!data || ready) return;
    if (preset) {
      setKind('custom');
      setCustom({ from: preset.from, to: preset.to });
    } else {
      setKind(data.period.owed ? 'due' : 'month');
      setMonth(data.period.from.slice(0, 7));
    }
    setReady(true);
  }, [data, ready, preset]);

  const owed = !!data?.period.owed;
  // «К оплате» only while something is owed (paid off since it was chosen — the month).
  const k: Kind = kind === 'due' && data && !owed ? 'month' : kind;
  const { from, to } = k === 'due' ? (data?.period ?? { from: today, to: today }) : periodRange(k, { month, ...custom }, today);
  // The invoices of the period, the latest first; the owed ones only, when what is owed is asked.
  const lines = useMemo(() => (data?.lines ?? []).filter((l) => l.date >= from && l.date <= to), [data, from, to]);
  const whole = k === 'custom' ? preset?.whole : undefined;
  const firstPick = useMemo(() => new Set(lines.filter((l) => (k !== 'due' && !(whole && l.date < whole)) || l.balanceFils > 0).map((l) => l.key)), [lines, k, whole]);
  const on = picked ?? firstPick;
  const chosen = lines.filter((l) => on.has(l.key));
  const pick = (next: Kind) => {
    // Days of one's own start on the days shown (not on today alone).
    if (next === 'custom' && !custom.from && !custom.to) setCustom({ from, to: to > today ? today : to });
    setKind(next);
    setPicked(null);
    haptic('selection');
  };
  const toggle = (key: string) => {
    const n = new Set(on);
    if (n.has(key)) n.delete(key);
    else n.add(key);
    setPicked(n);
    haptic('selection');
  };
  const allOn = chosen.length === lines.length && lines.length > 0;
  // The period's jobs with no invoice in force that one can be issued for here.
  const issuable = (data?.issuable ?? []).filter((j) => lines.some((l) => l.key === j.orderId));

  const invoiced = chosen.reduce((a, l) => a + l.totalFils, 0);
  const paid = chosen.reduce((a, l) => a + l.paidFils, 0);
  const charges = cleanExtras(extras.map((e) => ({ label: e.label, amountFils: e.fils ?? 0 })));
  const balance = invoiced - paid + charges.reduce((a, e) => a + e.amountFils, 0);
  const opts: StatementOpts = { keys: chosen.map((l) => l.key), invoices: pages, extras: charges };
  const period = { from, to };
  const make = () => statementPdf(customerId, period, opts);
  // The workbook of what is chosen, made as soon as the choice settles: a phone shares a file only in the tap itself (iOS
  // refuses it after a wait), so «Excel» hands over one made already; tapped before it is — made then (a PC downloads it).
  const choice = JSON.stringify([from, to, opts.keys, pages, charges]);
  const [made, setMade] = useState<{ choice: string; file: File } | null>(null);
  useEffect(() => {
    if (!opened || !data || !chosen.length) return;
    let alive = true;
    const wait = window.setTimeout(() => {
      statementExcel(customerId, period, opts)
        .then((file) => alive && setMade({ choice, file }))
        .catch(() => undefined);
    }, 300);
    return () => {
      alive = false;
      window.clearTimeout(wait);
    };
    // The choice says all of it; `data` — the invoices or payments changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened, data, choice, customerId]);
  const excel = () => {
    if (made?.choice === choice) return shareOrDownload(made.file);
    void book.run(async () => shareOrDownload(await statementExcel(customerId, period, opts)));
  };

  const nextId = () => Math.max(0, ...extras.map((e) => e.id)) + 1;
  const addExtra = (label: string) => {
    setExtras((x) => [...x, { id: nextId(), label }]);
    haptic('selection');
  };
  const setExtra = (id: number, patch: Partial<Extra>) => setExtras((x) => x.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  const customer = data?.customer;
  const toSend = () => {
    if (!customer) return;
    const lang = customer.docLanguage ?? 'en';
    const name = customer.name || customer.companyName || '';
    const say = (key: 'statement' | 'statementPaid' | 'statementText' | 'statementPaidText') => tidy(tFor(lang)(`msg.${key}`, { name, amount: formatAed(Math.max(0, balance), lang) })).replace(/^, /, '');
    setSend({ text: say(balance > 0 ? 'statement' : 'statementPaid'), plain: say(balance > 0 ? 'statementText' : 'statementPaidText'), template: 'statement', lang, orderId, pdf: make, ...(chat ? { chat } : {}) });
  };

  return (
    <>
      <Modal opened={opened} onClose={onClose} title={t('statement.title')} classNames={{ content: 'sheet-grouped' }}>
        <Stack gap="md" data-statement>
          {/* The period: what is owed (when anything is), a month, the year, all of it, any days. */}
          <div className="chip-row" role="radiogroup" aria-label={t('statement.title')}>
            {KINDS.filter((x) => x !== 'due' || owed).map((x) => (
              <button key={x} type="button" role="radio" className="chip" aria-checked={k === x} data-active={k === x} data-statement-period={x} onClick={() => pick(x)}>
                {t(`statement.period.${x}`)}
              </button>
            ))}
          </div>
          {k === 'month' && <MonthField value={month} onChange={(m) => (setMonth(m), setPicked(null))} />}
          {k === 'custom' && (
            <SimpleGrid cols={2}>
              <DateField label={t('common.from')} value={custom.from ?? from} onChange={(d) => (setCustom((c) => ({ ...c, from: d })), setPicked(null))} maxDate={today} />
              <DateField label={t('common.to')} value={custom.to ?? to} onChange={(d) => (setCustom((c) => ({ ...c, to: d })), setPicked(null))} maxDate={today} />
            </SimpleGrid>
          )}

          {/* The invoices of the period: a tap takes one off or puts it back. */}
          <div>
            <Group justify="space-between" wrap="nowrap" mb={6}>
              <div className="group-title" style={{ margin: 0 }}>
                {t('statement.invoices')} <span className="count">{chosen.length}</span>
              </div>
              {lines.length > 1 && (
                <Button variant="subtle" size="compact-md" onClick={() => (setPicked(allOn ? new Set() : new Set(lines.map((l) => l.key))), haptic('selection'))} data-statement-all>
                  {allOn ? t('job.pickNone') : t('job.pickAll')}
                </Button>
              )}
            </Group>
            {lines.length ? (
              <div className="ios-group">
                {lines.map((l) => (
                  <InvoiceRow key={l.key} l={l} on={on.has(l.key)} onToggle={() => toggle(l.key)} />
                ))}
              </div>
            ) : (
              <Text c="dimmed" size="sm" data-statement-none>
                {data ? t('statement.none') : ' '}
              </Text>
            )}
            {/* No invoice in force — no page in the file: issued here, as at the job's «Готово». */}
            {issuable.map((j) => (
              <Button key={j.orderId} fullWidth mt={8} variant="light" color="orange" onClick={() => setIssueFor(j.orderId)} data-statement-issue={j.orderId}>
                {t('statement.issue', { n: j.number })}
              </Button>
            ))}
          </div>

          <Switch checked={pages} onChange={(e) => setPages(e.currentTarget.checked)} label={t('statement.withPages')} data-statement-pages />

          {/* Charges beside the invoices («Recovery»): on this statement only. */}
          <div>
            <div className="group-title">{t('statement.extras')}</div>
            {extras.length > 0 && (
              <Stack gap={8} mb={8}>
                {extras.map((e) => (
                  <Group key={e.id} gap={8} wrap="nowrap" align="flex-end" data-statement-extra>
                    <TextInput style={{ flex: 1 }} aria-label={t('statement.extraName')} placeholder="Recovery" value={e.label} onChange={(ev) => setExtra(e.id, { label: ev.currentTarget.value })} />
                    <Box w={130}>
                      <MoneyInput label={undefined} ariaLabel={t('statement.extraSum')} value={e.fils} onChange={(fils) => setExtra(e.id, { fils })} />
                    </Box>
                    <ActionIcon variant="subtle" color="gray" size={42} radius="xl" aria-label={t('statement.remove')} onClick={() => setExtras((x) => x.filter((y) => y.id !== e.id))}>
                      <IconX size={18} />
                    </ActionIcon>
                  </Group>
                ))}
              </Stack>
            )}
            <div className="chip-row">
              {!extras.some((e) => e.label === 'Recovery') && (
                <button type="button" className="chip" onClick={() => addExtra('Recovery')} data-statement-add="recovery">
                  <IconPlus size={14} stroke={2.4} aria-hidden /> Recovery
                </button>
              )}
              <button type="button" className="chip" onClick={() => addExtra('')} data-statement-add="other">
                <IconPlus size={14} stroke={2.4} aria-hidden /> {t('statement.other')}
              </button>
            </div>
          </div>

          {/* What the file says: invoiced − paid + the charges = the balance due. */}
          <div className="ios-group" data-statement-sum>
            <FormRow label={t('statement.invoiced')}>
              <Money fils={invoiced} />
            </FormRow>
            <FormRow label={t('statement.paidSum')}>
              <Money fils={paid} c={paid ? 'green.7' : 'dimmed'} />
            </FormRow>
            {charges.map((e, i) => (
              <FormRow key={`${e.label}-${i}`} label={e.label}>
                <Money fils={e.amountFils} />
              </FormRow>
            ))}
            <FormRow label={<b>{t('statement.due')}</b>}>
              <Money fils={Math.max(0, balance)} fw={700} c={balance > 0 ? 'red.7' : undefined} roll />
            </FormRow>
          </div>

          {/* The file — PDF or Excel — above; sending it below, under the thumb. */}
          <div className="sheet-footer">
            <Stack gap="sm">
              <Group grow gap="sm" wrap="nowrap">
                <Button size="lg" variant="default" leftSection={<IconFileTypePdf size={20} />} disabled={!chosen.length} loading={busy} onClick={() => void run(async () => openPdf(await make()))} data-statement-pdf>
                  {t('statement.pdf')}
                </Button>
                <Button size="lg" variant="default" leftSection={<IconFileSpreadsheet size={20} />} disabled={!chosen.length} loading={book.busy} onClick={excel} data-statement-excel>
                  {t('statement.excel')}
                </Button>
              </Group>
              <Button size="lg" fullWidth leftSection={<IconSend size={20} />} disabled={!chosen.length || !customer} onClick={toSend} data-statement-send>
                {chosen.length ? t(chat ? 'statement.toChat' : 'statement.send') : t('statement.pick')}
              </Button>
            </Stack>
          </div>
        </Stack>
      </Modal>
      <IssueSheet orderId={issueFor} onClose={() => setIssueFor(null)} />
      {customer && (
        <SendDialog
          customer={customer}
          request={send}
          onClose={() => setSend(null)}
          onSent={() => {
            setSend(null);
            onSent?.();
            onClose();
          }}
        />
      )}
    </>
  );
}

/**
 * «Выписать инвойс?» for a job on the statement with no invoice in force (v1.40.2, feedback #35): what its «Готово» says and
 * does — `quickInvoice` on the day offered (`invoiceDayOf`); not while a line to invoice has no price or nothing is to invoice.
 */
function IssueSheet({ orderId, onClose }: { orderId: string | null; onClose: () => void }) {
  const { t } = useTranslation();
  const { run } = useAction();
  // The job being asked about while the window slides out, too.
  const last = useRef(orderId);
  if (orderId) last.current = orderId;
  const id = orderId ?? last.current;
  const bundle = useOrderBundle(id ?? undefined);
  const b = bundle && bundle.order.id === id ? bundle : undefined;
  const [typed, setTyped] = useState<{ id: string; day: string } | null>(null);
  const day = typed && typed.id === id ? typed.day : b ? invoiceDayOf(b.order, b.invoices) : '';
  const round = useRoundTotal(b, !!orderId);
  // Open for changes (v1.107): saved into itself, not a new one.
  const open = b && amendingInvoice(b.invoices);
  const unpriced = b ? jobLines(b.items).some((i) => i.kind !== 'discount' && isToSend(i) && !i.customerSupplied && !i.zeroByHand && itemAmounts(i).gross === 0) : false;
  return (
    <ConfirmModal
      opened={!!orderId}
      onClose={onClose}
      title={open ? t('invoice.saveTitle', { number: open.number }) : t('invoice.confirmTitle')}
      confirmLabel={t(open ? 'invoice.save' : 'invoice.issue')}
      waiting={!b || unpriced || !invoiceToBe(b).lines.length}
      onConfirm={() =>
        run(async () => {
          if (!id) return false;
          await quickInvoice(id, { day: day || undefined, shelf: true, total: round.total });
          haptic('success');
          return true;
        })
      }
    >
      {b ? <InvoiceConfirmBody b={b} day={day} onDay={(d) => setTyped({ id: b.order.id, day: d })} {...round} /> : ' '}
    </ConfirmModal>
  );
}

/** An invoice of the period: picked or not, its number, day and car, its sum and what is left of it. */
function InvoiceRow({ l, on, onToggle }: { l: StatementLine; on: boolean; onToggle: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  // A job of this app owed with no invoice in force: no page of it in the file (v1.40.2, feedback #35).
  const bare = !l.invoiceId && !historyKeyOf(l.key);
  return (
    <button type="button" className="ask-row" aria-pressed={on} onClick={onToggle} data-statement-line={l.key}>
      {on ? <IconCircleCheckFilled size={22} className="ask-check" data-on aria-hidden /> : <IconCircle size={22} stroke={1.6} className="ask-check" aria-hidden />}
      <span className="ask-row-name" style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <Text span fw={600} fz={15}>
          {l.number ?? '—'}
        </Text>
        <Text span c="dimmed" fz={13} lineClamp={1}>
          {[formatDate(l.date), l.label].filter(Boolean).join(' · ')}
        </Text>
        {bare && (
          <Text span c="orange.7" fz={13} fw={600} data-statement-bare>
            {t('statement.noInvoice')}
          </Text>
        )}
      </span>
      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', flexShrink: 0 }}>
        <Money fils={l.totalFils} bare />
        {/* paid · what is left of it · not paid at all — as its status on the statement */}
        <Text span fz={12} c={l.status === 'paid' ? 'green.7' : l.status === 'part' ? 'orange.7' : 'red.7'} className="tnum">
          {l.status === 'paid' ? t('statement.paid') : l.status === 'part' ? t('statement.left', { sum: formatAed(l.balanceFils, lang, false) }) : t('statement.unpaid')}
        </Text>
      </span>
    </button>
  );
}
