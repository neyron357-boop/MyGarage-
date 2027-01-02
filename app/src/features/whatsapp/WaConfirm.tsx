import { Button, Group, Loader, Modal, Stack, Text, Textarea } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { dubaiDate, dubaiTime, formatDate } from '../../domain/dates';
import { formatPhone } from '../../domain/phone';
import { IconBolt, IconBrandWhatsapp, IconCheck, IconClock, IconFileTypePdf, IconX } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { fitsCaption, hasDocWays, isPdfPart, soloWords, type DocWay } from '../../domain/docMessage';
import { waAutoOf } from '../../domain/waAuto';
import { mayGoSelf, modeOf, opOfKey } from '../../domain/waSelf';
import { onOrdersStopped } from '../../services/buyOk';
import { askToSend, editAsk, forgetAsks, setAskWay, useWaAsks, type WaAsk } from '../../services/waConfirm';
import { sendAsked, sendAskedAt, setSelfMode, unsendAsked } from '../../services/waAuto';
import type { OutItem, OutPart } from '../../services/waOutbox';
import { reminderNow } from '../../services/debtRemind';
import { makeAhead, remakeParts } from '../../services/waRemake';
import { MediaImage, undoToast } from '../../ui/components';
import { showPdf } from '../../ui/PdfViewer';
import { haptic } from '../../ui/haptics';
import { useAction, useErrorText, useSettings } from '../../ui/hooks';
import { DocWayChips } from '../../ui/DocWay';
import { LazySheet } from '../../ui/lazy';
import { SendLaterSheet } from '../job/SendLater';
import { OP_LABEL } from './waOps';

/** Asked from anywhere (the WhatsApp screens' «Ждут отправки»): the sheet opens. */
export const OPEN_WA_ASKS = 'mg-wa-asks';
export const openWaAsks = () => window.dispatchEvent(new Event(OPEN_WA_ASKS));

/**
 * «Проверить и отправить» (v0.85, services/waConfirm.ts): what the app prepared for WhatsApp — to whom, the words (they can
 * be changed), the photos and files — and nothing goes until «Отправить» is tapped. It opens by itself when something new
 * is prepared on this device; «Не сейчас» keeps it waiting, «Не отправлять» drops it. v1.101.1 (замечание №101: «возможность
 * установки времени отправки»): «Позже» by a card (and by «Отправить все») — the time picked (`SendLaterSheet`), it goes then
 * (the garage's server keeps it — `sendAskedAt`); «Отменить» takes it back into this sheet before its time.
 */
