import { ActionIcon, Button, Group, Modal, Skeleton, Stack, Text, Textarea } from '@mantine/core';
import { IconAlertTriangle, IconBrandWhatsapp, IconCircleCheck, IconDownload, IconFileTypePdf, IconSend, IconShare } from '@tabler/icons-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDate } from '../../domain/dates';
import { fitsCaption } from '../../domain/docMessage';
import { formatAed } from '../../domain/money';
import { waAutoOf, type WaTarget } from '../../domain/waAuto';
import { openPdf } from '../../services/documents';
import { onCredit } from '../../domain/owePaper';
import { loadOwe, oweFile, oweMark, oweNoInvoice, oweText, type OweData, type OweFile, type OwePick } from '../../services/owePaper';
import { saveWaAuto } from '../../services/waAuto';
import { sendWaFile, sendWaText, waReady } from '../../services/whatsapp';
import { EmptyState } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, usePhone } from '../../ui/hooks';
import { downloadFile, shareOrDownload } from '../../ui/share';
import { useWaSel } from '../../ui/waSel';
import { ChatPicker } from '../whatsapp/ChatPicker';
import { Proofs } from './Proofs';

/**
 * What the garage owes, for the owner who pays it (v1.119, the owner's notes №141–№142: «скачать и отправить прямо владельцу, один файл
 * пдф с инвойсами и информациями за что»; «частичная оплата кредита, нужно также понятный пдф»): one creditor's all, or one purchase.
 * As the day report's sheet: the figures, the message (English, changed here if wanted), the PDF — opened, downloaded, and by one tap
 * to the owner's chat. A purchase without its invoice's photo says so here, with the place to add it — the owner's file says what there
 * is, not what is missing.
 */
