import { Alert, Box, Button, Group, Modal, Stack, Text } from '@mantine/core';
import { IconAlertTriangle, IconCheck, IconFileInvoice, IconFileText } from '@tabler/icons-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import type { ImportPlan, PlanStep, StepKind } from '../../domain/contractorImport';
import { formatDate } from '../../domain/dates';
import { formatAed } from '../../domain/money';
import type { Customer } from '../../domain/types';
import { applyContractorImport, pagesOf, planContractorImport, readContractorPages, type ImportDone } from '../../services/contractorImport';
import { statementPdf } from '../../services/debtDocs';
import { openPdf, viewPdf } from '../../services/documents';
import { List, ListRow, Money, Section } from '../../ui/components';
import { useAction, useLang } from '../../ui/hooks';

/*
 * v1.18 — a contractor's invoices (a tyre shop's, a wash's) put on the customer's jobs: the PDFs picked, every page read by
 * the garage's AI, the plan shown — what becomes a new job, what is added to which, what is there already, whose car it is
 * not — and done on one tap (services/contractorImport.ts; the rules — domain/contractorImport.ts). Then the statement.
 */

const ORDER: StepKind[] = ['new', 'add', 'check', 'have', 'done', 'other', 'nocar', 'noplate', 'unread'];
const MARKUPS = [0, 500, 1000, 1500];

/** The picture the import's debts are signed with: the account's words, not anyone's hand. */
async function accountSignature(name: string): Promise<Blob> {
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 160;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#111';
  g.font = '600 26px system-ui, sans-serif';
  g.fillText(`${name} — on account`.slice(0, 44), 20, 62);
  g.font = '18px system-ui, sans-serif';
  g.fillText(`Contractor invoices import · ${formatDate(new Date().toISOString())}`, 20, 112);
  return new Promise((r) => c.toBlob((b) => r(b ?? new Blob([], { type: 'image/png' })), 'image/png'));
}

