import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { IconCircle, IconCircleCheckFilled, IconCopy } from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { itemAmounts, itemTitle } from '../../domain/items';
import { copyableLines } from '../../domain/jobCopy';
import { formatAed } from '../../domain/money';
import type { OrderBundle } from '../../services/orders';
import { Money } from '../../ui/components';
import { haptic } from '../../ui/haptics';

/**
 * «Дублировать» (v1.17, the owner: «есть один заказ, в котором мы дали одну смету и один инвойс, и для этого же заказа нужно
 * разделить на два инвойса… кнопка, которая создаёт дубликат, и потом перехожу на этот дубликат, убираю или добавляю»): the
 * job's lines, every one picked; a tap takes one off; «Создать копию» — a job of the same customer and car with them as drafts
 * (services/jobCopy.ts), opened at once. The job itself is not touched.
 */
export function DuplicateSheet({ b, opened, onClose, onMake, busy }: { b: OrderBundle; opened: boolean; onClose: () => void; onMake: (itemIds: string[]) => void; busy?: boolean }) {
  const { t } = useTranslation();
  const lines = useMemo(() => copyableLines(b.order, b.items), [b.order, b.items]);
  // Nothing picked when it opens (v1.18.5, stress audit В4: every line was — the copy charged them twice): the lines to move
  // are tapped, «Все» picks them all.
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (opened) setPicked(new Set());
    // (the lines of the moment it opened)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);
  const on = lines.filter((i) => picked.has(i.id));
  const allOn = on.length === lines.length;
  const toggle = (id: string) => {
    const n = new Set(picked);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    haptic('selection');
    setPicked(n);
  };
  const total = on.reduce((s, i) => s + itemAmounts(i).gross, 0);
  return (
    <Modal opened={opened} onClose={onClose} title={t('jobCopy.title')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="md" data-job-copy>
        {lines.length > 0 ? (
          <div>
            <Group justify="space-between" wrap="nowrap" mb={6}>
              <div className="group-title" style={{ margin: 0 }}>
                {t('jobCopy.lines')} <span className="count">{on.length}</span>
              </div>
              <Button variant="subtle" size="compact-md" onClick={() => (setPicked(allOn ? new Set() : new Set(lines.map((i) => i.id))), haptic('selection'))} data-copy-all>
                {allOn ? t('job.pickNone') : t('job.pickAll')}
              </Button>
            </Group>
            <div className="ios-group">
              {lines.map((i) => (
                <button key={i.id} type="button" className="ask-row" aria-pressed={picked.has(i.id)} onClick={() => toggle(i.id)} data-copy-line={i.id}>
                  {picked.has(i.id) ? <IconCircleCheckFilled size={22} className="ask-check" data-on aria-hidden /> : <IconCircle size={22} stroke={1.6} className="ask-check" aria-hidden />}
                  <span className="ask-row-name">{itemTitle(i, b.order.docLanguage)}</span>
                  {i.qty !== 1 && <span className="ask-row-note tnum">× {i.qty}</span>}
                  <Money fils={itemAmounts(i).gross} bare />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <Text c="dimmed" size="sm">
            {t('jobCopy.noLines')}
          </Text>
        )}
        <div className="sheet-footer">
          <Button fullWidth size="lg" loading={busy} leftSection={<IconCopy size={20} />} onClick={() => onMake(on.map((i) => i.id))} data-copy-make>
            {on.length ? (
              <>
                {t('jobCopy.make', { n: on.length })} · {formatAed(total)}
              </>
            ) : (
              t('jobCopy.makeEmpty')
            )}
          </Button>
        </div>
      </Stack>
    </Modal>
  );
}