export function OwePaperSheet({ pick, opened, onClose }: { pick: OwePick; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const phone = usePhone();
  const [round, setRound] = useState(0);
  /** What was read, and at which round: read again meanwhile — not of now. */
  const [read, setRead] = useState<{ round: number; data: OweData | null }>();
  const [made, setMade] = useState<{ of: OweData; file: OweFile | null }>();
  const [text, setText] = useState('');
  /** The words the app wrote last: typed over, they are the manager's and stay. */
  const written = useRef('');
  /** Photos being saved right now: the file waits for them. */
  const [saving, setSaving] = useState(0);
  /** The purchases that had no photo since the sheet was opened: their places stay, whatever is added to them. */
  const [asked, setAsked] = useState<string[]>([]);
  /** Each opening is its own: a file sent late does not close the next one. */
  const opening = useRef(0);
  const ready = useWaSel(waReady);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<WaTarget>();
  const { run, busy } = useAction({ exclusive: true });
  const period = 'key' in pick ? pick.period : undefined;
  const what = 'key' in pick ? [pick.key, period?.from, period?.to, period?.by].join() : pick.expenseId;
  /** A period's purchases may be many: the first ones without a photo are asked for, the rest — by a tap. */
  const [allAsked, setAllAsked] = useState(false);
  const data = read?.data;

  // A photo added to a purchase or taken away (here, or on the other device), its edges set — the file is made again.
  const now = useLiveQuery(async () => (data ? oweMark(data.owners) : undefined), [data?.owners.join()]);
  const changed = now !== undefined && !!data && now !== data.mark;
  useEffect(() => {
    if (changed) setRound((n) => n + 1);
  }, [changed, now]);

  // Opened again — read afresh: the sums and the words of the last time are not kept.
  useEffect(() => {
    opening.current++;
    if (!opened) return;
    setRead(undefined);
    setMade(undefined);
    setAsked([]);
    setAllAsked(false);
    setText('');
    written.current = '';
  }, [opened, what]);
  useEffect(() => {
    if (!opened) return;
    let alive = true;
    void loadOwe(pick).then(
      (d) => alive && setRead({ round, data: d ?? null }),
      () => alive && setRead({ round, data: null }),
    );
    return () => {
      alive = false;
    };
  }, [opened, what, round]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!data) return;
    let alive = true;
    const say = (words: string) => {
      const before = written.current;
      written.current = words;
      setText((x) => (x === before ? words : x));
    };
    say(oweText(data));
    setAsked((l) => [...l, ...oweNoInvoice(data).flatMap((r) => (l.includes(r.id) ? [] : [r.id]))]);
    void oweFile(data).then(
      (file) => {
        if (!alive) return;
        // (a photo that did not load is not «in the PDF»)
        if (file.missing) say(oweText(data, file.got));
        setMade({ of: data, file });
      },
      () => alive && setMade({ of: data, file: null }),
    );
    return () => {
      alive = false;
    };
  }, [data]);

  // Only the file of what is there now: never the one made before a photo that is being saved or has just been.
  const current = !saving && !changed && read?.round === round && made && made.of === data ? made.file : undefined;
  const pdf = current?.pdf;
  const file = useMemo(() => (pdf ? new File([pdf.blob], pdf.filename, { type: 'application/pdf' }) : undefined), [pdf]);
  const making = !!data && current === undefined;
  const owner = picked ?? (data ? waAutoOf(data.settings.waAuto).boss.to : undefined);
  const none = data ? oweNoInvoice(data) : [];
  const rows = data ? data.paper.rows.filter((r) => asked.includes(r.id) || none.includes(r)) : [];
  const toOwner = (to: WaTarget) => {
    if (!file) return;
    const own = opening.current;
    const words = text.trim();
    // Longer than WhatsApp lets a file's words be — a message of their own after it (domain/docMessage.ts, v1.107).
    const one = fitsCaption(words);
    void run(async () => {
      await sendWaFile(to.chat, file, { name: file.name, doc: true, ...(one && words ? { caption: words } : {}) });
      if (words && !one) await sendWaText(to.chat, words);
      haptic('success');
      if (opening.current === own) onClose();
    }, 'owePaper.sent');
  };
  // The owner's chat picked here: the boss of the automation from now on — its reports stay as they were set (as the day report's).
  const pickOwner = (to: WaTarget) => {
    void saveWaAuto('boss', data?.settings.waAuto?.boss?.on === undefined ? { to, on: false } : { to });
    setPicked(to);
    toOwner(to);
  };
  const onSaving = (_: string, on: boolean) => {
    setSaving((n) => n + (on ? 1 : -1));
    // Saved — read again at once, not when the database says so a moment later.
    if (!on) setRound((n) => n + 1);
  };
  const share = () => {
    if (!file) return;
    const shared = { files: [file], text: text.trim() };
    if (typeof navigator.canShare === 'function' && navigator.canShare(shared))
      void navigator.share(shared).catch((e: unknown) => (e as Error)?.name !== 'AbortError' && downloadFile(file));
    else downloadFile(file);
  };
  const p = data?.paper;
  // Of a period — what was taken on credit and given back, as «Платежи» say it; else the invoices still owed.
  const sums = p && (period ? onCredit(p.rows) : { boughtFils: p.totalFils, paidFils: p.paidFils, leftFils: p.leftFils });
  const shown = allAsked || rows.length <= FEW + 1 ? rows : rows.slice(0, FEW);

  return (
    <Modal opened={opened} onClose={onClose} title={t(period ? 'owePaper.titleBought' : 'owePaper.title')} classNames={{ content: 'sheet-grouped' }}>
      {data === null ? (
        <EmptyState icon={IconFileTypePdf} title={t(period ? 'owePaper.none' : 'debt.companyNone')} />
      ) : (
        <Stack gap="md" data-owe-sheet>
          {p && sums ? (
            <div>
              {data?.to && (
                <Text fw={600} mb={8} lineClamp={2} data-owe-to>
                  {data.to.name}
                </Text>
              )}
              <div className="owner-figures" data-owe-figures>
                <Figure label={t('owePaper.pdf.left')} fils={sums.leftFils} sub={t('owePaper.pdf.purchases', { count: p.rows.length })} tone={sums.leftFils > 0 ? 'warn' : 'good'} />
                <Figure label={t('owePaper.pdf.paid')} fils={sums.paidFils} sub={t('debt.ofTotal', { sum: formatAed(sums.boughtFils, 'en', false) })} tone={sums.paidFils ? 'good' : undefined} />
              </div>
            </div>
          ) : (
            <Skeleton height={120} radius="lg" />
          )}
          <Textarea
            aria-label={t('owePaper.message')}
            label={t('owePaper.message')}
            autosize
            minRows={4}
            maxRows={12}
            value={text}
            onChange={(e) => setText(e.currentTarget.value)}
            disabled={!data}
            data-owe-text
          />
          {(rows.length > 0 || !!current?.missing) && (
            <div className="day-checks" data-owe-checks data-ok={(!none.length && !current?.missing) || undefined}>
              <Group gap={8} wrap="nowrap">
                {none.length || current?.missing ? <IconAlertTriangle size={18} color="var(--mantine-color-orange-6)" aria-hidden /> : <IconCircleCheck size={18} color="var(--mantine-color-green-6)" aria-hidden />}
                <Text fw={600} size="sm">
                  {t(none.length || current?.missing ? 'owePaper.check.title' : 'owePaper.check.ok')}
                </Text>
              </Group>
              {!!current?.missing && (
                <button type="button" className="day-check" onClick={() => setRound((n) => n + 1)} data-owe-missing={current.missing}>
                  {t('owePaper.check.missing', { count: current.missing })}
                </button>
              )}
              {/* A purchase given its photo keeps its place (the next one's tile does not come under the finger). */}
              {shown.map((r) => {
                const words = { what: [formatDate(r.date), r.number ?? r.items[0] ?? r.note?.slice(0, 60)].filter(Boolean).join(' · '), sum: formatAed(r.totalFils, 'en', false) };
                return (
                  <div key={r.id} data-owe-row={r.id} data-owe-no-invoice={none.includes(r) ? r.id : undefined}>
                    <div className="day-check">{none.includes(r) ? t('owePaper.check.invoice', words) : t('owePaper.check.row', words)}</div>
                    <div className="day-check-photo">
                      <Proofs entry={{ source: 'expense', id: r.id, date: r.date }} onSaving={onSaving} />
                    </div>
                  </div>
                );
              })}
              {shown.length < rows.length && (
                <button type="button" className="day-check" onClick={() => setAllAsked(true)} data-owe-more={rows.length - shown.length}>
                  {t('debtPays.moreChecks', { n: rows.length - shown.length })}
                </button>
              )}
            </div>
          )}
          <Group gap={10} grow>
            <Button variant="light" leftSection={<IconFileTypePdf size={18} />} loading={making} disabled={!pdf} onClick={() => pdf && void openPdf(pdf)} data-owe-pdf>
              {t('owePaper.openPdf')}
            </Button>
            {/* A PC — into its downloads; a phone — its sheet, where «Сохранить в Файлы» is (as the viewer's own button). */}
            <Button variant="light" leftSection={<IconDownload size={18} />} loading={making} disabled={!file} onClick={() => file && (phone ? shareOrDownload(file) : downloadFile(file))} data-owe-download>
              {t('owePaper.download')}
            </Button>
          </Group>
          {/* In reach whatever the words above it take. */}
          <div className="sheet-footer">
            {ready ? (
              <Stack gap={4}>
                <Group gap={10} wrap="nowrap">
                  <Button size="lg" color="green" px="sm" style={{ flex: 1 }} leftSection={<IconBrandWhatsapp size={22} />} loading={busy} disabled={!file} onClick={() => (owner ? void toOwner(owner) : setPicking(true))} data-owe-wa>
                    {t('owePaper.toOwner')}
                  </Button>
                  <ActionIcon size={50} radius="xl" variant="default" aria-label={t('owePaper.share')} disabled={!file} onClick={share}>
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
              <Button size="lg" fullWidth leftSection={<IconSend size={20} />} disabled={!file} onClick={share} data-owe-share>
                {t('owePaper.send')}
              </Button>
            )}
          </div>
        </Stack>
      )}
      {ready && <ChatPicker opened={picking} onClose={() => setPicking(false)} onPick={pickOwner} kind="person" title={t('owePaper.pickOwner')} confirmLabel={t('wa.pickThis')} />}
    </Modal>
  );
}

const FEW = 4;

function Figure({ label, fils, sub, tone }: { label: string; fils: number; sub: string; tone?: 'good' | 'warn' }) {
  return (
    <div className="owner-figure" data-tone={tone}>
      <span className="owner-figure-label">{label}</span>
      <span className="owner-figure-value tnum">{formatAed(fils, 'en', false)}</span>
      <span className="owner-figure-vat">{sub}</span>
    </div>
  );
}
