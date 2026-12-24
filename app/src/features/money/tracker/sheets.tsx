import { ActionIcon, Button, Group, Modal, Skeleton, Stack, Text, Textarea, TextInput } from '@mantine/core';
import { IconBrandWhatsapp, IconCheck, IconCopy, IconFileSpreadsheet, IconFileTypeCsv, IconFileTypePdf, IconShare } from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { dubaiDate } from '../../../domain/dates';
import { typesFor, type FinOp, type TxnType } from '../../../domain/finance';
import type { Period } from '../../../domain/financeReport';
import { formatAed } from '../../../domain/money';
import type { IncomeCategory } from '../../../domain/types';
import { waAutoOf, type WaTarget } from '../../../domain/waAuto';
import { accountantFiles } from '../../../services/accountantCsv';
import { downloadBlob } from '../../../services/backup';
import { openPdf } from '../../../services/documents';
import { removeEntry } from '../../../services/entries';
import { addOwnerFunds, explainCount, restoreOwner, restoreTag, saveOwner, setOpType, type FinanceData, type OwnerFundsMethod } from '../../../services/finance';
import { dmy, recordChanges, type DocLang, type OpView } from '../../../services/financeDocs';
import { reportFiles, type ReportFiles } from '../../../services/financePdf';
import { saveWaAuto } from '../../../services/waAuto';
import { sendWaFile, waReady } from '../../../services/whatsapp';
import { copyText } from '../../../ui/clipboard';
import { MoneyInput, ScrollTabs, undoToast } from '../../../ui/components';
import { DayPill } from '../../../ui/DateFields';
import { Fold } from '../../../ui/Fold';
import { haptic } from '../../../ui/haptics';
import { useAction, useLang, usePhone } from '../../../ui/hooks';
import { canShareFiles, downloadFile, shareOrDownload } from '../../../ui/share';
import { useWaSel } from '../../../ui/waSel';
import { ChatPicker } from '../../whatsapp/ChatPicker';
import { WrittenAt } from '../WrittenAt';
import type { FinTone } from './charts';

/*
 * The Money Tracker's sheets (v1.96). Every decision is a person's and is undone at once («Отменить»): a type confirmed or
 * corrected, a difference explained, money received from the owner, who the owner is. Nothing is
 * linked, confirmed or sent by itself — the app only offers.
 */

/** A sum as it is; below zero — with a minus, not a hyphen. */
export const plain = (fils: number) => `${fils < 0 ? '−' : ''}${formatAed(Math.abs(fils), 'en', false)}`;
export const signedPlain = (fils: number) => `${fils < 0 ? '−' : fils > 0 ? '+' : ''}${plain(Math.abs(fils))}`;
export const toneOf = (o: FinOp): FinTone => (o.type === 'cash_returned_to_owner' || o.type === 'internal_transfer' ? 'move' : o.type === 'cash_adjustment' || o.type === 'credit_purchase' ? 'warn' : o.kind === 'in' ? 'in' : 'out');
/** An operation's amount with its sign — a count: its difference. */
export const amountWords = (o: FinOp) => (o.count ? signedPlain(o.count.diffFils) : `${o.kind === 'in' ? '+' : '−'}${plain(o.amountFils)}`);

/** A status in words on its tint — the words carry it, the colour only helps. */
export function FinChip({ tone, children }: { tone: FinTone | 'good' | 'dim'; children: React.ReactNode }) {
  return (
    <span className="fin-chip" data-tone={tone}>
      {children}
    </span>
  );
}

function Fact({ label, children, onClick, wide }: { label: string; children: React.ReactNode; onClick?: () => void; /** A long value: it takes all the label leaves. */ wide?: boolean }) {
  return (
    <div className={onClick ? 'fin-fact tap' : 'fin-fact'} data-wide={wide || undefined} onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined}>
      <span className="fin-fact-label">{label}</span>
      <span className="fin-fact-value">{children}</span>
    </div>
  );
}

/** Words with a number in them (a job's, a record's): the number never breaks at its hyphens. */
export function withNumbers(text: string) {
  const parts = text.split(/(ADV-\d{6}-[0-9A-F]+)/);
  return parts.length === 1 ? text : parts.map((p, i) => (i % 2 ? <span key={i} className="fin-no">{p}</span> : p));
}

/* ---------------- One operation ---------------- */

