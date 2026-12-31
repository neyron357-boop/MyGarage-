import { ActionIcon, Button, Group, Modal, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconBrandWhatsapp, IconDownload, IconMovie, IconSend, IconShare } from '@tabler/icons-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { LedgerSource } from '../../domain/ledger';
import type { WaTarget } from '../../domain/waAuto';
import { AppError } from '../../services/errors';
import { dayPlan, makeOwnerVideo, sendOwnerVideo, trailPlan, videoGoing, type OwnerVideo, type VideoPlan, type VideoStage } from '../../services/ownerVideo';
import { getSettings } from '../../services/settings';
import { saveWaAuto } from '../../services/waAuto';
import { waReady } from '../../services/whatsapp';
import { useCalmQuery } from '../../ui/calmQuery';
import { EmptyState } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, usePhone } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { downloadFile, shareOrDownload } from '../../ui/share';
import { useWaSel } from '../../ui/waSel';
import { ChatPicker } from '../whatsapp/ChatPicker';
import { useOwnerChat } from './ownerChat';

/*
 * The owner's video (v1.142, the manager: «ежедневный отчёт и отчёт по каждому поступлению как видео»): a tap makes it on this device —
 * the day's from «Отчёт дня», a money in's from its sheet —, it is looked at here, and a tap sends it to the owner's chat.
 */

export type VideoOf = { day: string } | { source: LedgerSource; id: string; till?: string };

const planOf = (of: VideoOf): Promise<VideoPlan | undefined> => ('day' in of ? dayPlan(of.day) : trailPlan(of, of.till));
const TABLES = ['payments', 'incomes', 'expenses', 'cashMovements', 'cashClosings', 'creditPayments', 'orders', 'salaryPayments', 'settings', 'media', 'vehicles', 'customers', 'expenseCategories', 'incomeCategories', 'items', 'invoices'];

export function OwnerVideoButton({ of, disabled, variant = 'light' }: { of?: VideoOf; disabled?: boolean; variant?: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} fullWidth leftSection={<IconMovie size={18} />} disabled={disabled || !of} onClick={() => setOpen(true)} data-owner-video>
        {t('ownerVideo.button')}
      </Button>
      {of && <LazySheet opened={open}>{(o) => <OwnerVideoSheet of={of} opened={o} onClose={() => setOpen(false)} />}</LazySheet>}
    </>
  );
}