export function WaConfirm() {
  const { t } = useTranslation();
  const asks = useWaAsks();
  const [open, setOpen] = useState(false);
  const seen = useRef(new Set(asks.map((a) => a.id)));
  const { run, busy } = useAction({ exclusive: true });
  // The last tap anywhere: what was prepared right after it is the person's own — shown at once (v0.99, audit W25).
  const tapAt = useRef(0);
  useEffect(() => {
    const on = () => (tapAt.current = Date.now());
    window.addEventListener('pointerdown', on, true);
    window.addEventListener('keydown', on, true);
    return () => {
      window.removeEventListener('pointerdown', on, true);
      window.removeEventListener('keydown', on, true);
    };
  }, []);

  // Something new prepared: shown at once when it follows a tap here; prepared by itself (the boss's reports, the
  // autopilot, the evening summary) — the capsule «Ждут отправки» says it, without coming over what is being done.
  useEffect(() => {
    const fresh = asks.filter((a) => !seen.current.has(a.id));
    for (const a of asks) seen.current.add(a.id);
    // Only what the tap itself prepared opens the sheet (v1.18.7, stress audit Е9: a boss's report of a payment came over the
    // payment sheet); what came by itself — the capsule.
    if (fresh.some((a) => !a.auto) && Date.now() - tapAt.current < 6000) setOpen(true);
    else if (fresh.length) haptic('light');
    if (!asks.length) setOpen(false);
  }, [asks]);
  useEffect(() => {
    const on = () => asks.length && setOpen(true);
    window.addEventListener(OPEN_WA_ASKS, on);
    return () => window.removeEventListener(OPEN_WA_ASKS, on);
  }, [asks.length]);

  const errorText = useErrorText();
  // v1.111: a part refused on the job — its order to the shop, waiting or «Позже», was stopped by itself; or could not be.
  useEffect(() => onOrdersStopped((r) => notifications.show('failed' in r ? { color: 'red', message: errorText(r.failed), autoClose: 7000 } : { message: t('buyOk.stopped') })), [t, errorText]);

  const send = (list: WaAsk[]) =>
    run(async () => {
      // (taken off while its file was being made — nothing went, v1.170)
      if (!(await sendAsked(list)).length) return;
      haptic('success');
      notifications.show({ color: 'green', message: t('wa.confirm.sent'), icon: <IconCheck size={18} stroke={2.6} /> });
    });

  // «Дальше — авто» (v1.122): this one goes now, the next ones of its operation — by themselves (their rules in «Автоматизация»).
  const settings = useSettings();
  const auto = waAutoOf(settings?.waAuto);
  const selfOp = (a: WaAsk) => {
    const op = a.auto ? opOfKey(a.item.key) : undefined;
    return op && !auto.self.paused && modeOf(auto, op) === 'ask' && mayGoSelf(auto, op, { chat: a.item.chat, words: '', paper: false, groups: [] }) ? op : undefined;
  };
  const makeSelf = (a: WaAsk) =>
    run(async () => {
      const op = selfOp(a)!;
      await sendAsked([a]);
      await setSelfMode(op, 'self');
      haptic('success');
      undoToast(t('wa.confirm.selfOn', { what: t(OP_LABEL[op]) }), t('common.undo'), () => void setSelfMode(op, 'ask'));
    });

  // «Позже» — at a time picked (v1.101.1); the sheet of times stays open until it is handed over.
  const [laterFor, setLaterFor] = useState<WaAsk[]>([]);
  const [laterOpen, setLaterOpen] = useState(false);
  const pickLater = (list: WaAsk[]) => {
    setLaterFor(list);
    setLaterOpen(true);
  };
  const sendAt = (list: WaAsk[], at: number) =>
    run(async () => {
      const sent = await sendAskedAt(list, at);
      setLaterOpen(false);
      if (!sent.length) return;
      haptic('success');
      const time = dubaiTime(new Date(at).toISOString());
      const when = dubaiDate(new Date(at)) === dubaiDate(new Date()) ? t('wa.confirm.at', { time }) : t('wa.confirm.atTomorrow', { time });
      // Taken back before its time: into this sheet again (the tap opens it).
      undoToast(t('wa.confirm.queuedAt', { when, n: list.length }), t('common.undo'), () => void unsendAsked(list).catch((e) => notifications.show({ color: 'red', message: errorText(e) })));
    });

  // Dropped — with «Отменить» (v0.99, audit W26): the dropped ones come back as they were.
  const drop = (list: WaAsk[]) => {
    forgetAsks(list.map((a) => a.id));
    undoToast(t('wa.confirm.dropped', { n: list.length }), t('common.undo'), () => askToSend(list.map((a) => a.item)));
  };

  // The newest ones and those waiting longer, apart (v1.18.7, stress audit Е6: «Отправить все» took yesterday's too, unsaid).
  const newest = asks.reduce((m, a) => (a.at > m ? a.at : m), '');
  const isFresh = (a: WaAsk) => Date.parse(newest) - Date.parse(a.at) < 3 * 60_000;
  const freshAsks = asks.filter(isFresh);
  const older = asks.filter((a) => !isFresh(a));
  const oldestDay = older.reduce((m, a) => (!m || a.at < m ? a.at : m), '');
  const card = (a: WaAsk) => <Ask key={a.id} ask={a} busy={busy} small={asks.length > 1} onSend={() => void send([a])} onLater={() => pickLater([a])} onDrop={() => drop([a])} onSelf={selfOp(a) ? () => void makeSelf(a) : undefined} />;
  return (
    <>
      {/* v0.99 (audit W24): while something waits, a capsule says so on every screen — a closed sheet was gone until something
          new came. */}
      {asks.length > 0 && !open && (
        <button type="button" className="wa-pending glass" onClick={() => setOpen(true)} data-wa-pending>
          <IconBrandWhatsapp size={18} />
          {t('wa.confirm.waiting', { n: asks.length })}
        </button>
      )}
      <Modal opened={open && asks.length > 0} onClose={() => setOpen(false)} title={t('wa.confirm.title')}>
        <Stack gap="md" data-wa-confirm>
          {older.length > 0 && (
            <Text size="sm" fw={700} c="dimmed" data-wa-fresh>
              {t('wa.confirm.fresh', { n: freshAsks.length })}
            </Text>
          )}
          {freshAsks.map(card)}
          {older.length > 0 && (
            <>
              <Text size="sm" fw={700} c="orange.7" mt="xs" data-wa-older>
                {t('wa.confirm.since', { day: formatDate(oldestDay) })}
              </Text>
              {older.map(card)}
            </>
          )}
          {/* At the bottom in reach (v0.99, audit W26): «Отправить все» and «Позже» stay while the cards scroll. */}
          <div className="sheet-footer" style={{ '--sheet-bg': 'var(--mantine-color-body)' } as React.CSSProperties}>
            {freshAsks.length > 1 || (older.length > 0 && freshAsks.length > 0) ? (
              <Group gap="sm" mb={8} wrap="nowrap">
                <Button style={{ flex: 1 }} color="green" size="md" loading={busy} leftSection={<IconBrandWhatsapp size={20} />} onClick={() => void send(freshAsks)} data-wa-send-fresh>
                  {older.length ? t('wa.confirm.sendFresh', { n: freshAsks.length }) : t('wa.confirm.sendAll', { n: freshAsks.length })}
                </Button>
                {/* All of them at one time (v1.101.1): a round clock, as by «Отправить · N» to suppliers — «Отправить все · N» keeps its
                    words whole on a 320 pt phone; a button of the same size, square — as high as it on the phone and on a PC. */}
                {freshAsks.every((a) => !a.item.gate) && (
                  <Button variant="default" size="md" px={0} style={{ aspectRatio: '1', flex: 'none' }} aria-label={t('later.title')} disabled={busy} onClick={() => pickLater(freshAsks)} data-wa-later-fresh>
                    <IconClock size={20} />
                  </Button>
                )}
              </Group>
            ) : null}
            <Group grow gap="sm">
              <Button variant="default" onClick={() => setOpen(false)}>
                {t('wa.confirm.later')}
              </Button>
              <Button variant="subtle" color="red" onClick={() => drop(asks)}>
                {t('wa.confirm.dropAll')}
              </Button>
            </Group>
          </div>
        </Stack>
      </Modal>
      <LazySheet opened={laterOpen}>{(o) => <SendLaterSheet opened={o} onClose={() => setLaterOpen(false)} n={laterFor.length} onPick={(at) => void sendAt(laterFor, at)} />}</LazySheet>
    </>
  );
}

