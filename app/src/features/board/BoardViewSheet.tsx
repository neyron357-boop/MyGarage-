import { Modal, SegmentedControl, Stack, Switch } from '@mantine/core';
import { IconArchive, IconLayoutKanban, IconMenu2, IconUserDollar, type Icon } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { canHide, setBoardView, useBoardView, type BoardTab, type CardSize } from '../../ui/boardView';
import { List, ListRow } from '../../ui/components';
import { usePhone } from '../../ui/hooks';
import { useSortable } from '../../ui/sortable';
import { PHASE_META, TURN_META } from '../job/phase';

/** A tab of the board as the sheet lists it: its symbol on a squircle of its colour, its name (a phone — as its menu says it, v1.145). */
export function useBoardTabLook() {
  const { t } = useTranslation();
  const phone = usePhone();
  return (k: BoardTab): { name: string; icon: Icon; color: string } => {
    if (k === 'all') return { name: t(phone ? 'board.list.all' : 'board.all'), icon: IconLayoutKanban, color: 'gray' };
    if (k === 'debts') return { name: t('board.tabDebts'), icon: IconUserDollar, color: PHASE_META.debt.color };
    if (k === 'archive') return { name: t('board.archive'), icon: IconArchive, color: 'gray' };
    // v1.52: whose move it is.
    const m = TURN_META[k];
    return { name: t(phone ? `board.list.${k}` : `status.turn.${k}`), icon: m.icon, color: m.color };
  };
}

/**
 * «Вид» of the board (v0.22), on this device: the cards large or compact, and the tabs — dragged by their grip
 * (≡) into the order the strip shows them; a step switched off leaves the strip (its cars stay under «Все»).
 * «Все» stays first; a phone's «Архив» is in the menu of «≡», not here (v1.145); on a PC it moves but stays (v0.70: «Долги» may be switched off; the manager's tabs come first). On a PC
 * the steps of its bar and its cars follow the order, and a step is never switched off there.
 */
export function BoardViewSheet({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  const phone = usePhone();
  const view = useBoardView();
  const look = useBoardTabLook();
  const movable = view.order.filter((k) => k !== 'all' && !(phone && k === 'archive'));
  const grip = useSortable(movable, (ids) => setBoardView({ order: ['all', ...(ids as BoardTab[])] }));
  const hidden = new Set(view.hidden);
  const icon = (k: BoardTab) => {
    const l = look(k);
    return (
      <span className="row-icon" style={{ background: `var(--mantine-color-${l.color}-6)` }}>
        <l.icon size={18} stroke={2} />
      </span>
    );
  };
  return (
    <Modal opened={opened} onClose={onClose} title={t('board.view')}>
      <Stack gap="lg">
        {/* A PC has its own ways to see the board in its bar (v0.75: «Карточки», «Список»; v1.88 — no «Холст»). */}
        {phone && (
          <SegmentedControl
            fullWidth
            value={view.size}
            onChange={(v) => setBoardView({ size: v as CardSize })}
            data={[
              { value: 'large', label: t('board.sizeLarge') },
              { value: 'compact', label: t('board.sizeCompact') },
            ]}
          />
        )}
        <div>
          <div className="group-title">{t(phone ? 'board.lists' : 'board.tabs')}</div>
          <List animate className="board-tabs-list">
            <ListRow left={icon('all')} title={look('all').name} />
            {movable.map((k) => (
              <ListRow
                key={k}
                left={icon(k)}
                title={look(k).name}
                dim={phone && hidden.has(k)}
                right={
                  phone && canHide(k) ? (
                    <Switch
                      checked={!hidden.has(k)}
                      onChange={(e) => setBoardView({ hidden: e.currentTarget.checked ? view.hidden.filter((x) => x !== k) : [...view.hidden, k] })}
                      aria-label={look(k).name}
                    />
                  ) : undefined
                }
                grip={
                  <span className="sort-grip" aria-label={t('job.move')} {...grip(k)}>
                    <IconMenu2 size={20} stroke={2} />
                  </span>
                }
              />
            ))}
          </List>
        </div>
      </Stack>
    </Modal>
  );
}
