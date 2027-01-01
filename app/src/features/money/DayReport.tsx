import { ActionIcon, Button, Menu, Modal, Skeleton, Stack, Textarea, VisuallyHidden } from '@mantine/core';
import { IconAlertTriangle, IconBrandWhatsapp, IconChevronRight, IconCircleCheck, IconDots, IconFileSpreadsheet, IconFileTypePdf, IconMovie, IconReportMoney, IconSend, IconShare } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { dubaiDate } from '../../domain/dates';
import { carryWords, cashSince, reportWaits, saidAfter, tallyChecks } from '../../domain/dayReport';
import type { LedgerEntry } from '../../domain/ledger';
import { formatAed } from '../../domain/money';
import type { WaTarget } from '../../domain/waAuto';
import { markDaySent } from '../../services/dailySummary';
import { sentByHand } from '../../services/daySent';
import { dayChecks, dayReportFile, dayText, dayToReport, loadDay, type DayCheck, type DayData } from '../../services/dayReport';
import { openPdf, type PdfFile } from '../../services/documents';
import { exportMoneySheet } from '../../services/moneySheet';
import { saveWaAuto } from '../../services/waAuto';
import { sendWaFile, waReady } from '../../services/whatsapp';
import { Money } from '../../ui/components';
import { DayPill } from '../../ui/DateFields';
import { Fold } from '../../ui/Fold';
import { haptic } from '../../ui/haptics';
import { LazySheet, SheetFor } from '../../ui/lazy';
import { useAction, useDubaiDay, useLang, useSettings } from '../../ui/hooks';
import { useLongPress } from '../../ui/longPress';
import { downloadFile } from '../../ui/share';
import { useWaSel } from '../../ui/waSel';
import { ChatPicker } from '../whatsapp/ChatPicker';
import { CloseDaySheet, ClosingReasonSheet } from './CloseDay';
import { EntryDetails, useCategoryLabel } from './LedgerTab';
import { useOpenedEntry, type OpenedEntry } from './LinkedMoney';
import { useOwnerChat } from './ownerChat';
import { OwnerVideoSheet } from './OwnerVideo';

/**
 * The day's money for the owner (v1.90; v1.90.1 — the user: «максимально по-простому… движение денег… всё на английском»): the day
 * (today; in the morning, before anything happened today, — yesterday), the message (English, ready, changed here if wanted), the PDF
 * (English) and the money book in Excel (v1.97, #82). Sent by hand, the evening's own summary of that day is not prepared again.
 *
 * v1.146 (the owner: «Номер 11 вариант 2» — «Сумма в шапке», «Номер 12 вариант 1» — «Одна кнопка»): the cash of the day in the head
 * instead of the sheet's name — how much is left, how much it grew since the morning, the day — and it stays there as the sheet goes
 * by; no tiles: the card and the rest are in the message. What the owner would ask about is one row, «4 замечания», that unfolds, and
 * each remark leads to where it is put right. One button says to whom and what goes; held — the PDF. The files, the video and
 * «Поделиться» — under «⋯».
 */
