import { ActionIcon, Button, Group, Modal, Skeleton, Stack, Text, Textarea, TextInput } from '@mantine/core';
import { IconBrandWhatsapp, IconCheck, IconCopy, IconFileSpreadsheet, IconFileTypePdf, IconShare } from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { dubaiDate } from '../../../domain/dates';
import { canBeFunded, typesFor, type FinOp, type TxnType } from '../../../domain/finance';
import { unlinkedFils, type Advance, type Period } from '../../../domain/financeReport';
import { formatAed } from '../../../domain/money';
import type { IncomeCategory } from '../../../domain/types';
import { waAutoOf, type WaTarget } from '../../../domain/waAuto';
import { openPdf } from '../../../services/documents';
import { removeEntry } from '../../../services/entries';
import { addOwnerFunds, explainCount, linkFunds, openAdvances, restoreOwner, restoreTag, saveOwner, setAdvanceInfo, setOpType, type FinanceData, type OwnerFundsMethod } from '../../../services/finance';
import { dmy, recordChanges, type DocLang, type OpView } from '../../../services/financeDocs';
import { reportFiles, type ReportFiles } from '../../../services/financePdf';
import { saveWaAuto } from '../../../services/waAuto';
import { sendWaFile, waReady } from '../../../services/whatsapp';
import { copyText } from '../../../ui/clipboard';
import { MoneyInput, ScrollTabs, undoToast } from '../../../ui/components';
import { DayPill } from '../../../ui/DateFields';
import { Fold } from '../../../ui/Fold';
import { haptic } from '../../../ui/haptics';
import { useAction, useLang } from '../../../ui/hooks';
import { downloadFile, shareOrDownload } from '../../../ui/share';
import { useWaSel } from '../../../ui/waSel';
import { ChatPicker } from '../../whatsapp/ChatPicker';
import { UsedBar, type FinTone } from './charts';

/*
 * The Money Tracker's sheets (v1.96). Every decision is a person's and is undone at once («Отменить»): a type confirmed or
 * corrected, money linked to an advance, a difference explained, money received from the owner, who the owner is. Nothing is
 * linked, confirmed or sent by itself — the app only offers.
 */

export const plain = (fils: number) => formatAed(fils, 'en', false);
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

function Fact({ label, children, onClick }: { label: string; children: React.ReactNode; onClick?: () => void }) {
  return (
    <div className={onClick ? 'fin-fact tap' : 'fin-fact'} onClick={onClick} role={onClick ? 'button' : undefined} tabIndex={onClick ? 0 : undefined}>
      <span className="fin-fact-label">{label}</span>
      <span className="fin-fact-value">{children}</span>
    </div>
  );
}

