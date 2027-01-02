import { Loader, Modal, Stack, Text } from '@mantine/core';
import { notifications } from '@mantine/notifications';
import { IconBrandWhatsapp, IconCar, IconShare, IconTextCaption } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { gistOf } from '../../domain/heardGist';
import { formatPlate } from '../../domain/plates';
import type { JobNote } from '../../domain/types';
import { findJobs } from '../../services/chatJobs';
import { statusOf } from '../../services/flow';
import type { OrderBundle } from '../../services/orders';
import { forwardNotes, moveNotes, moveNotesBack, notesForShare, tooBigForWa } from '../../services/noteForward';
import { waCan } from '../../services/whatsapp';
import { List, ListRow, SearchField, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useLang, usePhone } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { ChatPicker } from '../whatsapp/ChatPicker';
import { StatusTag } from './phase';

/*
 * «Переслать» picked notes (v1.19.3, the owner: «быстрая пересылка из заметок заказов в WhatsApp-чаты, выбор нескольких»; the
 * shots of «＋» — «переслать в заметки заказов или в чат WhatsApp»): to a WhatsApp chat (picked among the garage's chats — sent at
 * once, each note as it is: services/noteForward.ts `forwardNotes`), into a job's notes (moved, with «Отменить»), or by the phone's own
 * «Поделиться» (any app; a video over 64 MB goes only so).
 */
export function NotesForwardSheet({ opened, onClose, notes, from, onDone, onGist }: { opened: boolean; onClose: () => void; notes: JobNote[]; from: string; onDone: () => void; /** v1.169 (№12): a recorded talk — its point as words instead of the sound. */ onGist?: (n: JobNote) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const phone = usePhone();
  const { run, busy } = useAction({ exclusive: true });
  const [chat, setChat] = useState(false);
  const [jobsOpen, setJobsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [jobs, setJobs] = useState<OrderBundle[] | null>(null);
  const [big, setBig] = useState(false);
  // The files ready before the tap: an iPhone opens «Поделиться» only in the tap itself.
  const [share, setShare] = useState<{ files: File[]; text: string } | null>(null);
  useEffect(() => {
    if (!opened) return undefined;
    let alive = true;
    setShare(null);
    setJobsOpen(false);
    setQuery('');
    void tooBigForWa(notes).then((b) => alive && setBig(b));
    void notesForShare(notes)
      .then((s) => alive && setShare(s))
      .catch(() => alive && setShare({ files: [], text: notes.map((n) => n.text?.trim()).filter(Boolean).join('\n') }));
    return () => {
      alive = false;
    };
  }, [opened, notes]);
  useEffect(() => {
    if (!jobsOpen) return undefined;
    let alive = true;
    const timer = window.setTimeout(() => void findJobs(query, 12).then((r) => alive && setJobs(r.filter((b) => b.order.id !== from))), query ? 200 : 0);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [jobsOpen, query, from]);
  const n = notes.length;
  const toJob = (b: OrderBundle) =>
    void run(async () => {
      const moved = await moveNotes(
        notes.map((x) => x.id),
        b.order.id,
      );
      haptic('success');
      onClose();
      onDone();
      if (moved.length) undoToast(t('notes.movedTo', { n: moved.length, job: b.order.number }), t('common.undo'), () => void moveNotesBack(moved));
    });
  const toChat = (to: { chat: string; name?: string }) =>
    void run(async () => {
      const sent = await forwardNotes(notes, to);
      haptic('success');
      setChat(false);
      onClose();
      onDone();
      notifications.show({ color: 'green', message: t('notes.forwarded', { n: sent, to: to.name || '' }) });
    });
  const doShare = () => {
    if (!share) return;
    const data: ShareData = { ...(share.text ? { text: share.text } : {}), ...(share.files.length ? { files: share.files } : {}) };
    if (!navigator.share || (share.files.length && navigator.canShare && !navigator.canShare(data))) {
      notifications.show({ color: 'orange', message: t(phone ? 'notes.shareNo' : 'notes.shareNoDesk') });
      return;
    }
    void navigator.share(data).then(
      () => (onClose(), onDone()),
      () => undefined,
    );
  };
  return (
    <>
      <Modal opened={opened} onClose={onClose} title={t('notes.forwardN', { n })}>
        {!jobsOpen ? (
          <List>
            {onGist && notes.length === 1 && notes[0].heardText && gistOf(notes[0].heardText) && (
              <ListRow title={t('notes.gist')} left={<IconTextCaption size={22} stroke={1.8} color="var(--mantine-color-cobalt-6)" />} onClick={() => (onClose(), onGist(notes[0]))} />
            )}
            {waCan() && (
              <ListRow
                title={t('notes.toWa')}
                subtitle={big ? t('notes.tooBigWa') : undefined}
                left={<IconBrandWhatsapp size={22} stroke={1.8} color="var(--mantine-color-green-6)" />}
                onClick={big || busy ? undefined : () => setChat(true)}
              />
            )}
            <ListRow title={t('notes.toJob')} left={<IconCar size={22} stroke={1.8} color="var(--mantine-color-cobalt-6)" />} onClick={busy ? undefined : () => setJobsOpen(true)} />
            <ListRow
              title={t('notes.share')}
              left={share ? <IconShare size={22} stroke={1.8} color="var(--mantine-color-gray-6)" /> : <Loader size={18} />}
              onClick={share ? doShare : undefined}
            />
          </List>
        ) : (
          <Stack gap="sm" data-notes-to-job>
            <SearchField value={query} onChange={setQuery} placeholder={t('wa.quick.find')} />
            {jobs === null ? (
              <Loader size="sm" mx="auto" my="md" />
            ) : jobs.length === 0 ? (
              <Text c="dimmed" ta="center" py="sm">
                {t('wa.noFound')}
              </Text>
            ) : (
              <List>
                {jobs.map((b) => {
                  const plate = b.vehicle.plate?.number ? formatPlate(b.vehicle.plate, lang) : '';
                  return (
                    <ListRow
                      key={b.order.id}
                      title={[`№${b.order.number}`, [b.vehicle.make, b.vehicle.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
                      subtitle={
                        <span className="wa-quick-sub">
                          <StatusTag status={statusOf(b)} />
                          {plate && <span className="tnum">{plate}</span>}
                          {b.customer.name && <span>{b.customer.name}</span>}
                        </span>
                      }
                      onClick={busy ? undefined : () => toJob(b)}
                    />
                  );
                })}
              </List>
            )}
          </Stack>
        )}
      </Modal>
      <LazySheet opened={chat}>{(o) => <ChatPicker opened={o} onClose={() => setChat(false)} onPick={(to) => toChat(to)} kind="person" title={t('notes.toWa')} confirmLabel={t('wa.forward')} />}</LazySheet>
    </>
  );
}