const PDF_EXT = /\.pdf$/i;
const isPdf = (p: OutPart) => /pdf/i.test(p.mime ?? '') || PDF_EXT.test(p.name ?? '');
/** The file of a part (base64) as it will go. */
const pdfOf = (p: OutPart) => ({ blob: new Blob([Uint8Array.from(atob(p.data ?? ''), (c) => c.charCodeAt(0))], { type: 'application/pdf' }), filename: p.name || 'document.pdf' });

/** A file being made while its card is read (v1.170, note №17): a turning mark, then the PDF's. */
function PdfMark({ part }: { part: OutPart }) {
  const { data, remake } = part;
  const [making, setMaking] = useState(false);
  useEffect(() => {
    if (data || remake?.kind !== 'statement') return setMaking(false);
    let alive = true;
    setMaking(true);
    const done = () => alive && setMaking(false);
    makeAhead(part).then(done, done);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!data, remake]);
  return making ? <Loader size={18} color="gray" data-wa-ask-making /> : <IconFileTypePdf size={20} />;
}

/** To whom a message goes, said: a number, or «группа». */
function whomOf(item: OutItem, group: string): string {
  if (item.phone) return formatPhone(item.phone.startsWith('+') ? item.phone : `+${item.phone.replace(/\D/g, '')}`);
  if (item.chat?.endsWith('@g.us')) return group;
  const digits = item.chat?.split('@')[0] ?? '';
  return /^\d{7,}$/.test(digits) ? formatPhone(`+${digits}`) : item.chat ?? '';
}

