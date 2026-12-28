import { Button, Group, Modal, Stack, Text } from '@mantine/core';
import { IconCircle, IconCircleCheckFilled, IconCopy } from '@tabler/icons-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { itemAmounts, itemTitle } from '../../domain/items';
import { copyableDraft, copyableLines } from '../../domain/jobCopy';
import { draftGroup, groupName } from '../../domain/lineGroups';
import { formatAed } from '../../domain/money';
import type { OrderItem } from '../../domain/types';
import type { OrderBundle } from '../../services/orders';
import { Money } from '../../ui/components';
import { haptic } from '../../ui/haptics';
import { useLang } from '../../ui/hooks';

/**
 * «Дублировать» (v1.17, the owner: «есть один заказ, в котором мы дали одну смету и один инвойс, и для этого же заказа нужно
 * разделить на два инвойса… кнопка, которая создаёт дубликат, и потом перехожу на этот дубликат, убираю или добавляю»): the
 * job's lines, every one picked; a tap takes one off; «Создать копию» — a job of the same customer and car with them as drafts
 * (services/jobCopy.ts), opened at once. The job itself is not touched.
 * v1.132 (note №154: «чтобы можно было перенести позиции не только из главной вкладки, но и с черновика»): the draft's lines under a head
 * of their own, first when the sheet was opened from the draft's tab (`draftFirst`).
 */
export function DuplicateSheet({ b, opened, onClose, onMake, busy, draftFirst }: { b: OrderBundle; draftFirst?: boolean; opened: boolean; onClose: () => void; onMake: (itemIds: string[]) => void; busy?: boolean }) {
  const { t } = useTranslation();
  const lang = useLang();
  const parts = useMemo(() => {
    const g = draftGroup(b.order);
    const work = { key: 'work', title: t('jobCopy.lines'), lines: copyableLines(b.order, b.items) };
    const draft = { key: 'draft', title: g ? groupName(g, 0, lang) : '', lines: copyableDraft(b.order, b.items) };
    return (draftFirst ? [draft, work] : [work, draft]).filter((p) => p.lines.length > 0);
  }, [b.order, b.items, draftFirst, lang, t]);
  const lines = parts.flatMap((p) => p.lines);
  // Nothing picked when it opens (v1.18.5, stress audit В4: every line was — the copy charged them twice): the lines to move
  // are tapped, «Все» picks them all.
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (opened) setPicked(new Set());
    // (the lines of the moment it opened)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opened]);
  const on = lines.filter((i) => picked.has(i.id));
  const toggle = (id: string) => {
    const n = new Set(picked);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    haptic('selection');
    setPicked(n);
  };
  const toggleAll = (of: OrderItem[], allOn: boolean) => {
    const n = new Set(picked);
    for (const i of of) if (allOn) n.delete(i.id);
      else n.add(i.id);
    haptic('selection');
    setPicked(n);
  };
  const total = on.reduce((s, i) => s + itemAmounts(i).gross, 0);
  return (
    <Modal opened={opened} onClose={onClose} title={t('jobCopy.title')} classNames={{ content: 'sheet-grouped' }}>
      <Stack gap="md" data-job-copy>
        {parts.length > 0 ? (
          parts.map((p) => {
            const n = p.lines.filter((i) => picked.has(i.id)).length;
            const allOn = n === p.lines.length;
            return (
              <div key={p.key} data-copy-part={p.key}>
                <Group justify="space-between" wrap="nowrap" mb={6}>
                  <div className="group-title" style={{ margin: 0 }}>
                    {p.title} <span className="count">{n}</span>
                  </div>
                  <Button variant="subtle" size="compact-md" onClick={() => toggleAll(p.lines, allOn)} data-copy-all>
                    {allOn ? t('job.pickNone') : t('job.pickAll')}
                  </Button>
                </Group>
                <div className="ios-group">
                  {p.lines.map((i) => (
                    <button key={i.id} type="button" className="ask-row" aria-pressed={picked.has(i.id)} onClick={() => toggle(i.id)} data-copy-line={i.id}>
                      {picked.has(i.id) ? <IconCircleCheckFilled size={22} className="ask-check" data-on aria-hidden /> : <IconCircle size={22} stroke={1.6} className="ask-check" aria-hidden />}
                      <span className="ask-row-name">{itemTitle(i, b.order.docLanguage)}</span>
                      {i.qty !== 1 && <span className="ask-row-note tnum">× {i.qty}</span>}
                      {/* (a line without a price yet, as most of a draft's — no «0.00») */}
                      {itemAmounts(i).gross > 0 && <Money fils={itemAmounts(i).gross} bare />}
                    </button>
                  ))}
                </div>
              </div>
            );
          })
        ) : (
          <Text c="dimmed" size="sm">
            {t('jobCopy.noLines')}
          </Text>
        )}
        <div className="sheet-footer">
          <Button fullWidth size="lg" loading={busy} leftSection={<IconCopy size={20} />} onClick={() => onMake(on.map((i) => i.id))} data-copy-make>
            {on.length ? (
              <>
                {t('jobCopy.make', { n: on.length })}
                {total > 0 && <> · {formatAed(total)}</>}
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
