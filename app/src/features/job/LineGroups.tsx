import { ActionIcon, Modal, Stack, Text, TextInput } from '@mantine/core';
import { IconArrowRight, IconCheck, IconChevronDown, IconCopy, IconFileTypePdf, IconPlus, IconSend, IconTrash } from '@tabler/icons-react';
import { useEffect, useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { db } from '../../db/db';
import { canBeChoice, chosenGroup, copyable, groupGross, groupLines, groupName, groupOf, groupsChoice, groupsOf, groupsParts, hasGroups, movable } from '../../domain/lineGroups';
import { formatAed } from '../../domain/money';
import type { OrderItem } from '../../domain/types';
import { addLineGroup, copyToGroup, dropCopies, moveToGroup, putLinesBack, renameLineGroup } from '../../services/lineGroups';
import type { OrderBundle } from '../../services/orders';
import { ScrollTabs, undoToast } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useAction, useLang } from '../../ui/hooks';

/*
 * The job's groups of lines on its screen (v1.45, the owner's note #40: «наверху вкладочки групп, первая текущая, и кнопка плюс…
 * позиции можно перемещать / копировать между группами… переключил на вкладку другой группы и нажал на печать сметы — печатаются
 * позиции именно той группы»; the rules — domain/lineGroups.ts, the writes — services/lineGroups.ts). A row of tabs over the lines
 * — the group's name, its sum once there are two, ✓ at the job's own; «＋» beside them (an empty group); the open tab tapped again
 * (a PC: a right click on any) — its sheet: name, «Выбрать для заказа», its quote's PDF, «Удалить группу». Picked lines go to another
 * group from the picking bar (`GroupMoveSheet`).
 */

export function GroupTabs({ b, open, onOpen, onEdit, onAdd, canAdd, onSendAll }: { b: OrderBundle; open: string; onOpen: (id: string) => void; onEdit: (id: string) => void; onAdd: () => void; canAdd: boolean; /** v1.45.1: every group to the customer (two with lines). */ onSendAll?: () => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const groups = groupsOf(b.order);
  const on = chosenGroup(b.order);
  // v1.56: the job's parts (additions) — no group is «the job's», no ✓.
  const parts = groupsParts(b.order);
  const multi = groups.length > 1 && !parts;
  const sums = groups.length > 1;
  // A right click on a tab (a PC): that group's sheet.
  const menu = (e: MouseEvent) => {
    const tab = (e.target as HTMLElement).closest<HTMLElement>('[role="tab"]');
    const k = tab ? [...(tab.parentElement?.querySelectorAll('[role="tab"]') ?? [])].indexOf(tab) : -1;
    if (k < 0 || !groups[k]) return;
    e.preventDefault();
    onEdit(groups[k].id);
  };
  return (
    <div className="lg-row" role="group" aria-label={t('lg.tabs')} onContextMenu={menu} data-line-groups={groups.length}>
      <div className="lg-tabs">
        <ScrollTabs
          value={open}
          mb="0"
          onChange={(v) => (v === open ? onEdit(v) : (haptic('selection'), onOpen(v)))}
          items={groups.map((g, k) => ({
            value: g.id,
            label: (
              <span className="lg-tab" data-group-tab={k + 1} data-group-on={(multi && g.id === on) || undefined}>
                {multi && g.id === on && <IconCheck size={14} stroke={2.6} className="lg-tab-on" aria-label={t('lg.chosen')} />}
                <span className="lg-tab-name">{groupName(g, k + 1, lang, parts)}</span>
                {sums && <span className="lg-tab-sum tnum">{formatAed(groupGross(b.order, b.items, g.id), lang, false)}</span>}
                {g.id === open && <IconChevronDown size={14} stroke={2.2} className="lg-tab-more" aria-hidden />}
              </span>
            ),
          }))}
        />
      </div>
      {onSendAll && (
        <ActionIcon variant="default" size={36} radius="xl" className="lg-add" aria-label={t('lg.sendShort')} title={t('lg.sendShort')} onClick={onSendAll} data-groups-send>
          <IconSend size={17} stroke={2} />
        </ActionIcon>
      )}
      {canAdd && (
        <ActionIcon variant="default" size={36} radius="xl" className="lg-add" aria-label={t('lg.add')} title={t('lg.add')} onClick={onAdd} data-group-add>
          <IconPlus size={18} stroke={2.2} />
        </ActionIcon>
      )}
    </div>
  );
}

/** A group's name, typed in place (kept when the field is left). */
function GroupNameField({ orderId, id, name, n, parts }: { orderId: string; id: string; name: string; n: number; parts: boolean }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [value, setValue] = useState(name);
  useEffect(() => setValue(name), [name]);
  const save = () => value.trim() !== name && void renameLineGroup(orderId, id, value);
  return (
    <TextInput
      value={value}
      placeholder={groupName({ name: '' }, n, lang, parts)}
      aria-label={t('lg.name')}
      label={t('lg.name')}
      onChange={(e) => setValue(e.currentTarget.value)}
      onBlur={save}
      onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget.blur(), e.preventDefault())}
      enterKeyHint="done"
      maxLength={40}
      data-group-name
    />
  );
}

