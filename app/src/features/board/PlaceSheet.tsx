import { Modal, Text } from '@mantine/core';
import { IconCheck, IconChevronDown, IconWand } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BOARD_STATUSES, boardPlaceOf, boardStatusOf, PLACE_PHASE, STATUS_PHASE, type BoardStatus } from '../../domain/boardStatus';
import type { Phase } from '../../domain/flow';
import type { Order } from '../../domain/types';
import { setBoardStatus } from '../../services/flow';
import { List, ListRow } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { PHASE_META } from '../job/phase';

/*
 * v1.19 (the owner: «сейчас менять статусы заказов, например из «Ждёт цены» на «В работе», нельзя… чтобы каждый отображался в
 * своей вкладке правильно»): the job's state in its head is a button — its tab on the board, picked in one tap: в работе,
 * ожидание, заявка, or by its step again. Picked by hand, the state says it (its colour and word), as the board's card does.
 * Awaiting its money a job is in «Оплата» whatever is picked (domain/boardStatus.ts `boardPlaceOf`) — said so, nothing to pick.
 */

/** The tab put by hand, when it is not where the step would put it (and the money does not hold it in «Оплата»). */
export function manualPlace(order: Pick<Order, 'boardTab'>, phase: Phase): BoardStatus | undefined {
  return order.boardTab && phase !== 'pay' && order.boardTab !== boardStatusOf({}, phase) ? order.boardTab : undefined;
}

export function JobPlacePill({ order, phase }: { order: Pick<Order, 'id' | 'boardTab'>; phase: Phase }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const manual = manualPlace(order, phase);
  const meta = PHASE_META[manual ? STATUS_PHASE[manual] : phase];
  const color = meta.color;
  const onBoard = phase !== 'closed' && phase !== 'cancelled' && phase !== 'debt';
  const words = manual ? t(`board.statusOne.${manual}`) : t(`job.state.${phase}`);
  if (!onBoard)
    return (
      <span className="phase-state" style={{ '--phase': `var(--mantine-color-${color}-6)` } as React.CSSProperties} data-phase={phase}>
        <meta.icon size={12} stroke={2.4} aria-hidden />
        {words}
      </span>
    );
  return (
    <>
      <button
        type="button"
        className="phase-state phase-state-button"
        style={{ '--phase': `var(--mantine-color-${color}-6)` } as React.CSSProperties}
        data-phase={phase}
        data-manual={manual}
        aria-label={`${words} · ${t('board.tabOf')}`}
        onClick={() => (setOpen(true), haptic('selection'))}
        data-job-place
      >
        <meta.icon size={12} stroke={2.4} aria-hidden />
        {words}
        <IconChevronDown size={13} stroke={2.4} aria-hidden />
      </button>
      <LazySheet opened={open}>{(o) => <PlaceSheet opened={o} onClose={() => setOpen(false)} order={order} phase={phase} />}</LazySheet>
    </>
  );
}

function PlaceSheet({ opened, onClose, order, phase }: { opened: boolean; onClose: () => void; order: Pick<Order, 'id' | 'boardTab'>; phase: Phase }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const place = boardPlaceOf(order, phase);
  const pick = (s: BoardStatus | null) =>
    void run(async () => {
      await setBoardStatus([order.id], s);
      haptic('success');
      onClose();
    });
  return (
    <Modal opened={opened} onClose={onClose} title={t('board.tabOf')}>
      {place === 'pay' ? (
        <Text c="dimmed" py="sm" data-place-pay>
          {t('board.inPay')}
        </Text>
      ) : (
        <List>
          {BOARD_STATUSES.map((s) => {
            const m = PHASE_META[STATUS_PHASE[s]];
            const on = order.boardTab === s;
            return (
              <ListRow
                key={s}
                title={t(`board.statusOne.${s}`)}
                left={<m.icon size={20} stroke={1.8} color={`var(--mantine-color-${m.color}-6)`} />}
                right={on ? <IconCheck size={20} stroke={2.4} color="var(--mantine-color-cobalt-6)" aria-label={t('board.current')} /> : undefined}
                onClick={() => (on ? onClose() : pick(s))}
                data-place-pick={s}
              />
            );
          })}
          <ListRow
            title={t('board.byStep')}
            subtitle={t(`board.place.${boardPlaceOf({}, phase)}`)}
            left={<IconWand size={20} stroke={1.8} color={`var(--mantine-color-${PHASE_META[PLACE_PHASE[boardPlaceOf({}, phase)]].color}-6)`} />}
            right={!order.boardTab ? <IconCheck size={20} stroke={2.4} color="var(--mantine-color-cobalt-6)" aria-label={t('board.current')} /> : undefined}
            onClick={() => (!order.boardTab ? onClose() : pick(null))}
            data-place-pick="step"
          />
        </List>
      )}
    </Modal>
  );
}
