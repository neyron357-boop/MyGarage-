import { ActionIcon, Box, Button, Group, Modal, Skeleton, Stack, Text, Textarea } from '@mantine/core';
import { IconBrandWhatsapp, IconFileTypePdf, IconReportMoney, IconSend, IconShare } from '@tabler/icons-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dubaiDate } from '../../domain/dates';
import type { Lang } from '../../domain/types';
import { waAutoOf, type WaTarget } from '../../domain/waAuto';
import type { DayKpi } from '../../pdf/dayReport';
import { markDaySent } from '../../services/dailySummary';
import { dayReportFile, dayText, dayToReport, dayView, loadDay, ownerLangOf, type DayData } from '../../services/dayReport';
import { openPdf, type PdfFile } from '../../services/documents';
import { saveWaAuto } from '../../services/waAuto';
import { sendWaFile, waReady } from '../../services/whatsapp';
import { DayPill } from '../../ui/DateFields';
import { haptic } from '../../ui/haptics';
import { LazySheet } from '../../ui/lazy';
import { useAction, useLang } from '../../ui/hooks';
import { downloadFile } from '../../ui/share';
import { useWaSel } from '../../ui/waSel';
import { ChatPicker } from '../whatsapp/ChatPicker';

/**
 * The day's money for the owner (v1.90, the user: «качественную систему ежедневного отчёта денег для отправки в PDF
 * владельцу, очень понятно, визуально качественная и приятная, детализованно всё, чтобы после отправки не задавал мне лишних
 * вопросов»): the day (today; in the morning, before anything happened today, — yesterday), the owner's language (the boss's
 * of «WhatsApp сам», changed here for this report), the four figures and what not to miss — as the PDF has them, in the
 * manager's own words —, the message (ready, changed here if wanted), the PDF. One tap — the PDF with the message to the
 * owner's chat (picked here the first time); the share sheet beside it. Sent by hand, the evening's own summary of that day
 * is not prepared again.
 */
export function DayReportSheet({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const appLang = useLang();
  const [day, setDay] = useState<string>();
  const [lang, setLang] = useState<Lang>();
  const [data, setData] = useState<DayData>();
  const [pdf, setPdf] = useState<PdfFile>();
  const [text, setText] = useState('');
  // Changed by hand: kept while the PDF is made; another day or language — its own words again.
  const edited = useRef(false);
  const ready = useWaSel(waReady);
  const [picking, setPicking] = useState(false);
  const { run, busy } = useAction({ exclusive: true });

  useEffect(() => {
    if (!opened) return;
    let alive = true;
    setDay(undefined);
    setLang(undefined);
    void dayToReport().then((d) => alive && setDay(d));
    return () => {
      alive = false;
    };
  }, [opened]);
  useEffect(() => {
    if (!opened || !day) return;
    let alive = true;
    setData(undefined);
    void loadDay(day).then((d) => {
      if (!alive) return;
      setData(d);
      setLang((l) => l ?? ownerLangOf(d.settings, appLang));
    });
    return () => {
      alive = false;
    };
  }, [opened, day, appLang]);
  useEffect(() => {
    if (!data || !lang) return;
    let alive = true;
    setPdf(undefined);
    edited.current = false;
    setText(dayText(data, lang));
    void dayReportFile(data.r.day, lang, data).then((m) => alive && setPdf(m.pdf));
    return () => {
      alive = false;
    };
  }, [data, lang]);

  // What the sheet shows — the PDF's own tiles and notes, said in the manager's language.
  const view = useMemo(() => (data ? dayView(data, appLang) : undefined), [data, appLang]);
  const owner = data ? waAutoOf(data.settings.waAuto).boss.to : undefined;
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
    const shared = { files: [file], text: text.trim() };
    if (typeof navigator.canShare === 'function' && navigator.canShare(shared)) void navigator.share(shared).catch((e: unknown) => (e as Error)?.name !== 'AbortError' && downloadFile(file));
    else downloadFile(file);
  };

  return (
    <Modal opened={opened} onClose={onClose} title={t('dayReport.title')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="md" data-day-report>
        <Group gap="xs" justify="space-between" wrap="wrap">
          {day ? <DayPill value={day} onChange={setDay} max={dubaiDate()} label={t('common.date')} /> : <Skeleton height={36} width={120} radius="xl" />}
          <div className="chip-row" role="group" aria-label={t('dayReport.lang')}>
            {(['ru', 'en'] as const).map((l) => (
              <button key={l} type="button" className="chip" data-active={lang === l} aria-pressed={lang === l} onClick={() => setLang(l)} data-day-lang={l}>
                {l === 'ru' ? 'Русский' : 'English'}
              </button>
            ))}
          </div>
        </Group>
        {view ? (
          <div className="owner-figures" data-day-figures>
            {view.kpis.map((k) => (
              <Figure key={k.label} k={k} />
            ))}
          </div>
        ) : (
          <Skeleton height={150} radius="lg" />
        )}
        {view && (view.notes.length ? (
          <div className="day-notes" data-day-notes>
            {view.notes.map((n, i) => (
              <div key={i} className="day-note" data-tone={n.tone}>
                {n.text}
              </div>
            ))}
          </div>
        ) : view.allGood ? (
          <div className="day-notes" data-day-good>
            <div className="day-note" data-tone="good">
              {view.allGood}
            </div>
          </div>
        ) : null)}
        <Textarea aria-label={t('dayReport.message')} label={t('dayReport.message')} autosize minRows={5} maxRows={12} value={text} onChange={(e) => ((edited.current = true), setText(e.currentTarget.value))} disabled={!data} data-day-text />
        <Button variant="light" leftSection={<IconFileTypePdf size={18} />} loading={!!data && !pdf} disabled={!pdf} onClick={() => pdf && void openPdf(pdf)} data-day-pdf>
          {t('dayReport.openPdf')}
        </Button>
        {ready ? (
          <Stack gap={4}>
            <Group gap={10} wrap="nowrap">
              <Button size="lg" color="green" style={{ flex: 1 }} leftSection={<IconBrandWhatsapp size={22} />} loading={busy} disabled={!file} onClick={() => (owner ? void toOwner(owner) : setPicking(true))} data-day-wa>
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
      {ready && <ChatPicker opened={picking} onClose={() => setPicking(false)} onPick={pickOwner} kind="person" title={t('dayReport.pickOwner')} confirmLabel={t('wa.pickThis')} />}
    </Modal>
  );
}

const FIGURE_TONE: Partial<Record<DayKpi['tone'], 'good' | 'bad'>> = { in: 'good', good: 'good', out: 'bad', bad: 'bad' };

function Figure({ k }: { k: DayKpi }) {
  return (
    <Box className="owner-figure" data-tone={FIGURE_TONE[k.tone]}>
      <span className="owner-figure-label">{k.label}</span>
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
export function DayReportButton({ plain }: { plain?: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size={plain ? undefined : 'md'} color={plain ? undefined : 'gray'} variant="light" fullWidth leftSection={<IconReportMoney size={19} />} onClick={() => setOpen(true)} data-day-report-open>
        {t('dayReport.open')}
      </Button>
      <LazySheet opened={open}>{(o) => <DayReportSheet opened={o} onClose={() => setOpen(false)} />}</LazySheet>
    </>
  );
}
