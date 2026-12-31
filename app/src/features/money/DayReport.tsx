import { ActionIcon, Box, Button, Group, Modal, Skeleton, Stack, Text, Textarea } from '@mantine/core';
import { IconAlertTriangle, IconBrandWhatsapp, IconCircleCheck, IconFileSpreadsheet, IconFileTypePdf, IconReportMoney, IconSend, IconShare } from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dubaiDate } from '../../domain/dates';
import type { WaTarget } from '../../domain/waAuto';
import type { DayTile } from '../../pdf/dayReport';
import { markDaySent } from '../../services/dailySummary';
import { dayChecks, dayReportFile, dayText, dayToReport, dayView, loadDay, type DayCheck, type DayData } from '../../services/dayReport';
import type { LedgerEntry } from '../../domain/ledger';
import { exportMoneySheet } from '../../services/moneySheet';
import { openPdf, type PdfFile } from '../../services/documents';
import { saveWaAuto } from '../../services/waAuto';
import { sendWaFile, waReady } from '../../services/whatsapp';
import { DayPill } from '../../ui/DateFields';
import { haptic } from '../../ui/haptics';
import { LazySheet, SheetFor } from '../../ui/lazy';
import { useAction, useLang } from '../../ui/hooks';
import { downloadFile } from '../../ui/share';
import { useWaSel } from '../../ui/waSel';
import { ChatPicker } from '../whatsapp/ChatPicker';
import { EntryDetails, useCategoryLabel } from './LedgerTab';
import { useOwnerChat } from './ownerChat';
import { OwnerVideoButton } from './OwnerVideo';
import { PURSE_ICON } from './MoneyEntry';

/**
 * The day's money for the owner (v1.90; v1.90.1 — the user: «максимально по-простому… движение денег… всё на английском»): the day
 * (today; in the morning, before anything happened today, — yesterday), what came and went by each way — the PDF's own tiles, in the
 * manager's words —, the message (English, ready, changed here if wanted), the PDF (English). One tap — the PDF with the message to
 * the owner's chat (picked here the first time); the share sheet beside it. Sent by hand, the evening's own summary of that day is
 * not prepared again. v1.97: the money book in Excel goes with the PDF (the manager's note #82), and on top — what to fix before
 * sending (a receipt photo, a signature, the count's reason): the owner's file says what there is, not what is missing.
 */
