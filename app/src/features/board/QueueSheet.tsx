import { ActionIcon, Button, Modal, Stack, Text } from '@mantine/core';
import { IconBrandWhatsapp, IconMenu2, IconPlus, IconX } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import type { Phase } from '../../domain/flow';
import { waAutoOf } from '../../domain/waAuto';
import { queueOf, queueOpen, QUEUE_MAX } from '../../domain/workQueue';
import type { OrderBundle } from '../../services/orders';
import { getSettings } from '../../services/settings';
import { waReady } from '../../services/whatsapp';
import { sendQueueToWork, setQueue, undoQueue } from '../../services/workQueue';
import { EmptyState, List, ListRow, PlateText, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useLang, useScreenLiveQuery } from '../../ui/hooks';
import { useSortable } from '../../ui/sortable';
import { useWaSel } from '../../ui/waSel';
import { jobFacts } from './jobFacts';

/*
 * «Очередь» (v1.106, the owner's note №107: «добавить очередь на каждый заказ, например первым закончит эту машину, вторым эту, после
 * ту и тд»): the cars to finish, first first — moved by their grip (≡), taken out by ×, added from the board's other cars below; the
 * queue to the work group, seen in «Проверить и отправить» before it goes. Each change is written at once (services/workQueue.ts).
 */

export type QueueJob = { b: OrderBundle; phase: Phase };

/** The car's number in the queue — a graphite disc with its place (the board's cards, the sheet's rows). */
export function QueueBadge({ n, className }: { n: number; className?: string }) {
  const { t } = useTranslation();
  return (
    <span className={['queue-badge', className].filter(Boolean).join(' ')} data-queue={n} title={t('queue.place', { n })} aria-label={t('queue.place', { n })}>
      {n}
    </span>
  );
}

export function QueueSheet({ jobs, opened, onClose }: { jobs: QueueJob[]; opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { run, busy } = useAction();
  const waLinked = useWaSel(waReady);
  const work = useScreenLiveQuery(async () => !!waAutoOf((await getSettings()).waAuto).work.to, []);
  const queued = queueOf(jobs, (j) => j.b.order, (j) => j.phase);
  const ids = queued.map((j) => j.b.order.id);
  const others = jobs.filter((j) => queueOpen(j.phase) && !ids.includes(j.b.order.id));
  const grip = useSortable(ids, (next) => void run(async () => (await setQueue(next), haptic('selection'))));
  const facts = (j: QueueJob) => jobFacts(j.b, j.phase, lang, t);
  const add = (id: string) => void run(async () => (await setQueue([...ids, id]), haptic('success')));
  const out = (j: QueueJob) =>
    void run(async () => {
      const undo = await setQueue(ids.filter((x) => x !== j.b.order.id));
      haptic('light');
      undoToast(t('queue.out', { car: facts(j).name }), t('common.undo'), () => void undoQueue(undo));
    });
  // v1.143.4: one sheet, not a sheet under a sheet — «Проверить и отправить» comes in this one's place; not made — this one stays.
  const toWork = () =>
    void run(async () => {
      await sendQueueToWork(ids);
      onClose();
    });
  return (
    <Modal opened={opened} onClose={onClose} title={t('queue.title')}>
      <Stack gap="lg" data-queue-sheet>
        {queued.length ? (
          <List animate className="queue-list">
            {queued.map((j, i) => {
              const f = facts(j);
              return (
                <ListRow
                  key={j.b.order.id}
                  left={<QueueBadge n={i + 1} className="queue-badge-row" />}
                  title={<span data-queue-car={j.b.order.id}>{f.name}</span>}
                  subtitle={
                    <span className="queue-row-sub">
                      <PlateText plate={j.b.vehicle.plate} size="xs" />
                      <span>{f.stepName}</span>
                    </span>
                  }
                  right={
                    <ActionIcon variant="subtle" color="gray" size="lg" radius="xl" aria-label={t('queue.takeOut')} onClick={() => out(j)} data-queue-out={j.b.order.id}>
                      <IconX size={18} stroke={2} />
                    </ActionIcon>
                  }
                  grip={
                    <span className="sort-grip" aria-label={t('job.move')} {...grip(j.b.order.id)} data-queue-grip={j.b.order.id}>
                      <IconMenu2 size={20} stroke={2} />
                    </span>
                  }
                />
              );
            })}
          </List>
        ) : (
          <EmptyState title={t('queue.empty')} />
        )}
        {others.length > 0 && queued.length < QUEUE_MAX && (
          <div>
            <div className="group-title">{t('queue.add')}</div>
            <List className="queue-add-list">
              {others.map((j) => {
                const f = facts(j);
                return (
                  <ListRow
                    key={j.b.order.id}
                    left={
                      <span className="queue-add-icon" aria-hidden>
                        <IconPlus size={18} stroke={2.2} />
                      </span>
                    }
                    title={<span data-queue-add={j.b.order.id}>{f.name}</span>}
                    subtitle={
                      <span className="queue-row-sub">
                        <PlateText plate={j.b.vehicle.plate} size="xs" />
                        <span>{f.stepName}</span>
                      </span>
                    }
                    onClick={() => add(j.b.order.id)}
                  />
                );
              })}
            </List>
          </div>
        )}
        {queued.length > 0 && waLinked && work && (
          <Button variant="light" color="green" leftSection={<IconBrandWhatsapp size={18} />} loading={busy} onClick={toWork} data-queue-to-work>
            {t('queue.toWork')}
          </Button>
        )}
        {!queued.length && !others.length && (
          <Text size="sm" c="dimmed" ta="center">
            {t('queue.none')}
          </Text>
        )}
      </Stack>
    </Modal>
  );
}
