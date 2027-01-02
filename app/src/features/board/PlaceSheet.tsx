import { mechanicWord } from '../account/mechanicWord';
import { Modal } from '@mantine/core';
import { IconCalendarOff, IconCheck, IconChevronDown, IconPlayerPlay } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { HOLD_REASONS, type HoldReason, type JobStatus } from '../../domain/jobStatus';
import type { Order } from '../../domain/types';
import { restoreHold, setBoardStatus, setHold, statusOf } from '../../services/flow';
import type { OrderBundle } from '../../services/orders';
import { List, ListRow, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useLang } from '../../ui/hooks';
import { LazySheet } from '../../ui/lazy';
import { factWords, HOLD_META, metaOf, statusTime, statusWords } from '../job/phase';

/*
 * v1.52 (the status audit 05/12 — «Чей ход»): the job's one status in its head, read off its facts (domain/jobStatus.ts). A
 * tap — «Стоит» with its reason (the owner: «факты + причина руками»; his reasons: the customer thinks, a part comes from far,
 * work outside or a queue) and «Машины нет». No tabs put by hand any more (v0.70–v1.51): they never left, and hid the facts.
 */

/** The job's status in its head: a dot and words, «Стоит» first while it holds (then the facts); a tap — its sheet. */
export function JobStatusPill({ b }: { b: OrderBundle }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const st = statusOf(b);
  const m = metaOf(st);
  const mech = mechanicWord(t, b.order, st);
  const time = statusTime(mech?.st ?? st, lang, t, b.order.bookedFor);
  // «Стоит»: its reason (the facts — in the sheet's title and for a screen reader: «Клиент думает · Сказать цену · 2 · 1 мин» did
  // not fit a phone's head).
  const words = mech?.words ?? statusWords(t, st);
  const said = st.hold ? `${words} · ${factWords(t, st)}` : words;
  const style = { '--phase': `var(--mantine-color-${m.color}-6)` } as React.CSSProperties;
  // Gone or closed: said, nothing to put by hand.
  if (!st.tab)
    return (
      <span className="phase-state" style={style} data-status={st.kind}>
        <m.icon size={12} stroke={2.4} aria-hidden />
        {words}
      </span>
    );
  return (
    <>
      <button
        type="button"
        className="phase-state phase-state-button"
        style={style}
        data-status={st.kind}
        data-hold={st.hold?.reason}
        data-late={st.late || undefined}
        aria-label={`${said}${time ? ` · ${time}` : ''} · ${t('status.sheet')}`}
        onClick={() => (setOpen(true), haptic('selection'))}
        data-job-status
        // v1.70 (PC audit М3): cut short — its whole words under the mouse (ui/deskTips.tsx).
        data-clip
      >
        <m.icon size={12} stroke={2.4} aria-hidden />
        {/* v1.72.1 (the owner's note №54): the words and the time one line, «…» when there is no room, the arrow after it —
            the pill cut them mid-letter and hid its arrow («Car expected · today 01:29» beside a long name); on a PC the
            whole words under the mouse (ui/deskTips.tsx). */}
        <span className="phase-state-says" data-clip>
          {words}
          {time && <span className="phase-state-time tnum" data-late={st.late || undefined}>{` · ${time}`}</span>}
        </span>
        <IconChevronDown size={13} stroke={2.4} aria-hidden />
      </button>
      <LazySheet opened={open}>{(o) => <StatusSheet opened={o} onClose={() => setOpen(false)} b={b} st={st} />}</LazySheet>
    </>
  );
}

function StatusSheet({ opened, onClose, b, st }: { opened: boolean; onClose: () => void; b: OrderBundle; st: JobStatus }) {
  const { t } = useTranslation();
  const lang = useLang();
  const time = statusTime(st, lang, t, b.order.bookedFor);
  return (
    <Modal opened={opened} onClose={onClose} title={`${factWords(t, st)}${time && !st.hold ? ` · ${time}` : ''}`} classNames={{ content: 'sheet-grouped' }} data-status-sheet>
      <HoldRows order={b.order} st={st} onDone={onClose} />
    </Modal>
  );
}

/**
 * «Стоит» and «Машины нет» — the job's sheet and its card's long-press menu (one set of rows): a reason picked holds over the
 * facts with «Отменить»; picked again or «Снова по фактам» — taken off.
 */
export function HoldRows({ order, st, onDone }: { order: Pick<Order, 'id' | 'stage' | 'boardTab'>; st: JobStatus; onDone: () => void }) {
  const { t } = useTranslation();
  const { run } = useAction();
  const hold = (reason: HoldReason | null) =>
    void run(async () => {
      onDone();
      const before = await setHold(order.id, reason);
      haptic('success');
      undoToast(reason ? t('status.holdSet', { why: t(`status.hold.${reason}`) }) : t('status.holdOff'), t('common.undo'), () => void restoreHold(order.id, before));
    });
  // «Машины нет» by hand — not for a booking (it is not here by itself; «Приехал» says it came).
  // v1.139: a copy whose car left with its original is there by itself — picked, it says the car stayed.
  const isAway = st.where === 'away';
  const was = order.boardTab === 'request' || order.boardTab === 'here' ? order.boardTab : null;
  const canAway = order.stage !== 'booked';
  const away = () =>
    void run(async () => {
      onDone();
      await setBoardStatus([order.id], !isAway ? 'request' : st.left ? 'here' : null);
      haptic('success');
      undoToast(t(isAway ? 'status.hereNow' : 'status.awayNow'), t('common.undo'), () => void setBoardStatus([order.id], was));
    });
  return (
    <>
      <div className="group-title">{t('status.holdTitle')}</div>
      <List>
        {HOLD_REASONS.map((r) => {
          const on = st.hold?.reason === r;
          return (
            <ListRow
              key={r}
              title={t(`status.hold.${r}`)}
              left={<HOLD_META.icon size={20} stroke={1.8} color={`var(--mantine-color-${HOLD_META.color}-7)`} />}
              right={on ? <IconCheck size={20} stroke={2.4} color="var(--mantine-color-cobalt-6)" aria-label={t('board.current')} /> : undefined}
              onClick={() => hold(on ? null : r)}
              data-hold-pick={r}
            />
          );
        })}
        {st.hold && <ListRow title={t('status.byFacts')} left={<IconPlayerPlay size={20} stroke={1.8} color="var(--mantine-color-cobalt-6)" />} onClick={() => hold(null)} data-hold-pick="off" />}
      </List>
      {canAway && (
        <div style={{ marginTop: 16 }}>
          <List>
            <ListRow
              title={t('status.turn.away')}
              left={<IconCalendarOff size={20} stroke={1.8} color="var(--mantine-color-gray-6)" />}
              right={isAway ? <IconCheck size={20} stroke={2.4} color="var(--mantine-color-cobalt-6)" aria-label={t('board.current')} /> : undefined}
              onClick={away}
              data-away-pick
            />
          </List>
        </div>
      )}
    </>
  );
}