export function DayReportSheet({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const appLang = useLang();
  const [day, setDay] = useState<string>();
  const [data, setData] = useState<DayData>();
  const [pdf, setPdf] = useState<PdfFile | null>();
  const [text, setText] = useState('');
  const [book, setBook] = useState<File | null>();
  const [checks, setChecks] = useState<DayCheck[]>();
  // A line opened from «Check before sending» — its sheet attaches the photo, takes the signature; the day is read again after.
  const [fixing, setFixing] = useState<LedgerEntry | null>(null);
  const [round, setRound] = useState(0);
  const ready = useWaSel(waReady);
  const [picking, setPicking] = useState(false);
  const { run, busy } = useAction({ exclusive: true });

  useEffect(() => {
    if (!opened) return;
    let alive = true;
    setDay(undefined);
    void dayToReport().then((d) => alive && setDay(d));
    return () => {
      alive = false;
    };
  }, [opened]);
  useEffect(() => {
    if (!opened || !day) return;
    let alive = true;
    setData(undefined);
    void loadDay(day).then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
  }, [opened, day, round]);
  // Another day — its own words again; the PDF a moment later (it brings the photos of its lines). Not made — null.
  useEffect(() => {
    if (!data) return;
    let alive = true;
    setPdf(undefined);
    setBook(undefined);
    setText(dayText(data));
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
  // What the sheet shows — the PDF's own tiles, said in the manager's language.
  const view = useMemo(() => (data ? dayView(data, appLang) : undefined), [data, appLang]);
  const owner = useOwnerChat();
  const file = pdf ? new File([pdf.blob], pdf.filename, { type: 'application/pdf' }) : undefined;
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

  return (
    <Modal opened={opened} onClose={onClose} title={t('dayReport.title')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="md" data-day-report>
        <Group gap="xs">{day ? <DayPill value={day} onChange={setDay} max={dubaiDate()} label={t('common.date')} /> : <Skeleton height={36} width={120} radius="xl" />}</Group>
        {view ? (
          <div className="owner-figures" data-day-figures>
            {view.tiles.map((k) => (
              <Figure key={k.way} k={k} />
            ))}
          </div>
        ) : (
          <Skeleton height={150} radius="lg" />
        )}
        <Textarea
          aria-label={t('dayReport.message')}
          label={t('dayReport.message')}
          autosize
          minRows={5}
          maxRows={12}
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          disabled={!data}
          data-day-text
        />
        {checks && checks.length > 0 ? (
          <div className="day-checks" data-day-checks>
            <Group gap={8} wrap="nowrap">
              <IconAlertTriangle size={18} color="var(--mantine-color-orange-6)" aria-hidden />
              <Text fw={600} size="sm">
                {t('dayReport.check.title')}
              </Text>
            </Group>
            {checks.map((c) =>
              c.entry ? (
                <button key={c.key} type="button" className="day-check" onClick={() => setFixing(c.entry!)} data-day-check={c.key}>
                  {c.text}
                </button>
              ) : (
                <div key={c.key} className="day-check" data-day-check={c.key}>
                  {c.text}
                </div>
              ),
            )}
          </div>
        ) : checks ? (
          <Group gap={8} wrap="nowrap" data-day-checks-ok>
            <IconCircleCheck size={18} color="var(--mantine-color-green-6)" aria-hidden />
            <Text size="sm" c="dimmed">
              {t('dayReport.check.ok')}
            </Text>
          </Group>
        ) : null}
        <Group gap={10} grow>
          <Button
            variant="light"
            leftSection={<IconFileTypePdf size={18} />}
            loading={!!data && pdf === undefined}
            disabled={!pdf}
            onClick={() => pdf && void openPdf(pdf)}
            data-day-pdf
          >
            {t('dayReport.openPdf')}
          </Button>
          <Button variant="light" leftSection={<IconFileSpreadsheet size={18} />} loading={!!data && book === undefined} disabled={!book} onClick={() => book && downloadFile(book)} data-day-excel>
            {t('dayReport.excel')}
          </Button>
        </Group>
        <OwnerVideoButton of={day ? { day } : undefined} disabled={!data} />
        {ready ? (
          <Stack gap={4}>
            <Group gap={10} wrap="nowrap">
              <Button
                size="lg"
                color="green"
                style={{ flex: 1 }}
                leftSection={<IconBrandWhatsapp size={22} />}
                loading={busy}
                disabled={!file}
                onClick={() => (owner ? void toOwner(owner) : setPicking(true))}
                data-day-wa
              >
                {t('dayReport.toOwner')}
              </Button>
              <ActionIcon size={50} radius="xl" variant="default" aria-label={t('dayReport.share')} disabled={!file} onClick={share}>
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
          <Button size="lg" fullWidth leftSection={<IconSend size={20} />} disabled={!file} onClick={share} data-day-share>
            {t('dayReport.send')}
          </Button>
        )}
      </Stack>
      <SheetFor value={fixing}>
        {(e, o) => (
          <EntryDetails
            opened={o}
            entry={e}
            label={label(e)}
            cats={data?.cats}
            onReport={() => (setFixing(null), onClose())}
            onClose={() => {
              setFixing(null);
              setRound((n) => n + 1);
            }}
          />
        )}
      </SheetFor>
      {ready && <ChatPicker opened={picking} onClose={() => setPicking(false)} onPick={pickOwner} kind="person" title={t('dayReport.pickOwner')} confirmLabel={t('wa.pickThis')} />}
    </Modal>
  );
}

const FIGURE_TONE: Partial<Record<DayTile['tone'], 'good' | 'bad'>> = { in: 'good', good: 'good', out: 'bad', bad: 'bad' };

/** A way's tile: its icon (the app's, as the PDF draws it), what came or went by it. */
function Figure({ k }: { k: DayTile }) {
  const I = PURSE_ICON[k.way];
  return (
    <Box className="owner-figure" data-tone={FIGURE_TONE[k.tone]} data-day-way={k.way}>
      <span className="owner-figure-label day-way">
        <span className="day-way-icon" data-way={k.way}>
          <I size={15} stroke={2} aria-hidden />
        </span>
        {k.label}
      </span>
      <span className="owner-figure-value tnum">{k.value}</span>
      {k.sub.map((s) => (
        <span key={s} className="owner-figure-vat">
          {s}
        </span>
      ))}
    </Box>
  );
}

/** «Отчёт дня» — a button that opens the sheet: in «Учёт» as its «Приход»/«Расход»; in «Касса» (`plain`) as the buttons beside it. */
export function DayReportButton({ plain, icon }: { plain?: boolean; /** A round symbol in the book's top line (v1.145). */ icon?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      {icon ? (
        <ActionIcon size={44} radius="xl" variant="light" color="gray" aria-label={t('dayReport.open')} onClick={() => setOpen(true)} data-day-report-open>
          <IconReportMoney size={21} />
        </ActionIcon>
      ) : (
        <Button
          size={plain ? undefined : 'md'}
          color={plain ? undefined : 'gray'}
          variant="light"
          fullWidth
          leftSection={<IconReportMoney size={19} />}
          onClick={() => setOpen(true)}
          data-day-report-open
        >
          {t('dayReport.open')}
        </Button>
      )}
      <LazySheet opened={open}>{(o) => <DayReportSheet opened={o} onClose={() => setOpen(false)} />}</LazySheet>
    </>
  );
}
