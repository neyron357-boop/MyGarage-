import { ActionIcon, Button, Group, Modal, Skeleton, Stack, Text, Textarea } from '@mantine/core';
import { IconAlertTriangle, IconBrandWhatsapp, IconCircleCheck, IconDownload, IconFileTypePdf, IconSend, IconShare } from '@tabler/icons-react';
import { notifications } from '@mantine/notifications';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dubaiDate } from '../../domain/dates';
import { fitsCaption } from '../../domain/docMessage';
import type { LedgerEntry } from '../../domain/ledger';
import { formatAed } from '../../domain/money';
import { hasTrail, type MoneyTrail } from '../../domain/moneyTrail';
import type { WaTarget } from '../../domain/waAuto';
import { openPdf, viewPdf } from '../../services/documents';
import { loadTrail, loadTrailData, trailFile, trailKey, trailMark, trailNoReceipt, trailPdf, trailText, type TrailData, type TrailFile } from '../../services/moneyTrail';
import { saveWaAuto } from '../../services/waAuto';
import { sendWaFile, sendWaText, waReady } from '../../services/whatsapp';
import { useCalmQuery } from '../../ui/calmQuery';
import { DayPill } from '../../ui/DateFields';
import { haptic } from '../../ui/haptics';
import { EmptyState } from '../../ui/components';
import { isDbLost, reopenForDb } from '../../ui/dbLost';
import { useAction, usePhone } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { downloadFile, shareOrDownload } from '../../ui/share';
import { useWaSel } from '../../ui/waSel';
import { ChatPicker } from '../whatsapp/ChatPicker';
import { useCategoryLabel } from './LedgerTab';
import { useOwnerChat } from './ownerChat';
import { OwnerVideoButton } from './OwnerVideo';
import { Proofs } from './Proofs';

/*
 * Where a money that came in went (v1.141, the manager: «на любой приход, если нажал, открывается мини-карточка… и в нём чтобы мог скачать
 * PDF-файл… куда эти деньги ушли… осталось вот столько»): in every money in's sheet — how much went since, what is left, the PDF by a tap;
 * and the sheet it goes to the owner from, as the debt's one (OwePaper.tsx): the message, the receipts that are missing, the file.
 */

const TABLES = ['payments', 'incomes', 'expenses', 'cashMovements', 'cashClosings', 'creditPayments', 'orders', 'salaryPayments', 'settings'];
/** The paper says more: whose, which car, the invoice, the photos. */
const PAPER_TABLES = [...TABLES, 'media', 'invoices', 'vehicles', 'customers', 'expenseCategories'];

const sum = (fils: number) => formatAed(fils, 'en', false).replace(/^-/, '−');

export function MoneyTrailBlock({ entry }: { entry: LedgerEntry }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const ref = { source: entry.source, id: entry.id };
  const trail = useCalmQuery(TABLES, async () => (hasTrail(entry) ? ((await loadTrail(ref))?.trail ?? null) : null), [entry.id, entry.source, entry.purse], 400);
  if (entry.kind !== 'in' || entry.source === 'closing' || entry.cancelled) return null;
  if (entry.purse === 'outside')
    return (
      <Text size="sm" c="dimmed" data-trail-owner>
        {t('moneyTrail.atOwner')}
      </Text>
    );
  // (deleted elsewhere while its sheet is open: the sheet says so itself)
  if (!hasTrail(entry) || (trail === null && !open)) return null;
  return (
    <div className="money-trail" data-money-trail={trail ? 'ready' : 'reading'}>
      <Text fw={600} size="sm">
        {t('moneyTrail.title')}
      </Text>
      <Figures trail={trail ?? undefined} />
      <div className="money-trail-buttons">
        <Button variant="default" px="xs" leftSection={<IconFileTypePdf size={18} />} disabled={!trail} onClick={() => viewPdf(trailPdf(ref), t('moneyTrail.title'))} data-trail-pdf>
          {t('moneyTrail.pdf1')}
        </Button>
        <Button variant="default" px="xs" leftSection={<IconBrandWhatsapp size={18} />} disabled={!trail} onClick={() => setOpen(true)} data-trail-open>
          {t('moneyTrail.toOwner1')}
        </Button>
        <OwnerVideoButton of={ref} disabled={!trail} variant="default" />
      </div>
      <LazySheet opened={open}>{(o) => <MoneyTrailSheet entry={entry} opened={o} onClose={() => setOpen(false)} />}</LazySheet>
    </div>
  );
}