export function OwnerVideoSheet({ of, opened, onClose }: { of: VideoOf; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const phone = usePhone();
  const key = JSON.stringify(of);
  const [stage, setStage] = useState<{ at: VideoStage; part: number }>({ at: 'read', part: 0 });
  const [video, setVideo] = useState<OwnerVideo>();
  const [url, setUrl] = useState<string>();
  /** Not made: why — nothing to tell, the entry gone, the browser too old, anything else. */
  const [no, setNo] = useState<'none' | 'gone' | 'cannot' | 'failed'>();
  const [round, setRound] = useState(0);
  const ready = useWaSel(waReady);
  const owner = useOwnerChat();
  /** Going to the owner since before this sheet was opened again. */
  const [sending, setSending] = useState(false);
  const [picking, setPicking] = useState(false);
  const { run, busy } = useAction({ exclusive: true });
  const opening = useRef(0);

  useEffect(() => {
    opening.current++;
    if (!opened) return;
    const stop = new AbortController();
    setVideo(undefined);
    setNo(undefined);
    setStage({ at: 'read', part: 0 });
    void (async () => {
      const plan = await planOf(of);
      if (stop.signal.aborted) return;
      if (!plan || plan.empty) return setNo(plan ? 'none' : 'gone');
      const v = await makeOwnerVideo(plan, (at, part) => !stop.signal.aborted && setStage({ at, part }), stop.signal);
      if (stop.signal.aborted) return;
      setVideo(v);
      haptic('success');
    })().catch((e: unknown) => {
      if (stop.signal.aborted) return;
      console.error(e);
      setNo(e instanceof AppError && e.code === 'ownerVideo.cannot' ? 'cannot' : 'failed');
    });
    return () => stop.abort();
  }, [opened, key, round]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!video) return setUrl(undefined);
    const u = URL.createObjectURL(video.file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [video]);

  useEffect(() => {
    const p = video && videoGoing(video);
    if (!p) return;
    let alive = true;
    setSending(true);
    const over = () => alive && setSending(false);
    p.then(over, over);
    return () => {
      alive = false;
      setSending(false);
    };
  }, [video]);

  // The books changed after it was made (a receipt added, a sum put right): not the video of before.
  const now = useCalmQuery(TABLES, async () => (opened && video ? { of: video.mark, mark: (await planOf(of))?.mark } : undefined), [opened, video, key], 'day' in of ? 3000 : 500);
  const changed = !!video && now?.of === video.mark && now.mark !== video.mark;
  const file = changed ? undefined : video?.file;
  const again = () => setRound((n) => n + 1);

  const toOwner = (to: WaTarget) => {
    if (!video || !file) {
      // (the owner's chat was being picked while the figures changed)
      notifications.show({ color: 'orange', message: t('moneyTrail.changed') });
      return;
    }
    const own = opening.current;
    void run(async () => {
      if ((await planOf(of))?.mark !== video.mark) {
        notifications.show({ color: 'orange', message: t('moneyTrail.changed') });
        again();
        return;
      }
      await sendOwnerVideo(to.chat, video);
      haptic('success');
      notifications.show({ color: 'green', message: t('ownerVideo.sent') });
      if (opening.current === own) onClose();
    });
  };
  // The owner's chat picked here: the boss of the automation from now on — its reports stay as they were set (as the day report's).
  const pickOwner = (to: WaTarget) => {
    void getSettings().then((s) => saveWaAuto('boss', s.waAuto?.boss?.on === undefined ? { to, on: false } : { to }));
    toOwner(to);
  };
  const share = () => file && shareOrDownload(file);
  const part = stage.at === 'read' ? 0.04 : stage.at === 'voice' ? 0.38 : 0.4 + stage.part * 0.6;

  return (
    <Modal opened={opened} onClose={onClose} title={t('ownerVideo.title')} classNames={{ content: 'sheet-grouped' }}>
      {no === 'none' || no === 'gone' || no === 'cannot' ? (
        <EmptyState icon={IconMovie} title={t(`ownerVideo.${no}`)} />
      ) : (
        <Stack gap="md" data-video-sheet={video ? 'ready' : no ? 'failed' : 'making'}>
          <div className="owner-video" data-voiced={video?.voiced}>
            {url ? (
              // eslint-disable-next-line jsx-a11y/media-has-caption
              <video key={url} src={`${url}#t=0.01`} controls playsInline preload="auto" />
            ) : no ? null : (
              <div className="owner-video-making" role="status" data-video-stage={stage.at}>
                <span className="tnum">
                  {t(`ownerVideo.${stage.at}`)}
                  {stage.at === 'draw' ? ` · ${Math.round(stage.part * 100)} %` : '…'}
                </span>
                <span className="owner-video-bar" data-slow={stage.at === 'voice' || undefined} style={{ '--p': part } as React.CSSProperties}>
                  <i />
                </span>
              </div>
            )}
          </div>
          {(no || changed || (video && !video.voiced) || !!video?.missing) && (
            <Button variant="light" color="orange" onClick={again} data-video-again={no ? 'failed' : changed ? 'changed' : video?.voiced ? 'missing' : 'voice'}>
              {no ? t('ownerVideo.failed') : changed ? t('ownerVideo.changed') : video && !video.voiced ? t('ownerVideo.noVoice') : t('ownerVideo.missing', { count: video?.missing ?? 0 })}
            </Button>
          )}
          <div className="sheet-footer">
            {ready ? (
              <Stack gap={4}>
                <Group gap={10} wrap="nowrap">
                  <Button size="lg" color="green" px="sm" style={{ flex: 1 }} leftSection={<IconBrandWhatsapp size={22} />} loading={busy || sending} disabled={!file} onClick={() => (owner ? toOwner(owner) : setPicking(true))} data-video-wa>
                    {t('ownerVideo.toOwner')}
                  </Button>
                  <ActionIcon size={50} radius="xl" variant="default" aria-label={t(phone ? 'ownerVideo.share' : 'ownerVideo.save')} disabled={!file} onClick={() => (phone ? share() : file && downloadFile(file))} data-video-save>
                    {phone ? <IconShare size={22} /> : <IconDownload size={22} />}
                  </ActionIcon>
                </Group>
                {owner && (
                  <Text size="xs" c="dimmed" ta="center" className="dt-clip">
                    {owner.name}
                  </Text>
                )}
              </Stack>
            ) : (
              <Button size="lg" fullWidth leftSection={<IconSend size={20} />} disabled={!file} onClick={() => (phone ? share() : file && downloadFile(file))} data-video-save>
                {t(phone ? 'ownerVideo.share' : 'ownerVideo.save')}
              </Button>
            )}
          </div>
        </Stack>
      )}
      {ready && <ChatPicker opened={picking} onClose={() => setPicking(false)} onPick={pickOwner} kind="person" title={t('ownerVideo.pickOwner')} confirmLabel={t('wa.pickThis')} />}
    </Modal>
  );
}