export function OpSheet({
  opened,
  onClose,
  op,
  x,
  data,
  onRecord,
}: {
  opened: boolean;
  onClose: () => void;
  op: FinOp;
  x: OpView;
  data: FinanceData;
  /** The record itself (edit, delete — services/entries.ts). */
  onRecord?: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { run } = useAction();
  const [typing, setTyping] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const types = op.entry ? typesFor(op.entry) : [];
  const lang = useLang();
  // Its own change log: added, changed, the word on it — when and what (never changed by itself).
  const changes = useMemo(() => recordChanges(data, op, x, lang), [data, op, x, lang]);
  const order = op.orderId ? data.lookups.orders.get(op.orderId) : undefined;
  const confirm = (type: TxnType) =>
    run(async () => {
      const before = await setOpType(op.key, type);
      haptic('success');
      undoToast(t('fin.ui.typeSaved'), t('common.undo'), () => void restoreTag(op.key, before));
    });
  const receipt = x.receipt === 'yes' ? t('fin.status.receipt') : x.receipt === 'no' ? t('fin.status.noReceipt') : x.receipt === 'signed' ? t('fin.status.signed') : x.receipt === 'unsigned' ? t('fin.status.notSigned') : '';
  return (
    <Modal opened={opened} onClose={onClose} title={x.what || x.type} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="md" className="fin-sheet" data-fin-op={op.key}>
        <div className="fin-op-head">
          <span className="fin-op-amount tnum" data-tone={op.count ? (op.count.diffFils ? 'warn' : 'ink') : toneOf(op)}>
            {amountWords(op)} <small>AED</small>
          </span>
          <span className="fin-op-type">{x.type}</span>
        </div>
        {op.proposal && (
          <div className="fin-proposal" data-fin-proposal>
            <Text size="sm" fw={600}>
              {t('fin.status.proposed')}: {t(`fin.type.${op.proposal.type}`)}
            </Text>
            <Text size="sm" c="dimmed">
              {t(`fin.why.${op.proposal.why}`, { cat: x.category })}
            </Text>
            <Group gap={8} mt={8} grow>
              <Button size="sm" onClick={() => void confirm(op.proposal!.type)} data-fin-confirm>
                {t('fin.ui.confirm')}
              </Button>
              <Button size="sm" variant="default" onClick={() => void confirm(op.type)} data-fin-keep>
                {t('fin.ui.keep')}
              </Button>
            </Group>
          </div>
        )}
        <div className="fin-facts">
          {/* v1.115 (№136): the day it is of — and, apart, when it was written down: never «time not recorded», never moved. */}
          <Fact label={t('fin.ui.when')}>{[dmy(op.date), op.time].filter(Boolean).join(' · ')}</Fact>
          {op.writtenAt && (
            <Fact label={t('ledger.written')} wide>
              <WrittenAt at={op.writtenAt} date={op.date} />
            </Fact>
          )}
          <Fact label={t('fin.col.type')}>
            {x.type}
            {op.by === 'hand' ? <span className="fin-dim"> · {t('fin.status.byHand')}</span> : op.by === 'rule' ? <span className="fin-dim"> · {t('fin.status.byRule')}</span> : null}
          </Fact>
          {op.method !== 'none' && <Fact label={t('fin.col.method')}>{x.method}</Fact>}
          <Fact label={t('fin.col.holder')}>{x.holder}</Fact>
          {x.source && (
            <Fact label={t('fin.col.source')}>
              <span className="fin-source">{x.source}</span>
            </Fact>
          )}
          {x.who && <Fact label={op.kind === 'in' ? t('fin.col.from') : t(op.type === 'credit_purchase' ? 'fin.col.creditor' : 'fin.col.recipient')}>{x.who}</Fact>}
          {x.supplier && x.supplier !== x.who && <Fact label={t('fin.col.supplier')}>{x.supplier}</Fact>}
          {x.category && <Fact label={t('fin.col.category')}>{x.category}</Fact>}
          {order && (
            <Fact label={t('fin.col.order')} onClick={() => navigate(`/orders/${order.id}`)}>
              <span className="fin-link">{[x.order, x.vehicle, x.plate].filter(Boolean).join(' · ')}</span>
            </Fact>
          )}
          {x.afterFils !== undefined && (
            <Fact label={t('fin.col.after')}>
              <span className="tnum" data-tone={x.afterFils < 0 ? 'bad' : undefined}>
                {plain(x.afterFils)}
              </span>
            </Fact>
          )}
          {op.count && (
            <>
              <Fact label={t('fin.col.expected')}>{plain(op.count.expectedFils)}</Fact>
              <Fact label={t('fin.col.actual')}>{plain(op.count.actualFils)}</Fact>
              <Fact label={t('fin.col.explanation')}>{op.count.why || '—'}</Fact>
            </>
          )}
          {receipt && (
            <Fact label={t('fin.col.receipt')}>
              <span data-tone={x.receipt === 'no' || x.receipt === 'unsigned' ? 'warn' : 'good'} className="fin-receipt">
                {receipt}
              </span>
            </Fact>
          )}
        </div>
        <div className="fin-actions">
          {types.length > 1 && (
            <Button variant="default" onClick={() => setTyping(true)} data-fin-type>
              {t('fin.ui.type')}
            </Button>
          )}
          {op.count && op.count.diffFils !== 0 && (
            <Button variant="default" onClick={() => setExplaining(true)} data-fin-explain>
              {t('fin.ui.explain')}
            </Button>
          )}
          {onRecord && op.entry && (
            <Button variant="default" onClick={onRecord} data-fin-record>
              {t('fin.ui.openRecord')}
            </Button>
          )}
        </div>
        {changes.length > 0 && (
          <div className="fin-card" data-fin-record-changes>
            <div className="fin-card-title">{t('fin.ui.recordChanges')}</div>
            {changes.map((c) => (
              <div key={c.row.id} className="fin-change">
                <span className="fin-change-head">
                  <span className="fin-strong" data-tone={c.tone === 'bad' ? 'bad' : undefined}>
                    {c.act.charAt(0).toUpperCase() + c.act.slice(1)}
                  </span>
                  <span className="tnum fin-dim">
                    {c.day} {c.time}
                  </span>
                </span>
                {c.detail ? <span className="fin-op-sub">{withNumbers(c.detail)}</span> : null}
              </div>
            ))}
          </div>
        )}
      </Stack>
      <TypeSheet opened={typing} onClose={() => setTyping(false)} op={op} types={types} />
      <ExplainSheet opened={explaining} onClose={() => setExplaining(false)} op={op} />
    </Modal>
  );
}

/* ---------------- Its type ---------------- */

function TypeSheet({ opened, onClose, op, types }: { opened: boolean; onClose: () => void; op: FinOp; types: TxnType[] }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const pick = (type: TxnType | null) =>
    run(async () => {
      const before = await setOpType(op.key, type);
      haptic('success');
      onClose();
      undoToast(t('fin.ui.typeSaved'), t('common.undo'), () => void restoreTag(op.key, before));
    });
  return (
    <Modal opened={opened} onClose={onClose} title={t('fin.ui.chooseType')}>
      <Stack gap={6} className="fin-sheet" data-fin-types>
        {types.map((ty) => (
          <button key={ty} type="button" className="fin-pick" data-active={op.type === ty} onClick={() => void pick(ty)} data-fin-type-pick={ty}>
            <span>{t(`fin.type.${ty}`)}</span>
            {op.type === ty ? <IconCheck size={18} aria-hidden /> : null}
          </button>
        ))}
        {op.by === 'hand' && (
          <Button variant="subtle" color="gray" onClick={() => void pick(null)} data-fin-type-reset>
            {t('fin.ui.typeReset')}
          </Button>
        )}
      </Stack>
    </Modal>
  );
}

function ExplainSheet({ opened, onClose, op }: { opened: boolean; onClose: () => void; op: FinOp }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const [why, setWhy] = useState('');
  useEffect(() => {
    if (opened) setWhy(op.count?.why ?? '');
  }, [opened, op]);
  const save = () =>
    run(async () => {
      const before = await explainCount(op.key, why);
      haptic('success');
      onClose();
      undoToast(t('fin.ui.explained'), t('common.undo'), () => void restoreTag(op.key, before));
    });
  return (
    <Modal opened={opened} onClose={onClose} title={t('fin.ui.explainTitle')}>
      <Stack gap="sm" className="fin-sheet">
        <Text size="sm" c="dimmed">
          {op.count ? `${t('fin.col.expected')} ${plain(op.count.expectedFils)} · ${t('fin.col.actual')} ${plain(op.count.actualFils)} · ${signedPlain(op.count.diffFils)}` : ''}
        </Text>
        <Textarea value={why} onChange={(e) => setWhy(e.currentTarget.value)} autosize minRows={2} maxRows={6} aria-label={t('fin.col.explanation')} data-autofocus data-fin-why />
        <Button onClick={() => void save()} data-fin-why-save>
          {t('common.save')}
        </Button>
      </Stack>
    </Modal>
  );
}

/* ---------------- Money from the owner ---------------- */

const OWNER_METHODS: OwnerFundsMethod[] = ['cash', 'card', 'transfer'];

/** «Получено от владельца»: the amount, how, the day — three fields; what for, who gave, who took — only under «Ещё». */
export function ReceiveSheet({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  const today = dubaiDate();
  const [amount, setAmount] = useState<number>();
  const [method, setMethod] = useState<OwnerFundsMethod>('cash');
  const [date, setDate] = useState(today);
  const [more, setMore] = useState(false);
  const [purpose, setPurpose] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  useEffect(() => {
    if (!opened) return;
    setAmount(undefined);
    setMethod('cash');
    setDate(dubaiDate());
    setMore(false);
    setPurpose('');
    setFrom('');
    setTo('');
  }, [opened]);
  const save = () =>
    run(async () => {
      if (!amount) return;
      const income = await addOwnerFunds({ amountFils: amount, method, date, purpose, from, to });
      haptic('success');
      onClose();
      undoToast(t('fin.ui.received', { amount: formatAed(amount) }), t('common.undo'), () => void removeEntry({ source: 'income', id: income.id }));
    });
  return (
    <Modal opened={opened} onClose={onClose} title={t('fin.ui.receive')}>
      <Stack gap="md" className="fin-sheet" data-fin-receive>
        <MoneyInput big label={t('fin.col.amount')} value={amount} onChange={setAmount} autoFocus />
        <ScrollTabs segmented mb="0" value={method} onChange={(m) => setMethod(m as OwnerFundsMethod)} items={OWNER_METHODS.map((m) => ({ value: m, label: t(`fin.method.${m}`) }))} />
        <Group gap="xs">
          <DayPill value={date} onChange={setDate} max={today} />
        </Group>
        <button type="button" className="fin-more" onClick={() => setMore((m) => !m)} aria-expanded={more} data-fin-receive-more>
          {t('fin.ui.moreFields')}
        </button>
        <Fold open={more}>
          <Stack gap="sm">
            <TextInput label={t('fin.ui.purpose')} value={purpose} onChange={(e) => setPurpose(e.currentTarget.value)} />
            <Group grow gap="sm">
              <TextInput label={t('fin.ui.from')} value={from} onChange={(e) => setFrom(e.currentTarget.value)} />
              <TextInput label={t('fin.ui.to')} value={to} onChange={(e) => setTo(e.currentTarget.value)} />
            </Group>
          </Stack>
        </Fold>
        <Button size="lg" onClick={() => void save()} loading={busy} disabled={!amount} data-fin-receive-save>
          {amount ? t('fin.ui.receiveSave', { amount: formatAed(amount) }) : t('fin.ui.receive')}
        </Button>
      </Stack>
    </Modal>
  );
}

/** Who the owner is and which receipts are his money — said once, confirmed by a person, undone at once. */
export function OwnerSheet({ opened, onClose, data }: { opened: boolean; onClose: () => void; data: FinanceData }) {
  const { t, i18n } = useTranslation();
  const { run } = useAction();
  const cats = useMemo(() => [...data.lookups.incomeCats.values()].filter((c: IncomeCategory) => c.active !== false && c.code !== 'debt'), [data]);
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  useEffect(() => {
    if (!opened) return;
    setName(data.owner.name);
    setPicked(data.owner.categories);
  }, [opened, data]);
  const save = () =>
    run(async () => {
      const before = await saveOwner({ name, categories: picked });
      haptic('success');
      onClose();
      undoToast(t('fin.ui.ownerSaved'), t('common.undo'), () => void restoreOwner(before));
    });
  const word = (c: IncomeCategory) => (i18n.language === 'ru' ? c.nameRu : c.nameEn) || c.nameEn || c.code;
  return (
    <Modal opened={opened} onClose={onClose} title={t('fin.ui.ownerSetup')}>
      <Stack gap="md" className="fin-sheet" data-fin-owner-sheet>
        <TextInput label={t('fin.ui.ownerName')} value={name} onChange={(e) => setName(e.currentTarget.value)} />
        <div>
          <Text size="sm" fw={600} mb={6}>
            {t('fin.ui.ownerAskNone')}
          </Text>
          <div className="chip-row wrap">
            {cats.map((c) => (
              <button
                key={c.code}
                type="button"
                className="chip"
                data-active={picked.includes(c.code)}
                onClick={() => setPicked((p) => (p.includes(c.code) ? p.filter((x) => x !== c.code) : [...p, c.code]))}
                data-fin-owner-cat={c.code}
              >
                {word(c)}
              </button>
            ))}
          </div>
        </div>
        <Button onClick={() => void save()} data-fin-owner-save>
          {picked.length ? t('fin.ui.ownerYes') : t('fin.ui.ownerNone')}
        </Button>
      </Stack>
    </Modal>
  );
}

/* ---------------- The report to the owner ---------------- */

const LANG_KEY = 'mygarage.finLang';
const langNow = (): DocLang => {
  try {
    return localStorage.getItem(LANG_KEY) === 'ru' ? 'ru' : 'en';
  } catch {
    return 'en';
  }
};

/**
 * The report in its three forms: the PDF (for WhatsApp), the workbook, the short text. English unless Russian is picked (the
 * choice kept on this device). The files are made as the sheet opens — an iPhone shares only right in the tap. Beside them, quiet — the
 * accountant's (v1.118): the only ones with VAT and TRN.
 */
export function ExportSheet({ opened, onClose, period, data }: { opened: boolean; onClose: () => void; period: Period & { advance?: string }; data: FinanceData }) {
  const { t } = useTranslation();
  const [lang, setLang] = useState<DocLang>(langNow);
  const [files, setFiles] = useState<ReportFiles>();
  const [pdf, setPdf] = useState<File | null>();
  const [excel, setExcel] = useState<File>();
  const [csv, setCsv] = useState<File[]>();
  const [text, setText] = useState('');
  const phone = usePhone();
  const ready = useWaSel(waReady);
  const [picking, setPicking] = useState(false);
  const { run, busy } = useAction({ exclusive: true });
  // (its own: the report on its way to the owner does not keep the accountant's files from being saved)
  const { run: runCsv } = useAction();
  useEffect(() => {
    if (!opened) return;
    let alive = true;
    setFiles(undefined);
    setPdf(undefined);
    setExcel(undefined);
    setCsv(undefined);
    // (not made — said, the tile stays grey)
    void runCsv(() => accountantFiles(period.from, period.to, lang)).then((f) => alive && f && setCsv(f));
    void reportFiles(period, lang, data).then(async (f) => {
      if (!alive) return;
      setFiles(f);
      setText(f.text);
      setExcel(f.excel());
      try {
        const p = await f.pdf();
        if (alive) setPdf(p);
      } catch (e) {
        console.error(e);
        if (alive) setPdf(null);
      }
    });
    return () => {
      alive = false;
    };
  }, [opened, lang, period.from, period.to, period.advance, data]);
  const pickLang = (l: string) => {
    const next: DocLang = l === 'ru' ? 'ru' : 'en';
    setLang(next);
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {
      /* private mode */
    }
  };
  const owner = waAutoOf(data.settings.waAuto).boss.to;
  const toOwner = (to: WaTarget) =>
    run(async () => {
      if (!pdf) return;
      await sendWaFile(to.chat, pdf, { name: pdf.name, caption: text.trim(), doc: true });
      haptic('success');
      onClose();
    }, 'fin.ui.sent');
  const pickOwner = (to: WaTarget) => {
    void saveWaAuto('boss', data.settings.waAuto?.boss?.on === undefined ? { to, on: false } : { to });
    void toOwner(to);
  };
  const shareText = () => {
    const shared = { text: text.trim() };
    if (typeof navigator.share === 'function') void navigator.share(shared).catch(() => undefined);
    else void copyText(text.trim());
  };
  // The accountant's three: a phone hands them over at once, a PC saves them.
  const toAccountant = () => {
    if (!csv) return;
    const save = async () => {
      for (const f of csv) await downloadBlob(f, f.name);
    };
    if (phone && canShareFiles(csv)) void navigator.share({ files: csv }).catch((e: unknown) => ((e as Error)?.name === 'AbortError' ? undefined : runCsv(save)));
    else void runCsv(save);
  };
  const shareAll = () => {
    if (!pdf) return;
    const shared = { files: [pdf], text: text.trim() };
    if (typeof navigator.canShare === 'function' && navigator.canShare(shared)) void navigator.share(shared).catch((e: unknown) => (e as Error)?.name !== 'AbortError' && downloadFile(pdf));
    else downloadFile(pdf);
  };
  return (
    <Modal opened={opened} onClose={onClose} title={t('fin.ui.export')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="md" className="fin-sheet" data-fin-export>
        <Text size="sm" c="dimmed">
          {files?.v.periodLine ?? `${dmy(period.from)} – ${dmy(period.to)}`}
        </Text>
        <div>
          <Text size="sm" fw={600} mb={6}>
            {t('fin.ui.lang')}
          </Text>
          <ScrollTabs
            segmented
            mb="0"
            value={lang}
            onChange={pickLang}
            items={[
              { value: 'en', label: 'English' },
              { value: 'ru', label: 'Русский' },
            ]}
          />
        </div>
        <div className="action-tiles">
          <button type="button" className="action-tile" disabled={!pdf} onClick={() => pdf && void openPdf({ blob: pdf, filename: pdf.name })} data-fin-pdf>
            <IconFileTypePdf size={26} stroke={1.7} style={{ color: 'var(--mantine-color-red-7)' }} aria-hidden />
            <span>{t('fin.ui.pdf')}</span>
          </button>
          <button type="button" className="action-tile" disabled={!excel} onClick={() => excel && shareOrDownload(excel)} data-fin-excel>
            <IconFileSpreadsheet size={26} stroke={1.7} style={{ color: 'var(--mantine-color-green-7)' }} aria-hidden />
            <span>{t('fin.ui.excel')}</span>
          </button>
          <button type="button" className="action-tile" disabled={!csv} onClick={toAccountant} data-fin-csv>
            <IconFileTypeCsv size={26} stroke={1.7} style={{ color: 'var(--app-label-2)' }} aria-hidden />
            <span>{t('report.accountant')}</span>
          </button>
        </div>
        {pdf === undefined && <Skeleton height={8} radius="xl" />}
        <Textarea label={t('fin.ui.text')} value={text} onChange={(e) => setText(e.currentTarget.value)} autosize minRows={6} maxRows={14} className="fin-text" disabled={!files} data-fin-text />
        {/* (As wide as their words: halves cut «Поделиться текстом» on a phone.) */}
        <Group gap={8} grow preventGrowOverflow={false}>
          <Button
            variant="default"
            leftSection={<IconCopy size={18} />}
            disabled={!text}
            onClick={() =>
              void copyText(text.trim()).then((ok) => {
                if (ok) haptic('success');
              })
            }
            data-fin-copy
          >
            {t('fin.ui.copy')}
          </Button>
          <Button variant="default" leftSection={<IconShare size={18} />} disabled={!text} onClick={shareText} data-fin-share-text>
            {t('fin.ui.shareText')}
          </Button>
        </Group>
        {ready ? (
          <Group gap={10} wrap="nowrap">
            <Button size="lg" color="green" style={{ flex: 1 }} leftSection={<IconBrandWhatsapp size={22} />} loading={busy} disabled={!pdf} onClick={() => (owner ? void toOwner(owner) : setPicking(true))} data-fin-wa>
              {t('fin.ui.toOwner')}
            </Button>
            <ActionIcon size={50} radius="xl" variant="default" aria-label={t('fin.ui.share')} disabled={!pdf} onClick={shareAll}>
              <IconShare size={22} />
            </ActionIcon>
          </Group>
        ) : (
          <Button size="lg" leftSection={<IconShare size={20} />} disabled={!pdf} onClick={shareAll} data-fin-share>
            {t('fin.ui.share')}
          </Button>
        )}
      </Stack>
      {ready && <ChatPicker opened={picking} onClose={() => setPicking(false)} onPick={pickOwner} kind="person" title={t('dayReport.pickOwner')} confirmLabel={t('wa.pickThis')} />}
    </Modal>
  );
}

/* ---------------- The expense sheet's offer ---------------- */