/** Words with an advance's number in them: the number never breaks at its hyphens. */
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
  advances,
  onRecord,
}: {
  opened: boolean;
  onClose: () => void;
  op: FinOp;
  x: OpView;
  data: FinanceData;
  advances: Advance[];
  /** The record itself (edit, delete — services/entries.ts). */
  onRecord?: () => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { run } = useAction();
  const [typing, setTyping] = useState(false);
  const [linking, setLinking] = useState(false);
  const [explaining, setExplaining] = useState(false);
  const types = op.entry ? typesFor(op.entry) : [];
  const fundable = canBeFunded(op) && advances.some((a) => a.confirmed && a.op.holder === op.holder && a.op.date <= op.date);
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
          <Fact label={t('fin.ui.when')}>{[dmy(op.date), op.time ?? (op.count ? '' : t('fin.status.timeUnknown'))].filter(Boolean).join(' · ')}</Fact>
          <Fact label={t('fin.col.type')}>
            {x.type}
            {op.by === 'hand' ? <span className="fin-dim"> · {t('fin.status.byHand')}</span> : op.by === 'rule' ? <span className="fin-dim"> · {t('fin.status.byRule')}</span> : null}
          </Fact>
          {op.method !== 'none' && <Fact label={t('fin.col.method')}>{x.method}</Fact>}
          <Fact label={t('fin.col.holder')}>{x.holder}</Fact>
          {x.source && (
            <Fact label={t('fin.col.source')}>
              <span data-tone={x.source && op.funds.length ? undefined : unlinkedFils(op) > 0 && fundable ? 'warn' : undefined} className="fin-source">
                {withNumbers(x.source)}
              </span>
            </Fact>
          )}
          {x.who && <Fact label={op.kind === 'in' ? t('fin.col.from') : t('fin.col.recipient')}>{x.who}</Fact>}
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
          {fundable && (
            <Button variant="default" onClick={() => setLinking(true)} data-fin-link>
              {t('fin.ui.link')}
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
      <LinkSheet opened={linking} onClose={() => setLinking(false)} op={op} advances={advances} />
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

/* ---------------- What advance paid it ---------------- */

function LinkSheet({ opened, onClose, op, advances }: { opened: boolean; onClose: () => void; op: FinOp; advances: Advance[] }) {
  const { t } = useTranslation();
  const { run, busy } = useAction({ exclusive: true });
  // The advances it may be paid from: confirmed, the same purse, received no later than the money went.
  const candidates = useMemo(() => advances.filter((a) => a.confirmed && a.op.holder === op.holder && a.op.date <= op.date), [advances, op]);
  const linkedNow = (key: string) => op.funds.filter((f) => f.adv === key).reduce((s, f) => s + f.fils, 0);
  const room = (a: Advance) => Math.max(0, a.balanceFils + linkedNow(a.key));
  const [picked, setPicked] = useState<Map<string, number | undefined>>(new Map());
  useEffect(() => {
    if (opened) setPicked(new Map(op.funds.map((f) => [f.adv, f.fils])));
  }, [opened, op]);
  const total = [...picked.values()].reduce((s: number, f) => s + (f ?? 0), 0);
  const over = total > op.amountFils;
  const toggle = (a: Advance) =>
    setPicked((m) => {
      const n = new Map(m);
      if (n.has(a.key)) n.delete(a.key);
      else n.set(a.key, Math.min(room(a), Math.max(0, op.amountFils - total)));
      return n;
    });
  const save = () =>
    run(async () => {
      const before = await linkFunds(
        op.key,
        [...picked.entries()].map(([adv, fils]) => ({ adv, fils: fils ?? 0 })),
      );
      haptic('success');
      onClose();
      undoToast(t('fin.ui.linked'), t('common.undo'), () => void restoreTag(op.key, before));
    });
  return (
    <Modal opened={opened} onClose={onClose} title={t('fin.ui.linkTitle')}>
      <Stack gap="sm" className="fin-sheet" data-fin-link-sheet>
        <Text size="sm" c="dimmed">
          {plain(op.amountFils)} AED · {dmy(op.date)}
        </Text>
        {candidates.map((a) => {
          const on = picked.has(a.key);
          return (
            <div key={a.key} className="fin-link-row" data-active={on}>
              <button type="button" className="fin-pick" data-active={on} onClick={() => toggle(a)} data-fin-link-adv={a.no}>
                <span>
                  <b>{a.no}</b>
                  <span className="fin-dim"> · {dmy(a.op.date)}</span>
                </span>
                <span className="fin-dim tnum">{t('fin.ui.linkLeft', { amount: plain(room(a)) })}</span>
              </button>
              <Fold open={on}>
                <MoneyInput label={t('fin.ui.linkAmount')} value={picked.get(a.key)} onChange={(f) => setPicked((m) => new Map(m).set(a.key, f))} />
              </Fold>
            </div>
          );
        })}
        {total < op.amountFils && picked.size > 0 && (
          <Text size="sm" c="dimmed">
            {t('fin.ui.linkRest', { amount: plain(op.amountFils - total) })}
          </Text>
        )}
        <Group gap={8} grow>
          <Button variant="default" onClick={() => setPicked(new Map())} disabled={!picked.size}>
            {t('fin.ui.unlink')}
          </Button>
          <Button onClick={() => void save()} loading={busy} disabled={over} data-fin-link-save>
            {t('fin.ui.linkSave')}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/* ---------------- Why a count differed ---------------- */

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

/* ---------------- One advance ---------------- */

export function AdvanceSheet({
  opened,
  onClose,
  a,
  lines,
  onOp,
  onReport,
}: {
  opened: boolean;
  onClose: () => void;
  a: Advance;
  /** Its linked payments and the estimate's, with their words. */
  lines: (key: string) => OpView | undefined;
  onOp: (key: string) => void;
  onReport: () => void;
}) {
  const { t } = useTranslation();
  const { run } = useAction();
  const [editing, setEditing] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [purpose, setPurpose] = useState('');
  useEffect(() => {
    if (!opened) return;
    setEditing(false);
    setFrom(a.from ?? '');
    setTo(a.to ?? '');
    setPurpose(a.purpose ?? '');
  }, [opened, a]);
  const save = () =>
    run(async () => {
      const before = await setAdvanceInfo(a.key, { from, to, purpose });
      haptic('success');
      setEditing(false);
      undoToast(t('common.saved'), t('common.undo'), () => void restoreTag(a.key, before));
    });
  const tone: FinTone | 'good' | 'dim' = a.status === 'over' ? 'bad' : a.status === 'unconfirmed' ? 'warn' : a.status === 'used' ? 'dim' : 'good';
  return (
    <Modal opened={opened} onClose={onClose} title={a.no} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="md" className="fin-sheet" data-fin-advance={a.no}>
        <Group justify="space-between" wrap="nowrap">
          <Text size="sm" c="dimmed">
            {[dmy(a.op.date), a.op.time, t(`fin.method.${a.op.method}`)].filter(Boolean).join(' · ')}
          </Text>
          <FinChip tone={tone}>{t(`fin.status.${a.status}`)}</FinChip>
        </Group>
        {(a.from || a.to || a.purpose) && (
          <Text size="sm">{[a.purpose, a.from ? `${t('fin.col.from')}: ${a.from}` : '', a.to ? `${t('fin.col.to')}: ${a.to}` : ''].filter(Boolean).join(' · ')}</Text>
        )}
        <div className="fin-adv-figures">
          <Fig label={t('fin.col.amount')} fils={a.amountFils} tone="in" />
          <Fig label={t('fin.col.spent')} fils={a.spentFils} tone="out" />
          <Fig label={t('fin.col.returned')} fils={a.returnedFils} tone="move" />
          <Fig label={t('fin.col.left')} fils={a.balanceFils} tone={a.balanceFils < 0 ? 'bad' : 'ink'} />
        </div>
        <UsedBar bp={a.usedBp} text={`${Math.round(a.usedBp / 100)}% ${t('fin.col.used').toLowerCase()}`} />
        <div>
          <div className="group-title">{t('fin.doc.timeline')}</div>
          <div className="fin-table" role="table">
            <div className="fin-tr fin-th" role="row">
              <span role="columnheader">{t('fin.col.date')}</span>
              <span role="columnheader">{t('fin.col.in')}</span>
              <span role="columnheader">{t('fin.col.out')}</span>
              <span role="columnheader">{t('fin.col.balance')}</span>
            </div>
            {a.days.map((d) => (
              <div key={d.date} className="fin-tr" role="row">
                <span role="cell">{dmy(d.date).slice(0, 5)}</span>
                <span role="cell" className="tnum" data-tone="in">
                  {d.inFils ? `+${plain(d.inFils)}` : ''}
                </span>
                <span role="cell" className="tnum" data-tone={d.spentFils ? 'out' : 'move'}>
                  {d.spentFils + d.returnedFils ? `−${plain(d.spentFils + d.returnedFils)}` : ''}
                </span>
                <span role="cell" className="tnum" data-tone={d.afterFils < 0 ? 'bad' : undefined}>
                  {plain(d.afterFils)}
                </span>
              </div>
            ))}
          </div>
        </div>
        <div>
          <div className="group-title">{t('fin.doc.linkedTitle')}</div>
          {a.links.length ? (
            <div className="list">
              {a.links.map((l) => {
                const x = lines(l.op.key);
                return (
                  <button key={l.op.key} type="button" className="fin-op-row" onClick={() => onOp(l.op.key)} data-fin-linked={l.op.key}>
                    <span className="fin-op-when">{dmy(l.op.date).slice(0, 5)}</span>
                    <span className="fin-op-what">
                      <span className="fin-op-title">{x?.what || x?.type}</span>
                      <span className="fin-op-sub">{[x?.type !== x?.what ? x?.type : '', x?.order].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="fin-op-sum tnum" data-tone={l.kind === 'returned' ? 'move' : 'out'}>
                      −{plain(l.fils)}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <Text size="sm" c="dimmed">
              {t('fin.doc.noLinks')}
            </Text>
          )}
        </div>
        {a.estimate.fils > 0 && (
          <div className="fin-estimate" data-fin-estimate>
            <Text size="sm" fw={700}>
              {t('fin.doc.estimateTitle')}
            </Text>
            <Text size="sm">{t('fin.doc.estimateText', { amount: formatAed(a.estimate.fils) })}</Text>
            {a.estimate.items.slice(0, 8).map((it) => {
              const x = lines(it.op.key);
              return (
                <button key={it.op.key} type="button" className="fin-op-row" onClick={() => onOp(it.op.key)}>
                  <span className="fin-op-when">{dmy(it.op.date).slice(0, 5)}</span>
                  <span className="fin-op-what">
                    <span className="fin-op-title">{x?.what || x?.type}</span>
                  </span>
                  <span className="fin-op-sum tnum" data-tone="warn">
                    ≈ {plain(it.fils)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
        <Fold open={editing}>
          <Stack gap="sm">
            <TextInput label={t('fin.ui.purpose')} value={purpose} onChange={(e) => setPurpose(e.currentTarget.value)} />
            <Group grow gap="sm">
              <TextInput label={t('fin.ui.from')} value={from} onChange={(e) => setFrom(e.currentTarget.value)} />
              <TextInput label={t('fin.ui.to')} value={to} onChange={(e) => setTo(e.currentTarget.value)} />
            </Group>
            <Button onClick={() => void save()}>{t('common.save')}</Button>
          </Stack>
        </Fold>
        <div className="fin-actions">
          {!editing && a.confirmed && (
            <Button variant="default" onClick={() => setEditing(true)} data-fin-adv-edit>
              {t('fin.ui.editAdvance')}
            </Button>
          )}
          <Button variant="default" onClick={onReport} data-fin-adv-report>
            {t('fin.ui.advanceReport')}
          </Button>
        </div>
      </Stack>
    </Modal>
  );
}

function Fig({ label, fils, tone }: { label: string; fils: number; tone: FinTone }) {
  return (
    <div className="fin-fig" data-tone={tone}>
      <span className="fin-fig-label">{label}</span>
      <span className="fin-fig-value tnum">{plain(fils)}</span>
    </div>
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
 * choice kept on this device). The files are made as the sheet opens — an iPhone shares only right in the tap.
 */
export function ExportSheet({ opened, onClose, period, data }: { opened: boolean; onClose: () => void; period: Period & { advance?: string }; data: FinanceData }) {
  const { t } = useTranslation();
  const [lang, setLang] = useState<DocLang>(langNow);
  const [files, setFiles] = useState<ReportFiles>();
  const [pdf, setPdf] = useState<File | null>();
  const [excel, setExcel] = useState<File>();
  const [text, setText] = useState('');
  const ready = useWaSel(waReady);
  const [picking, setPicking] = useState(false);
  const { run, busy } = useAction({ exclusive: true });
  useEffect(() => {
    if (!opened) return;
    let alive = true;
    setFiles(undefined);
    setPdf(undefined);
    setExcel(undefined);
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
        </div>
        {pdf === undefined && <Skeleton height={8} radius="xl" />}
        <Textarea label={t('fin.ui.text')} value={text} onChange={(e) => setText(e.currentTarget.value)} autosize minRows={6} maxRows={14} className="fin-text" disabled={!files} data-fin-text />
        <Group gap={8} grow>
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

/**
 * «Из аванса владельца?» in the expense sheet: the owner's advances that still have money, of the purse the money goes from,
 * received no later than the day — chips; none picked by itself (v1.96, the owner: «предлагать, но не подтверждать
 * автоматически»). The sheet links the one picked when it saves.
 */
export function AdvancePick({ holder, date, value, onChange }: { holder: 'cash_box' | 'bank' | undefined; date: string; value: string | undefined; onChange: (key: string | undefined, leftFils?: number) => void }) {
  const { t } = useTranslation();
  const [list, setList] = useState<Advance[]>([]);
  useEffect(() => {
    let alive = true;
    void openAdvances().then(
      (a) => alive && setList(a),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, []);
  const fit = holder ? list.filter((a) => a.op.holder === holder && a.op.date <= date) : [];
  useEffect(() => {
    if (value && !fit.some((a) => a.key === value)) onChange(undefined);
  }, [value, fit, onChange]);
  if (!fit.length) return null;
  return (
    <div className="fin-sheet" data-fin-advance-pick>
      <Text size="sm" fw={600} mb={6}>
        {t('fin.ui.suggestTitle')}
      </Text>
      <div className="chip-row fade-row">
        {fit.map((a) => (
          <button key={a.key} type="button" className="chip" data-active={value === a.key} onClick={() => onChange(value === a.key ? undefined : a.key, a.balanceFils)} data-fin-pick-adv={a.no}>
            {a.no} · {t('fin.ui.left', { amount: plain(a.balanceFils) })}
          </button>
        ))}
      </div>
    </div>
  );
}