export function ContractorImportSheet({ customer, opened, onClose }: { customer: Customer; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const { run, busy } = useAction();
  const files = useRef<HTMLInputElement>(null);
  const [markup, setMarkup] = useState(500);
  const [stage, setStage] = useState<{ pages?: number; read?: number; jobs?: number; of?: number } | null>(null);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [done, setDone] = useState<ImportDone[] | null>(null);
  const [period, setPeriod] = useState<{ from: string; to: string } | null>(null);
  const name = (customer.type === 'company' && customer.companyName) || customer.name || customer.phone;

  const read = (list: FileList | null) =>
    void run(async () => {
      const picked = [...(list ?? [])];
      if (!picked.length) return;
      setPlan(null);
      setDone(null);
      setStage({ pages: 0 });
      try {
        const pages = await pagesOf(picked, (n) => setStage({ pages: n }));
        setStage({ pages: pages.length, read: 0 });
        const invoices = await readContractorPages(pages, (n) => setStage({ pages: pages.length, read: n }));
        setPlan(await planContractorImport(customer.id, invoices, markup));
        const days = invoices.filter((i) => i.ok).map((i) => i.date).sort();
        if (days.length) setPeriod({ from: `${days[0].slice(0, 7)}-01`, to: monthEnd(days[days.length - 1].slice(0, 7)) });
      } finally {
        setStage(null);
      }
    });
  const apply = () =>
    void run(async () => {
      if (!plan) return;
      setStage({ jobs: 0, of: plan.jobs.length });
      try {
        setDone(await applyContractorImport(customer.id, plan, { signature: await accountSignature(name), onJob: (n) => setStage({ jobs: n, of: plan.jobs.length }) }));
        setPlan(null);
      } finally {
        setStage(null);
      }
    });
  const statement = () => {
    if (!period) return;
    const pdf = statementPdf(customer.id, period);
    if (!viewPdf(pdf, name)) void pdf.then(openPdf);
  };

  const label = stage?.jobs !== undefined ? t('contractor.applying', { done: stage.jobs, of: stage.of }) : stage?.read !== undefined ? t('contractor.reading', { done: stage.read, of: stage.pages }) : stage ? t('contractor.pages', { n: stage.pages }) : '';
  const groups = plan ? ORDER.map((k) => ({ k, steps: plan.steps.filter((s) => s.kind === k) })).filter((g) => g.steps.length) : [];
  const ok = done?.filter((d) => !d.error) ?? [];
  const bad = done?.filter((d) => d.error) ?? [];
  return (
    <Modal opened={opened} onClose={onClose} title={t('contractor.title')} size="lg">
      <Stack gap="md">
        <input ref={files} type="file" accept="application/pdf,.pdf,image/*" multiple hidden onChange={(e) => (read(e.currentTarget.files), (e.currentTarget.value = ''))} />
        {!plan && !done && (
          <>
            <Group gap={6} wrap="nowrap" className="chip-row">
              <Text size="sm" c="dimmed" mr={4}>
                {t('contractor.markup')}
              </Text>
              {MARKUPS.map((m) => (
                <button key={m} type="button" className="chip" data-active={markup === m} onClick={() => setMarkup(m)}>
                  {m / 100} %
                </button>
              ))}
            </Group>
            <Button size="md" leftSection={<IconFileInvoice size={18} />} loading={!!stage} onClick={() => files.current?.click()} data-contractor-pick>
              {stage ? label : t('contractor.pick')}
            </Button>
            {stage && (
              <Text size="sm" c="dimmed" ta="center">
                {label}
              </Text>
            )}
          </>
        )}
        {plan && (
          <>
            <Group justify="space-between" wrap="nowrap">
              <Text size="sm" fw={600}>
                {t('contractor.summary', { n: plan.steps.length, jobs: plan.jobs.length })}
              </Text>
              {plan.addFils > 0 && <Money fils={plan.addFils} fw={700} />}
            </Group>
            {groups.map((g) => (
              <Section key={g.k} title={`${t(`contractor.kind.${g.k}`)} · ${g.steps.length}`} mt={4}>
                <List>
                  {g.steps.map((s, k) => (
                    <StepRow key={`${s.invoice.key || s.invoice.page}-${k}`} step={s} lang={lang} />
                  ))}
                </List>
              </Section>
            ))}
            <Box className="sheet-footer">
              <Group grow>
                <Button variant="default" onClick={() => files.current?.click()} disabled={busy}>
                  {t('contractor.again')}
                </Button>
                <Button size="md" disabled={!plan.jobs.length} loading={busy} onClick={apply} data-contractor-apply>
                  {stage ? label : plan.jobs.length ? t('contractor.apply', { n: plan.jobs.length }) : t('contractor.nothing')}
                </Button>
              </Group>
            </Box>
          </>
        )}
        {done && (
          <>
            <Alert color={bad.length ? 'orange' : 'green'} icon={bad.length ? <IconAlertTriangle size={18} /> : <IconCheck size={18} />} title={t('contractor.doneTitle', { n: ok.length })}>
              {bad.length > 0 && t('contractor.failed', { n: bad.length })}
            </Alert>
            <List>
              {done.map((d, k) => (
                <ListRow
                  key={d.jobId ?? k}
                  title={`${d.number ? `№${d.number}` : '—'}${d.fresh ? ` · ${t('contractor.newJob')}` : ''}`}
                  subtitle={d.error ? <Text span c="red.7" size="sm">{t(d.error, { defaultValue: d.error })}</Text> : d.invoice?.number}
                  right={d.invoice ? <Money fils={d.invoice.totalFils} fw={600} /> : undefined}
                  chevron={!!d.jobId}
                  data-route={d.jobId ? `/orders/${d.jobId}` : undefined}
                  onClick={d.jobId ? () => (onClose(), navigate(`/orders/${d.jobId}`)) : undefined}
                />
              ))}
            </List>
            <Group grow>
              <Button variant="default" onClick={onClose}>
                {t('common.close')}
              </Button>
              {period && (
                <Button leftSection={<IconFileText size={18} />} onClick={statement} data-contractor-statement>
                  {t('contractor.statement')}
                </Button>
              )}
            </Group>
          </>
        )}
      </Stack>
    </Modal>
  );
}

function StepRow({ step: s, lang }: { step: PlanStep; lang: 'ru' | 'en' }) {
  const { t } = useTranslation();
  const inv = s.invoice;
  const plate = inv.plate ? [inv.plate.code, inv.plate.number].filter(Boolean).join(' ') : '';
  const car = s.car ? `${s.car.make} ${s.car.model}`.trim() : '';
  const notes = s.notes.filter((n) => n.code !== 'free').map((n) => t(`contractor.note.${n.code}`, { number: n.number, text: n.text }));
  const head = [inv.date ? formatDate(inv.date) : `${inv.file} · ${inv.page}`, plate, car].filter(Boolean).join(' · ');
  // What is done with it: the lines added (the purchase with VAT → the sale, each one); what was there; else what the paper is for.
  const paid = inv.lines.filter((l) => !l.free).map((l) => `${l.name} × ${l.qty}`).join(', ');
  const what =
    s.kind === 'unread'
      ? t(`contractor.why.${inv.why ?? 'unread'}`)
      : s.adds.length
        ? s.adds.map((a) => `${a.line.name} × ${a.line.qty} — ${formatAed(a.costFils, lang, false)} → ${formatAed(a.priceFils, lang, false)}`).join('\n')
        : s.kind === 'have'
          ? s.have.map((h) => h.title).join(', ')
          : [s.kind === 'other' ? [s.owner, s.number ? `№${s.number}` : ''].filter(Boolean).join(' · ') : '', paid].filter(Boolean).join('\n');
  return (
    <ListRow
      title={head}
      titleClamp={0}
      subtitle={
        <>
          <Text span size="sm" c="dimmed" style={{ whiteSpace: 'pre-line' }}>
            {[inv.no ? `${inv.vendor ? `${inv.vendor} ` : ''}#${inv.no}` : '', s.number && s.kind !== 'other' ? `№${s.number}` : '', what].filter(Boolean).join(' · ')}
          </Text>
          {notes.length > 0 && (
            <Text size="sm" c="orange.7" mt={2}>
              {notes.join(' · ')}
            </Text>
          )}
        </>
      }
      right={s.saleFils > 0 ? <Money fils={s.saleFils} fw={600} /> : inv.totalFils > 0 ? <Text size="sm" c="dimmed">{formatAed(inv.totalFils, lang, false)}</Text> : undefined}
    />
  );
}

/** The last day of a month (YYYY-MM). */
const monthEnd = (m: string) => `${m}-${String(new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate()).padStart(2, '0')}`;