function Figures({ trail }: { trail?: MoneyTrail }) {
  const { t } = useTranslation();
  if (!trail) return <Skeleton height={48} radius="md" />;
  return (
    <div className="money-trail-figures" data-trail-figures data-out={trail.outFils} data-left={trail.leftFils}>
      <div>
        <span>{t('moneyTrail.out')}</span>
        <b className="tnum">{trail.outFils ? `−${sum(trail.outFils)}` : sum(0)}</b>
      </div>
      <div>
        <span>{t(trail.purse === 'cash' ? 'moneyTrail.leftCash' : 'moneyTrail.left')}</span>
        <b className="tnum" data-low={trail.leftFils < 0 || undefined}>
          {sum(trail.leftFils)}
        </b>
      </div>
    </div>
  );
}

/** Lines without a photo shown at once; the rest — by a tap. */
const FEW = 4;

export function MoneyTrailSheet({ entry, opened, onClose }: { entry: LedgerEntry; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const phone = usePhone();
  const [till, setTill] = useState(dubaiDate);
  const [round, setRound] = useState(0);
  /** Tapped to try again for the photos that did not load. */
  const [again, setAgain] = useState(0);
  /** What the sheet shows: read again on every change of the books, kept while it says the same. */
  const [read, setRead] = useState<{ round: number; till: string; data: TrailData | null; mark: string }>();
  /** The books could not be read just now: what was read before stays, the file waits. */
  const [failed, setFailed] = useState(false);
  const [made, setMade] = useState<{ of: TrailData; again: number; file: TrailFile | null }>();
  const [text, setText] = useState('');
  /** The words the app wrote last: typed over, they are the manager's and stay. */
  const written = useRef('');
  /** The figures changed under the manager's own words. */
  const [newWords, setNewWords] = useState<string>();
  /** Photos being saved right now: the file waits for them. */
  const [saving, setSaving] = useState(0);
  /** Lines that had no photo since the sheet was opened: their places stay, whatever is added to them. */
  const [asked, setAsked] = useState<string[]>([]);
  const [all, setAll] = useState(false);
  const opening = useRef(0);
  /** One file is made at a time; the pictures of the last one are kept for the next. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const pics = useRef(new Map<string, string>());
  const ready = useWaSel(waReady);
  const [picking, setPicking] = useState(false);
  const { run, busy } = useAction({ exclusive: true });

  useEffect(() => {
    opening.current++;
    if (!opened) return;
    setTill(dubaiDate());
    setRead(undefined);
    setMade(undefined);
    setAsked([]);
    setAll(false);
    setText('');
    setNewWords(undefined);
    written.current = '';
    pics.current.clear();
  }, [opened, entry.id]);
  const load = async () => (await loadTrailData({ source: entry.source, id: entry.id }, till)) ?? null;
  const live = useCalmQuery(
    PAPER_TABLES,
    async () => {
      if (!opened) return undefined;
      try {
        const data = await load();
        return { id: entry.id, round, till, data, mark: data ? trailMark(data) : '' };
      } catch (e) {
        // (the database lost under the page, iPhone after the background: opened again)
        if (isDbLost(e)) reopenForDb();
        return { id: entry.id, round, till, failed: true as const };
      }
    },
    [opened, entry.id, entry.source, till, round],
    400,
  );
  useEffect(() => {
    // (what was read for another opening of the sheet, another day — not this one's)
    if (!opened || !live || live.id !== entry.id || live.till !== till) return;
    setFailed('failed' in live);
    if ('failed' in live) return;
    setRead((was) => (was?.data && was.till === live.till && was.mark === live.mark ? { ...live, data: was.data } : live));
  }, [live, opened]); // eslint-disable-line react-hooks/exhaustive-deps
  const data = read?.data ?? undefined;
  useEffect(() => {
    if (!data) return;
    const words = trailText(data);
    const before = written.current;
    written.current = words;
    // Something added before or after the app's words: they are replaced, what was added stays; changed inside — asked.
    if (text === before) setText(words);
    else if (text.includes(before)) setText(text.replace(before, () => words));
    else if (words !== before) setNewWords(words);
    setAsked((l) => [...l, ...trailNoReceipt(data).map(trailKey).filter((k) => !l.includes(k))]);
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!data) return;
    let alive = true;
    queue.current = queue.current.then(async () => {
      if (!alive) return;
      const file = await trailFile(data, pics.current).catch(() => null);
      if (alive) setMade({ of: data, again, file });
    });
    return () => {
      alive = false;
    };
  }, [data, again]);

  // Only the file of what is there now: another day picked, a photo being saved — the one before cannot go.
  const current = !saving && read?.round === round && read.till === till && data && made?.of === data && made.again === again ? made.file : undefined;
  const pdf = current?.pdf;
  const file = useMemo(() => (pdf ? new File([pdf.blob], pdf.filename, { type: 'application/pdf' }) : undefined), [pdf]);
  const making = !!data && current === undefined;
  const owner = useOwnerChat();
  const label = useCategoryLabel(data?.cats);
  const none = data ? trailNoReceipt(data).map(trailKey) : [];
  const lines = data ? [...data.trail.rows.map((r) => r.e), ...data.trail.unpaid.map((x) => x.e)].filter((e) => asked.includes(trailKey(e))) : [];
  const shown = all || lines.length <= FEW + 1 ? lines : lines.slice(0, FEW);
  const minus = !!data && data.trail.purse === 'cash' && (data.trail.beforeFils < 0 || data.trail.rows.some((r) => r.leftFils < 0));
  const wrong = none.length > 0 || !!current?.missing || minus;

  const toOwner = (to: WaTarget) => {
    if (!file) {
      // (the owner's chat was being picked while the figures changed)
      notifications.show({ color: 'orange', message: t('moneyTrail.changed') });
      return;
    }
    const own = opening.current;
    const words = text.trim();
    const one = fitsCaption(words);
    void run(async () => {
      // The books changed a moment ago (another device): not the file of before.
      const now = await load();
      if (!now || trailMark(now) !== read?.mark) {
        setRound((n) => n + 1);
        notifications.show({ color: 'orange', message: t('moneyTrail.changed') });
        return;
      }
      await sendWaFile(to.chat, file, { name: file.name, doc: true, ...(one && words ? { caption: words } : {}) });
      if (words && !one) await sendWaText(to.chat, words);
      haptic('success');
      notifications.show({ color: 'green', message: t('moneyTrail.sent') });
      if (opening.current === own) onClose();
    });
  };
  // The owner's chat picked here: the boss of the automation from now on — its reports stay as they were set (as the day report's).
  const pickOwner = (to: WaTarget) => {
    void saveWaAuto('boss', data?.settings.waAuto?.boss?.on === undefined ? { to, on: false } : { to });
    toOwner(to);
  };
  const onSaving = (_: string, on: boolean) => {
    setSaving((n) => n + (on ? 1 : -1));
    if (!on) setRound((n) => n + 1);
  };
  const share = () => {
    if (!file) return;
    const shared = { files: [file], text: text.trim() };
    if (typeof navigator.canShare === 'function' && navigator.canShare(shared))
      void navigator.share(shared).catch((e: unknown) => (e as Error)?.name !== 'AbortError' && downloadFile(file));
    else downloadFile(file);
  };

  return (
    <Modal opened={opened} onClose={onClose} title={t('moneyTrail.title')} classNames={{ content: 'sheet-grouped' }}>
      {read && !read.data ? (
        <EmptyState icon={IconFileTypePdf} title={t('moneyTrail.none')} />
      ) : (
      <Stack gap="md" data-trail-sheet>
        <Group justify="space-between" wrap="nowrap" gap="sm" mih={44}>
          <Text fz={22} fw={700} c="green.7" className="tnum">
            +{sum(entry.amountFils)}
          </Text>
          <Group gap={6} wrap="nowrap">
            <Text size="sm" c="dimmed">
              {t('moneyTrail.till')}
            </Text>
            <DayPill value={till} onChange={setTill} min={entry.date} label={t('moneyTrail.till')} />
          </Group>
        </Group>
        <Figures trail={data?.trail} />
        <Textarea aria-label={t('moneyTrail.message')} label={t('moneyTrail.message')} autosize minRows={5} maxRows={12} value={text} onChange={(e) => setText(e.currentTarget.value)} disabled={!data} data-trail-text />
        {(failed || current === null) && (
          <Button variant="light" color="orange" onClick={() => (failed ? setRound((n) => n + 1) : setAgain((n) => n + 1))} data-trail-retry>
            {t(failed ? 'moneyTrail.unread' : 'moneyTrail.retry')}
          </Button>
        )}
        {newWords !== undefined && (
          <Button
            variant="light"
            color="orange"
            onClick={() => {
              setText(newWords);
              setNewWords(undefined);
            }}
            data-trail-newwords
          >
            {t('moneyTrail.newWords')}
          </Button>
        )}
        {(lines.length > 0 || !!current?.missing || minus) && (
          <div className="day-checks" data-trail-checks data-ok={!wrong || undefined}>
            <Group gap={8} wrap="nowrap">
              {wrong ? <IconAlertTriangle size={18} color="var(--mantine-color-orange-6)" aria-hidden /> : <IconCircleCheck size={18} color="var(--mantine-color-green-6)" aria-hidden />}
              <Text fw={600} size="sm">
                {t(wrong ? 'moneyTrail.check.title' : 'moneyTrail.check.ok')}
              </Text>
            </Group>
            {minus && (
              <div className="day-check" data-trail-minus>
                {t('moneyTrail.check.minus')}
              </div>
            )}
            {!!current?.missing && (
              <button type="button" className="day-check" onClick={() => setAgain((n) => n + 1)} data-trail-missing={current.missing}>
                {t('moneyTrail.check.missing', { count: current.missing })}
              </button>
            )}
            {/* A line given its photo keeps its place (the next one's tile does not come under the finger). */}
            {shown.map((e) => {
              const key = trailKey(e);
              const words = { what: [label(e), e.shop ?? e.vendor ?? e.owedTo].filter(Boolean).join(' · '), sum: sum(e.amountFils) };
              return (
                <div key={key} data-trail-row={key} data-trail-no-receipt={none.includes(key) || undefined}>
                  <div className="day-check">{t(none.includes(key) ? 'moneyTrail.check.receipt' : 'moneyTrail.check.row', words)}</div>
                  <div className="day-check-photo">
                    <Proofs entry={e} onSaving={onSaving} />
                  </div>
                </div>
              );
            })}
            {shown.length < lines.length && (
              <button type="button" className="day-check" onClick={() => setAll(true)} data-trail-more={lines.length - shown.length}>
                {t('moneyTrail.check.more', { n: lines.length - shown.length })}
              </button>
            )}
          </div>
        )}
        <Group gap={10} grow>
          <Button variant="light" leftSection={<IconFileTypePdf size={18} />} loading={making} disabled={!pdf} onClick={() => pdf && void openPdf(pdf)} data-trail-openpdf>
            {t('moneyTrail.openPdf')}
          </Button>
          <Button variant="light" leftSection={<IconDownload size={18} />} loading={making} disabled={!file} onClick={() => file && (phone ? shareOrDownload(file) : downloadFile(file))} data-trail-download>
            {t('moneyTrail.download')}
          </Button>
        </Group>
        <OwnerVideoButton of={{ source: entry.source, id: entry.id, till }} disabled={!data} />
        <div className="sheet-footer">
          {ready ? (
            <Stack gap={4}>
              <Group gap={10} wrap="nowrap">
                <Button size="lg" color="green" px="sm" style={{ flex: 1 }} leftSection={<IconBrandWhatsapp size={22} />} loading={busy} disabled={!file} onClick={() => (owner ? toOwner(owner) : setPicking(true))} data-trail-wa>
                  {t('moneyTrail.toOwner')}
                </Button>
                <ActionIcon size={50} radius="xl" variant="default" aria-label={t('moneyTrail.share')} disabled={!file} onClick={share}>
                  <IconShare size={22} />
                </ActionIcon>
              </Group>
              {owner && (
                <Text size="xs" c="dimmed" ta="center" className="dt-clip">
                  {owner.name}
                </Text>
              )}
            </Stack>
          ) : (
            <Button size="lg" fullWidth leftSection={<IconSend size={20} />} disabled={!file} onClick={share} data-trail-share>
              {t('moneyTrail.send')}
            </Button>
          )}
        </div>
      </Stack>
      )}
      {ready && <ChatPicker opened={picking} onClose={() => setPicking(false)} onPick={pickOwner} kind="person" title={t('moneyTrail.pickOwner')} confirmLabel={t('wa.pickThis')} />}
    </Modal>
  );
}