export function DayReportSheet({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const appLang = useLang();
  const [day, setDay] = useState<string>();
  const [data, setData] = useState<DayData>();
  const [pdf, setPdf] = useState<PdfFile | null>();
  const [text, setText] = useState('');
  /** The app's own words the field was filled with: what the manager wrote besides stays when the day is read again. */
  const own = useRef<{ day: string; text: string }>();
  const field = useRef<HTMLTextAreaElement>(null);
  const [book, setBook] = useState<File | null>();
  const [checks, setChecks] = useState<DayCheck[]>();
  const [unfolded, setUnfolded] = useState(false);
  // A remark opened: its line of the book (the photo, the signature), the count, the count's reason; the day is read again after.
  const [fixing, setFixing] = useState<OpenedEntry | null>(null);
  const fixingNow = useOpenedEntry(fixing);
  const [counting, setCounting] = useState(false);
  const [reason, setReason] = useState<DayCheck | null>(null);
  const [round, setRound] = useState(0);
  const again = () => setRound((n) => n + 1);
  const ready = useWaSel(waReady);
  const [picking, setPicking] = useState(false);
  const [video, setVideo] = useState(false);
  const { run, busy } = useAction({ exclusive: true });

  useEffect(() => {
    if (!opened) return;
    let alive = true;
    setDay(undefined);
    setData(undefined);
    setUnfolded(false);
    own.current = undefined;
    void dayToReport().then((d) => alive && setDay(d));
    return () => {
      alive = false;
    };
  }, [opened]);
  useEffect(() => {
    if (!opened || !day) return;
    let alive = true;
    // (the same day read again after a remark — what stands on the sheet stays till the new is here)
    setData((d) => (d?.r.day === day ? d : undefined));
    void loadDay(day).then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, [opened, day, round]);
  // Another day — its own words again; the PDF a moment later (it brings the photos of its lines). Not made — null.
  useEffect(() => {
    if (!data) return setChecks(undefined);
    let alive = true;
    setPdf(undefined);
    setBook(undefined);
    const words = dayText(data);
    const was = own.current;
    own.current = { day: data.r.day, text: words };
    setText((mine) => (was?.day === data.r.day ? carryWords(was.text, mine, words) : words));
    void dayReportFile(data.r.day, data).then(
      (m) => alive && setPdf(m.pdf),
      () => alive && setPdf(null),
    );
    void exportMoneySheet(data.r.day).then(
      (f) => alive && setBook(f),
      () => alive && setBook(null),
    );
    void dayChecks(data, appLang).then((c) => alive && setChecks(c));
    return () => {
      alive = false;
    };
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const label = useCategoryLabel(data?.cats);
  const owner = useOwnerChat();
  // The files the button names go together: it waits for both (one not made — the other alone, and the button says so).
  const making = !!data && (pdf === undefined || book === undefined);
  const file = pdf && !making ? new File([pdf.blob], pdf.filename, { type: 'application/pdf' }) : undefined;
  const sent = () => {
    if (data) markDaySent(data.r.day);
    haptic('success');
    onClose();
  };
  const toOwner = (to: WaTarget) =>
    run(async () => {
      if (!file) return;
      await sendWaFile(to.chat, file, { name: file.name, caption: text.trim(), doc: true });
      if (book) await sendWaFile(to.chat, book, { name: book.name, doc: true });
      sent();
    }, 'dayReport.sent');
  // The owner's chat picked here: the boss of the automation from now on — its reports stay as they were set.
  const pickOwner = (to: WaTarget) => {
    void saveWaAuto('boss', data?.settings.waAuto?.boss?.on === undefined ? { to, on: false } : { to });
    void toOwner(to);
  };
  // The share sheet: the PDF and the words together (the phone's own WhatsApp); a PC — the PDF saved.
  const share = () => {
    if (!file) return;
    const shared = { files: book ? [file, book] : [file], text: text.trim() };
    if (typeof navigator.canShare === 'function' && navigator.canShare(shared))
      void navigator.share(shared).catch((e: unknown) => (e as Error)?.name !== 'AbortError' && downloadFile(file));
    else downloadFile(file);
  };
  const press = useLongPress(() => pdf && void openPdf(pdf));
  const failed = pdf === null && !making;
  const go = () => {
    if (press.consumeClick()) return;
    if (failed) return again();
    if (!ready) return share();
    if (owner) void toOwner(owner);
    else setPicking(true);
  };
  const files = !data || making ? t('dayReport.making') : failed ? t('dayReport.pdfFailed') : t(book ? 'dayReport.files' : 'dayReport.onlyPdf');

  // A job let go is asked about till the message says why.
  const left = checks?.filter((c) => !c.lead || !saidAfter(text, c.lead));
  const fix = (c: DayCheck) => {
    if (c.entry) return setFixing(c.entry);
    if (c.kind === 'count') return setCounting(true);
    if (c.closingId) return setReason(c);
    if (!c.lead) return;
    // Its line begun in the message, the words typed after it (the field takes the keyboard in the tap).
    const words = text.split('\n').some((l) => l.trim() === c.lead!.trim()) ? text : `${text.trimEnd()}\n\n${c.lead} `;
    flushSync(() => setText(words));
    const at = words.lastIndexOf(c.lead.trim()) + c.lead.trim().length;
    const end = words[at] === ' ' ? at + 1 : at;
    field.current?.focus();
    field.current?.setSelectionRange(end, end);
    if (field.current && end === words.length) field.current.scrollTop = field.current.scrollHeight;
  };

  return (
    <Modal
      opened={opened}
      onClose={onClose}
      title={
        <div className="report-head">
          <VisuallyHidden>{t('dayReport.title')}</VisuallyHidden>
          {data ? <DayCash cash={data.r.cash} /> : <Skeleton height={30} width={130} radius="md" />}
          <div className="report-head-line">
            {data && (
              <span className="tnum" data-day-since>
                {t('dayReport.left')}
                {cashSince(data.r.cash) !== 0 && ` · ${t('dayReport.since', { sum: signedSum(cashSince(data.r.cash)) })}`}
              </span>
            )}
            {day && <DayPill value={day} onChange={setDay} max={dubaiDate()} label={t('common.date')} word />}
          </div>
        </div>
      }
      classNames={{ content: 'sheet-grouped' }}
    >
      <Stack gap="md" data-day-report={data ? data.r.day : ''}>
        <Textarea ref={field} label={t('dayReport.message')} autosize minRows={5} maxRows={12} value={text} onChange={(e) => setText(e.currentTarget.value)} disabled={!data} data-day-text />
        {left ? <Remarks list={left} open={unfolded} onOpen={setUnfolded} onFix={fix} /> : <Skeleton height={56} radius={16} />}
        <div className="sheet-footer">
          <div className="day-send">
            <Button
              color={ready ? 'green' : undefined}
              leftSection={ready ? <IconBrandWhatsapp size={24} /> : <IconSend size={22} />}
              loading={busy}
              disabled={!data || making || (!file && !failed)}
              {...press.handlers}
              onClick={go}
              {...(ready ? { 'data-day-wa': owner?.chat ?? '' } : { 'data-day-share': '' })}
            >
              <span className="day-send-words">
                {t('dayReport.send')}
                <small>
                  {ready && !failed && <span>{owner?.name ?? t('dayReport.toWhom')}</span>}
                  <span>{files}</span>
                </small>
              </span>
            </Button>
            <Menu position="top-end" width={232} shadow="md" radius="lg">
              <Menu.Target>
                <ActionIcon size={60} radius={30} variant="default" aria-label={t('nav.more')} disabled={!data} data-day-more>
                  <IconDots size={22} stroke={2} />
                </ActionIcon>
              </Menu.Target>
              <Menu.Dropdown onKeyDown={(e) => e.key === 'Escape' && e.preventDefault()}>
                <Menu.Item leftSection={<IconFileTypePdf size={20} stroke={1.9} />} disabled={!pdf} onClick={() => pdf && void openPdf(pdf)} data-day-pdf>
                  {t('dayReport.openPdf')}
                </Menu.Item>
                <Menu.Item leftSection={<IconFileSpreadsheet size={20} stroke={1.9} />} disabled={!book} onClick={() => book && downloadFile(book)} data-day-excel>
                  {t('dayReport.excel')}
                </Menu.Item>
                <Menu.Item leftSection={<IconMovie size={20} stroke={1.9} />} onClick={() => setVideo(true)} data-owner-video>
                  {t('ownerVideo.button')}
                </Menu.Item>
                {ready && (
                  <Menu.Item leftSection={<IconShare size={20} stroke={1.9} />} disabled={!file} onClick={share} data-day-share-menu>
                    {t('dayReport.share')}
                  </Menu.Item>
                )}
              </Menu.Dropdown>
            </Menu>
          </div>
        </div>
      </Stack>
      <SheetFor value={fixingNow}>
        {(e, o) => (
          <EntryDetails
            opened={o}
            entry={e}
            label={label(e)}
            cats={data?.cats}
            onReport={() => (setFixing(null), onClose())}
            onClose={() => {
              setFixing(null);
              again();
            }}
          />
        )}
      </SheetFor>
      <SheetFor value={counting} keyboard>{(_, o) => <CloseDaySheet opened={o} onClose={() => setCounting(false)} onChanged={again} />}</SheetFor>
      <SheetFor value={reason}>{(c, o) => <ClosingReasonSheet opened={o} id={c.closingId!} title={[c.what, c.sum].join(' · ')} onClose={() => setReason(null)} onChanged={again} />}</SheetFor>
      {day && <LazySheet opened={video}>{(o) => <OwnerVideoSheet of={{ day }} opened={o} onClose={() => setVideo(false)} />}</LazySheet>}
      {ready && <ChatPicker opened={picking} onClose={() => setPicking(false)} onPick={pickOwner} kind="person" title={t('dayReport.pickOwner')} confirmLabel={t('wa.pickThis')} />}
    </Modal>
  );
}

/** «+ 750.00», «− 120.00». */
const signedSum = (fils: number) => `${fils < 0 ? '−' : '+'} ${formatAed(Math.abs(fils), 'en', false)}`;

/** What is left in the cash box at the day's end (now, for today); red — only below zero. */
function DayCash({ cash }: { cash: DayData['r']['cash'] }) {
  return (
    <span className="report-head-sum" data-tone={cash.end < 0 ? 'bad' : undefined} data-day-cash={cash.end}>
      <Money fils={cash.end} bare />
    </span>
  );
}

/** What the owner would ask about — one row with their number and kinds; unfolded, each leads to where it is put right. */
function Remarks({ list, open, onOpen, onFix }: { list: DayCheck[]; open: boolean; onOpen: (open: boolean) => void; onFix: (c: DayCheck) => void }) {
  const { t } = useTranslation();
  const card = useRef<HTMLDivElement>(null);
  // Unfolded at the sheet's foot — brought over the button, once it stands at its height (the fold takes 320 ms).
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => card.current?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 330);
    return () => window.clearTimeout(timer);
  }, [open]);
  if (!list.length)
    return (
      <div className="day-remarks" data-day-checks-ok>
        <div className="day-remark">
          <IconCircleCheck size={22} color="var(--mantine-color-green-6)" aria-hidden />
          <span className="day-remark-words">{t('dayReport.check.ok')}</span>
        </div>
      </div>
    );
  return (
    <div ref={card} className="day-remarks" data-day-checks={list.length}>
      <button type="button" className="day-remark" aria-expanded={open} onClick={() => (haptic('selection'), onOpen(!open))} data-day-checks-row>
        <IconAlertTriangle size={22} color="var(--mantine-color-orange-7)" aria-hidden />
        <span className="day-remark-words">
          <b>{t('dayReport.check.title', { count: list.length })}</b>
          <small>
            {tallyChecks(list.map((c) => c.kind))
              .map((x) => t(`dayReport.check.kind.${x.kind}`, { count: x.n }))
              .join(', ')}
          </small>
        </span>
        <IconChevronRight size={20} className="day-remark-go" aria-hidden />
      </button>
      <Fold open={open}>
        {list.map((c) => (
          <button key={c.key} type="button" className="day-remark" onClick={() => onFix(c)} data-day-check={c.key}>
            <span className="day-remark-words">
              <b>{c.what}</b>
              <small>{c.say}</small>
            </span>
            {c.sum && <span className="tnum">{c.sum}</span>}
            <IconChevronRight size={18} color="var(--app-label-3)" aria-hidden />
          </button>
        ))}
      </Fold>
    </div>
  );
}

/**
 * «Отчёт дня» in «Учёт» — a round sign beside «Расход» and «Приход» (v1.164, №38: it was the widest button there and did not say whether it
 * went): an orange dot while today has something for the owner and its report did not go yet.
 */
export function DayReportButton({ entries }: { entries: readonly LedgerEntry[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const settings = useSettings();
  const today = useDubaiDay();
  // (read anew with every look: sent by hand, the sheet closes — and this is drawn again)
  const waits = !!settings && reportWaits(entries, today, [settings.dayReportSent, sentByHand()]);
  const name = waits ? `${t('dayReport.open')} — ${t('dayReport.notSent')}` : t('dayReport.open');
  return (
    <>
      <ActionIcon size={52} radius={26} variant="light" color="gray" className="day-report-sign" aria-label={name} title={name} onClick={() => setOpen(true)} data-day-report-open data-waits={waits || undefined}>
        <IconReportMoney size={24} stroke={1.9} />
      </ActionIcon>
      <LazySheet opened={open}>{(o) => <DayReportSheet opened={o} onClose={() => setOpen(false)} />}</LazySheet>
    </>
  );
}