/** One group's sheet: its name, «Выбрать для заказа» (not the job's yet), its quote's PDF, «Удалить группу» (not the job's). */
export function GroupSheet({ b, id, opened, onClose, onChoose, onPdf, onRemove, editable, onSendAll, sendCount = 0, onAre }: { b: OrderBundle; id: string; opened: boolean; onClose: () => void; onChoose: () => void; onPdf: () => void; onRemove: () => void; editable: boolean; /** v1.45.1 */ onSendAll?: () => void; sendCount?: number; /** v1.56: additions or options to choose */ onAre?: (are: 'parts' | 'choice') => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const groups = groupsOf(b.order);
  const k = Math.max(0, groups.findIndex((g) => g.id === id));
  const g = groups[k];
  const choice = groupsChoice(b.order);
  const parts = !choice;
  const on = chosenGroup(b.order) === g.id;
  const lines = groupLines(b.order, b.items, g.id);
  const n = lines.filter(copyable).length;
  // v1.56: a group of the job's parts goes while the customer was told of none of its lines; of options — not the job's one.
  const removable = groups.length > 1 && (choice ? !on : lines.every((i) => ['draft', 'declined', 'cancelled'].includes(i.approvalState)));
  const are = choice ? 'choice' : 'parts';
  return (
    <Modal opened={opened} onClose={onClose} title={groupName(g, k + 1, lang, parts)} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="md" data-group-sheet={k + 1}>
        {editable && <GroupNameField orderId={b.order.id} id={g.id} name={g.name} n={k + 1} parts={parts} />}
        <Text size="sm" c="dimmed" className="tnum">
          {[hasGroups(b.order) ? t(parts ? 'lg.inTotal' : on ? 'lg.chosen' : 'lg.aside') : '', n ? `${n} · ${formatAed(groupGross(b.order, b.items, g.id), lang)}` : t('lg.empty')].filter(Boolean).join(' · ')}
        </Text>
        {/* v1.56: what the groups are — additions to the work (every group counts, one invoice) or options for the customer. */}
        {/* Запись 08/12: «Варианты» при сказанных клиенту строках трижды давали ошибку под листом — не предлагаются. */}
        {editable && onAre && hasGroups(b.order) && (choice || canBeChoice(b.order, b.items)) && (
          <div data-groups-are={are}>
            <ScrollTabs
              value={are}
              mb="0"
              segmented
              onChange={(v) => v !== are && (haptic('selection'), onAre(v as 'parts' | 'choice'))}
              items={[
                { value: 'parts', label: t('lg.parts') },
                { value: 'choice', label: t('lg.choice') },
              ]}
            />
          </div>
        )}
        <div className="ios-group">
          {choice && !on && editable && (
            <button type="button" className="ask-row" onClick={onChoose} data-group-choose>
              <IconCheck size={20} stroke={2.2} className="ask-check" data-on aria-hidden />
              <span className="ask-row-name">{t('lg.choose')}</span>
            </button>
          )}
          {n > 0 && (
            <button type="button" className="ask-row" onClick={onPdf} data-group-pdf>
              <IconFileTypePdf size={20} stroke={1.9} className="ask-check" aria-hidden />
              <span className="ask-row-name">{t('lg.pdf')}</span>
            </button>
          )}
          {onSendAll && sendCount >= 2 && (
            <button type="button" className="ask-row" onClick={onSendAll} data-group-send-all>
              <IconSend size={20} stroke={1.9} className="ask-check" aria-hidden />
              <span className="ask-row-name">{t('lg.sendAll', { n: sendCount })}</span>
            </button>
          )}
          {removable && editable && (
            <button type="button" className="ask-row lg-remove" onClick={onRemove} data-group-remove>
              <IconTrash size={20} stroke={1.9} className="ask-check" aria-hidden />
              <span className="ask-row-name">{t('lg.remove')}</span>
            </button>
          )}
        </div>
      </Stack>
    </Modal>
  );
}

/**
 * Picked lines to another group (the owner: «позиции можно перемещать / копировать между группами»): «Перенести · Копировать», then
 * the group — another of the job's or a new one. A line the customer was told of only as a copy (it stays where he saw it). Each
 * with «Отменить».
 */
export function GroupMoveSheet({ b, lines, opened, onClose, onDone }: { b: OrderBundle; lines: OrderItem[]; opened: boolean; onClose: () => void; onDone: (group: string) => void }) {
  const { t } = useTranslation();
  const lang = useLang();
  const { run, busy } = useAction();
  const groups = groupsOf(b.order);
  const parts = groupsParts(b.order);
  const from = new Set(lines.map((i) => groupOf(i, groups)));
  const canMove = lines.filter(movable);
  const [mode, setMode] = useState<'move' | 'copy'>('move');
  useEffect(() => {
    if (opened) setMode(canMove.length ? 'move' : 'copy');
    // (as it opens)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);
  const moving = mode === 'move';
  const go = (to: string | 'new') =>
    run(async () => {
      const target = to === 'new' ? (await addLineGroup(b.order.id)).id : to;
      // (read again: a new group is in the job only now)
      const now = groupsOf((await db.orders.get(b.order.id)) ?? b.order);
      const k = Math.max(0, now.findIndex((g) => g.id === target));
      const name = groupName(now[k], k + 1, lang, parts);
      if (moving) {
        const was = await moveToGroup(canMove.map((i) => i.id), target);
        haptic('success');
        if (was) undoToast(t('lg.movedN', { name, n: was.lines.length }), t('common.undo'), () => void putLinesBack(was));
      } else {
        const made = await copyToGroup(lines.map((i) => i.id), target);
        haptic('success');
        if (made) undoToast(t('lg.copiedN', { name, n: made.ids.length }), t('common.undo'), () => void dropCopies(made));
      }
      onDone(target);
    });
  const others = groups.map((g, k) => ({ g, k })).filter(({ g }) => !(from.size === 1 && from.has(g.id)));
  return (
    <Modal opened={opened} onClose={onClose} title={t('lg.toGroup')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="md" data-group-move>
        <ScrollTabs
          value={mode}
          onChange={(v) => (haptic('selection'), setMode(v as 'move' | 'copy'))}
          mb="0"
          segmented
          items={[
            { value: 'move', label: `${t('lg.move')} · ${canMove.length}` },
            { value: 'copy', label: `${t('lg.copy')} · ${lines.length}` },
          ]}
        />
        {moving && canMove.length < lines.length && (
          <Text size="sm" c="orange.7" data-group-only-copy>
            {t('lg.onlyCopy', { n: lines.length - canMove.length })}
          </Text>
        )}
        <div className="ios-group">
          {others.map(({ g, k }) => (
            <button key={g.id} type="button" className="ask-row" disabled={busy || (moving && !canMove.length)} onClick={() => void go(g.id)} data-group-to={k + 1}>
              {moving ? <IconArrowRight size={20} stroke={2} className="ask-check" aria-hidden /> : <IconCopy size={20} stroke={1.9} className="ask-check" aria-hidden />}
              <span className="ask-row-name">{groupName(g, k + 1, lang, parts)}</span>
              {groups.length > 1 && <span className="ask-row-note tnum">{formatAed(groupGross(b.order, b.items, g.id), lang, false)}</span>}
            </button>
          ))}
          <button type="button" className="ask-row" disabled={busy || (moving && !canMove.length)} onClick={() => void go('new')} data-group-to="new">
            <IconPlus size={20} stroke={2.2} className="ask-check" aria-hidden />
            <span className="ask-row-name">{t('lg.add')}</span>
          </button>
        </div>
      </Stack>
    </Modal>
  );
}