/** One message: to whom, each of its parts as it will go; the words editable. */
function Ask({ ask, busy, small, onSend, onLater, onDrop, onSelf }: { /** Its operation can go by itself from now on (v1.122). */ onSelf?: () => void; ask: WaAsk; busy: boolean; /** Among several: its own button smaller (the sheet's «Отправить все» is the main one). */ small?: boolean; onSend: () => void; /** «Позже» — at a time picked (v1.101.1). */ onLater: () => void; onDrop: () => void }) {
  const { t } = useTranslation();
  const item = ask.item;
  const setPart = (i: number, patch: Partial<OutPart>) => {
    const parts = item.parts.map((p, k) => (k === i ? { ...p, ...patch } : p));
    editAsk(ask.id, { ...item, parts } satisfies OutItem);
  };
  // v1.170: a reminder that waited while a payment came — the sum and the statement as they are now.
  useEffect(() => {
    const i = item.parts.findIndex((p) => p.solo);
    if (i < 0) return;
    let alive = true;
    const was = item.parts[i];
    reminderNow(was).then((patch) => alive && patch && setPart(i, patch), () => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask.id]);
  // v1.107: a PDF and its words — both (the words as its caption), or one of them.
  const ways = hasDocWays(item.parts);
  const way: DocWay = ways ? (ask.way ?? 'both') : 'both';
  // v1.170 (note №18): the words alone do not speak of the file; typed there — kept apart from those that go with it.
  const filed = item.parts.findIndex((p) => isPdfPart(p) && p.solo);
  const solo = way === 'text' ? item.parts[filed]?.solo : undefined;
  const words = (i: number, said: string, patch: Partial<OutPart>) => setPart(...((solo ? [filed, { solo: { ...solo, said } }] : [i, patch]) as [number, Partial<OutPart>]));
  const shown = (p: OutPart) => way === 'both' || (way === 'file' ? isPdfPart(p) : true);
  return (
    <div className="wa-ask" data-wa-ask={item.key}>
      <Group justify="space-between" wrap="nowrap" gap="xs">
        <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
          <span className="row-icon" style={{ background: 'var(--mantine-color-green-6)' }} aria-hidden>
            <IconBrandWhatsapp size={18} />
          </span>
          <div style={{ minWidth: 0 }}>
            <Text fw={600} truncate>
              {item.title || item.chat || item.phone}
            </Text>
            {/* To whom, always (v1.18.7, stress audit Е5): the number or «группа» — not only a topic. */}
            <Text size="sm" c="dimmed" truncate data-wa-ask-to>
              {t('wa.confirm.to', { who: whomOf(item, t('wa.confirm.group')) })}
            </Text>
          </div>
          {/* v0.91.7 (#76): it goes at its time, not now. */}
          {item.after && item.after > Date.now() && (
            <Text size="sm" c="orange" fw={600} className="tnum" style={{ whiteSpace: 'nowrap' }} data-wa-ask-later>
              {t('wa.auto.later', { time: dubaiTime(new Date(item.after).toISOString()) })}
            </Text>
          )}
        </Group>
        <button type="button" className="wa-ask-drop" aria-label={t('wa.confirm.drop')} onClick={onDrop}>
          <IconX size={18} />
        </button>
      </Group>
      {ask.why && (
        <Text size="sm" c="red.7" fw={600} mt={6} data-wa-ask-why>
          {t('wa.confirm.notWent', { why: ask.why })}
        </Text>
      )}
      <Stack gap={8} mt={8}>
        {ways && <DocWayChips way={way} onWay={(w) => setAskWay(ask.id, w)} />}
        {item.parts.map((p, i) =>
          !shown(p) ? null : p.media ? (
            <div key={i}>
              <MediaImage id={p.media} card h={160} w="100%" />
              {p.caption !== undefined && <Textarea mt={6} autosize minRows={2} maxRows={8} value={p.caption} onChange={(e) => setPart(i, { caption: e.currentTarget.value, fallback: e.currentTarget.value })} />}
            </div>
          ) : p.lost ? (
            // Its bytes were not kept and cannot be made again (v1.18.7, Е14): said, not sent without it.
            <Text key={i} size="sm" c="red.7" fw={600} data-wa-ask-lost>
              {t('wa.confirm.fileLost', { name: p.name || t('wa.confirm.file') })}
            </Text>
          ) : p.data || p.remake ? (
            // A PDF is looked at before it goes (v0.90): a tap — the app's own viewer.
            <div key={i}>
            {!(way === 'text' && isPdf(p)) && (
            <button type="button" className="wa-ask-file" data-wa-ask-file onClick={() => isPdf(p) && showPdf(p.data ? pdfOf(p) : remakeParts([p]).then(([q]) => (q?.data ? pdfOf(q) : undefined)), p.name?.replace(PDF_EXT, ''))} disabled={!isPdf(p)}>
              <PdfMark part={p} />
              <Text size="sm" truncate>
                {p.name || t('wa.confirm.file')}
              </Text>
            </button>
            )}
            {/* Its words — under the file, in one message with it (v1.107). */}
            {way !== 'file' && p.caption !== undefined && <Textarea mt={way === 'text' ? 0 : 6} autosize minRows={2} maxRows={12} value={soloWords(p.caption, solo)} onChange={(e) => words(i, e.currentTarget.value, { caption: e.currentTarget.value })} error={way === 'both' && !fitsCaption(p.caption) ? t('send.way.long') : undefined} data-wa-ask-caption />}
            </div>
          ) : p.text !== undefined ? (
            <Textarea key={i} autosize minRows={2} maxRows={12} value={soloWords(p.text, solo)} onChange={(e) => words(i, e.currentTarget.value, { text: e.currentTarget.value })} />
          ) : null,
        )}
      </Stack>
      <Group mt={10} gap={8} wrap="nowrap">
        <Button style={small ? undefined : { flex: 1 }} size={small ? 'compact-md' : undefined} variant={small ? 'light' : 'filled'} color="green" loading={busy} leftSection={<IconBrandWhatsapp size={18} />} onClick={onSend}>
          {t('wa.confirm.send')}
        </Button>
        {/* At a time picked (v1.101.1, замечание №101); a supplier queue's step keeps the queue's own time. */}
        {!item.gate && (
          <Button size={small ? 'compact-md' : undefined} variant="default" disabled={busy} leftSection={<IconClock size={18} />} onClick={onLater} data-wa-ask-later-pick>
            {t('wa.confirm.atTime')}
          </Button>
        )}
      </Group>
      {onSelf && (
        <Button mt={6} size="compact-md" variant="subtle" color="gray" disabled={busy} leftSection={<IconBolt size={17} />} onClick={onSelf} data-wa-ask-self>
          {t('wa.confirm.makeSelf')}
        </Button>
      )}
    </div>
  );
}
